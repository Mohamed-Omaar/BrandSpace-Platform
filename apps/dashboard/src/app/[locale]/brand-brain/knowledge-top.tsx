'use client';

import { useState, type ReactNode } from 'react';
import { MoreDisclosure } from '../../../components/more-disclosure';
import { SubmitButton } from '../../../components/pending-submit';
import { acceptOf, type UploadRules } from '../../../components/upload-rules';
import { useT } from '../../../i18n/words-context';
import { createKnowledgeAction } from './actions';
import type { AreaCardData, BrandBrainPermissions } from './brand-brain-view';
import { TopOrb } from './brand-orb';
import { FactInput, counted } from './fact-text';

/**
 * D-633 — THE TOP CARD: the small orb, how many facts the brand has, how many
 * areas are complete, and the one "Add knowledge" menu. "⋯" keeps everything
 * the old hero held under it.
 */
export function KnowledgeTop({
  locale,
  brandId,
  brandName,
  facts,
  areas,
  permissions,
  sourceRules,
  onAsk,
  onDropFile,
  onWebsite,
  more,
}: {
  readonly locale: string;
  readonly brandId: string;
  readonly brandName: string;
  readonly facts: number;
  readonly areas: readonly AreaCardData[];
  readonly permissions: BrandBrainPermissions;
  readonly sourceRules: UploadRules | null;
  /** Null while the Copilot cannot answer: nothing here offers it then. */
  readonly onAsk: (() => void) | null;
  readonly onDropFile: (area: string | null, file: File) => void;
  readonly onWebsite: () => void;
  readonly more: ReactNode;
}) {
  const t = useT();
  const done = areas.filter((area) => area.status === 'COMPLETE').length;
  const ready = t('bb.areasReady')
    .replace('{done}', String(done))
    .replace('{total}', String(areas.length));
  const begun = areas.filter((area) => LEVEL[area.status] === 1).length;
  const started = begun > 0 ? t('bb.areasStarted').replace('{count}', String(begun)) : null;
  // Complete, then started, then empty: the bar fills from its start.
  const segments = [...areas].sort((a, b) => LEVEL[b.status] - LEVEL[a.status]);
  return (
    <section className="bsp-card bsp-bb-top" data-testid="brand-brain-hero">
      <TopOrb
        label={t('bb.orbOpenChat')}
        onOpen={onAsk}
        canUpload={permissions.upload}
        onDropFile={(file) => onDropFile(null, file)}
      />
      <div className="bsp-bb-top-t" data-testid="completion-card">
        <h2 data-testid="brand-brain-knows">
          {counted(
            t,
            {
              zero: 'bb.knows.zero',
              one: 'bb.knows.one',
              two: 'bb.knows.two',
              few: 'bb.knows.few',
              other: 'bb.knows',
            },
            facts,
            locale,
          ).replaceAll('{brand}', brandName)}
        </h2>
        <p>{t(permissions.aiOff === true ? 'bb.leadNoAi' : 'bb.lead')}</p>
        <div className="bsp-bb-prog">
          <span
            className="bsp-bb-seg"
            role="img"
            aria-label={started ? `${ready}. ${started}` : ready}
          >
            {segments.map((area) => (
              <i
                key={area.area}
                data-level={LEVEL[area.status]}
                title={`${area.label}: ${area.statusLabel}`}
              />
            ))}
          </span>
          <span data-testid="completion-areas">{ready}</span>
          {started ? (
            <span className="bsp-bb-begun" data-testid="completion-started">
              {started}
            </span>
          ) : null}
        </div>
      </div>
      <div className="bsp-bb-top-a">
        <AddMenu
          locale={locale}
          brandId={brandId}
          areas={areas}
          permissions={permissions}
          sourceRules={sourceRules}
          onAsk={onAsk}
          onFile={(file) => onDropFile(null, file)}
          onWebsite={onWebsite}
        />
        {more}
      </div>
    </section>
  );
}

const LEVEL: Readonly<Record<AreaCardData['status'], number>> = {
  EMPTY: 0,
  IN_PROGRESS: 1,
  NEEDS_ATTENTION: 1,
  COMPLETE: 2,
};

const ICON = {
  write: 'M4 20h4L19.5 8.5a2.1 2.1 0 0 0-3-3L5 17v3Z',
  file: 'M12 16V4m0 0L7 9m5-5 5 5M4 17v3h16v-3',
  site: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18ZM3 12h18M12 3c3 3 3 15 0 18M12 3c-3 3-3 15 0 18',
  chat: 'M4 5h16v11H9l-5 4V5Z',
} as const;

/** One row of the menu: a tile, what it does, and what to expect. */
function MenuRow({
  icon,
  title,
  sub,
}: {
  readonly icon: keyof typeof ICON;
  readonly title: string;
  readonly sub: string;
}) {
  return (
    <>
      <i aria-hidden="true">
        <svg
          width="18"
          height="18"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.8"
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <path d={ICON[icon]} />
        </svg>
      </i>
      <span>
        <b>{title}</b>
        <small>{sub}</small>
      </span>
    </>
  );
}

interface Place {
  readonly id: string;
  readonly area: string;
  readonly prefix: 'do.' | 'dont.' | null;
  readonly label: string;
}

/**
 * "ADD KNOWLEDGE" — write it, upload a file, read the website, ask in Copilot.
 * Each row is there only for a member who may do it. A file is never sent from
 * here: it is placed on the upload form in Sources, where the person confirms.
 */
