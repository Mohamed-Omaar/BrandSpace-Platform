import type { TenantScopedClient } from '@brandspace/database';
import { writeAuditEvent } from '@brandspace/database';
import { randomUUID } from 'node:crypto';
import { isPriceChanged, type ImageQuality } from '@brandspace/ai-gateway';
import type { AssetActor } from '@brandspace/assets';
import {
  AppError,
  assertBrandInScope,
  brandCheckOf,
  colourBalanceApplies,
  colourBalanceOf,
  colourBalanceSchema,
  measuredColourBalanceOf,
  systemClock,
  IMAGE_BADGE_MAX,
  IMAGE_PRODUCT_MAX,
  type BrandCheck,
  type Clock,
  type ColourBalance,
  type ImageCount,
  type ImageLayout,
  type ImageMode,
  type PhotoStyle,
} from '@brandspace/shared';
import { findCreativeFormat } from './formats';
import {
  CreativeStudioService,
  creativeAiKey,
  creativeBriefRequired,
  unknownCreativeFormat,
  type BrandIdentityInput,
  type CreativeRun,
} from './studio';

/**
 * PR 1 (Images, D-597) — AN IMAGE IS A BACKGROUND JOB.
 *
 * Staging: `POST /api/creative/generate` held the request open while the
 * provider worked and failed after 90 s; an image made from a post was only
 * added to the editor's unsaved state, so leaving the page lost it. Now:
 *
 *   1. `enqueue` writes a QUEUED row and the caller answers at once;
 *   2. `runCreativeGenerationJob` claims the row (compare-and-set), calls the
 *      studio with NO transaction open, and finishes it SUCCEEDED or FAILED;
 *   3. a job asked for from a post attaches the image to that variant on the
 *      server, audited, even if nobody is looking — ONLY ONCE THE IMAGE HAS
 *      PASSED ITS CHECK (below). Publishing still needs the
 *      post's own approval: attaching changes media, never status.
 *
 * NEVER CHARGED TWICE. The job's idempotency key is the studio's: a second
 * run of the same job (a restart, the recovery sweep, two replicas) finds the
 * stored asset and calls no provider, or gets the gateway's recorded outcome
 * for the same AI request. The ledger's reserve -> confirm -> settle is the
 * gateway's and is never touched here.
 *
 * THE IMAGE IS CHECKED BEFORE THE JOB SUCCEEDS (the #122 race, fixed in PR A
 * on the owner's word, 2026-11-11). A made image enters the library through
 * the person's own upload path, and the asset worker scans it afterwards. The
 * job used to succeed and attach at once, while the image was still
 * PROCESSING: the editor then saved a post holding an image that was not yet
 * usable, and the save — which accepts only READY + CLEAN media — answered
 * NOT_FOUND. Now the job records its image and STAYS RUNNING until the image
 * is READY + CLEAN, then succeeds and attaches; the attach checks READY +
 * CLEAN again in its own transaction. An image the check refuses (quarantined,
 * failed, gone) FAILS the job `image_not_checked` and is attached nowhere.
 *
 * CHARGED ONLY IF IT SUCCEEDS (PR 4, D-635). The gateway charges when the model
 * answers; the logo, the save and the check come after. A job that FAILS after
 * its charge is owed it back: the same write that marks it FAILED marks the
 * refund DUE, so no crash can lose one. `finishCreativeRefund` then gives the
 * credits back through the ledger (idempotent on the charge itself) and marks
 * it DONE with the amount; the recovery sweep finishes any still DUE, and the
 * retention purge never deletes a job while it is.
 */

export type CreativeJobStatus = 'QUEUED' | 'RUNNING' | 'SUCCEEDED' | 'FAILED';

/** How many times a job may be claimed before the sweep gives up on it. */
export const CREATIVE_JOB_MAX_ATTEMPTS = 3;
/** A QUEUED job nobody has claimed after this long is the sweep's to start. */
export const CREATIVE_JOB_QUEUED_STALE_MS = 60_000;
/**
 * A RUNNING job silent this long is the sweep's to finish or fail. Above the
 * image attempt's 180 s and the gateway's own sweep of a request past its
 * deadline, so a live run is never taken over.
 */
export const CREATIVE_JOB_RUNNING_STALE_MS = 15 * 60_000;

/** Stable reason keys the dashboard translates (`creative.job.failed.*`). */
export type CreativeJobFailure =
  | 'generation_failed'
  | 'insufficient_credits'
  | 'limit_reached'
  | 'ai_paused'
  | 'busy'
  | 'storage_full'
  | 'not_found'
  | 'access_revoked'
  | 'stuck_timeout'
  // The made image did not pass its check (quarantined, failed or gone).
  | 'image_not_checked'
  // PR 4 — the live price rose above the one shown before this image started.
  | 'price_changed'
  // PR 4 — the chosen photo style or layout is no longer offered.
  | 'choice_unavailable';

/**
 * How long ONE run waits for the made image's check before handing the job
 * to the recovery sweep (it stays RUNNING; the sweep's re-run replays the
 * image, uncharged, and waits again). Well under the RUNNING stale limit.
 */
export const CREATIVE_JOB_CHECK_WAIT_MS = 120_000;
/** How often a waiting run looks at the image again. */
export const CREATIVE_JOB_CHECK_POLL_MS = 1_000;

/** Where a made image stands: usable, not yet decided, or refused for good. */
export type CreativeImageCheck = 'clean' | 'pending' | 'refused';

/** What finishing a job came to. */
export type CreativeJobFinish =
  | { readonly kind: 'done'; readonly view: CreativeJobView }
  /** The image is not READY + CLEAN (any more): nothing was written. */
  | { readonly kind: 'not_clean' }
  /** This run no longer holds the job (finished, or claimed by another run). */
  | { readonly kind: 'lost' };

