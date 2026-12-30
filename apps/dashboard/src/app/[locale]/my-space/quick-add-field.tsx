'use client';

import { useId, useState } from 'react';
import { PrototypeIcon, SegmentPill } from '@brandspace/ui';
import { clockText, shiftDay } from './days';
import { readQuick, settleQuick, type QuickItem, type QuickKind } from './quick-add';
import { dayText, say, type Words } from './words';

const KINDS = ['TASK', 'EVENT', 'REMINDER'] as const satisfies readonly QuickKind[];

/** The title apart from the words around it, whichever way it reads. */
const quoted = (locale: string, title: string) =>
  locale === 'ar' ? `«\u2068${title}\u2069»` : `“\u2068${title}\u2069”`;

const HINT = {
  none: 'mySpace.quick.understood',
  other: 'mySpace.quick.once',
  kind: 'mySpace.quick.onlyReminder',
} as const;

/** What was read, in words. */
function hintOf(item: QuickItem, kind: QuickKind, today: string, locale: string, t: Words): string {
  if (item.title === '') return t['mySpace.item.titleNeeded'] ?? '';
  if (item.past) return t['mySpace.error.past'] ?? '';
  const { date, startMinute } = item;
  const day =
    date === null
      ? t['mySpace.quick.noDay']
      : date === today
        ? t['mySpace.day.today']
        : date === shiftDay(today, 1)
          ? t['mySpace.day.tomorrow']
          : dayText(locale, date);
  const what = [
    quoted(locale, item.title),
    t[`mySpace.kind.${kind.toLowerCase()}`],
    item.repeat ? t[`mySpace.repeat.${item.repeat}`] : null,
    day,
    startMinute === null ? null : clockText(startMinute),
  ]
    .filter(Boolean)
    .join(locale === 'ar' ? '، ' : ', ');
  return say(t, HINT[item.once ?? 'none'], { what });
}

/** MY SPACE (D-631) — ONE LINE TO ADD ANYTHING. What was understood is said before it is saved. */
export function QuickAddField({
  only = null,
  today,
  nowMinute,
  busy,
  locale,
  t,
  onAdd,
}: {
  /** A field for one kind has no choice of kind. */
  readonly only?: QuickKind | null;
  readonly today: string;
  readonly nowMinute: number;
  readonly busy: boolean;
  readonly locale: string;
  readonly t: Words;
  readonly onAdd: (kind: QuickKind, item: QuickItem) => Promise<boolean>;
}) {
  const [line, setLine] = useState('');
  const [chosen, setChosen] = useState<QuickKind | null>(null);
  const hint = useId();
  const read = readQuick(line, today, nowMinute);
  // Only a reminder repeats, so a line that says to is one, until a kind is chosen.
  const kind = only ?? chosen ?? (read.repeat ? 'REMINDER' : 'TASK');
  const item = settleQuick(read, kind, today, nowMinute);
  const typed = line.trim() !== '';
  const ready = item.title !== '' && !item.past;
  const id = only ? 'my-space-quick-reminder' : 'my-space-quick';
  return (
    <form
      className="bsp-ms-quick"
      onSubmit={(event) => {
        event.preventDefault();
        if (busy || !ready) return;
        void onAdd(kind, item).then((saved) => {
          // What was typed while it was being saved stays.
          if (saved) setLine((now) => (now === line ? '' : now));
        });
      }}
      data-testid={id}
    >
      <div className="bsp-ms-quick-row">
        <input
          className="bs-control"
          dir="auto"
          value={line}
          maxLength={200}
          autoComplete="off"
          onChange={(event) => setLine(event.target.value)}
          placeholder={t[only ? 'mySpace.quick.exampleReminder' : 'mySpace.quick.example']}
          aria-label={t[only ? 'mySpace.reminders.add' : 'mySpace.quick.label']}
          aria-describedby={typed ? hint : undefined}
          data-testid={`${id}-line`}
        />
        {only ? null : (
          <div className="bsp-seg" role="group" aria-label={t['mySpace.quick.kind']}>
            <SegmentPill selector='[aria-pressed="true"]' />
            {KINDS.map((value) => (
              <button
                key={value}
                type="button"
                className="bsp-ms-seg"
                aria-pressed={kind === value}
                onClick={() => setChosen(value)}
                data-testid={`${id}-${value.toLowerCase()}`}
              >
                {t[`mySpace.kind.${value.toLowerCase()}`]}
              </button>
            ))}
          </div>
        )}
        <button
          type="submit"
          className="bsp-btn bsp-sm bsp-pur"
          disabled={busy || !ready}
          aria-label={only ? t['mySpace.reminders.add'] : undefined}
          data-testid={`${id}-add`}
        >
          {only ? <PrototypeIcon glyph="plus" size={16} /> : t['mySpace.quick.add']}
        </button>
      </div>
      <p id={hint} className="bsp-ms-hint" role="status" data-testid={`${id}-hint`}>
        {typed ? hintOf(item, kind, today, locale, t) : ''}
      </p>
    </form>
  );
}
