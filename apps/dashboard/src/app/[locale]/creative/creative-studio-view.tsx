'use client';

import { aiLimitMessage, type ApiErrorBody } from '../../../components/ai-limit';
import Link from 'next/link';
import { formatCredits as formatCreditDisplay } from '../../../server/composer-editor';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { AssetMedia, SegmentPill, WorkingStatus, prefersReducedMotion } from '@brandspace/ui';
import {
  finished,
  useCreativeJobs,
  type CreativeJobState,
  type FollowedJob,
} from '../../../components/creative-job';
import { ColourDots, LayoutSample, StyleSample } from '../../../components/image-samples';
import {
  IMAGE_BADGE_MAX,
  IMAGE_COUNTS,
  IMAGE_MODES,
  IMAGE_PRODUCT_MAX,
  colourBalanceApplies,
  type ColourBalance,
  type ImageCount,
  type ImageLayout,
  type ImageMode,
  type PhotoStyleChoice,
} from '@brandspace/shared';
import type { MessageKey } from '../../../i18n/messages';
import { useT } from '../../../i18n/words-context';
import {
  ColourBalanceRow,
  initialColourBalance,
  type ColourBalanceSetup,
} from './colour-balance-row';
import { OpenImage } from './open-image';

/**
 * GENERATE (AC-28; PR 4, D-635) — the approved demo's left panel and results
 * grid, in the product's own colours and formal Arabic.
 *
 * WHY THIS IS A CLIENT ISLAND. Generation takes seconds and can fail, so the
 * screen has to say "working", then show a result or an honest refusal, without
 * losing what the person typed.
 *
 * THE PRICE IS SHOWN BEFORE ANYTHING IS SPENT (AC-28.5). It is the live price
 * of one image times the number asked for, read again whenever the page comes
 * back into view, and SENT with the press: the server refuses when the live
 * price is no longer the one shown, and the new one is shown instead.
 *
 * NOTHING NAMES A MODEL, A PROVIDER OR A PROMPT (AC-28.8).
 */

export interface CreativeFormatOption {
  readonly key: string;
  readonly label: string;
  readonly size: string;
  readonly aspect: string;
  /** Where this shape is used, in words. */
  readonly fits: string;
}

/** A finished image: its job, and the short-lived grant it is shown with. */
export interface ImageShot {
  readonly job: CreativeJobState;
  readonly previewToken: string | null;
  readonly name: string;
}

/** "From your plan": a real post with no image, or a theme of the strategy. */
export interface PlanIdea {
  readonly key: string;
  readonly title: string;
  /** When the post is scheduled; null for a theme. */
  readonly when: string | null;
  /** The post the finished image goes to; null for a theme. */
  readonly contentItemId: string | null;
}

export interface BrandKitSummary {
  readonly palette: readonly string[];
  readonly ruleCount: number;
  readonly hasLogo: boolean;
  /** Brand Brain → Brand kit; null when the reader may not open it. */
  readonly editHref: string | null;
}

/** What one press asks for. The size is a part of it, never read from elsewhere. */
interface Ask {
  readonly mode: ImageMode;
  readonly product: string;
  readonly styleKey: string | null;
  readonly brief: string;
  readonly headline: string;
  readonly badge: string;
  readonly layoutKey: string | null;
  readonly formatKey: string;
  readonly quality: Quality;
  readonly addLogo: boolean;
  readonly colourBalance: ColourBalance | null;
}

interface Price {
  /** One image, in milli-credits, and what it is the price of. */
  readonly each: string;
  readonly of: string;
  readonly covered: number;
  readonly offer: ImageCount | null;
}

/** PR 1 (D-597) — finished images are shown again on return for this long. */
const RESUME_FINISHED_MS = 30 * 60_000;

/** PR A (item 6, F-106) — the image quality values, in the order shown. */
const IMAGE_QUALITIES = ['low', 'medium', 'high'] as const;
type Quality = (typeof IMAGE_QUALITIES)[number];
const QUALITY_KEYS: Readonly<Record<Quality, MessageKey>> = {
  low: 'creative.qualityLow',
  medium: 'creative.qualityMedium',
  high: 'creative.qualityHigh',
};

const FAILURE_KEYS: Readonly<Record<string, MessageKey>> = {
  INSUFFICIENT_CREDITS: 'creative.insufficientCredits',
  QUOTA_EXCEEDED: 'creative.insufficientCredits',
  AI_PAUSED: 'ai.paused',
};

/** A refusal from the server, with what it says about itself. */
class Refusal extends Error {
  constructor(
    readonly code: string,
    readonly details: Readonly<Record<string, unknown>>,
    readonly sentence: string | null,
  ) {
    super(code);
  }
}