export interface CreativeJobView {
  readonly id: string;
  readonly brandId: string;
  readonly status: CreativeJobStatus;
  readonly formatKey: string;
  readonly contentVariantId: string | null;
  /** PR B — whether the brand's logo is put on the image, and the headline. */
  readonly addLogo: boolean;
  readonly headline: string | null;
  /** 4b (D-627) — the colour balance asked for, and the one measured on the image. */
  readonly colourBalance: ColourBalance | null;
  readonly colourBalanceMeasured: ColourBalance | null;
  readonly assetId: string | null;
  readonly attached: boolean;
  readonly failureReason: string | null;
  readonly creditsChargedMilli: string | null;
  /** PR 4 (D-635) — what was chosen in Generate; null for an image asked for elsewhere. */
  readonly mode: ImageMode | null;
  readonly product: string | null;
  readonly styleKey: string | null;
  readonly layoutKey: string | null;
  readonly badge: string | null;
  readonly batchId: string | null;
  /** PR 4 — what was measured on the image, once it is the person's. */
  readonly brandCheck: BrandCheck | null;
  /** PR 4 — a failed image's charge: owed back, or given back and how much. */
  readonly refund: 'due' | 'done' | null;
  readonly creditsRefundedMilli: string | null;
  readonly createdAt: string;
  readonly completedAt: string | null;
}

/** PR 4 — the photo styles and layouts on offer, from the live `content` settings. */
export interface OfferedChoices {
  readonly photoStyles: readonly PhotoStyle[];
  readonly imageLayouts: readonly ImageLayout[];
}

/** PR 4 — what Generate asks for beyond the brief. */
export interface CreativeChoiceInput {
  readonly mode: ImageMode;
  readonly product?: string | null | undefined;
  readonly styleKey?: string | null | undefined;
  readonly layoutKey?: string | null | undefined;
  readonly badge?: string | null | undefined;
  readonly offered: OfferedChoices;
}

export interface EnqueueCreativeJobInput {
  readonly brandId: string;
  readonly requestedByUserId: string;
  readonly brandScope: readonly string[];
  readonly idempotencyKey: string;
  readonly brief: string;
  readonly formatKey: string;
  readonly quality?: ImageQuality | undefined;
  readonly contentVariantId?: string | undefined;
  /** PR B — put the brand's real logo on the image. Absent: true (owner default). */
  readonly addLogo?: boolean | undefined;
  /** PR B — an optional headline drawn on the image, 1–80 characters. */
  readonly headline?: string | null | undefined;
  /**
   * 4b (D-627) — how much of the image each of the first three palette
   * colours should cover. Validated again here (multiples of 5, sum 100).
   */
  readonly colourBalance?: ColourBalance | null | undefined;
  /** PR 4 — Generate's own choices. Absent: an image asked for elsewhere. */
  readonly choice?: CreativeChoiceInput | undefined;
  /** PR 4 — the live price of ONE image that the person was shown. */
  readonly agreedPriceMilli?: bigint | undefined;
}

/** PR B — the longest headline drawn on an image (a CHECK holds the same). */
export const CREATIVE_HEADLINE_MAX = 80;

/** PR B — a headline as stored: trimmed, null when empty, refused when too long. */
export function creativeHeadline(raw: string | null | undefined): string | null {
  const headline = (raw ?? '').replace(/\s+/g, ' ').trim();
  if (headline === '') return null;
  if ([...headline].length > CREATIVE_HEADLINE_MAX) {
    throw new AppError(
      'VALIDATION_FAILED',
      `A headline holds at most ${CREATIVE_HEADLINE_MAX} characters.`,
    );
  }
  return headline;
}

/** 4b (D-627) — a colour balance as stored: absent is null, an invalid one is refused. */
export function creativeColourBalance(raw: unknown): ColourBalance | null {
  if (raw === undefined || raw === null) return null;
  const parsed = colourBalanceSchema.safeParse(raw);
  if (!parsed.success) {
    throw new AppError(
      'VALIDATION_FAILED',
      'A colour balance is three whole multiples of 5 that add up to 100.',
    );
  }
  return parsed.data;
}

interface StoredChoice {
  readonly mode: ImageMode | null;
  readonly product: string | null;
  readonly styleKey: string | null;
  readonly layoutKey: string | null;
  readonly badge: string | null;
}

const NO_CHOICE: StoredChoice = {
  mode: null,
  product: null,
  styleKey: null,
  layoutKey: null,
  badge: null,
};

function shortText(raw: string | null | undefined, max: number, name: string): string | null {
  const value = (raw ?? '').replace(/\s+/g, ' ').trim();
  if (value === '') return null;
  if ([...value].length > max) {
    throw new AppError('VALIDATION_FAILED', `${name} holds at most ${max} characters.`);
  }
  return value;
}

/**
 * PR 4 (D-635) — WHAT WAS CHOSEN, CHECKED BEFORE ANYTHING IS WRITTEN. Nothing is
 * dropped in silence: a choice that does not belong to the mode, a style the
 * brand turned off, or a colour balance the style does not take is REFUSED, and
 * the screen never sends one.
 */
export function creativeChoice(
  input: {
    readonly choice: CreativeChoiceInput;
    readonly headline: string | null;
    readonly colourBalance: ColourBalance | null;
  },
  stylesOff: readonly string[],
): StoredChoice {
  const { choice } = input;
  const refuse = (message: string, field: string) =>
    new AppError('VALIDATION_FAILED', message, { field });
  const product = shortText(choice.product, IMAGE_PRODUCT_MAX, 'The product');
  const badge = shortText(choice.badge, IMAGE_BADGE_MAX, 'The price or offer');
  const style = choice.styleKey
    ? choice.offered.photoStyles.find((entry) => entry.key === choice.styleKey)
    : undefined;
  const layout = choice.layoutKey
    ? choice.offered.imageLayouts.find((entry) => entry.key === choice.layoutKey)
    : undefined;
  if (choice.styleKey && (!style || stylesOff.includes(choice.styleKey))) {
    throw refuse('That photo style is not one this brand uses.', 'styleKey');
  }
  if (choice.layoutKey && !layout) throw refuse('That layout is not offered.', 'layoutKey');

  if (choice.mode === 'words') {
    if (product || style || layout || badge) {
      throw refuse('"Your words" takes a description, not a product, style or layout.', 'mode');
    }
  } else {
    if (!product) throw refuse('Name the product.', 'product');
    if (!style) throw refuse('Choose a photo style.', 'styleKey');
  }
  if (choice.mode === 'product' && (layout || badge || input.headline)) {
    throw refuse('A product photo has no headline or price on it.', 'mode');
  }
  if (choice.mode === 'offer') {
    if (!input.headline) throw refuse('Write the headline.', 'headline');
    if (!layout) throw refuse('Choose a layout.', 'layoutKey');
    if (layout.kind === 'price-first' && !badge) {
      throw refuse('This layout needs a price or offer.', 'badge');
    }
  }
  if (input.colourBalance && !colourBalanceApplies({ mode: choice.mode, style: style ?? null })) {
    throw refuse('The colour balance is not used with this photo style.', 'colourBalance');
  }
  return {
    mode: choice.mode,
    product,
    styleKey: style?.key ?? null,
    layoutKey: layout?.key ?? null,
    badge,
  };
}

