import { createHash } from 'node:crypto';

import { Prisma, type PrismaClient } from '@brandspace/database';
import type { CreditLedgerService } from '@brandspace/entitlements';
import { AppError, type Clock, createLogger, redact, systemClock } from '@brandspace/shared';

const log = createLogger({ context: { component: 'ai.gateway' } });

import type {
  AdapterContext,
  AdapterRegistry,
  ChatTurn,
  GeneratedImage,
  ImageQuality,
  ToolCallRequest,
  ToolSpec,
  UsageUnits,
} from './adapter';
import { DEFAULT_IMAGE_SIZING, parseImageSize, resolveImageSize } from './image-sizing';
import {
  assessBudget,
  assessPlatformBudget,
  budgetRefusal,
  platformPeriodStarts,
  platformThresholdsReached,
  resolveBudget,
  withinRequestCostCap,
  BudgetExceededError,
  PlatformAiPausedError,
  type AiBudgets,
  type BudgetUsage,
  type PlatformBudgetLimits,
  type PlatformSpend,
  type PlatformThresholdCrossing,
} from './budgets';
import {
  AiProviderError,
  OutputRejectedError,
  AI_NOT_AVAILABLE_MESSAGE,
  customerMessageFor,
  type AiFailureClass,
} from './errors';
import { attemptTimeoutMsFor, fallsBackAfter, retriesAfter } from './attempt-policy';
import {
  creditsChargedMilli,
  estimateReservationMilli,
  findCreditRule,
  isFixedPrice,
  providerCostMicroMinor,
  type CreditRule,
  type ModelCostBasis,
} from './pricing';
import {
  NO_CAPABILITY_ROUTING,
  reasonsWith,
  resolveRoute,
  type CapabilityRouting,
  type RegisteredModel,
  type ResolvedRoute,
  type RoutingRule,
} from './routing';
import { findAiCapability } from './capabilities';
import { JSON_OUTPUT_TASKS } from './tasks';

/**
 * The request lifecycle — docs/AI-GATEWAY.md §6.
 *
 *   authorize -> idempotency -> route -> estimate -> RESERVE -> execute
 *             -> validate -> SETTLE (success) or RELEASE (anything else)
 *
 * THE INVARIANT THE WHOLE FILE SERVES. A reservation is never left open. Every
 * path out of `execute` — success, provider error, timeout, an exception from
 * code that has nothing to do with AI — settles or releases before it returns
 * or throws. §7.4 guarantee 1 is "no charge for failure", and the way that
 * becomes true in practice is that the failure path is not an afterthought:
 * it is a `finally`.
 *
 * The second invariant is that the provider is called EXACTLY ONCE per
 * accepted request. A duplicate idempotency key never reaches a provider and
 * never touches the wallet; it replays what was recorded.
 */

/** Everything the gateway needs that it does not own. */
export interface AiGatewayOptions {
  readonly prisma: PrismaClient;
  readonly ledger: CreditLedgerService;
  readonly adapters: AdapterRegistry;
  /** Reads the active `ai.*` configuration for this environment. */
  readonly configuration: AiConfigurationSource;
  /** Resolves the credential for a provider. Never returns it to a caller. */
  readonly credentials: ProviderCredentialSource;
  readonly environment: 'DEVELOPMENT' | 'STAGING' | 'PRODUCTION';
  readonly clock?: Clock;
  /** Retry jitter. Injectable so a test is not at the mercy of randomness. */
  readonly random?: () => number;
  /**
   * D-573 — told when platform spend reaches 80% or 100% of a daily or monthly
   * platform ceiling. The caller alerts the owner and makes the alert
   * once-per-period; this process also reports each crossing only once. A
   * failure here never fails or delays the customer's request.
   */
  readonly onPlatformThreshold?: (
    crossings: readonly PlatformThresholdCrossing[],
  ) => Promise<void> | void;
  /**
   * PR A2 (item 12, F-107) — told when a request's actual usage priced above
   * its reservation by more than `ai.budgets.reservationOverrunAlertPercent`.
   * The customer is charged at most the reservation (D-573); this is how the
   * owner learns the platform absorbed the difference. Never fails a request.
   */
  readonly onReservationOverrun?: (overrun: ReservationOverrun) => Promise<void> | void;
}

/** PR A2 (item 12) — one request whose usage outran its reservation. */
export interface ReservationOverrun {
  readonly requestId: string;
  readonly taskKey: string;
  readonly modelKey: string;
  readonly reservedMilli: bigint;
  readonly meteredMilli: bigint;
  /** How far above the reservation, in whole percent, rounded down. */
  readonly overrunPercent: number;
  readonly thresholdPercent: number;
}

/** The active AI configuration, already parsed. */
export interface AiConfiguration {
  readonly providers: readonly AiProviderConfig[];
  readonly models: readonly RegisteredModel[];
  readonly costBases: readonly ModelCostBasis[];
  readonly routingRules: readonly RoutingRule[];
  /**
   * The capability layer beneath the task rules — Phase 10 §7.
   *
   * OPTIONAL so a source written before Phase 10 (a test double, a fixture)
   * still satisfies the interface, and so its absence means exactly what an
   * empty document means: no capability route configured.
   */
  readonly capabilityRouting?: CapabilityRouting;
  readonly creditRules: readonly CreditRule[];
  readonly budgets: AiBudgets;
  /**
   * D-573 — the platform-wide provider-cost ceiling (`ai.budgets.platform`).
   * Optional so a source written before it still satisfies the interface; its
   * absence means no platform ceiling, exactly as nulls in the document do.
   */
  readonly platformBudget?: PlatformBudgetLimits;
  /**
   * D-573 — hosts the owner allows beyond each adapter's official ones
   * (`ai.providers.allowedHosts`). Handed to the adapter, which refuses any
   * other host before a connection is opened.
   */
  readonly allowedHosts?: readonly string[];
  /**
   * PR A2 (item 12, F-107) — `ai.budgets.reservationOverrunAlertPercent`: alert
   * the owner when usage prices this far above the reservation. Null or absent
   * is off.
   */
  readonly reservationOverrunAlertPercent?: number | null;
}

export interface AiProviderConfig {
  readonly key: string;
  /**
   * D-573 — which registered adapter serves this provider record. Defaults to
   * the record's own key, which is what every record written before D-573
   * meant. The gateway, never the app, reads it.
   */
  readonly adapterKey?: string;
  readonly baseUrl: string;
  readonly apiKeySecretRef: string | null;
  readonly status: 'draft' | 'validated' | 'active' | 'disabled';
  readonly timeoutMs: number;
}

export interface AiConfigurationSource {
  load(): Promise<AiConfiguration>;
  /** PR 4 — forget what this process cached, so the next `load` reads the live settings. */
  refresh?(): void;
}

export interface ProviderCredentialSource {
  /** Null when the provider needs no credential (the mock) or has none stored. */
  resolve(secretRef: string | null): Promise<string | null>;
}

export interface AiTextInput {
  readonly kind: 'text';
  readonly prompt: string;
  readonly untrustedContext?: readonly string[];
  /**
   * PR A (smart Copilot, D-605) — the conversation after the instruction, the
   * tools the model may call, and (in the user turns) the images a person sent.
   * Absent for every task that sends one prompt.
   */
  readonly conversation?: readonly ChatTurn[];
  readonly tools?: readonly ToolSpec[];
}

export interface AiImageInput {
  readonly kind: 'image';
  readonly prompt: string;
  readonly count: number;
  /** The size the CALLER wants (a Studio format); the gateway sends what the model accepts. */
  readonly size: string;
  /** PR A (item 6, F-106). Absent: the route's `imageQuality` (medium by default). */
  readonly quality?: ImageQuality;
}

export type AiInput = AiTextInput | AiImageInput;

export interface AiGatewayRequest {
  readonly workspaceId: string;
  readonly userId: string | null;
  readonly taskKey: string;
  /** The workspace's plan, for routing precedence. */
  readonly planKey: string | null;
  /** Makes the whole call replayable. Required — §7.4 guarantee 2. */
  readonly idempotencyKey: string;
  readonly input: AiInput;
  /** Basis points; 10,000 is ×1. Configuration decides it, not this module. */
  readonly creditMultiplierBasisPoints?: number;
  /**
   * PR A (check-up H-3) — THE CALLER'S VERDICT ON THE OUTPUT, BEFORE ANY CHARGE.
   *
   * Called with the provider's output after it answered and BEFORE the
   * reservation is settled. Parse and validate here — the JSON shape, the
   * schema, the "did the edit change anything" rule — and throw
   * `OutputRejectedError` to refuse it. A refused output is released, never
   * charged, and recorded as `OUTPUT_INVALID`, which is re-runnable under the
   * same idempotency key. Any other throw is treated the same way.
   *
   * It must only VALIDATE: no database write, no side effect. The caller
   * persists after `execute` returns SUCCEEDED, in its own short transaction
   * (H-4), so a provider call never holds a tenant transaction open.
   */
  readonly accept?: (output: AiOutput) => void | Promise<void>;
  /**
   * PR A (smart Copilot, D-605) — IS THIS OUTPUT CHARGED?
   *
   * The Copilot's tool loop makes several calls for ONE message and charges
   * the message once: a call that ends in tool calls answers `false` and
   * settles at zero (its provider cost is still recorded), and the call that
   * gives the answer answers `true` and settles at the quoted price. Absent:
   * every successful output is charged, as before.
   */
  readonly chargeWhen?: (output: AiOutput) => boolean;
  /**
   * PR 4 (D-635) — THE PRICE THE PERSON WAS SHOWN, in milli-credits. When the
   * live settings now price this request higher, it is refused before the
   * wallet, the budget or the provider is touched: nobody is charged more than
   * the price they pressed on. A lower price is simply charged.
   */
  readonly agreedPriceMilli?: bigint;
  /** PR A (D-605) — each piece of a text answer as it arrives. In memory only. */
  readonly onDelta?: (text: string) => void;
  /**
   * 2026-11-29 (owner) — a RETRY never repeats text. Called before an
   * attempt (a retry, or the next model) when the attempt before it had
   * already streamed text: what it streamed is to be discarded, because the
   * new attempt streams its answer from the start.
   */
  readonly onDeltaReset?: () => void;
  /**
   * 2026-11-29 (owner) — a text answer the provider stopped at the output
   * limit is accepted (marked `truncated` on the output) and charged
   * normally, instead of failing as OUTPUT_TRUNCATED. Only a text answer with
   * no tool call; the caller decides what to keep of it.
   */
  readonly acceptTruncatedText?: boolean;
  /**
   * PR A (D-605) — THE PERSON PRESSED STOP. Aborts the running attempt; the
   * request ends CANCELLED, its reservation is released and nothing is
   * charged. Never retried, never sent to the next model.
   */
  readonly signal?: AbortSignal;
}

/**
 * The answer to "what would this cost?" — see `AiGateway.quote`.
 *
 * `estimateMilli` is milli-credits, the unit every other credit number in the
 * system uses: integers all the way down, because a float anywhere near money
 * is how rounding becomes revenue.
 */
export interface AiQuote {
  readonly taskKey: string;
  readonly estimateMilli: bigint;
  /** The models that would be attempted, primary first. */
  readonly modelKeys: readonly string[];
  /**
   * PR B (D-594) — TRUE WHEN THE PRICE DOES NOT DEPEND ON THE INPUT: every
   * model in the chain is priced per request. Only then can a price be shown
   * before the input exists (a file not yet read); otherwise the caller shows
   * none rather than a wrong number.
   */
  readonly fixed: boolean;
}

