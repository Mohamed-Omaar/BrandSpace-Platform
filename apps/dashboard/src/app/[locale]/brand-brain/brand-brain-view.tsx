'use client';

import Link from 'next/link';
import { MoreDisclosure } from '../../../components/more-disclosure';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useT } from '../../../i18n/words-context';
import { AreaDrawer, type DrawerPrefill, type QuestionFocus } from './area-drawer';
import { FactGroups } from './fact-groups';
import { KnowledgeTop } from './knowledge-top';
import { NextUp, type ConfidentPreviewEntry, type QueueFilter } from './next-up';
import { VoiceTab } from './voice-tab';
import { LookCard, type LookViewData } from './look-card';
import { SourceRow, type SourceRowData } from './source-row';
import { ConfirmDialog, SegmentPill, prefersReducedMotion } from '@brandspace/ui';
import {
  mergeDuplicatesAction,
  uploadSourceAction as uploadFormAction,
  readWebsiteAction,
} from './actions';
import type { UploadRules } from '../../../components/upload-rules';
import { PendingWatch } from '../../../components/pending-watch';
import {
  UploadFileInput,
  UploadForm,
  UploadRulesLine,
  UploadStatus,
  uploadTexts,
  useUploadState,
} from '../../../components/upload-field';
import { CopilotLink, OPEN_COPILOT_EVENT } from '../../../components/copilot-link';
import { useRouter } from 'next/navigation';
import { SubmitButton } from '../../../components/pending-submit';

/**
 * The Brand Brain client island — the composition the owner approved for it
 * (D-633, an exception to D-468), in the product's own tokens.
 *
 * Three tabs. KNOWLEDGE is the top card (a small orb, the facts, the areas
 * complete, "Add knowledge"), the one "Next up" queue, and every fact in plain
 * rows — or, with an area open, that area's view in their place. VOICE is how
 * the brand speaks. BRAND KIT is its logo, colours and fonts. "Sources" and
 * "Ask the brand" are buttons beside the tabs: one opens the files and website
 * the facts came from, the other the Copilot (D-594 — there is one assistant).
 *
 * THE DATA IS THE WORKSPACE'S, VALUE FOR VALUE: every number was computed on
 * the server from stored state.
 */

export type BrandBrainTab = 'knowledge' | 'voice' | 'look' | 'sources';
export type { QueueFilter };

export interface AreaItemData {
  readonly id: string;
  readonly itemKey: string;
  readonly title: string;
  readonly body: string;
  readonly origin: string;
  readonly originLabel: string;
  /*
   * WHICH OF THE FOUR MEMORIES THIS FACT LIVES IN (P6-07).
   *
   * The screen carried `origin` — human, document, AI — and never the LAYER,
   * which is the other half of the model and the half that decides precedence.
   * A reader could see that a fact was AI-inferred and not that it sat in the
   * lowest-authority memory and therefore could never overwrite anything above
   * it. `memoryRank` is the position the engine itself uses, so the screen
   * explains the rule rather than restating an opinion about it.
   */
  readonly memory: string;
  readonly memoryLabel: string;
  readonly memoryRank: number;
  readonly memoryDepth: number;
  readonly version: number;
  readonly stale: boolean;
  /** When it was last written, in milliseconds: the rows show the newest first. */
  readonly updatedAt: number;
  /** D6 — the fact's last valid day (`YYYY-MM-DD`, workspace-local), or null. */
  readonly validUntil: string | null;
  /** D6 — that day has passed in the workspace's time zone: not used in writing. */
  readonly expired: boolean;
  /** Both languages as stored, for the Edit form. */
  readonly edit: {
    readonly titleEn: string;
    readonly titleAr: string;
    readonly bodyEn: string;
    readonly bodyAr: string;
  };
  /** D-294 — "Updated 3 Sep 2026 · by Sara · from brand-guide.pdf". */
  readonly provenance: string;
  /**
   * D6 remainder (Phase 2C-3) — distinct live posts whose current recorded
   * usage holds this fact (M5). A count; no post is named.
   */
  readonly usedInPosts: number;
}

/** C4 + decision 2.b — the Voice tab, from TONE_OF_VOICE and DO_DONT facts. */
export interface VoiceData {
  readonly words: AreaItemData | null;
  readonly tone: readonly AreaItemData[];
  readonly dos: readonly AreaItemData[];
  readonly donts: readonly AreaItemData[];
  readonly unsorted: readonly AreaItemData[];
}

