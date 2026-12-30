import { formatLocalTime } from '@brandspace/content';
import { systemClock } from '@brandspace/shared';
import { holdsPermission, requireWorkspace } from '../../../server/customer-context';
import { brandContextFor } from '../../../server/brand-context';
import { inContentStudio } from '../../../server/content-context';
import { inPersonalSpace } from '../../../server/personal-notes-context';
import { habitOf, mySpaceMonth, noteOf, projectsOf, reminderOf } from '../../../server/my-space';
import { translator } from '../../../i18n/messages';
import { WorkspaceShell } from '../../../components/workspace-shell';
import { MySpace } from './my-space';
import '@brandspace/ui/my-space.css';

export const dynamic = 'force-dynamic';

/** Every word the page's client parts read. */
const WORDS = [
  'common.close',
  'common.cancel',
  'mySpace.subtitle',
  'mySpace.private',
  'mySpace.download',
  'mySpace.widgets',
  'mySpace.reset',
  'mySpace.allHidden',
  'mySpace.undo',
  'mySpace.moved',
  'mySpace.widget.name.today',
  'mySpace.widget.name.reminders',
  'mySpace.widget.name.day',
  'mySpace.widget.name.tasks',
  'mySpace.widget.name.notes',
  'mySpace.widget.name.projects',
  'mySpace.widget.name.habits',
  'mySpace.widget.name.focus',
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
  'mySpace.kind.project',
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
  'mySpace.item.project',
  'mySpace.item.noProject',
  'mySpace.name',
  'mySpace.nameNeeded',
  'mySpace.projects.new',
  'mySpace.projects.add',
  'mySpace.projects.edit',
  'mySpace.projects.empty',
  'mySpace.projects.goal',
  'mySpace.projects.goalDate',
  'mySpace.projects.colour',
  'mySpace.projects.by',
  'mySpace.projects.links',
  'mySpace.projects.tasks',
  'mySpace.projects.deleted',
  'mySpace.colour.purple',
  'mySpace.colour.yellow',
  'mySpace.colour.blue',
  'mySpace.colour.green',
  'mySpace.colour.red',
  'mySpace.colour.grey',
  'mySpace.links.title',
  'mySpace.links.add',
  'mySpace.links.url',
  'mySpace.links.name',
  'mySpace.links.bad',
  'mySpace.links.up',
  'mySpace.links.down',
  'mySpace.links.edit',
  'mySpace.links.delete',
  'mySpace.links.placed',
  'mySpace.links.deleted',
  'mySpace.habits.new',
  'mySpace.habits.add',
  'mySpace.habits.edit',
  'mySpace.habits.empty',
  'mySpace.habits.streak',
  'mySpace.habits.deleted',
  'mySpace.focus.focus',
  'mySpace.focus.break',
  'mySpace.focus.start',
  'mySpace.focus.pause',
  'mySpace.focus.reset',
  'mySpace.focus.minutes',
  'mySpace.focus.over.focus',
  'mySpace.focus.over.break',
  'mySpace.today.tasks',
  'mySpace.today.events',
  'mySpace.today.reminders',
  'mySpace.today.posts',
  'mySpace.today.next',
  'mySpace.today.clear',
  'mySpace.quick.label',
  'mySpace.quick.kind',
  'mySpace.quick.example',
  'mySpace.quick.exampleReminder',
  'mySpace.quick.add',
  'mySpace.quick.understood',
  'mySpace.quick.once',
  'mySpace.quick.onlyReminder',
  'mySpace.repeat.label',
  'mySpace.repeat.none',
  'mySpace.repeat.DAILY',
  'mySpace.repeat.WEEKLY',
  'mySpace.repeat.MONTHLY',
  'mySpace.pictures.title',
  'mySpace.pictures.choose',
  'mySpace.pictures.pick',
  'mySpace.pictures.use',
  'mySpace.pictures.remove',
  'mySpace.pictures.loading',
  'mySpace.pictures.none',
  'mySpace.pictures.search',
  'mySpace.pictures.noMatch',
  'mySpace.pictures.more',
  'mySpace.pictures.first',
  'mySpace.quick.noDay',
  'mySpace.quick.added',
  'mySpace.reminders.add',
  'mySpace.reminders.empty',
  'mySpace.reminders.tick',
  'mySpace.reminders.late',
  'mySpace.reminders.done',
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
  const session = await requireWorkspace(locale);
  const { customer, workspace, messageLocale } = session;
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
    await inPersonalSpace(locale, async ({ notes, space, projects, habits }) => ({
      notes: (await notes.list()).map(noteOf),
      openReminders: (await notes.openReminders()).map(reminderOf),
      layout: await space.layout(),
      projects: await projects.list(),
      habits: (await habits.list()).map(habitOf),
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
        openReminders={own.openReminders}
        seesPosts={holdsPermission(workspace, 'content.read')}
        firstNotes={own.notes}
        firstProjects={await projectsOf(session, locale, own.projects)}
        seesMedia={holdsPermission(workspace, 'assets.read')}
        firstHabits={own.habits}
        personId={customer.userId}
        savedLayout={own.layout}
        workspaceZone={timezone}
        serverNow={now.getTime()}
        weekStartsOn={weekStartsOn}
        openNoteId={/^[0-9a-f-]{36}$/i.test(asked) ? asked : null}
      />
    </WorkspaceShell>
  );
}