export interface AiGatewayResult {
  readonly requestId: string;
  readonly status: 'SUCCEEDED' | 'FAILED' | 'TIMEOUT' | 'MODERATION_BLOCKED' | 'CANCELLED';
  readonly modelKey: string | null;
  readonly attemptedModelKeys: readonly string[];
  /** Null unless the routing rule opted into persistence, or this run produced it. */
  readonly output: AiOutput | null;
  readonly usage: UsageUnits;
  readonly creditsChargedMilli: bigint;
  readonly providerCostMicroMinor: bigint;
  readonly failureClass: AiFailureClass | null;
  /** Safe to show a customer. Never a raw provider error. */
  readonly failureMessage: string | null;
  /** True when this call returned a previously recorded outcome. */
  readonly replayed: boolean;
  readonly latencyMs: number | null;
}

export type AiOutput =
  | {
      readonly kind: 'text';
      readonly text: string;
      /** PR A (D-605) — the tools the model asked to run. Absent: a final answer. */
      readonly toolCalls?: readonly ToolCallRequest[];
      /** Stopped at the output limit (`acceptTruncatedText` only). */
      readonly truncated?: boolean;
    }
  | {
      readonly kind: 'image';
      readonly imageRefs: readonly string[];
      /**
       * PHASE 8 — the bytes, when the provider returned them inline.
       *
       * IN MEMORY AND NOT PERSISTED. `ai_request` records the REFS, which are
       * opaque and small; the bytes travel to the caller and are forgotten.
       * A generated image becomes an ordinary `Asset` in the one library, and
       * the library is where files live — not here, and not twice.
       */
      readonly images?: readonly GeneratedImage[] | undefined;
    };

/** The outcome of one stuck-request sweep. Mirrors the credit sweeper's shape. */
export interface AiSweepResult {
  /** Requests actually reconciled this pass. */
  readonly swept: number;
  /** Requests that could not be reconciled — a correctness alert, not a stop. */
  readonly failed: readonly string[];
  /** Rows tried, successes and failures together. */
  readonly attempted: number;
  /** True when no untried candidate remained; false when the bound was hit. */
  readonly exhausted: boolean;
}

/**
 * Rows fetched per batch. Small on purpose: a batch of failures is re-fetched
 * with those ids excluded, and a large batch makes that list grow faster than
 * the sweep makes progress.
 */
const AI_SWEEP_BATCH_SIZE = 50;

/** A terminal status that is not a success. */
const FAILED_STATUSES = ['FAILED', 'TIMEOUT', 'MODERATION_BLOCKED'] as const;

function isTerminal(status: string): boolean {
  return status === 'SUCCEEDED' || (FAILED_STATUSES as readonly string[]).includes(status);
}

/**
 * Failure classes where RUNNING IT AGAIN WOULD REACH THE SAME ANSWER.
 *
 * A filtered prompt is filtered every time; a request the provider calls
 * malformed is malformed every time; a context over the model's limit is over
 * it every time. Replaying those is right — the customer gets the verdict
 * immediately instead of paying for the same refusal on a loop.
 *
 * EVERYTHING ELSE IS TRANSIENT and must be allowed to run again: a timeout, a
 * network error, a rate limit, a provider or model that was briefly
 * unavailable, an auth error an operator has since fixed, a quota that resets.
 * `UNKNOWN` is transient by default for the same reason the billing reconciler
 * defaults that way (D-222): misreading a transient failure as terminal is the
 * expensive direction, because it makes a customer's request permanently
 * unfulfillable, while the reverse costs one more provider call.
 */
const DETERMINISTIC_FAILURE_CLASSES: ReadonlySet<string> = new Set([
  'CONTENT_FILTERED',
  'INVALID_REQUEST',
  'CONTEXT_TOO_LONG',
]);

function isDeterministicFailure(row: { status: string; failureClass: string | null }): boolean {
  // MODERATION_BLOCKED is a decision about the input, so it is deterministic
  // whatever class accompanies it.
  if (row.status === 'MODERATION_BLOCKED') return true;
  return row.failureClass !== null && DETERMINISTIC_FAILURE_CLASSES.has(row.failureClass);
}

/** PR 4 — the live price is above the one the person agreed to. Nothing was spent. */
export const PRICE_CHANGED = 'PRICE_CHANGED';

export function priceChanged(priceMilli: bigint): AppError {
  return new AppError('CONFLICT', 'The price of this request has changed.', {
    reason: PRICE_CHANGED,
    priceMilli: priceMilli.toString(),
  });
}

export function isPriceChanged(error: unknown): boolean {
  return (
    error instanceof AppError &&
    (error.publicDetails as { reason?: unknown } | undefined)?.reason === PRICE_CHANGED
  );
}

export class AiGateway {
  readonly #prisma: PrismaClient;
  readonly #ledger: CreditLedgerService;
  readonly #adapters: AdapterRegistry;
  readonly #configuration: AiConfigurationSource;
  readonly #credentials: ProviderCredentialSource;
  readonly #environment: AiGatewayOptions['environment'];
  readonly #clock: Clock;
  readonly #random: () => number;
  readonly #onPlatformThreshold: AiGatewayOptions['onPlatformThreshold'];
  readonly #onReservationOverrun: AiGatewayOptions['onReservationOverrun'];
  /** Crossings this process has already reported, so each is reported once. */
  readonly #reportedCrossings = new Set<string>();

  constructor(options: AiGatewayOptions) {
    this.#prisma = options.prisma;
    this.#ledger = options.ledger;
    this.#adapters = options.adapters;
    this.#configuration = options.configuration;
    this.#credentials = options.credentials;
    this.#environment = options.environment;
    this.#clock = options.clock ?? systemClock;
    this.#random = options.random ?? Math.random;
    this.#onPlatformThreshold = options.onPlatformThreshold;
    this.#onReservationOverrun = options.onReservationOverrun;
  }

