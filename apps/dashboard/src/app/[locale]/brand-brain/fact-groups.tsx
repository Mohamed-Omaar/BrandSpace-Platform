'use client';

import { useMemo, useRef, useState } from 'react';
import { SubmitButton } from '../../../components/pending-submit';
import { useT } from '../../../i18n/words-context';
import { archiveKnowledgeAction, createKnowledgeAction, updateKnowledgeAction } from './actions';
import type {
  AreaCardData,
  AreaItemData,
  BrandBrainPermissions,
  MissingQuestionData,
} from './brand-brain-view';
import { FactEditFields, FactInput, FactText, counted } from './fact-text';

/**
 * D-633 — "WHAT IT KNOWS": every fact in plain rows, under three groups. It
 * replaces the ten area cards. Each area shows its state, its three newest
 * facts and the rest behind "Show more"; a fact is added, edited and archived
 * in place, and "Details and history" opens the area view with everything it
 * always held (versions, origins, end dates, both languages, uploads).
 *
 * Tone and the Do / Don't rules are the Voice tab's.
 */
const GROUPS = [
  {
    id: 'business',
    title: 'bb.group.business',
    sub: 'bb.group.businessSub',
    areas: ['IDENTITY', 'OFFERS', 'PROOF_POINTS'],
  },
  {
    id: 'market',
    title: 'bb.group.market',
    sub: 'bb.group.marketSub',
    areas: ['AUDIENCE', 'COMPETITORS', 'GLOSSARY'],
  },
  {
    id: 'results',
    title: 'bb.group.results',
    sub: 'bb.group.resultsSub',
    areas: ['STRATEGY', 'LEARNINGS'],
  },
] as const;

const FIRST = 3;

const holds = (item: AreaItemData, words: string): boolean =>
  [item.edit.titleEn, item.edit.titleAr, item.edit.bodyEn, item.edit.bodyAr].some((text) =>
    text.toLocaleLowerCase().includes(words),
  );

export function FactGroups({
  locale,
  brandId,
  areas,
  missing,
  permissions,
  onOpenArea,
  onDropFile,
}: {
  readonly locale: string;
  readonly brandId: string;
  readonly areas: readonly AreaCardData[];
  readonly missing: readonly MissingQuestionData[];
  readonly permissions: BrandBrainPermissions;
  readonly onOpenArea: (area: string) => void;
  readonly onDropFile: (area: string | null, file: File) => void;
}) {
  const t = useT();
  const [search, setSearch] = useState('');
  const words = search.trim().toLocaleLowerCase();
  const byArea = new Map(areas.map((area) => [area.area, area]));
  const groups = GROUPS.map((group) => ({
    ...group,
    rows: group.areas.flatMap((key) => {
      const area = byArea.get(key);
      if (!area) return [];
      return words === '' || area.items.some((item) => holds(item, words)) ? [area] : [];
    }),
  })).filter((group) => group.rows.length > 0);

  return (
    <div className="bsp-bb-know" data-testid="area-grid">
      <div className="bsp-bb-know-h">
        <h2>{t('bb.knowTitle')}</h2>
        <input
          type="search"
          className="bs-control bsp-bb-in"
          value={search}
          placeholder={t('bb.searchFacts')}
          aria-label={t('bb.searchFacts')}
          data-testid="fact-search"
          onChange={(event) => setSearch(event.target.value)}
        />
      </div>
      <div role="status" className="bsp-bb-know-none" data-testid="fact-search-none">
        {groups.length === 0 ? t('bb.searchNone') : null}
      </div>
      {groups.map((group) => (
        <section
          key={group.id}
          className="bsp-bb-group"
          aria-labelledby={`bb-group-${group.id}`}
          data-testid={`fact-group-${group.id}`}
        >
          <header>
            <h3 id={`bb-group-${group.id}`}>{t(group.title)}</h3>
            <span>{t(group.sub)}</span>
          </header>
          <div className="bsp-card">
            {group.rows.map((area) => (
              <AreaRow
                // A row whose facts changed closes the form that changed them.
                key={`${area.area}:${area.pendingCandidates}:${area.items
                  .map((item) => `${item.id}.${item.version}`)
                  .join()}`}
                locale={locale}
                brandId={brandId}
                area={area}
                words={words}
                missing={missing.filter((entry) => entry.area === area.area)}
                permissions={permissions}
                onOpen={() => onOpenArea(area.area)}
                onDropFile={(file) => onDropFile(area.area, file)}
              />
            ))}
          </div>
        </section>
      ))}
    </div>
  );
}