interface JobRow {
  readonly id: string;
  readonly workspaceId: string;
  readonly brandId: string;
  readonly requestedByUserId: string | null;
  readonly idempotencyKey: string;
  readonly brief: string;
  readonly formatKey: string;
  readonly quality: string | null;
  readonly contentVariantId: string | null;
  readonly addLogo: boolean;
  readonly headline: string | null;
  /** 4b (D-627) — JSON columns, read through `colourBalanceOf`. */
  readonly colourBalance?: unknown;
  readonly colourBalanceMeasured?: unknown;
  readonly status: string;
  readonly attempts: number;
  readonly assetId: string | null;
  readonly creditsChargedMilli: bigint | null;
  readonly attachedAt: Date | null;
  readonly failureReason: string | null;
  readonly mode: string | null;
  readonly product: string | null;
  readonly styleKey: string | null;
  readonly layoutKey: string | null;
  readonly badge: string | null;
  readonly batchId: string | null;
  readonly brandCheck?: unknown;
  readonly refundState: string | null;
  readonly creditsRefundedMilli: bigint | null;
  readonly createdAt: Date;
  readonly completedAt: Date | null;
}

function notFound(): AppError {
  // A job, a variant or a brand that is not the caller's reads as a miss.
  return new AppError('NOT_FOUND', 'That item no longer exists.');
}

export function viewOf(row: JobRow): CreativeJobView {
  return {
    id: row.id,
    brandId: row.brandId,
    status: row.status as CreativeJobStatus,
    formatKey: row.formatKey,
    contentVariantId: row.contentVariantId,
    addLogo: row.addLogo,
    headline: row.headline,
    colourBalance: colourBalanceOf(row.colourBalance ?? null),
    // Shown only once the image is the person's, like the image itself.
    colourBalanceMeasured:
      row.status === 'SUCCEEDED'
        ? measuredColourBalanceOf(row.colourBalanceMeasured ?? null)
        : null,
    // The image is the person's only once the job has SUCCEEDED: a RUNNING job
    // waiting for the check, or a FAILED one the check refused, names none.
    assetId: row.status === 'SUCCEEDED' ? row.assetId : null,
    attached: row.attachedAt !== null,
    failureReason: row.failureReason,
    creditsChargedMilli:
      row.creditsChargedMilli === null ? null : row.creditsChargedMilli.toString(),
    mode: row.mode as ImageMode | null,
    product: row.product,
    styleKey: row.styleKey,
    layoutKey: row.layoutKey,
    badge: row.badge,
    batchId: row.batchId,
    brandCheck: row.status === 'SUCCEEDED' ? brandCheckOf(row.brandCheck ?? null) : null,
    refund: row.refundState === 'DUE' ? 'due' : row.refundState === 'DONE' ? 'done' : null,
    creditsRefundedMilli: row.creditsRefundedMilli?.toString() ?? null,
    createdAt: row.createdAt.toISOString(),
    completedAt: row.completedAt?.toISOString() ?? null,
  };
}

/** The reason key a run's error stands for. Never the error's own words. */
export function failureReasonOf(error: unknown): CreativeJobFailure {
  if (isPriceChanged(error)) return 'price_changed';
  const code = error instanceof AppError ? error.code : (error as { code?: unknown })?.code;
  switch (code) {
    case 'INSUFFICIENT_CREDITS':
      return 'insufficient_credits';
    case 'QUOTA_EXCEEDED':
      return 'limit_reached';
    case 'AI_PAUSED':
      return 'ai_paused';
    case 'RATE_LIMITED':
      return 'busy';
    case 'STORAGE_LIMIT_EXCEEDED':
    case 'PAYLOAD_TOO_LARGE':
      return 'storage_full';
    case 'NOT_FOUND':
      return 'not_found';
    default:
      return 'generation_failed';
  }
}

export class CreativeGenerationJobs {
  readonly #db: TenantScopedClient;
  readonly #workspaceId: string;
  readonly #clock: Clock;

  constructor(options: { db: TenantScopedClient; workspaceId: string; clock?: Clock }) {
    this.#db = options.db;
    this.#workspaceId = options.workspaceId;
    this.#clock = options.clock ?? systemClock;
  }

  /**
   * One job per key. The same person asking again with the same key gets the
   * same job back (a retried request); a key another person or brand used is
   * a miss, never their job (P7-R2: a key is not a credential).
   */
  async enqueue(
    input: EnqueueCreativeJobInput,
  ): Promise<{ readonly job: CreativeJobView; readonly created: boolean }> {
    return this.#enqueueOne(input, null);
  }

