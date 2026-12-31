'use client';

import Link from 'next/link';
import type { ReactNode } from 'react';
import { SubmitButton } from '../../../components/pending-submit';
import { useMessageLocale } from '../../../i18n/message-locale-context';
import { inLanguage, useT } from '../../../i18n/words-context';
import {
  archiveKnowledgeAction,
  createKnowledgeAction,
  reviewCandidateAction,
  updateKnowledgeAction,
} from './actions';
import type { AreaItemData, CandidateData, VoiceData } from './brand-brain-view';
import { FactInput } from './fact-text';

/**
 * D-633 — THE VOICE TAB: the words that describe us, how we talk, what we do
 * and what we don't, with the suggestions waiting from the brand's files beside
 * the place each would go. It replaces the Voice card of Look & voice (C4).
 *
 * ONE SOURCE OF TRUTH FOR VOICE (decision 2.b): the TONE_OF_VOICE area. Voice
 * words are the fact `voice.words`; the other TONE_OF_VOICE facts are how we
 * talk; the rules are DO_DONT facts keyed `do.*` and `dont.*`. An older rule
 * with neither prefix is listed so a person can put it on a side.
 *
 * Every change is an ordinary Brand Brain write through the same actions —
 * `brand_brain.edit`, or `brand_brain.review` for a suggestion — a new version
 * and an audit event. The design's before-and-after example is left out: there
 * is no real "before" to show.
 */
export function VoiceTab({
  locale,
  brandId,
  voice,
  suggestions,
  pending,
  canEdit,
  canReview,
  profileHref,
  onOpenArea,
  onReview,
  aiOff = false,
}: {
  readonly locale: string;
  readonly brandId: string;
  readonly voice: VoiceData;
  /** The waiting facts for Tone and the rules; empty without review rights. */
  readonly suggestions: readonly CandidateData[];
  /** How many wait, for a member who cannot review them. */
  readonly pending: { readonly tone: number; readonly rules: number };
  readonly canEdit: boolean;
  readonly canReview: boolean;
  readonly profileHref: string | null;
  /** "Details and history": that area, on the Knowledge tab. */
  readonly onOpenArea: (area: 'TONE_OF_VOICE' | 'DO_DONT') => void;
  /** A suggestion precedence refuses is settled in the queue, beside the fact it disagrees with. */
  readonly onReview: (candidateId: string) => void;
  /** Final walk (Q9) — no AI task can run, so nothing "reads" the voice yet. */
  readonly aiOff?: boolean;
}) {
  const t = useT();
  const tone = suggestions.filter((entry) => entry.area === 'TONE_OF_VOICE');
  const rules = suggestions.filter((entry) => entry.area === 'DO_DONT');
  const unfiled = rules.filter((entry) => entry.needsSide);
  const filed = (side: 'do.' | 'dont.') =>
    rules.filter((entry) => !entry.needsSide && entry.itemKey.startsWith(side));
  const shared = { locale, brandId, canEdit };
  const suggest = (entries: readonly CandidateData[]) =>
    entries.map((entry) => (
      <Suggestion key={entry.id} locale={locale} candidate={entry} onReview={onReview} />
    ));

  return (
    <div className="bsp-bb-voice" data-testid="voice-card">
      <section className="bsp-card bsp-bb-vtop">
        <h2>{t('bb.voice.head')}</h2>
        {aiOff ? null : <p>{t('bb.voice.sub')}</p>}
        <Words locale={locale} brandId={brandId} voice={voice} canEdit={canEdit} />
      </section>

      <div className="bsp-bb-v3">
        <Lines
          {...shared}
          testId="voice-tone"
          title={t('bb.voice.tone')}
          empty={t('bb.voice.toneEmpty')}
          placeholder={t('bb.voice.tonePh')}
          addLabel={t('bb.voice.addTone')}
          items={voice.tone}
          area="TONE_OF_VOICE"
          prefix="tone."
          suggestions={suggest(tone)}
          waiting={canReview ? 0 : pending.tone}
          onOpen={() => onOpenArea('TONE_OF_VOICE')}
        />
        <Lines
          {...shared}
          testId="voice-do"
          title={t('bb.voice.do')}
          empty={t('bb.voice.doEmpty')}
          placeholder={t('bb.voice.doPh')}
          addLabel={t('bb.voice.addDo')}
          items={voice.dos}
          area="DO_DONT"
          prefix="do."
          suggestions={suggest(filed('do.'))}
          waiting={canReview ? 0 : pending.rules}
          onOpen={() => onOpenArea('DO_DONT')}
        />
        <Lines
          {...shared}
          testId="voice-dont"
          title={t('bb.voice.dont')}
          empty={t('bb.voice.dontEmpty')}
          placeholder={t('bb.voice.dontPh')}
          addLabel={t('bb.voice.addDont')}
          items={voice.donts}
          area="DO_DONT"
          prefix="dont."
          suggestions={suggest(filed('dont.'))}
          waiting={0}
          onOpen={() => onOpenArea('DO_DONT')}
        />
      </div>

      {unfiled.length > 0 ? (
        <section className="bsp-card bsp-bb-vcard" data-testid="voice-rule-suggestions">
          <h3>{t('bb.voice.suggestedRules')}</h3>
          <p className="bsp-bb-vnote">{t('bb.voice.suggestedRulesNote')}</p>
          <div className="bsp-bb-lines">{suggest(unfiled)}</div>
        </section>
      ) : null}
      {voice.unsorted.length > 0 ? (
        <section className="bsp-card bsp-bb-vcard" data-testid="voice-unsorted">
          <h3>{t('bb.voice.unsorted')}</h3>
          <p className="bsp-bb-vnote">{t('bb.voice.unsortedNote')}</p>
          <div className="bsp-bb-lines">
            {voice.unsorted.map((item) => (
              <Line key={item.id} locale={locale} area="DO_DONT" item={item} canEdit={canEdit} />
            ))}
          </div>
        </section>
      ) : null}

      <p className="bsp-bb-vnote" data-testid="voice-look-note">
        {t('bb.voice.lookNote')}{' '}
        {profileHref ? (
          <Link href={profileHref} data-testid="voice-open-profile">
            {t('bb.openProfile')}
          </Link>
        ) : null}
      </p>
    </div>
  );
}

