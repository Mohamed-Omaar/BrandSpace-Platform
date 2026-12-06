'use client';

import { aiLimitMessage, type ApiErrorBody } from '../../../components/ai-limit';
import Link from 'next/link';
import { formatCredits as formatCreditDisplay } from '../../../server/composer-editor';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { AssetMedia, Dialog, SegmentPill, WorkingStatus } from '@brandspace/ui';
import { useCreativeJob } from '../../../components/creative-job';
import { formatColourBalance, type ColourBalance } from '@brandspace/shared';
import {
  ColourBalanceRow,
  initialColourBalance,
  type ColourBalanceLabels,
  type ColourBalanceSetup,
} from './colour-balance-row';

/**
 * THE AI CREATIVE STUDIO, AS A CUSTOMER USES IT (AC-28).
 *
 * WHY THIS IS A CLIENT ISLAND. Generation is a round trip that takes seconds
 * and can fail, so the screen has to say "working", then show a result or an
 * honest refusal, without losing the brief the author typed. That is exactly
 * what the Content Studio composer does and for exactly the same reason.
 *
 * THE COST IS SHOWN BEFORE ANYTHING IS SPENT (AC-28.5). The quote is a read
 * that reserves nothing; the generate call is the only thing that moves a
 * credit, and it carries an idempotency key so a double click cannot pay twice.
 *
 * NOTHING NAMES A MODEL, A PROVIDER OR A PROMPT (AC-28.8). The screen shows a
 * picture, a price in BrandSpace credits and where the file went.
 *
 * NO LOGO IS STAMPED (AC-28.7), and the screen says so rather than leaving the
 * author to wonder why their wordmark is absent: identity guides generation, it
 * does not overlay artwork.
 */

export interface CreativeFormatOption {
  readonly key: string;
  readonly label: string;
  readonly size: string;
  readonly aspect: string;
}

export interface CreativeResultView {
  readonly assetId: string;
  readonly formatKey: string;
  readonly previewToken: string | null;
  readonly name: string;
  /** 4b (D-627) — the balance asked for and the one measured, when both exist. */
  readonly colourBalance?: ColourBalance | null;
  readonly colourBalanceMeasured?: ColourBalance | null;
}

export interface CreativeStudioLabels {
  readonly brief: string;
  readonly briefHint: string;
  readonly briefPlaceholder: string;
  readonly format: string;
  readonly formatHint: string;
  /** PR A (item 6, F-106) — the image quality choice. */
  readonly quality: string;
  readonly qualityHint: string;
  /** PR B — the brand's real logo on the image, and an optional headline. */
  readonly addLogo: string;
  readonly addLogoHint: string;
  readonly headline: string;
  readonly headlineHint: string;
  readonly qualityLow: string;
  readonly qualityMedium: string;
  readonly qualityHigh: string;
  /** PR A2 — the AI budget refusals, with `{time}`. */
  readonly aiLimitDaily: string;
  readonly aiLimitMonthly: string;
  readonly generate: string;
  readonly generating: string;
  readonly cost: string;
  readonly costUnit: string;
  readonly result: string;
  readonly resultEmpty: string;
  readonly saved: string;
  readonly openInLibrary: string;
  readonly useInContent: string;
  readonly regenerate: string;
  readonly adapt: string;
  readonly adaptHint: string;
  readonly noLogoNotice: string;
  readonly generatedBadge: string;
  readonly scanning: string;
  readonly failed: string;
  readonly insufficientCredits: string;
  /** D-573 — the platform AI ceiling is reached. */
  readonly aiPaused?: string;
  /** The prototype's purple line, the brand named: "Uses … from Brand Brain." */
  readonly usesBrand?: string;
  /** PR 1 (D-597) — the image is a background job. */
  readonly leaveOk: string;
  /** Owner, 2026-12-02 — the result opens larger, with a Download button. */
  readonly enlarge: string;
  readonly download: string;
  readonly close: string;
  readonly stillWorking: string;
  /** A finished job's failure, by its reason key (`creative.job.failed.*`). */
  readonly jobFailed: Readonly<Record<string, string>>;
  /** 4b (D-627) — the colour balance row, and "Target … · Measured …" by the result. */
  readonly colourBalance?: ColourBalanceLabels;
  readonly colourBalanceResult?: string;
}