  /**
   * PR 4 (D-635) — ONE PRESS OF GENERATE: 1, 2 or 4 images, EACH ITS OWN JOB with
   * its own key, so each is made, charged, failed and refunded on its own. They
   * share a `batchId` only to be shown together. The same press sent again (the
   * same key) gets the same jobs back, however many were asked for.
   */
  async enqueueBatch(
    input: EnqueueCreativeJobInput,
    count: ImageCount,
  ): Promise<{ readonly jobs: readonly CreativeJobView[]; readonly created: boolean }> {
    const before = await this.batch(input);
    if (before.length > 0) return { jobs: before, created: false };
    const batchId = randomUUID();
    const jobs: CreativeJobView[] = [];
    for (let index = 0; index < count; index += 1) {
      const { job } = await this.#enqueueOne(
        { ...input, idempotencyKey: batchKey(input.idempotencyKey, index) },
        batchId,
      );
      jobs.push(job);
    }
    return { jobs, created: true };
  }

  /** The jobs a press already made, in order; none when it is a new press. */
  async batch(input: {
    readonly brandId: string;
    readonly requestedByUserId: string;
    readonly idempotencyKey: string;
  }): Promise<readonly CreativeJobView[]> {
    const first = await this.#db.creativeGenerationJob.findFirst({
      where: {
        workspaceId: this.#workspaceId,
        idempotencyKey: batchKey(input.idempotencyKey, 0),
      },
    });
    if (!first) return [];
    if (first.requestedByUserId !== input.requestedByUserId || first.brandId !== input.brandId) {
      throw notFound();
    }
    if (!first.batchId) return [viewOf(first)];
    const rows = await this.#db.creativeGenerationJob.findMany({
      where: { workspaceId: this.#workspaceId, batchId: first.batchId },
    });
    return inBatchOrder(rows).map(viewOf);
  }

  async #enqueueOne(
    input: EnqueueCreativeJobInput,
    batchId: string | null,
  ): Promise<{ readonly job: CreativeJobView; readonly created: boolean }> {
    assertBrandInScope(input.brandScope, input.brandId);
    const brief = input.brief.trim();
    if (brief === '') throw creativeBriefRequired();
    if (!findCreativeFormat(input.formatKey)) throw unknownCreativeFormat();
    const headline = creativeHeadline(input.headline);
    const colourBalance = creativeColourBalance(input.colourBalance);

    const existing = await this.#db.creativeGenerationJob.findFirst({
      where: { workspaceId: this.#workspaceId, idempotencyKey: input.idempotencyKey },
    });
    if (existing) {
      if (
        existing.requestedByUserId !== input.requestedByUserId ||
        existing.brandId !== input.brandId
      ) {
        throw notFound();
      }
      return { job: viewOf(existing), created: false };
    }

    const brand = await this.#db.brand.findFirst({
      where: { id: input.brandId, workspaceId: this.#workspaceId, deletedAt: null },
      select: { id: true, photoStylesOff: true },
    });
    if (!brand) throw notFound();
    const choice = input.choice
      ? creativeChoice({ choice: input.choice, headline, colourBalance }, brand.photoStylesOff)
      : NO_CHOICE;

    if (input.contentVariantId) {
      // The variant must be this brand's, in this workspace. RLS and the
      // composite foreign key refuse another workspace's; this refuses
      // another brand's, as the same miss.
      const variant = await this.#db.contentVariant.findFirst({
        where: {
          id: input.contentVariantId,
          workspaceId: this.#workspaceId,
          brandId: input.brandId,
        },
        select: { id: true },
      });
      if (!variant) throw notFound();
    }

    const row = await this.#db.creativeGenerationJob.create({
      data: {
        workspaceId: this.#workspaceId,
        brandId: input.brandId,
        requestedByUserId: input.requestedByUserId,
        idempotencyKey: input.idempotencyKey,
        brief: brief.slice(0, 4_000),
        formatKey: input.formatKey,
        quality: input.quality ?? null,
        contentVariantId: input.contentVariantId ?? null,
        addLogo: input.addLogo ?? true,
        headline,
        ...(colourBalance ? { colourBalance: { ...colourBalance } } : {}),
        ...choice,
        batchId,
        status: 'QUEUED',
      },
    });
    await writeAuditEvent(this.#db, this.#workspaceId, {
      action: 'creative.generation.queued',
      actorType: 'USER',
      actorId: input.requestedByUserId,
      resourceType: 'CreativeGenerationJob',
      resourceId: row.id,
      brandId: input.brandId,
      // Ids and the format only: the brief is customer content.
      after: {
        formatKey: row.formatKey,
        ...(row.contentVariantId ? { contentVariantId: row.contentVariantId } : {}),
        // 4b — the split asked for: three numbers, not customer content.
        ...(colourBalance ? { colourBalance: { ...colourBalance } } : {}),
        // PR 4 — the choices (never the product's name or the badge's words),
        // and the price the person was shown, which the run holds to.
        ...(choice.mode ? { mode: choice.mode } : {}),
        ...(choice.styleKey ? { styleKey: choice.styleKey } : {}),
        ...(choice.layoutKey ? { layoutKey: choice.layoutKey } : {}),
        ...(batchId ? { batchId } : {}),
        ...(input.agreedPriceMilli !== undefined
          ? { agreedPriceMilli: input.agreedPriceMilli.toString() }
          : {}),
      },
    });
    return { job: viewOf(row), created: true };
  }

  /** The caller's own job, or a miss. */
  async get(
    jobId: string,
    caller: { readonly userId: string; readonly brandScope: readonly string[] },
  ): Promise<CreativeJobView> {
    const row = await this.#db.creativeGenerationJob.findFirst({
      where: { id: jobId, workspaceId: this.#workspaceId, requestedByUserId: caller.userId },
    });
    if (!row) throw notFound();
    if (caller.brandScope.length > 0 && !caller.brandScope.includes(row.brandId)) throw notFound();
    return viewOf(row);
  }

  /** The caller's recent jobs on one brand (the Creative Studio page, the editor). */
  async recent(input: {
    readonly userId: string;
    readonly brandId: string;
    readonly contentVariantIds?: readonly string[];
    readonly unfinishedOnly?: boolean;
    readonly limit?: number;
  }): Promise<readonly CreativeJobView[]> {
    const rows = await this.#db.creativeGenerationJob.findMany({
      where: {
        workspaceId: this.#workspaceId,
        brandId: input.brandId,
        requestedByUserId: input.userId,
        ...(input.contentVariantIds
          ? { contentVariantId: { in: [...input.contentVariantIds] } }
          : {}),
        ...(input.unfinishedOnly ? { status: { in: ['QUEUED', 'RUNNING'] } } : {}),
      },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: Math.min(input.limit ?? 10, 50),
    });
    return rows.map(viewOf);
  }

  /**
   * CLAIM. QUEUED -> RUNNING, or a RUNNING job silent since `staleBefore`
   * taken over, in one compare-and-set: two runners never both win. A job
   * already claimed `CREATIVE_JOB_MAX_ATTEMPTS` times is not claimed again.
   */
  async claim(jobId: string, staleBefore?: Date): Promise<JobRow | null> {
    const now = this.#clock.now();
    const claimed = await this.#db.creativeGenerationJob.updateMany({
      where: {
        id: jobId,
        workspaceId: this.#workspaceId,
        attempts: { lt: CREATIVE_JOB_MAX_ATTEMPTS },
        OR: [
          { status: 'QUEUED' },
          ...(staleBefore ? [{ status: 'RUNNING', startedAt: { lt: staleBefore } }] : []),
        ],
      },
      data: { status: 'RUNNING', startedAt: now, attempts: { increment: 1 } },
    });
    if (claimed.count !== 1) return null;
    return this.#db.creativeGenerationJob.findFirst({
      where: { id: jobId, workspaceId: this.#workspaceId },
    });
  }

  /**
   * THE MADE IMAGE, RECORDED ON THE RUNNING JOB — which stays RUNNING until
   * the image has passed its check. Only this attempt's RUNNING row is
   * written. A re-run (the recovery sweep) that finds the image already
   * recorded keeps the first record, charge included: the replay was free.
   */
  async recordGenerated(
    job: { readonly id: string; readonly attempts: number },
    result: {
      readonly assetId: string;
      readonly aiRequestId: string;
      readonly creditsChargedMilli: bigint;
      /** 4b (D-627) — measured on the made image; null records nothing. */
      readonly colourBalanceMeasured?: ColourBalance | null;
      /** PR 4 — measured while it was put together; null records nothing. */
      readonly brandCheck?: BrandCheck | null;
    },
  ): Promise<boolean> {
    const mine = {
      id: job.id,
      workspaceId: this.#workspaceId,
      status: 'RUNNING',
      attempts: job.attempts,
    };
    /*
     * PR 4 — A REPLAY REPORTS NO CHARGE, because it made none; the image still
     * cost what its first run was charged. Read from the AI request itself, so a
     * job finished after a restart does not claim its image was free.
     */
    const charge =
      result.creditsChargedMilli > 0n
        ? null
        : await this.#chargeOf(
            (
              await this.#db.creativeGenerationJob.findFirst({
                where: mine,
                select: { idempotencyKey: true },
              })
            )?.idempotencyKey,
          );
    const recorded = await this.#db.creativeGenerationJob.updateMany({
      where: { ...mine, assetId: null },
      data: {
        assetId: result.assetId,
        ...(result.aiRequestId ? { aiRequestId: result.aiRequestId } : {}),
        creditsChargedMilli: charge?.creditsChargedMilli ?? result.creditsChargedMilli,
        ...(result.brandCheck ? { brandCheck: { ...result.brandCheck } } : {}),
        ...(result.colourBalanceMeasured
          ? { colourBalanceMeasured: { ...result.colourBalanceMeasured } }
          : {}),
      },
    });
    if (recorded.count === 1) return true;
    const row = await this.#db.creativeGenerationJob.findFirst({
      where: mine,
      select: { assetId: true },
    });
    return row !== null && row.assetId === result.assetId;
  }

  /** Where the made image stands. A missing or deleted image is refused. */
  async imageCheck(assetId: string): Promise<CreativeImageCheck> {
    const asset = await this.#db.asset.findFirst({
      where: { id: assetId, workspaceId: this.#workspaceId, deletedAt: null },
      select: { status: true, scanStatus: true },
    });
    if (!asset) return 'refused';
    if (asset.status === 'READY' && asset.scanStatus === 'CLEAN') return 'clean';
    if (
      asset.status === 'QUARANTINED' ||
      asset.status === 'PROCESSING_FAILED' ||
      asset.status === 'ARCHIVED' ||
      asset.scanStatus === 'INFECTED'
    ) {
      return 'refused';
    }
    return 'pending';
  }

  /**
   * SUCCEEDED, and — for a job asked for from a post — the image added to the
   * variant's media, once, audited. Only the RUNNING row on this attempt is
   * finished: a stale runner that lost its claim writes nothing.
   *
   * THE CHECK IS READ AGAIN HERE, in this transaction, before anything is
   * written: an image that is not READY + CLEAN finishes nothing and is
   * attached nowhere.
   */
  async succeed(job: {
    readonly id: string;
    readonly attempts: number;
  }): Promise<CreativeJobFinish> {
    const mine = {
      id: job.id,
      workspaceId: this.#workspaceId,
      status: 'RUNNING',
      attempts: job.attempts,
    };
    const running = await this.#db.creativeGenerationJob.findFirst({
      where: mine,
      select: { assetId: true },
    });
    if (!running?.assetId) return { kind: 'lost' };
    const usable = await this.#db.asset.findFirst({
      where: {
        id: running.assetId,
        workspaceId: this.#workspaceId,
        deletedAt: null,
        status: 'READY',
        scanStatus: 'CLEAN',
      },
      select: { id: true },
    });
    if (!usable) return { kind: 'not_clean' };
    const assetId = usable.id;

    const now = this.#clock.now();
    const finished = await this.#db.creativeGenerationJob.updateMany({
      where: { ...mine, assetId },
      data: { status: 'SUCCEEDED', completedAt: now, failureReason: null },
    });
    if (finished.count !== 1) return { kind: 'lost' };
    const row = await this.#db.creativeGenerationJob.findFirstOrThrow({
      where: { id: job.id, workspaceId: this.#workspaceId },
    });

    let attachedAt: Date | null = null;
    if (row.contentVariantId) {
      const variant = await this.#db.contentVariant.findFirst({
        where: { id: row.contentVariantId, workspaceId: this.#workspaceId, brandId: row.brandId },
        select: { id: true, assetIds: true, contentItemId: true },
      });
      if (variant && !variant.assetIds.includes(assetId)) {
        await this.#db.contentVariant.update({
          where: { id: variant.id },
          data: { assetIds: [...variant.assetIds, assetId] },
        });
        attachedAt = now;
        await writeAuditEvent(this.#db, this.#workspaceId, {
          action: 'content.media.attached_by_generation',
          actorType: 'SYSTEM',
          resourceType: 'ContentVariant',
          resourceId: variant.id,
          brandId: row.brandId,
          after: {
            assetId,
            creativeGenerationJobId: row.id,
            contentItemId: variant.contentItemId,
            ...(row.requestedByUserId ? { requestedByUserId: row.requestedByUserId } : {}),
          },
        });
      }
    }
    const done = attachedAt
      ? await this.#db.creativeGenerationJob.update({
          where: { id: row.id },
          data: { attachedAt },
        })
      : row;
    await writeAuditEvent(this.#db, this.#workspaceId, {
      action: 'creative.generation.succeeded',
      actorType: 'SYSTEM',
      resourceType: 'CreativeGenerationJob',
      resourceId: row.id,
      brandId: row.brandId,
      after: {
        assetId,
        attached: attachedAt !== null,
        creditsChargedMilli: (row.creditsChargedMilli ?? 0n).toString(),
      },
    });
    return { kind: 'done', view: viewOf(done) };
  }

  /** PR 4 — what the gateway charged for a job's image; null when it charged nothing. */
  async #chargeOf(
    idempotencyKey: string | undefined,
  ): Promise<{ readonly id: string; readonly creditsChargedMilli: bigint } | null> {
    if (!idempotencyKey) return null;
    return this.#db.aiRequest.findFirst({
      where: {
        workspaceId: this.#workspaceId,
        idempotencyKey: creativeAiKey(idempotencyKey),
        status: 'SUCCEEDED',
        creditsChargedMilli: { gt: 0n },
      },
      select: { id: true, creditsChargedMilli: true },
    });
  }

  /**
   * FAILED with a reason key. Only a job not already finished.
   *
   * PR 4 (D-635) — IN THE SAME WRITE, THE REFUND IS MARKED DUE when the image had
   * been charged. The charge is read from the AI request by this job's own key,
   * whatever the caller knew: a run that lost the image, a restart between the
   * charge and the save, and a sweep that gives up all find it.
   */
  async fail(
    job: { readonly id: string; readonly attempts?: number },
    reason: CreativeJobFailure,
  ): Promise<boolean> {
    const mine = {
      id: job.id,
      workspaceId: this.#workspaceId,
      status: { in: ['QUEUED', 'RUNNING'] },
      ...(job.attempts === undefined ? {} : { attempts: job.attempts }),
    };
    const row = await this.#db.creativeGenerationJob.findFirst({
      where: mine,
      select: { idempotencyKey: true },
    });
    if (!row) return false;
    const charge = await this.#chargeOf(row.idempotencyKey);
    const finished = await this.#db.creativeGenerationJob.updateMany({
      where: mine,
      data: {
        status: 'FAILED',
        completedAt: this.#clock.now(),
        failureReason: reason,
        ...refundDue(charge),
      },
    });
    if (finished.count !== 1) return false;
    await writeAuditEvent(this.#db, this.#workspaceId, {
      action: 'creative.generation.failed',
      actorType: 'SYSTEM',
      resourceType: 'CreativeGenerationJob',
      resourceId: job.id,
      after: {
        failureReason: reason,
        ...(charge ? { refundDueMilli: charge.creditsChargedMilli.toString() } : {}),
      },
    });
    return true;
  }

  /**
   * PR 4 — A RUN THAT LOST ITS JOB may have been charged after the job was
   * already given up on. If the job FAILED and nothing is owed yet, owe it now.
   */
  async oweLateCharge(jobId: string): Promise<boolean> {
    const mine = {
      id: jobId,
      workspaceId: this.#workspaceId,
      status: 'FAILED',
      refundState: null,
    };
    const row = await this.#db.creativeGenerationJob.findFirst({
      where: mine,
      select: { idempotencyKey: true },
    });
    const charge = await this.#chargeOf(row?.idempotencyKey);
    if (!charge) return false;
    const owed = await this.#db.creativeGenerationJob.updateMany({
      where: mine,
      data: refundDue(charge),
    });
    return owed.count === 1;
  }

  /** PR 4 — the AI request whose charge a failed job is owed, while it is owed. */
  async refundOwed(jobId: string): Promise<{ readonly aiRequestId: string } | null> {
    const row = await this.#db.creativeGenerationJob.findFirst({
      where: { id: jobId, workspaceId: this.#workspaceId, refundState: 'DUE' },
      select: { aiRequestId: true, idempotencyKey: true },
    });
    if (!row) return null;
    const aiRequestId = row.aiRequestId ?? (await this.#chargeOf(row.idempotencyKey))?.id;
    return aiRequestId ? { aiRequestId } : null;
  }

  /** PR 4 — DUE becomes DONE once, with the amount, audited once. */
  async refundDone(jobId: string, refundedMilli: bigint): Promise<boolean> {
    const done = await this.#db.creativeGenerationJob.updateMany({
      where: { id: jobId, workspaceId: this.#workspaceId, refundState: 'DUE' },
      data: { refundState: 'DONE', creditsRefundedMilli: refundedMilli },
    });
    if (done.count !== 1) return false;
    const row = await this.#db.creativeGenerationJob.findFirstOrThrow({
      where: { id: jobId, workspaceId: this.#workspaceId },
      select: { brandId: true, aiRequestId: true, failureReason: true },
    });
    await writeAuditEvent(this.#db, this.#workspaceId, {
      action: 'creative.generation.refunded',
      actorType: 'SYSTEM',
      resourceType: 'CreativeGenerationJob',
      resourceId: jobId,
      brandId: row.brandId,
      severity: 'NOTICE',
      after: {
        creditsRefundedMilli: refundedMilli.toString(),
        ...(row.aiRequestId ? { aiRequestId: row.aiRequestId } : {}),
        ...(row.failureReason ? { failureReason: row.failureReason } : {}),
      },
    });
    return true;
  }

  /**
   * PR 4 — the price of one image the person was shown, from the job's own
   * `queued` record, so a job started later (or again, after a restart) is
   * still held to it. Undefined: none was shown (an image asked for elsewhere).
   */
  async agreedPrice(jobId: string): Promise<bigint | undefined> {
    const queued = await this.#db.auditEvent.findFirst({
      where: {
        workspaceId: this.#workspaceId,
        action: 'creative.generation.queued',
        resourceType: 'CreativeGenerationJob',
        resourceId: jobId,
      },
      select: { after: true },
    });
    const value = (queued?.after as { agreedPriceMilli?: unknown } | null)?.agreedPriceMilli;
    return typeof value === 'string' && /^\d+$/.test(value) ? BigInt(value) : undefined;
  }

  /**
   * RETENTION (owner, 2026-11-04): a finished job holds the brief, customer
   * content, so it is deleted on the same schedule as the workspace's other
   * AI content — `expiryFrom(completedAt)` is `resolveContentExpiry` evaluated
   * from when the job finished. Null keeps it. Unfinished jobs are never
   * touched; the image and the AI request outlive the job. PR 4 — NOR IS A JOB
   * WHOSE REFUND IS STILL DUE, whatever its age: it is the only record of it.
   */
  async purgeExpired(input: {
    readonly expiryFrom: (finishedAt: Date) => Date | null;
    readonly limit: number;
  }): Promise<number> {
    const now = this.#clock.now();
    const finished = await this.#db.creativeGenerationJob.findMany({
      where: {
        workspaceId: this.#workspaceId,
        status: { in: ['SUCCEEDED', 'FAILED'] },
        ...NOTHING_OWED,
      },
      select: { id: true, completedAt: true },
      orderBy: [{ completedAt: 'asc' }, { id: 'asc' }],
      take: input.limit,
    });
    const due = finished
      .filter((row) => {
        const expiry = row.completedAt ? input.expiryFrom(row.completedAt) : null;
        return expiry !== null && expiry <= now;
      })
      .map((row) => row.id);
    if (due.length === 0) return 0;
    const deleted = await this.#db.creativeGenerationJob.deleteMany({
      where: { workspaceId: this.#workspaceId, id: { in: due }, ...NOTHING_OWED },
    });
    return deleted.count;
  }
}

