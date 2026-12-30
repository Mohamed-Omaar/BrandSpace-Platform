import 'server-only';
import { formatLocalTime, instantForIntent } from '@brandspace/content';
import { createLogger, internalErrorFields } from '@brandspace/shared';
import type {
  PersonalHabitView,
  PersonalItemView,
  PersonalNoteView,
  PersonalProjectView,
  PersonalReminderEntry,
  PersonalReminderRepeat,
} from '@brandspace/collaboration';
import type {
  SpaceHabit,
  SpaceItem,
  SpaceMonth,
  SpaceNote,
  SpacePost,
  SpacePostState,
  SpaceProject,
  SpaceReminder,
} from '../app/[locale]/my-space/types';
import { shiftDay } from '../app/[locale]/my-space/days';
import { holdsPermission, type WorkspaceSession } from './customer-context';
import { inContentStudio } from './content-context';
import { pictureUrls } from './media-picker';
import { inPersonalSpace } from './personal-notes-context';

/**
 * MY SPACE (D-628) — ONE MONTH OF THE DAY TIMELINE, and the open tasks.
 *
 * Two reads, kept apart on purpose. The person's own things come through
 * `inPersonalSpace` (workspace AND user, both from the session). The
 * workspace's posts come through the content services every other screen uses,
 * and only for a member who holds `content.read`, inside their brand scope;
 * they are read only here.
 *
 * TIMES LEAVE THE SERVER AS INSTANTS. Only the browser knows the person's zone,
 * so it decides which day and hour each one falls on; the window is a day wider
 * at each end so nothing is missing for any zone.
 */

const log = createLogger({ context: { component: 'dashboard.my-space' } });

const SLOT_STATE: Readonly<Record<string, SpacePostState>> = {
  PLANNED: 'planned',
  SCHEDULED: 'scheduled',
  PUBLISHING: 'scheduled',
  PUBLISHED: 'published',
  PARTIALLY_PUBLISHED: 'published',
  FAILED: 'failed',
};

export function itemOf(view: PersonalItemView): SpaceItem {
  return {
    id: view.id,
    kind: view.kind,
    title: view.title,
    date: view.date,
    startMinute: view.startMinute,
    durationMinutes: view.durationMinutes,
    important: view.important,
    doneAt: view.doneAt?.toISOString() ?? null,
    projectId: view.projectId,
    createdAt: view.createdAt.toISOString(),
  };
}

/** Projects for the page, each picture with an address made for this person now. */
export async function projectsOf(
  session: WorkspaceSession,
  locale: string,
  views: readonly PersonalProjectView[],
): Promise<SpaceProject[]> {
  const urls = await pictureUrls(
    session,
    locale,
    views.flatMap((view) => view.pictures.map((picture) => picture.assetId)),
  ).catch((error: unknown) => {
    // Media being out of reach must not take the person's projects with it.
    log.warn('project pictures could not be shown', internalErrorFields(error));
    return new Map<string, string>();
  });
  return views.map((view) => ({
    ...view,
    createdAt: view.createdAt.toISOString(),
    pictures: view.pictures.flatMap((picture) => {
      const url = urls.get(picture.assetId);
      return url ? [{ ...picture, url }] : [];
    }),
  }));
}

export const habitOf = (view: PersonalHabitView): SpaceHabit => ({
  ...view,
  createdAt: view.createdAt.toISOString(),
});

const repeatOf = (repeat: PersonalReminderRepeat | null): SpaceReminder['repeat'] =>
  repeat && { ...repeat, nextAt: repeat.nextAt.toISOString() };

/** A series as the two downloads say it (D-632). */
export const exportedRepeat = (repeat: PersonalReminderRepeat | null) =>
  repeat && {
    every: { DAILY: 'day', WEEKLY: 'week', MONTHLY: 'month' }[repeat.repeat],
    since: repeat.date,
    startMinute: repeat.minute,
    nextAt: repeat.nextAt.toISOString(),
  };

export const reminderOf = ({
  remindAt,
  repeat,
  ...entry
}: PersonalReminderEntry): SpaceReminder => ({
  ...entry,
  at: remindAt.toISOString(),
  repeat: repeatOf(repeat),
});

/** A note for the list: its first words only, never the whole text. */
export function noteOf(view: PersonalNoteView): SpaceNote {
  const lines = view.body.split('\n');
  return {
    id: view.id,
    title: view.title || (lines[0] ?? '').slice(0, 80),
    excerpt: (view.title ? view.body : lines.slice(1).join(' ')).slice(0, 160),
    pinned: view.pinnedAt !== null,
    reminder: view.reminder
      ? {
          at: view.reminder.remindAt.toISOString(),
          timeZone: view.reminder.timeZone,
          state: view.reminder.state,
          repeat: repeatOf(view.reminder.repeat),
        }
      : null,
  };
}

/** `month` is `YYYY-MM`; anything else is refused by the caller. */
export async function mySpaceMonth(locale: string, month: string): Promise<SpaceMonth> {
  const first = `${month}-01`;
  // The calendar page's own padding: a week before the month, two after its start of the next.
  const from = shiftDay(first, -7);
  const to = shiftDay(first, 38);
  const start = new Date(`${shiftDay(from, -1)}T00:00:00.000Z`);
  const end = new Date(`${shiftDay(to, 2)}T00:00:00.000Z`);

  const { own, session } = await inPersonalSpace(locale, async ({ notes, space }, session) => ({
    session,
    own: {
      items: (await space.items({ from, to })).map(itemOf),
      reminders: (await notes.remindersBetween(start, end)).map(reminderOf),
    },
  }));

  const { workspace } = session;
  if (!holdsPermission(workspace, 'content.read')) return { month, ...own, posts: [] };

  const posts = await inContentStudio(workspace.workspaceId, async (services) => {
    const calendar = await services.calendar();
    const { brandScope } = workspace;
    const slots = (await calendar.listSlots({ start, end, brandScope })).map(
      ({ slot, item }): SpacePost => ({
        key: `slot-${slot.id}`,
        title: item.title,
        at: slot.scheduledAtUtc.toISOString(),
        // Read from the instant, as the Calendar draws it.
        workspaceTime: formatLocalTime(slot.scheduledAtUtc, calendar.timezone),
        state: SLOT_STATE[slot.status] ?? 'planned',
        href: `/${locale}/content/compose?item=${item.id}`,
      }),
    );
    const proposed = await calendar.listProposed({
      from: `${shiftDay(from, -1)}T00:00`,
      to: `${shiftDay(to, 1)}T23:59`,
      brandScope,
    });
    return [
      ...slots,
      ...proposed.flatMap((item): SpacePost[] => {
        const local = item.proposedLocalTime;
        const at = local ? instantForIntent(local, calendar.timezone) : null;
        return local && at
          ? [
              {
                key: `proposed-${item.id}`,
                title: item.title,
                at: at.toISOString(),
                workspaceTime: local,
                state: 'proposed',
                href: `/${locale}/content/compose?item=${item.id}`,
              },
            ]
          : [];
      }),
    ];
  });
  return { month, ...own, posts };
}