/** The customer-safe codes the API can return, mapped to something readable. */
/** PR A (item 6, F-106) — the provider's image quality values, in the order shown. */
/** PR 1 (D-597) — a finished image is shown again on return for this long. */
const RESUME_FINISHED_MS = 30 * 60_000;

const IMAGE_QUALITIES = ['low', 'medium', 'high'] as const;
type ImageQualityChoice = (typeof IMAGE_QUALITIES)[number];

const FAILURE_KEYS: Readonly<
  Record<string, keyof Omit<CreativeStudioLabels, 'jobFailed' | 'colourBalance'>>
> = {
  INSUFFICIENT_CREDITS: 'insufficientCredits',
  QUOTA_EXCEEDED: 'insufficientCredits',
  AI_PAUSED: 'aiPaused',
};

export function CreativeStudioView({
  locale,
  brandId,
  formats,
  labels,
  initialResult,
  identity = null,
  colourBalance: balanceSetup = null,
}: {
  readonly locale: string;
  readonly brandId: string;
  readonly formats: readonly CreativeFormatOption[];
  readonly labels: CreativeStudioLabels;
  /** A result carried back by a reload, so a refresh does not lose the image. */
  readonly initialResult: CreativeResultView | null;
  /** What the image draws on — opened from the purple line. */
  readonly identity?: ReactNode;
  /**
   * 4b (D-627) — the colour balance row; null when the brand's palette has
   * fewer than three colours (the row is then not shown and nothing is sent).
   */
  readonly colourBalance?: ColourBalanceSetup | null;
}) {
  const router = useRouter();
  const fieldId = useId();

  const [brief, setBrief] = useState('');
  const [formatKey, setFormatKey] = useState(formats[0]?.key ?? 'square');
  /*
   * PR A (item 6, F-106) — THE QUALITY, MEDIUM UNLESS THE READER CHOOSES. Sent
   * with the quote and the generation, so the price shown is the quality's.
   */
  const [quality, setQuality] = useState<ImageQualityChoice>('medium');
  const [enlarged, setEnlarged] = useState(false);
  // PR B — the brand's real logo (on by default) and an optional headline.
  const [addLogo, setAddLogo] = useState(true);
  const [headline, setHeadline] = useState('');
  /*
   * 4b (D-627) — THE COLOUR BALANCE SENT WITH THE IMAGE: the brand's default
   * (else the platform's) until the reader moves it. Adds no credits.
   */
  const [colourBalance, setColourBalance] = useState<ColourBalance | null>(() =>
    balanceSetup ? initialColourBalance(balanceSetup) : null,
  );
  const [busy, setBusy] = useState(false);
  /*
   * A SYNCHRONOUS GUARD, BECAUSE `busy` IS NOT ONE.
   *
   * `setBusy(true)` is a state update: two clicks in the same tick both read
   * `busy === false`, both pass the check below and both fire. `disabled={busy}`
   * has the same gap for the same reason. A ref changes on the line that sets
   * it, which is what a double click actually needs.
   */
  const inFlight = useRef(false);
  /*
   * THE IDEMPOTENCY KEY FOR THE CURRENT ATTEMPT.
   *
   * THIS USED TO BE `crypto.randomUUID()` INLINE IN THE REQUEST BODY, under a
   * comment that said "a double click reuses it and the gateway replays the
   * first outcome rather than charging twice". It did the opposite: minted
   * inside the handler, every invocation produced a DIFFERENT key, so two
   * requests for one image were two unrelated requests to the gateway — two
   * provider calls, two charges, two assets. The one case the key existed for
   * was the one case it could not cover.
   *
   * The key is now held against the (brief, format) the reader asked for, so a
   * repeat of the SAME attempt carries the SAME key and the gateway replays.
   * Changing the brief or the format is a different image and mints a new one,
   * and so does a success — "generate another" with the same brief means
   * another image, exactly as the original comment intended.
   */
  const attempt = useRef<{ signature: string; key: string } | null>(null);
  const [failure, setFailure] = useState<string | null>(null);
  const [estimate, setEstimate] = useState<string | null>(null);
  const [result, setResult] = useState<CreativeResultView | null>(initialResult);
  /*
   * PR 1 (D-597) — THE IMAGE IS A BACKGROUND JOB. `generate` gets its id at
   * once; the job is followed by its own status route (never by re-reading
   * the page) and its result shown when it is ready. Leaving and coming back
   * picks up an unfinished one.
   */
  const [jobId, setJobId] = useState<string | null>(null);
  const [jobSince, setJobSince] = useState(0);
  const followed = useCreativeJob(jobId, { locale });

  const post = useCallback(
    async (path: string, body: unknown): Promise<Record<string, unknown>> => {
      const response = await fetch(`/api/creative/${path}`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body),
      });
      const payload = (await response.json().catch(() => ({}))) as Record<string, unknown>;
      if (!response.ok) {
        const code =
          typeof (payload['error'] as { code?: unknown } | undefined)?.code === 'string'
            ? ((payload['error'] as { code: string }).code satisfies string)
            : 'INTERNAL';
        // PR A2: a daily/monthly AI budget is named, with its reset time.
        const limit = aiLimitMessage(
          payload as ApiErrorBody,
          { 'ai.limit.daily': labels.aiLimitDaily, 'ai.limit.monthly': labels.aiLimitMonthly },
          locale,
        );
        throw new Error(limit ? `LIMIT:${limit}` : code);
      }
      return payload;
    },
    [],
  );

  /*
   * THE PRICE, ASKED FOR AS SOON AS A FORMAT IS CHOSEN. A quote reserves
   * nothing, so asking early costs nothing and means the author never presses
   * a button whose price they have not seen.
   */
  const refreshQuote = useCallback(
    async (key: string, chosenQuality: ImageQualityChoice = 'medium') => {
      try {
        const payload = await post('quote', { formatKey: key, quality: chosenQuality });
        setEstimate(typeof payload['estimateMilli'] === 'string' ? payload['estimateMilli'] : null);
      } catch {
        // A quote that cannot be fetched is not an error worth interrupting for;
        // the generate call will report a real failure honestly.
        setEstimate(null);
      }
    },
    [post],
  );

  /**
   * GENERATE, FOR AN EXPLICITLY NAMED FORMAT (AC-28.2).
   *
   * THE ARGUMENT IS THE FIX, AND IT IS NOT A STYLE PREFERENCE. This read
   * `formatKey` out of the closure, and the adaptation buttons did
   * `setFormatKey(next)` immediately followed by `generate()`. A React state
   * update is asynchronous: the callback in that click still closes over the
   * PREVIOUS render's `formatKey`, so "Square, then adapt to Story" generated
   * another SQUARE — silently, at full price, and reported as a story.
   *
   * `setTimeout`, a `useEffect` on `formatKey`, or a ref would each have made
   * the symptom go away while leaving the same question ("which format is this
   * call for?") answered by whatever state happened to have settled. The
   * target is now a PARAMETER, so the answer is at the call site and cannot
   * drift from it.
   *
   * THE ARGUMENT IS ALSO WHAT COMES BACK. The result records the format the
   * SERVER says it produced, falling back to the format asked for — never to
   * the dropdown, which the reader may have moved since.
   */
  const generate = useCallback(
    async (targetFormatKey: string) => {
      if (brief.trim() === '' || busy || inFlight.current) return;
      inFlight.current = true;
      setBusy(true);
      setFailure(null);
      let started = false;

      // A different logo choice or headline is a different ask, with its own key.
      const signature = `${targetFormatKey}::${quality}::${addLogo ? 1 : 0}::${headline.trim()}::${colourBalance ? formatColourBalance(colourBalance) : '-'}::${brief.trim()}`;
      if (attempt.current?.signature !== signature) {
        attempt.current = { signature, key: crypto.randomUUID() };
      }
      const idempotencyKey = attempt.current.key;
      try {
        const payload = await post('generate', {
          brandId,
          brief: brief.trim(),
          formatKey: targetFormatKey,
          quality,
          addLogo,
          ...(headline.trim() !== '' ? { headline: headline.trim() } : {}),
          ...(colourBalance ? { colourBalance } : {}),
          // ONE KEY PER ATTEMPT — see `attempt` above for why it is held in a
          // ref rather than minted here (AC-28.6).
          idempotencyKey,
        });
        if (typeof payload['jobId'] === 'string') {
          // Busy until the job finishes; `followed` below takes it from here.
          started = true;
          setJobSince(Date.now());
          setJobId(payload['jobId']);
        }
      } catch (error: unknown) {
        const code = error instanceof Error ? error.message : 'INTERNAL';
        if (code.startsWith('LIMIT:')) {
          setFailure(code.slice('LIMIT:'.length));
          return;
        }
        const key = FAILURE_KEYS[code];
        setFailure((key ? labels[key] : undefined) ?? labels.failed);
      } finally {
        inFlight.current = false;
        if (!started) setBusy(false);
      }
    },
    [brandId, brief, busy, labels, post, quality, addLogo, headline, colourBalance],
  );

  /*
   * THE JOB'S OWN STATE, NEVER A GUESS. A finished job spends its key either
   * way: a success means "another image" next time, and a failure (nothing
   * charged) needs a NEW job, because the same key answers with the same
   * finished job.
   */
  useEffect(() => {
    const job = followed.job;
    if (!job || job.id !== jobId) return;
    if (job.status === 'SUCCEEDED' && job.assetId) {
      setResult({
        assetId: job.assetId,
        formatKey: job.formatKey,
        previewToken: followed.previewToken,
        name: followed.name ?? '',
        colourBalance: job.colourBalance ?? null,
        colourBalanceMeasured: job.colourBalanceMeasured ?? null,
      });
      attempt.current = null;
      setJobId(null);
      setBusy(false);
      // The library's storage figures and the asset list have both moved.
      router.refresh();
    } else if (job.status === 'FAILED') {
      setFailure(labels.jobFailed[job.failureReason ?? ''] ?? labels.failed);
      attempt.current = null;
      setJobId(null);
      setBusy(false);
    }
  }, [followed, jobId, labels, router]);
  useEffect(() => {
    if (followed.stale) setBusy(false);
  }, [followed.stale]);

  /*
   * Back on the page: the newest image asked for HERE (not from a post) is
   * followed again while it is still being made, and shown if it finished in
   * the last 30 minutes, so "leave and come back" finds the result.
   */
  useEffect(() => {
    let stopped = false;
    const query = new URLSearchParams({ brandId });
    void fetch(`/api/creative/jobs?${query.toString()}`, { cache: 'no-store' })
      .then((response) => (response.ok ? response.json() : null))
      .then(
        (
          payload: {
            jobs?: {
              id: string;
              status: string;
              contentVariantId: string | null;
              createdAt: string;
              completedAt: string | null;
            }[];
          } | null,
        ) => {
          const job = payload?.jobs?.find((entry) => entry.contentVariantId === null);
          if (stopped || !job) return;
          const unfinished = job.status === 'QUEUED' || job.status === 'RUNNING';
          const recent =
            job.status === 'SUCCEEDED' &&
            job.completedAt !== null &&
            Date.now() - Date.parse(job.completedAt) < RESUME_FINISHED_MS;
          if (!unfinished && !recent) return;
          setJobSince(Date.parse(job.createdAt) || Date.now());
          setJobId((current) => current ?? job.id);
          if (unfinished) setBusy(true);
        },
      )
      .catch(() => undefined);
    return () => {
      stopped = true;
    };
  }, [brandId]);

  /**
   * THE FRAME THE RESULT IS SHOWN IN IS THE RESULT'S OWN (AC-28.2).
   *
   * Not the dropdown's. The picture on screen was framed by whatever format
   * was selected at render time, so moving the dropdown after a generation
   * re-cropped a finished image into a shape it is not — and after the stale
   * closure above, the frame and the bytes disagreed by construction.
   *
   * A result whose format is no longer in the catalogue falls back to square
   * rather than to the selection, because an unknown shape is not a reason to
   * assert a different one.
   */
  /*
   * "GENERATE · N" FROM THE FIRST RENDER (review of #67): the price of the
   * format already chosen, not only after the switch moves.
   */
  const firstFormat = formats[0]?.key;
  useEffect(() => {
    if (firstFormat) void refreshQuote(firstFormat);
  }, [firstFormat, refreshQuote]);

  const resultFormat = result
    ? (formats.find((format) => format.key === result.formatKey) ?? null)
    : null;

  return (
    <div className="bsp-gen-wrap" data-testid="creative-studio">
      {failure ? (
        <div className="bsp-gen-failure" role="alert" data-testid="creative-failure">
          {failure}
        </div>
      ) : null}

      {/*
        THE PROTOTYPE'S GENERATE TAB (`Main.dc.html` lines 1264–1280): the
        brief, the format switch, what the image draws on and Generate in the
        left card; the result in the 360px card beside it.
      */}
      <div className="bsp-gen">
        {/* --------------------------------------------------- the brief --- */}
        <section className="bsp-card bsp-gen-form" data-testid="creative-form">
          <label className="bsp-gen-label" htmlFor={`${fieldId}-brief`}>
            {labels.brief}
          </label>
          <textarea
            className="bs-control bsp-gen-brief"
            id={`${fieldId}-brief`}
            dir="auto"
            value={brief}
            placeholder={labels.briefPlaceholder}
            onChange={(event) => setBrief(event.target.value)}
            maxLength={1_000}
            aria-describedby={`${fieldId}-brief-hint`}
            data-testid="creative-brief"
          />
          <span id={`${fieldId}-brief-hint`} className="bs-sr-only">
            {labels.briefHint}
          </span>

          <div className="bsp-gen-row">
            <span className="bsp-lbl" id={`${fieldId}-format`}>
              {labels.format}
            </span>
            <div
              className="bsp-seg bsp-gen-formats"
              role="group"
              aria-labelledby={`${fieldId}-format`}
              data-testid="creative-format"
              data-value={formatKey}
              aria-describedby={`${fieldId}-format-hint`}
            >
              <SegmentPill selector='[aria-pressed="true"]' />
              {formats.map((format) => (
                <button
                  key={format.key}
                  type="button"
                  className="bsp-seg-item"
                  aria-pressed={format.key === formatKey}
                  title={format.size}
                  data-value={format.key}
                  onClick={() => {
                    setFormatKey(format.key);
                    void refreshQuote(format.key, quality);
                  }}
                >
                  {format.label}
                </button>
              ))}
            </div>
          </div>
          <span id={`${fieldId}-format-hint`} className="bs-sr-only">
            {labels.formatHint}
          </span>

          {/*
            PR A (item 6, F-106) — THE QUALITY. The same segmented control as the
            format above (`bsp-seg`), so no new visual language; the price on
            the button follows the choice.
          */}
          <div className="bsp-gen-row">
            <span className="bsp-lbl" id={`${fieldId}-quality`}>
              {labels.quality}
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
                  onClick={() => {
                    setQuality(choice);
                    void refreshQuote(formatKey, choice);
                  }}
                >
                  {choice === 'low'
                    ? labels.qualityLow
                    : choice === 'medium'
                      ? labels.qualityMedium
                      : labels.qualityHigh}
                </button>
              ))}
            </div>
          </div>
          <span id={`${fieldId}-quality-hint`} className="bs-sr-only">
            {labels.qualityHint}
          </span>

          {/*
            PR B — THE LOGO AND THE HEADLINE. The toggle row of the TikTok
            options (`bsp-tg-row`, `bsp-tgl-in`) and the brief's own control
            class: no new visual language.
          */}
          <label className="bsp-tg-row">
            <span className="bsp-tg-text">
              <span className="bsp-tg-l">{labels.addLogo}</span>
              <span className="bsp-tg-s">{labels.addLogoHint}</span>
            </span>
            <input
              type="checkbox"
              className="bsp-tgl-in"
              checked={addLogo}
              onChange={(event) => setAddLogo(event.target.checked)}
              data-testid="creative-logo"
            />
          </label>
          <label className="bsp-gen-label" htmlFor={`${fieldId}-headline`}>
            {labels.headline}
          </label>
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
            {labels.headlineHint}
          </span>

          {/*
            THE PROTOTYPE'S PURPLE LINE — what the image draws on. It opens the
            product's card of the brand's palette, typefaces and notes, with the
            rule that a logo is never added by itself.
          */}
          {identity ? (
            <details className="bsp-gen-identity">
              <summary className="bsp-gen-uses" data-testid="creative-uses">
                {labels.usesBrand}
              </summary>
              <span className="bsp-gen-hint" data-testid="creative-no-logo">
                {labels.noLogoNotice}
              </span>
              {identity}
            </details>
          ) : (
            <span className="bsp-gen-uses" data-testid="creative-no-logo">
              {labels.noLogoNotice}
            </span>
          )}

          {balanceSetup && colourBalance && labels.colourBalance ? (
            <ColourBalanceRow
              locale={locale}
              brandId={brandId}
              setup={balanceSetup}
              labels={labels.colourBalance}
              value={colourBalance}
              onChange={setColourBalance}
            />
          ) : null}

          <button
            type="button"
            className="bsp-btn bsp-pur bsp-gen-go"
            disabled={busy || brief.trim() === ''}
            onClick={() => void generate(formatKey)}
            data-testid="creative-generate"
          >
            {busy ? labels.generating : labels.generate}
            {estimate !== null && !busy ? (
              <span className="bsp-ltr bsp-gen-cost" data-testid="creative-estimate">
                {' '}
                · {formatCredits(estimate, locale)}
                <span className="bs-sr-only"> {labels.costUnit}</span>
              </span>
            ) : null}
          </button>
          {jobId && !followed.stale ? (
            <p className="bsp-gen-hint" data-testid="creative-job-working" aria-live="polite">
              <WorkingStatus
                testId="creative-job-status"
                since={jobSince}
                label={labels.generating}
              />{' '}
              {/* Owner, 2026-12-02: its own line, under "Generating… 0:07". */}
              <span className="bsp-gen-leave" data-testid="creative-job-leave">
                {labels.leaveOk}
              </span>
            </p>
          ) : null}
          {jobId && followed.stale ? (
            <p className="bsp-gen-hint" data-testid="creative-job-stale" aria-live="polite">
              {labels.stillWorking}
            </p>
          ) : null}
        </section>

        {/* -------------------------------------------------- the result --- */}
        <section className="bsp-card bsp-gen-result" data-testid="creative-result">
          <span className="bsp-lbl">{labels.result}</span>
          {result === null ? (
            <div className="bsp-gen-empty" data-testid="creative-result-empty">
              {labels.resultEmpty}
            </div>
          ) : (
            <>
              <div
                /*
                 * THE RESULT'S OWN FORMAT, ON THE ELEMENT. Not decoration: it
                 * is what lets a test assert that the picture on screen is the
                 * shape the customer asked for (AC-28.2).
                 */
                className="bsp-gen-frame"
                data-testid="creative-result-frame"
                data-format={result.formatKey}
                data-aspect={resultFormat?.aspect ?? '1:1'}
                style={{ aspectRatio: (resultFormat?.aspect ?? '1:1').replace(':', ' / ') }}
              >
                {result.previewToken ? (
                  /*
                   * Owner, 2026-12-02 — A PRESS OPENS IT LARGER. A real button,
                   * so a keyboard reaches it; the dialog traps focus, closes on
                   * Escape and gives focus back here.
                   */
                  <button
                    type="button"
                    className="bsp-gen-open"
                    aria-label={labels.enlarge}
                    aria-haspopup="dialog"
                    onClick={() => setEnlarged(true)}
                    data-testid="creative-image-open"
                  >
                    <AssetMedia
                      src={`/${locale}/assets/file/${result.previewToken}`}
                      alt={result.name}
                      fit="contain"
                      testId="creative-image"
                    />
                  </button>
                ) : (
                  /*
                   * NO GRANT YET IS NOT NOTHING TO SAY (AC-28.3): a generated
                   * image lands in the library pending its scan, and the screen
                   * says so rather than drawing an empty frame.
                   */
                  <p className="bsp-gen-scanning" data-testid="creative-scanning">
                    {labels.scanning}
                  </p>
                )}
                {/*
                  ALWAYS LABELLED. A customer must be able to tell what a model
                  made from what they made, on the screen as well as in the row.
                */}
                <span
                  className="bsp-pill bsp-p-ai bsp-gen-badge"
                  data-testid="creative-generated-badge"
                >
                  {labels.generatedBadge}
                </span>
              </div>

              <div className="bsp-gen-acts">
                <Link
                  href={`/${locale}/content/compose?${new URLSearchParams({
                    mode: 'ai',
                    asset: result.assetId,
                  }).toString()}`}
                  className="bsp-btn bsp-sm bsp-pur"
                  data-testid="creative-use-in-content"
                >
                  {labels.useInContent}
                </Link>
                <button
                  type="button"
                  className="bsp-btn bsp-sm bsp-sec"
                  disabled={busy}
                  /*
                   * "GENERATE ANOTHER" MEANS ANOTHER OF THIS ONE, so it names
                   * the RESULT's format rather than the switch's.
                   */
                  onClick={() => void generate(result.formatKey)}
                  data-testid="creative-regenerate"
                >
                  {labels.regenerate}
                </button>
                <Link
                  href={`/${locale}/assets?asset=${result.assetId}`}
                  className="bsp-btn bsp-sm bsp-ghost"
                  data-testid="creative-open-library"
                >
                  {labels.openInLibrary}
                </Link>
              </div>
              <span className="bsp-gen-hint" data-testid="creative-saved">
                {labels.saved}
              </span>
              {/* 4b (D-627) — what was asked for beside what the image holds. */}
              {result.colourBalance &&
              result.colourBalanceMeasured &&
              labels.colourBalanceResult ? (
                <span className="bsp-gen-hint" data-testid="creative-colour-balance-result">
                  {labels.colourBalanceResult
                    .replace('{target}', formatColourBalance(result.colourBalance))
                    .replace('{measured}', formatColourBalance(result.colourBalanceMeasured))}
                </span>
              ) : null}

              {result.previewToken ? (
                <Dialog
                  open={enlarged}
                  onClose={() => setEnlarged(false)}
                  title={result.name || labels.result}
                  closeLabel={labels.close}
                  testId="creative-lightbox"
                  wide
                  footer={
                    /*
                     * The same grant the picture is shown with: the file route
                     * always serves it as a download, and the grant was issued
                     * under the same permission the library's Download uses.
                     */
                    <a
                      href={`/${locale}/assets/file/${result.previewToken}`}
                      download
                      className="bsp-btn bsp-sm bsp-pur"
                      data-testid="creative-download"
                    >
                      {labels.download}
                    </a>
                  }
                >
                  <img
                    src={`/${locale}/assets/file/${result.previewToken}`}
                    alt={result.name}
                    className="bsp-gen-lightbox"
                    data-testid="creative-lightbox-image"
                  />
                </Dialog>
              ) : null}

              {/*
                ADAPTATION IS A SECOND GENERATION, NOT A CROP (D-468 (c)): the
                product's other sizes of this picture, each its own generation.
              */}
              <div className="bsp-gen-adapt">
                <span className="bsp-lbl">{labels.adapt}</span>
                <span className="bsp-gen-hint">{labels.adaptHint}</span>
                <div className="bsp-gen-adapt-row">
                  {formats
                    .filter((format) => format.key !== result.formatKey)
                    .map((format) => (
                      <button
                        key={format.key}
                        type="button"
                        className="bsp-chip bsp-gen-chip"
                        disabled={busy}
                        onClick={() => {
                          // THE TARGET IS PASSED, NOT SET-THEN-READ (see `generate`).
                          setFormatKey(format.key);
                          void refreshQuote(format.key, quality);
                          void generate(format.key);
                        }}
                        data-testid={`creative-adapt-${format.key}`}
                      >
                        {format.label}
                      </button>
                    ))}
                </div>
              </div>
            </>
          )}
        </section>
      </div>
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