/** Q19 — a key question with no answer. */
export interface MissingQuestionData {
  readonly area: string;
  readonly areaLabel: string;
  readonly itemKey: string;
  readonly prompt: string;
  /** Fix PR 2c — what the chip reads: the short wording, or the question. */
  readonly chip: string;
}

/** D-294 — one of the four memories, counted. */
export interface LayerData {
  readonly key: string;
  readonly label: string;
  readonly description: string;
  readonly count: number;
  /** Learnings waiting on a person (the LEARNING layer only). */
  readonly pending: number;
}

export interface AreaCardData {
  readonly area: string;
  readonly label: string;
  readonly description: string;
  readonly status: 'COMPLETE' | 'NEEDS_ATTENTION' | 'IN_PROGRESS' | 'EMPTY';
  readonly statusLabel: string;
  readonly activeItems: number;
  /** Q19 — "answered n of m": the area's key questions with a usable answer. */
  readonly answered: number;
  readonly total: number;
  readonly questions: readonly {
    readonly itemKey: string;
    readonly prompt: string;
    readonly answered: boolean;
  }[];
  readonly pendingCandidates: number;
  readonly attention: readonly string[];
  /** The reasons behind `attention`, untranslated, to group them. */
  readonly attentionCodes: readonly string[];
  readonly items: readonly AreaItemData[];
}

export interface CandidateData {
  readonly id: string;
  readonly area: string;
  readonly itemKey: string;
  readonly title: string;
  readonly body: string;
  /** D4 — High / Medium / Low, translated, from the configured thresholds. */
  readonly confidenceLabel: string;
  /** The configured band the label names — it picks the prototype's pill. */
  readonly confidenceLevel: 'high' | 'medium' | 'low';
  /** D4 — why, from what was recorded when the candidate was made. */
  readonly confidenceWhy: string;
  readonly areaLabel: string;
  /** D4 — the source's own words. */
  readonly snippet: string | null;
  /** D4 — the approved fact this would replace, shown beside it. */
  readonly replaced: {
    readonly area: string;
    readonly itemId: string;
    readonly title: string;
    readonly body: string;
  } | null;
  /** Decision 2.a — false where precedence refuses a plain accept (D-65). */
  readonly acceptAllowed: boolean;
  /** D-633 — a rule that says neither "do" nor "don't": the reviewer picks. */
  readonly needsSide: boolean;
  readonly evidence: readonly string[];
  readonly replacesExisting: boolean;
  /** P6-11 — an analytics inference or a document extract; D7 — or a member's proposal. */
  readonly source: 'ANALYTICS' | 'DOCUMENT' | 'MEMBER';
  /** D7 — "Proposed by Sara", for a MEMBER candidate; null otherwise. */
  readonly proposedBy: string | null;
  /** The finding an analytics learning was drawn from, when the reader may open it. */
  readonly sourceHref: string | null;
  /** The measurements behind an analytics learning, as a translated sentence. */
  readonly measured: string | null;
  /** A human-approved fact this learning disagrees with, as a translated sentence. */
  readonly conflict: string | null;
  /** Both languages of the proposal, to prefill an edit-then-accept. */
  readonly edit: {
    readonly titleEn: string;
    readonly titleAr: string;
    readonly bodyEn: string;
    readonly bodyAr: string;
  };
}

/** One source row — see `source-row.tsx` (Phase 2C-4, D5). */
export type SourceData = SourceRowData;

export interface BrandBrainPermissions {
  readonly edit: boolean;
  readonly upload: boolean;
  readonly review: boolean;
  readonly remove: boolean;
  readonly chat: boolean;
  /** PR F (b), Q9 — the member may ask, but no model can answer now. */
  readonly chatOff?: boolean;
  /** Final walk — no AI task can run, so nothing reads the facts for a model yet. */
  readonly aiOff?: boolean;
}