  async execute(request: AiGatewayRequest): Promise<AiGatewayResult> {
    validateRequest(request);

    const replay = await this.#replayIfRecorded(request);
    if (replay) return replay;

    const config = await this.#configuration.load();
    const route = resolveRoute(
      { taskKey: request.taskKey, workspaceId: request.workspaceId, planKey: request.planKey },
      config.routingRules,
      config.models,
      config.capabilityRouting ?? NO_CAPABILITY_ROUTING,
    );

    const multiplier = request.creditMultiplierBasisPoints ?? 10_000;
    const worstCase = worstCaseUsage(request, route);

    /*
     * THE PER-REQUEST COST CEILING NARROWS THE CHAIN — §8's first row, "reject
     * before calling the provider".
     *
     * Treated exactly like a disabled model: an over-cap model is dropped from
     * the chain rather than failing the whole request, because the operator's
     * next choice may well be affordable. Only when nothing affordable remains
     * is the request refused — still before the wallet is touched.
     */
    const affordable = route.chain.filter((candidate) => {
      const basis = config.costBases.find((b) => b.modelKey === candidate);
      if (!basis) return true;
      return withinRequestCostCap(
        providerCostMicroMinor(
          worstCase,
          basis,
          imageCostInput(request.input, route, config, candidate),
        ),
        route.maxCostPerRequestMinor,
      );
    });
    if (affordable.length === 0) {
      throw new BudgetExceededError(
        'request_cost',
        'This request would cost more than the configured per-request ceiling.',
        route.maxCostPerRequestMinor,
        0,
      );
    }
    const chain = affordable;

    const modelKey = chain[0];
    /* c8 ignore next -- `affordable` is non-empty here. */
    if (!modelKey) throw new AppError('INTERNAL', 'Routing resolved no model.');

    /*
     * RESERVE FOR THE MOST EXPENSIVE MODEL IN THE CHAIN, not for the primary.
     *
     * One reservation covers the whole attempt sequence, and a fallback model
     * may be priced higher than the model that failed. Sizing the reservation
     * on the primary alone would mean that falling back to a dearer model
     * settles ABOVE its reservation — which `ai_request_charge_within_reservation`
     * refuses outright, turning a successful generation into a 500 and leaving
     * the customer with nothing after we already paid the provider.
     */
    const reservationEstimate = chain.reduce((highest, candidate) => {
      const rule = findCreditRule(
        config.creditRules,
        request.taskKey,
        candidate,
        imageQualityOf(request.input, route),
      );
      const estimate = estimateReservationMilli(rule, worstCase, multiplier);
      return estimate > highest ? estimate : highest;
    }, 0n);
    if (request.agreedPriceMilli !== undefined && reservationEstimate > request.agreedPriceMilli) {
      throw priceChanged(reservationEstimate);
    }

    /*
     * WORKSPACE BUDGETS, BEFORE THE WALLET AND BEFORE THE PROVIDER.
     *
     * A budget enforced after the fact is an invoice, not a budget. Checked
     * against the ESTIMATE rather than the eventual charge: admitting a
     * request because its final cost might land under the line would mean the
     * ceiling only ever binds in hindsight.
     */
    const decision = assessBudget(
      resolveBudget(config.budgets, request.planKey),
      await this.#budgetUsage(request.workspaceId),
      reservationEstimate,
    );
    if (!decision.allowed) throw budgetRefusal(decision, this.#clock.now());

    /*
     * D-573 — THE PROVIDER-COST ESTIMATE, for the platform ceiling. Like the
     * reservation, it is the DEAREST model in the chain at worst-case usage, so
     * a fallback cannot cost the platform more than was admitted. A model with
     * no cost basis estimates zero, which is also what it would settle at.
     */
    const providerCostEstimate = chain.reduce((highest, candidate) => {
      const basis = config.costBases.find((b) => b.modelKey === candidate);
      const estimate = basis
        ? providerCostMicroMinor(
            worstCase,
            basis,
            imageCostInput(request.input, route, config, candidate),
          )
        : 0n;
      return estimate > highest ? estimate : highest;
    }, 0n);

    const aiRequest = await this.#createRequest(
      request,
      route,
      modelKey,
      reservationEstimate,
      providerCostEstimate,
      config.platformBudget,
    );
    if (aiRequest.replayed) return aiRequest.result;

    return this.#runReserved({
      request,
      route,
      chain,
      modelKey,
      multiplier,
      reservationEstimate,
      requestId: aiRequest.id,
      config,
    });
  }

  /**
   * What would this request cost, without doing it?
   *
   * AC-11.1 requires the customer to see the credit cost BEFORE confirming a
   * generation, and a price shown before a purchase has to be the price the
   * purchase will actually reserve. So this does not estimate independently:
   * it runs the SAME route resolution, the same worst-case sizing and the same
   * `estimateReservationMilli` over the same chain that `execute` does, and
   * returns the number `execute` would reserve.
   *
   * WHAT IT DELIBERATELY DOES NOT DO: touch the wallet, write an `AiRequest`,
   * consume an idempotency key, or call a provider. A quote is a read. It also
   * does not check the budget — a customer looking at a price they cannot
   * afford should be told the price and then refused at generation with the
   * budget's own message, rather than shown a blank where the number goes.
   *
   * A routing failure propagates as `RoutingError`, because "we cannot price
   * this" is exactly the configuration problem AC-11.8 wants surfaced rather
   * than papered over with a guess.
   */
  async quote(request: {
    workspaceId: string;
    taskKey: string;
    planKey: string | null;
    input: AiInput;
    creditMultiplierBasisPoints?: number;
    /** PR 4 — read the settings again now, past the process's short cache. */
    fresh?: boolean;
  }): Promise<AiQuote> {
    if (request.fresh) this.#configuration.refresh?.();
    const config = await this.#configuration.load();
    const route = resolveRoute(
      { taskKey: request.taskKey, workspaceId: request.workspaceId, planKey: request.planKey },
      config.routingRules,
      config.models,
      config.capabilityRouting ?? NO_CAPABILITY_ROUTING,
    );

    const multiplier = request.creditMultiplierBasisPoints ?? 10_000;
    const worstCase = worstCaseUsage(
      {
        workspaceId: request.workspaceId,
        userId: null,
        taskKey: request.taskKey,
        planKey: request.planKey,
        idempotencyKey: 'quote',
        input: request.input,
      },
      route,
    );

    let fixed = true;
    const estimateMilli = route.chain.reduce((highest, candidate) => {
      const rule = findCreditRule(
        config.creditRules,
        request.taskKey,
        candidate,
        imageQualityOf(request.input, route),
      );
      if (!isFixedPrice(rule)) fixed = false;
      const estimate = estimateReservationMilli(rule, worstCase, multiplier);
      return estimate > highest ? estimate : highest;
    }, 0n);

    return { taskKey: request.taskKey, estimateMilli, modelKeys: route.chain, fixed };
  }

  // ---------------------------------------------------------------------------
  // Idempotency
  // ---------------------------------------------------------------------------

  /**
   * Return the recorded outcome for a key that has already run to completion.
   *
   * A key whose request is still in flight is NOT replayed here: two callers
   * racing the same key must not both proceed, and the unique index on
   * `idempotencyKey` is what actually stops the second one. This read is the
   * fast path for the common case — a client that lost the response and asked
   * again after the first call finished.
   */
  async #replayIfRecorded(request: AiGatewayRequest): Promise<AiGatewayResult | null> {
    for (let attempt = 0; attempt < 3; attempt += 1) {
      const existing = await this.#prisma.aiRequest.findUnique({
        where: { idempotencyKey: request.idempotencyKey },
      });
      if (!existing) return null;
      this.#assertSameWorkspace(existing.workspaceId, request.workspaceId);
      if (!isTerminal(existing.status)) {
        // Still running. Charging again or calling the provider again would both
        // be wrong, so the caller is told to wait rather than given a half answer.
        throw new AppError(
          'CONFLICT',
          'A request with this idempotency key is still running. Retry once it completes.',
        );
      }
      if (existing.status === 'SUCCEEDED' || isDeterministicFailure(existing)) {
        return toResult(existing, true);
      }

      /*
       * A TRANSIENT FAILURE IS NOT AN ANSWER, SO IT IS NOT REPLAYED.
       *
       * Every terminal status used to be replayed, which meant one provider
       * timeout POISONED THAT IDEMPOTENCY KEY FOR EVER: the customer pressed
       * generate again, the gateway handed back the recorded failure without
       * calling anybody, and the request could never succeed. The Creative
       * Studio hid it by minting a fresh key per click — which is its own
       * defect, since a double click then charged twice — but the underlying
       * rule was wrong for every caller.
       *
       * RE-RUNNING CHARGES ONCE, not twice. A failed request RELEASES its
       * reservation (`#releaseAndRecord`), so nothing was taken for the attempt
       * being superseded and the retry settles on its own merits.
       *
       * THE FAILED ROW IS KEPT AND RENAMED, never deleted. Its cost, its
       * classification and its timing are the record of what happened, and the
       * key is moved aside — suffixed with the row's own id, so the new name
       * cannot collide — purely to free the name for the next attempt. The
       * conditional `updateMany` is what makes two racing retries safe: exactly
       * one moves the row, and the loser re-reads.
       */
      const freed = await this.#prisma.aiRequest.updateMany({
        where: { id: existing.id, idempotencyKey: request.idempotencyKey },
        data: { idempotencyKey: `${request.idempotencyKey}#superseded:${existing.id}` },
      });
      if (freed.count === 1) return null;
    }
    /* c8 ignore next 5 -- three lost races on one key is not a reachable state. */
    throw new AppError(
      'CONFLICT',
      'A request with this idempotency key is being retried. Try again in a moment.',
    );
  }

  /**
   * A cross-workspace replay is refused as NOT FOUND, shaped exactly like a
   * genuine miss. CLAUDE.md §2.1: even the difference between "forbidden" and
   * "not found" tells workspace A that a key exists in workspace B.
   */
  #assertSameWorkspace(recorded: string, asked: string): void {
    if (recorded !== asked) {
      throw new AppError('NOT_FOUND', 'No such request.');
    }
  }

  // ---------------------------------------------------------------------------
  // Reserve
  // ---------------------------------------------------------------------------

  /**
   * Claim the idempotency key, then reserve credits against it.
   *
   * The row is written BEFORE the wallet is touched, and its unique index is
   * what makes the claim atomic: two concurrent callers with one key produce
   * one row, one reservation and one provider call. The loser of that race
   * finds a row that is not yet terminal and is told to retry — not given a
   * second reservation.
   */
  async #createRequest(
    request: AiGatewayRequest,
    route: ResolvedRoute,
    modelKey: string,
    reservationEstimate: bigint,
    providerCostEstimate: bigint,
    platformBudget: PlatformBudgetLimits | undefined,
  ): Promise<{ id: string; replayed: false } | { replayed: true; result: AiGatewayResult }> {
    const now = this.#clock.now();
    const data = {
      workspaceId: request.workspaceId,
      userId: request.userId,
      taskKey: request.taskKey,
      idempotencyKey: request.idempotencyKey,
      routingTaskKey: route.taskKey,
      // Phase 10 — which capability constrained the choice, and which
      // profile ranked it. Null profile means a TASK rule answered.
      routingCapability: route.capability,
      routingProfile: route.profile,
      resolvedModelKey: modelKey,
      attemptedModelKeys: [],
      status: 'PENDING',
      // Metadata only. §11: raw prompt content is never written here.
      inputSummary: summariseInput(request.input),
      creditsReservedMilli: reservationEstimate,
      providerCostEstimateMicroMinor: providerCostEstimate,
      deadlineAt: new Date(now.getTime() + route.timeoutMs),
    } satisfies Prisma.AiRequestUncheckedCreateInput;
    try {
      const created = hasPlatformCeiling(platformBudget)
        ? await this.#admitUnderPlatformCeiling(platformBudget, providerCostEstimate, now, data)
        : await this.#prisma.aiRequest.create({ data, select: { id: true } });
      return { id: created.id, replayed: false };
    } catch (error) {
      if (!isUniqueViolation(error)) throw error;
      // Lost the race for the key. Re-read; either it finished (replay it) or
      // it is still running (the caller waits).
      const replay = await this.#replayIfRecorded(request);
      /* c8 ignore next -- the row exists: the unique violation proves it. */
      if (!replay) throw error;
      return { replayed: true, result: replay };
    }
  }

  /**
   * D-573 — ADMIT UNDER THE PLATFORM CEILING, then write the row, atomically.
   *
   * One transaction holds a platform-wide advisory lock, measures the period's
   * spend, decides, and inserts the row whose estimate the next request will
   * see. Without the lock, twenty requests admitted in the same instant would
   * each measure the same headroom and all fit. The lock is held only for a
   * read and an insert, never across a provider call.
   *
   * A refusal writes nothing, so a refused request counts zero by
   * construction. The owner is told about 80% and 100% after the decision,
   * outside the transaction, and never at the customer's expense.
   */
  async #admitUnderPlatformCeiling(
    limits: PlatformBudgetLimits,
    estimate: bigint,
    now: Date,
    data: Prisma.AiRequestUncheckedCreateInput,
  ): Promise<{ id: string }> {
    const starts = platformPeriodStarts(now);
    const outcome = await this.#prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(${PLATFORM_CEILING_LOCK_KEY}::bigint)`;
      const spend: PlatformSpend = {
        todayMicroMinor: await platformSpendSince(tx, starts.day),
        thisMonthMicroMinor: await platformSpendSince(tx, starts.month),
      };
      const decision = assessPlatformBudget(limits, spend, estimate);
      if (!decision.allowed)
        return { admitted: false as const, spend, breached: decision.breached };
      const created = await tx.aiRequest.create({ data, select: { id: true } });
      return {
        admitted: true as const,
        id: created.id,
        spend: {
          todayMicroMinor: spend.todayMicroMinor + estimate,
          thisMonthMicroMinor: spend.thisMonthMicroMinor + estimate,
        },
        breached: null,
      };
    });

    this.#reportCrossings(
      platformThresholdsReached(limits, outcome.spend, starts, outcome.breached),
    );
    if (!outcome.admitted) {
      /* c8 ignore next -- a refusal always names its period. */
      throw new PlatformAiPausedError(outcome.breached ?? 'day');
    }
    return { id: outcome.id };
  }

  /**
   * PR A2 (item 12, F-107) — usage that priced above its reservation by more
   * than the owner's margin is reported. Fire and forget: the customer's
   * request neither waits for nor fails on it.
   */
  #reportOverrun(
    thresholdPercent: number | null | undefined,
    overrun: Omit<ReservationOverrun, 'overrunPercent' | 'thresholdPercent'>,
  ): void {
    const result = reservationOverrun(thresholdPercent, overrun);
    if (!result || !this.#onReservationOverrun) return;
    try {
      void Promise.resolve(this.#onReservationOverrun(result)).catch(() => undefined);
    } catch {
      // A throwing callback is the caller's bug, never the customer's failure.
    }
  }

  /** Hand new crossings to the owner's alert, once each per process. */
  #reportCrossings(crossings: readonly PlatformThresholdCrossing[]): void {
    if (!this.#onPlatformThreshold) return;
    const fresh = crossings.filter((crossing) => {
      const key = `${crossing.period}:${crossing.periodStart.toISOString()}:${crossing.thresholdPercent}`;
      if (this.#reportedCrossings.has(key)) return false;
      this.#reportedCrossings.add(key);
      return true;
    });
    if (fresh.length === 0) return;
    try {
      void Promise.resolve(this.#onPlatformThreshold(fresh)).catch(() => {
        // An alert that could not be sent must not fail a customer's request;
        // forget the crossings so the next request tries again.
        for (const crossing of fresh) {
          this.#reportedCrossings.delete(
            `${crossing.period}:${crossing.periodStart.toISOString()}:${crossing.thresholdPercent}`,
          );
        }
      });
    } catch {
      /* c8 ignore next -- a synchronous throw from the hook is treated the same way. */
      for (const crossing of fresh) {
        this.#reportedCrossings.delete(
          `${crossing.period}:${crossing.periodStart.toISOString()}:${crossing.thresholdPercent}`,
        );
      }
    }
  }

  // ---------------------------------------------------------------------------
  // Execute, settle, release
  // ---------------------------------------------------------------------------

  async #runReserved(args: {
    request: AiGatewayRequest;
    route: ResolvedRoute;
    chain: readonly string[];
    modelKey: string;
    multiplier: number;
    reservationEstimate: bigint;
    requestId: string;
    config: AiConfiguration;
  }): Promise<AiGatewayResult> {
    const { request, route, modelKey, multiplier, requestId, config } = args;

    let reservationId: string | null = null;
    try {
      const reservation = await this.#ledger.reserve({
        workspaceId: request.workspaceId,
        estimateMilliCredits: args.reservationEstimate,
        // A task key, never request content — the ledger record is not a log of
        // what the customer wrote.
        purpose: request.taskKey,
        idempotencyKey: `ai:${requestId}`,
        ttlSeconds: Math.ceil(route.timeoutMs / 1000) + 60,
      });
      reservationId = reservation.id;

      await this.#prisma.aiRequest.update({
        where: { id: requestId },
        data: { status: 'RESERVED', creditReservationId: reservation.id },
      });
    } catch (error) {
      // The wallet could not cover it, or the reserve failed outright. Nothing
      // was charged and no provider was called; record why and stop.
      await this.#recordFailure(requestId, modelKey, [], failureClassOf(error), error);
      throw error;
    }

    /*
     * INPUT MODERATION, AFTER THE RESERVATION AND BEFORE THE PROVIDER —
     * docs/AI-GATEWAY.md §6 and §10.1.
     *
     * After, because §10.7 requires a blocked request to RELEASE a
     * reservation, and there is nothing to release if none was taken. Before,
     * because the point is to stop the content reaching a provider at all.
     */
    if (route.moderateInput && route.moderationModelKey) {
      const blocked = await this.#moderateInput(request, route, config, requestId);
      if (blocked) {
        await this.#blockForModeration(requestId, reservationId, route.moderationModelKey);
        return this.#recordedResult(requestId);
      }
    }

    return this.#runChain({
      request,
      route,
      chain: args.chain,
      multiplier,
      requestId,
      reservationId,
      reservationEstimate: args.reservationEstimate,
      config,
    });
  }

  /**
   * Walk the model chain, retrying inside each model, under ONE deadline.
   *
   * docs/AI-GATEWAY.md §5.3 and §9. Three rules govern the walk, and each of
   * them exists to stop a specific way of spending a customer's money badly:
   *
   *   - A class is retried on the SAME model only if the taxonomy says it is
   *     transient. Retrying an INVALID_REQUEST burns the deadline to reach the
   *     same answer.
   *   - A class moves to the NEXT model only if it is fallback-eligible. A
   *     different model that did NOT refuse filtered content would be routing
   *     around a moderation decision; an AUTH_ERROR served from a second
   *     provider hides an outage the operator needs to see.
   *   - The total deadline bounds everything. Attempts do not each get a fresh
   *     timeout: a reservation must not be held for maxAttempts x timeoutMs.
   */
  async #runChain(args: {
    request: AiGatewayRequest;
    route: ResolvedRoute;
    chain: readonly string[];
    multiplier: number;
    requestId: string;
    reservationId: string;
    reservationEstimate: bigint;
    config: AiConfiguration;
  }): Promise<AiGatewayResult> {
    const { request, route, chain, multiplier, requestId, reservationId, config } = args;

    const startedAt = this.#clock.now();
    const deadline = startedAt.getTime() + route.timeoutMs;

    await this.#prisma.aiRequest.update({
      where: { id: requestId },
      data: { status: 'RUNNING', startedAt },
    });

    const attempted: string[] = [];
    let retries = 0;
    // Whether the current attempt has streamed any text (see `onDeltaReset`).
    let streamedThisAttempt = false;
    let success: SettleArgs | null = null;
    let lastError: unknown = new AiProviderError(
      'UNKNOWN',
      customerMessageFor('UNKNOWN'),
      'The chain produced no attempt.',
    );
    let lastProviderKey: string | null = null;
    // PR 1 — the limit the last attempt ran under, for the request's log line.
    let lastAttemptMs: number | null = null;

    for (const modelKey of chain) {
      const model = config.models.find((m) => m.key === modelKey);
      /*
       * D-573 — only an ACTIVE provider is called, and through the adapter its
       * record names. A provider the owner has saved but not yet tested and
       * activated, or has switched off, is skipped exactly like a missing one:
       * fallback moves on, and nothing is charged.
       */
      const provider = model
        ? config.providers.find((p) => p.key === model.providerKey && p.status === 'active')
        : undefined;
      const adapter = provider
        ? this.#adapters.get(provider.adapterKey ?? provider.key)
        : undefined;

      if (!model || !provider || !adapter) {
        // An unusable entry is not an outage of the whole chain: try the next
        // model exactly as a MODEL_UNAVAILABLE would.
        attempted.push(modelKey);
        lastError = new AiProviderError(
          'MODEL_UNAVAILABLE',
          AI_NOT_AVAILABLE_MESSAGE,
          `No adapter or provider configuration for model "${modelKey}".`,
        );
        continue;
      }

      lastProviderKey = model.providerKey;
      const creditRule = findCreditRule(
        config.creditRules,
        request.taskKey,
        modelKey,
        imageQualityOf(request.input, route),
      );

      for (let attempt = 1; attempt <= route.retryPolicy.maxAttempts; attempt += 1) {
        const remainingMs = deadline - this.#clock.now().getTime();
        if (remainingMs <= 0) {
          lastError = new AiProviderError(
            'TIMEOUT',
            customerMessageFor('TIMEOUT'),
            'The request deadline passed before this attempt could start.',
          );
          await this.#finishFailed(requestId, reservationId, {
            attempted,
            retries,
            error: lastError,
            startedAt,
            request,
            providerKey: lastProviderKey,
          });
          return this.#recordedResult(requestId);
        }

        attempted.push(modelKey);
        await this.#prisma.aiRequest.update({
          where: { id: requestId },
          data: {
            attemptedModelKeys: [...attempted],
            resolvedModelKey: modelKey,
            retryCount: retries,
          },
        });

        const controller = new AbortController();
        // The deadline is ours, not the provider's. A provider that ignores its
        // own timeout must not be able to hold a reservation open — and the
        // budget is what REMAINS, so retries cannot extend it. D-573: one
        // attempt is also capped by the provider's own `timeoutMs`, so a slow
        // provider leaves time for the next model in the chain.
        // PR 1 (Images) — the task's own attempt limit where it has one (180 s
        // for an image by default), else the provider's (`attempt-policy.ts`).
        const attemptMs = Math.min(remainingMs, attemptTimeoutMsFor(route, provider.timeoutMs));
        lastAttemptMs = attemptMs;
        const timer = setTimeout(() => controller.abort(), attemptMs);
        // PR A (D-605) — Stop aborts this attempt too.
        const stop = () => controller.abort();
        request.signal?.addEventListener('abort', stop, { once: true });
        if (request.signal?.aborted) controller.abort();
        try {
          /*
           * D-573 — THE CREDENTIAL, PER ATTEMPT, IN MEMORY ONLY. Resolved from
           * the vault for this attempt, handed to the adapter in the context,
           * and dropped with it. Never stored on the gateway, never logged,
           * never in an error: a resolve failure is classified, not echoed.
           */
          const ctx: AdapterContext = {
            environment: this.#environment,
            apiKey: await this.#credentials.resolve(provider.apiKeySecretRef),
            baseUrl: provider.baseUrl,
            timeoutMs: attemptMs,
            signal: controller.signal,
            requestId,
            allowedHosts: config.allowedHosts ?? [],
          };

          // A RETRY NEVER REPEATS TEXT: what the attempt before streamed is
          // discarded by the caller before this one streams.
          if (streamedThisAttempt) {
            request.onDeltaReset?.();
            streamedThisAttempt = false;
          }
          const onDelta = request.onDelta;
          const { output, usage } = await this.#invoke(
            adapter,
            model,
            route,
            request.input,
            ctx,
            onDelta
              ? (text: string) => {
                  streamedThisAttempt = true;
                  onDelta(text);
                }
              : undefined,
            request.acceptTruncatedText === true,
          );

          /*
           * H-3 — VALIDATE, THEN SETTLE. The caller parses and checks the
           * output here; a refusal becomes OUTPUT_INVALID, which is neither
           * retried on this model nor sent down the chain, so the request
           * fails, the reservation is RELEASED and nothing is charged.
           */
          if (request.accept) {
            try {
              await request.accept(output);
            } catch (rejection) {
              throw rejectionToProviderError(rejection);
            }
          }

          const basis = config.costBases.find((b) => b.modelKey === modelKey);
          const cost = basis
            ? providerCostMicroMinor(
                usage,
                basis,
                imageCostInput(request.input, route, config, modelKey),
              )
            : 0n;
          /*
           * D-573 — NEVER MORE THAN WAS RESERVED, which is the price quoted.
           *
           * The reservation is sized on an estimate of the prompt's tokens
           * (characters / 4), and a real provider's count can exceed it — Arabic
           * text takes more tokens per character than English. Settling above
           * the reservation is refused by the ledger, which would turn a
           * generation the provider already delivered (and billed) into a
           * customer error. So the charge is capped at the reservation: the
           * customer pays at most what they were quoted, and the provider cost
           * is recorded as it really was.
           */
          const metered =
            request.chargeWhen && !request.chargeWhen(output)
              ? 0n // PR A (D-605): a tool-calling step of a message; the answer is charged.
              : creditsChargedMilli(usage, creditRule, multiplier);
          const charged = metered > args.reservationEstimate ? args.reservationEstimate : metered;
          this.#reportOverrun(config.reservationOverrunAlertPercent, {
            requestId,
            taskKey: request.taskKey,
            modelKey,
            reservedMilli: args.reservationEstimate,
            meteredMilli: metered,
          });

          /*
           * L-13 — THE SETTLE IS NOT A PROVIDER ATTEMPT. It used to run here,
           * inside the provider `try`, so a bookkeeping failure after the
           * wallet had already been charged was handled as a provider failure:
           * the release was a no-op on a settled reservation and the request
           * was recorded FAILED with nothing charged. It now runs after this
           * block, with its own retry and repair path.
           */
          success = {
            requestId,
            reservationId,
            request,
            route,
            model,
            usage,
            output,
            cost,
            charged,
            latencyMs: this.#clock.now().getTime() - startedAt.getTime(),
            attempted: [...attempted],
            retries,
          };
        } catch (error) {
          lastError = error;
          if (request.signal?.aborted) {
            // PR A (D-605) — STOPPED: no retry, no next model, nothing charged.
            clearTimeout(timer);
            request.signal.removeEventListener('abort', stop);
            await this.#finishCancelled(requestId, reservationId, attempted, modelKey);
            return this.#recordedResult(requestId);
          }
          const failureClass = failureClassOf(error);
          const attemptsLeft = attempt < route.retryPolicy.maxAttempts;

          // PR 1 — an image TIMEOUT is never retried (`retriesAfter`).
          if (retriesAfter(failureClass, route.modality) && attemptsLeft) {
            retries += 1;
            const slept = await this.#backoff(route.retryPolicy, attempt, deadline);
            // Backoff that would outrun the deadline is not worth taking: stop
            // rather than sleep through the time the attempt needed.
            if (slept) continue;
          }
          break;
        } finally {
          // Always. A leaked timer keeps the process alive and would abort a
          // controller belonging to a request that already finished.
          clearTimeout(timer);
          request.signal?.removeEventListener('abort', stop);
        }
        if (success) {
          await this.#settleAndRecord(success);
          log.info('ai request succeeded', {
            requestId,
            taskKey: request.taskKey,
            modelKey,
            attempts: attempted.length,
            retries,
            attemptTimeoutMs: attemptMs,
            latencyMs: success.latencyMs,
          });
          return this.#recordedResult(requestId, success.output);
        }
      }

      const failureClass = failureClassOf(lastError);
      // PR 1 — nor sent down the chain (`fallsBackAfter`).
      if (!fallsBackAfter(failureClass, route.modality)) {
        // Deterministic refusals and our own account failures stop here. Trying
        // another model would either fail identically or hide the problem.
        break;
      }
    }

    await this.#finishFailed(requestId, reservationId, {
      attempted,
      retries,
      error: lastError,
      startedAt,
      request,
      providerKey: lastProviderKey,
      attemptTimeoutMs: lastAttemptMs,
    });
    return this.#recordedResult(requestId);
  }

  /**
   * Sleep between attempts. Returns false when the deadline leaves no room.
   *
   * Jitter is real randomness by default because synchronised retries across
   * many workspaces are how a rate-limited provider stays rate-limited. It is
   * injectable so tests are not at the mercy of it.
   */
  async #backoff(
    policy: ResolvedRoute['retryPolicy'],
    attempt: number,
    deadline: number,
  ): Promise<boolean> {
    let delay = 0;
    if (policy.backoff === 'fixed') delay = policy.initialDelayMs;
    if (policy.backoff === 'exponential') delay = policy.initialDelayMs * 2 ** (attempt - 1);
    if (policy.jitter && delay > 0) delay = Math.floor(delay * (0.5 + this.#random() * 0.5));

    const remaining = deadline - this.#clock.now().getTime();
    if (delay >= remaining) return false;
    if (delay > 0) await new Promise((resolve) => setTimeout(resolve, delay));
    return true;
  }

  /** Release the reservation and record the terminal failure. */
  async #finishFailed(
    requestId: string,
    reservationId: string,
    context: {
      attempted: readonly string[];
      retries: number;
      error: unknown;
      startedAt: Date;
      request: AiGatewayRequest;
      providerKey: string | null;
      /** PR 1 — the limit the last attempt ran under (null: none started). */
      attemptTimeoutMs?: number | null;
    },
  ): Promise<void> {
    const modelKey = context.attempted[context.attempted.length - 1] ?? '';
    await this.#releaseAndRecord(
      requestId,
      reservationId,
      modelKey,
      context.attempted,
      context.error,
      context.providerKey
        ? {
            latencyMs: this.#clock.now().getTime() - context.startedAt.getTime(),
            workspaceId: context.request.workspaceId,
            userId: context.request.userId,
            taskKey: context.request.taskKey,
            providerKey: context.providerKey,
          }
        : undefined,
      context.retries,
      context.request.input,
      {
        taskKey: context.request.taskKey,
        attempts: context.attempted.length,
        attemptTimeoutMs: context.attemptTimeoutMs ?? null,
      },
    );
  }

  async #invoke(
    adapter: NonNullable<ReturnType<AdapterRegistry['get']>>,
    model: RegisteredModel,
    route: ResolvedRoute,
    input: AiInput,
    ctx: AdapterContext,
    onDelta?: (text: string) => void,
    acceptTruncated = false,
  ): Promise<{ output: AiOutput; usage: UsageUnits }> {
    try {
      if (input.kind === 'text') {
        /*
         * PR A (D-605) — IMAGES ONLY TO A MODEL THAT READS THEM. A model the
         * catalogue does not declare `supportsVision` is skipped like an
         * unavailable one, so the chain moves to the next; nothing is charged.
         */
        if (hasImages(input.conversation) && model.features?.vision !== true) {
          throw new AiProviderError(
            'MODEL_UNAVAILABLE',
            customerMessageFor('MODEL_UNAVAILABLE'),
            `Model "${model.key}" is not declared to read images.`,
          );
        }
        if (!adapter.generateText) {
          throw new AiProviderError(
            'MODEL_UNAVAILABLE',
            customerMessageFor('MODEL_UNAVAILABLE'),
            `Adapter "${adapter.key}" does not implement text generation.`,
          );
        }
        const result = await adapter.generateText(
          {
            modelKey: model.key,
            prompt: input.prompt,
            maxOutputTokens: route.parameters.maxOutputTokens,
            // NO TEMPERATURE FOR A REQUEST THAT REASONS (owner, 2026-11-12):
            // the provider refuses it (HTTP 400, never retried or fallen back
            // from), which failed every strategy and monthly plan on a
            // reasoning model.
            ...(reasonsWith(model, route.parameters)
              ? {}
              : { temperature: route.parameters.temperature }),
            ...(route.parameters.reasoningEffort
              ? { reasoningEffort: route.parameters.reasoningEffort }
              : {}),
            ...(input.untrustedContext ? { untrustedContext: input.untrustedContext } : {}),
            // The task the ROUTE resolved, so an adapter can vary by it — a
            // response-format hint, a system prompt, a JSON mode. It comes from
            // the resolved route rather than from any request body, so it is
            // always a key from the closed registry.
            taskKey: route.taskKey,
            // D-573 — the caller will parse JSON: ask the provider for it.
            // A conversation answers in prose (and tool calls), never forced JSON:
            // `copilot.chat` was a JSON task for the plan-proposer only.
            ...(wantsJson(route) && !input.conversation ? { outputFormat: 'json' as const } : {}),
            ...(input.conversation ? { conversation: input.conversation } : {}),
            ...(input.tools && input.tools.length > 0 ? { tools: input.tools } : {}),
            ...(onDelta ? { onDelta } : {}),
            ...(acceptTruncated ? { acceptTruncated: true } : {}),
          },
          ctx,
        );
        return {
          output: {
            kind: 'text',
            text: result.text,
            ...(result.truncated ? { truncated: true } : {}),
            ...(result.toolCalls && result.toolCalls.length > 0
              ? { toolCalls: result.toolCalls }
              : {}),
          },
          usage: result.usage,
        };
      }

      if (!adapter.generateImage) {
        throw new AiProviderError(
          'MODEL_UNAVAILABLE',
          customerMessageFor('MODEL_UNAVAILABLE'),
          `Adapter "${adapter.key}" does not implement image generation.`,
        );
      }
      /*
       * PR A (item 6) — THE SIZE THE MODEL ACCEPTS, with the caller's aspect
       * ratio, and the QUALITY (F-106): the caller's, else the route's
       * (medium by default). Nothing is cropped afterwards.
       */
      const result = await adapter.generateImage(
        {
          modelKey: model.key,
          prompt: input.prompt,
          count: input.count,
          size: resolveImageSize(input.size, model.imageSizing ?? DEFAULT_IMAGE_SIZING),
          quality: input.quality ?? route.parameters.imageQuality ?? 'medium',
        },
        ctx,
      );
      return {
        output: {
          kind: 'image',
          imageRefs: result.imageRefs,
          ...(result.images ? { images: result.images } : {}),
        },
        usage: result.usage,
      };
    } catch (error) {
      // Everything a provider throws leaves this method as a classified error.
      // Downstream code decides from the CLASS and never from a provider string.
      if (error instanceof AiProviderError) throw error;
      const failureClass = adapter.classifyError(error);
      // PR A (item 6): the provider's own code and reason travel with the
      // classified error, for the operator's request detail only.
      const carrier = error as { providerCode?: unknown; providerReason?: unknown } | null;
      throw new AiProviderError(
        failureClass,
        customerMessageFor(failureClass),
        error instanceof Error ? error.message : String(error),
        {
          ...(typeof carrier?.providerCode === 'string' ? { code: carrier.providerCode } : {}),
          ...(typeof carrier?.providerReason === 'string'
            ? { reason: carrier.providerReason }
            : {}),
        },
      );
    }
  }

  /**
   * Settle the reservation down to the actual, then record the request and its
   * ledger row in one transaction.
   *
   * Order matters. The wallet moves first because it is the thing that must not
   * be double-applied, and it is idempotent on the reservation. The request row
   * and the immutable ledger row commit together afterwards, so a crash between
   * them cannot leave a SUCCEEDED request with no ledger entry.
   */
  /**
   * L-13 — SETTLE, THEN RECORD, AND NEVER LET THE SECOND UNDO THE FIRST.
   *
   * The wallet settle is idempotent on the reservation. The bookkeeping (the
   * request row and its usage-ledger row) is retried a few times; if it still
   * fails, the error propagates and the request stays RUNNING, where the
   * stuck-request sweep finds it — and `#releaseAndRecord` now sees the
   * reservation already SETTLED and records the success it was, with the
   * amount actually charged, instead of a FAILED request with nothing charged.
   */
  async #settleAndRecord(args: SettleArgs): Promise<void> {
    await this.#ledger.settle(args.reservationId, args.charged, `ai:${args.request.taskKey}`);
    let lastError: unknown;
    for (let attempt = 1; attempt <= SETTLE_BOOKKEEPING_ATTEMPTS; attempt += 1) {
      try {
        await this.#settle(args);
        return;
      } catch (error) {
        lastError = error;
      }
    }
    throw lastError;
  }

  async #settle(args: SettleArgs): Promise<void> {
    await this.#prisma.$transaction(async (tx) => {
      await tx.aiRequest.update({
        where: { id: args.requestId },
        data: {
          status: 'SUCCEEDED',
          completedAt: this.#clock.now(),
          latencyMs: args.latencyMs,
          // Every model tried, in order, including the ones that failed —
          // §5.3 point 4. Fallback is invisible in reporting without it.
          attemptedModelKeys: [...args.attempted],
          resolvedModelKey: args.model.key,
          retryCount: args.retries,
          promptTokens: args.usage.promptTokens ?? null,
          completionTokens: args.usage.completionTokens ?? null,
          imageCount: args.usage.imageCount ?? null,
          durationSeconds: args.usage.durationSeconds ?? null,
          providerCostMicroMinor: args.cost,
          creditsChargedMilli: args.charged,
          // Off unless the operator turned it on for this rule (§11).
          outputPayload: args.route.parameters.persistOutput
            ? (args.output as unknown as Prisma.InputJsonValue)
            : Prisma.DbNull,
        },
      });

      await tx.aiUsageLedger.create({
        data: {
          workspaceId: args.request.workspaceId,
          aiRequestId: args.requestId,
          userId: args.request.userId,
          taskKey: args.request.taskKey,
          providerKey: args.model.providerKey,
          modelKey: args.model.key,
          usageUnits: args.usage as unknown as Prisma.InputJsonValue,
          providerCostMicroMinor: args.cost,
          creditsChargedMilli: args.charged,
          environment: this.#environment,
        },
      });
    });
  }

  /**
   * Release the reservation in full and record the failure.
   *
   * §7.4 guarantee 1. The release runs before the request row is updated so
   * that a crash in between leaves an OPEN reservation the sweeper will find,
   * rather than a FAILED request whose credits are still held with nothing
   * pointing at them.
   */
  async #releaseAndRecord(
    requestId: string,
    reservationId: string | null,
    modelKey: string,
    attempted: readonly string[],
    error: unknown,
    ledgerContext?: {
      latencyMs: number;
      workspaceId: string;
      userId: string | null;
      taskKey: string;
      providerKey: string;
    },
    retries = 0,
    input?: AiInput,
    attemptLog?: AttemptLog,
  ): Promise<void> {
    if (reservationId) {
      /*
       * L-13 — A RESERVATION THAT WAS ALREADY SETTLED IS A SUCCESS WHOSE
       * BOOKKEEPING DID NOT COMMIT, not a failure. Recording it FAILED with
       * nothing charged would contradict the wallet; record what happened.
       */
      const settled = await this.#ledger.reservation(reservationId).catch(() => null);
      if (settled?.status === 'SETTLED') {
        await this.#prisma.aiRequest.update({
          where: { id: requestId },
          data: {
            status: 'SUCCEEDED',
            completedAt: this.#clock.now(),
            creditsChargedMilli: settled.settledMilliCredits ?? 0n,
            attemptedModelKeys: [...attempted],
            resolvedModelKey: modelKey || null,
          },
        });
        return;
      }
      try {
        await this.#ledger.release(reservationId, 'ai:request-failed');
      } catch (releaseError) {
        /*
         * A reservation that is already gone is not a reason to leave the
         * request RUNNING for ever.
         *
         * Nothing in production deletes a reservation row, so this should not
         * happen — but if it does, refusing to record the failure would strand
         * the request in a non-terminal status that only the sweeper looks at,
         * and the sweeper would hand it back unfixable on every pass. The leak
         * metric of §12 would then never return to zero, which is exactly the
         * F-62 starvation shape. Only a genuine miss is tolerated; anything
         * else still propagates.
         */
        if (!(releaseError instanceof AppError) || releaseError.code !== 'NOT_FOUND') {
          throw releaseError;
        }
      }
    }
    await this.#recordFailure(requestId, modelKey, attempted, failureClassOf(error), error, {
      ...(ledgerContext ? { ledgerContext } : {}),
      retries,
      ...(input ? { input } : {}),
      ...(attemptLog ? { attemptLog } : {}),
    });
  }

  async #recordFailure(
    requestId: string,
    modelKey: string,
    attempted: readonly string[],
    failureClass: AiFailureClass,
    error: unknown,
    extra?: {
      ledgerContext?: {
        latencyMs: number;
        workspaceId: string;
        userId: string | null;
        taskKey: string;
        providerKey: string;
      };
      retries?: number;
      input?: AiInput;
      attemptLog?: AttemptLog;
    },
  ): Promise<void> {
    const status = failureClass === 'TIMEOUT' ? 'TIMEOUT' : 'FAILED';
    const context = extra?.ledgerContext;
    const detail = operatorFailureDetail(error, extra?.input);
    // PR A (item 6) — the same operator detail in the log: ids, the class, the
    // provider's code and the redacted reason. Never the prompt or the output.
    log.warn('ai request failed', {
      requestId,
      failureClass,
      providerErrorCode: detail.code,
      failureReason: detail.reason,
      // PR 1 — how many attempts ran, and under what limit each.
      ...(extra?.attemptLog
        ? {
            taskKey: extra.attemptLog.taskKey,
            attempts: extra.attemptLog.attempts,
            retries: extra.retries ?? 0,
            attemptTimeoutMs: extra.attemptLog.attemptTimeoutMs,
          }
        : {}),
    });

    await this.#prisma.$transaction(async (tx) => {
      await tx.aiRequest.update({
        where: { id: requestId },
        data: {
          status,
          failureClass,
          // The CUSTOMER's message. A raw provider error can carry an endpoint,
          // an account id, or an echo of the prompt.
          failureMessage:
            error instanceof AiProviderError && failureClass === 'OUTPUT_INVALID'
              ? error.message
              : customerMessageFor(failureClass),
          // PR A (item 6) — for the OPERATOR only: the provider's code and a
          // short reason, redacted and free of prompt text. Never returned by
          // `toResult`, so never in a customer response.
          providerErrorCode: detail.code,
          failureReason: detail.reason,
          completedAt: this.#clock.now(),
          resolvedModelKey: modelKey,
          attemptedModelKeys: [...attempted],
          retryCount: extra?.retries ?? 0,
          ...(context ? { latencyMs: context.latencyMs } : {}),
          // Explicit, not implied: a failed request charges nothing, and the
          // ai_request_no_charge_unless_succeeded constraint agrees.
          creditsChargedMilli: 0n,
        },
      });

      if (context) {
        // Provider cost on a failed attempt is absorbed, but it is recorded:
        // §5.3 point 5 wants it visible in margin analytics rather than lost.
        await tx.aiUsageLedger.create({
          data: {
            workspaceId: context.workspaceId,
            aiRequestId: requestId,
            userId: context.userId,
            taskKey: context.taskKey,
            providerKey: context.providerKey,
            modelKey,
            usageUnits: {} as Prisma.InputJsonValue,
            providerCostMicroMinor: 0n,
            creditsChargedMilli: 0n,
            environment: this.#environment,
          },
        });
      }
    });

    void error;
  }

  // ---------------------------------------------------------------------------
  // Moderation
  // ---------------------------------------------------------------------------

  /**
   * Ask the configured moderation model whether the input may proceed.
   *
   * FAILS OPEN, DELIBERATELY, AND ONLY HERE. If the moderation model is
   * unreachable the request continues rather than being refused: a moderation
   * outage that silently blocked every customer's work would be a far larger
   * incident than the content it was meant to catch, and the operator sees the
   * outage through the same failure metrics as any other provider call. A
   * moderation model that ANSWERS and says "flagged" always blocks.
   *
   * This is the one place in the gateway where an error is not fatal, which is
   * why it is stated rather than implied.
   */
  async #moderateInput(
    request: AiGatewayRequest,
    route: ResolvedRoute,
    config: AiConfiguration,
    requestId: string,
  ): Promise<boolean> {
    const modelKey = route.moderationModelKey;
    /* c8 ignore next -- the caller checks this before calling. */
    if (!modelKey) return false;

    const model = config.models.find((m) => m.key === modelKey);
    const provider = model ? config.providers.find((p) => p.key === model.providerKey) : undefined;
    const adapter = model ? this.#adapters.get(model.providerKey) : undefined;
    if (!model || !provider || !adapter?.moderate) return false;

    const text =
      request.input.kind === 'text'
        ? [request.input.prompt, ...(request.input.untrustedContext ?? [])].join('\n')
        : request.input.prompt;

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), route.timeoutMs);
    try {
      const result = await adapter.moderate(
        { modelKey, text },
        {
          environment: this.#environment,
          apiKey: await this.#credentials.resolve(provider.apiKeySecretRef),
          baseUrl: provider.baseUrl,
          timeoutMs: route.timeoutMs,
          signal: controller.signal,
          requestId,
        },
      );
      return result.flagged;
    } catch {
      return false;
    } finally {
      clearTimeout(timer);
    }
  }

  /** §10.7: a blocked result is not charged. */
  async #blockForModeration(
    requestId: string,
    reservationId: string,
    moderationModelKey: string,
  ): Promise<void> {
    await this.#ledger.release(reservationId, 'ai:moderation-blocked');
    await this.#prisma.aiRequest.update({
      where: { id: requestId },
      data: {
        status: 'MODERATION_BLOCKED',
        failureClass: 'CONTENT_FILTERED',
        failureMessage: customerMessageFor('CONTENT_FILTERED'),
        completedAt: this.#clock.now(),
        creditsChargedMilli: 0n,
        // Recorded so an operator can see WHICH model made the call. The
        // offending text is the customer's and is not written down.
        attemptedModelKeys: [moderationModelKey],
      },
    });
  }

  // ---------------------------------------------------------------------------
  // Budgets
  // ---------------------------------------------------------------------------

  /**
   * What this workspace has spent and has in flight — §8's "per workspace" row.
   *
   * The ledger is the source, not the wallet: a wallet balance says what is
   * left, while a budget asks what has been SPENT in a window, and those are
   * different questions once grants and top-ups are involved.
   *
   * Both windows are read in one round trip, and concurrency counts requests
   * that have not reached a terminal status — including ones whose process
   * died, which is why the stuck-request sweep has to run: without it, a
   * crashed request would keep counting against a workspace's concurrency
   * forever.
   */
  async #budgetUsage(workspaceId: string): Promise<BudgetUsage> {
    const now = this.#clock.now();
    const startOfDay = new Date(
      Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()),
    );
    const startOfMonth = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));

    const [today, month, concurrent] = await Promise.all([
      this.#prisma.aiUsageLedger.aggregate({
        where: { workspaceId, occurredAt: { gte: startOfDay } },
        _sum: { creditsChargedMilli: true },
      }),
      this.#prisma.aiUsageLedger.aggregate({
        where: { workspaceId, occurredAt: { gte: startOfMonth } },
        _sum: { creditsChargedMilli: true },
      }),
      this.#prisma.aiRequest.count({
        where: { workspaceId, status: { in: ['PENDING', 'RESERVED', 'RUNNING'] } },
      }),
    ]);

    return {
      creditsTodayMilli: today._sum.creditsChargedMilli ?? 0n,
      creditsThisMonthMilli: month._sum.creditsChargedMilli ?? 0n,
      concurrentRequests: concurrent,
    };
  }

  /** The budget position, for Admin and for explaining a refusal. */
  /**
   * 2026-11-29 (owner) — GIVE BACK WHAT A SUCCEEDED REQUEST WAS CHARGED, when
   * its result was then lost (the Copilot's answer was charged, and saving it
   * failed). Bound to the workspace: another workspace's request id refunds
   * nothing. Idempotent (the ledger's refund keys are derived from its charge
   * rows). Returns what this call refunded, in milli-credits.
   */
  async refundCharge(input: {
    readonly workspaceId: string;
    readonly requestId: string;
    readonly reason: string;
  }): Promise<bigint> {
    const request = await this.#prisma.aiRequest.findFirst({
      where: { id: input.requestId, workspaceId: input.workspaceId, status: 'SUCCEEDED' },
      select: { creditReservationId: true, creditsChargedMilli: true },
    });
    if (!request?.creditReservationId || request.creditsChargedMilli <= 0n) return 0n;
    return this.#ledger.refundSettled(request.creditReservationId, input.reason);
  }

  /**
   * PR 4 (D-635) — GIVE BACK A CHARGE, AND SAY HOW MUCH HAS BEEN GIVEN BACK IN
   * ALL. `refundCharge` answers what THIS call moved, which is zero on a repeat;
   * a caller that lost its place between the refund and recording it needs the
   * total, read from the ledger itself.
   */
  async refundInFull(input: {
    readonly workspaceId: string;
    readonly requestId: string;
    readonly reason: string;
  }): Promise<{ readonly refundedMilli: bigint; readonly chargedMilli: bigint }> {
    await this.refundCharge(input);
    const request = await this.#prisma.aiRequest.findFirst({
      where: { id: input.requestId, workspaceId: input.workspaceId },
      select: { creditReservationId: true, creditsChargedMilli: true },
    });
    if (!request?.creditReservationId) return { refundedMilli: 0n, chargedMilli: 0n };
    const given = await this.#prisma.creditTransaction.aggregate({
      where: {
        workspaceId: input.workspaceId,
        reservationId: request.creditReservationId,
        type: 'REFUND',
      },
      _sum: { amountMilliCredits: true },
    });
    return {
      refundedMilli: given._sum.amountMilliCredits ?? 0n,
      chargedMilli: request.creditsChargedMilli,
    };
  }

  async budgetStatus(
    workspaceId: string,
    planKey: string | null,
  ): Promise<{ limits: ReturnType<typeof resolveBudget>; usage: BudgetUsage }> {
    const config = await this.#configuration.load();
    return {
      limits: resolveBudget(config.budgets, planKey),
      usage: await this.#budgetUsage(workspaceId),
    };
  }

  // ---------------------------------------------------------------------------
  // Output retention
  // ---------------------------------------------------------------------------

  /**
   * Clear persisted outputs past their retention window.
   *
   * The approved output-persistence policy (2026-09-13) requires that anything
   * persisted is covered by a defined retention and deletion policy, and that
   * the gateway does not become a permanent content store. `persistOutput`
   * makes an idempotent replay able to return the original result; this is what
   * stops that convenience turning into indefinite storage of customer content.
   *
   * ONLY THE PAYLOAD IS CLEARED. The request row stays, because the same policy
   * requires the operational metadata — usage, cost, credits, idempotency,
   * audit and diagnostics — to be retained. A replay after expiry still returns
   * the recorded accounting and simply carries no output, which is the correct
   * trade: the customer's content is gone, the financial record is not.
   *
   * Retention is per routing rule, so the window is read from the active
   * configuration rather than assumed. A rule that no longer persists output
   * still has its old payloads swept, which is what an operator turning the
   * setting OFF should mean.
   */
  async purgeExpiredOutputs(limit = 500): Promise<number> {
    return purgeExpiredOutputs({
      prisma: this.#prisma,
      configuration: this.#configuration,
      clock: this.#clock,
      limit,
    });
  }

  // ---------------------------------------------------------------------------
  // Stuck-request sweep
  // ---------------------------------------------------------------------------

  /**
   * Reconcile requests still RUNNING past their deadline — docs/AI-GATEWAY.md §6.1.
   *
   * "No reservation can outlive its request." A process that dies mid-call
   * leaves a RUNNING row and an OPEN reservation, and nothing else will ever
   * close either: the credits stay held against a workspace that got nothing.
   *
   * The shape follows F-62's lesson from the reservation sweeper. A bounded
   * query whose failures stay eligible hands the same unfixable rows back
   * every pass and never reaches the fresh ones behind them, so ids that
   * failed THIS sweep are excluded from the next batch, and the result
   * distinguishes "nothing left" from "stopped at the bound with work
   * remaining". Ordering is oldest-deadline-first with an id tie-break, so the
   * sweep is deterministic and the longest-held credits are freed first.
   */
  async sweepStuckRequests(
    limit = 200,
    options: { readonly maxAttempts?: number } = {},
  ): Promise<AiSweepResult> {
    const now = this.#clock.now();
    const maxAttempts = options.maxAttempts ?? Math.max(limit * 4, AI_SWEEP_BATCH_SIZE);

    const failed: string[] = [];
    let swept = 0;
    let attempted = 0;
    let exhausted = false;

    while (swept < limit && attempted < maxAttempts) {
      const batch = await this.#prisma.aiRequest.findMany({
        where: {
          status: { in: ['PENDING', 'RESERVED', 'RUNNING'] },
          deadlineAt: { lt: now },
          ...(failed.length > 0 ? { id: { notIn: failed } } : {}),
        },
        select: {
          id: true,
          creditReservationId: true,
          resolvedModelKey: true,
          attemptedModelKeys: true,
        },
        orderBy: [{ deadlineAt: 'asc' }, { id: 'asc' }],
        take: Math.min(AI_SWEEP_BATCH_SIZE, maxAttempts - attempted),
      });

      if (batch.length === 0) {
        exhausted = true;
        break;
      }

      for (const row of batch) {
        if (swept >= limit || attempted >= maxAttempts) break;
        attempted += 1;
        try {
          await this.#releaseAndRecord(
            row.id,
            row.creditReservationId,
            row.resolvedModelKey ?? '',
            row.attemptedModelKeys,
            new AiProviderError(
              'TIMEOUT',
              customerMessageFor('TIMEOUT'),
              'Swept: the request passed its deadline while still running.',
            ),
          );
          swept += 1;
        } catch {
          // A non-empty `failed` list is a correctness alert about the ledger,
          // never a reason for the sweep to stop.
          failed.push(row.id);
        }
      }
    }

    return { swept, failed, attempted, exhausted };
  }

  /** Read back what was recorded, so the caller and the database cannot disagree. */
  /**
   * PR A (D-605) — THE PERSON STOPPED THE ANSWER. The reservation is released
   * in full and the request ends CANCELLED with nothing charged — the status
   * `ai_request` has carried for exactly this since PR B, and the one
   * `ai_request_no_charge_unless_succeeded` keeps at zero.
   */
  async #finishCancelled(
    requestId: string,
    reservationId: string,
    attempted: readonly string[],
    modelKey: string,
  ): Promise<void> {
    try {
      await this.#ledger.release(reservationId, 'ai:request-cancelled');
    } catch (releaseError) {
      if (!(releaseError instanceof AppError) || releaseError.code !== 'NOT_FOUND') {
        throw releaseError;
      }
    }
    await this.#prisma.aiRequest.update({
      where: { id: requestId },
      data: {
        status: 'CANCELLED',
        completedAt: this.#clock.now(),
        attemptedModelKeys: [...attempted],
        resolvedModelKey: modelKey,
        creditsChargedMilli: 0n,
      },
    });
    log.info('ai request cancelled', { requestId, attempts: attempted.length });
  }

  async #recordedResult(requestId: string, output?: AiOutput): Promise<AiGatewayResult> {
    const row = await this.#prisma.aiRequest.findUniqueOrThrow({ where: { id: requestId } });
    const result = toResult(row, false);
    return output ? { ...result, output } : result;
  }
}

