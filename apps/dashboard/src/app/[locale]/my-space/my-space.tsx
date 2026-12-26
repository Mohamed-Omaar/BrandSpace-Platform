'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { DropdownMenu, PrototypeIcon, showToast } from '@brandspace/ui';
import { formatLocalTime, instantForIntent } from '@brandspace/content/timezone';
import {
  DEFAULT_SPACE_LAYOUT,
  SPACE_WIDGETS,
  type SpaceLayout,
} from '@brandspace/collaboration/space-layout';
import { detectedTimeZone } from '../../../components/browser-time-zone';
import {
  createItemAction,
  deleteItemAction,
  deleteNoteAction,
  finishReminderAction,
  loadMonthAction,
  openNoteAction,
  pinNoteAction,
  remindNoteAction,
  saveLayoutAction,
  saveNoteAction,
  searchNotesAction,
  setItemDoneAction,
  updateItemAction,
} from './actions';
import type { ChecklistTab } from './checklist';
import { DayActions, DayTimeline } from './day-widget';
import { clockText, splitLocal } from './days';
import { ItemDialog } from './item-dialog';
import { NoteDialog, NotesWidget } from './notes-widget';
import { TasksWidget } from './tasks-widget';
import { busyDays, dayEntries, type DayEntry } from './timeline';
import type {
  SpaceItem,
  SpaceItemInput,
  SpaceMonth,
  SpaceNote,
  SpaceNoteText,
  SpacePost,
  SpaceReminder,
  SpaceResult,
} from './types';
import { WidgetGrid } from './widget-grid';
import { dayText, failureText, say, type Words } from './words';

/**
 * MY SPACE (D-628) — THE PAGE.
 *
 * It starts on the workspace's clock, which is all the server knows, and moves
 * to the person's own as soon as the browser says what it is. A change shows at
 * once and is put back, with the reason, if the server refuses it.
 */

const NEW_TASK: SpaceItemInput = {
  kind: 'TASK',
  title: '',
  date: null,
  startMinute: null,
  durationMinutes: null,
  important: false,
};

const inputOf = (item: SpaceItem): SpaceItemInput => ({
  kind: item.kind,
  title: item.title,
  date: item.date,
  startMinute: item.startMinute,
  durationMinutes: item.durationMinutes,
  important: item.important,
});

const byKey = <T,>(rows: readonly T[], key: (row: T) => string) =>
  new Map(rows.map((row) => [key(row), row] as const));

