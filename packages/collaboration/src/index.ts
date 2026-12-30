/**
 * Contextual collaboration — Phase 6 (P6-05).
 *
 * Threads attached to work, notes inside them, and mentions that name the
 * people a note is addressed to.
 *
 * DELIBERATELY NOT PART OF `@brandspace/brand-brain`. A note is what a
 * colleague said; brand knowledge is what the brand has decided is true, with
 * provenance and an authority level, and it is what every AI surface generates
 * from. Keeping them in separate packages means the absence of a path between
 * them is visible in the dependency graph rather than resting on nobody writing
 * one.
 */
export {
  NotesService,
  NOTE_MANAGE_PERMISSION,
  NOTE_PERMISSION,
  NOTE_SUBJECT_READ_PERMISSION,
  readableNoteSubjectTypes,
} from './notes';
export type {
  IncomingMention,
  NoteActor,
  NoteInbox,
  NoteInboxEntry,
  NoteRecord,
  NoteSubject,
  NoteImportance,
  NoteSubjectType,
  NoteThreadStatus,
  NoteThreadSummary,
} from './notes';
// PR D (D-609) — a person's own notes and reminders, private to them.
export {
  PersonalNotesService,
  PERSONAL_NOTE_BODY_MAX,
  PERSONAL_NOTE_LIST_MAX,
  PERSONAL_NOTE_TITLE_MAX,
  isReminderTimeZone,
  reminderRepeatOf,
} from './personal-notes';
export type {
  PersonalNoteReminderView,
  PersonalReminderInput,
  PersonalReminderRepeat,
  PersonalReminderEntry,
  PersonalNoteView,
  PersonalNotesOptions,
  ReminderState,
} from './personal-notes';
// My Space (D-628) — a person's own tasks, events and page layout, private to them.
export {
  PersonalSpaceService,
  PERSONAL_EVENT_DEFAULT_MINUTES,
  PERSONAL_ITEM_TITLE_MAX,
} from './personal-space';
export type { PersonalItemInput, PersonalItemKind, PersonalItemView } from './personal-space';
export type { PersonalSpaceOptions } from './personal-values';
// Stage 2 (D-629) — projects with their links, habits, and what Undo gives back.
export { PersonalProjectsService, PERSONAL_PICTURES_MAX } from './personal-projects';
export type {
  PersonalPictureView,
  PersonalProjectInput,
  PersonalProjectView,
  PersonalProjectsOptions,
} from './personal-projects';
export { PersonalHabitsService, PERSONAL_HABIT_DAYS } from './personal-habits';
export type { PersonalHabitView } from './personal-habits';
export { openPersonalUndo, signPersonalUndo } from './personal-undo';
export type { PersonalUndoKind, PersonalUndoPayloads } from './personal-undo';
export { DEFAULT_SPACE_LAYOUT, parseSpaceLayout, storedSpaceLayout } from './space-layout';
export type { SpaceBox, SpaceLayout, SpaceWidgetId, SpaceWidth } from './space-layout';
