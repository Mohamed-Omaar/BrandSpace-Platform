/** What My Space hands from the server to the browser: plain JSON, instants as ISO text. */

export interface SpaceItem {
  readonly id: string;
  readonly kind: 'TASK' | 'EVENT';
  readonly title: string;
  readonly date: string | null;
  readonly startMinute: number | null;
  readonly durationMinutes: number | null;
  readonly important: boolean;
  readonly doneAt: string | null;
  readonly createdAt: string;
}

export type SpaceReminderState = 'PENDING' | 'SENT' | 'DONE';

export interface SpaceReminder {
  readonly noteId: string;
  readonly title: string;
  readonly at: string;
  readonly timeZone: string;
  readonly state: SpaceReminderState;
}

export type SpacePostState = 'planned' | 'scheduled' | 'published' | 'failed' | 'proposed';

/** One of the workspace's posts, read only. */
export interface SpacePost {
  readonly key: string;
  readonly title: string;
  readonly at: string;
  /** `YYYY-MM-DDTHH:mm` in the workspace's zone — what the Calendar says. */
  readonly workspaceTime: string;
  readonly state: SpacePostState;
  readonly href: string;
}

export interface SpaceMonth {
  /** `YYYY-MM`. */
  readonly month: string;
  readonly items: readonly SpaceItem[];
  readonly reminders: readonly SpaceReminder[];
  readonly posts: readonly SpacePost[];
}

export interface SpaceNote {
  readonly id: string;
  readonly title: string;
  readonly excerpt: string;
  readonly pinned: boolean;
  readonly reminder: Omit<SpaceReminder, 'noteId' | 'title'> | null;
}

/** One note in full, for the editor. */
export interface SpaceNoteText {
  readonly id: string;
  readonly title: string;
  readonly body: string;
}

/** What the item form sends. */
export interface SpaceItemInput {
  readonly kind: 'TASK' | 'EVENT';
  readonly title: string;
  readonly date: string | null;
  readonly startMinute: number | null;
  readonly durationMinutes: number | null;
  readonly important: boolean;
}

export type SpaceFailure = 'missing' | 'invalid' | 'past' | 'moved' | 'failed';
export type SpaceResult<T> =
  { readonly ok: true; readonly value: T } | { readonly ok: false; readonly reason: SpaceFailure };