export function MySpace({
  locale,
  t,
  first,
  firstNotes,
  savedLayout,
  workspaceZone,
  serverNow,
  weekStartsOn,
  openNoteId,
}: {
  readonly locale: string;
  readonly t: Words;
  readonly first: SpaceMonth;
  readonly firstNotes: readonly SpaceNote[];
  readonly savedLayout: SpaceLayout | null;
  readonly workspaceZone: string;
  /** Milliseconds, so the first paint is the same on both sides. */
  readonly serverNow: number;
  readonly weekStartsOn: number;
  /** A reminder's link opens its note. */
  readonly openNoteId: string | null;
}) {
  const [zone, setZone] = useState(workspaceZone);
  const [now, setNow] = useState(serverNow);
  const [items, setItems] = useState<ReadonlyMap<string, SpaceItem>>(() =>
    byKey(first.items, (item) => item.id),
  );
  const [reminders, setReminders] = useState<ReadonlyMap<string, SpaceReminder>>(() =>
    byKey(first.reminders, (reminder) => reminder.noteId),
  );
  const [posts, setPosts] = useState<ReadonlyMap<string, SpacePost>>(() =>
    byKey(first.posts, (post) => post.key),
  );
  const [notes, setNotes] = useState(firstNotes);
  const [search, setSearch] = useState('');
  const [layout, setLayout] = useState(savedLayout ?? DEFAULT_SPACE_LAYOUT);
  const [tab, setTab] = useState<ChecklistTab>('today');
  const [picked, setPicked] = useState<string | null>(null);
  const [narrow, setNarrow] = useState(false);
  const [busy, setBusy] = useState(false);
  const [editing, setEditing] = useState<{
    readonly item: SpaceItem | null;
    readonly start: SpaceItemInput;
  } | null>(null);
  const [open, setOpen] = useState<{
    readonly text: SpaceNoteText | null;
    readonly note: SpaceNote | null;
  } | null>(null);
  const loaded = useRef(new Set([first.month]));

  useEffect(() => {
    const detected = detectedTimeZone();
    if (detected) setZone(detected);
    const tick = () => setNow(Date.now());
    tick();
    const timer = window.setInterval(tick, 20_000);
    const phone = window.matchMedia('(max-width: 767.98px)');
    const measure = () => setNarrow(phone.matches);
    measure();
    phone.addEventListener('change', measure);
    return () => {
      window.clearInterval(timer);
      phone.removeEventListener('change', measure);
    };
  }, []);

  const localOf = useCallback((at: string) => formatLocalTime(new Date(at), zone), [zone]);
  const nowIso = new Date(now).toISOString();
  const { day: today, minute: nowMinute } = splitLocal(localOf(nowIso));
  const day = picked ?? today;
  const zoneDiffers = localOf(nowIso) !== formatLocalTime(new Date(now), workspaceZone);

  const fail = useCallback(
    (result: { readonly ok: false; readonly reason: Parameters<typeof failureText>[1] }) =>
      showToast({
        tone: 'error',
        message: failureText(t, result.reason),
        testId: 'my-space-error',
      }),
    [t],
  );
  /** Ask the server, or say that it could not be reached. */
  const ask = useCallback(
    async <T,>(run: () => Promise<SpaceResult<T>>): Promise<SpaceResult<T>> => {
      const result = await run().catch(() => ({ ok: false as const, reason: 'failed' as const }));
      if (!result.ok) fail(result);
      return result;
    },
    [fail],
  );

  const month = day.slice(0, 7);
  const ensureMonth = useCallback(
    async (wanted: string) => {
      if (loaded.current.has(wanted)) return;
      loaded.current.add(wanted);
      const result = await ask(() => loadMonthAction(locale, wanted));
      if (!result.ok) {
        loaded.current.delete(wanted);
        return;
      }
      const { value } = result;
      // What is already here is at least as new: it may have just been changed.
      setItems((have) => new Map([...byKey(value.items, (item) => item.id), ...have]));
      setReminders((have) => new Map([...byKey(value.reminders, (r) => r.noteId), ...have]));
      setPosts((have) => new Map([...have, ...byKey(value.posts, (post) => post.key)]));
    },
    [ask, locale],
  );
  useEffect(() => {
    void ensureMonth(month);
  }, [ensureMonth, month]);

  // --- items -----------------------------------------------------------------
  const put = (item: SpaceItem) => setItems((have) => new Map(have).set(item.id, item));
  const drop = (id: string) => setItems((have) => new Map([...have].filter(([key]) => key !== id)));

  /** Show `next` now; keep the server's answer, or put `item` back. */
  const change = async (
    item: SpaceItem,
    next: SpaceItem,
    run: () => Promise<SpaceResult<SpaceItem>>,
  ): Promise<SpaceItem | null> => {
    put(next);
    const result = await ask(run);
    // An answer that comes after a newer change leaves the newer one alone.
    setItems((have) =>
      have.get(item.id) === next
        ? new Map(have).set(item.id, result.ok ? result.value : item)
        : have,
    );
    return result.ok ? result.value : null;
  };
  const toggle = (item: SpaceItem) => {
    const done = item.doneAt === null;
    void change(item, { ...item, doneAt: done ? nowIso : null }, () =>
      setItemDoneAction(locale, item.id, done),
    );
  };
  const setImportant = (item: SpaceItem) =>
    void change(item, { ...item, important: !item.important }, () =>
      updateItemAction(locale, item.id, { important: !item.important }),
    );

  const saveItem = async (input: SpaceItemInput) => {
    setBusy(true);
    const current = editing?.item ?? null;
    const { kind: _kind, ...patch } = input;
    const result = await ask(() =>
      current ? updateItemAction(locale, current.id, patch) : createItemAction(locale, input),
    );
    setBusy(false);
    if (!result.ok) return;
    put(result.value);
    setEditing(null);
    if (!current && result.value.kind === 'TASK') {
      setTab(result.value.date !== null && result.value.date <= today ? 'today' : 'later');
    }
  };
  const deleteItem = async (item: SpaceItem) => {
    setBusy(true);
    const result = await ask(() => deleteItemAction(locale, item.id));
    setBusy(false);
    if (!result.ok) return;
    drop(item.id);
    setEditing(null);
    showToast({
      tone: 'success',
      message: t['mySpace.item.deleted'] ?? '',
      action: {
        label: t['mySpace.undo'] ?? '',
        testId: 'my-space-undo',
        onAction: () => {
          void ask(() =>
            createItemAction(locale, { ...inputOf(item), done: item.doneAt !== null }),
          ).then((back) => {
            if (back.ok) put(back.value);
          });
        },
      },
    });
  };

  // --- moving on the timeline -------------------------------------------------
  const moved = (minute: number, undo: () => void) =>
    showToast({
      tone: 'success',
      message: say(t, 'mySpace.moved', { time: clockText(minute) }),
      testId: 'my-space-moved',
      action: { label: t['mySpace.undo'] ?? '', testId: 'my-space-undo', onAction: undo },
    });

  const putReminder = (reminder: SpaceReminder) => {
    setReminders((have) => new Map(have).set(reminder.noteId, reminder));
    const { noteId, title: _title, ...rest } = reminder;
    setNotes((have) =>
      have.map((note) => (note.id === noteId ? { ...note, reminder: rest } : note)),
    );
  };
  /** The note as the server has it now, wherever it is shown. */
  const takeNote = (note: SpaceNote) => {
    setNotes((have) => have.map((other) => (other.id === note.id ? note : other)));
    setReminders((have) => {
      const next = new Map(have);
      if (note.reminder)
        next.set(note.id, { noteId: note.id, title: note.title, ...note.reminder });
      else next.delete(note.id);
      return next;
    });
  };

  const moveReminder = async (from: SpaceReminder, minute: number) => {
    const local = `${day}T${clockText(minute)}`;
    const at = instantForIntent(local, zone);
    if (at) putReminder({ ...from, at: at.toISOString(), timeZone: zone });
    const result = await ask(() =>
      remindNoteAction(locale, from.noteId, { local, timeZone: zone }, from.at),
    );
    if (!result.ok || !result.value.reminder) {
      putReminder(from);
      return;
    }
    takeNote(result.value);
    const movedTo = result.value.reminder.at;
    moved(minute, () => {
      void ask(() =>
        remindNoteAction(
          locale,
          from.noteId,
          { at: from.at, timeZone: from.timeZone },
          // Only while it is still where the move put it.
          movedTo,
        ),
      ).then((back) => {
        if (back.ok) takeNote(back.value);
      });
    });
  };

  const moveItem = async (item: SpaceItem, minute: number) => {
    const to = await change(item, { ...item, startMinute: minute }, () =>
      updateItemAction(locale, item.id, { startMinute: minute }),
    );
    if (!to) return;
    moved(minute, () => {
      const back = { ...to, startMinute: item.startMinute };
      void change(to, back, () =>
        updateItemAction(locale, item.id, { startMinute: item.startMinute }),
      );
    });
  };

  const onMove = (entry: DayEntry, minute: number) => {
    if (entry.type === 'item') void moveItem(entry.item, minute);
    if (entry.type === 'reminder') void moveReminder(entry.reminder, minute);
  };

  // --- notes -------------------------------------------------------------------
  const refreshNotes = useCallback(
    async (query: string) => {
      const result = await ask(() => searchNotesAction(locale, query));
      if (result.ok) setNotes(result.value);
    },
    [ask, locale],
  );
  const searchTimer = useRef<number | undefined>(undefined);
  const onSearch = (query: string) => {
    setSearch(query);
    window.clearTimeout(searchTimer.current);
    searchTimer.current = window.setTimeout(() => void refreshNotes(query), 250);
  };
  const openNote = useCallback(
    async (noteId: string) => {
      const result = await ask(() => openNoteAction(locale, noteId));
      if (result.ok) {
        const { note, ...text } = result.value;
        setOpen({ text, note });
      }
    },
    [ask, locale],
  );
  const askedFor = useRef<string | null>(null);
  useEffect(() => {
    if (!openNoteId || askedFor.current === openNoteId) return;
    askedFor.current = openNoteId;
    void openNote(openNoteId);
  }, [openNote, openNoteId]);

  /** Run something on the open note, then show the note as it is now. */
  const onNote = async (run: (noteId: string) => Promise<SpaceResult<SpaceNote>>, said: string) => {
    if (!open?.note) return;
    const noteId = open.note.id;
    setBusy(true);
    const result = await ask(() => run(noteId));
    setBusy(false);
    if (!result.ok) return;
    takeNote(result.value);
    setOpen((have) => (have ? { ...have, note: result.value } : have));
    if (said) showToast({ tone: 'success', message: t[said] ?? '' });
    void refreshNotes(search);
  };
  const saveNote = async (input: { readonly title: string; readonly body: string }) => {
    setBusy(true);
    const result = await ask(() => saveNoteAction(locale, open?.text?.id ?? null, input));
    setBusy(false);
    if (!result.ok) return;
    takeNote(result.value);
    setOpen(null);
    showToast({ tone: 'success', message: t['myNotes.outcome.note-saved'] ?? '' });
    void refreshNotes(search);
  };
  const deleteNote = async (noteId: string) => {
    setBusy(true);
    const result = await ask(() => deleteNoteAction(locale, noteId));
    setBusy(false);
    if (!result.ok) return;
    setOpen(null);
    setNotes((have) => have.filter((note) => note.id !== noteId));
    setReminders((have) => new Map([...have].filter(([key]) => key !== noteId)));
    showToast({ tone: 'success', message: t['myNotes.outcome.note-deleted'] ?? '' });
  };

  // --- layout -------------------------------------------------------------------
  const barRef = useRef<HTMLDivElement | null>(null);
  const saveTimer = useRef<number | undefined>(undefined);
  const unsaved = useRef<SpaceLayout | null>(null);
  const flushLayout = useCallback(() => {
    window.clearTimeout(saveTimer.current);
    const next = unsaved.current;
    unsaved.current = null;
    if (next) void ask(() => saveLayoutAction(locale, next));
  }, [ask, locale]);
  const onLayout = useCallback(
    (next: SpaceLayout) => {
      setLayout(next);
      unsaved.current = next;
      // Hiding a widget takes its menu with it: focus goes to where it comes back.
      requestAnimationFrame(() => {
        if (document.activeElement === document.body && next.hidden.length > 0) {
          barRef.current?.querySelector('button')?.focus();
        }
      });
      // Held arrow keys are one change, not twenty.
      window.clearTimeout(saveTimer.current);
      saveTimer.current = window.setTimeout(flushLayout, 300);
    },
    [flushLayout],
  );
  useEffect(() => {
    window.addEventListener('pagehide', flushLayout);
    return () => {
      window.removeEventListener('pagehide', flushLayout);
      flushLayout();
    };
  }, [flushLayout]);

  // --- drawing --------------------------------------------------------------------
  const data = useMemo(
    () => ({
      items: [...items.values()],
      reminders: [...reminders.values()],
      posts: [...posts.values()],
    }),
    [items, reminders, posts],
  );
  const entries = useMemo(() => dayEntries(day, data, localOf), [day, data, localOf]);
  const busyOn = useMemo(() => busyDays(data, localOf), [data, localOf]);
  const addOn = (startMinute: number | null) =>
    setEditing({ item: null, start: { ...NEW_TASK, date: day, startMinute } });
  const edit = (item: SpaceItem) => setEditing({ item, start: inputOf(item) });
  const newNote = () => setOpen({ text: null, note: null });

  const waiting = open?.note?.reminder;
  return (
    <>
      <div ref={barRef} className="bsp-ms-bar">
        <p className="bsp-ms-hint">{t['mySpace.private']}</p>
        <a
          href={`/${locale}/my-space/export`}
          download
          className="bsp-btn bsp-sm bsp-ghost"
          data-testid="my-space-download"
        >
          {t['mySpace.download']}
        </a>
        <DropdownMenu
          label={t['mySpace.widgets'] ?? ''}
          triggerContent={t['mySpace.widgets']}
          testId="my-space-widgets"
        >
          {SPACE_WIDGETS.map((id) => {
            const shown = !layout.hidden.includes(id);
            return (
              <button
                key={id}
                type="button"
                role="menuitemcheckbox"
                aria-checked={shown}
                className="bsp-ms-mi"
                onClick={() =>
                  onLayout({
                    ...layout,
                    hidden: shown
                      ? [...layout.hidden, id]
                      : layout.hidden.filter((other) => other !== id),
                  })
                }
                data-testid={`my-space-show-${id}`}
              >
                {t[`mySpace.widget.name.${id}`]}
              </button>
            );
          })}
          <button
            type="button"
            role="menuitem"
            className="bsp-ms-mi"
            onClick={() => onLayout(DEFAULT_SPACE_LAYOUT)}
            data-testid="my-space-reset"
          >
            {t['mySpace.reset']}
          </button>
        </DropdownMenu>
      </div>

      {layout.hidden.length === SPACE_WIDGETS.length ? (
        <p className="bsp-ms-empty" data-testid="my-space-all-hidden">
          {t['mySpace.allHidden']}
        </p>
      ) : null}

      <WidgetGrid
        layout={layout}
        onLayout={onLayout}
        t={t}
        widgets={[
          {
            id: 'day',
            title: day === today ? (t['mySpace.day.title'] ?? '') : dayText(locale, day),
            actions: (
              <DayActions
                day={day}
                today={today}
                busy={busyOn}
                weekStartsOn={weekStartsOn}
                locale={locale}
                t={t}
                onDay={(next) => setPicked(next === today ? null : next)}
                onMonth={(next) => void ensureMonth(next)}
                onAdd={() => addOn(null)}
              />
            ),
            body: (
              <DayTimeline
                day={day}
                nowMinute={day === today ? nowMinute : null}
                entries={entries}
                narrow={narrow}
                locale={locale}
                zone={zone}
                zoneDiffers={zoneDiffers}
                t={t}
                onAddAt={addOn}
                onEdit={edit}
                onToggle={toggle}
                onNote={(noteId) => void openNote(noteId)}
                onMove={onMove}
              />
            ),
          },
          {
            id: 'tasks',
            title: t['mySpace.widget.name.tasks'] ?? '',
            body: (
              <TasksWidget
                items={data.items}
                today={today}
                tab={tab}
                locale={locale}
                t={t}
                onTab={setTab}
                onAdd={() =>
                  setEditing({
                    item: null,
                    start: { ...NEW_TASK, date: tab === 'later' ? null : today },
                  })
                }
                onEdit={edit}
                onToggle={toggle}
                onImportant={setImportant}
              />
            ),
          },
          {
            id: 'notes',
            title: t['mySpace.widget.name.notes'] ?? '',
            actions: (
              <button
                type="button"
                className="bsp-ms-ib"
                aria-label={t['myNotes.new']}
                onClick={newNote}
                data-testid="my-space-new-note"
              >
                <PrototypeIcon glyph="plus" size={16} />
              </button>
            ),
            body: (
              <NotesWidget
                notes={notes}
                search={search}
                locale={locale}
                zone={zone}
                t={t}
                onSearch={onSearch}
                onOpen={(noteId) => void openNote(noteId)}
              />
            ),
          },
        ]}
      />

      {editing ? (
        <ItemDialog
          item={editing.item}
          start={editing.start}
          busy={busy}
          t={t}
          onSave={(input) => void saveItem(input)}
          onClose={() => setEditing(null)}
          onDelete={() => {
            if (editing.item) void deleteItem(editing.item);
          }}
        />
      ) : null}
      {open ? (
        <NoteDialog
          key={open.text?.id ?? 'new'}
          text={open.text}
          note={open.note}
          zone={zone}
          locale={locale}
          reminderLocal={waiting?.state === 'PENDING' ? localOf(waiting.at) : ''}
          busy={busy}
          t={t}
          onSave={(input) => void saveNote(input)}
          onClose={() => setOpen(null)}
          onPin={(pinned) => void onNote((id) => pinNoteAction(locale, id, pinned), '')}
          onDelete={() => {
            if (open.note) void deleteNote(open.note.id);
          }}
          onRemind={(local) =>
            void onNote(
              (id) => remindNoteAction(locale, id, { local, timeZone: zone }),
              'myNotes.outcome.reminder-set',
            )
          }
          onFinish={(how) =>
            void onNote(
              (id) => finishReminderAction(locale, id, how),
              how === 'done' ? 'myNotes.outcome.reminder-done' : 'myNotes.outcome.reminder-cleared',
            )
          }
        />
      ) : null}
    </>
  );
}