/**
 * Round 5 (F3) — ONE CHIP PER WORD, each with its own "×", and one "Add a word"
 * field. The words are still the one `voice.words` fact, in the reader's
 * language; each press is an ordinary update that writes that language's list
 * and leaves the other as it was.
 */
function Words({
  locale,
  brandId,
  voice,
  canEdit,
}: {
  readonly locale: string;
  readonly brandId: string;
  readonly voice: VoiceData;
  readonly canEdit: boolean;
}) {
  const messageLocale = useMessageLocale(locale);
  const t = useT();
  const language: 'en' | 'ar' = messageLocale === 'ar' ? 'ar' : 'en';
  const own = voice.words
    ? language === 'ar'
      ? voice.words.edit.bodyAr
      : voice.words.edit.bodyEn
    : '';
  const words = wordsIn(own || (voice.words ? voice.words.body || voice.words.title : ''));
  const saveWords = (next: readonly string[]) => {
    const text = [...new Set(next)].join(language === 'ar' ? '، ' : ', ');
    const form = new FormData();
    for (const [key, value] of [
      ['locale', locale],
      ['brandId', brandId],
      ['area', 'TONE_OF_VOICE'],
      ['tab', 'voice'],
      ['titleEn', inLanguage('en', 'bb.voice.words')],
      ['titleAr', inLanguage('ar', 'bb.voice.words')],
      ['bodyEn', language === 'en' ? text : (voice.words?.edit.bodyEn ?? '')],
      ['bodyAr', language === 'ar' ? text : (voice.words?.edit.bodyAr ?? '')],
    ] as const) {
      form.set(key, value);
    }
    if (voice.words) form.set('itemId', voice.words.id);
    else form.set('itemKey', 'voice.words');
    return voice.words ? updateKnowledgeAction(form) : createKnowledgeAction(form);
  };
  return (
    <div className="bsp-bb-words" data-testid="voice-words">
      <h3>{t('bb.voice.wordsTitle')}</h3>
      <div className="bsp-bb-chips">
        <span className="bsp-bb-chips" data-testid="voice-words-value">
          {words.length === 0 ? (
            <span className="bsp-bb-vnote">{t('bb.voice.wordsEmpty')}</span>
          ) : (
            words.map((word, index) => (
              <span key={`${word}-${index}`} className="bsp-chip bsp-vc-word" dir="auto">
                {word}
                {canEdit ? (
                  <form action={() => saveWords(words.filter((_, i) => i !== index))}>
                    <SubmitButton
                      className="bsp-vc-word-x"
                      aria-label={`${t('bb.voice.wordRemove')} ${word}`}
                      data-testid={`voice-words-remove-${index}`}
                    />
                  </form>
                ) : null}
              </span>
            ))
          )}
        </span>
        {canEdit ? (
          <form
            action={(data) => saveWords([...words, ...wordsIn(String(data.get('word') ?? ''))])}
            className="bsp-bb-wordadd"
            data-testid="voice-words-form"
          >
            <input
              name="word"
              dir="auto"
              className="bs-control bsp-bb-in"
              placeholder={t('bb.voice.wordAdd')}
              aria-label={t('bb.voice.wordAdd')}
              data-testid={`voice-words-${language}`}
              required
            />
            <SubmitButton className="bsp-btn bsp-sm bsp-sec" data-testid="voice-words-save">
              {t('studio.tagAdd')}
            </SubmitButton>
          </form>
        ) : null}
      </div>
    </div>
  );
}

