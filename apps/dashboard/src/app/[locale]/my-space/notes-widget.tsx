'use client';

import { useState } from 'react';
import { BellIcon, Dialog } from '@brandspace/ui';
import { REPEATS, type Repeat } from '@brandspace/shared/repeat';
import { awaited } from './timeline';
import type { SpaceNote, SpaceNoteText, SpaceReminder } from './types';
import { say, type Words } from './words';

/**
 * MY SPACE (D-628) — MY NOTES, the same notes as Notes → My notes
 * (`PersonalNotesService`, D-609): one store, read and written here too, so a
 * member who may not open Notes still has theirs.
 */

export function reminderText(
  t: Words,
  locale: string,
  zone: string,
  given: Pick<SpaceReminder, 'at' | 'state' | 'repeat'>,
): string {
  const reminder = awaited(given);
  if (reminder.state === 'DONE') return t['myNotes.reminder.done'] ?? '';
  const time = new Intl.DateTimeFormat(locale === 'ar' ? 'ar-u-nu-latn' : 'en-US', {
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
    timeZone: zone,
  }).format(new Date(reminder.at));
  const text = say(t, reminder.state === 'SENT' ? 'myNotes.reminder.sent' : 'myNotes.reminder.at', {
    time,
  });
  const every = reminder.repeat ? t[`mySpace.repeat.${reminder.repeat.repeat}`] : null;
  return every ? `${text} · ${every}` : text;
}

