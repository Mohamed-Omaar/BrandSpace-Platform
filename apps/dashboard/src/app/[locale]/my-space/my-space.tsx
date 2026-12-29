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
  addReminderAction,
  createItemAction,
  deleteItemAction,
  deleteNoteAction,
  finishReminderAction,
  loadMonthAction,
  loadPicturesAction,
  openNoteAction,
  pinNoteAction,
  remindNoteAction,
  restoreItemAction,
  saveLayoutAction,
  saveNoteAction,
  searchNotesAction,
  setItemDoneAction,
  undoDoneReminderAction,
  updateItemAction,
} from './actions';
import { checklist, type ChecklistTab } from './checklist';
import { DayActions, DayTimeline } from './day-widget';
import { clockText, splitLocal } from './days';
import { createFocusStore } from './focus';
import { FocusClock, FocusWidget } from './focus-widget';
import { HabitDialog, HabitsWidget } from './habits-widget';
import { ItemDialog } from './item-dialog';
import { NoteDialog, NotesWidget } from './notes-widget';
import { ProjectDialog } from './project-dialog';
import { ProjectsWidget, progressOf } from './projects-widget';
import { QuickAddField } from './quick-add-field';
import type { QuickItem, QuickKind } from './quick-add';
import { RemindersWidget } from './reminders-widget';
import { TasksWidget } from './tasks-widget';
import { TodayWidget } from './today-widget';
import { awaited, busyDays, dayEntries, type DayEntry } from './timeline';
import type {
  SpaceHabit,
  SpaceItem,
  SpaceItemInput,
  SpaceMonth,
  SpaceNote,
  SpaceNoteText,
  SpacePost,
  SpaceProject,
  SpaceProjectInput,
  SpaceReminder,
  SpaceResult,
} from './types';
import { useHabits } from './use-habits';
import { useProjects } from './use-projects';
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
  projectId: null,
};

const inputOf = (item: SpaceItem): SpaceItemInput => ({
  kind: item.kind,
  title: item.title,
  date: item.date,
  startMinute: item.startMinute,
  durationMinutes: item.durationMinutes,
  important: item.important,
  projectId: item.projectId,
});

/** What Undo sends back of a reminder that repeats: its series, without the next time. */
const seriesOf = ({ repeat }: SpaceReminder) =>
  repeat && { repeat: repeat.repeat, date: repeat.date, minute: repeat.minute };

const byKey = <T,>(rows: readonly T[], key: (row: T) => string) =>
  new Map(rows.map((row) => [key(row), row] as const));

