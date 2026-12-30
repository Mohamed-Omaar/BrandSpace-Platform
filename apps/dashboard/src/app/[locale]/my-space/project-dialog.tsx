'use client';

import { useEffect, useRef, useState } from 'react';
import { ChevronDownIcon, CloseIcon, Dialog, PencilIcon, PrototypeIcon } from '@brandspace/ui';
import { webAddress, webHost } from '@brandspace/collaboration/web-address';
import { PicturePicker, Pictures, type LoadMedia } from './pictures';
import { ProgressBar } from './projects-widget';
import {
  PROJECT_COLOURS,
  type SpaceItem,
  type SpaceLink,
  type SpaceProject,
  type SpaceProjectInput,
} from './types';
import { dayText, say, type Words } from './words';

/**
 * MY SPACE (D-629) — ONE PROJECT, OPEN: its goal, its links and its tasks. New
 * and Edit are the same form in the same dialog.
 *
 * UNDO IS IN HERE for what is deleted in here: a toast behind an open dialog
 * cannot be reached with the keyboard.
 */

/** Asked of the page, which answers whether it was done. */
type Asked = Promise<boolean>;

export function ProjectDialog({
  project,
  tasks,
  busy,
  undo,
  locale,
  t,
  loadMedia,
  onSave,
  onClose,
  onDelete,
  onSavePictures,
  onSaveLink,
  onDeleteLink,
  onOrderLinks,
  onAddTask,
  onEditTask,
  onToggleTask,
}: {
  /** Null is a new one. */
  readonly project: SpaceProject | null;
  readonly tasks: readonly SpaceItem[];
  readonly busy: boolean;
  readonly undo: { readonly message: string; readonly run: () => void } | null;
  readonly locale: string;
  readonly t: Words;
  /** Null for someone who may not read Media. */
  readonly loadMedia: LoadMedia | null;
  readonly onSave: (input: SpaceProjectInput) => Asked;
  readonly onClose: () => void;
  readonly onDelete: () => void;
  readonly onSavePictures: (assetIds: readonly string[]) => Asked;
  readonly onSaveLink: (linkId: string | null, input: Omit<SpaceLink, 'id'>) => Asked;
  readonly onDeleteLink: (linkId: string) => void;
  readonly onOrderLinks: (linkIds: readonly string[]) => void;
  readonly onAddTask: () => void;
  readonly onEditTask: (task: SpaceItem) => void;
  readonly onToggleTask: (task: SpaceItem) => void;
}) {
  const [editing, setEditing] = useState(project === null);
  const form = editing || project === null;
  /** The pictures ticked while choosing; null when not choosing. */
  const [picking, setPicking] = useState<readonly string[] | null>(null);
  const content = useRef<HTMLDivElement | null>(null);
  const picked = () => {
    setPicking(null);
    requestAnimationFrame(() =>
      content.current
        ?.querySelector<HTMLElement>('[data-testid="my-space-pick-pictures"]')
        ?.focus(),
    );
  };
  const done = tasks.filter((task) => task.doneAt !== null).length;
  return (
    <Dialog
      open
      onClose={onClose}
      title={
        picking
          ? (t['mySpace.pictures.pick'] ?? '')
          : project
            ? project.name
            : (t['mySpace.projects.new'] ?? '')
      }
      closeLabel={t['common.close'] ?? ''}
      testId="my-space-project-dialog"
      footer={
        picking ? (
          <>
            <button
              type="button"
              className="bsp-btn bsp-sm bsp-ghost"
              onClick={picked}
              data-testid="my-space-pictures-cancel"
            >
              {t['common.cancel']}
            </button>
            <button
              type="button"
              className="bsp-btn bsp-sm bsp-pur"
              disabled={busy}
              onClick={() => {
                void onSavePictures(picking).then((saved) => {
                  if (saved) picked();
                });
              }}
              data-testid="my-space-pictures-save"
            >
              {say(t, 'mySpace.pictures.use', { count: picking.length })}
            </button>
          </>
        ) : (
          <>
            {project ? (
              <button
                type="button"
                className="bsp-btn bsp-sm bsp-ghost bsp-danger"
                onClick={onDelete}
                disabled={busy}
                data-testid="my-space-project-delete"
              >
                {t['mySpace.item.delete']}
              </button>
            ) : null}
            {form ? (
              <button
                key="save"
                type="submit"
                form="my-space-project-form"
                className="bsp-btn bsp-sm bsp-pur"
                disabled={busy}
                data-testid="my-space-project-save"
              >
                {t['common.save']}
              </button>
            ) : (
              <button
                key="edit"
                type="button"
                className="bsp-btn bsp-sm bsp-sec"
                onClick={() => setEditing(true)}
                data-testid="my-space-project-edit"
              >
                {t['mySpace.projects.edit']}
              </button>
            )}
          </>
        )
      }
    >
      {picking && loadMedia ? (
        <PicturePicker chosen={picking} onChosen={setPicking} load={loadMedia} t={t} />
      ) : form ? (
        <ProjectForm
          project={project}
          t={t}
          onSave={(input) => {
            void onSave(input).then((saved) => {
              if (saved) setEditing(false);
            });
          }}
        />
      ) : (
        <div ref={content} className="bsp-ms-project" data-colour={project.colour}>
          {project.goal ? (
            <p className="bsp-ms-goal" dir="auto" data-testid="my-space-project-goal">
              {project.goal}
            </p>
          ) : null}
          {project.goalDate ? (
            <p className="bsp-ms-hint">
              {say(t, 'mySpace.projects.by', { date: dayText(locale, project.goalDate) })}
            </p>
          ) : null}
          {undo ? <UndoLine key={undo.message} undo={undo} t={t} /> : null}
          {loadMedia ? (
            <Pictures
              pictures={project.pictures}
              busy={busy}
              t={t}
              onPick={() => setPicking(project.pictures.map((picture) => picture.assetId))}
              onRemove={(assetId) =>
                onSavePictures(
                  project.pictures
                    .map((picture) => picture.assetId)
                    .filter((other) => other !== assetId),
                )
              }
            />
          ) : null}
          <Links
            links={project.links}
            busy={busy}
            t={t}
            onSave={onSaveLink}
            onDelete={onDeleteLink}
            onOrder={onOrderLinks}
          />
          <section className="bsp-ms-sect" aria-labelledby="my-space-project-tasks">
            <h3 id="my-space-project-tasks" className="bsp-lbl">
              {say(t, 'mySpace.projects.tasks', { done, all: tasks.length })}
            </h3>
            <ProgressBar done={done} all={tasks.length} />
            {tasks.length > 0 ? (
              <ul className="bsp-ms-plain" data-testid="my-space-project-tasks">
                {tasks.map((task) => (
                  <li key={task.id} className="bsp-ms-row" data-done={task.doneAt ? '' : undefined}>
                    <input
                      type="checkbox"
                      className="bsp-ms-tick"
                      checked={task.doneAt !== null}
                      onChange={() => onToggleTask(task)}
                      aria-label={say(t, 'mySpace.task.tick', { title: task.title })}
                    />
                    <button
                      type="button"
                      className="bsp-ms-row-go"
                      onClick={() => onEditTask(task)}
                    >
                      <span className="bsp-ms-row-t" dir="auto">
                        {task.title}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            ) : null}
            <button
              type="button"
              className="bsp-btn bsp-sm bsp-sec bsp-ms-add"
              onClick={onAddTask}
              data-testid="my-space-project-add-task"
            >
              <PrototypeIcon glyph="plus" size={14} />
              {t['mySpace.tasks.add']}
            </button>
          </section>
        </div>
      )}
    </Dialog>
  );
}

/** What was just deleted, with the way back. Focus comes here: its own row has gone. */
function UndoLine({
  undo,
  t,
}: {
  readonly undo: { readonly message: string; readonly run: () => void };
  readonly t: Words;
}) {
  const button = useRef<HTMLButtonElement | null>(null);
  useEffect(() => button.current?.focus(), []);
  return (
    <p className="bsp-ms-undo" role="status" data-testid="my-space-project-undo-line">
      {undo.message}
      <button
        ref={button}
        type="button"
        className="bsp-btn bsp-sm bsp-sec"
        onClick={undo.run}
        data-testid="my-space-project-undo"
      >
        {t['mySpace.undo']}
      </button>
    </p>
  );
}

function ProjectForm({
  project,
  t,
  onSave,
}: {
  readonly project: SpaceProject | null;
  readonly t: Words;
  readonly onSave: (input: SpaceProjectInput) => void;
}) {
  const [name, setName] = useState(project?.name ?? '');
  const [goal, setGoal] = useState(project?.goal ?? '');
  const [goalDate, setGoalDate] = useState(project?.goalDate ?? '');
  const [colour, setColour] = useState(project?.colour ?? PROJECT_COLOURS[0]);
  const first = useRef<HTMLInputElement | null>(null);
  // Edit replaced the button that was pressed.
  useEffect(() => {
    if (project) first.current?.focus();
  }, [project]);
  return (
    <form
      id="my-space-project-form"
      className="bsp-ms-form"
      onSubmit={(event) => {
        event.preventDefault();
        onSave({ name, goal, goalDate: goalDate || null, colour });
      }}
    >
      <label className="bsp-lbl" htmlFor="my-space-project-name">
        {t['mySpace.name']}
      </label>
      <input
        ref={first}
        id="my-space-project-name"
        className="bs-control"
        dir="auto"
        required
        pattern=".*\S.*"
        title={t['mySpace.nameNeeded']}
        maxLength={120}
        value={name}
        onChange={(event) => setName(event.target.value)}
        data-testid="my-space-project-name"
      />
      <label className="bsp-lbl" htmlFor="my-space-project-goal">
        {t['mySpace.projects.goal']}
      </label>
      <textarea
        id="my-space-project-goal"
        className="bs-control bsp-ms-text"
        dir="auto"
        rows={3}
        maxLength={500}
        value={goal}
        onChange={(event) => setGoal(event.target.value)}
        data-testid="my-space-project-goal-text"
      />
      <span className="bsp-ms-field">
        <label className="bsp-lbl" htmlFor="my-space-project-date">
          {t['mySpace.projects.goalDate']}
        </label>
        <input
          id="my-space-project-date"
          type="date"
          className="bs-control"
          value={goalDate}
          onChange={(event) => setGoalDate(event.target.value)}
          data-testid="my-space-project-date"
        />
      </span>
      <fieldset className="bsp-ms-colours">
        <legend className="bsp-lbl">{t['mySpace.projects.colour']}</legend>
        {PROJECT_COLOURS.map((value) => (
          <label key={value} className="bsp-ms-colour" data-colour={value}>
            <input
              type="radio"
              name="colour"
              value={value}
              checked={colour === value}
              onChange={() => setColour(value)}
              data-testid={`my-space-colour-${value}`}
            />
            <span>{t[`mySpace.colour.${value}`]}</span>
          </label>
        ))}
      </fieldset>
    </form>
  );
}

function Links({
  links,
  busy,
  t,
  onSave,
  onDelete,
  onOrder,
}: {
  readonly links: readonly SpaceLink[];
  readonly busy: boolean;
  readonly t: Words;
  readonly onSave: (linkId: string | null, input: Omit<SpaceLink, 'id'>) => Asked;
  readonly onDelete: (linkId: string) => void;
  readonly onOrder: (linkIds: readonly string[]) => void;
}) {
  /** The link in the form; a null id is a new one. */
  const [form, setForm] = useState<{
    readonly id: string | null;
    readonly name: string;
    readonly url: string;
  } | null>(null);
  const [spoken, setSpoken] = useState('');
  const add = useRef<HTMLButtonElement | null>(null);
  const nameOf = (link: SpaceLink) => link.name || webHost(link.url);

  const move = (index: number, by: 1 | -1) => {
    const link = links[index];
    const to = index + by;
    if (!link || to < 0 || to >= links.length) return;
    const ids = links.map((other) => other.id).filter((id) => id !== link.id);
    ids.splice(to, 0, link.id);
    onOrder(ids);
    setSpoken(
      say(t, 'mySpace.links.placed', { name: nameOf(link), place: to + 1, all: links.length }),
    );
  };
  const close = () => {
    setForm(null);
    requestAnimationFrame(() => add.current?.focus());
  };

  return (
    <section className="bsp-ms-sect" aria-labelledby="my-space-project-links">
      <h3 id="my-space-project-links" className="bsp-lbl">
        {t['mySpace.links.title']}
      </h3>
      {links.length > 0 ? (
        <ul className="bsp-ms-plain" data-testid="my-space-links">
          {links.map((link, index) => {
            const name = nameOf(link);
            return (
              <li key={link.id} className="bsp-ms-row" data-testid={`my-space-link-${link.id}`}>
                <a
                  className="bsp-ms-row-go"
                  href={link.url}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  <span className="bsp-ms-row-t" dir="auto">
                    {name}
                  </span>
                  {link.name ? (
                    <span className="bsp-ms-row-x">
                      <bdi dir="ltr">{webHost(link.url)}</bdi>
                    </span>
                  ) : null}
                </a>
                {/* Not `disabled` at the ends, which would drop the keyboard's place. */}
                <button
                  type="button"
                  className="bsp-ms-ib bsp-ms-up"
                  aria-label={say(t, 'mySpace.links.up', { name })}
                  aria-disabled={index === 0}
                  onClick={() => move(index, -1)}
                  data-testid={`my-space-link-up-${link.id}`}
                >
                  <ChevronDownIcon size={16} />
                </button>
                <button
                  type="button"
                  className="bsp-ms-ib"
                  aria-label={say(t, 'mySpace.links.down', { name })}
                  aria-disabled={index === links.length - 1}
                  onClick={() => move(index, 1)}
                  data-testid={`my-space-link-down-${link.id}`}
                >
                  <ChevronDownIcon size={16} />
                </button>
                <button
                  type="button"
                  className="bsp-ms-ib"
                  aria-label={say(t, 'mySpace.links.edit', { name })}
                  onClick={() => setForm(link)}
                  data-testid={`my-space-link-edit-${link.id}`}
                >
                  <PencilIcon size={16} />
                </button>
                <button
                  type="button"
                  className="bsp-ms-ib"
                  aria-label={say(t, 'mySpace.links.delete', { name })}
                  onClick={() => {
                    if (form?.id === link.id) setForm(null);
                    onDelete(link.id);
                  }}
                  data-testid={`my-space-link-delete-${link.id}`}
                >
                  <CloseIcon size={16} />
                </button>
              </li>
            );
          })}
        </ul>
      ) : null}
      <p className="bsp-ms-sr" role="status">
        {spoken}
      </p>
      {form ? (
        <LinkForm
          key={form.id ?? 'new'}
          link={form}
          busy={busy}
          t={t}
          onCancel={close}
          onSave={(input) => {
            void onSave(form.id, input).then((saved) => {
              if (saved) close();
            });
          }}
        />
      ) : (
        <button
          ref={add}
          type="button"
          className="bsp-btn bsp-sm bsp-sec bsp-ms-add"
          onClick={() => setForm({ id: null, name: '', url: '' })}
          data-testid="my-space-add-link"
        >
          <PrototypeIcon glyph="plus" size={14} />
          {t['mySpace.links.add']}
        </button>
      )}
    </section>
  );
}

function LinkForm({
  link,
  busy,
  t,
  onSave,
  onCancel,
}: {
  readonly link: Omit<SpaceLink, 'id'>;
  readonly busy: boolean;
  readonly t: Words;
  readonly onSave: (input: Omit<SpaceLink, 'id'>) => void;
  readonly onCancel: () => void;
}) {
  const [url, setUrl] = useState(link.url);
  const [name, setName] = useState(link.name);
  const [bad, setBad] = useState(false);
  const field = useRef<HTMLInputElement | null>(null);
  useEffect(() => field.current?.focus(), []);
  return (
    <form
      className="bsp-ms-form"
      onSubmit={(event) => {
        event.preventDefault();
        const wrong = webAddress(url) === null;
        setBad(wrong);
        if (wrong) field.current?.focus();
        else onSave({ name, url });
      }}
    >
      <label className="bsp-lbl" htmlFor="my-space-link-url">
        {t['mySpace.links.url']}
      </label>
      <input
        ref={field}
        id="my-space-link-url"
        className="bs-control"
        dir="ltr"
        inputMode="url"
        autoComplete="off"
        maxLength={2048}
        value={url}
        onChange={(event) => setUrl(event.target.value)}
        aria-invalid={bad || undefined}
        aria-describedby={bad ? 'my-space-link-bad' : undefined}
        data-testid="my-space-link-url"
      />
      {bad ? (
        <p id="my-space-link-bad" className="bsp-ms-bad" role="alert">
          {t['mySpace.links.bad']}
        </p>
      ) : null}
      <label className="bsp-lbl" htmlFor="my-space-link-name">
        {t['mySpace.links.name']}
      </label>
      <input
        id="my-space-link-name"
        className="bs-control"
        dir="auto"
        maxLength={120}
        value={name}
        onChange={(event) => setName(event.target.value)}
        data-testid="my-space-link-name"
      />
      <div className="bsp-ms-line">
        <button
          type="submit"
          className="bsp-btn bsp-sm bsp-pur"
          disabled={busy}
          data-testid="my-space-link-save"
        >
          {t['common.save']}
        </button>
        <button type="button" className="bsp-btn bsp-sm bsp-ghost" onClick={onCancel}>
          {t['common.cancel']}
        </button>
      </div>
    </form>
  );
}
