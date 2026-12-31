'use client';

import { useEffect, useId, useState, type ReactNode, type Ref } from 'react';
import { SegmentPill } from '@brandspace/ui';
import { SubmitButton } from '../../../components/pending-submit';
import { useT } from '../../../i18n/words-context';
import {
  acceptConfidentCandidatesAction,
  archiveKnowledgeAction,
  createKnowledgeAction,
  reviewCandidateAction,
  updateKnowledgeAction,
} from './actions';
import type {
  AreaItemData,
  BrandBrainPermissions,
  CandidateData,
  MissingQuestionData,
} from './brand-brain-view';
import { FactInput, titleRepeats } from './fact-text';

/**
 * D-633 — "NEXT UP": ONE QUEUE for everything Brand Brain is waiting on a
 * person for, one at a time. It replaces the "What's missing" row, the "To
 * review" banner and the review card.
 *
 *   - A FACT TO REVIEW (D4): the words, where they came from, where they go,
 *     the confidence in words and why, and what the source says. Beside an
 *     approved fact it disagrees with, both are shown. Where precedence refuses
 *     the replacement (decision 2.a, D-65) "Yes, use it" is not offered: say
 *     no, or edit the approved fact. A rule from a file does not say which side
 *     it is on, so the reviewer picks "we do" or "we don't".
 *   - AN EXPIRED FACT: still true asks for its new end date, or none.
 *   - A MISSING ANSWER (Q19): the key question, and one line to answer it.
 *
 * "Later" only moves on; it writes nothing. Every write is the action it always
 * was, with its own permission, version and audit event.
 */

export interface ConfidentPreviewEntry {
  readonly id: string;
  readonly title: string;
  readonly areaLabel: string;
  readonly confidenceLabel: string;
}

export interface ExpiredFactData {
  readonly area: string;
  readonly areaLabel: string;
  readonly item: AreaItemData;
}

export type QueueFilter = 'all' | 'review' | 'missing';

type Entry =
  | { readonly key: string; readonly kind: 'review'; readonly candidate: CandidateData }
  | { readonly key: string; readonly kind: 'expired'; readonly expired: ExpiredFactData }
  | { readonly key: string; readonly kind: 'missing'; readonly question: MissingQuestionData };

const CONFIDENCE_PILL: Readonly<Record<CandidateData['confidenceLevel'], string>> = {
  high: 'bsp-pill bsp-p-ok',
  medium: 'bsp-pill bsp-p-warn',
  low: 'bsp-pill bsp-p-bad',
};