export function NotesWidget({
  notes,
  search,
  locale,
  zone,
  t,
  onSearch,
  onOpen,
}: {
  readonly notes: readonly SpaceNote[];
  readonly search: string;
  readonly locale: string;
  readonly zone: string;
  readonly t: Words;
  readonly onSearch: (search: string) => void;
  readonly onOpen: (noteId: string) => void;
}) {
  return (
    <div className="bsp-ms-list">
      <input
        type="search"
        className="bs-control"
        value={search}
        maxLength={200}
        onChange={(event) => onSearch(event.target.value)}
        placeholder={t['myNotes.search']}
        aria-label={t['myNotes.search']}
        data-testid="my-space-notes-search"
      />
      {notes.length === 0 ? (
        <p className="bsp-ms-empty" data-testid="my-space-notes-empty">
          {t[search ? 'myNotes.noMatch' : 'myNotes.empty']}
        </p>
      ) : (
        <ul className="bsp-ms-rows" data-testid="my-space-notes">
          {notes.map((note) => (
            <li key={note.id} className="bsp-ms-row">
              <button
                type="button"
                className="bsp-ms-row-go"
                onClick={() => onOpen(note.id)}
                data-testid={`my-space-note-${note.id}`}
              >
                <span className="bsp-ms-row-t" dir="auto">
                  {note.title || t['myNotes.untitled']}
                </span>
                {note.excerpt ? (
                  <span className="bsp-ms-row-x" dir="auto">
                    {note.excerpt}
                  </span>
                ) : null}
                {note.pinned || note.reminder ? (
                  <span className="bsp-ms-row-s">
                    {note.pinned ? <span>{t['myNotes.pinned']}</span> : null}
                    {note.reminder ? (
                      <span className="bsp-ms-bell">
                        <BellIcon size={12} />
                        {reminderText(t, locale, zone, note.reminder)}
                      </span>
                    ) : null}
                  </span>
                ) : null}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/**
 * One note. CLOSING KEEPS WHAT WAS TYPED: Escape, the cross and Save all save a
 * changed note, so a long note is never lost to a stray key.
 */
export function NoteDialog({
  text,
  note,
  zone,
  locale,
  reminderLocal,
  busy,
  t,
  onSave,
  onClose,
  onPin,
  onDelete,
  onRemind,
  onFinish,
}: {
  /** Null is a new note. */
  readonly text: SpaceNoteText | null;
  readonly note: SpaceNote | null;
  readonly zone: string;
  readonly locale: string;
  /** The waiting reminder on the person's clock, for the field. */
  readonly reminderLocal: string;
  readonly busy: boolean;
  readonly t: Words;
  readonly onSave: (input: { readonly title: string; readonly body: string }) => void;
  readonly onClose: () => void;
  readonly onPin: (pinned: boolean) => void;
  readonly onDelete: () => void;
  readonly onRemind: (local: string, repeat: Repeat | null) => void;
  readonly onFinish: (how: 'done' | 'clear') => void;
}) {
  const [title, setTitle] = useState(text?.title ?? '');
  const [body, setBody] = useState(text?.body ?? '');
  const [when, setWhen] = useState(reminderLocal);
  const [repeat, setRepeat] = useState<Repeat | null>(note?.reminder?.repeat?.repeat ?? null);
  const changed = title !== (text?.title ?? '') || body !== (text?.body ?? '');
  const empty = title.trim() === '' && body.trim() === '';
  const leave = () => {
    if (busy) return;
    if (changed && !empty) onSave({ title, body });
    else onClose();
  };
  return (
    <Dialog
      open
      onClose={leave}
      title={t[text ? 'mySpace.note.edit' : 'myNotes.new'] ?? ''}
      description={t['myNotes.private']}
      closeLabel={t['common.close'] ?? ''}
      testId="my-space-note-dialog"
      footer={
        <>
          {note ? (
            <button
              type="button"
              className="bsp-btn bsp-sm bsp-ghost bsp-danger"
              onClick={onDelete}
              disabled={busy}
              data-testid="my-space-note-delete"
            >
              {t['myNotes.delete']}
            </button>
          ) : null}
          {note ? (
            <button
              type="button"
              className="bsp-btn bsp-sm bsp-sec"
              onClick={() => onPin(!note.pinned)}
              disabled={busy}
              data-testid="my-space-note-pin"
            >
              {t[note.pinned ? 'myNotes.unpin' : 'myNotes.pin']}
            </button>
          ) : null}
          <button
            type="submit"
            form="my-space-note-form"
            className="bsp-btn bsp-sm bsp-pur"
            disabled={busy || empty}
            data-testid="my-space-note-save"
          >
            {t['myNotes.save']}
          </button>
        </>
      }
    >
      <form
        id="my-space-note-form"
        className="bsp-ms-form"
        onSubmit={(event) => {
          event.preventDefault();
          leave();
        }}
      >
        <label className="bsp-lbl" htmlFor="my-space-note-title">
          {t['myNotes.titleLabel']}
        </label>
        <input
          id="my-space-note-title"
          className="bs-control"
          dir="auto"
          maxLength={200}
          value={title}
          onChange={(event) => setTitle(event.target.value)}
          data-testid="my-space-note-title"
        />
        <label className="bsp-lbl" htmlFor="my-space-note-body">
          {t['myNotes.bodyLabel']}
        </label>
        <textarea
          id="my-space-note-body"
          className="bs-control bsp-ms-text"
          dir="auto"
          rows={8}
          maxLength={20_000}
          value={body}
          onChange={(event) => setBody(event.target.value)}
          data-testid="my-space-note-body"
        />
      </form>
      {note ? (
        <form
          className="bsp-ms-form bsp-ms-remind"
          onSubmit={(event) => {
            event.preventDefault();
            if (when) onRemind(when, repeat);
          }}
        >
          <label className="bsp-lbl" htmlFor="my-space-note-when">
            {t['myNotes.reminder.label']}
          </label>
          <div className="bsp-ms-line">
            <input
              id="my-space-note-when"
              type="datetime-local"
              className="bs-control"
              required
              value={when}
              onChange={(event) => setWhen(event.target.value)}
              data-testid="my-space-note-when"
            />
            <select
              className="bs-control"
              value={repeat ?? ''}
              onChange={(event) =>
                setRepeat(REPEATS.find((value) => value === event.target.value) ?? null)
              }
              aria-label={t['mySpace.repeat.label']}
              data-testid="my-space-note-repeat"
            >
              <option value="">{t['mySpace.repeat.none']}</option>
              {REPEATS.map((value) => (
                <option key={value} value={value}>
                  {t[`mySpace.repeat.${value}`]}
                </option>
              ))}
            </select>
            <button
              type="submit"
              className="bsp-btn bsp-sm bsp-sec"
              disabled={busy}
              data-testid="my-space-note-remind"
            >
              {t['myNotes.reminder.set']}
            </button>
          </div>
          {note.reminder ? (
            <div className="bsp-ms-line">
              <span className="bsp-ms-hint">{reminderText(t, locale, zone, note.reminder)}</span>
              {note.reminder.state === 'DONE' ? null : (
                <button
                  type="button"
                  className="bsp-btn bsp-sm bsp-ghost"
                  onClick={() => onFinish('done')}
                  disabled={busy}
                >
                  {t['myNotes.reminder.markDone']}
                </button>
              )}
              <button
                type="button"
                className="bsp-btn bsp-sm bsp-ghost"
                onClick={() => onFinish('clear')}
                disabled={busy}
                data-testid="my-space-note-clear"
              >
                {t['myNotes.reminder.clear']}
              </button>
            </div>
          ) : null}
        </form>
      ) : null}
    </Dialog>
  );
}