// -----------------------------------------------------------------------------
// Helpers
// -----------------------------------------------------------------------------

function validateRequest(request: AiGatewayRequest): void {
  if (!request.idempotencyKey.trim()) {
    // Without one, a client that retries after a timeout is charged twice.
    throw new AppError('VALIDATION_FAILED', 'An idempotency key is required.');
  }
  if (request.input.kind === 'text' && !request.input.prompt.trim()) {
    throw new AppError('VALIDATION_FAILED', 'A prompt is required.');
  }
  if (request.input.kind === 'image' && request.input.count < 1) {
    throw new AppError('VALIDATION_FAILED', 'At least one image must be requested.');
  }
  if (
    request.creditMultiplierBasisPoints !== undefined &&
    request.creditMultiplierBasisPoints < 0
  ) {
    throw new AppError('VALIDATION_FAILED', 'A credit multiplier cannot be negative.');
  }
}

/**
 * The worst case the route permits — §7.3 Reserve.
 *
 * The prompt is known; the output is not, so the full `maxOutputTokens` the
 * rule allows is assumed. Estimating tightly is the dangerous direction: a
 * response longer than predicted would settle above its reservation, and
 * `ai_request_charge_within_reservation` refuses that outright.
 */
function worstCaseUsage(request: AiGatewayRequest, route: ResolvedRoute): UsageUnits {
  if (request.input.kind === 'image') {
    return { imageCount: request.input.count };
  }
  const turns = request.input.conversation ?? [];
  return {
    promptTokens:
      estimatePromptTokens([
        request.input.prompt,
        ...(request.input.untrustedContext ?? []),
        ...turns.map((turn) => turn.text),
        ...turns.flatMap((turn) =>
          turn.role === 'assistant' ? (turn.toolCalls ?? []).map((call) => call.arguments) : [],
        ),
        ...(request.input.tools ?? []).map((tool) => JSON.stringify(tool)),
      ]) +
      // An image is priced by the provider in patches, not characters: a
      // generous fixed allowance per image keeps the reservation above it.
      imagesIn(turns) * IMAGE_INPUT_TOKEN_ALLOWANCE,
    completionTokens: route.parameters.maxOutputTokens,
  };
}