export function NextUp({
  ref,
  locale,
  brandId,
  today,
  permissions,
  candidates,
  pendingTotal,
  expired,
  missing,
  confident,
  filter,
  onFilter,
  focusId,
  onEditFact,
}: {
  readonly ref?: Ref<HTMLElement>;
  readonly locale: string;
  readonly brandId: string;
  /** Today in the workspace's calendar: the first day a new end date may be. */
  readonly today: string;
  readonly permissions: BrandBrainPermissions;
  /** The facts waiting, oldest first; empty without review rights. */
  readonly candidates: readonly CandidateData[];
  /** Every fact waiting, including any beyond the ones loaded here. */
  readonly pendingTotal: number;
  readonly expired: readonly ExpiredFactData[];
  readonly missing: readonly MissingQuestionData[];
  readonly confident: readonly ConfidentPreviewEntry[];
  readonly filter: QueueFilter;
  readonly onFilter: (next: QueueFilter) => void;
  /** `?candidate=`, or an area's "Review": this fact comes first. */
  readonly focusId: string | null;
  readonly onEditFact: (area: string, itemId: string) => void;
}) {
  const t = useT();
  const titleId = useId();
  const [later, setLater] = useState<readonly string[]>([]);
  const [bulk, setBulk] = useState<'confident' | 'all' | null>(null);

  const reviews: readonly Entry[] = [
    ...(permissions.review
      ? candidates.map((candidate): Entry => ({ key: candidate.id, kind: 'review', candidate }))
      : []),
    ...(permissions.edit
      ? expired.map((entry): Entry => ({ key: entry.item.id, kind: 'expired', expired: entry }))
      : []),
  ];
  const questions: readonly Entry[] = permissions.edit
    ? missing.map((question): Entry => ({
        key: `q:${question.itemKey}`,
        kind: 'missing',
        question,
      }))
    : [];
  const shown =
    filter === 'review' ? reviews : filter === 'missing' ? questions : [...reviews, ...questions];
  // What was put off goes to the end, in the order it was put off.
  const place = (entry: Entry) =>
    entry.key === focusId && !later.includes(entry.key) ? -2 : later.indexOf(entry.key);
  const current = [...shown].sort((a, b) => place(a) - place(b))[0];

  const reviewCount =
    (permissions.review ? pendingTotal : 0) + (permissions.edit ? expired.length : 0);
  const total = reviewCount + questions.length;
  const tabs: readonly (readonly [QueueFilter, string, number])[] = [
    ['all', t('bb.q.all'), total],
    ['review', t('bb.toReview'), reviewCount],
    ['missing', t('bb.q.missing'), questions.length],
  ];
  /*
   * "Approve all" lists what a plain yes would settle: never a fact precedence
   * refuses, and never a rule nobody has put on a side.
   */
  const plain = candidates
    .filter((entry) => entry.acceptAllowed && !entry.needsSide)
    .map((entry) => ({
      id: entry.id,
      title: entry.title || entry.itemKey,
      areaLabel: entry.areaLabel,
      confidenceLabel: entry.confidenceLabel,
    }));

  const postpone = shown.length > 1 && current ? () => setLater([...later, current.key]) : null;

  return (
    <section
      ref={ref}
      className="bsp-card bsp-bb-next"
      aria-labelledby={titleId}
      data-testid="next-up"
    >
      <header className="bsp-bb-next-h">
        <h2 id={titleId}>{t('bb.q.title')}</h2>
        {permissions.review || permissions.edit ? (
          <div className="bsp-seg" role="group" aria-label={t('bb.q.filter')}>
            <SegmentPill selector='[aria-pressed="true"]' />
            {tabs.map(([id, label, count]) => (
              <button
                key={id}
                type="button"
                className="bsp-seg-item"
                aria-pressed={filter === id}
                data-testid={`queue-${id}`}
                onClick={() => {
                  setBulk(null);
                  onFilter(id);
                }}
              >
                {label} <span className="bsp-ltr bsp-bb-next-n">{count}</span>
              </button>
            ))}
          </div>
        ) : null}
        {permissions.review && plain.length > 0 ? (
          <span className="bsp-bb-next-b">
            {confident.length > 0 ? (
              <button
                type="button"
                className="bsp-bb-link"
                aria-expanded={bulk === 'confident'}
                data-testid="accept-confident-open"
                onClick={() => setBulk(bulk === 'confident' ? null : 'confident')}
              >
                {t('bb.acceptConfident').replace('{count}', String(confident.length))}
              </button>
            ) : null}
            <button
              type="button"
              className="bsp-bb-link"
              aria-expanded={bulk === 'all'}
              data-testid="approve-all-open"
              onClick={() => setBulk(bulk === 'all' ? null : 'all')}
            >
              {t('bb.approveAll')}
            </button>
          </span>
        ) : null}
      </header>
      {!permissions.review && pendingTotal > 0 ? (
        <p className="bsp-bb-next-note" data-testid="review-inbox-count">
          {t('bb.q.waiting').replace('{count}', String(pendingTotal))} {t('bb.inboxForReviewers')}
        </p>
      ) : null}
      {bulk ? (
        <BulkAccept
          locale={locale}
          brandId={brandId}
          entries={bulk === 'all' ? plain : confident}
          all={bulk === 'all'}
          onCancel={() => setBulk(null)}
        />
      ) : permissions.review || permissions.edit ? (
        <div
          key={current?.key ?? `done-${filter}`}
          className="bsp-bb-stagecard"
          aria-live="polite"
          data-testid="queue-item"
        >
          {!current ? (
            <Done
              filter={filter}
              others={total}
              onOthers={() => onFilter(filter === 'review' ? 'missing' : 'review')}
            />
          ) : current.kind === 'review' ? (
            <ReviewItem
              locale={locale}
              candidate={current.candidate}
              filter={filter}
              canEdit={permissions.edit}
              onEditFact={onEditFact}
              onLater={postpone}
            />
          ) : current.kind === 'expired' ? (
            <ExpiredItem
              locale={locale}
              today={today}
              expired={current.expired}
              filter={filter}
              onEditFact={onEditFact}
              onLater={postpone}
            />
          ) : (
            <MissingItem
              locale={locale}
              brandId={brandId}
              question={current.question}
              filter={filter}
              review={permissions.review}
              onLater={postpone}
            />
          )}
        </div>
      ) : null}
    </section>
  );
}

