import type { RepeatSeries } from '@brandspace/shared/repeat';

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
  /** The project a task belongs to (D-629), or null. Never set on an event. */
  readonly projectId: string | null;
  readonly createdAt: string;
}

export type SpaceReminderState = 'PENDING' | 'SENT' | 'DONE';

export interface SpaceReminder {
  readonly noteId: string;
  readonly title: string;
  readonly at: string;
  readonly timeZone: string;
  readonly state: SpaceReminderState;
  /** One that repeats (D-632): its series, and the next time after `at`. */
  readonly repeat: (RepeatSeries & { readonly nextAt: string }) | null;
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
  readonly projectId: string | null;
}

export const PROJECT_COLOURS = ['purple', 'yellow', 'blue', 'green', 'red', 'grey'] as const;
export type SpaceProjectColour = (typeof PROJECT_COLOURS)[number];

export interface SpaceLink {
  readonly id: string;
  /** Empty when the person gave none. */
  readonly name: string;
  readonly url: string;
}

/** A picture in Media, put on a project (D-632). */
export interface SpacePicture {
  readonly assetId: string;
  readonly name: string;
  readonly url: string;
}

/** Some of the pictures there are to choose from. */
export interface SpaceMedia {
  readonly pictures: readonly SpacePicture[];
  /** Where the next ones start, or null. */
  readonly next: string | null;
}

/** What the project form sends. */
export interface SpaceProjectInput {
  readonly name: string;
  readonly goal: string;
  /** `YYYY-MM-DD`, or null. */
  readonly goalDate: string | null;
  readonly colour: SpaceProjectColour;
}

export interface SpaceProject extends SpaceProjectInput {
  readonly id: string;
  readonly links: readonly SpaceLink[];
  /** The first three stand on the folder. */
  readonly pictures: readonly SpacePicture[];
  readonly createdAt: string;
}

export interface SpaceHabit {
  readonly id: string;
  readonly name: string;
  /** The first day `days` covers. */
  readonly since: string;
  readonly days: readonly string[];
  /** How many days in a row end on the day before `since`. */
  readonly before: number;
  readonly createdAt: string;
}

export type SpaceFailure = 'missing' | 'invalid' | 'past' | 'moved' | 'failed';
export type SpaceResult<T> =
  { readonly ok: true; readonly value: T } | { readonly ok: false; readonly reason: SpaceFailure };