function AreaRow({
  locale,
  brandId,
  area,
  words,
  missing,
  permissions,
  onOpen,
  onDropFile,
}: {
  readonly locale: string;
  readonly brandId: string;
  readonly area: AreaCardData;
  readonly words: string;
  readonly missing: readonly MissingQuestionData[];
  readonly permissions: BrandBrainPermissions;
  readonly onOpen: () => void;
  readonly onDropFile: (file: File) => void;
}) {
  const t = useT();
  const [all, setAll] = useState(false);
  const [editing, setEditing] = useState<string | null>(null);
  // The question being answered, or `free` for a fact of the person's own.
  const [adding, setAdding] = useState<MissingQuestionData | 'free' | null>(null);
  const addRef = useRef<HTMLButtonElement | null>(null);
  const newest = useMemo(
    () => [...area.items].sort((a, b) => b.updatedAt - a.updatedAt),
    [area.items],
  );
  const found = words === '' ? newest : newest.filter((item) => holds(item, words));
  const shown = all || words !== '' ? found : found.slice(0, FIRST);
  // What the state's own words do not say: facts not looked at lately, or in conflict.
  const attention = area.attentionCodes.flatMap((code, index) =>
    code === 'stale_items' || code === 'unresolved_conflict'
      ? [{ code, label: area.attention[index] ?? code }]
      : [],
  );
  const drag = permissions.upload
    ? {
        onDragOver: (event: React.DragEvent<HTMLElement>) => {
          event.preventDefault();
          event.currentTarget.dataset['dragging'] = 'true';
        },
        onDragLeave: (event: React.DragEvent<HTMLElement>) => {
          delete event.currentTarget.dataset['dragging'];
        },
        onDrop: (event: React.DragEvent<HTMLElement>) => {
          event.preventDefault();
          delete event.currentTarget.dataset['dragging'];
          const file = event.dataTransfer.files?.[0];
          if (file) onDropFile(file);
        },
      }
    : {};

  return (
    <article className="bsp-bb-ar" data-testid={`area-row-${area.area}`} {...drag}>
      <div className="bsp-bb-ar-n">
        <h4>{area.label}</h4>
        <span
          className="bsp-bb-ar-s"
          data-status={area.status}
          data-testid={`area-status-${area.area}`}
        >
          {area.statusLabel}
        </span>
        <span className="bsp-bb-ar-k" data-testid={`area-answered-${area.area}`}>
          {area.total > 0
            ? t('bb.cardQuestions')
                .replace('{answered}', String(area.answered))
                .replace('{total}', String(area.total))
            : null}
          {area.pendingCandidates > 0
            ? ` · ${t('bb.cardToReview').replace('{count}', String(area.pendingCandidates))}`
            : ''}
        </span>
        {attention.map((entry) => (
          <span
            key={entry.code}
            className={`bsp-pill ${entry.code === 'stale_items' ? 'bsp-p-warn' : 'bsp-p-bad'}`}
            data-testid={`area-attention-${area.area}-${entry.code}`}
          >
            {entry.label}
          </span>
        ))}
      </div>
      <div className="bsp-bb-ar-f">
        {shown.length > 0 ? (
          <ul>
            {shown.map((item) =>
              editing === item.id ? (
                <li key={item.id}>
                  <form
                    action={updateKnowledgeAction}
                    className="bsp-bb-inline"
                    data-testid={`fact-edit-form-${item.id}`}
                    onKeyDown={(event) => {
                      if (event.key === 'Escape') setEditing(null);
                    }}
                  >
                    <input type="hidden" name="locale" value={locale} />
                    <input type="hidden" name="area" value={area.area} />
                    <input type="hidden" name="itemId" value={item.id} />
                    <FactEditFields
                      item={item}
                      label={{ en: t('bb.reviewEditBodyEn'), ar: t('bb.reviewEditBodyAr') }}
                    />
                    <SubmitButton
                      className="bsp-btn bsp-sm bsp-pur"
                      data-testid={`fact-save-${item.id}`}
                    >
                      {t('common.save')}
                    </SubmitButton>
                    <button
                      type="button"
                      className="bsp-btn bsp-sm bsp-ghost"
                      onClick={() => setEditing(null)}
                    >
                      {t('common.cancel')}
                    </button>
                  </form>
                </li>
              ) : (
                <FactRow
                  key={item.id}
                  locale={locale}
                  area={area.area}
                  item={item}
                  canEdit={permissions.edit}
                  canArchive={permissions.remove}
                  onEdit={() => setEditing(item.id)}
                />
              ),
            )}
          </ul>
        ) : null}
        <div className="bsp-bb-ar-b">
          {words === '' && found.length > FIRST ? (
            <button
              type="button"
              className="bsp-bb-link"
              aria-expanded={all}
              data-testid={`area-more-${area.area}`}
              onClick={() => setAll(!all)}
            >
              {all
                ? t('bb.showFewer')
                : t('bb.showMore').replace('{count}', String(found.length - FIRST))}
            </button>
          ) : null}
          {!permissions.edit ? null : adding ? (
            <form
              key={adding === 'free' ? 'free' : adding.itemKey}
              action={createKnowledgeAction}
              className="bsp-bb-inline"
              data-testid={`area-add-form-${area.area}`}
              onKeyDown={(event) => {
                if (event.key !== 'Escape') return;
                setAdding(null);
                window.requestAnimationFrame(() => addRef.current?.focus());
              }}
            >
              <input type="hidden" name="locale" value={locale} />
              <input type="hidden" name="brandId" value={brandId} />
              <input type="hidden" name="area" value={area.area} />
              <input type="hidden" name="titleFromBody" value="1" />
              {adding === 'free' ? (
                <input type="hidden" name="itemKeyAuto" value="1" />
              ) : (
                <input type="hidden" name="itemKey" value={adding.itemKey} />
              )}
              <FactInput
                locale={locale}
                label={adding === 'free' ? t('bb.writeFact') : adding.prompt}
                placeholder={adding === 'free' ? t('bb.writeFact') : adding.prompt}
                testId={`area-add-text-${area.area}`}
                autoFocus
              />
              <SubmitButton
                className="bsp-btn bsp-sm bsp-pur"
                data-testid={`area-add-save-${area.area}`}
              >
                {t(permissions.review ? 'common.save' : 'bb.sendForReview')}
              </SubmitButton>
              <button
                type="button"
                className="bsp-btn bsp-sm bsp-ghost"
                onClick={() => setAdding(null)}
              >
                {t('common.cancel')}
              </button>
            </form>
          ) : (
            <>
              {missing.map((entry) => (
                <button
                  key={entry.itemKey}
                  type="button"
                  className="bsp-bb-ask"
                  title={entry.prompt}
                  data-testid={`brand-brain-missing-${entry.itemKey}`}
                  onClick={() => setAdding(entry)}
                >
                  <span aria-hidden="true">+</span> {entry.chip}
                </button>
              ))}
              <button
                ref={addRef}
                type="button"
                className="bsp-bb-link"
                aria-label={`${t('studio.tagAdd')}: ${area.label}`}
                data-testid={`area-add-${area.area}`}
                onClick={() => setAdding('free')}
              >
                <span aria-hidden="true">+</span> {t('studio.tagAdd')}
              </button>
            </>
          )}
          <button
            type="button"
            className="bsp-bb-link bsp-bb-ar-o"
            aria-label={`${t('bb.details')}: ${area.label}`}
            data-testid={`area-card-${area.area}`}
            onClick={onOpen}
          >
            {t('bb.details')}
          </button>
        </div>
      </div>
    </article>
  );
}

