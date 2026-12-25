import { formatLocalTime } from '@brandspace/content';
import { systemClock } from '@brandspace/shared';
import { requireWorkspace } from '../../../server/customer-context';
import { brandContextFor } from '../../../server/brand-context';
import { inContentStudio } from '../../../server/content-context';
import { inPersonalSpace } from '../../../server/personal-notes-context';
import { mySpaceMonth, noteOf } from '../../../server/my-space';
import { translator } from '../../../i18n/messages';
import { WorkspaceShell } from '../../../components/workspace-shell';
import { MySpace } from './my-space';
import '@brandspace/ui/my-space.css';

export const dynamic = 'force-dynamic';

/** Every word the page's client parts read. */
const WORDS = [
  'common.close',
  'mySpace.subtitle',
  'mySpace.private',
  'mySpace.download',
  'mySpace.widgets',
  'mySpace.reset',
  'mySpace.allHidden',
  'mySpace.undo',
  'mySpace.moved',
  'mySpace.widget.name.day',
  'mySpace.widget.name.tasks',
  'mySpace.widget.name.notes',
  'mySpace.widget.grip',
  'mySpace.widget.options',
  'mySpace.widget.placed',
  'mySpace.widget.up',
  'mySpace.widget.down',
  'mySpace.widget.back',
  'mySpace.widget.forward',
  'mySpace.widget.wider',
  'mySpace.widget.narrower',
  'mySpace.widget.taller',
  'mySpace.widget.shorter',
  'mySpace.widget.hide',
  'mySpace.day.title',
  'mySpace.day.today',
  'mySpace.day.tomorrow',
  'mySpace.day.previous',
  'mySpace.day.next',
  'mySpace.day.pick',
  'mySpace.day.previousMonth',
  'mySpace.day.nextMonth',
  'mySpace.day.hasItems',
  'mySpace.day.add',
  'mySpace.day.anyTime',
  'mySpace.day.region',
  'mySpace.day.now',
  'mySpace.day.empty',
  'mySpace.day.zone',
  'mySpace.kind.task',
  'mySpace.kind.event',
  'mySpace.kind.reminder',
  'mySpace.post.planned',
  'mySpace.post.scheduled',
  'mySpace.post.published',
  'mySpace.post.failed',
  'mySpace.post.proposed',
  'mySpace.post.workspaceTime',
  'mySpace.task.tick',
  'mySpace.task.important',
  'mySpace.tasks.which',
  'mySpace.tasks.today',
  'mySpace.tasks.later',
  'mySpace.tasks.done',
  'mySpace.tasks.add',
  'mySpace.tasks.late',
  'mySpace.tasks.empty.today',
  'mySpace.tasks.empty.later',
  'mySpace.tasks.empty.done',
  'mySpace.item.new',
  'mySpace.item.kind',
  'mySpace.item.editTask',
  'mySpace.item.editEvent',
  'mySpace.item.title',
  'mySpace.item.titleNeeded',
  'mySpace.item.date',
  'mySpace.item.dateOptional',
  'mySpace.item.timeOptional',
  'mySpace.item.length',
  'mySpace.item.important',
  'mySpace.item.delete',
  'mySpace.item.deleted',
  'mySpace.note.edit',
  'mySpace.error.missing',
  'mySpace.error.invalid',
  'mySpace.error.past',
  'mySpace.error.moved',
  'mySpace.error.failed',
  'myNotes.private',
  'myNotes.search',
  'myNotes.new',
  'myNotes.empty',
  'myNotes.noMatch',
  'myNotes.untitled',
  'myNotes.titleLabel',
  'myNotes.bodyLabel',
  'myNotes.save',
  'myNotes.delete',
  'myNotes.pin',
  'myNotes.unpin',
  'myNotes.pinned',
  'myNotes.reminder.label',
  'myNotes.reminder.set',
  'myNotes.reminder.clear',
  'myNotes.reminder.at',
  'myNotes.reminder.sent',
  'myNotes.reminder.done',
  'myNotes.reminder.markDone',
  'myNotes.outcome.note-saved',
  'myNotes.outcome.note-deleted',
  'myNotes.outcome.reminder-set',
  'myNotes.outcome.reminder-cleared',
  'myNotes.outcome.reminder-done',
  'common.save',
  'calendar.wd.0',
  'calendar.wd.1',
  'calendar.wd.2',
  'calendar.wd.3',
  'calendar.wd.4',
  'calendar.wd.5',
  'calendar.wd.6',
] as const;

/**
 * MY SPACE (D-628) — ONE PERSON'S PRIVATE PAGE IN ONE WORKSPACE.
 *
 * OPEN TO EVERY MEMBER, so it asks for the session and no permission: what a
 * person reads here is their own (`inPersonalSpace`, workspace AND user), and
 * the workspace's posts are read only for a member who holds `content.read`,
 * inside their brand scope (`mySpaceMonth`).
 *
 * DESIGN-SYSTEM EXTENSION (CLAUDE.md §4.2; contract §6.3.91): the prototype
 * draws no such page. Cards, buttons, segments, menus, dialogs, toasts and
 * fields are the platform's own; the grid and the timeline are the two new
 * arrangements of them.
 */
export default async function MySpacePage({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { locale } = await params;
  const query = await searchParams;
  const { customer, workspace, messageLocale } = await requireWorkspace(locale);
  const t = translator(messageLocale);
  const now = systemClock.now();

  const { timezone, weekStartsOn } = await inContentStudio(
    workspace.workspaceId,
    async (services) => {
      const row = await services.db.workspace.findUniqueOrThrow({
        where: { id: workspace.workspaceId },
        select: { timezone: true, weekStartsOn: true },
      });
      // A9 — the workspace's own week start, or the activated configuration's.
      const start = row.weekStartsOn ?? (await services.policy()).calendar.weekStartsOn;
      return { timezone: row.timezone, weekStartsOn: start };
    },
  );
  const [first, own, brandContext] = [
    await mySpaceMonth(locale, formatLocalTime(now, timezone).slice(0, 7)),
    await inPersonalSpace(locale, async ({ notes, space }) => ({
      notes: (await notes.list()).map(noteOf),
      layout: await space.layout(),
    })),
    await brandContextFor(workspace, '/my-space'),
  ];
  const words = Object.fromEntries(WORDS.map((key) => [key, t(key)]));
  const asked = typeof query['note'] === 'string' ? query['note'] : '';

  return (
    <WorkspaceShell
      brandContext={brandContext}
      locale={locale}
      activePath="/my-space"
      heading={t('nav.mySpace')}
      description={t('mySpace.subtitle')}
      workspaceName={workspace.workspaceName}
      roleName={locale === 'ar' ? workspace.roleNameAr : workspace.roleNameEn}
      customerName={customer.email}
      permissionKeys={workspace.permissionKeys}
    >
      <MySpace
        locale={locale}
        t={words}
        first={first}
        firstNotes={own.notes}
        savedLayout={own.layout}
        workspaceZone={timezone}
        serverNow={now.getTime()}
        weekStartsOn={weekStartsOn}
        openNoteId={/^[0-9a-f-]{36}$/i.test(asked) ? asked : null}
      />
    </WorkspaceShell>
  );
}