/**
 * PR A (D-605) — input tokens assumed per chat image when sizing a
 * reservation: a 2048×2048 image is 4,096 patches × 1.2 at the most common
 * multiplier. Above what one image costs, never below.
 */
const IMAGE_INPUT_TOKEN_ALLOWANCE = 5_000;

function imagesIn(turns: readonly ChatTurn[]): number {
  return turns.reduce((n, turn) => n + (turn.role === 'user' ? (turn.images?.length ?? 0) : 0), 0);
}

function hasImages(turns: readonly ChatTurn[] | undefined): boolean {
  return turns !== undefined && imagesIn(turns) > 0;
}

/**
 * PR A2 (item 12, F-107) — HOW MANY TOKENS A PROMPT IS, BY SCRIPT.
 *
 * "Characters ÷ 4" is a fair estimate for English and an under-estimate for
 * Arabic, which takes more tokens per character, so an Arabic request reserved
 * less than it used and the platform absorbed the difference (D-573). Each
 * character now counts by its script: Arabic at 2 characters a token, CJK and
 * other scripts that encode a character per token at 1, everything else at 4.
 * Estimating HIGH is the safe direction: the charge is the metered usage, at
 * most the reservation, so a generous reservation never overcharges.
 */
export function estimatePromptTokens(parts: readonly string[]): number {
  let quarterTokens = 0;
  for (const part of parts) {
    for (const char of part) {
      const code = char.codePointAt(0) ?? 0;
      quarterTokens += isArabicScript(code) ? 2 : isDenseScript(code) ? 4 : 1;
    }
  }
  return Math.ceil(quarterTokens / 4);
}