/** Nothing left under this filter — and what is left under the other one. */
function Done({
  filter,
  others,
  onOthers,
}: {
  readonly filter: QueueFilter;
  readonly others: number;
  readonly onOthers: () => void;
}) {
  const t = useT();
  const partly = others > 0 && filter !== 'all';
  return (
    <div className="bsp-bb-nq" data-testid="review-inbox-empty">
      <h3>
        {t(partly ? (filter === 'review' ? 'bb.q.doneReview' : 'bb.q.doneMissing') : 'bb.q.done')}
      </h3>
      <p className="bsp-bb-nq-s">
        {t(
          partly
            ? filter === 'review'
              ? 'bb.q.doneReviewSub'
              : 'bb.q.doneMissingSub'
            : 'bb.q.doneSub',
        )}
      </p>
      {partly ? (
        <span className="bsp-bb-rv-acts">
          <button type="button" className="bsp-btn bsp-sec" onClick={onOthers}>
            {t('bb.q.showOthers')}
          </button>
        </span>
      ) : null}
    </div>
  );
}

function Later({ testId, onLater }: { readonly testId: string; readonly onLater: () => void }) {
  const t = useT();
  return (
    <button
      type="button"
      className="bsp-btn bsp-ghost"
      data-testid={`later-${testId}`}
      onClick={onLater}
    >
      {t('bb.inboxLater')}
    </button>
  );
}