export function CreativeStudioView({
  locale,
  brandId,
  formats,
  styles,
  layouts,
  kit,
  ideas,
  earlier,
  start,
  identity = null,
  colourBalance: balanceSetup = null,
}: {
  readonly locale: string;
  readonly brandId: string;
  readonly formats: readonly CreativeFormatOption[];
  /** The brand's photo styles that are on. Their prompts never come here. */
  readonly styles: readonly PhotoStyleChoice[];
  readonly layouts: readonly ImageLayout[];
  readonly kit: BrandKitSummary;
  readonly ideas: readonly PlanIdea[];
  /** The person's own earlier images on this brand, newest first. */
  readonly earlier: readonly ImageShot[];
  /** What the page was opened with (a link from the Brand kit). */
  readonly start: {
    readonly mode: ImageMode;
    readonly styleKey: string | null;
    readonly layoutKey: string | null;
  };
  /** What the image draws on — opened from the purple line. */
  readonly identity?: ReactNode;
  /**
   * 4b (D-627) — the colour balance; null when the brand's palette has fewer
   * than three colours (the row is then not shown and nothing is sent).
   */
  readonly colourBalance?: ColourBalanceSetup | null;
}) {
  const t = useT();
  const language = locale === 'ar' ? 'ar' : 'en';
  const router = useRouter();
  const fieldId = useId();
  const resultsRef = useRef<HTMLDivElement>(null);

  // ------------------------------------------------------------ the form ---
  const [mode, setMode] = useState<ImageMode>(start.mode);
  const [product, setProduct] = useState('');
  const [styleKey, setStyleKey] = useState<string | null>(start.styleKey ?? styles[0]?.key ?? null);
  const [detail, setDetail] = useState('');
  const [brief, setBrief] = useState('');
  const [headline, setHeadline] = useState('');
  const [offerHeadline, setOfferHeadline] = useState('');
  const [badge, setBadge] = useState('');
  const [layoutKey, setLayoutKey] = useState<string | null>(
    start.layoutKey ?? layouts[0]?.key ?? null,
  );
  const [formatKey, setFormatKey] = useState(formats[0]?.key ?? 'square');
  const [quality, setQuality] = useState<Quality>('medium');
  const [addLogo, setAddLogo] = useState(true);
  const [count, setCount] = useState<ImageCount>(1);
  const [colourBalance, setColourBalance] = useState<ColourBalance | null>(() =>
    balanceSetup ? initialColourBalance(balanceSetup) : null,
  );
  /** The post picked from "From your plan": the finished image goes to it. */
  const [forPost, setForPost] = useState<PlanIdea | null>(null);

  const style = styles.find((entry) => entry.key === styleKey) ?? null;
  const layout = layouts.find((entry) => entry.key === layoutKey) ?? null;
  const balanceApplies = colourBalanceApplies({ mode, style });
  const ask: Ask = {
    mode,
    product: mode === 'words' ? '' : product.trim(),
    styleKey: mode === 'words' ? null : styleKey,
    brief: (mode === 'words' ? brief : detail).trim(),
    headline: (mode === 'words' ? headline : mode === 'offer' ? offerHeadline : '').trim(),
    badge: mode === 'offer' ? badge.trim() : '',
    layoutKey: mode === 'offer' ? layoutKey : null,
    formatKey,
    quality,
    addLogo,
    colourBalance: balanceSetup && balanceApplies ? colourBalance : null,
  };
  /** What is still missing, in words; null when Generate can be pressed. */
  const missing: MessageKey | null =
    mode === 'words'
      ? ask.brief === ''
        ? 'creative.need.words'
        : null
      : ask.product === ''
        ? 'creative.need.product'
        : mode === 'offer' && ask.headline === ''
          ? 'creative.need.headline'
          : mode === 'offer' && layout?.kind === 'price-first' && ask.badge === ''
            ? 'creative.need.badge'
            : null;

  // ------------------------------------------------------ what is running ---
  const [busy, setBusy] = useState(false);
  /*
   * A SYNCHRONOUS GUARD, BECAUSE `busy` IS NOT ONE: two clicks in the same tick
   * both read `busy === false`. A ref changes on the line that sets it.
   */
  const inFlight = useRef(false);
  /*
   * ONE KEY PER ATTEMPT, held against exactly what was asked for, so the SAME
   * press sent twice carries the same key and is answered with the same images.
   * A finished press spends it: the next one is another set of images.
   */
  const attempt = useRef<{ signature: string; key: string } | null>(null);
  const [failure, setFailure] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [runIds, setRunIds] = useState<readonly string[]>([]);
  const [runSince, setRunSince] = useState(0);
  const [open, setOpen] = useState<
    | { readonly from: 'run'; readonly index: number }
    | { readonly from: 'earlier'; readonly id: string }
    | null
  >(null);
  const run = useCreativeJobs(runIds, { locale });

  const post = useCallback(
    async (path: string, body: unknown): Promise<Record<string, unknown>> => {
      const response = await fetch(`/api/creative/${path}`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body),
      });
      const payload = (await response.json().catch(() => ({}))) as Record<string, unknown>;
      if (!response.ok) {
        const error = (payload as ApiErrorBody).error;
        throw new Refusal(
          typeof error?.code === 'string' ? error.code : 'INTERNAL',
          error?.details ?? {},
          // PR A2: a daily/monthly AI budget is named, with its reset time.
          aiLimitMessage(
            payload as ApiErrorBody,
            { 'ai.limit.daily': t('ai.limit.daily'), 'ai.limit.monthly': t('ai.limit.monthly') },
            locale,
          ),
        );
      }
      return payload;
    },
    [locale, t],
  );

  // ----------------------------------------------------------- the price ---
  const [price, setPrice] = useState<Price | null>(null);
  /** A price is on its way: Generate waits for it, so none is agreed to unseen. */
  const [pricing, setPricing] = useState(true);
  const newest = useRef(0);
  const lastPrice = useRef<Price | null>(null);
  /*
   * THE LIVE PRICE OF ONE IMAGE of this size and quality, and how many the
   * credits cover. A quote reserves nothing. A later question's answer always
   * wins over an earlier one's.
   */
  const quote = useCallback(
    async (format: string, chosen: Quality, images: ImageCount): Promise<Price | null> => {
      const turn = ++newest.current;
      setPricing(true);
      const found = await post('quote', { formatKey: format, quality: chosen, count: images }).then(
        (payload): Price | null =>
          typeof payload['estimateMilli'] === 'string'
            ? {
                each: payload['estimateMilli'],
                of: `${format}:${chosen}`,
                covered: typeof payload['covered'] === 'number' ? payload['covered'] : images,
                offer: (payload['offer'] as ImageCount | null | undefined) ?? null,
              }
            : null,
        // A price that cannot be read is not worth interrupting for here: with
        // no price on the button, pressing it asks again and says so.
        () => null,
      );
      if (turn === newest.current) {
        const before = lastPrice.current;
        lastPrice.current = found;
        setPrice(found);
        setPricing(false);
        // The same size and quality, at another price than the one on the screen: say so.
        if (found && before && found.of === before.of && found.each !== before.each) {
          setNotice(
            t('creative.price.changed').replace('{price}', formatCredits(found.each, locale)),
          );
        }
      }
      return found;
    },
    [post, t, locale],
  );
  useEffect(() => {
    void quote(formatKey, quality, count);
  }, [quote, formatKey, quality, count]);
  /* The price may have changed while the page was open and out of sight. */
  useEffect(() => {
    const again = () => {
      if (document.visibilityState === 'visible') void quote(formatKey, quality, count);
    };
    document.addEventListener('visibilitychange', again);
    window.addEventListener('focus', again);
    return () => {
      document.removeEventListener('visibilitychange', again);
      window.removeEventListener('focus', again);
    };
  }, [quote, formatKey, quality, count]);

  const shown = price && price.of === `${formatKey}:${quality}` ? price : null;
  const short = shown !== null && shown.covered < count;
  /** What this press costs: the live price of one, times the images asked for. */
  const total = shown
    ? formatCredits((BigInt(shown.each) * BigInt(count)).toString(), locale)
    : null;

  // ------------------------------------------------------------ generate ---
  const say = (key: MessageKey, values: Readonly<Record<string, string>> = {}) =>
    Object.entries(values).reduce<string>(
      (text, [name, value]) => text.replace(`{${name}}`, value),
      t(key),
    );

  /**
   * GENERATE WHAT IS NAMED, never what the form happens to hold when the
   * request leaves (AC-28.2): the adaptation buttons ask for another size in
   * the same press, and the size is part of what they pass.
   */
  const generate = async (asked: Ask, images: ImageCount) => {
    if (busy || inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    setFailure(null);
    setNotice(null);
    let started = false;
    const signature = JSON.stringify([asked, images]);
    if (attempt.current?.signature !== signature) {
      attempt.current = { signature, key: crypto.randomUUID() };
    }
    try {
      /*
       * ONLY A PRICE THAT WAS ON THE SCREEN IS AGREED TO. Another size or
       * quality may cost something else: then it is shown, and nothing starts.
       */
      const agreed = price;
      const of = `${asked.formatKey}:${asked.quality}`;
      const live = agreed?.of === of ? agreed : await quote(asked.formatKey, asked.quality, images);
      if (!live) throw new Refusal('NO_PRICE', {}, t('creative.price.unknown'));
      if (!agreed || (agreed.of !== of && agreed.each !== live.each)) {
        setNotice(say('creative.price.changed', { price: formatCredits(live.each, locale) }));
        return;
      }
      const payload = await post('generate', {
        brandId,
        mode: asked.mode,
        ...(asked.brief !== '' ? { brief: asked.brief } : {}),
        ...(asked.product !== '' ? { product: asked.product } : {}),
        ...(asked.styleKey ? { styleKey: asked.styleKey } : {}),
        ...(asked.layoutKey ? { layoutKey: asked.layoutKey } : {}),
        ...(asked.badge !== '' ? { badge: asked.badge } : {}),
        ...(asked.headline !== '' ? { headline: asked.headline } : {}),
        ...(asked.colourBalance ? { colourBalance: asked.colourBalance } : {}),
        formatKey: asked.formatKey,
        quality: asked.quality,
        addLogo: asked.addLogo,
        count: images,
        expectedPriceMilli: live.each,
        idempotencyKey: attempt.current.key,
      });
      const jobs = Array.isArray(payload['jobs'])
        ? (payload['jobs'] as { id: string }[]).map((job) => job.id)
        : typeof payload['jobId'] === 'string'
          ? [payload['jobId']]
          : [];
      if (jobs.length > 0) {
        // Busy until every image finishes; `run` takes it from here.
        started = true;
        setRunSince(Date.now());
        setRunIds(jobs);
        setOpen(null);
        requestAnimationFrame(() =>
          resultsRef.current?.scrollIntoView({
            block: 'nearest',
            behavior: prefersReducedMotion() ? 'auto' : 'smooth',
          }),
        );
      }
    } catch (error: unknown) {
      const refusal = error instanceof Refusal ? error : new Refusal('INTERNAL', {}, null);
      const reason = refusal.details['reason'];
      if (reason === 'PRICE_CHANGED' && typeof refusal.details['priceMilli'] === 'string') {
        // Nothing was made or charged. The new price goes on the button.
        setNotice(
          say('creative.price.changed', {
            price: formatCredits(refusal.details['priceMilli'], locale),
          }),
        );
        await quote(asked.formatKey, asked.quality, images);
      } else if (reason === 'CREDITS_COVER_SOME') {
        await quote(asked.formatKey, asked.quality, images);
      } else {
        setFailure(refusal.sentence ?? t(FAILURE_KEYS[refusal.code] ?? 'creative.failed'));
      }
    } finally {
      inFlight.current = false;
      if (!started) setBusy(false);
    }
  };

  /*
   * EACH IMAGE'S OWN STATE, NEVER A GUESS. When every one has finished the key
   * is spent: a success means "another image" next time, and a failure needs a
   * new job, because the same key answers with the same finished one.
   */
  const runDone = runIds.length > 0 && run.every((entry) => finished(entry.job));
  const stale = run.some((entry) => entry.stale);
  useEffect(() => {
    if (!runDone) return;
    attempt.current = null;
    setBusy(false);
    // The library's figures, the earlier images and the credits have all moved.
    router.refresh();
  }, [runDone, router]);
  useEffect(() => {
    if (stale) setBusy(false);
  }, [stale]);

  const failureText = (job: CreativeJobState): string => {
    if (job.refund) {
      return say(job.refund === 'done' ? 'creative.refund.done' : 'creative.refund.due', {
        credits: formatCredits(job.creditsRefundedMilli ?? job.creditsChargedMilli ?? '0', locale),
      });
    }
    return t(JOB_FAILURES[job.failureReason ?? ''] ?? 'creative.failed');
  };
  const soleFailure = runIds.length === 1 && run[0]?.job?.status === 'FAILED' ? run[0].job : null;

  /*
   * Back on the page: the newest images asked for HERE (not from a post) are
   * followed again while they are being made, and shown if they finished in the
   * last 30 minutes, so "leave and come back" finds them.
   */
  useEffect(() => {
    let stopped = false;
    const query = new URLSearchParams({ brandId });
    void fetch(`/api/creative/jobs?${query.toString()}`, { cache: 'no-store' })
      .then((response) => (response.ok ? response.json() : null))
      .then((payload: { jobs?: CreativeJobState[] } | null) => {
        const last = payload?.jobs?.find((entry) => entry.contentVariantId === null);
        if (stopped || !last) return;
        const batch = last.batchId
          ? (payload?.jobs ?? []).filter((entry) => entry.batchId === last.batchId)
          : [last];
        const unfinished = batch.some((job) => !finished(job));
        const recent = batch.some(
          (job) =>
            job.status === 'SUCCEEDED' &&
            Date.now() - Date.parse(job.completedAt ?? '') < RESUME_FINISHED_MS,
        );
        if (!unfinished && !recent) return;
        // Newest first in the answer; shown in the order they were asked for.
        const ids = [...batch].reverse().map((job) => job.id);
        setRunSince(Date.parse(last.createdAt ?? '') || Date.now());
        setRunIds((current) => (current.length > 0 ? current : ids));
        if (unfinished) setBusy(true);
      })
      .catch(() => undefined);
    return () => {
      stopped = true;
    };
  }, [brandId]);

  // ------------------------------------------------------------- showing ---
  const titleOf = (job: CreativeJobState): string => {
    const styled = styles.find((entry) => entry.key === job.styleKey)?.name[language];
    return job.product
      ? [job.product, styled].filter(Boolean).join(t('creative.titleJoin'))
      : (job.brief ?? '');
  };
  const shotOf = (entry: FollowedJob | undefined): ImageShot | null =>
    entry?.job?.status === 'SUCCEEDED' && entry.job.assetId
      ? { job: entry.job, previewToken: entry.previewToken, name: entry.name ?? '' }
      : null;
  const older = earlier.filter((shot) => !runIds.includes(shot.job.id));
  const opened =
    open === null
      ? // One image needs no grid: it is shown open at once.
        runIds.length === 1
        ? shotOf(run[0])
        : null
      : open.from === 'run'
        ? shotOf(run[open.index])
        : (earlier.find((shot) => shot.job.id === open.id) ?? null);

  /** The same thing again, or in another size: the image's own ask, not the form's. */
  const askOf = (job: CreativeJobState, format = job.formatKey): Ask => ({
    mode: job.mode ?? 'words',
    product: job.product ?? '',
    styleKey: job.styleKey ?? null,
    // A product photo with no detail is kept with the product as its request.
    brief: job.brief === job.product ? '' : (job.brief ?? ''),
    headline: job.headline ?? '',
    badge: job.badge ?? '',
    layoutKey: job.layoutKey ?? null,
    formatKey: format,
    quality: job.quality ?? 'medium',
    addLogo: job.addLogo ?? true,
    colourBalance: job.colourBalance ?? null,
  });
  const again = (job: CreativeJobState, format = job.formatKey) => {
    const next = askOf(job, format);
    // The price on the button follows what was pressed.
    setFormatKey(next.formatKey);
    setQuality(next.quality);
    setCount(1);
    void generate(next, 1);
  };

  const pick = (idea: PlanIdea) => {
    setMode('words');
    setBrief(idea.title);
    setForPost(idea.contentItemId ? idea : null);
    document.getElementById(`${fieldId}-brief`)?.focus();
  };

  const useHref = (job: CreativeJobState) =>
    forPost?.contentItemId
      ? `/${locale}/content/compose?${new URLSearchParams({
          item: forPost.contentItemId,
          attach: job.assetId ?? '',
        }).toString()}`
      : `/${locale}/content/compose?${new URLSearchParams({
          mode: 'ai',
          asset: job.assetId ?? '',
        }).toString()}`;

  const sampleColours = { main: kit.palette[0] ?? null, accent: kit.palette[2] ?? null };
  const balanceStyles = styles
    .filter((entry) => entry.colourBalance)
    .map((entry) => entry.name[language]);

  const results = opened ? (
    <OpenImage
      locale={locale}
      shot={opened}
      title={titleOf(opened.job)}
      format={formats.find((format) => format.key === opened.job.formatKey) ?? null}
      formats={formats}
      busy={busy}
      useHref={useHref(opened.job)}
      back={open ? () => setOpen(null) : null}
      backKey={
        open?.from === 'run' && runIds.length > 1 ? 'creative.open.options' : 'creative.open.back'
      }
      // Not with a style or a layout that is no longer on offer.
      onAgain={
        (!opened.job.styleKey || styles.some((entry) => entry.key === opened.job.styleKey)) &&
        (!opened.job.layoutKey || layouts.some((entry) => entry.key === opened.job.layoutKey))
          ? (format) => again(opened.job, format)
          : null
      }
    />
  ) : runIds.length > 0 && !soleFailure ? (
    <section className="bsp-gs-run" data-testid="creative-run">
      <div className="bsp-gs-run-h">
        <b>{run[0]?.job ? <bdi>{titleOf(run[0].job)}</bdi> : t('creative.result')}</b>
        <span>
          {formats.find((format) => format.key === (run[0]?.job?.formatKey ?? formatKey))?.label}
        </span>
      </div>
      <div
        className="bsp-gs-grid"
        data-format={run[0]?.job?.formatKey ?? formatKey}
        data-count={runIds.length}
        data-testid="creative-options"
      >
        {run.map((entry, index) => {
          const shot = shotOf(entry);
          const format = entry.job?.formatKey ?? formatKey;
          if (entry.job?.status === 'FAILED') {
            return (
              <div
                key={runIds[index]}
                className="bsp-gs-shot bsp-gs-fail"
                data-format={format}
                data-testid={`creative-option-failed-${index + 1}`}
              >
                <p>{failureText(entry.job)}</p>
              </div>
            );
          }
          return shot ? (
            <Tile
              key={shot.job.id}
              locale={locale}
              shot={shot}
              label={say('creative.openOption', { n: String(index + 1) })}
              testId={`creative-option-${index + 1}`}
              useHref={useHref(shot.job)}
              onOpen={() => setOpen({ from: 'run', index })}
            />
          ) : (
            <span
              key={runIds[index]}
              className="bsp-gs-shot bsp-gs-wait"
              data-format={format}
              data-testid={`creative-option-waiting-${index + 1}`}
            />
          );
        })}
      </div>
    </section>
  ) : null;

  return (
    <div className="bsp-gen-wrap" data-testid="creative-studio">
      {(failure ?? soleFailure) ? (
        <div className="bsp-gen-failure" role="alert" data-testid="creative-failure">
          {failure ?? (soleFailure ? failureText(soleFailure) : null)}
        </div>
      ) : null}

      <div className="bsp-gs">
        {/* ---------------------------------------------- what to make --- */}
        <section className="bsp-card bsp-gs-side" data-testid="creative-form">
          <div
            className="bsp-seg bsp-gs-modes"
            role="group"
            aria-label={t('creative.mode')}
            data-testid="creative-mode"
            data-value={mode}
          >
            <SegmentPill selector='[aria-pressed="true"]' />
            {IMAGE_MODES.map((entry) => (
              <button
                key={entry}
                type="button"
                className="bsp-seg-item"
                aria-pressed={entry === mode}
                onClick={() => setMode(entry)}
                data-testid={`creative-mode-${entry}`}
              >
                {t(`creative.mode.${entry}` as MessageKey)}
              </button>
            ))}
          </div>

          {mode === 'words' ? (
            <Field id={`${fieldId}-brief`} label={t('creative.brief')}>
              <textarea
                className="bs-control bsp-gen-brief"
                id={`${fieldId}-brief`}
                dir="auto"
                value={brief}
                placeholder={t('creative.briefPlaceholder')}
                onChange={(event) => setBrief(event.target.value)}
                maxLength={1_000}
                aria-describedby={`${fieldId}-brief-hint`}
                data-testid="creative-brief"
              />
              <span id={`${fieldId}-brief-hint`} className="bs-sr-only">
                {t('creative.briefHint')}
              </span>
            </Field>
          ) : (
            <>
              <Field id={`${fieldId}-product`} label={t('creative.product')}>
                <input
                  id={`${fieldId}-product`}
                  className="bs-control"
                  type="text"
                  dir="auto"
                  value={product}
                  placeholder={t('creative.productPlaceholder')}
                  maxLength={IMAGE_PRODUCT_MAX}
                  onChange={(event) => setProduct(event.target.value)}
                  data-testid="creative-product"
                />
              </Field>
              <div className="bsp-gs-f">
                <span className="bsp-gen-label" id={`${fieldId}-style`}>
                  {t('creative.style')}
                </span>
                <div
                  className="bsp-gs-styles"
                  role="group"
                  aria-labelledby={`${fieldId}-style`}
                  data-testid="creative-style"
                  data-value={styleKey ?? ''}
                >
                  {styles.map((entry) => (
                    <button
                      key={entry.key}
                      type="button"
                      className="bsp-gs-tile"
                      aria-pressed={entry.key === styleKey}
                      title={entry.description[language]}
                      onClick={() => setStyleKey(entry.key)}
                      data-testid={`creative-style-${entry.key}`}
                    >
                      <StyleSample sample={entry.sample} colours={sampleColours} />
                      <span>{entry.name[language]}</span>
                    </button>
                  ))}
                </div>
              </div>
            </>
          )}

          {mode === 'offer' ? (
            <>
              <div className="bsp-gs-offer">
                <Field id={`${fieldId}-offer-headline`} label={t('creative.offer.headline')}>
                  <input
                    id={`${fieldId}-offer-headline`}
                    className="bs-control"
                    type="text"
                    dir="auto"
                    value={offerHeadline}
                    placeholder={t('creative.offer.headlinePlaceholder')}
                    maxLength={80}
                    onChange={(event) => setOfferHeadline(event.target.value)}
                    data-testid="creative-offer-headline"
                  />
                </Field>
                <Field id={`${fieldId}-badge`} label={t('creative.offer.badge')}>
                  <input
                    id={`${fieldId}-badge`}
                    className="bs-control"
                    type="text"
                    dir="auto"
                    value={badge}
                    placeholder={t('creative.offer.badgePlaceholder')}
                    maxLength={IMAGE_BADGE_MAX}
                    onChange={(event) => setBadge(event.target.value)}
                    data-testid="creative-badge"
                  />
                </Field>
              </div>
              <div className="bsp-gs-f">
                <span className="bsp-gen-label" id={`${fieldId}-layout`}>
                  {t('creative.layout')}
                </span>
                <div
                  className="bsp-gs-styles bsp-gs-layouts"
                  role="group"
                  aria-labelledby={`${fieldId}-layout`}
                  data-testid="creative-layout"
                  data-value={layoutKey ?? ''}
                >
                  {layouts.map((entry) => (
                    <button
                      key={entry.key}
                      type="button"
                      className="bsp-gs-tile"
                      aria-pressed={entry.key === layoutKey}
                      title={entry.description[language]}
                      onClick={() => setLayoutKey(entry.key)}
                      data-testid={`creative-layout-${entry.key}`}
                    >
                      <LayoutSample kind={entry.kind} colours={sampleColours} />
                      <span>{entry.name[language]}</span>
                    </button>
                  ))}
                </div>
              </div>
            </>
          ) : null}

          {mode === 'words' ? (
            <Field id={`${fieldId}-headline`} label={t('editor.media.headline')}>
              <input
                id={`${fieldId}-headline`}
                className="bs-control"
                type="text"
                dir="auto"
                value={headline}
                maxLength={80}
                onChange={(event) => setHeadline(event.target.value)}
                aria-describedby={`${fieldId}-headline-hint`}
                data-testid="creative-headline"
              />
              <span id={`${fieldId}-headline-hint`} className="bsp-gen-hint">
                {t('editor.media.headlineHint')}
              </span>
            </Field>
          ) : (
            <Field
              id={`${fieldId}-detail`}
              label={t('creative.detail')}
              hint={t('creative.optional')}
            >
              <textarea
                className="bs-control bsp-gen-brief bsp-gs-detail"
                id={`${fieldId}-detail`}
                dir="auto"
                value={detail}
                placeholder={t('creative.detailPlaceholder')}
                onChange={(event) => setDetail(event.target.value)}
                maxLength={1_000}
                data-testid="creative-detail"
              />
            </Field>
          )}

          <div className="bsp-gs-f">
            <span className="bsp-gen-label">
              <span id={`${fieldId}-format`}>{t('creative.format')}</span>
              <small id={`${fieldId}-format-fits`} data-testid="creative-format-fits">
                {formats.find((format) => format.key === formatKey)?.fits}
              </small>
            </span>
            <div
              className="bsp-gs-sizes"
              role="group"
              aria-labelledby={`${fieldId}-format`}
              aria-describedby={`${fieldId}-format-fits`}
              data-testid="creative-format"
              data-value={formatKey}
            >
              {formats.map((format) => (
                <button
                  key={format.key}
                  type="button"
                  className="bsp-gs-size"
                  aria-pressed={format.key === formatKey}
                  title={format.size}
                  data-value={format.key}
                  onClick={() => setFormatKey(format.key)}
                >
                  <i aria-hidden="true" data-format={format.key} />
                  {format.label}
                </button>
              ))}
            </div>
          </div>

          <div className="bsp-gs-line">
            <span className="bsp-gen-label" id={`${fieldId}-quality`}>
              {t('creative.quality')}
            </span>
            <div
              className="bsp-seg bsp-gen-formats"
              role="group"
              aria-labelledby={`${fieldId}-quality`}
              aria-describedby={`${fieldId}-quality-hint`}
              data-testid="creative-quality"
              data-value={quality}
            >
              <SegmentPill selector='[aria-pressed="true"]' />
              {IMAGE_QUALITIES.map((choice) => (
                <button
                  key={choice}
                  type="button"
                  className="bsp-seg-item"
                  aria-pressed={choice === quality}
                  data-value={choice}
                  onClick={() => setQuality(choice)}
                >
                  {t(QUALITY_KEYS[choice])}
                </button>
              ))}
            </div>
            <span id={`${fieldId}-quality-hint`} className="bs-sr-only">
              {t('creative.qualityHint')}
            </span>
          </div>

          {/* What goes with every image, from the Brand kit. */}
          <div className="bsp-gs-with" data-testid="creative-kit">
            <span className="bsp-gen-label">
              {t('creative.kit.title')}
              {kit.editHref ? (
                <Link href={kit.editHref} className="bsp-gs-link" data-testid="creative-kit-edit">
                  {t('creative.kit.edit')}
                </Link>
              ) : null}
            </span>
            <span className="bsp-gs-kit">
              {kit.palette.length > 0 ? <ColourDots colours={kit.palette.slice(0, 5)} /> : null}
              <span data-testid="creative-kit-rules">
                {kit.ruleCount === 0
                  ? t(kit.palette.length > 0 ? 'creative.kit.colours' : 'creative.kit.nothing')
                  : say('creative.kit.rules', { count: String(kit.ruleCount) })}
              </span>
            </span>
            {identity ? (
              <details className="bsp-gen-identity">
                <summary className="bsp-gen-uses" data-testid="creative-uses">
                  {t('creative.kit.more')}
                </summary>
                {identity}
              </details>
            ) : null}
            <label className="bsp-gs-switch">
              <input
                type="checkbox"
                className="bsp-tgl-in"
                checked={addLogo}
                onChange={(event) => setAddLogo(event.target.checked)}
                data-testid="creative-logo"
              />
              <span>
                {t('editor.media.addLogo')}
                <small>{t(kit.hasLogo ? 'creative.kit.logoHint' : 'creative.kit.noLogo')}</small>
              </span>
            </label>
          </div>

          {balanceSetup && colourBalance ? (
            balanceApplies ? (
              <ColourBalanceRow
                locale={locale}
                brandId={brandId}
                setup={balanceSetup}
                labels={{
                  title: t('creative.balance.title'),
                  hint: t('creative.balance.hint'),
                  presets: t('creative.balance.presets'),
                  custom: t('creative.balance.custom'),
                  recommended: t('creative.balance.recommended'),
                  roles: {
                    main: t('creative.balance.main'),
                    second: t('creative.balance.second'),
                    accent: t('creative.balance.accent'),
                  },
                  preview: t('creative.balance.preview'),
                  save: t('creative.balance.save'),
                  saved: say('creative.balance.saved', { brand: balanceSetup.brandName }),
                  saveFailed: t('creative.balance.saveFailed'),
                  saveDenied: t('creative.balance.saveDenied'),
                }}
                value={colourBalance}
                onChange={setColourBalance}
              />
            ) : (
              /* Hidden, and said so: nothing is dropped in silence (D-635). */
              <p className="bsp-gen-hint bsp-gs-note" data-testid="creative-balance-hidden">
                {balanceStyles.length > 0
                  ? say('creative.balance.hidden', {
                      styles: balanceStyles.join(t('creative.listJoin')),
                    })
                  : t('creative.balance.hiddenWords')}
              </p>
            )
          ) : null}

          <div className="bsp-gs-line">
            <span className="bsp-gen-label" id={`${fieldId}-count`}>
              {t('creative.count')}
            </span>
            <div
              className="bsp-seg"
              role="group"
              aria-labelledby={`${fieldId}-count`}
              data-testid="creative-count"
              data-value={count}
            >
              <SegmentPill selector='[aria-pressed="true"]' />
              {IMAGE_COUNTS.map((choice) => (
                <button
                  key={choice}
                  type="button"
                  className="bsp-seg-item"
                  aria-pressed={choice === count}
                  data-value={choice}
                  onClick={() => setCount(choice)}
                >
                  {choice}
                </button>
              ))}
            </div>
          </div>

          {forPost ? (
            <p className="bsp-gen-hint bsp-gs-note" data-testid="creative-for-post">
              {say('creative.plan.for', { title: forPost.title })}{' '}
              <button type="button" className="bsp-gs-link" onClick={() => setForPost(null)}>
                {t('creative.plan.clear')}
              </button>
            </p>
          ) : null}
          {notice ? (
            <p className="bsp-gs-warn" role="status" data-testid="creative-price-changed">
              {notice}
            </p>
          ) : null}
          {short && shown ? (
            /* BEFORE ANYTHING STARTS: how many of them the credits pay for. */
            <p className="bsp-gs-warn" role="status" data-testid="creative-credits-short">
              {shown.covered === 0
                ? t('creative.insufficientCredits')
                : say('creative.credits.some', {
                    covered: String(shown.covered),
                    count: String(count),
                  })}
              {shown.offer ? (
                <button
                  type="button"
                  className="bsp-btn bsp-sm bsp-sec"
                  onClick={() => setCount(shown.offer!)}
                  data-testid="creative-credits-offer"
                >
                  {say('creative.credits.instead', { count: String(shown.offer) })}
                </button>
              ) : null}
            </p>
          ) : null}

          <button
            type="button"
            className="bsp-btn bsp-pur bsp-gs-go"
            disabled={busy || missing !== null || short || (pricing && shown === null)}
            onClick={() => void generate(ask, count)}
            aria-describedby={`${fieldId}-price-note`}
            data-testid="creative-generate"
          >
            {busy ? t('creative.generating') : t('creative.generate')}
            {shown !== null && !busy ? (
              <span className="bsp-gen-cost" data-testid="creative-estimate">
                <bdi>{total}</bdi> {t(total === '1' ? 'creative.costUnitOne' : 'creative.costUnit')}
              </span>
            ) : null}
          </button>
          <span
            id={`${fieldId}-price-note`}
            className="bsp-gen-hint"
            data-testid="creative-price-note"
          >
            {missing
              ? t(missing)
              : shown
                ? say('creative.price.each', { price: formatCredits(shown.each, locale) })
                : null}
          </span>
          {busy && runIds.length > 0 && !stale ? (
            <p className="bsp-gen-hint" data-testid="creative-job-working" aria-live="polite">
              <WorkingStatus
                testId="creative-job-status"
                since={runSince}
                label={t('creative.generating')}
              />{' '}
              {/* Owner, 2026-12-02: its own line, under "Generating… 0:07". */}
              <span className="bsp-gen-leave" data-testid="creative-job-leave">
                {t('editor.media.leaveOkStudio')}
              </span>
            </p>
          ) : null}
          {stale ? (
            <p className="bsp-gen-hint" data-testid="creative-job-stale" aria-live="polite">
              {t('editor.media.generateStale')}
            </p>
          ) : null}
        </section>

        {/* -------------------------------------------------- the images --- */}
        <div className="bsp-gs-main" ref={resultsRef} data-testid="creative-result">
          {results}
          {open === null ? (
            <>
              {older.length > 0 ? (
                <section className="bsp-gs-run" data-testid="creative-earlier">
                  <div className="bsp-gs-run-h">
                    <b>{t('creative.earlier')}</b>
                  </div>
                  <div className="bsp-gs-grid" data-old="">
                    {older.map((shot) => (
                      <Tile
                        key={shot.job.id}
                        locale={locale}
                        shot={shot}
                        label={say('creative.openNamed', { name: titleOf(shot.job) })}
                        testId="creative-earlier-image"
                        useHref={null}
                        onOpen={() => setOpen({ from: 'earlier', id: shot.job.id })}
                      />
                    ))}
                  </div>
                </section>
              ) : null}
              {ideas.length > 0 ? (
                <section className="bsp-gs-run" data-testid="creative-plan">
                  <div className="bsp-gs-run-h">
                    <b>{t('creative.plan.title')}</b>
                    <span>{t('creative.plan.hint')}</span>
                  </div>
                  <div className="bsp-gs-ideas">
                    {ideas.map((idea) => (
                      <button
                        key={idea.key}
                        type="button"
                        className="bsp-card bsp-gs-idea"
                        onClick={() => pick(idea)}
                        data-testid="creative-plan-idea"
                        data-kind={idea.contentItemId ? 'post' : 'theme'}
                      >
                        <b dir="auto">{idea.title}</b>
                        <small>{idea.when ?? t('creative.plan.theme')}</small>
                      </button>
                    ))}
                  </div>
                </section>
              ) : null}
              {results === null && older.length === 0 && ideas.length === 0 ? (
                <div className="bsp-gen-empty" data-testid="creative-result-empty">
                  {t('creative.resultEmpty')}
                </div>
              ) : null}
            </>
          ) : null}
        </div>
      </div>
    </div>
  );
}

