import 'server-only';
import { recentCreativeJobs } from '@brandspace/creative/job-view';
import { systemClock } from '@brandspace/shared';
import { inWorkspace, type WorkspaceSession } from './customer-context';
import { issuePreviewToken } from './media-picker';
import type { ImageShot, PlanIdea } from '../app/[locale]/creative/creative-studio-view';

/**
 * PR 4 (D-635) — WHAT GENERATE SHOWS BESIDE THE FORM: the person's earlier
 * images, and the posts that need one. Read inside the workspace, so RLS
 * applies; the caller has checked the permission and the brand's scope.
 */

const EARLIER = 8;

/** The person's own images on this brand from Generate, newest first. */
export async function earlierImages(input: {
  readonly session: WorkspaceSession;
  readonly brandId: string;
}): Promise<readonly ImageShot[]> {
  const { workspace, customer } = input.session;
  const jobs = await inWorkspace(workspace.workspaceId, async ({ db }) =>
    recentCreativeJobs(db, workspace.workspaceId, {
      userId: customer.userId,
      brandId: input.brandId,
      finishedOnly: true,
      limit: EARLIER,
    }),
  );
  const shots = await Promise.all(
    jobs.map(async (job): Promise<ImageShot | null> => {
      // An image since deleted from Media, or that this reader may not open, is not shown.
      const preview = await issuePreviewToken({
        workspaceId: workspace.workspaceId,
        assetId: job.assetId!,
        userId: customer.userId,
        permissionKeys: workspace.permissionKeys,
        brandScope: workspace.brandScope,
      }).catch(() => null);
      return preview ? { job, ...preview } : null;
    }),
  );
  return shots.filter((shot): shot is ImageShot => shot !== null);
}

/** Posts on the calendar, still to come, none of whose channels has a picture. */
export async function postsWithoutImage(input: {
  readonly workspaceId: string;
  readonly brandId: string;
  readonly locale: 'ar' | 'en';
  readonly limit: number;
}): Promise<readonly PlanIdea[]> {
  return inWorkspace(input.workspaceId, async ({ db }) => {
    const slots = await db.calendarSlot.findMany({
      where: {
        brandId: input.brandId,
        status: { in: ['PLANNED', 'SCHEDULED'] },
        scheduledAtUtc: { gte: systemClock.now() },
      },
      orderBy: { scheduledAtUtc: 'asc' },
      take: 50,
      select: { contentItemId: true, scheduledAtUtc: true, timezone: true },
    });
    const posts = new Map(
      (
        await db.contentItem.findMany({
          where: {
            id: { in: slots.map((slot) => slot.contentItemId) },
            brandId: input.brandId,
            deletedAt: null,
            variants: { some: {}, every: { assetIds: { isEmpty: true } } },
          },
          select: { id: true, title: true },
        })
      ).map((post) => [post.id, post.title]),
    );
    const seen = new Set<string>();
    return slots
      .filter((slot) => posts.has(slot.contentItemId))
      .filter((slot) => !seen.has(slot.contentItemId) && seen.add(slot.contentItemId))
      .slice(0, input.limit)
      .map((slot) => ({
        key: slot.contentItemId,
        title: posts.get(slot.contentItemId) ?? '',
        when: new Intl.DateTimeFormat(input.locale === 'ar' ? 'ar-u-nu-latn' : 'en', {
          day: 'numeric',
          month: 'long',
          hour: 'numeric',
          minute: '2-digit',
          timeZone: slot.timezone,
        }).format(slot.scheduledAtUtc),
        contentItemId: slot.contentItemId,
      }));
  });
}