function ReviewItem({
  locale,
  candidate,
  filter,
  canEdit,
  onEditFact,
  onLater,
}: {
  readonly locale: string;
  readonly candidate: CandidateData;
  readonly filter: QueueFilter;
  readonly canEdit: boolean;
  readonly onEditFact: (area: string, itemId: string) => void;
  readonly onLater: (() => void) | null;
}) {
  const t = useT();
  const [editing, setEditing] = useState(false);
  const formId = useId();
  const { id } = candidate;
  const hidden = (decision: string, fileAs?: 'do' | 'dont') => (
    <>
      <input type="hidden" name="locale" value={locale} />
      <input type="hidden" name="area" value={candidate.area} />
      <input type="hidden" name="queue" value={filter} />
      <input type="hidden" name="candidateId" value={id} />
      <input type="hidden" name="decision" value={decision} />
      {fileAs ? <input type="hidden" name="fileAs" value={fileAs} /> : null}
    </>
  );
  const lead = candidate.body === '' || titleRepeats(candidate.title, candidate.body);
  const sides = [
    ['do', t('bb.q.asDo')],
    ['dont', t('bb.q.asDont')],
  ] as const;

  return (
    <div className="bsp-bb-nq" data-testid="intel-card">
      <div className="bsp-bb-rv-body" data-testid={`intel-${id}`}>
        <p className="bsp-bb-nq-k">{t(candidate.needsSide ? 'bb.q.whichSide' : 'bb.q.isRight')}</p>
        {editing ? (
          <form
            id={formId}
            action={reviewCandidateAction}
            className="bsp-bb-rv-edit"
            data-testid={`edit-${id}`}
          >
            {hidden('accept_edited')}
            <EditFields edit={candidate.edit} />
          </form>
        ) : (
          <>
            <h3 dir="auto" data-testid={`inbox-proposed-${id}`}>
              {(lead ? candidate.body : candidate.title) || candidate.title || candidate.itemKey}
            </h3>
            {lead ? null : (
              <span className="bsp-bb-rv-sub" dir="auto">
                {candidate.body}
              </span>
            )}
          </>
        )}
        {candidate.replaced ? (
          <div className="bsp-bb-old" data-testid={`inbox-compare-${id}`}>
            <b>{t('bb.q.disagrees')}</b>
            <span dir="auto" data-testid={`inbox-current-${id}`}>
              {t('bb.rvOld')}: {candidate.replaced.body || candidate.replaced.title}
            </span>
          </div>
        ) : null}
        <div className="bsp-bb-rv-meta">
          <span className="bsp-bb-rv-k">
            {candidate.source === 'MEMBER' ? (
              // D7 — a person's own words carry no confidence; who sent them does.
              <span data-testid={`intel-proposed-by-${id}`}>{candidate.proposedBy}</span>
            ) : (
              t(
                candidate.source === 'ANALYTICS'
                  ? 'bb.learningFromPerformance'
                  : 'bb.learningFromDocument',
              )
            )}
            {' · '}
            {t('bb.q.savedTo').replace('{area}', candidate.areaLabel)}
          </span>
          {candidate.source === 'MEMBER' ? null : (
            <span
              className={CONFIDENCE_PILL[candidate.confidenceLevel]}
              title={t('bb.confWhy')}
              data-testid={`intel-confidence-${id}`}
            >
              {candidate.confidenceLabel} — {candidate.confidenceWhy}
            </span>
          )}
        </div>
        {candidate.snippet ? (
          <div className="bsp-bb-rv-said" data-testid={`inbox-snippet-${id}`}>
            <span className="bsp-lbl">{t('bb.rvSaid')}</span>
            <span dir="auto">“{candidate.snippet}”</span>
          </div>
        ) : null}
        {candidate.measured ? (
          <span className="bsp-bb-rv-k" data-testid={`intel-evidence-${id}`}>
            {candidate.measured}
          </span>
        ) : null}
        {candidate.source === 'ANALYTICS' ? (
          <span className="bsp-bb-rv-k">{t('bb.learningAcceptNote')}</span>
        ) : null}
        {candidate.conflict ? (
          <span role="note" className="bsp-bb-rv-warn" data-testid={`candidate-conflict-${id}`}>
            {candidate.conflict}
          </span>
        ) : null}
        {candidate.sourceHref ? (
          <a
            href={candidate.sourceHref}
            className="bsp-bb-rv-link"
            data-testid={`candidate-insight-${id}`}
          >
            {t('bb.reviewOpenFinding')}
          </a>
        ) : null}
        {candidate.acceptAllowed ? null : (
          <span className="bsp-bb-rv-k" data-testid={`inbox-precedence-${id}`}>
            {t('bb.inboxPrecedence')}
          </span>
        )}
        {editing ? (
          <div className="bsp-bb-rv-acts">
            {candidate.needsSide ? (
              sides.map(([side, label]) => (
                <button
                  key={side}
                  type="submit"
                  form={formId}
                  name="fileAs"
                  value={side}
                  className="bsp-btn bsp-pur"
                  data-testid={`accept-edited-${side}-${id}`}
                >
                  {label}
                </button>
              ))
            ) : (
              <button
                type="submit"
                form={formId}
                className="bsp-btn bsp-pur"
                data-testid={`accept-edited-${id}`}
              >
                {t('bb.reviewAcceptEdited')}
              </button>
            )}
            <button type="button" className="bsp-btn bsp-ghost" onClick={() => setEditing(false)}>
              {t('common.cancel')}
            </button>
          </div>
        ) : (
          <div className="bsp-bb-rv-acts">
            {!candidate.acceptAllowed ? null : candidate.needsSide ? (
              sides.map(([side, label]) => (
                <form key={side} action={reviewCandidateAction}>
                  {hidden('accept', side)}
                  <SubmitButton className="bsp-btn bsp-pur" data-testid={`accept-${side}-${id}`}>
                    {label}
                  </SubmitButton>
                </form>
              ))
            ) : (
              <form action={reviewCandidateAction}>
                {hidden('accept')}
                <SubmitButton className="bsp-btn bsp-pur" data-testid={`accept-${id}`}>
                  {t('bb.q.yes')}
                </SubmitButton>
              </form>
            )}
            {candidate.acceptAllowed ? (
              <button
                type="button"
                className="bsp-btn bsp-sec"
                data-testid={`edit-open-${id}`}
                onClick={() => setEditing(true)}
              >
                {t('bb.editFact')}
              </button>
            ) : null}
            <form action={reviewCandidateAction}>
              {hidden('reject')}
              <SubmitButton className="bsp-btn bsp-sec" data-testid={`reject-${id}`}>
                {t('bb.q.no')}
              </SubmitButton>
            </form>
            {!candidate.acceptAllowed && candidate.replaced && canEdit ? (
              <button
                type="button"
                className="bsp-btn bsp-sec"
                data-testid={`edit-fact-${id}`}
                onClick={() => onEditFact(candidate.replaced!.area, candidate.replaced!.itemId)}
              >
                {t('bb.inboxEditFact')}
              </button>
            ) : null}
            {onLater ? <Later testId={id} onLater={onLater} /> : null}
          </div>
        )}
      </div>
    </div>
  );
}