/** No refund owed. Spelled out, because `NOT = 'DUE'` is also false for NULL in SQL. */
const NOTHING_OWED = { OR: [{ refundState: null }, { refundState: 'DONE' }] };

function refundDue(charge: { readonly id: string; readonly creditsChargedMilli: bigint } | null): {
  refundState?: string;
  aiRequestId?: string;
  creditsChargedMilli?: bigint;
} {
  return charge
    ? {
        refundState: 'DUE',
        aiRequestId: charge.id,
        creditsChargedMilli: charge.creditsChargedMilli,
      }
    : {};
}

/** The key of one image of a press. The first keeps the press's own key. */
export function batchKey(idempotencyKey: string, index: number): string {
  return index === 0 ? idempotencyKey : `${idempotencyKey}:${index + 1}`;
}

/** Which image of its press a job is, from its key: 1 for the first. */
function batchOption(row: { readonly idempotencyKey: string; readonly batchId: string | null }) {
  const index = row.batchId ? /:([2-4])$/.exec(row.idempotencyKey)?.[1] : undefined;
  return index ? Number(index) : 1;
}

/** A batch in the order its images were asked for: the first has the shortest key. */
function inBatchOrder<T extends { readonly idempotencyKey: string }>(rows: readonly T[]): T[] {
  return [...rows].sort(
    (a, b) =>
      a.idempotencyKey.length - b.idempotencyKey.length ||
      a.idempotencyKey.localeCompare(b.idempotencyKey),
  );
}

