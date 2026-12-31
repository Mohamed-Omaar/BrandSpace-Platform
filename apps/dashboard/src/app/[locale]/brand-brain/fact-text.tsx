'use client';

import { useState, type ChangeEvent } from 'react';
import type { MessageKey } from '../../../i18n/messages';
import type { AreaItemData } from './brand-brain-view';

/**
 * D-633 — how a fact is written, read and counted on the new Brand Brain: one
 * line of text wherever the prototype-era form asked for a key, two titles and
 * two bodies. Those are still in "Details and history".
 */

const ARABIC = /[\u0600-\u06FF]/;
const LATIN = /[A-Za-z]/;

/** The stored language a typed line belongs to: its own letters, else the reader's. */
export function languageOf(text: string, locale: string): 'en' | 'ar' {
  if (ARABIC.test(text)) return 'ar';
  if (LATIN.test(text)) return 'en';
  return locale === 'ar' ? 'ar' : 'en';
}

/**
 * One line for one fact. The words are posted as `bodyEn` or `bodyAr` by the
 * language they are written in, whatever language the screen is in.
 */
export function FactInput({
  locale,
  label,
  placeholder,
  testId,
  autoFocus = false,
  multiline = false,
}: {
  readonly locale: string;
  readonly label: string;
  readonly placeholder: string;
  readonly testId: string;
  readonly autoFocus?: boolean;
  readonly multiline?: boolean;
}) {
  const [name, setName] = useState(languageOf('', locale) === 'ar' ? 'bodyAr' : 'bodyEn');
  const shared = {
    name,
    dir: 'auto' as const,
    required: true,
    placeholder,
    'aria-label': label,
    'data-testid': testId,
    // Opened by the reader's own press, so the caret goes where they are typing.
    autoFocus,
    onChange: (event: ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) =>
      setName(languageOf(event.target.value, locale) === 'ar' ? 'bodyAr' : 'bodyEn'),
  };
  return multiline ? (
    <textarea rows={3} className="bs-control bsp-bb-in" {...shared} />
  ) : (
    <input className="bs-control bsp-bb-in" {...shared} />
  );
}

/** A title that only repeats the start of the fact (a file's reader cuts one at 80 letters). */
export function titleRepeats(title: string, body: string): boolean {
  const cut = title.replace(/…$/, '').trim();
  return cut === '' || body.trim().startsWith(cut);
}

/** The fact on one line: its own title first when it says something the words do not. */
export function FactText({ title, body }: { readonly title: string; readonly body: string }) {
  if (body === '' || titleRepeats(title, body)) return <>{body || title}</>;
  return (
    <>
      <b>{title}</b> {body}
    </>
  );
}

/** The fields that change a fact in place: each language it holds, and nothing else touched. */
export function FactEditFields({
  item,
  label,
}: {
  readonly item: AreaItemData;
  readonly label: { readonly en: string; readonly ar: string };
}) {
  const { edit } = item;
  const languages = (['en', 'ar'] as const).filter((language) =>
    language === 'en' ? edit.bodyEn !== '' : edit.bodyAr !== '',
  );
  return (
    <>
      <input type="hidden" name="titleFromBody" value="1" />
      {(
        [
          ['titleEn', edit.titleEn, edit.bodyEn],
          ['titleAr', edit.titleAr, edit.bodyAr],
        ] as const
      ).map(([name, title, body]) =>
        titleRepeats(title, body) ? null : (
          <input key={name} type="hidden" name={name} value={title} />
        ),
      )}
      {(languages.length > 0 ? languages : (['en'] as const)).map((language, index) => (
        <input
          key={language}
          className="bs-control bsp-bb-in"
          name={language === 'en' ? 'bodyEn' : 'bodyAr'}
          dir={language === 'ar' ? 'rtl' : 'ltr'}
          defaultValue={language === 'en' ? edit.bodyEn : edit.bodyAr}
          aria-label={label[language]}
          required
          autoFocus={index === 0}
          data-testid={`fact-edit-${language}-${item.id}`}
        />
      ))}
    </>
  );
}

type Words = (key: MessageKey) => string;

/**
 * A counted sentence in the reader's own plural form. Every key has its plain
 * form; `.zero`, `.one`, `.two` and `.few` exist only where a language needs
 * them (English reads one and other, Arabic all five).
 */
export function counted(
  t: Words,
  forms: Readonly<Partial<Record<Intl.LDMLPluralRule, MessageKey>>> & {
    readonly other: MessageKey;
  },
  count: number,
  locale: string,
): string {
  const rule = new Intl.PluralRules(locale === 'ar' ? 'ar' : 'en').select(count);
  const key = (count === 0 ? forms.zero : undefined) ?? forms[rule] ?? forms.other;
  return t(key).replaceAll('{count}', String(count));
}