/** Both languages of a proposal, as the review has always offered them to a person's edit. */
function EditFields({ edit }: { readonly edit: CandidateData['edit'] }): ReactNode {
  const t = useT();
  return (
    <>
      <input
        className="bs-control bsp-bb-in bsp-bb-in-big"
        name="titleEn"
        defaultValue={edit.titleEn}
        aria-label={t('bb.reviewEditTitleEn')}
        placeholder={t('bb.reviewEditTitleEn')}
        dir="ltr"
      />
      <input
        className="bs-control bsp-bb-in bsp-bb-in-big"
        name="titleAr"
        defaultValue={edit.titleAr}
        aria-label={t('bb.reviewEditTitleAr')}
        placeholder={t('bb.reviewEditTitleAr')}
        dir="rtl"
      />
      <textarea
        className="bs-control bsp-bb-in"
        name="bodyEn"
        rows={3}
        defaultValue={edit.bodyEn}
        aria-label={t('bb.reviewEditBodyEn')}
        placeholder={t('bb.reviewEditBodyEn')}
        dir="ltr"
      />
      <textarea
        className="bs-control bsp-bb-in"
        name="bodyAr"
        rows={3}
        defaultValue={edit.bodyAr}
        aria-label={t('bb.reviewEditBodyAr')}
        placeholder={t('bb.reviewEditBodyAr')}
        dir="rtl"
      />
    </>
  );
}

/**
 * AN EXPIRED FACT. "Yes, still true" asks for the new end date (the owner's
 * answer): a day from today on, or "no end date" as its own choice. Nothing is
 * guessed, and the words of the fact are left exactly as they were.
 */
function ExpiredItem({
  locale,
  today,
  expired: { area, areaLabel, item },
  filter,
  onEditFact,
  onLater,
}: {
  readonly locale: string;
  readonly today: string;
  readonly expired: ExpiredFactData;
  readonly filter: QueueFilter;
  readonly onEditFact: (area: string, itemId: string) => void;
  readonly onLater: (() => void) | null;
}) {
  const t = useT();
  const [renewing, setRenewing] = useState(false);
  const dateId = useId();
  const same = (
    <>
      <input type="hidden" name="locale" value={locale} />
      <input type="hidden" name="area" value={area} />
      <input type="hidden" name="queue" value={filter} />
      <input type="hidden" name="itemId" value={item.id} />
      <input type="hidden" name="titleEn" value={item.edit.titleEn} />
      <input type="hidden" name="titleAr" value={item.edit.titleAr} />
      <input type="hidden" name="bodyEn" value={item.edit.bodyEn} />
      <input type="hidden" name="bodyAr" value={item.edit.bodyAr} />
    </>
  );
  return (
    <div className="bsp-bb-nq" data-testid={`expired-${item.id}`}>
      <p className="bsp-bb-nq-k">{t('bb.q.still')}</p>
      <h3 dir="auto">{item.body || item.title}</h3>
      <p className="bsp-bb-nq-s">
        {areaLabel} · {t('bb.q.ended').replace('{date}', item.validUntil ?? '')}
      </p>
      {renewing ? (
        <div className="bsp-bb-renew" data-testid={`renew-${item.id}`}>
          <form action={updateKnowledgeAction} className="bsp-bb-renew-d">
            {same}
            <label htmlFor={dateId}>{t('bb.q.newDate')}</label>
            <input
              id={dateId}
              type="date"
              name="validUntil"
              className="bs-control bsp-bb-in bsp-ltr"
              min={today}
              required
              data-testid={`renew-date-${item.id}`}
            />
            <SubmitButton className="bsp-btn bsp-pur" data-testid={`renew-save-${item.id}`}>
              {t('common.save')}
            </SubmitButton>
          </form>
          <form action={updateKnowledgeAction}>
            {same}
            <input type="hidden" name="validUntil" value="" />
            <SubmitButton className="bsp-btn bsp-sec" data-testid={`renew-none-${item.id}`}>
              {t('bb.q.noDate')}
            </SubmitButton>
          </form>
          <button type="button" className="bsp-btn bsp-ghost" onClick={() => setRenewing(false)}>
            {t('common.cancel')}
          </button>
        </div>
      ) : (
        <div className="bsp-bb-rv-acts">
          <button
            type="button"
            className="bsp-btn bsp-pur"
            data-testid={`still-true-${item.id}`}
            onClick={() => setRenewing(true)}
          >
            {t('bb.q.stillYes')}
          </button>
          <button
            type="button"
            className="bsp-btn bsp-sec"
            data-testid={`expired-edit-${item.id}`}
            onClick={() => onEditFact(area, item.id)}
          >
            {t('bb.editFact')}
          </button>
          <form action={archiveKnowledgeAction}>
            <input type="hidden" name="locale" value={locale} />
            <input type="hidden" name="area" value={area} />
            <input type="hidden" name="queue" value={filter} />
            <input type="hidden" name="itemId" value={item.id} />
            <SubmitButton className="bsp-btn bsp-sec" data-testid={`expired-archive-${item.id}`}>
              {t('bb.archive')}
            </SubmitButton>
          </form>
          {onLater ? <Later testId={item.id} onLater={onLater} /> : null}
        </div>
      )}
    </div>
  );
}