/**
 * Everything a run needs from its host, injected so the api and the tests
 * hand in their own: a short tenant transaction, the studio, the brand's
 * identity, and the requester's LIVE authorization (a person removed since
 * asking does not get an image made in their name).
 */
export interface CreativeJobRunHost {
  readonly workspaceId: string;
  readonly inWorkspace: <T>(fn: (db: TenantScopedClient) => Promise<T>) => Promise<T>;
  readonly studioFor: (db: TenantScopedClient) => Promise<CreativeStudioService>;
  readonly identityFor: (
    db: TenantScopedClient,
    brandId: string,
  ) => Promise<BrandIdentityInput | null>;
  readonly authorize: (
    db: TenantScopedClient,
    userId: string,
    brandId: string,
  ) => Promise<AssetActor | null>;
  readonly planKey: string | null;
  /**
   * PR 4 — give a charge back through the gateway, and say how much of it has
   * been given back in all (`AiGateway.refundInFull`). Idempotent.
   */
  readonly refund: (input: {
    readonly requestId: string;
    readonly reason: string;
  }) => Promise<{ readonly refundedMilli: bigint; readonly chargedMilli: bigint }>;
  /** PR 4 — the photo styles and layouts on offer now. Needed by Generate's jobs. */
  readonly offered?: (db: TenantScopedClient) => Promise<OfferedChoices>;
  readonly clock?: Clock;
  /**
   * Waits between looks at the made image's check. The api waits on a timer;
   * a test hands in its own, to decide the check's outcome between looks.
   */
  readonly sleep?: (ms: number) => Promise<void>;
  /** How long one run waits for the check (default `CREATIVE_JOB_CHECK_WAIT_MS`). */
  readonly checkWaitMs?: number;
}