/** One column: its facts, the suggestions for it, and one line to add another. */
function Lines({
  testId,
  title,
  empty,
  placeholder,
  addLabel,
  items,
  area,
  prefix,
  suggestions,
  waiting,
  onOpen,
  locale,
  brandId,
  canEdit,
}: {
  readonly testId: string;
  readonly title: string;
  readonly empty: string;
  readonly placeholder: string;
  readonly addLabel: string;
  readonly items: readonly AreaItemData[];
  readonly area: string;
  /** `tone.`, `do.` or `dont.` — the key prefix a new line is filed under. */
  readonly prefix: 'tone.' | 'do.' | 'dont.';
  readonly suggestions: readonly ReactNode[];
  readonly waiting: number;
  readonly onOpen: () => void;
  readonly locale: string;
  readonly brandId: string;
  readonly canEdit: boolean;
}) {
  const t = useT();
  return (
    <section className="bsp-card bsp-bb-vcard" data-testid={testId}>
      <header>
        <h3>{title}</h3>
        <button
          type="button"
          className="bsp-bb-link"
          aria-label={`${t('bb.details')}: ${title}`}
          onClick={onOpen}
          data-testid={`${testId}-open-area`}
        >
          {t('bb.details')}
        </button>
      </header>
      <div className="bsp-bb-lines">
        {items.map((item) => (
          <Line
            key={item.id}
            locale={locale}
            area={area}
            item={item}
            canEdit={canEdit}
            sign={prefix === 'tone.' ? null : prefix}
          />
        ))}
        {suggestions}
        {items.length === 0 && suggestions.length === 0 ? (
          <p className="bsp-bb-vnote">{empty}</p>
        ) : null}
        {waiting > 0 ? (
          <button
            type="button"
            className="bsp-chip bsp-vc-pending"
            onClick={onOpen}
            data-testid={`${testId}-waiting`}
          >
            {t('bb.voice.waiting').replace('{count}', String(waiting))}
          </button>
        ) : null}
      </div>
      {canEdit ? (
        <form
          action={createKnowledgeAction}
          className="bsp-bb-lineadd"
          data-testid={`${testId}-add`}
        >
          <input type="hidden" name="locale" value={locale} />
          <input type="hidden" name="brandId" value={brandId} />
          <input type="hidden" name="area" value={area} />
          <input type="hidden" name="tab" value="voice" />
          <input type="hidden" name="itemKeyPrefix" value={prefix} />
          <input type="hidden" name="titleFromBody" value="1" />
          <FactInput
            locale={locale}
            label={addLabel}
            placeholder={placeholder}
            testId={`${testId}-add-text`}
          />
          <SubmitButton
            className="bsp-btn bsp-sm bsp-sec"
            aria-label={addLabel}
            data-testid={`${testId}-add-submit`}
          >
            {t('studio.tagAdd')}
          </SubmitButton>
        </form>
      ) : null}
    </section>
  );
}