/** A KEY QUESTION with no answer (Q19), answered in place under its own key. */
function MissingItem({
  locale,
  brandId,
  question,
  filter,
  review,
  onLater,
}: {
  readonly locale: string;
  readonly brandId: string;
  readonly question: MissingQuestionData;
  readonly filter: QueueFilter;
  readonly review: boolean;
  readonly onLater: (() => void) | null;
}) {
  const t = useT();
  return (
    <div className="bsp-bb-nq" data-testid={`missing-${question.itemKey}`}>
      <p className="bsp-bb-nq-k">{question.areaLabel}</p>
      <h3>{question.prompt}</h3>
      <form action={createKnowledgeAction} className="bsp-bb-answer">
        <input type="hidden" name="locale" value={locale} />
        <input type="hidden" name="brandId" value={brandId} />
        <input type="hidden" name="area" value={question.area} />
        <input type="hidden" name="queue" value={filter} />
        <input type="hidden" name="itemKey" value={question.itemKey} />
        <input type="hidden" name="titleFromBody" value="1" />
        <FactInput
          locale={locale}
          label={question.prompt}
          placeholder={t('bb.writeFact')}
          testId="queue-answer"
        />
        <SubmitButton className="bsp-btn bsp-pur" data-testid="queue-answer-save">
          {t(review ? 'common.save' : 'bb.sendForReview')}
        </SubmitButton>
        {onLater ? <Later testId="question" onLater={onLater} /> : null}
      </form>
      {review ? null : <small className="bsp-bb-add-note">{t('bb.sendForReviewNote')}</small>}
    </div>
  );
}

/**
 * "Accept the confident ones" and "Approve all": the list it will accept, then
 * Accept them or Cancel. It posts only the ids the person saw; the server
 * re-checks every one.
 */
function BulkAccept({
  locale,
  brandId,
  entries,
  all,
  onCancel,
}: {
  readonly locale: string;
  readonly brandId: string;
  readonly entries: readonly ConfidentPreviewEntry[];
  readonly all: boolean;
  readonly onCancel: () => void;
}) {
  const t = useT();
  const headRef = useFocusOnMount();
  return (
    <form
      action={acceptConfidentCandidatesAction}
      className="bsp-bb-bulk-f bsp-bb-next-bulk"
      data-testid="accept-confident-dialog"
    >
      <input type="hidden" name="locale" value={locale} />
      <input type="hidden" name="brandId" value={brandId} />
      {all ? <input type="hidden" name="all" value="1" /> : null}
      <b ref={headRef} tabIndex={-1}>
        {t(all ? 'bb.approveAllTitle' : 'bb.bulkTitle').replace('{count}', String(entries.length))}
      </b>
      <ul data-testid="accept-confident-list">
        {entries.map((entry) => (
          <li key={entry.id} data-testid={`accept-confident-${entry.id}`}>
            <input type="hidden" name="candidateId" value={entry.id} />
            <span dir="auto" className="bsp-bb-bulk-x">
              {entry.title}
            </span>
            <span className="bsp-bb-bulk-a">
              {entry.areaLabel}
              {all ? ` · ${entry.confidenceLabel}` : ''}
            </span>
          </li>
        ))}
      </ul>
      <span className="bsp-bb-bulk-acts">
        <SubmitButton className="bsp-btn bsp-sm bsp-pur" data-testid="accept-confident-confirm">
          {t('bb.bulkOk')}
        </SubmitButton>
        <button
          type="button"
          className="bsp-btn bsp-sm bsp-ghost"
          data-testid="accept-confident-cancel"
          onClick={onCancel}
        >
          {t('common.cancel')}
        </button>
      </span>
    </form>
  );
}

/** The list replaced the item under the reader's hands: focus says so. */
function useFocusOnMount() {
  const [node, setNode] = useState<HTMLElement | null>(null);
  useEffect(() => node?.focus({ preventScroll: true }), [node]);
  return setNode;
}
