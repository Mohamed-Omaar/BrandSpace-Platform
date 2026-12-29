import 'server-only';
import { withWorkspacePerson } from '@brandspace/database';
import {
  PersonalHabitsService,
  PersonalNotesService,
  PersonalProjectsService,
  PersonalSpaceService,
} from '@brandspace/collaboration';
import { holdsPermission, requireWorkspace, type WorkspaceSession } from './customer-context';

/**
 * PR D (D-609) — THE ONLY DOOR TO A PERSON'S PRIVATE DATA IN THE DASHBOARD:
 * their notes, since D-628 their My Space items and page layout, and since
 * D-629 their projects and habits.
 *
 * WHAT THEY MAY SEE IN MEDIA (D-632) comes from the same session: a project's
 * pictures are read with `assets.read` and the member's brand scope each time.
 *
 * Owner condition 4: `app.user_id` is set ONLY here, and only from the
 * SIGNED-IN SESSION — `requireWorkspace` resolves the customer from the
 * session cookie (`getCustomer`) and re-verifies their membership of the
 * workspace on every request. `withWorkspacePerson` then sets
 * `app.workspace_id` and `app.user_id` in the SAME transaction, before the
 * callback runs. No user id is ever taken from a form, a query string or a
 * header: nothing in `fn`'s inputs can change whose notes it reaches.
 */
export async function inPersonalSpace<T>(
  locale: string,
  fn: (
    own: {
      readonly notes: PersonalNotesService;
      readonly space: PersonalSpaceService;
      readonly projects: PersonalProjectsService;
      readonly habits: PersonalHabitsService;
    },
    session: WorkspaceSession,
  ) => Promise<T>,
): Promise<T> {
  const session = await requireWorkspace(locale);
  const workspaceId = session.workspace.workspaceId;
  const ownerUserId = session.customer.userId;
  return withWorkspacePerson(workspaceId, ownerUserId, (db) => {
    const options = { db, workspaceId, ownerUserId };
    return fn(
      {
        notes: new PersonalNotesService(options),
        space: new PersonalSpaceService(options),
        projects: new PersonalProjectsService({
          ...options,
          media: {
            mayRead: holdsPermission(session.workspace, 'assets.read'),
            brandScope: session.workspace.brandScope,
          },
        }),
        habits: new PersonalHabitsService(options),
      },
      session,
    );
  });
}

/** The same door, for a screen that needs the notes alone. */
export async function inPersonalNotes<T>(
  locale: string,
  fn: (notes: PersonalNotesService, session: WorkspaceSession) => Promise<T>,
): Promise<T> {
  return inPersonalSpace(locale, ({ notes }, session) => fn(notes, session));
}