const JOB_FAILURES: Readonly<Record<string, MessageKey>> = {
  generation_failed: 'creative.job.failed.generation_failed',
  insufficient_credits: 'creative.job.failed.insufficient_credits',
  limit_reached: 'creative.job.failed.limit_reached',
  ai_paused: 'creative.job.failed.ai_paused',
  busy: 'creative.job.failed.busy',
  storage_full: 'creative.job.failed.storage_full',
  not_found: 'creative.job.failed.not_found',
  access_revoked: 'creative.job.failed.access_revoked',
  stuck_timeout: 'creative.job.failed.stuck_timeout',
  image_not_checked: 'creative.job.failed.image_not_checked',
  price_changed: 'creative.job.failed.price_changed',
  choice_unavailable: 'creative.job.failed.choice_unavailable',
};

function Field({
  id,
  label,
  hint,
  children,
}: {
  readonly id: string;
  readonly label: string;
  readonly hint?: string;
  readonly children: ReactNode;
}) {
  return (
    <div className="bsp-gs-f">
      <label className="bsp-gen-label" htmlFor={id}>
        {label}
        {hint ? <small>{hint}</small> : null}
      </label>
      {children}
    </div>
  );
}

/** One image of a grid: a press opens it; "use in a post" is on it. */
function Tile({
  locale,
  shot,
  label,
  testId,
  useHref,
  onOpen,
}: {
  readonly locale: string;
  readonly shot: ImageShot;
  readonly label: string;
  readonly testId: string;
  readonly useHref: string | null;
  readonly onOpen: () => void;
}) {
  const t = useT();
  return (
    <div className="bsp-gs-shot" data-format={shot.job.formatKey} data-testid={testId}>
      {shot.previewToken ? (
        <AssetMedia
          src={`/${locale}/assets/file/${shot.previewToken}`}
          alt={shot.name}
          fit="cover"
        />
      ) : (
        <p className="bsp-gen-scanning">{t('creative.scanning')}</p>
      )}
      <button
        type="button"
        className="bsp-gs-openit"
        aria-label={label}
        onClick={onOpen}
        data-testid={`${testId}-open`}
      />
      {useHref ? (
        <Link href={useHref} className="bsp-gs-bar" data-testid={`${testId}-use`}>
          {t('creative.useInContent')}
        </Link>
      ) : null}
    </div>
  );
}

/**
 * Milli-credits as a readable number.
 *
 * INTEGERS ALL THE WAY DOWN on the server, because a float anywhere near money
 * is how rounding becomes revenue. This is the one place it becomes a decimal,
 * and only to be read.
 */
function formatCredits(milli: string, _locale: string): string {
  // Round 4 (3.6) — the one display rule: at most one decimal, rounded up.
  return /^-?\d+$/.test(milli) ? formatCreditDisplay(milli) : '—';
}