export function BrandBrainView({
  locale,
  brandId,
  brandName,
  understanding,
  layers,
  missing,
  voice,
  look,
  initialTab,
  focusCandidateId,
  initialQueue,
  today,
  confident,
  copilotHref,
  profileHref,
  notes = null,
  answered,
  totalQuestions,
  totalActiveItems,
  sourceCount,
  areas,
  candidates,
  sources,
  permissions,
  drawerStart = null,
  duplicateCount = 0,
  initialFocus = null,
  initialArea = null,
  sourceRules = null,
  websiteHost = null,
}: {
  /** PR C — the brand's website host, for "Read our website"; null when none is set. */
  websiteHost?: string | null;
  /** Batch 7 (A3): what a source may be, from activated configuration; null when uploads are off. */
  sourceRules?: UploadRules | null;
  locale: string;
  brandId: string;
  brandName: string;
  /** "BrandSpace understands this brand from 12 approved facts…" — counted, never scored. */
  understanding: string;
  layers: readonly LayerData[];
  /** Q19 — every unanswered key question, in the queue's order. */
  missing: readonly MissingQuestionData[];
  voice: VoiceData;
  /**
   * Phase 2C-2 — colours, logo and fonts, with whether this member may change
   * them (`brand.manage`) and upload files (`assets.upload`). Null without
   * `brand.read`.
   */
  look: {
    readonly data: LookViewData;
    /** Batch 7 (A3): why the last logo or font upload was refused, and which one. */
    readonly uploadRefusal?: { readonly for: string; readonly message: string } | null;
    readonly canManage: boolean;
    readonly canUpload: boolean;
    readonly canGenerate: boolean;
  } | null;
  initialTab: BrandBrainTab;
  /** `?candidate=` — the queue starts at this candidate. */
  focusCandidateId: string | null;
  /** D-633 — which part of "Next up" the person was working through. */
  initialQueue: QueueFilter;
  /** Today in the workspace's calendar (`YYYY-MM-DD`). */
  today: string;
  /** D4 — the preview for "Accept the confident ones". Empty without review rights. */
  confident: readonly ConfidentPreviewEntry[];
  /** The global Copilot, scoped to Brand Brain; null when the member may not use it. */
  copilotHref: string | null;
  /** D-298 (§11) — the brand's identity, one click from its knowledge; null without `brand.read`. */
  profileHref: string | null;
  /** Round 4 (5.6) — the brand's notes, under the "⋯" rather than under the areas. */
  notes?: React.ReactNode;
  /** Q19 — key questions answered across every area, and how many there are. No score. */
  answered: number;
  totalQuestions: number;
  totalActiveItems: number;
  sourceCount: number;
  areas: readonly AreaCardData[];
  candidates: readonly CandidateData[];
  sources: readonly SourceData[];
  permissions: BrandBrainPermissions;
  /**
   * D7/D8/D9, PR B — the Copilot's "save this fact" hand-over and the Studio's
   * "Fix it" open the area: its add form prefilled, or that fact's edit box.
   */
  /** PR B — today's duplicate facts, for the one-time clean-up card (review rights only). */
  duplicateCount?: number;
  drawerStart?: {
    readonly area: string;
    readonly prefill: DrawerPrefill | null;
    readonly editFactId: string | null;
  } | null;
  /** D12 (Phase 2C-4) — Home's missing-question link: this area, this question. */
  /** PR D (Strategy 9) — `?area=<key>` alone: that area, open. */
  initialArea?: string | null;
  initialFocus?: {
    readonly area: string;
    readonly itemKey: string;
    readonly prompt: string;
  } | null;
}) {
  const t = useT();
  const [tab, setTabState] = useState<BrandBrainTab>(initialTab);
  const [openArea, setOpenArea] = useState<string | null>(
    initialFocus?.area ?? drawerStart?.area ?? initialArea ?? null,
  );
  const [focus, setFocus] = useState<QuestionFocus | null>(
    initialFocus ? { itemKey: initialFocus.itemKey, prompt: initialFocus.prompt } : null,
  );
  const [editFact, setEditFact] = useState<string | null>(null);
  const [filter, setFilter] = useState<QueueFilter>(focusCandidateId ? 'review' : initialQueue);
  const [candidateFirst, setCandidateFirst] = useState<string | null>(focusCandidateId);
  const [pendingDrop, setPendingDrop] = useState<{ file: File; area: string | null } | null>(null);
  const [chosenName, setChosenName] = useState<string | null>(null);
  const uploadRef = useRef<HTMLFormElement | null>(null);
  const fileRef = useRef<HTMLInputElement | null>(null);
  const dropAreaRef = useRef<HTMLInputElement | null>(null);
  const queueRef = useRef<HTMLElement | null>(null);
  const websiteRef = useRef<HTMLFormElement | null>(null);
  const toWebsite = useRef(false);
  const tabsRef = useRef<HTMLDivElement | null>(null);

  const byArea = useMemo(() => new Map(areas.map((a) => [a.area, a])), [areas]);
  const pendingTotal = areas.reduce((sum, area) => sum + area.pendingCandidates, 0);
  const expired = areas.flatMap((area) =>
    area.items
      .filter((item) => item.expired)
      .map((item) => ({ area: area.area, areaLabel: area.label, item })),
  );
  const readySources = sources.filter((source) => source.status === 'READY').length;

  /*
   * THE TAB IS AN ADDRESS (D1): it is written into `?tab=` without a
   * navigation, so a reload, a shared link and a form's redirect all land on
   * the same tab.
   */
  const setTab = useCallback((next: BrandBrainTab) => {
    setTabState(next);
    try {
      const url = new URL(window.location.href);
      if (next === 'knowledge') url.searchParams.delete('tab');
      else url.searchParams.set('tab', next);
      window.history.replaceState(window.history.state, '', url);
    } catch {
      // A sandboxed frame without history access keeps the tab in state only.
    }
  }, []);

  /*
   * PR B (D-594) — ONE ASSISTANT. "Ask the brand", the orb and an
   * area's "Ask Copilot" open the Copilot's side panel on this page (Brand
   * Brain is its surface, this brand its brand), an area's question put in the
   * box and never sent. Where no panel answers the request, the Copilot page
   * opens with the same question. Final walk (Q9): the Copilot is AI; while it
   * cannot run, or the member may not use it, nothing offers it.
   */
  const chatOff = !permissions.chat;
  const router = useRouter();
  const openChat = useCallback(
    (area: string | null) => {
      const label = area ? (byArea.get(area)?.label ?? null) : null;
      const request = label ? t('bb.copilotAskArea').replace('{area}', label) : '';
      const open = new CustomEvent(OPEN_COPILOT_EVENT, { cancelable: true, detail: { request } });
      if (window.dispatchEvent(open) && copilotHref) {
        router.push(
          request
            ? `${copilotHref}${copilotHref.includes('?') ? '&' : '?'}ask=${encodeURIComponent(request)}`
            : copilotHref,
        );
      }
    },
    [byArea, copilotHref, router, t],
  );

  /**
   * A file dropped on the orb or an area, or chosen under "Add knowledge".
   *
   * It does NOT upload silently. The file is placed on the real upload form —
   * on the Sources tab — and the customer confirms: an upload consumes storage,
   * creates review work and is visible to the whole workspace (CLAUDE.md §2.5).
   */
  const onDropFile = useCallback(
    (area: string | null, file: File) => {
      if (!permissions.upload) return;
      setPendingDrop({ file, area });
      setTab('sources');
    },
    [permissions.upload, setTab],
  );

  // Once the Sources tab has mounted its form, the dropped file lands on it.
  useEffect(() => {
    if (tab !== 'sources' || !pendingDrop) return;
    const input = fileRef.current;
    const form = uploadRef.current;
    if (!input || !form) return;
    const transfer = new DataTransfer();
    transfer.items.add(pendingDrop.file);
    input.files = transfer.files;
    // Batch 7 (A3): a dropped file is judged like a chosen one — the same
    // change event, so a type or size the server would refuse says so here.
    input.dispatchEvent(new Event('change', { bubbles: true }));
    if (dropAreaRef.current) dropAreaRef.current.value = pendingDrop.area ?? '';
    form.scrollIntoView({ behavior: prefersReducedMotion() ? 'auto' : 'smooth', block: 'center' });
    setPendingDrop(null);
  }, [tab, pendingDrop]);

  /** "Read my website": the website card of Sources, with its button under the finger. */
  const onWebsite = useCallback(() => {
    toWebsite.current = true;
    setTab('sources');
  }, [setTab]);
  useEffect(() => {
    if (tab !== 'sources' || !toWebsite.current) return;
    toWebsite.current = false;
    const form = websiteRef.current;
    form?.scrollIntoView({ behavior: prefersReducedMotion() ? 'auto' : 'smooth', block: 'center' });
    form?.querySelector('button')?.focus({ preventScroll: true });
  }, [tab]);

  const showArea = useCallback(
    (area: string, factId: string | null = null) => {
      setTab('knowledge');
      setFocus(null);
      setEditFact(factId);
      setOpenArea(area);
    },
    [setTab],
  );

  /** One fact of the queue first: an area's "Review", or a suggestion on Voice. */
  const openReview = useCallback(
    (candidateId: string | null) => {
      setTab('knowledge');
      setOpenArea(null);
      setFocus(null);
      setFilter('review');
      setCandidateFirst(candidateId);
      window.requestAnimationFrame(() =>
        queueRef.current?.scrollIntoView({
          behavior: prefersReducedMotion() ? 'auto' : 'smooth',
          block: 'start',
        }),
      );
    },
    [setTab],
  );

  const openAreaData = openArea ? (byArea.get(openArea) ?? null) : null;

  const tabs: readonly { readonly id: BrandBrainTab; readonly label: string }[] = [
    { id: 'knowledge', label: t('bb.tab.knowledge') },
    { id: 'voice', label: t('bb.tab.voice') },
    { id: 'look', label: t('bb.tab.look') },
  ];
  const onTabs = tab !== 'sources';
  const voicePending = (area: string) =>
    permissions.review ? 0 : (byArea.get(area)?.pendingCandidates ?? 0);

  return (
    <div className="bsp-bb">
      <div className="bsp-bb-headrow">
        {/*
          D1 — THE TABS, in the product's segmented switch. They stay a real
          tablist: arrow keys move along it, in reading order.
        */}
        <div
          ref={tabsRef}
          className="bsp-seg bsp-bb-tabs"
          role="tablist"
          aria-label={t('bb.tabsLabel')}
          data-testid="brand-brain-tabs"
          onKeyDown={(event) => {
            const keys = ['ArrowRight', 'ArrowLeft', 'Home', 'End'];
            if (!keys.includes(event.key)) return;
            event.preventDefault();
            const index = Math.max(
              0,
              tabs.findIndex((entry) => entry.id === tab),
            );
            const rtl = getComputedStyle(event.currentTarget).direction === 'rtl';
            const forward = rtl ? 'ArrowLeft' : 'ArrowRight';
            let next = index;
            if (event.key === 'Home') next = 0;
            else if (event.key === 'End') next = tabs.length - 1;
            else if (event.key === forward) next = (index + 1) % tabs.length;
            else next = (index - 1 + tabs.length) % tabs.length;
            const target = tabs[next];
            if (target) {
              setTab(target.id);
              tabsRef.current?.querySelector<HTMLElement>(`#tab-${target.id}`)?.focus();
            }
          }}
        >
          <SegmentPill selector='[aria-selected="true"]' />
          {tabs.map((entry, index) => (
            <button
              key={entry.id}
              type="button"
              role="tab"
              id={`tab-${entry.id}`}
              className="bsp-seg-item"
              data-testid={`tab-${entry.id}`}
              aria-selected={entry.id === tab}
              aria-controls={entry.id === tab ? `panel-${entry.id}` : undefined}
              tabIndex={entry.id === tab || (!onTabs && index === 0) ? 0 : -1}
              onClick={() => setTab(entry.id)}
            >
              {entry.label}
            </button>
          ))}
        </div>
        <span className="bsp-bb-headrow-a">
          <button
            type="button"
            id="tab-sources"
            className="bsp-btn bsp-sm bsp-sec"
            aria-pressed={!onTabs}
            data-testid="tab-sources"
            onClick={() => setTab(onTabs ? 'sources' : 'knowledge')}
          >
            {t('bb.tab.sources')} <span className="bsp-ltr bsp-bb-next-n">{sourceCount}</span>
          </button>
          {chatOff ? null : (
            <button
              type="button"
              className="bsp-btn bsp-sm bsp-sec"
              data-testid="brand-brain-ask-brand"
              onClick={() => openChat(null)}
            >
              {t('bb.askBrand')}
            </button>
          )}
        </span>
      </div>

      <div
        role={onTabs ? 'tabpanel' : 'region'}
        id={`panel-${tab}`}
        aria-labelledby={`tab-${tab}`}
        data-testid={`panel-${tab}`}
        tabIndex={-1}
        className="bsp-bb-panel"
      >
        {tab === 'knowledge' ? (
          openAreaData ? (
            <AreaDrawer
              key={`${openAreaData.area}:${editFact ?? ''}`}
              locale={locale}
              brandId={brandId}
              area={openAreaData}
              candidates={candidates.filter((entry) => entry.area === openAreaData.area)}
              focus={focus}
              permissions={permissions}
              sourceRules={sourceRules}
              onClose={() => {
                setOpenArea(null);
                setFocus(null);
                setEditFact(null);
              }}
              onAskAbout={(area: string) => openChat(area)}
              prefill={
                drawerStart && drawerStart.area === openAreaData.area ? drawerStart.prefill : null
              }
              startEditing={
                editFact ??
                (drawerStart && drawerStart.area === openAreaData.area
                  ? drawerStart.editFactId
                  : null)
              }
              onReview={(area) =>
                openReview(candidates.find((entry) => entry.area === area)?.id ?? null)
              }
            />
          ) : (
            <>
              <KnowledgeTop
                // A fact added or sent closes the menu it was written in.
                key={`${totalActiveItems}:${pendingTotal}`}
                locale={locale}
                brandId={brandId}
                brandName={brandName}
                facts={totalActiveItems}
                areas={areas}
                permissions={permissions}
                sourceRules={sourceRules}
                onAsk={chatOff ? null : () => openChat(null)}
                onDropFile={onDropFile}
                onWebsite={onWebsite}
                more={
                  <MoreDisclosure label={t('bb.more')} testId="brand-brain-more" align="start">
                    <b className="bsp-bb-more-q" data-testid="completion-answered">
                      {t('bb.answeredOf')
                        .replace('{answered}', String(answered))
                        .replace('{total}', String(totalQuestions))}
                    </b>
                    <p className="bsp-bb-und" data-testid="brand-brain-understands">
                      {understanding}
                    </p>
                    <ul
                      className="bsp-bb-layers"
                      data-testid="brand-brain-layers"
                      aria-label={t('bb.layersTitle')}
                    >
                      {layers.map((layer) => (
                        <li
                          key={layer.key}
                          className="bsp-pill bsp-p-neu"
                          data-testid={`brand-brain-layer-${layer.key}`}
                          title={layer.description}
                        >
                          {layer.label} · <b className="bsp-ltr">{layer.count}</b>
                          {layer.pending > 0
                            ? ` · ${t('bb.layerPending').replace('{count}', String(layer.pending))}`
                            : ''}
                        </li>
                      ))}
                      <li className="bsp-pill bsp-p-neu">
                        {t('bb.knowledgeItems')} ·{' '}
                        <b className="bsp-ltr" data-testid="metric-items">
                          {totalActiveItems}
                        </b>
                      </li>
                      <li className="bsp-pill bsp-p-neu">
                        {t('bb.sourceDocuments')} ·{' '}
                        <b className="bsp-ltr" data-testid="metric-sources">
                          {sourceCount}
                        </b>
                        {sourceCount > 0 ? ` · ${readySources} ${t('bb.source.READY')}` : ''}
                      </li>
                    </ul>
                    {copilotHref || profileHref ? (
                      <div className="bsp-bb-acts">
                        {copilotHref ? (
                          <CopilotLink
                            href={copilotHref}
                            className="bsp-btn bsp-sm bsp-sec"
                            testId="brand-brain-ask"
                          >
                            {t('bb.askAboutBrand')}
                          </CopilotLink>
                        ) : null}
                        {profileHref ? (
                          <Link
                            href={profileHref}
                            className="bsp-btn bsp-sm bsp-ghost"
                            data-testid="brand-brain-profile"
                          >
                            {t('bb.openProfile')}
                          </Link>
                        ) : null}
                      </div>
                    ) : null}
                    {notes ? (
                      <details className="bsp-bb-notes" data-testid="brand-brain-notes">
                        <summary className="bsp-chip bsp-fdis-chip">{t('notes.title')}</summary>
                        {notes}
                      </details>
                    ) : null}
                  </MoreDisclosure>
                }
              />
              <NextUp
                ref={queueRef}
                locale={locale}
                brandId={brandId}
                today={today}
                permissions={permissions}
                candidates={candidates}
                pendingTotal={pendingTotal}
                expired={expired}
                missing={missing}
                confident={confident}
                filter={filter}
                onFilter={setFilter}
                focusId={candidateFirst}
                onEditFact={showArea}
              />
              {duplicateCount > 0 && permissions.review ? (
                <DuplicatesCard locale={locale} brandId={brandId} count={duplicateCount} />
              ) : null}
              <FactGroups
                locale={locale}
                brandId={brandId}
                areas={areas}
                missing={missing}
                permissions={permissions}
                onOpenArea={showArea}
                onDropFile={onDropFile}
              />
            </>
          )
        ) : null}

        {tab === 'voice' ? (
          <VoiceTab
            locale={locale}
            brandId={brandId}
            voice={voice}
            suggestions={candidates.filter(
              (entry) => entry.area === 'TONE_OF_VOICE' || entry.area === 'DO_DONT',
            )}
            pending={{ tone: voicePending('TONE_OF_VOICE'), rules: voicePending('DO_DONT') }}
            canEdit={permissions.edit}
            canReview={permissions.review}
            profileHref={profileHref}
            onOpenArea={showArea}
            onReview={openReview}
            aiOff={permissions.aiOff === true}
          />
        ) : null}

        {tab === 'look' ? (
          <section className="bsp-bb-look" data-testid="brand-brain-look">
            {look ? (
              <LookCard
                locale={locale}
                brandId={brandId}
                look={look.data}
                canManage={look.canManage}
                canUpload={look.canUpload}
                canGenerate={look.canGenerate}
                uploadRefusal={look.uploadRefusal ?? null}
              />
            ) : (
              <p className="bsp-card bsp-bb-kitno">{t('bb.kitNoAccess')}</p>
            )}
          </section>
        ) : null}

        {tab === 'sources' ? (
          /* SOURCES — `Main.dc.html` lines 878–897: the upload card, then the list. */
          <section className="bsp-bb-src" id="bb-sources" data-testid="sources-card">
            {/* Batch 7 (A3): a file being read moves on screen until it is read or refused. */}
            <PendingWatch
              locale={locale}
              sources={sources.filter((source) => source.reading).map((source) => source.id)}
            />
            {/*
              The real upload form, and the target of a dropped or chosen file.
              It is rendered only when the caller may upload: a control that
              looks live and answers 404 is worse than one that is not there.
            */}
            {permissions.upload && sourceRules ? (
              <UploadForm
                formRef={uploadRef}
                action={uploadFormAction}
                relay={{ kind: 'brand-source' }}
                rules={sourceRules}
                locale={locale}
                texts={uploadTexts(t)}
                data-testid="upload-form"
                className="bsp-card bsp-bb-upcard"
              >
                <input type="hidden" name="locale" value={locale} />
                <input type="hidden" name="brandId" value={brandId} />
                <input type="hidden" name="tab" value="sources" />
                <input type="hidden" name="area" ref={dropAreaRef} defaultValue="" />
                <span className="bsp-bb-uprow">
                  <label className="bsp-btn bsp-pur bsp-bb-pick">
                    <svg
                      width="15"
                      height="15"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      aria-hidden="true"
                    >
                      <path d="M12 16V4M7 9l5-5 5 5M4 20h16" />
                    </svg>
                    {t('bb.uploadFiles')}
                    <UploadFileInput
                      inputRef={fileRef}
                      name="file"
                      required
                      className="bs-control bsp-bb-file"
                      data-testid="upload-input"
                      aria-label={t('bb.uploadChoose')}
                      onChosen={(file) => setChosenName(file?.name ?? null)}
                    />
                  </label>
                  {chosenName ? (
                    <span className="bsp-bb-upname bsp-ltr" data-testid="upload-chosen">
                      {chosenName}
                    </span>
                  ) : null}
                  {/* Gate 2b — the prototype's one button; sending appears once a file is chosen. */}
                  {chosenName ? (
                    <UploadSubmit label={t('bb.upload')} pendingLabel={t('bb.uploading')} />
                  ) : null}
                </span>
                {/* Batch 7 (A3): the configured formats and size, not a fixed sentence. */}
                <UploadRulesLine className="bsp-bb-uphint" />
                <UploadStatus testId="upload-status" />
              </UploadForm>
            ) : null}

            {/*
              PR C — READ OUR WEBSITE. The upload card's own classes and the
              shared pending button: no new visual language. The pages become
              one source on the list below; what they propose waits for review.
            */}
            {permissions.upload ? (
              <form
                ref={websiteRef}
                action={readWebsiteAction}
                className="bsp-card bsp-bb-upcard"
                data-testid="website-form"
              >
                <input type="hidden" name="locale" value={locale} />
                <input type="hidden" name="brandId" value={brandId} />
                <input type="hidden" name="tab" value="sources" />
                <span className="bsp-bb-uprow">
                  <SubmitButton
                    className="bsp-btn bsp-bb-pick"
                    pendingLabel={t('bb.website.reading')}
                    disabled={websiteHost === null}
                    data-testid="website-read"
                  >
                    {t('bb.website.read')}
                  </SubmitButton>
                  {websiteHost ? (
                    <span className="bsp-bb-upname bsp-ltr" data-testid="website-host">
                      {websiteHost}
                    </span>
                  ) : null}
                </span>
                <span className="bsp-bb-uphint">
                  {websiteHost ? t('bb.website.hint') : t('bb.website.missing')}
                </span>
              </form>
            ) : null}

            <div className="bsp-card bsp-bb-srclist">
              {sources.length === 0 ? (
                <p className="bsp-bb-srcempty">{t('bb.sourcesNone')}</p>
              ) : (
                <ul data-testid="source-list">
                  {sources.map((source) => (
                    <SourceRow
                      key={source.id}
                      locale={locale}
                      source={source}
                      canUpload={permissions.upload}
                      canDrop={permissions.upload && permissions.edit}
                    />
                  ))}
                </ul>
              )}
            </div>
          </section>
        ) : null}
      </div>
    </div>
  );
}