export type CreativeJobOutcome = 'succeeded' | 'failed' | 'skipped';

/**
 * PR 4 (D-635) — GIVE BACK WHAT A FAILED IMAGE WAS CHARGED. The ledger's refund
 * is keyed on the charge, so doing this twice (two replicas, a restart between
 * the two steps) gives the credits back once; DUE becomes DONE once. A charge
 * that could not be given back in full stays DUE and throws, for the sweep to
 * try again and the log to say so.
 */
export async function finishCreativeRefund(
  host: Pick<CreativeJobRunHost, 'workspaceId' | 'inWorkspace' | 'refund' | 'clock'>,
  jobId: string,
): Promise<boolean> {
  const jobs = (db: TenantScopedClient) =>
    new CreativeGenerationJobs({
      db,
      workspaceId: host.workspaceId,
      ...(host.clock ? { clock: host.clock } : {}),
    });
  const owed = await host.inWorkspace((db) => jobs(db).refundOwed(jobId));
  if (!owed) return false;
  const given = await host.refund({
    requestId: owed.aiRequestId,
    reason: 'creative: the image was not delivered',
  });
  if (given.refundedMilli < given.chargedMilli) {
    throw new Error('The charge of a failed image was not given back in full.');
  }
  return host.inWorkspace((db) => jobs(db).refundDone(jobId, given.refundedMilli));
}

/**
 * RUN ONE JOB. Claim (short transaction), prepare and authorize (short
 * transaction), generate (the studio's own short transactions, the provider
 * called with none open), finish (short transaction). Never throws: every
 * failure becomes the job's FAILED state with a reason key.
 */