function FactRow({
  locale,
  area,
  item,
  canEdit,
  canArchive,
  onEdit,
}: {
  readonly locale: string;
  readonly area: string;
  readonly item: AreaItemData;
  readonly canEdit: boolean;
  readonly canArchive: boolean;
  readonly onEdit: () => void;
}) {
  const t = useT();
  const text = item.body || item.title;
  return (
    <li
      className="bsp-bb-fr"
      data-expired={item.expired ? 'true' : undefined}
      data-testid={`fact-${item.id}`}
    >
      <span className="bsp-bb-fr-t" dir="auto">
        <FactText title={item.title} body={item.body} />
      </span>
      <span className="bsp-bb-fr-m">
        {item.expired ? (
          <em>{t('bb.expired')}</em>
        ) : item.validUntil ? (
          t('bb.validUntilShown').replace('{date}', item.validUntil)
        ) : item.usedInPosts > 0 ? (
          counted(t, { one: 'bb.usedInOnePost', other: 'bb.usedInPosts' }, item.usedInPosts, locale)
        ) : null}
      </span>
      {canEdit || canArchive ? (
        <span className="bsp-bb-fr-a">
          {canEdit ? (
            <button
              type="button"
              className="bsp-bb-link"
              aria-label={`${t('bb.editFact')}: ${text}`}
              data-testid={`fact-edit-${item.id}`}
              onClick={onEdit}
            >
              {t('bb.editFact')}
            </button>
          ) : null}
          {canArchive ? (
            <form action={archiveKnowledgeAction}>
              <input type="hidden" name="locale" value={locale} />
              <input type="hidden" name="area" value={area} />
              <input type="hidden" name="itemId" value={item.id} />
              <SubmitButton
                className="bsp-bb-link"
                aria-label={`${t('bb.archive')}: ${text}`}
                data-testid={`fact-archive-${item.id}`}
              >
                {t('bb.archive')}
              </SubmitButton>
            </form>
          ) : null}
        </span>
      ) : null}
    </li>
  );
}