/**
 * PR B (D-594) — THE ONE-TIME CLEAN-UP OF TODAY'S DUPLICATES: shown only while
 * there are some, to a member who may approve facts, and merged only after the
 * shared confirmation. An APPROVED DESIGN-SYSTEM EXTENSION (CLAUDE.md §4.2),
 * composed of the bulk card's own classes and `ConfirmDialog`.
 */
function DuplicatesCard({
  locale,
  brandId,
  count,
}: {
  locale: string;
  brandId: string;
  count: number;
}) {
  const t = useT();
  const [confirming, setConfirming] = useState(false);
  const formRef = useRef<HTMLFormElement | null>(null);
  return (
    <section className="bsp-card bsp-bb-bulk" data-testid="duplicates-card">
      <form ref={formRef} action={mergeDuplicatesAction} className="bsp-bb-bulk-f">
        <input type="hidden" name="locale" value={locale} />
        <input type="hidden" name="brandId" value={brandId} />
        <b data-testid="duplicates-count">
          {t('bb.duplicatesFound').replace('{count}', String(count))}
        </b>
        <span className="bsp-bb-bulk-none">{t('bb.duplicatesBody')}</span>
        <span className="bsp-bb-bulk-acts">
          <button
            type="button"
            className="bsp-btn bsp-sm bsp-sec"
            data-testid="duplicates-merge"
            onClick={() => setConfirming(true)}
          >
            {t('bb.duplicatesMerge')}
          </button>
        </span>
      </form>
      <ConfirmDialog
        open={confirming}
        onClose={() => setConfirming(false)}
        onConfirm={() => {
          setConfirming(false);
          formRef.current?.requestSubmit();
        }}
        title={t('bb.duplicatesConfirm').replace('{count}', String(count))}
        description={t('bb.duplicatesBody')}
        confirmLabel={t('bb.duplicatesMerge')}
        cancelLabel={t('common.cancel')}
        closeLabel={t('common.close')}
        testId="duplicates-dialog"
      />
    </section>
  );
}

/**
 * The upload button, with its in-flight state (Phase 2C-4): "Uploading…" and
 * disabled while the file travels, so a 20 MiB document does not read as a
 * button that did nothing, and a second press cannot send it twice.
 */
function UploadSubmit({ label, pendingLabel }: { label: string; pendingLabel: string }) {
  const { pending } = useUploadState();
  return (
    <button
      type="submit"
      className="bsp-btn bsp-sm bsp-sec"
      data-testid="upload-submit"
      disabled={pending}
      aria-busy={pending}
    >
      {pending ? pendingLabel : label}
    </button>
  );
}
