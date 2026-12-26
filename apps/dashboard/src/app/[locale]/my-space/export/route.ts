import { NextResponse } from 'next/server';
import { systemClock } from '@brandspace/shared';
import { inPersonalSpace } from '../../../../server/personal-notes-context';

/**
 * MY SPACE (D-628) — "DOWNLOAD MY DATA": the signed-in person's OWN tasks,
 * events, page layout and notes in this workspace, as one JSON file.
 *
 * Open to every member from My Space itself, which corrects D-609's link: it
 * stood only on a settings page that owners and admins alone can open. Whose
 * data is not a question the request can ask — the workspace and the person
 * come from the session, and the database refuses every other person's rows.
 * `/notes/export` keeps working for a link already saved.
 */
export async function GET(
  _request: Request,
  { params }: { params: Promise<{ locale: string }> },
): Promise<Response> {
  const { locale } = await params;
  const own = await inPersonalSpace(locale, async ({ notes, space }, session) => ({
    workspace: session.workspace.workspaceName,
    items: await space.exportItems(),
    layout: await space.layout(),
    notes: await notes.exportAll(),
  }));
  const now = systemClock.now();
  const file = {
    kind: 'brandspace.my-space',
    version: 1,
    exportedAt: now.toISOString(),
    workspace: own.workspace,
    items: own.items.map((item) => ({
      kind: item.kind === 'TASK' ? 'task' : 'event',
      title: item.title,
      date: item.date,
      startMinute: item.startMinute,
      durationMinutes: item.durationMinutes,
      important: item.important,
      doneAt: item.doneAt?.toISOString() ?? null,
      createdAt: item.createdAt.toISOString(),
      updatedAt: item.updatedAt.toISOString(),
    })),
    layout: own.layout,
    notes: own.notes.map((note) => ({
      title: note.title,
      body: note.body,
      pinned: note.pinnedAt !== null,
      createdAt: note.createdAt.toISOString(),
      updatedAt: note.updatedAt.toISOString(),
      reminder: note.reminder
        ? {
            remindAt: note.reminder.remindAt.toISOString(),
            timeZone: note.reminder.timeZone,
            state: note.reminder.state,
          }
        : null,
    })),
  };
  return new NextResponse(`${JSON.stringify(file, null, 2)}\n`, {
    status: 200,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'content-disposition': `attachment; filename="brandspace-my-space-${now.toISOString().slice(0, 10)}.json"`,
      'cache-control': 'no-store',
      'x-content-type-options': 'nosniff',
    },
  });
}
