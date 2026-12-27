'use client';

import { useState } from 'react';
import { Dialog, SegmentPill } from '@brandspace/ui';
import { clockText, minuteOf } from './days';
import type { SpaceItem, SpaceItemInput, SpaceProject } from './types';
import type { Words } from './words';

/** MY SPACE (D-628) — ADD OR CHANGE A TASK OR AN EVENT. The way that needs no drag. */

const NEW_EVENT_MINUTES = 60;

export function ItemDialog({
  item,
  start,
  projects,
  busy,
  t,
  onSave,
  onClose,
  onDelete,
}: {
  /** Null is a new one, starting from `start`. */
  readonly item: SpaceItem | null;
  readonly start: SpaceItemInput;
  readonly projects: readonly SpaceProject[];
  readonly busy: boolean;
  readonly t: Words;
  readonly onSave: (input: SpaceItemInput) => void;
  readonly onClose: () => void;
  readonly onDelete: () => void;
}) {
  const [kind, setKind] = useState(start.kind);
  const [title, setTitle] = useState(start.title);
  const [date, setDate] = useState(start.date ?? '');
  const [time, setTime] = useState(start.startMinute === null ? '' : clockText(start.startMinute));
  const [length, setLength] = useState(String(start.durationMinutes ?? NEW_EVENT_MINUTES));
  const [important, setImportant] = useState(start.important);
  const [projectId, setProjectId] = useState(start.projectId ?? '');
  const event = kind === 'EVENT';

  return (
    <Dialog
      open
      onClose={onClose}
      title={
        t[
          item ? (event ? 'mySpace.item.editEvent' : 'mySpace.item.editTask') : 'mySpace.item.new'
        ] ?? ''
      }
      closeLabel={t['common.close'] ?? ''}
      testId="my-space-item-dialog"
      footer={
        <>
          {item ? (
            <button
              type="button"
              className="bsp-btn bsp-sm bsp-ghost bsp-danger"
              onClick={onDelete}
              disabled={busy}
              data-testid="my-space-item-delete"
            >
              {t['mySpace.item.delete']}
            </button>
          ) : null}
          <button
            type="submit"
            form="my-space-item-form"
            className="bsp-btn bsp-sm bsp-pur"
            disabled={busy}
            data-testid="my-space-item-save"
          >
            {t['common.save']}
          </button>
        </>
      }
    >
      <form
        id="my-space-item-form"
        className="bsp-ms-form"
        onSubmit={(submit) => {
          submit.preventDefault();
          const startMinute = date ? minuteOf(time) : null;
          onSave({
            kind,
            title,
            date: date || null,
            startMinute,
            durationMinutes: event && startMinute !== null ? Number(length) : null,
            important: !event && important,
            projectId: event ? null : projectId || null,
          });
        }}
      >
        {item ? null : (
          <div className="bsp-seg" role="group" aria-label={t['mySpace.item.kind']}>
            <SegmentPill selector='[aria-pressed="true"]' />
            {(['TASK', 'EVENT'] as const).map((value) => (
              <button
                key={value}
                type="button"
                className="bsp-ms-seg"
                aria-pressed={kind === value}
                onClick={() => setKind(value)}
                data-testid={`my-space-kind-${value.toLowerCase()}`}
              >
                {t[`mySpace.kind.${value.toLowerCase()}`]}
              </button>
            ))}
          </div>
        )}
        <label className="bsp-lbl" htmlFor="my-space-item-title">
          {t['mySpace.item.title']}
        </label>
        <input
          id="my-space-item-title"
          className="bs-control"
          dir="auto"
          required
          pattern=".*\S.*"
          title={t['mySpace.item.titleNeeded']}
          maxLength={200}
          value={title}
          onChange={(change) => setTitle(change.target.value)}
          data-testid="my-space-item-title"
        />
        <div className="bsp-ms-line">
          <span className="bsp-ms-field">
            <label className="bsp-lbl" htmlFor="my-space-item-date">
              {t[event ? 'mySpace.item.date' : 'mySpace.item.dateOptional']}
            </label>
            <input
              id="my-space-item-date"
              type="date"
              className="bs-control"
              required={event || time !== ''}
              value={date}
              onChange={(change) => setDate(change.target.value)}
              data-testid="my-space-item-date"
            />
          </span>
          <span className="bsp-ms-field">
            <label className="bsp-lbl" htmlFor="my-space-item-time">
              {t['mySpace.item.timeOptional']}
            </label>
            <input
              id="my-space-item-time"
              type="time"
              className="bs-control"
              value={time}
              onChange={(change) => setTime(change.target.value)}
              data-testid="my-space-item-time"
            />
          </span>
          {event && time !== '' ? (
            <span className="bsp-ms-field">
              <label className="bsp-lbl" htmlFor="my-space-item-length">
                {t['mySpace.item.length']}
              </label>
              <input
                id="my-space-item-length"
                type="number"
                className="bs-control"
                min={5}
                max={1440}
                step={5}
                required
                value={length}
                onChange={(change) => setLength(change.target.value)}
                data-testid="my-space-item-length"
              />
            </span>
          ) : null}
        </div>
        {event || projects.length === 0 ? null : (
          <>
            <label className="bsp-lbl" htmlFor="my-space-item-project">
              {t['mySpace.item.project']}
            </label>
            <select
              id="my-space-item-project"
              className="bs-control"
              value={projectId}
              onChange={(change) => setProjectId(change.target.value)}
              data-testid="my-space-item-project"
            >
              <option value="">{t['mySpace.item.noProject']}</option>
              {projects.map((project) => (
                <option key={project.id} value={project.id}>
                  {project.name}
                </option>
              ))}
            </select>
          </>
        )}
        {event ? null : (
          <label className="bsp-ms-check">
            <input
              type="checkbox"
              className="bsp-ms-tick"
              checked={important}
              onChange={(change) => setImportant(change.target.checked)}
              data-testid="my-space-item-important"
            />
            {t['mySpace.item.important']}
          </label>
        )}
      </form>
    </Dialog>
  );
}