function Line({
  locale,
  area,
  item,
  canEdit,
  sign = null,
}: {
  readonly locale: string;
  readonly area: string;
  readonly item: AreaItemData;
  readonly canEdit: boolean;
  readonly sign?: 'do.' | 'dont.' | null;
}) {
  const t = useT();
  const text = item.body || item.title;
  return (
    <div
      className="bsp-bb-ln"
      data-expired={item.expired ? 'true' : undefined}
      data-testid={`voice-rule-${item.id}`}
    >
      {sign ? (
        <i aria-hidden="true" data-sign={sign === 'do.' ? 'do' : 'dont'}>
          {sign === 'do.' ? '✓' : '×'}
        </i>
      ) : null}
      <span dir="auto">
        {text}
        {item.expired ? <small>{t('bb.expired')}</small> : null}
      </span>
      {canEdit ? (
        <form action={archiveKnowledgeAction}>
          <input type="hidden" name="locale" value={locale} />
          <input type="hidden" name="area" value={area} />
          <input type="hidden" name="tab" value="voice" />
          <input type="hidden" name="itemId" value={item.id} />
          <SubmitButton
            className="bsp-vc-word-x"
            aria-label={`${t('bb.archive')}: ${text}`}
            title={t('bb.archive')}
            data-testid={`voice-remove-${item.id}`}
          />
        </form>
      ) : null}
    </div>
  );
}

/** A fact waiting for review, beside the place it would go: add it, or say no. */
function Suggestion({
  locale,
  candidate,
  onReview,
}: {
  readonly locale: string;
  readonly candidate: CandidateData;
  readonly onReview: (candidateId: string) => void;
}) {
  const t = useT();
  const { id } = candidate;
  const decide = (decision: 'accept' | 'reject', label: string, side?: 'do' | 'dont') => (
    <form action={reviewCandidateAction}>
      <input type="hidden" name="locale" value={locale} />
      <input type="hidden" name="area" value={candidate.area} />
      <input type="hidden" name="tab" value="voice" />
      <input type="hidden" name="candidateId" value={id} />
      <input type="hidden" name="decision" value={decision} />
      {side ? <input type="hidden" name="fileAs" value={side} /> : null}
      <SubmitButton
        className={`bsp-btn bsp-sm ${decision === 'accept' ? 'bsp-pur' : 'bsp-ghost'}`}
        data-testid={`voice-${decision}${side ? `-${side}` : ''}-${id}`}
      >
        {label}
      </SubmitButton>
    </form>
  );
  return (
    <div className="bsp-bb-ln" data-suggested="true" data-testid={`voice-suggestion-${id}`}>
      <span>
        <small>
          {candidate.source === 'MEMBER' ? candidate.proposedBy : t('bb.voice.suggested')}
          {candidate.replaced ? ` · ${t('bb.q.disagrees')}` : ''}
        </small>
        <span dir="auto">{candidate.body || candidate.title}</span>
      </span>
      <span className="bsp-bb-ln-a">
        {!candidate.acceptAllowed || candidate.replaced ? (
          // Both facts are read side by side before one replaces the other.
          <button
            type="button"
            className="bsp-btn bsp-sm bsp-sec"
            data-testid={`voice-review-${id}`}
            onClick={() => onReview(id)}
          >
            {t('bb.intelReview')}
          </button>
        ) : candidate.needsSide ? (
          <>
            {decide('accept', t('bb.voice.do'), 'do')}
            {decide('accept', t('bb.voice.dont'), 'dont')}
          </>
        ) : (
          decide('accept', t('studio.tagAdd'))
        )}
        {decide('reject', t('bb.q.no'))}
      </span>
    </div>
  );
}

/** The words of a `voice.words` text, split where a person separates them. */
function wordsIn(text: string): string[] {
  return text
    .split(/[,،]/)
    .map((word) => word.trim())
    .filter((word) => word !== '');
}