function isArabicScript(code: number): boolean {
  return (
    (code >= 0x0600 && code <= 0x06ff) ||
    (code >= 0x0750 && code <= 0x077f) ||
    (code >= 0x08a0 && code <= 0x08ff) ||
    (code >= 0xfb50 && code <= 0xfdff) ||
    (code >= 0xfe70 && code <= 0xfeff)
  );
}

/** CJK, Hangul, Thai and emoji: roughly a token (or more) per character. */
function isDenseScript(code: number): boolean {
  return (
    (code >= 0x0e00 && code <= 0x0e7f) ||
    (code >= 0x1100 && code <= 0x11ff) ||
    (code >= 0x3000 && code <= 0x9fff) ||
    (code >= 0xac00 && code <= 0xd7af) ||
    code >= 0x1f000
  );
}

/**
 * PR A2 (item 12) — the overrun to report, or null: off when no threshold is
 * set, and nothing to say while usage stayed within reservation + threshold.
 */
export function reservationOverrun(
  thresholdPercent: number | null | undefined,
  overrun: Omit<ReservationOverrun, 'overrunPercent' | 'thresholdPercent'>,
): ReservationOverrun | null {
  if (thresholdPercent === null || thresholdPercent === undefined) return null;
  if (overrun.reservedMilli <= 0n || overrun.meteredMilli <= overrun.reservedMilli) return null;
  const overrunPercent = Number(
    ((overrun.meteredMilli - overrun.reservedMilli) * 100n) / overrun.reservedMilli,
  );
  if (overrunPercent <= thresholdPercent) return null;
  return { ...overrun, overrunPercent, thresholdPercent };
}

