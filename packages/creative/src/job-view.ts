import type { ImageQuality } from '@brandspace/ai-gateway';
import type { TenantScopedClient } from '@brandspace/database';
import {
  brandCheckOf,
  colourBalanceOf,
  measuredColourBalanceOf,
  type BrandCheck,
  type ColourBalance,
  type ImageMode,
} from '@brandspace/shared';

/**
 * WHAT A SCREEN MAY KNOW OF AN IMAGE JOB, and the read of a person's recent
 * ones. A module of its own (PR 4, D-635) because the dashboard reads it while
 * it draws the page, and must not carry the image libraries the runner needs.
 */

export type CreativeJobStatus = 'QUEUED' | 'RUNNING' | 'SUCCEEDED' | 'FAILED';

export interface CreativeJobView {
  readonly id: string;
  readonly brandId: string;
  readonly status: CreativeJobStatus;
  readonly formatKey: string;
  /** PR 4 — the person's own words and the quality, so "generate another" asks the same. */
  readonly brief: string;
  readonly quality: ImageQuality | null;
  readonly contentVariantId: string | null;
  /** PR B — whether the brand's logo is put on the image, and the headline. */
  readonly addLogo: boolean;
  readonly headline: string | null;
  /** 4b (D-627) — the colour balance asked for, and the one measured on the image. */
  readonly colourBalance: ColourBalance | null;
  readonly colourBalanceMeasured: ColourBalance | null;
  readonly assetId: string | null;
  readonly attached: boolean;
  readonly failureReason: string | null;
  readonly creditsChargedMilli: string | null;
  /** PR 4 (D-635) — what was chosen in Generate; null for an image asked for elsewhere. */
  readonly mode: ImageMode | null;
  readonly product: string | null;
  readonly styleKey: string | null;
  readonly layoutKey: string | null;
  readonly badge: string | null;
  readonly batchId: string | null;
  /** PR 4 — what was measured on the image, once it is the person's. */
  readonly brandCheck: BrandCheck | null;
  /** PR 4 — a failed image's charge: owed back, or given back and how much. */
  readonly refund: 'due' | 'done' | null;
  readonly creditsRefundedMilli: string | null;
  readonly createdAt: string;
  readonly completedAt: string | null;
}

export interface JobRow {
  readonly id: string;
  readonly workspaceId: string;
  readonly brandId: string;
  readonly requestedByUserId: string | null;
  readonly idempotencyKey: string;
  readonly brief: string;
  readonly formatKey: string;
  readonly quality: string | null;
  readonly contentVariantId: string | null;
  readonly addLogo: boolean;
  readonly headline: string | null;
  /** 4b (D-627) — JSON columns, read through `colourBalanceOf`. */
  readonly colourBalance?: unknown;
  readonly colourBalanceMeasured?: unknown;
  readonly status: string;
  readonly attempts: number;
  readonly assetId: string | null;
  readonly creditsChargedMilli: bigint | null;
  readonly attachedAt: Date | null;
  readonly failureReason: string | null;
  readonly mode: string | null;
  readonly product: string | null;
  readonly styleKey: string | null;
  readonly layoutKey: string | null;
  readonly badge: string | null;
  readonly batchId: string | null;
  readonly brandCheck?: unknown;
  readonly refundState: string | null;
  readonly creditsRefundedMilli: bigint | null;
  readonly createdAt: Date;
  readonly completedAt: Date | null;
}

export function viewOf(row: JobRow): CreativeJobView {
  return {
    id: row.id,
    brandId: row.brandId,
    status: row.status as CreativeJobStatus,
    formatKey: row.formatKey,
    brief: row.brief,
    quality: row.quality as ImageQuality | null,
    contentVariantId: row.contentVariantId,
    addLogo: row.addLogo,
    headline: row.headline,
    colourBalance: colourBalanceOf(row.colourBalance ?? null),
    // Shown only once the image is the person's, like the image itself.
    colourBalanceMeasured:
      row.status === 'SUCCEEDED'
        ? measuredColourBalanceOf(row.colourBalanceMeasured ?? null)
        : null,
    // The image is the person's only once the job has SUCCEEDED: a RUNNING job
    // waiting for the check, or a FAILED one the check refused, names none.
    assetId: row.status === 'SUCCEEDED' ? row.assetId : null,
    attached: row.attachedAt !== null,
    failureReason: row.failureReason,
    creditsChargedMilli:
      row.creditsChargedMilli === null ? null : row.creditsChargedMilli.toString(),
    mode: row.mode as ImageMode | null,
    product: row.product,
    styleKey: row.styleKey,
    layoutKey: row.layoutKey,
    badge: row.badge,
    batchId: row.batchId,
    brandCheck: row.status === 'SUCCEEDED' ? brandCheckOf(row.brandCheck ?? null) : null,
    refund: row.refundState === 'DUE' ? 'due' : row.refundState === 'DONE' ? 'done' : null,
    creditsRefundedMilli: row.creditsRefundedMilli?.toString() ?? null,
    createdAt: row.createdAt.toISOString(),
    completedAt: row.completedAt?.toISOString() ?? null,
  };
}

export interface RecentCreativeJobs {
  readonly userId: string;
  readonly brandId: string;
  readonly contentVariantIds?: readonly string[];
  readonly unfinishedOnly?: boolean;
  /** PR 4 — finished images from Generate (not from a post), as its page shows them. */
  readonly finishedOnly?: boolean;
  readonly limit?: number;
}

export async function recentCreativeJobs(
  db: TenantScopedClient,
  workspaceId: string,
  input: RecentCreativeJobs,
): Promise<readonly CreativeJobView[]> {
  const rows = await db.creativeGenerationJob.findMany({
    where: {
      workspaceId,
      brandId: input.brandId,
      requestedByUserId: input.userId,
      ...(input.contentVariantIds
        ? { contentVariantId: { in: [...input.contentVariantIds] } }
        : {}),
      ...(input.unfinishedOnly ? { status: { in: ['QUEUED', 'RUNNING'] } } : {}),
      ...(input.finishedOnly
        ? { status: 'SUCCEEDED', assetId: { not: null }, contentVariantId: null }
        : {}),
    },
    orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    take: Math.min(input.limit ?? 10, 50),
  });
  return rows.map(viewOf);
}