export async function runCreativeGenerationJob(
  host: CreativeJobRunHost,
  jobId: string,
  options: { readonly staleBefore?: Date } = {},
): Promise<CreativeJobOutcome> {
  const jobs = (db: TenantScopedClient) =>
    new CreativeGenerationJobs({
      db,
      workspaceId: host.workspaceId,
      ...(host.clock ? { clock: host.clock } : {}),
    });

  const claimed = await host.inWorkspace((db) => jobs(db).claim(jobId, options.staleBefore));
  if (!claimed) return 'skipped';

  const failWith = async (reason: CreativeJobFailure): Promise<CreativeJobOutcome> => {
    const failed = await host.inWorkspace((db) => jobs(db).fail(claimed, reason));
    if (!failed) return lost();
    await giveBack();
    return 'failed';
  };
  // Best effort here: a refund that fails now is still DUE, and the sweep's.
  const giveBack = () => finishCreativeRefund(host, claimed.id).catch(() => false);
  /** Another run finished this job. If it gave up, this run's charge is owed back. */
  const lost = async (): Promise<CreativeJobOutcome> => {
    if (await host.inWorkspace((db) => jobs(db).oweLateCharge(claimed.id))) await giveBack();
    return 'skipped';
  };

  if (!claimed.requestedByUserId) return failWith('access_revoked');
  const userId = claimed.requestedByUserId;

  const prepared = await host
    .inWorkspace(async (db) => ({
      actor: await host.authorize(db, userId, claimed.brandId),
      identity: await host.identityFor(db, claimed.brandId),
      agreedPriceMilli: await jobs(db).agreedPrice(claimed.id),
      offered: claimed.mode && host.offered ? await host.offered(db) : null,
    }))
    .catch(() => null);
  if (!prepared) return failWith('generation_failed');
  if (!prepared.actor) return failWith('access_revoked');
  if (!prepared.identity) return failWith('not_found');
  const actor = prepared.actor;
  const identity = prepared.identity;

  // PR 4 — the style and the layout as they are configured NOW. One that is no
  // longer offered is not quietly left out of the image.
  const style = claimed.styleKey
    ? prepared.offered?.photoStyles.find((entry) => entry.key === claimed.styleKey)
    : null;
  const layout = claimed.layoutKey
    ? prepared.offered?.imageLayouts.find((entry) => entry.key === claimed.layoutKey)
    : null;
  if (style === undefined || layout === undefined) return failWith('choice_unavailable');

  try {
    const run: CreativeRun = (fn) => host.inWorkspace(async (db) => fn(await host.studioFor(db)));
    const result = await CreativeStudioService.generateWith(run, {
      brandId: claimed.brandId,
      brief: claimed.brief,
      formatKey: claimed.formatKey,
      ...(claimed.quality ? { quality: claimed.quality as ImageQuality } : {}),
      identity,
      // PR B — exactly what the person chose when they asked.
      composition: {
        addLogo: claimed.addLogo,
        headline: claimed.headline,
        badge: claimed.badge,
        layout: layout?.kind ?? null,
      },
      choice: claimed.mode
        ? {
            mode: claimed.mode as ImageMode,
            product: claimed.product,
            style,
            option: batchOption(claimed),
          }
        : null,
      ...(prepared.agreedPriceMilli !== undefined
        ? { agreedPriceMilli: prepared.agreedPriceMilli }
        : {}),
      // 4b (D-627) — the balance asked for, if any: the prompt line and the measurement.
      colourBalance: colourBalanceOf(claimed.colourBalance ?? null),
      // THE JOB'S KEY IS THE STUDIO'S: a second run never charges twice.
      idempotencyKey: claimed.idempotencyKey,
      actorUserId: userId,
      planKey: host.planKey,
      actor,
    });
    const recorded = await host.inWorkspace((db) =>
      jobs(db).recordGenerated(claimed, {
        assetId: result.assetId,
        aiRequestId: result.aiRequestId,
        creditsChargedMilli: result.creditsChargedMilli,
        colourBalanceMeasured: result.colourBalanceMeasured,
        brandCheck: result.brandCheck,
      }),
    );
    if (!recorded) return lost();

    /*
     * WAIT FOR THE CHECK, with no transaction open. The job stays RUNNING;
     * the editor and the Copilot keep showing "making the image".
     */
    const sleep = host.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
    const deadline = Date.now() + (host.checkWaitMs ?? CREATIVE_JOB_CHECK_WAIT_MS);
    for (;;) {
      const check = await host.inWorkspace((db) => jobs(db).imageCheck(result.assetId));
      if (check === 'refused') return failWith('image_not_checked');
      if (check === 'clean') {
        const finish = await host.inWorkspace((db) => jobs(db).succeed(claimed));
        if (finish.kind === 'done') return 'succeeded';
        if (finish.kind === 'lost') return 'skipped';
        // Not clean any more between the two reads: look again.
      }
      // Still undecided: left RUNNING for the recovery sweep's re-run.
      if (Date.now() >= deadline) return 'skipped';
      await sleep(CREATIVE_JOB_CHECK_POLL_MS);
    }
  } catch (error: unknown) {
    return failWith(failureReasonOf(error));
  }
}

/** One unfinished job the recovery sweep found, across workspaces. */
export interface StaleCreativeJob {
  readonly id: string;
  readonly workspaceId: string;
  readonly status: string;
  readonly attempts: number;
}

/**
 * RECOVERY (owner, 2026-11-04): jobs a restart or a lost in-process start left
 * behind — QUEUED and never claimed since `queuedBefore`, or RUNNING and
 * silent since `runningBefore`. Read on the PLATFORM identity (the
 * `platform_access` policy); each one is then finished or failed inside its
 * own workspace's context by `runCreativeGenerationJob` / `fail`, by
 * compare-and-set, so two replicas sweeping at once act on a job once.
 */
export async function findStaleCreativeJobs(
  platform: {
    readonly creativeGenerationJob: {
      findMany(args: unknown): Promise<StaleCreativeJob[]>;
    };
  },
  input: { readonly queuedBefore: Date; readonly runningBefore: Date; readonly limit: number },
): Promise<readonly StaleCreativeJob[]> {
  return platform.creativeGenerationJob.findMany({
    where: {
      OR: [
        { status: 'QUEUED', createdAt: { lt: input.queuedBefore } },
        { status: 'RUNNING', startedAt: { lt: input.runningBefore } },
      ],
    },
    select: { id: true, workspaceId: true, status: true, attempts: true },
    orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    take: input.limit,
  });
}

/**
 * PR 4 (D-635) — refunds still owed, oldest first, across workspaces: a run that
 * stopped between failing the job and giving its credits back. Read on the
 * platform identity; each is then finished inside its own workspace.
 */
export async function findDueCreativeRefunds(
  platform: {
    readonly creativeGenerationJob: {
      findMany(args: unknown): Promise<{ id: string; workspaceId: string }[]>;
    };
  },
  input: { readonly limit: number },
): Promise<readonly { readonly id: string; readonly workspaceId: string }[]> {
  return platform.creativeGenerationJob.findMany({
    where: { refundState: 'DUE' },
    select: { id: true, workspaceId: true },
    orderBy: [{ completedAt: 'asc' }, { id: 'asc' }],
    take: input.limit,
  });
}