/** Audit-safe metadata. Never the prompt itself — §11. */
function summariseInput(input: AiInput): Prisma.InputJsonValue {
  if (input.kind === 'image') {
    // The size ASKED for and the quality: metadata, never the prompt (§11).
    return { kind: 'image', count: input.count, size: input.size, quality: input.quality ?? null };
  }
  return {
    kind: 'text',
    promptChars: input.prompt.length,
    contextParts: (input.untrustedContext ?? []).length,
  };
}

/** H-3 — a caller's refusal, as the classified error the chain already handles. */
function rejectionToProviderError(rejection: unknown): AiProviderError {
  if (rejection instanceof OutputRejectedError) {
    return new AiProviderError(
      'OUTPUT_INVALID',
      rejection.customerMessage ?? customerMessageFor('OUTPUT_INVALID'),
      rejection.reason,
      { code: 'output_rejected', reason: rejection.reason },
    );
  }
  const name = rejection instanceof Error ? rejection.name : 'unknown';
  return new AiProviderError(
    'OUTPUT_INVALID',
    customerMessageFor('OUTPUT_INVALID'),
    `The caller's validation threw ${name}.`,
    { code: 'output_rejected', reason: `The caller's validation threw ${name}.` },
  );
}

const PROVIDER_CODE_SHAPE = /^[A-Za-z0-9_.:-]{1,64}$/;
const FAILURE_REASON_MAX = 200;
/** A run of this many characters shared with the prompt counts as quoting it. */
const PROMPT_QUOTE_WINDOW = 16;