function AddMenu({
  locale,
  brandId,
  areas,
  permissions,
  sourceRules,
  onAsk,
  onFile,
  onWebsite,
}: {
  readonly locale: string;
  readonly brandId: string;
  readonly areas: readonly AreaCardData[];
  readonly permissions: BrandBrainPermissions;
  readonly sourceRules: UploadRules | null;
  readonly onAsk: (() => void) | null;
  readonly onFile: (file: File) => void;
  readonly onWebsite: () => void;
}) {
  const t = useT();
  const [writing, setWriting] = useState(false);
  const [place, setPlace] = useState<string | null>(null);
  const upload = permissions.upload && sourceRules !== null;
  if (!permissions.edit && !permissions.upload && onAsk === null) return null;

  /*
   * Where the fact can go. "Do / Don't" is two places, because a rule is filed
   * under one side or the other (decision 2.b): `do.` or `dont.`.
   */
  const places: readonly Place[] = areas.flatMap((area): readonly Place[] =>
    area.area === 'DO_DONT'
      ? [
          { id: 'do.', area: area.area, prefix: 'do.', label: t('bb.voice.do') },
          { id: 'dont.', area: area.area, prefix: 'dont.', label: t('bb.voice.dont') },
        ]
      : [{ id: area.area, area: area.area, prefix: null, label: area.label }],
  );
  const chosen = places.find((entry) => entry.id === place) ?? null;

  return (
    <MoreDisclosure
      label={t('bb.addMenu')}
      summary={t('bb.addMenu')}
      summaryClassName="bsp-btn bsp-pur"
      testId="brand-brain-add"
      align="end"
      closeOnPick
    >
      <div className="bsp-bb-menu">
        {writing ? (
          <form
            action={createKnowledgeAction}
            className="bsp-bb-write"
            data-testid="add-write-form"
          >
            <input type="hidden" name="locale" value={locale} />
            <input type="hidden" name="brandId" value={brandId} />
            <input type="hidden" name="titleFromBody" value="1" />
            {chosen ? <input type="hidden" name="area" value={chosen.area} /> : null}
            {chosen?.prefix ? (
              <input type="hidden" name="itemKeyPrefix" value={chosen.prefix} />
            ) : (
              <input type="hidden" name="itemKeyAuto" value="1" />
            )}
            <FactInput
              locale={locale}
              label={t('bb.writeFact')}
              placeholder={t('bb.writeFact')}
              testId="add-write-text"
              autoFocus
              multiline
            />
            <span className="bsp-lbl">{t('bb.addWhere')}</span>
            <div className="bsp-bb-chips" role="group" aria-label={t('bb.addWhere')}>
              {places.map((entry) => (
                <button
                  key={entry.id}
                  type="button"
                  className="bsp-chip bsp-bb-place"
                  aria-pressed={entry.id === place}
                  data-keep-open=""
                  data-testid={`add-write-place-${entry.id}`}
                  onClick={() => setPlace(entry.id)}
                >
                  {entry.label}
                </button>
              ))}
            </div>
            {permissions.review ? null : (
              <small className="bsp-bb-add-note">{t('bb.sendForReviewNote')}</small>
            )}
            <span className="bsp-bb-acts">
              <SubmitButton
                className="bsp-btn bsp-sm bsp-pur"
                disabled={chosen === null}
                data-keep-open=""
                data-testid="add-write-save"
              >
                {t(permissions.review ? 'common.save' : 'bb.sendForReview')}
              </SubmitButton>
              <button
                type="button"
                className="bsp-btn bsp-sm bsp-ghost"
                data-keep-open=""
                onClick={() => setWriting(false)}
              >
                {t('common.cancel')}
              </button>
            </span>
          </form>
        ) : (
          <>
            {permissions.edit ? (
              <button
                type="button"
                className="bsp-bb-mi"
                data-keep-open=""
                data-testid="add-write"
                onClick={() => setWriting(true)}
              >
                <MenuRow icon="write" title={t('bb.addWrite')} sub={t('bb.addWriteSub')} />
              </button>
            ) : null}
            {upload ? (
              <label className="bsp-bb-mi">
                <MenuRow icon="file" title={t('bb.addFile')} sub={t('bb.addFileSub')} />
                <input
                  type="file"
                  className="bs-control bsp-bb-file"
                  accept={acceptOf(sourceRules)}
                  aria-label={t('bb.addFile')}
                  data-testid="brand-brain-upload"
                  onChange={(event) => {
                    const file = event.target.files?.[0];
                    if (file) onFile(file);
                    event.target.value = '';
                  }}
                />
              </label>
            ) : null}
            {permissions.upload ? (
              <button
                type="button"
                className="bsp-bb-mi"
                data-testid="add-website"
                onClick={onWebsite}
              >
                <MenuRow icon="site" title={t('bb.addSite')} sub={t('bb.addSiteSub')} />
              </button>
            ) : null}
            {onAsk ? (
              <button type="button" className="bsp-bb-mi" data-testid="add-ask" onClick={onAsk}>
                <MenuRow icon="chat" title={t('bb.addChat')} sub={t('bb.addChatSub')} />
              </button>
            ) : null}
          </>
        )}
      </div>
    </MoreDisclosure>
  );
}