export function MySpace({
  locale,
  t,
  first,
  openReminders,
  seesPosts,
  firstNotes,
  firstProjects,
  seesMedia,
  firstHabits,
  personId,
  savedLayout,
  workspaceZone,
  serverNow,
  weekStartsOn,
  openNoteId,
}: {
  readonly locale: string;
  readonly t: Words;
  readonly first: SpaceMonth;
  /** Every reminder not done yet, whatever its month. */
  readonly openReminders: readonly SpaceReminder[];
  /** May they read the workspace's posts? */
  readonly seesPosts: boolean;
  readonly firstNotes: readonly SpaceNote[];
  readonly firstProjects: readonly SpaceProject[];
  /** May they read Media, and so put its pictures on a project? */
  readonly seesMedia: boolean;
  readonly firstHabits: readonly SpaceHabit[];
  /** Whose focus timer this browser is to show. */
  readonly personId: string;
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
    byKey([...openReminders, ...first.reminders], (reminder) => reminder.noteId),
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
  /** The open project; a null id is a new one. */
  const [folder, setFolder] = useState<{ readonly id: string | null } | null>(null);
  /** What was just deleted inside the open project, to be undone there. */
  const [folderUndo, setFolderUndo] = useState<{
    readonly message: string;
    readonly run: () => void;
  } | null>(null);
  const [habitForm, setHabitForm] = useState<{ readonly habit: SpaceHabit | null } | null>(null);
  const focus = useMemo(() => createFocusStore(personId), [personId]);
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

  const projects = useProjects({ locale, first: firstProjects, ask });
  const habits = useHabits({ locale, first: firstHabits, ask });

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
  // Today is always here, whatever day is being looked at.
  const thisMonth = today.slice(0, 7);
  useEffect(() => {
    void ensureMonth(thisMonth);
  }, [ensureMonth, thisMonth]);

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

  const toastUndo = (message: string, run: () => void) =>
    showToast({
      tone: 'success',
      message,
      action: { label: t['mySpace.undo'] ?? '', testId: 'my-space-undo', onAction: run },
    });
  /** Undo where the person is: inside the open project, or as a toast on the page. */
  const offerUndo = (message: string, run: () => void) => {
    if (!folder) {
      toastUndo(message, run);
      return;
    }
    setFolderUndo({
      message,
      run: () => {
        setFolderUndo(null);
        run();
      },
    });
  };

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
    offerUndo(t['mySpace.item.deleted'] ?? '', () => {
      void ask(() => restoreItemAction(locale, inputOf(item), item.doneAt !== null)).then(
        (back) => {
          if (back.ok) put(back.value);
        },
      );
    });
  };

  // --- projects and habits -------------------------------------------------------
  const setProjectOf = (ids: readonly string[], projectId: string | null) =>
    setItems((have) => {
      const next = new Map(have);
      for (const id of ids) {
        const item = next.get(id);
        if (item) next.set(id, { ...item, projectId });
      }
      return next;
    });
  const openFolder = (id: string | null) => {
    setFolderUndo(null);
    setFolder({ id });
  };
  /** Run something the open dialog waits for. */
  const whileBusy = async <T,>(run: () => Promise<T>): Promise<T> => {
    setBusy(true);
    const result = await run();
    setBusy(false);
    return result;
  };
  const saveProject = async (input: SpaceProjectInput): Promise<boolean> => {
    const saved = await whileBusy(() => projects.save(folder?.id ?? null, input));
    // Closed meanwhile stays closed.
    if (saved) setFolder((have) => have && { id: saved.id });
    return saved !== null;
  };
  const deleteProject = async (projectId: string) => {
    const receipt = await whileBusy(() => projects.remove(projectId));
    if (receipt === null) return;
    setFolder(null);
    setProjectOf(
      [...items.values()].filter((item) => item.projectId === projectId).map((item) => item.id),
      null,
    );
    toastUndo(t['mySpace.projects.deleted'] ?? '', () => {
      void projects.restore(receipt).then((taskIds) => {
        if (taskIds) setProjectOf(taskIds, projectId);
      });
    });
  };
  const deleteLink = async (projectId: string, linkId: string) => {
    const receipt = await whileBusy(() => projects.removeLink(projectId, linkId));
    if (receipt === null) return;
    offerUndo(t['mySpace.links.deleted'] ?? '', () => void projects.restoreLink(receipt));
  };
  const saveHabit = async (name: string) => {
    const habitId = habitForm?.habit?.id ?? null;
    if (await whileBusy(() => habits.save(habitId, name))) setHabitForm(null);
  };
  const deleteHabit = async (habitId: string) => {
    const receipt = await whileBusy(() => habits.remove(habitId));
    if (receipt === null) return;
    setHabitForm(null);
    toastUndo(t['mySpace.habits.deleted'] ?? '', () => void habits.restore(receipt));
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
          // The whole series as it was, not only this time of it.
          { at: from.at, timeZone: from.timeZone, repeat: seriesOf(from) },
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

  // --- one line of text ----------------------------------------------------------
  const quickAdd = async (kind: QuickKind, item: QuickItem): Promise<boolean> => {
    const { title, date, startMinute, repeat } = item;
    const added = await whileBusy(async () => {
      if (kind !== 'REMINDER') {
        const result = await ask(() =>
          createItemAction(locale, { ...NEW_TASK, kind, title, date, startMinute }),
        );
        if (result.ok) put(result.value);
        return result.ok;
      }
      const local = `${date ?? today}T${clockText(startMinute ?? 0)}`;
      const result = await ask(() =>
        addReminderAction(locale, { title, local, timeZone: zone, repeat }),
      );
      if (!result.ok) return false;
      takeNote(result.value);
      void refreshNotes(search);
      return true;
    });
    if (added) {
      showToast({
        tone: 'success',
        message: say(t, 'mySpace.quick.added', { title }),
        testId: 'my-space-added',
      });
    }
    return added;
  };
  const doneReminder = async (reminder: SpaceReminder) => {
    const result = await whileBusy(() =>
      ask(() => finishReminderAction(locale, reminder.noteId, 'done', reminder.at)),
    );
    if (!result.ok) {
      // It has moved on since the page was opened: show it as it is now.
      if (result.reason === 'moved') {
        const now = await openNoteAction(locale, reminder.noteId).catch(() => null);
        if (now?.ok) takeNote(now.value.note);
      }
      return;
    }
    takeNote(result.value);
    // The row takes the keyboard's place with it: on to the next, or to the line that adds one.
    requestAnimationFrame(() => {
      if (document.activeElement !== document.body) return;
      document
        .querySelector<HTMLElement>('[data-widget="reminders"] .bsp-ms-list input')
        ?.focus({ preventScroll: true });
    });
    toastUndo(say(t, 'mySpace.reminders.done', { title: reminder.title }), () => {
      void ask(() => undoDoneReminderAction(locale, reminder.noteId, reminder.at)).then((back) => {
        if (back.ok) takeNote(back.value);
      });
    });
  };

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
      projects: projects.list,
    }),
    [items, reminders, posts, projects.list],
  );
  const entries = useMemo(() => dayEntries(day, data, localOf), [day, data, localOf]);
  const todays = useMemo(() => dayEntries(today, data, localOf), [today, data, localOf]);
  const tasksLeft = useMemo(
    () => checklist(data.items, today).today.filter((task) => task.doneAt === null).length,
    [data.items, today],
  );
  const busyOn = useMemo(() => busyDays(data, localOf), [data, localOf]);
  const addOn = (startMinute: number | null) =>
    setEditing({ item: null, start: { ...NEW_TASK, date: day, startMinute } });
  const edit = (item: SpaceItem) => setEditing({ item, start: inputOf(item) });
  const progress = useMemo(() => progressOf(data.items), [data.items]);
  const opened = folder?.id ? (projects.byId.get(folder.id) ?? null) : null;
  const newNote = () => setOpen({ text: null, note: null });

  const waiting = open?.note?.reminder ? awaited(open.note.reminder) : null;
  return (
    <>
      <FocusClock store={focus} t={t} />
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
            id: 'today',
            title: t['mySpace.widget.name.today'] ?? '',
            body: (
              <TodayWidget
                today={today}
                nowMinute={nowMinute}
                entries={todays}
                tasksLeft={tasksLeft}
                seesPosts={seesPosts}
                locale={locale}
                t={t}
              >
                <QuickAddField
                  today={today}
                  nowMinute={nowMinute}
                  busy={busy}
                  locale={locale}
                  t={t}
                  onAdd={quickAdd}
                />
              </TodayWidget>
            ),
          },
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
                onProject={openFolder}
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
                projects={projects.byId}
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
            id: 'reminders',
            title: t['mySpace.widget.name.reminders'] ?? '',
            body: (
              <RemindersWidget
                reminders={data.reminders}
                today={today}
                busy={busy}
                localOf={localOf}
                locale={locale}
                t={t}
                onDone={(reminder) => void doneReminder(reminder)}
                onOpen={(noteId) => void openNote(noteId)}
              >
                <QuickAddField
                  only="REMINDER"
                  today={today}
                  nowMinute={nowMinute}
                  busy={busy}
                  locale={locale}
                  t={t}
                  onAdd={quickAdd}
                />
              </RemindersWidget>
            ),
          },
          {
            id: 'projects',
            title: t['mySpace.widget.name.projects'] ?? '',
            body: (
              <ProjectsWidget
                projects={projects.list}
                progress={progress}
                locale={locale}
                t={t}
                onAdd={() => openFolder(null)}
                onOpen={openFolder}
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
          {
            id: 'habits',
            title: t['mySpace.widget.name.habits'] ?? '',
            body: (
              <HabitsWidget
                habits={habits.list}
                today={today}
                locale={locale}
                t={t}
                onAdd={() => setHabitForm({ habit: null })}
                onEdit={(habit) => setHabitForm({ habit })}
                onMark={(habit, date, done) => void habits.mark(habit, date, done, zone)}
              />
            ),
          },
          {
            id: 'focus',
            title: t['mySpace.widget.name.focus'] ?? '',
            body: <FocusWidget store={focus} t={t} />,
          },
        ]}
      />

      {folder && (folder.id === null || opened) ? (
        <ProjectDialog
          project={opened}
          tasks={data.items.filter((item) => opened !== null && item.projectId === opened.id)}
          busy={busy}
          undo={folderUndo}
          locale={locale}
          t={t}
          onSave={saveProject}
          onClose={() => setFolder(null)}
          onDelete={() => {
            if (opened) void deleteProject(opened.id);
          }}
          loadMedia={
            seesMedia ? (query, cursor) => loadPicturesAction(locale, query, cursor) : null
          }
          onSavePictures={async (assetIds) =>
            opened !== null &&
            (await whileBusy(() => projects.savePictures(opened.id, assetIds))) !== null
          }
          onSaveLink={async (linkId, input) =>
            opened !== null &&
            (await whileBusy(() => projects.saveLink(opened.id, linkId, input))) !== null
          }
          onDeleteLink={(linkId) => {
            if (opened) void deleteLink(opened.id, linkId);
          }}
          onOrderLinks={(linkIds) => {
            if (opened) void projects.orderLinks(opened, linkIds);
          }}
          onAddTask={() => setEditing({ item: null, start: { ...NEW_TASK, projectId: folder.id } })}
          onEditTask={edit}
          onToggleTask={toggle}
        />
      ) : null}
      {habitForm ? (
        <HabitDialog
          habit={habitForm.habit}
          busy={busy}
          t={t}
          onSave={(name) => void saveHabit(name)}
          onClose={() => setHabitForm(null)}
          onDelete={() => {
            if (habitForm.habit) void deleteHabit(habitForm.habit.id);
          }}
        />
      ) : null}
      {editing ? (
        <ItemDialog
          item={editing.item}
          start={editing.start}
          projects={projects.list}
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
          onRemind={(local, repeat) =>
            void onNote(
              (id) => remindNoteAction(locale, id, { local, timeZone: zone, repeat }),
              'myNotes.outcome.reminder-set',
            )
          }
          onFinish={(how) =>
            void onNote(
              (id) => finishReminderAction(locale, id, how, waiting?.at),
              how === 'done' ? 'myNotes.outcome.reminder-done' : 'myNotes.outcome.reminder-cleared',
            )
          }
        />
      ) : null}
    </>
  );
}