/**
 * PR A (item 6) — THE OPERATOR'S DETAIL FOR A FAILED REQUEST: the provider's
 * error code and a short reason.
 *
 * The code must match the column's CHECK or it is dropped. The reason is
 * passed through the shared redaction (keys, tokens, credentialed URLs), its
 * whitespace collapsed and its length capped; and if it repeats any run of
 * the request's prompt or context — a provider error that echoes the input —
 * it is withheld entirely, because "no prompt text" is not a promise that
 * survives partial trimming.
 */
export function operatorFailureDetail(
  error: unknown,
  input?: AiInput,
): { code: string | null; reason: string | null } {
  const carrier = error as { providerCode?: unknown; providerReason?: unknown } | null;
  const rawCode = typeof carrier?.providerCode === 'string' ? carrier.providerCode : null;
  const code = rawCode && PROVIDER_CODE_SHAPE.test(rawCode) ? rawCode : null;
  const rawReason = typeof carrier?.providerReason === 'string' ? carrier.providerReason : null;
  return { code, reason: rawReason === null ? null : operatorFailureReason(rawReason, input) };
}

export function operatorFailureReason(reason: string, input?: AiInput): string | null {
  const cleaned = String(redact(reason)).replace(/\s+/g, ' ').trim();
  if (cleaned === '') return null;
  const capped =
    cleaned.length > FAILURE_REASON_MAX ? `${cleaned.slice(0, FAILURE_REASON_MAX - 1)}…` : cleaned;
  if (input && quotesInput(capped, input))
    return 'The provider’s message quoted the request; withheld.';
  return capped;
}

function quotesInput(reason: string, input: AiInput): boolean {
  const sources = [
    input.prompt,
    ...(input.kind === 'text' ? (input.untrustedContext ?? []) : []),
  ].map((text) => text.replace(/\s+/g, ' '));
  if (reason.length < PROMPT_QUOTE_WINDOW)
    return sources.some((text) => text.includes(reason) && reason.length > 8);
  for (let start = 0; start + PROMPT_QUOTE_WINDOW <= reason.length; start += 1) {
    const window = reason.slice(start, start + PROMPT_QUOTE_WINDOW);
    if (sources.some((text) => text.includes(window))) return true;
  }
  return false;
}

/** L-13 — how many times the success bookkeeping is tried before the sweep takes over. */
const SETTLE_BOOKKEEPING_ATTEMPTS = 3;

/** PR 1 — what the request's log line says about its attempts. */
interface AttemptLog {
  readonly taskKey: string;
  readonly attempts: number;
  readonly attemptTimeoutMs: number | null;
}

interface SettleArgs {
  readonly requestId: string;
  readonly reservationId: string;
  readonly request: AiGatewayRequest;
  readonly route: ResolvedRoute;
  readonly model: RegisteredModel;
  readonly usage: UsageUnits;
  readonly output: AiOutput;
  readonly cost: bigint;
  readonly charged: bigint;
  readonly latencyMs: number;
  readonly attempted: readonly string[];
  readonly retries: number;
}

/** PR A2 (F-115) — the quality and the pixels an image's provider cost scales by. */
function imageCostInput(
  input: AiInput,
  route: ResolvedRoute,
  config: AiConfiguration,
  modelKey: string,
): { quality: ImageQuality; pixels: number } | undefined {
  if (input.kind !== 'image') return undefined;
  const model = config.models.find((candidate) => candidate.key === modelKey);
  const sent = parseImageSize(
    resolveImageSize(input.size, model?.imageSizing ?? DEFAULT_IMAGE_SIZING),
  );
  if (!sent) return undefined;
  return { quality: imageQualityOf(input, route) ?? 'medium', pixels: sent.width * sent.height };
}

/** PR A (item 6) — the quality an image request is priced and sent at. */
function imageQualityOf(input: AiInput, route: ResolvedRoute): ImageQuality | undefined {
  if (input.kind !== 'image') return undefined;
  return input.quality ?? route.parameters.imageQuality ?? 'medium';
}

function failureClassOf(error: unknown): AiFailureClass {
  if (error instanceof AiProviderError) return error.failureClass;
  if (error instanceof AppError && error.code === 'INSUFFICIENT_CREDITS') return 'QUOTA_EXCEEDED';
  return 'UNKNOWN';
}

function isUniqueViolation(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    (error as { code?: unknown }).code === 'P2002'
  );
}

interface AiRequestRow {
  id: string;
  status: string;
  resolvedModelKey: string | null;
  attemptedModelKeys: string[];
  outputPayload: Prisma.JsonValue;
  promptTokens: number | null;
  completionTokens: number | null;
  imageCount: number | null;
  durationSeconds: number | null;
  creditsChargedMilli: bigint;
  providerCostMicroMinor: bigint;
  failureClass: string | null;
  failureMessage: string | null;
  latencyMs: number | null;
}

function toResult(row: AiRequestRow, replayed: boolean): AiGatewayResult {
  const usage: UsageUnits = {
    ...(row.promptTokens !== null ? { promptTokens: row.promptTokens } : {}),
    ...(row.completionTokens !== null ? { completionTokens: row.completionTokens } : {}),
    ...(row.imageCount !== null ? { imageCount: row.imageCount } : {}),
    ...(row.durationSeconds !== null ? { durationSeconds: row.durationSeconds } : {}),
  };

  return {
    requestId: row.id,
    status: row.status as AiGatewayResult['status'],
    modelKey: row.resolvedModelKey,
    attemptedModelKeys: row.attemptedModelKeys,
    output: (row.outputPayload as AiOutput | null) ?? null,
    usage,
    creditsChargedMilli: row.creditsChargedMilli,
    providerCostMicroMinor: row.providerCostMicroMinor,
    failureClass: row.failureClass as AiFailureClass | null,
    failureMessage: row.failureMessage,
    replayed,
    latencyMs: row.latencyMs,
  };
}

/**
 * Clear AI output payloads past their configured retention window — D-78.
 *
 * A FUNCTION BECAUSE OF WHO CALLS IT. The maintenance sweep needs a database
 * handle, the routing configuration and a clock. Reaching this through the full
 * gateway would have meant constructing one with a fabricated ledger and an
 * empty adapter map — collaborators the purge never touches, until the day
 * someone adds a line that does. This way the sweep is handed exactly what the
 * purge needs and has no ability to reserve, call a provider or settle a
 * credit.
 *
 * CONTENT ONLY. The payload is nulled; the `ai_request` row, its usage, its
 * credit settlement and its correlation ids all stay. D-78 retains operational
 * metadata and drops content, and deleting the row would take the accounting
 * with it.
 *
 * ONE WINDOW PER TASK, THE SHORTEST WINS. Two routing rules can select the same
 * task in different scopes; honouring the tightest is the conservative reading,
 * and the one a privacy commitment should take.
 */
export async function purgeExpiredOutputs(input: {
  prisma: PrismaClient;
  configuration: AiConfigurationSource;
  clock: Clock;
  limit?: number;
}): Promise<number> {
  const limit = input.limit ?? 500;
  const config = await input.configuration.load();
  const now = input.clock.now();

  const windowByTask = new Map<string, number>();
  for (const rule of config.routingRules) {
    const days = rule.parameters.outputRetentionDays;
    if (days === null || days === undefined) continue;
    const existing = windowByTask.get(rule.taskKey);
    if (existing === undefined || days < existing) windowByTask.set(rule.taskKey, days);
  }

  let purged = 0;
  // Sorted, so a bounded pass processes the same tasks in the same order every
  // time rather than in whatever order the rules happened to be written in.
  for (const taskKey of [...windowByTask.keys()].sort()) {
    if (purged >= limit) break;
    const days = windowByTask.get(taskKey)!;
    const cutoff = new Date(now.getTime() - days * 24 * 60 * 60 * 1000);
    const expired = await input.prisma.aiRequest.findMany({
      where: {
        taskKey,
        outputPayload: { not: Prisma.DbNull },
        completedAt: { lt: cutoff },
      },
      select: { id: true },
      // Oldest first, with an id tie-break: deterministic, and the content that
      // has been held longest goes first.
      orderBy: [{ completedAt: 'asc' }, { id: 'asc' }],
      take: limit - purged,
    });
    if (expired.length === 0) continue;

    const result = await input.prisma.aiRequest.updateMany({
      where: { id: { in: expired.map((row) => row.id) } },
      data: { outputPayload: Prisma.DbNull },
    });
    purged += result.count;
  }

  return purged;
}

/**
 * D-573 — one advisory-lock key for the platform ceiling, derived from a
 * namespace the way the calendar capacity lock derives its keys.
 */
const PLATFORM_CEILING_LOCK_KEY: bigint = createHash('sha256')
  .update('brandspace:ai-platform-ceiling:v1')
  .digest()
  .readBigInt64BE(0);

/** Is any platform ceiling configured at all? Without one, no lock is taken. */
function hasPlatformCeiling(
  limits: PlatformBudgetLimits | undefined,
): limits is PlatformBudgetLimits {
  return (
    limits !== undefined &&
    (limits.providerCostPerDayMicroMinor !== null || limits.providerCostPerMonthMicroMinor !== null)
  );
}

/** Statuses whose provider cost is not yet known: they count at their estimate. */
const IN_FLIGHT_STATUSES = ['PENDING', 'RESERVED', 'RUNNING'] as const;

/**
 * The platform's provider spend since `since` — docs/AI-GATEWAY.md, D-573:
 * actual cost of SUCCEEDED requests plus the estimate of in-flight ones.
 * FAILED, TIMEOUT, MODERATION_BLOCKED and CANCELLED count zero, and so does a
 * request on the customer's own key (BYOK), which BrandSpace is not invoiced for.
 */
/**
 * The platform's provider spend for the UTC day and month containing `now`,
 * by the same sum the ceiling admits against. The Control Center reads it for
 * its notice; it takes no lock, so it is a reading, not an admission.
 */
export async function measurePlatformSpend(
  prisma: Pick<PrismaClient, 'aiRequest'>,
  now: Date,
): Promise<PlatformSpend> {
  const starts = platformPeriodStarts(now);
  const client = prisma as unknown as Prisma.TransactionClient;
  return {
    todayMicroMinor: await platformSpendSince(client, starts.day),
    thisMonthMicroMinor: await platformSpendSince(client, starts.month),
  };
}

async function platformSpendSince(tx: Prisma.TransactionClient, since: Date): Promise<bigint> {
  const rows = await tx.aiRequest.groupBy({
    by: ['status'],
    where: { createdAt: { gte: since }, byok: false },
    _sum: { providerCostMicroMinor: true, providerCostEstimateMicroMinor: true },
  });
  let total = 0n;
  for (const row of rows) {
    if (row.status === 'SUCCEEDED') total += row._sum.providerCostMicroMinor ?? 0n;
    if ((IN_FLIGHT_STATUSES as readonly string[]).includes(row.status)) {
      total += row._sum.providerCostEstimateMicroMinor ?? 0n;
    }
  }
  return total;
}

/**
 * D-573 — does the caller parse this task's answer as JSON? The tasks whose
 * parsers expect a JSON object, and any capability that requires structured
 * output. Decided from the resolved route, never from a request body.
 */
function wantsJson(route: ResolvedRoute): boolean {
  return (
    JSON_OUTPUT_TASKS.has(route.taskKey) ||
    findAiCapability(route.capability)?.requires.structuredOutput === true
  );
}
