import { z } from 'zod';
import { BRAND_BRAIN_QUESTIONS } from './brand-brain-questions';
import {
  ABSOLUTE_MAX_PASSWORD_LENGTH,
  ABSOLUTE_MIN_PASSWORD_LENGTH,
  BUNDLED_FONTS,
  BUNDLED_FONT_KEYS,
  colourBalanceSchema,
  imageLayoutsSchema,
  photoStylesSchema,
  contrastIssues,
  themeDocumentSchema,
} from '@brandspace/shared';

/**
 * Configuration domains and their schemas.
 *
 * CLAUDE.md §2.2: providers, models, routing, plans, prices, limits, credit
 * costs, feature availability, templates and website content are CONFIGURATION,
 * never code. Each domain below is a schema-backed document the Platform Owner
 * edits in the Control Center.
 *
 * The defaults here are BOOTSTRAP values for local development only. They are
 * deliberately empty or clearly-marked placeholders: inventing prices, provider
 * names or credit costs would be putting business decisions in code, which is
 * exactly what this service exists to prevent. Real values are entered by the
 * owner, and the ones still awaiting a decision are recorded in
 * docs/DECISIONS.md.
 */

const localizedText = z.object({ ar: z.string(), en: z.string() });

// --- AI ---------------------------------------------------------------------
const aiProvidersSchema = z.object({
  providers: z
    .array(
      z.object({
        key: z.string().min(1),
        /**
         * D-573 — WHICH ADAPTER SERVES THIS RECORD, by the adapter's own key
         * (the gateway's registry). Absent: the record's `key`, as before. Two
         * records — a staging account and a second one — can then share one
         * adapter, and nothing anywhere branches on a vendor's name.
         */
        adapter: z.string().min(1).optional(),
        name: z.string().min(1),
        /**
         * D-573 — https only, never an IP literal or a private name, and the
         * host must be the adapter's official one or on `allowedHosts` below
         * (validation.ts). At call time the host is resolved and the connection
         * goes to the address that was checked (`ai-gateway/src/egress.ts`).
         */
        baseUrl: z.string().url(),
        /** Reference into the Secret Service. NEVER a key value. */
        apiKeySecretRef: z.string().min(1).nullable(),
        status: z.enum(['draft', 'validated', 'active', 'disabled']),
        timeoutMs: z.number().int().positive().max(600_000),
        maxConcurrency: z.number().int().positive().max(1000),

        /*
         * D-13 ELIGIBILITY GATES (approved 2026-09-13).
         *
         * The owner approved the provider ARCHITECTURE — one primary plus one
         * fallback per modality — and deferred vendor selection until each of
         * these is confirmed. They are recorded per provider so the decision is
         * evidenced by configuration rather than by somebody's memory, and
         * `validateConfiguration` refuses to activate a provider that has not
         * cleared them.
         */

        /** Confirmed: this provider does not train on our customers' data. */
        noTrainingGuarantee: z.boolean(),
        /**
         * The provider's retention terms, as verified in the privacy review.
         *
         * `unverified` is the honest default for a provider nobody has reviewed
         * yet, and an active provider may not sit in it. `zero_retention` and
         * `limited_retention` are the two D-13 accepts ("zero-retention or an
         * acceptable equivalent"); `retains_data` records a provider that was
         * reviewed and failed, so the finding is not lost.
         */
        dataRetentionPolicy: z
          .enum(['unverified', 'zero_retention', 'limited_retention', 'retains_data'])
          .default('unverified'),
        /**
         * Where the privacy and data-processing review is written down (a DPA
         * reference, a ticket, a document id). Free text, never a credential.
         */
        privacyReviewRef: z.string().nullable().default(null),
      }),
    )
    .prefault([]),
  /**
   * D-573 — THE OWNER'S ALLOW-LIST of AI provider hosts beyond each adapter's
   * official one (a regional endpoint, a proxy the owner runs). Exact host
   * names, lower case; no wildcards, no IP addresses.
   */
  allowedHosts: z
    .array(
      z
        .string()
        .min(1)
        .max(253)
        .regex(/^[a-z0-9.-]+$/),
    )
    .prefault([]),
});

/**
 * The unit a provider prices by — docs/AI-GATEWAY.md §4.
 *
 * Shared with `ai.credit-rules` so a model's cost basis and the credit rule
 * that prices it are expressed in the same currency of measurement.
 */
const aiBillingUnit = z.enum(['1k_tokens', 'image', 'second', 'character', 'request']);

/**
 * The AI capability vocabulary, as configuration sees it.
 *
 * DELIBERATELY A COPY. `@brandspace/ai-gateway` owns the definitions — which
 * modality each capability executes as, and which model features it requires —
 * and this package may not import it: the dependency runs the other way
 * (`ai-gateway` reads configuration, not the reverse). The modality enum a few
 * lines below is duplicated for exactly the same reason and has been since
 * Phase 4.
 *
 * WHAT KEEPS THE TWO HONEST is not this comment: `tests/unit/ai-capabilities.test.ts`
 * asserts the two lists are identical, so adding a capability in one place and
 * not the other fails the build rather than silently making a capability
 * unconfigurable.
 */
/**
 * What each capability REQUIRES of a model, as configuration sees it.
 *
 * The same deliberate copy as the key list below, and for the same reason: the
 * activation check has to be able to refuse a route whose model does not
 * declare what the capability needs, and it cannot ask `@brandspace/ai-gateway`.
 * `tests/unit/ai-capabilities.test.ts` asserts this table matches the one that
 * owns it, field for field.
 *
 * `executionModality` is the model modality the capability runs on;
 * `requires` names the feature flags that must be true on the model.
 */
export const AI_CAPABILITY_REQUIREMENTS: Record<
  string,
  { readonly executionModality: string; readonly requires: readonly string[] }
> = {
  TEXT_LIGHT: { executionModality: 'text', requires: [] },
  CONTENT_STANDARD: { executionModality: 'text', requires: [] },
  REASONING_COMPLEX: { executionModality: 'text', requires: ['supportsStructuredOutput'] },
  IMAGE_GENERATION: { executionModality: 'image', requires: [] },
  VISION_ANALYSIS: { executionModality: 'text', requires: ['supportsVision'] },
  EMBEDDINGS: { executionModality: 'embedding', requires: ['supportsEmbeddings'] },
  SPEECH_TO_TEXT: { executionModality: 'voice', requires: ['supportsAudioInput'] },
  TEXT_TO_SPEECH: { executionModality: 'voice', requires: ['supportsAudioOutput'] },
  VIDEO_GENERATION: { executionModality: 'video', requires: [] },
  MODERATION: { executionModality: 'moderation', requires: [] },
};

const aiCapabilityKey = z.enum([
  'TEXT_LIGHT',
  'CONTENT_STANDARD',
  'REASONING_COMPLEX',
  'IMAGE_GENERATION',
  'VISION_ANALYSIS',
  'EMBEDDINGS',
  'SPEECH_TO_TEXT',
  'TEXT_TO_SPEECH',
  'VIDEO_GENERATION',
  'MODERATION',
]);

/**
 * A reasoning effort, as the provider names it (owner, 2026-11-12). `none`
 * means the model does not reason, and only then does it take a temperature.
 */
export const aiReasoningEffort = z.enum([
  'none',
  'minimal',
  'low',
  'medium',
  'high',
  'xhigh',
  'max',
]);

const aiModelsSchema = z.object({
  models: z
    .array(
      z.object({
        key: z.string().min(1),
        providerKey: z.string().min(1),
        displayName: z.string().min(1),
        modality: z.enum(['text', 'image', 'video', 'voice', 'embedding', 'moderation']),
        qualityTier: z.enum(['fast', 'balanced', 'premium']),
        status: z.enum(['available', 'beta', 'deprecated', 'disabled']),
        /** Kill switch — a disabled model is unusable by routing immediately. */
        disableSwitch: z.boolean().default(false),

        /*
         * COST BASIS — the inputs to margin (§4, §7.2).
         *
         * WHY MICRO-MINOR AND NOT MINOR. docs/AI-GATEWAY.md names these
         * `inputCostPerUnitMinor`, but a minor unit cannot express what
         * providers actually charge. A text model at $0.15 per million input
         * tokens is 0.015 of a cent per thousand tokens; as an integer count
         * of cents that is zero, so every request would record a provider cost
         * of nothing and margin reporting would show infinite margin on every
         * row. One micro-minor is a millionth of a minor unit, which holds that
         * price exactly as the integer 15000.
         *
         * `null` until an operator enters real numbers. No price is invented
         * here: provider rates are commercial facts, and a plausible-looking
         * default would be indistinguishable from a real one on the margin
         * screen.
         */
        inputCostPerUnitMicroMinor: z.number().int().nonnegative().nullable().default(null),
        outputCostPerUnitMicroMinor: z.number().int().nonnegative().nullable().default(null),
        costUnit: aiBillingUnit.default('1k_tokens'),
        costCurrency: z.string().length(3).default('USD'),

        /*
         * D-17 QUALITY GATE (approved 2026-09-13).
         *
         * "No provider/model may be enabled for production customer routing
         * until it passes a documented side-by-side Arabic marketing-content
         * benchmark." Where that benchmark is recorded — a report id, a
         * document reference — goes here, and a model may not reach
         * `available` without it. See docs/AI-QUALITY-BENCHMARK.md.
         *
         * `beta` deliberately does NOT require it: beta is the status a model
         * sits in WHILE it is being evaluated. The gate is between beta and
         * general availability, which is where customer traffic actually
         * arrives.
         */
        qualityBenchmarkRef: z.string().nullable().default(null),

        /*
         * ------------------------------------------------------------------
         * PHASE 10 — THE MODEL CATALOGUE (§6).
         *
         * Everything below describes what a model IS, so the router can decide
         * what it may be used FOR. It replaces the `ai.model-capabilities`
         * domain, which described the same models in a second document that
         * nothing read: one model, one record, no chance of the two disagreeing
         * about whether a model supports tools.
         * ------------------------------------------------------------------
         */

        /**
         * Capability keys this model is declared able to serve.
         *
         * DECLARED, NEVER INFERRED. A model is eligible for a capability
         * because an operator said so and the feature flags below back it up —
         * not because its name looks like a reasoning model. Routing refuses a
         * model that is not declared here even when an operator names it in a
         * route, primary or fallback alike (§7).
         */
        capabilities: z.array(aiCapabilityKey).prefault([]),

        /* Feature declarations the capability requirements are checked against. */
        supportsVision: z.boolean().default(false),
        supportsStructuredOutput: z.boolean().default(false),
        supportsToolUse: z.boolean().default(false),
        supportsAudioInput: z.boolean().default(false),
        supportsAudioOutput: z.boolean().default(false),
        supportsEmbeddings: z.boolean().default(false),
        supportsStreaming: z.boolean().default(false),
        /**
         * The reasoning effort the model uses when a request names none, as
         * the provider documents it (owner, 2026-11-12). Null: the model does
         * not reason, or the operator has not said. A model whose default is
         * set and not `none` is never sent a temperature unless a route asks
         * it for `none`.
         */
        defaultReasoningEffort: aiReasoningEffort.nullable().default(null),

        /** Descriptive limits. `null` means the operator has not entered one. */
        contextWindowTokens: z.number().int().positive().nullable().default(null),
        maxOutputTokens: z.number().int().positive().nullable().default(null),
        /** BCP-47 tags the provider states the model handles well. */
        languages: z.array(z.string()).prefault([]),

        /**
         * How quick this model is, relative to the others in the catalogue.
         *
         * A TIER AND NOT A NUMBER, because a millisecond figure entered by hand
         * is stale the day after it is typed and invites routing decisions that
         * look precise and are not. `qualityTier` above already works this way.
         */
        latencyTier: z.enum(['fast', 'standard', 'slow']).default('standard'),

        /*
         * PRICES THAT ARE NOT PER TOKEN.
         *
         * `inputCostPerUnitMicroMinor` / `outputCostPerUnitMicroMinor` above
         * carry the per-`costUnit` rates and are unchanged. An image model and
         * a speech model are billed by things a token rate cannot express, so
         * they get their own optional fields rather than an overloaded one that
         * means a different thing depending on modality.
         *
         * All `null` until an operator enters real numbers. No price is
         * invented here (CLAUDE.md §2.2).
         */
        imageCostPerImageMicroMinor: z.number().int().nonnegative().nullable().default(null),

        /*
         * PR A (item 6, KNOWN bug "image.generate INVALID_REQUEST on every Studio
         * size") — WHICH SIZES THIS IMAGE MODEL ACCEPTS. The Studio asks for
         * its format (1080×1350, 1080×1920 …); the gateway sends the nearest
         * size the model accepts with the SAME aspect ratio, never the Studio's
         * own pixels unless the model accepts them, and nothing is cropped.
         *
         *   - `fixed`: an explicit list (the GPT image models' standard
         *     1024×1024, 1536×1024 and 1024×1536 are the default). The size with
         *     the same orientation is chosen.
         *   - `custom`: any WIDTH×HEIGHT within the provider's published rules
         *     (gpt-image-2: edges multiples of 16, at most 3,840 px, aspect at
         *     most 3:1, 655,360 to 8,294,400 pixels). The smallest exact-aspect
         *     size at least as large as the Studio's is chosen.
         *
         * The numbers are the provider's, entered by the operator; none is
         * assumed in code (CLAUDE.md §2.2).
         */
        /*
         * PR A2 (F-115) — WHAT ONE IMAGE COSTS, PER QUALITY, at the provider's
         * reference size of 1024×1024. The recorded provider cost and the
         * platform-ceiling estimate scale it by the pixels actually requested,
         * so a low-quality square is not recorded at the high-quality price.
         * Null: the model's single per-unit rate applies, as before.
         */
        imageCostByQualityMicroMinor: z
          .object({
            low: z.number().int().nonnegative(),
            medium: z.number().int().nonnegative(),
            high: z.number().int().nonnegative(),
          })
          .nullable()
          .default(null),
        imageSizing: z
          .discriminatedUnion('mode', [
            z.object({
              mode: z.literal('fixed'),
              sizes: z
                .array(z.string().regex(/^\d{2,5}x\d{2,5}$/))
                .min(1)
                .max(20),
            }),
            z.object({
              mode: z.literal('custom'),
              multipleOf: z.number().int().min(1).max(256),
              minPixels: z.number().int().positive(),
              maxPixels: z.number().int().positive(),
              maxEdge: z.number().int().positive(),
              maxAspectRatio: z.number().positive().max(100),
            }),
          ])
          .prefault({ mode: 'fixed', sizes: ['1024x1024', '1536x1024', '1024x1536'] }),
        audioCostPerSecondMicroMinor: z.number().int().nonnegative().nullable().default(null),
        audioCostPerCharacterMicroMinor: z.number().int().nonnegative().nullable().default(null),

        /**
         * When these prices took effect, as an ISO date.
         *
         * WHAT IT IS FOR, and what it is NOT for. Historical usage rows already
         * store the cost basis they were charged under, so yesterday is never
         * recalculated at today's rates (§6, D-213). This field is the
         * OPERATOR-FACING record of when the current rates were entered, so a
         * margin report that suddenly moves has a date to point at.
         */
        pricingEffectiveFrom: z
          .string()
          .regex(/^\d{4}-\d{2}-\d{2}$/)
          .nullable()
          .default(null),
      }),
    )
    .prefault([]),
});

/**
 * Per-request generation parameters — docs/AI-GATEWAY.md §5.2.
 *
 * These belong to the ROUTING RULE and not to the calling code. A caller asks
 * for `caption.generate`; how long the answer may be and how adventurous it is
 * are operator decisions that must be tunable without a deploy.
 */

const aiRoutingParametersSchema = z.object({
  /*
   * Sent ONLY when the request does not reason: a model that reasons (its
   * effort, below or in the model catalogue, is set and not `none`) refuses a
   * temperature, so the gateway leaves it out (owner, 2026-11-12).
   */
  temperature: z.number().min(0).max(2).default(0.7),
  /*
   * The reasoning effort this task asks for. Null: the model's own default
   * (`defaultReasoningEffort` in the catalogue), and nothing is sent.
   */
  reasoningEffort: aiReasoningEffort.nullable().default(null),
  maxOutputTokens: z.number().int().positive().max(200_000).default(800),
  /*
   * PR 1 (Images, owner 2026-11-04) — how long ONE provider attempt may take
   * for this task, overriding the provider's own `timeoutMs`. Null keeps the
   * code default: 180 s for an image task, the provider's limit for text.
   * The rule's `timeoutMs` still bounds the whole request.
   */
  attemptTimeoutMs: z.number().int().positive().max(600_000).nullable().default(null),
  promptTemplateVersion: z.number().int().positive().default(1),
  /*
   * Keep the model's output on the request row so an idempotent replay can
   * return it (docs/AI-GATEWAY.md §7.4 guarantee 2).
   *
   * OFF by default, and the approved output-persistence policy (2026-09-13)
   * keeps it that way: raw prompts and raw provider responses are never
   * persisted, and a user-facing result is kept only when the calling product
   * feature explicitly requires it. The feature that asks for persistence owns
   * the artifact — the gateway must not become a permanent content store.
   */
  persistOutput: z.boolean().default(false),
  /*
   * How long a persisted output may live, in days.
   *
   * The policy requires a DEFINED retention and deletion policy for anything
   * persisted, so this is not optional: validation refuses `persistOutput`
   * without it. `purgeExpiredOutputs` clears the payload past this age and
   * leaves the operational metadata — usage, cost, credits, idempotency,
   * audit — which the policy requires be retained.
   */
  outputRetentionDays: z.number().int().positive().max(3650).nullable().default(null),
  /*
   * PR A (item 6, F-106) — the image quality asked for when the caller names
   * none. MEDIUM by default (owner, 2026-11-01): an unset quality used to be
   * the provider's own default, whose price can be the highest one's.
   */
  imageQuality: z.enum(['low', 'medium', 'high']).default('medium'),
});

/**
 * Retry policy — docs/AI-GATEWAY.md §5.2.
 *
 * `retryOn` is deliberately absent. Which classes may be retried is derived
 * from the failure taxonomy in `@brandspace/ai-gateway`, not from a list an
 * operator can widen: making `content_filtered` retryable from a config screen
 * would turn a moderation refusal into a paid retry loop.
 */
const aiRoutingRetrySchema = z.object({
  maxAttempts: z.number().int().min(1).max(5).default(3),
  backoff: z.enum(['none', 'fixed', 'exponential']).default('exponential'),
  initialDelayMs: z.number().int().nonnegative().max(60_000).default(250),
  jitter: z.boolean().default(true),
});

const aiRoutingSchema = z.object({
  rules: z
    .array(
      z.object({
        taskKey: z.string().min(1),
        scope: z.enum(['global', 'plan', 'workspace']).default('global'),
        planKey: z.string().nullable().default(null),
        workspaceId: z.string().uuid().nullable().default(null),
        primaryModelKey: z.string().min(1),
        /** Ordered. Tried only for fallback-eligible error classes. */
        fallbackModelKeys: z.array(z.string()).prefault([]),
        timeoutMs: z.number().int().positive().default(30_000),
        maxCostPerRequestMinor: z.number().int().nonnegative().nullable().default(null),
        priority: z.number().int().default(0),
        parameters: aiRoutingParametersSchema.prefault({}),
        retryPolicy: aiRoutingRetrySchema.prefault({}),
        /*
         * Input moderation — docs/AI-GATEWAY.md §6 and §10.1.
         *
         * OFF by default and with no model named, because moderation is only
         * meaningful once an operator has chosen a moderation model, and a
         * check that silently passes everything is worse than none: it looks
         * like a control and is not one. Enabling it without naming a model is
         * refused at activation rather than degrading quietly at runtime.
         */
        moderateInput: z.boolean().default(false),
        moderationModelKey: z.string().nullable().default(null),
      }),
    )
    .prefault([]),
});

/**
 * Budgets and limits — docs/AI-GATEWAY.md §8.
 *
 * `null` is "no ceiling" everywhere, and every field defaults to null: a
 * budget nobody set must not quietly refuse a customer's request, and a number
 * invented here would be a commercial decision made in source (CLAUDE.md §2.2).
 */
/**
 * CAPABILITY ROUTING AND ROUTING PROFILES — Phase 10 §7 and §8.
 *
 * WHAT THIS ADDS TO `ai.routing`, which is unchanged and still authoritative.
 * A rule in `ai.routing` names one TASK and wins outright when it matches; this
 * document is the layer beneath it, answering "what serves COMPLEX REASONING"
 * once instead of once per feature. Resolution order is therefore: workspace
 * task rule, plan task rule, global task rule, then the capability route. An
 * operator who wants one feature on a different model still writes one task
 * rule and nothing else changes.
 *
 * WHY PROFILES ARE A STRATEGY AND NOT A SAVED SET OF MODELS. "Economy" cannot
 * be a list of model keys in source without this file naming vendors, which
 * CLAUDE.md §2.2 forbids outright. It is instead a RANKING RULE applied to the
 * catalogue the owner filled in: economy prefers the cheapest model that
 * actually declares the capability, premium prefers the highest quality tier,
 * balanced splits on whether the capability is a cheap one or a reasoning one.
 * The algorithm invents no vendor, no model and no price — it only orders what
 * is already there, and it is empty until the owner enters a catalogue.
 *
 * `custom` turns the strategy off entirely: the routes below are the answer,
 * and a capability with no primary model is unavailable and says so.
 */
const aiRoutingProfile = z.enum(['economy', 'balanced', 'premium', 'custom']);

const aiCapabilityRoutesSchema = z.object({
  activeProfile: aiRoutingProfile.default('custom'),
  routes: z
    .array(
      z.object({
        capability: aiCapabilityKey,
        enabled: z.boolean().default(true),
        /**
         * Explicit choices. Required under `custom`; under a strategy profile
         * they are an OVERRIDE for that one capability, and null means "let the
         * profile choose".
         */
        primaryModelKey: z.string().nullable().default(null),
        fallbackModelKeys: z.array(z.string()).max(2).prefault([]),
        timeoutMs: z.number().int().positive().max(600_000).default(30_000),
        retryPolicy: aiRoutingRetrySchema.prefault({}),
        maxCostPerRequestMinor: z.number().int().nonnegative().nullable().default(null),
        /** Ceiling on generated length, independent of the model maximum. */
        maxOutputTokens: z.number().int().positive().max(200_000).nullable().default(null),
        /** Refuse a model below this tier even when a profile would pick it. */
        minimumQualityTier: z.enum(['fast', 'balanced', 'premium']).nullable().default(null),
        /** Break ties toward speed or toward cost. Never overrides capability. */
        latencyPreference: z.enum(['fastest', 'balanced', 'cheapest']).nullable().default(null),
      }),
    )
    .prefault([]),
});

const aiBudgetLimitsSchema = z.object({
  creditsPerDayMilli: z.number().int().nonnegative().nullable().default(null),
  creditsPerMonthMilli: z.number().int().nonnegative().nullable().default(null),
  maxConcurrentRequests: z.number().int().positive().max(10_000).nullable().default(null),
});

const aiBudgetsSchema = z.object({
  defaults: aiBudgetLimitsSchema.prefault({}),
  /**
   * Per-plan ceilings. A plan overrides a default FIELD BY FIELD, so raising
   * only the daily credit ceiling does not silently make concurrency
   * unlimited.
   */
  perPlan: z.array(aiBudgetLimitsSchema.extend({ planKey: z.string().min(1) })).prefault([]),
  /**
   * D-573 (F-66) — THE PLATFORM-WIDE CEILING on what BrandSpace pays its AI
   * providers, across every workspace, per UTC day and per UTC month, in
   * MICRO-MINOR units of `currency` (a millionth of a cent for USD). The sum is
   * the actual provider cost of settled requests plus the estimate of requests
   * still in flight; released, failed and refused requests count zero. `null`
   * means no ceiling. Every model's `costCurrency` must equal `currency`: there
   * is no conversion (validation.ts).
   */
  platform: z
    .object({
      providerCostPerDayMicroMinor: z.number().int().nonnegative().nullable().default(null),
      providerCostPerMonthMicroMinor: z.number().int().nonnegative().nullable().default(null),
      currency: z.string().length(3).default('USD'),
    })
    .prefault({}),
  /*
   * PR A2 (item 12, F-107) — ALERT THE OWNER WHEN A REQUEST OUTRUNS ITS
   * RESERVATION by more than this percentage of it. A customer is charged at
   * most the reservation (D-573), so the platform absorbs the difference; this
   * is how the owner hears about it. `null` is off.
   */
  reservationOverrunAlertPercent: z.number().min(0).max(1000).nullable().default(null),
});

const aiCreditRulesSchema = z.object({
  /** D-14: milli-credits internally, whole credits displayed. */
  unit: z.literal('milli-credits').default('milli-credits'),
  costs: z
    .array(
      z.object({
        taskKey: z.string().min(1),
        modelKey: z.string().min(1),
        baseMilliCredits: z.number().int().nonnegative(),
        perUnitMilliCredits: z.number().int().nonnegative().default(0),
        unit: aiBillingUnit,
        /*
         * PR A (item 6, F-106) — an image price PER QUALITY. A rule naming a
         * quality prices only that quality; a rule with none prices any
         * quality its task and model have no specific rule for.
         */
        imageQuality: z.enum(['low', 'medium', 'high']).nullable().default(null),
        /*
         * PR 3 (F-113, D-15) — THE WORST CASE THE MARGIN CHECK ASSUMES for
         * one action of this row: the input tokens one request may send (a
         * text model), or the pixels one image may be sent at (an image model
         * priced per quality). The output side is the route's own
         * `maxOutputTokens`. Stated by the operator, never assumed in code;
         * null leaves the row's margin unchecked, and validation says so.
         */
        marginInputTokens: z.number().int().positive().max(10_000_000).nullable().default(null),
        marginImagePixels: z.number().int().positive().max(100_000_000).nullable().default(null),
      }),
    )
    .prefault([]),
  /*
   * TWO MARGIN NUMBERS, AND THEY ARE NOT THE SAME THING (D-15, approved
   * 2026-09-13 at 65%).
   *
   * `targetGrossMarginPercent` is what pricing AIMS FOR. It drives the
   * derivation `customer price = provider cost / (1 - target)`, which is how a
   * credit price is calibrated from a measured provider cost.
   *
   * `minimumGrossMarginPercent` is the FLOOR below which a configuration change
   * is flagged. A target of 65 with a floor somewhere beneath it is the normal
   * shape: the target is where you price, the floor is where you are warned.
   *
   * Both default to unset. The approved 65% is an internal commercial target,
   * not a hard-coded markup — CLAUDE.md §2.2 — so it is entered in
   * configuration and versioned there, and no number is invented in source.
   */
  targetGrossMarginPercent: z.number().min(0).max(99.99).nullable().default(null),
  /** A floor of 0 disables the guard until an operator sets one. */
  minimumGrossMarginPercent: z.number().min(0).max(100).default(0),
  /*
   * What one whole credit is worth, in micro-minor units of the reference
   * currency. Margin cannot be computed without it: revenue is denominated in
   * credits and cost in money, and nothing else in the system converts between
   * them.
   *
   * `null`, and deliberately so — the price of a credit is an owner commercial
   * decision (D-15/D-16), not something to infer from a plan price. While it is
   * null the margin guard reports that margin is UNKNOWN rather than passing a
   * change it cannot actually check.
   */
  creditValueMicroMinor: z.number().int().positive().nullable().default(null),
  referenceCurrency: z.string().length(3).default('USD'),
});

// --- Commerce ---------------------------------------------------------------

/**
 * The six quota dimensions a plan carries (AC-04.2, docs/PRODUCT.md §10A.3).
 *
 * The KEYS are code — application code asks `entitlements.limit(ws, 'limit.seats')`
 * the same way docs/ADMIN-CONTROL-CENTER.md §5.1 has it ask
 * `entitlements.can(workspace, 'ai.image_generation')`. The VALUES are
 * configuration and appear nowhere in source, which is what AC-04.3 forbids.
 *
 * `null` means unlimited/negotiated — Enterprise, whose numbers are agreed per
 * contract rather than published.
 */
/**
 * PHASE 2B-3 PR 6 — THE MONTHLY CAP ON AI AUTOMATION ACTIONS (Q18, D-458).
 *
 * A different shape from the counts below ON PURPOSE. Those default to `null`,
 * which means unlimited; this one has NO default, so a plan written before the
 * field existed — every plan today — leaves it out, and "not set" means OFF.
 * An automation that spends credits is never switched on for a plan by the
 * schema: only the owner, in Control Center, by choosing `limited` or
 * `unlimited`. The values are the owner's and appear nowhere in source.
 */
export const automationAiCapSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('limited'), value: z.number().int().min(1).max(1000) }),
  z.object({ kind: z.literal('unlimited') }),
]);

export type AutomationAiCap = z.infer<typeof automationAiCapSchema>;

const planQuotasSchema = z.object({
  seats: z.number().int().positive().nullable().default(null),
  brands: z.number().int().positive().nullable().default(null),
  socialAccounts: z.number().int().positive().nullable().default(null),
  scheduledPostsPerMonth: z.number().int().positive().nullable().default(null),
  storageGb: z.number().int().positive().nullable().default(null),
  analyticsRetentionDays: z.number().int().positive().nullable().default(null),
  /**
   * WORKSPACE ALLOWANCE (Q1, prototype v94 Phase 2B-1). How many workspaces an
   * OWNER on this plan may own — an account-level allowance read from the plan,
   * never a per-workspace entitlement, so it has no `limit.*` projection and no
   * usage counter (`workspaceAllowance` in `@brandspace/entitlements` counts the
   * owner's workspaces live). `null` is unlimited, as for every quota here.
   */
  workspaces: z.number().int().positive().nullable().default(null),
  /**
   * AI automation actions per workspace-local calendar month (DRAFT_IDEAS).
   * Absent = off. Projected as `limit.automation_ai_actions`.
   */
  automationAiActionsPerMonth: automationAiCapSchema.optional(),
  /**
   * The same cap while the workspace's subscription is TRIALING. Absent = off
   * during the trial, whatever the plan's own value.
   */
  trialAutomationAiActionsPerMonth: automationAiCapSchema.optional(),
});

const plansSchema = z.object({
  plans: z
    .array(
      z.object({
        key: z.string().min(1),
        name: localizedText,
        description: localizedText,
        /** Ordinal tier. Upgrade/downgrade direction is derived from it. */
        tier: z.number().int().nonnegative().default(0),
        badge: localizedText.nullable().default(null),
        visibility: z.enum(['public', 'private', 'legacy']).default('private'),
        status: z.enum(['draft', 'active', 'grandfathered', 'retired']).default('draft'),
        // Prices are owner decisions (D-07). No default is invented here.
        prices: z
          .array(
            z.object({
              currency: z.string().length(3),
              monthlyMinor: z.number().int().nonnegative(),
              annualMinor: z.number().int().nonnegative(),
            }),
          )
          .prefault([]),
        taxBehavior: z.enum(['inclusive', 'exclusive']).default('exclusive'),
        trialDays: z.number().int().nonnegative().default(0),
        /** D-09 approved a card-free trial; the field keeps it configurable. */
        trialRequiresCard: z.boolean().default(false),
        trialCredits: z.number().int().nonnegative().default(0),
        monthlyCredits: z.number().int().nonnegative().default(0),
        /**
         * D-12: monthly plan credits roll over up to ONE monthly allowance.
         * `capped` with a multiplier of 1 expresses exactly that, and the shape
         * still admits `none` and `full` without a schema change.
         */
        creditRollover: z
          .object({
            policy: z.enum(['none', 'capped', 'full']).default('none'),
            capMultiplier: z.number().min(0).max(12).default(0),
          })
          .prefault({ policy: 'none', capMultiplier: 0 }),
        quotas: planQuotasSchema.prefault({}),
        addOns: z
          .array(
            z.object({
              key: z.string().min(1),
              name: localizedText,
              kind: z.enum(['seats', 'brands', 'social_accounts', 'storage_gb', 'credits']),
              /** Units added per unit purchased. */
              unitAmount: z.number().int().positive(),
              prices: z
                .array(
                  z.object({
                    currency: z.string().length(3),
                    monthlyMinor: z.number().int().nonnegative(),
                  }),
                )
                .prefault([]),
            }),
          )
          .prefault([]),
        /**
         * D-11: the MVP is `block` on every plan — a hard stop at zero with
         * prepaid top-ups and NO postpaid overage. The other modes stay in the
         * schema because the decision is reversible after launch, but
         * `validatePlans` refuses them while the credit policy says hard-stop.
         */
        overagePolicy: z
          .object({
            mode: z.enum(['block', 'charge', 'charge_capped']).default('block'),
            pricePerCreditMinor: z.number().int().nonnegative().default(0),
            capCredits: z.number().int().nonnegative().nullable().default(null),
          })
          .prefault({ mode: 'block', pricePerCreditMinor: 0, capCredits: null }),
        upgradeBehavior: z
          .object({
            timing: z.enum(['immediate', 'period_end']).default('immediate'),
            prorate: z.boolean().default(true),
            creditGrant: z.enum(['full', 'prorated', 'none']).default('prorated'),
          })
          .prefault({ timing: 'immediate', prorate: true, creditGrant: 'prorated' }),
        /**
         * D-12: a downgrade NEVER deletes a customer resource. `read_only` is
         * the only value `validatePlans` accepts for `excessResources`; the
         * union exists so a future decision is a configuration change rather
         * than a migration, not so this one can be bypassed.
         */
        downgradeBehavior: z
          .object({
            timing: z.enum(['immediate', 'period_end']).default('period_end'),
            excessResources: z.enum(['read_only', 'archive']).default('read_only'),
            excessCredits: z
              .enum(['retain_until_expiry', 'forfeit'])
              .default('retain_until_expiry'),
          })
          .prefault({
            timing: 'period_end',
            excessResources: 'read_only',
            excessCredits: 'retain_until_expiry',
          }),
        sortOrder: z.number().int().default(0),
      }),
    )
    .prefault([]),
});

/**
 * Credit POLICY — the rules D-11 and D-12 approved, as configuration.
 *
 * Separate from `ai.credit-rules`, which prices AI TASKS. Nothing here is
 * AI-specific: expiry, rollover and thresholds govern the wallet whether or not
 * a provider ever exists.
 */
const creditPolicySchema = z.object({
  /** D-11. `false` would be postpaid overage, which the MVP does not implement. */
  hardStopAtZero: z.boolean().default(true),
  /** D-12. 0 disables expiry for that source. */
  purchasedPackExpiryMonths: z.number().int().nonnegative().max(120).default(0),
  promotionalExpiryMonths: z.number().int().nonnegative().max(120).default(0),
  planGrantExpiryMonths: z.number().int().nonnegative().max(120).default(0),
  /** D-12: soonest-expiring credits are consumed first. */
  consumptionOrder: z.literal('fifo_by_expiry').default('fifo_by_expiry'),
  /** Percentages of the monthly allowance. Default 20% and 5% per §12. */
  lowBalanceThresholdPercents: z.array(z.number().int().min(0).max(100)).prefault([]),
  /** How long an unconfirmed reservation may live before the sweeper releases it. */
  reservationTimeoutSeconds: z.number().int().positive().max(86_400).default(900),
});

/** Named beta cohorts. Membership is a tenant-owned database row, not config. */
const betaCohortsSchema = z.object({
  cohorts: z
    .array(
      z.object({
        key: z.string().min(1),
        name: localizedText,
        description: localizedText,
        status: z.enum(['draft', 'active', 'closed']).default('draft'),
      }),
    )
    .prefault([]),
});

const entitlementsSchema = z.object({
  features: z
    .array(
      z.object({
        key: z.string().min(1),
        name: localizedText,
        /** Grouping for the registry screen only; it decides nothing. */
        category: z.string().default('general'),
        valueType: z.enum(['boolean', 'quota', 'enum']),
        defaultValue: z.union([z.boolean(), z.number(), z.string(), z.null()]).default(null),
        /** Allowed values when `valueType` is `enum`. */
        enumValues: z.array(z.string()).prefault([]),
        dependsOn: z.array(z.string()).prefault([]),
        status: z.enum(['active', 'deprecated']).default('active'),
      }),
    )
    .prefault([]),
  planEntitlements: z
    .array(
      z.object({
        planKey: z.string().min(1),
        featureKey: z.string().min(1),
        enabled: z.boolean(),
        limitValue: z.number().int().nullable().default(null),
        limitPeriod: z.enum(['day', 'month', 'billing_cycle', 'total']).nullable().default(null),
        /** For `enum` features — e.g. analytics depth basic/full/advanced. */
        enumValue: z.string().nullable().default(null),
      }),
    )
    .prefault([]),
});

const featureFlagsSchema = z.object({
  flags: z
    .array(
      z.object({
        featureKey: z.string().min(1),
        /** Kill switch wins over every other rule. */
        killSwitch: z.boolean().default(false),
        globalEnabled: z.boolean().nullable().default(null),
        enabledForPlans: z.array(z.string()).prefault([]),
        enabledForWorkspaces: z.array(z.string().uuid()).prefault([]),
        disabledForWorkspaces: z.array(z.string().uuid()).prefault([]),
        betaGroups: z.array(z.string()).prefault([]),
        countries: z.array(z.string().length(2)).prefault([]),
        activeFrom: z.string().datetime().nullable().default(null),
        activeUntil: z.string().datetime().nullable().default(null),
        percentageRollout: z.number().int().min(0).max(100).nullable().default(null),
      }),
    )
    .prefault([]),
});

const usageLimitsSchema = z.object({
  limits: z
    .array(
      z.object({
        key: z.string().min(1),
        scope: z.enum(['ip', 'user', 'workspace', 'endpoint_class', 'provider', 'platform']),
        windowSeconds: z.number().int().positive(),
        maxRequests: z.number().int().positive(),
      }),
    )
    .prefault([]),
});

// --- Brand Brain ------------------------------------------------------------

/**
 * AI Content Studio policy (Phase 5B-2).
 *
 * CLAUDE.md §2.2 again, and this domain carries two decisions the owner made
 * explicitly, both of which had to land in CONFIGURATION rather than in code:
 *
 *   D-115 — the Arabic dialects the product supports and which one a workspace
 *   that has configured none writes in. An enum in the schema would have made
 *   "add Emirati" a migration, and — the part the decision is emphatic about —
 *   would have forced a first value, quietly making some dialect the platform
 *   default. The default ships as `msa`, which is the form every Arabic reader
 *   can read, and NO dialect is privileged in source.
 *
 *   D-116/D-117 — the post-cancellation grace window. How long a cancelled
 *   workspace's drafts survive is a commercial promise an owner should be able
 *   to change without a release.
 *
 * WHAT IS DELIBERATELY NOT HERE: the credit PRICE of a generation. That is
 * `ai.credit-rules` and it stays there — one price, one place. And the system
 * instruction that keeps generation grounded is not here either, for the same
 * reason Brand Brain's is not: it is the safety contract of the feature, and an
 * operator able to edit "never invent a statistic" out of it from an admin
 * screen could turn a grounded writer into an ungrounded one without a review.
 */
const contentStudioSchema = z.object({
  dialects: z
    .object({
      /**
       * The dialect a workspace that has configured none writes in.
       *
       * MSA by owner decision (D-115). It must be a member of `supported`,
       * which the refinement below enforces rather than trusts.
       */
      defaultKey: z.string().min(1).default('msa'),
      /**
       * The dialects an operator may offer. `labelKey` is a TRANSLATION KEY,
       * never a display string: CLAUDE.md §4 forbids user-facing copy in
       * configuration as firmly as in components, and a dialect named here in
       * English would appear untranslated in an Arabic interface.
       */
      supported: z
        .array(
          z.object({
            key: z
              .string()
              .min(1)
              .regex(/^[a-z0-9-]+$/, 'A dialect key is lowercase letters, digits and hyphens.'),
            labelKey: z.string().min(1),
            /** BCP-47, for `lang` attributes and locale-aware formatting. */
            bcp47: z.string().min(2),
          }),
        )
        .min(1)
        .prefault([
          { key: 'msa', labelKey: 'content.dialect.msa', bcp47: 'ar' },
          { key: 'gulf', labelKey: 'content.dialect.gulf', bcp47: 'ar-SA' },
          { key: 'egyptian', labelKey: 'content.dialect.egyptian', bcp47: 'ar-EG' },
          { key: 'levantine', labelKey: 'content.dialect.levantine', bcp47: 'ar-LB' },
        ]),
    })
    .prefault({})
    .refine((value) => value.supported.some((d) => d.key === value.defaultKey), {
      message: 'The default dialect must be one of the supported dialects.',
      path: ['defaultKey'],
    }),

  /**
   * The platforms a variant may be written for, with the limits that decide
   * whether a caption VALIDATES.
   *
   * Character limits are configuration because platforms change them and a
   * release should not be what tracks that. Phase 6 adds real connections; this
   * phase only needs to know what a caption must fit into.
   */
  platforms: z
    .array(
      z
        .object({
          key: z
            .string()
            .min(1)
            .regex(/^[a-z0-9-]+$/, 'A platform key is lowercase letters, digits and hyphens.'),
          labelKey: z.string().min(1),
          maxBodyChars: z.number().int().positive(),
          maxHashtags: z.number().int().min(0),
          allowsFirstComment: z.boolean().default(false),
          /**
           * PHASE 8 — how many media items this platform accepts on one post.
           *
           * AN OPERATOR'S FACT, like every other number beside it (CLAUDE.md
           * §2.2): platforms change their carousel limits and a product that
           * hard-coded ten would be wrong the week one of them changed. ZERO is a
           * legal value and means "this platform takes no media from us", which
           * the composer reads as "do not offer a picker here".
           *
           * THE PUBLISHING POLICY HAS ITS OWN `maxMediaItems`, and that is the one
           * the publish preflight enforces against the provider. This one governs
           * AUTHORING, so a composer can refuse an eleventh image before the
           * author has written a caption for it.
           */
          maxMediaItems: z.number().int().min(0).max(20).default(10),
          /**
           * PR D (Studio S38) — THE PLATFORM'S UNSAFE BANDS ON A 9:16 FRAME, in
           * percent of the frame: the top and bottom bands across its width and
           * the end-side band between them, where the platform draws its own
           * name, caption and buttons over a Story or Reel. An operator's fact
           * (platforms move their overlays); ABSENT means none is known, and the
           * Studio then offers no "Safe zones" chip for that platform.
           */
          safeZones: z
            .object({
              top: z.number().min(0).max(50),
              bottom: z.number().min(0).max(50),
              end: z.number().min(0).max(50),
            })
            .optional(),
          /**
           * D-496 (Studio S9) — HOW MANY HASHTAGS THIS PLATFORM DOES BEST WITH,
           * the range the Studio's count reads as "N · Recommended min–max". An
           * operator's fact like the ceiling beside it; ABSENT means none is
           * known, and the count shows "N / max" as before. Never above the
           * ceiling, and the lower end never above the upper.
           */
          recommendedHashtags: z
            .object({
              min: z.number().int().min(0).max(100),
              max: z.number().int().min(0).max(100),
            })
            .refine((range) => range.min <= range.max, {
              message: 'The recommended range must not end before it starts.',
            })
            .optional(),
        })
        .refine(
          (platform) =>
            !platform.recommendedHashtags ||
            platform.recommendedHashtags.max <= platform.maxHashtags,
          { message: 'The recommended hashtags cannot exceed the platform maximum.' },
        ),
    )
    .min(1)
    .prefault([
      {
        key: 'instagram',
        labelKey: 'content.platform.instagram',
        maxBodyChars: 2_200,
        maxHashtags: 30,
        allowsFirstComment: true,
        maxMediaItems: 10,
      },
      {
        key: 'linkedin',
        labelKey: 'content.platform.linkedin',
        maxBodyChars: 3_000,
        maxHashtags: 10,
        allowsFirstComment: false,
        maxMediaItems: 9,
      },
      {
        key: 'x',
        labelKey: 'content.platform.x',
        maxBodyChars: 280,
        maxHashtags: 5,
        allowsFirstComment: false,
        maxMediaItems: 4,
      },
      {
        key: 'tiktok',
        labelKey: 'content.platform.tiktok',
        maxBodyChars: 2_200,
        maxHashtags: 20,
        allowsFirstComment: false,
        maxMediaItems: 1,
      },
    ]),

  generation: z
    .object({
      /** Variants one generation may produce, so one request cannot fan out. */
      maxVariantsPerRequest: z.number().int().min(1).max(20).default(4),
      /** Live drafts per brand — the same shape as the Brand Brain ceiling. */
      maxDraftsPerBrand: z.number().int().positive().default(500),
      /** Bounds on the grounding context spent, mirroring Brand Brain's. */
      maxContextItems: z.number().int().min(1).max(100).default(12),
      /**
       * DEPRECATED (Phase 2C, Q14/Q20) and read by nothing. Kept so an activated
       * `content` document still validates. Writing grounds on approved facts
       * only; raw document chunks never reach a prompt.
       */
      maxContextChunks: z.number().int().min(0).max(100).default(8),
      maxContextChars: z.number().int().min(500).max(200_000).default(12_000),
      /** Ceiling on the customer's own brief, so a prompt cannot be unbounded. */
      maxBriefChars: z.number().int().min(50).max(20_000).default(2_000),
    })
    .prefault({}),

  retention: z
    .object({
      /**
       * D-116. Days a cancelled workspace's content survives before the purge
       * may take it. Retention while the subscription is ACTIVE is not a number
       * here on purpose — it is "until it is not active", and expressing that as
       * a very large integer would be a number somebody eventually trims.
       */
      cancellationGraceDays: z.number().int().min(1).max(365).default(30),
      /**
       * D-117. The shortest window a customer may choose. A floor exists so the
       * control cannot be set to something that deletes work before the person
       * who generated it has come back from lunch.
       */
      minCustomerRetentionDays: z.number().int().min(1).max(365).default(7),
    })
    .prefault({}),

  /**
   * The Content Calendar — Phase 5B-2's planning half.
   *
   * EVERY VALUE HERE IS AN OPERATOR'S FACT, not a developer's. Which day a week
   * starts on differs by market before it differs by locale; how far ahead a
   * post may be planned is a product decision; and whether an item must be
   * approved before it can be scheduled is a policy the owner turns on when the
   * Approvals module ships. Hard-coding any of them would be CLAUDE.md §2.2
   * exactly.
   */
  calendar: z
    .object({
      /**
       * 0 = Sunday … 6 = Saturday. Defaults to SUNDAY because the platform's
       * first market runs a Sunday–Thursday week, and because a calendar whose
       * week starts on the wrong day is wrong in a way people notice
       * immediately. It is configuration precisely so the next market can
       * differ without a release.
       */
      weekStartsOn: z.number().int().min(0).max(6).default(0),
      /**
       * How far ahead a slot may be placed. A ceiling rather than none, because
       * an unbounded date is how a typo puts a post in the year 20260.
       */
      maxDaysAhead: z.number().int().min(1).max(3_650).default(365),
      /**
       * The shortest notice a slot may be given, in minutes. Zero would allow
       * scheduling something for a moment already past by the time the request
       * lands, which is not a plan.
       */
      minLeadMinutes: z.number().int().min(0).max(10_080).default(5),
      /** A bound on one day's plan, so the grid stays a grid. */
      maxSlotsPerDay: z.number().int().min(1).max(200).default(25),
      /**
       * AC-14.6. When true, only an APPROVED item may be scheduled.
       *
       * DEFAULT FALSE, and that is honesty rather than laxity: the Approvals
       * module is Phase 5B-3, so until it ships nothing can move an item into
       * `APPROVED` and a default of `true` would make the calendar unusable
       * while appearing to enforce a policy nobody can satisfy. The GATE is
       * built and tested now; the owner turns it on when there is a workflow
       * behind it.
       */
      requireApprovalBeforeScheduling: z.boolean().default(false),

      /*
       * G6 / Q7 (prototype v94 Phase 2B-1, D-329) — WHAT A COUNTRY AND AN
       * INDUSTRY ADD TO THE CALENDAR. All three lists ship EMPTY: they are an
       * operator's facts, entered and approved in the Control Center, never
       * seeded by code. A draft for Egypt, Saudi Arabia and the UAE lives in
       * docs/CALENDAR-OBSERVANCES-DRAFT.md, UNVERIFIED and NOT ACTIVATED.
       */
      /**
       * Default posting times per country, shown as "Suggested time" — never
       * "best time" — and only where no MEASURED best time exists for the
       * brand, which always wins (D-329).
       */
      suggestedTimes: z
        .array(
          z.object({
            country: z.string().length(2),
            times: z
              .array(z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/))
              .min(1)
              .max(6),
          }),
        )
        .prefault([]),
      /** A country's public holidays, drawn on the calendar as ★ chips. */
      holidays: z
        .array(
          z.object({
            country: z.string().length(2),
            date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
            name: localizedText,
          }),
        )
        .prefault([]),
      /** An industry's observances, keyed by `onboarding.industries[].key`. */
      observances: z
        .array(
          z.object({
            industry: z.string().min(1),
            date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
            name: localizedText,
          }),
        )
        .prefault([]),
    })
    .prefault({}),

  /**
   * Phase 5B-3 — the WORKSPACE-WIDE DEFAULTS for the approval workflow. A brand
   * may depart from any of them through `approval_policy`; a brand with no row
   * uses these, so changing one still reaches every brand that never chose
   * otherwise.
   */
  approvals: z
    .object({
      /**
       * AC-14.6, and the default form of the gate D-120 shipped OFF because
       * nothing could grant approval yet. The workflow now exists, so the gate
       * is switchable per brand — but the platform-wide default stays FALSE:
       * turning review on for every existing workspace at once would strand
       * every draft already in flight behind a queue nobody asked for.
       */
      requireApprovalBeforeScheduling: z.boolean().default(false),
      /**
       * D-122. Whether a member holding `content.approve` may approve content
       * they themselves authored.
       *
       * DEFAULT DENY, because an approval record whose approver is its author
       * is not evidence of a second pair of eyes. It is a DEFAULT rather than a
       * law: a one-person workspace would otherwise be unable to move its own
       * content past review at all, which turns a safety property into a
       * deadlock. The owner relaxes it deliberately, per brand, and the choice
       * is snapshotted onto every approval it affects.
       */
      allowSelfApproval: z.boolean().default(false),
      /**
       * RESERVED AND INERT — D-62 supersedes D-121 for the MVP.
       *
       * `z.literal(false)` rather than `z.boolean()`: Viewer (read-only) is
       * strictly read-only, so there is no configuration in which this may be
       * true, and a configuration version that tried to activate it is
       * REFUSED at validation rather than activated and then ignored. Nothing
       * reads it to authorize anything in any case — `mayApproveForBrand` is
       * `content.approve` and nothing else.
       *
       * Kept in the schema because a future External Review / Guest Approval
       * capability is expected to want a switch of this shape, as its own
       * narrow actor rather than a repurposing of `client_viewer`.
       */
      clientApprovalEnabled: z.literal(false).default(false),
      /** A bound on the free-text note a requester or reviewer may attach. */
      maxNoteLength: z.number().int().min(40).max(4_000).default(1_000),
      /** How many review cycles one item may go through before it is stuck. */
      maxCyclesPerItem: z.number().int().min(1).max(100).default(25),
    })
    .prefault({}),

  /**
   * PHASE 6 FINAL (D-277 §9-§10, D-295/D-296) — WHEN A HABIT IS WORTH SAYING.
   *
   * BrandSpace notices a PREFERENCE (the same inline edit on the same platform,
   * after generation) and a REPEATED WORKFLOW (the same kind of post made the
   * same way on the same weekday) only past these thresholds, read from the
   * audit trail inside a window. Conservative on purpose: one edit is not a
   * preference, and a suggestion nobody asked for must be earned. Operator
   * configuration, not code (CLAUDE.md §2.2).
   */
  learning: z
    .object({
      /** Observations before a preference is suggested. */
      preferenceMinObservations: z.number().int().min(2).max(100).default(4),
      /** …across at least this many different posts, so one post edited five times is not a habit. */
      preferenceMinPosts: z.number().int().min(2).max(100).default(3),
      /** Repetitions before a workflow is suggested. */
      workflowMinRepeats: z.number().int().min(2).max(100).default(4),
      /** How far back the audit trail is read, in days. */
      windowDays: z.number().int().min(7).max(365).default(90),
      /** How long "Not now" lasts. */
      snoozeDays: z.number().int().min(1).max(365).default(30),
    })
    .prefault({}),
  /**
   * 4b (D-627) — THE IMAGE STUDIO'S COLOUR BALANCE: how much of an image each
   * of the brand's first three palette colours (main, second, accent) should
   * cover, as a prompt instruction. Adds no credits.
   *
   * `default` is the PLATFORM default, used for a brand that has saved none of
   * its own (`brand.colourBalance`). `presets` are the choices the Studio
   * offers, in order, beside "Custom"; `recommended` marks the one to name as
   * such. Every split is whole percent in multiples of 5, adding up to 100
   * (`colourBalanceSchema`, the same rule the brand row's CHECK holds). The
   * values below are the local-development bootstrap (CLAUDE.md §2.2): the
   * owner's activated `content` document is what production reads.
   */
  colourBalance: z
    .object({
      default: colourBalanceSchema.prefault({ main: 60, second: 30, accent: 10 }),
      presets: z
        .array(
          z.object({
            /** Stable, so a test and an audit can name a preset whatever its numbers. */
            key: z
              .string()
              .min(1)
              .max(40)
              .regex(/^[a-z0-9-]+$/, 'A preset key is lowercase letters, digits and hyphens.'),
            split: colourBalanceSchema,
            recommended: z.boolean().default(false),
          }),
        )
        .min(1)
        .max(6)
        .prefault([
          { key: '60-30-10', split: { main: 60, second: 30, accent: 10 }, recommended: true },
          { key: '70-20-10', split: { main: 70, second: 20, accent: 10 } },
          { key: '50-30-20', split: { main: 50, second: 30, accent: 20 } },
        ])
        .refine((presets) => new Set(presets.map((preset) => preset.key)).size === presets.length, {
          message: 'Each preset needs its own key.',
        })
        .refine((presets) => presets.filter((preset) => preset.recommended).length <= 1, {
          message: 'At most one preset is recommended.',
        }),
    })
    .prefault({}),
  /**
   * PR 4 (D-635) — THE PHOTO STYLES Generate offers and the Brand kit turns on
   * and off, in order. The names, descriptions and prompts below were approved
   * by the owner on 2027-01-02; the activated `content` document replaces them.
   * A style removed from the list is no longer offered; a style added to it
   * starts on for every brand. `colourBalance` says whether the colour balance
   * is offered with it, `sample` which drawn sample its card shows.
   */
  photoStyles: photoStylesSchema.prefault([
    {
      key: 'morning-light',
      name: { ar: 'ضوء الصباح', en: 'Morning light' },
      description: { ar: 'خشب وشمس من الجانب', en: 'Wood and side sunlight' },
      prompt:
        'Natural morning light from one side, soft long shadows, a light wooden surface and a plain warm wall. Fresh, calm and real, like a photo taken by a window.',
      sample: 'window',
    },
    {
      key: 'brand-colour',
      name: { ar: 'لون العلامة', en: 'Brand colour' },
      description: { ar: 'خلفية بلونك الأساسي', en: 'Your main colour behind it' },
      prompt:
        "A clean studio set with the background and surface in the brand's primary colour. The subject stands on a simple low platform, with soft even light and one or two small details in the accent colour.",
      colourBalance: true,
      sample: 'brand',
    },
    {
      key: 'white-studio',
      name: { ar: 'استوديو أبيض', en: 'White studio' },
      description: { ar: 'هادئ، لقوائم الطعام والمتاجر', en: 'Quiet, for menus and shops' },
      prompt:
        'A white studio background, soft even light and a gentle shadow under the subject. No props. Sharp, true-to-life colour and plenty of empty space.',
      sample: 'studio',
    },
    {
      key: 'warm-evening',
      name: { ar: 'مساء دافئ', en: 'Warm evening' },
      description: { ar: 'إضاءة خافتة للمساء', en: 'Low light, late hours' },
      prompt:
        'An evening scene with low warm light, a dark surface and softly blurred lights far behind. The subject is clearly lit and is the brightest thing in the image.',
      sample: 'evening',
    },
    {
      key: 'saudi-heritage',
      name: { ar: 'تراث سعودي', en: 'Saudi heritage' },
      description: { ar: 'أقواس طينية ونقش السدو', en: 'Clay arches and Sadu weave' },
      prompt:
        'A setting inspired by traditional Saudi architecture: warm clay walls, a simple arch and a woven textile with a Sadu-style geometric pattern. Respectful and modern, not a costume scene. No people, flags, religious symbols or writing.',
      sample: 'arch',
    },
  ]),
  /**
   * PR 4 (D-635) — THE LAYOUTS an offer design is put together with: where the
   * headline and the price or offer go. `kind` is one of the four the product
   * can draw; the names, the order and which are offered are configuration.
   */
  imageLayouts: imageLayoutsSchema.prefault([
    {
      key: 'headline-top',
      name: { ar: 'العنوان في الأعلى', en: 'Headline on top' },
      description: { ar: 'العنوان ثم السعر تحته', en: 'The headline, then the price under it' },
      kind: 'headline-top',
    },
    {
      key: 'corner-badge',
      name: { ar: 'شارة في الزاوية', en: 'Corner badge' },
      description: { ar: 'السعر في دائرة كبيرة', en: 'The price in a large circle' },
      kind: 'corner-badge',
    },
    {
      key: 'colour-strip',
      name: { ar: 'شريط ملوّن', en: 'Colour strip' },
      description: { ar: 'شريط بلونك الأساسي في الأسفل', en: 'A strip in your main colour' },
      kind: 'colour-strip',
    },
    {
      key: 'price-first',
      name: { ar: 'السعر أولًا', en: 'Price first' },
      description: { ar: 'السعر كبير والعنوان أصغر', en: 'A large price, a smaller headline' },
      kind: 'price-first',
    },
  ]),
});

/**
 * Brand Brain operational policy (Phase 5).
 *
 * CLAUDE.md §2.2: none of this may be hard-coded. What a customer may upload,
 * how long knowledge stays fresh, how long a persisted chat answer is kept
 * (D-78) and how text is chunked are all OPERATIONAL settings the owner tunes
 * without a release.
 *
 * WHAT IS DELIBERATELY NOT HERE: the per-area completion requirements. Those
 * are a PRODUCT definition of what "complete" means, and a tenant- or
 * plan-tunable version of them would make the same badge mean different things
 * to different customers. They live in `packages/brand-brain/src/areas.ts`.
 */
/*
 * PHASE 2C (Q19) — ONE KEY QUESTION: a short prompt in both languages and the
 * `itemKey` of the one fact that answers it. The keys are unique within a list,
 * so two questions can never be answered by the same fact by accident.
 */
const keyQuestion = z.object({
  key: z.string().regex(/^[a-z][a-z0-9_-]{0,39}$/),
  itemKey: z.string().regex(/^[a-z][a-z0-9_.-]{0,79}$/),
  prompt: z.object({ en: z.string().min(1).max(160), ar: z.string().min(1).max(160) }),
  /*
   * FIX PR 2c (B.4, r3 #21) — THE CHIP'S SHORT WORDING, optional. "What's
   * missing" draws each question as a one-row chip (area · label +), and the
   * full question did not fit. Where this is set the chip reads it and the
   * full question stays on hover; where it is not, the chip reads the question
   * as before. No default: the questions' wording is the owner's (D-357), so
   * the short one is too.
   */
  short: z.object({ en: z.string().min(1).max(40), ar: z.string().min(1).max(40) }).optional(),
});

const keyQuestionList = z
  .array(keyQuestion)
  .max(12)
  .superRefine((list, context) => {
    const keys = new Set<string>();
    const items = new Set<string>();
    for (const question of list) {
      if (keys.has(question.key) || items.has(question.itemKey)) {
        context.addIssue({
          code: z.ZodIssueCode.custom,
          message: `Question "${question.key}" repeats a key or an answering fact.`,
        });
      }
      keys.add(question.key);
      items.add(question.itemKey);
    }
  });

const KNOWLEDGE_AREAS = [
  'IDENTITY',
  'AUDIENCE',
  'TONE_OF_VOICE',
  'OFFERS',
  'PROOF_POINTS',
  'DO_DONT',
  'COMPETITORS',
  'GLOSSARY',
  'STRATEGY',
  'LEARNINGS',
] as const;

/** One question list per area, each defaulting to what `BRAND_BRAIN_QUESTIONS` holds. */
function keyQuestionAreas() {
  return Object.fromEntries(
    KNOWLEDGE_AREAS.map((area) => [
      area,
      keyQuestionList.default(
        (BRAND_BRAIN_QUESTIONS.areas[area] ?? []) as z.infer<typeof keyQuestionList>,
      ),
    ]),
  ) as Record<(typeof KNOWLEDGE_AREAS)[number], z.ZodDefault<typeof keyQuestionList>>;
}

const brandBrainSchema = z.object({
  upload: z
    .object({
      /**
       * Accepted media types. A list rather than a wildcard: extraction has to
       * KNOW a format to read it, and admitting one it cannot parse produces a
       * document that sits in FAILED forever.
       *
       * IMAGES ARE NOT ON THIS LIST, and that is a decision rather than an
       * omission (D-93). The only way to get text out of a PNG or a JPEG is
       * OCR, and no OCR option clears the bar this feature sets: the maintained
       * JavaScript engine fetches its language model over the network at run
       * time, its output is not reproducible across versions — which D-65
       * requires, because a citation recorded today must still point at the
       * same text next year — and its Arabic accuracy is far below its Latin
       * accuracy, so a bilingual product would be quietly writing mistranscribed
       * Arabic into approved brand knowledge. Refusing the upload is the honest
       * answer until an option exists that does not have those properties.
       *
       * An operator CAN add a type here, and extraction will then refuse it at
       * ingest with a customer-safe message rather than accepting a document it
       * cannot read.
       */
      allowedMimeTypes: z
        .array(z.string().min(1))
        .prefault([
          'application/pdf',
          'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
          'application/vnd.openxmlformats-officedocument.presentationml.presentation',
          'text/plain',
          'text/csv',
          'text/markdown',
        ]),
      /**
       * PHASE 2C-4 (D5): EXACTLY 20 MiB — `20 * 1024 * 1024` = 20,971,520
       * bytes, binary, never the decimal 20,000,000. A file of exactly this size
       * is accepted; one byte more is refused, and the refusal is recorded as a
       * FAILED source row with the reason `file_too_large`. The dashboard's
       * request-body ceiling sits above this so the file reaches the check;
       * that ceiling is transport, this is the rule.
       */
      maxFileBytes: z
        .number()
        .int()
        .positive()
        .default(20 * 1024 * 1024),
      /** Per-brand ceiling on live source documents. */
      maxDocumentsPerBrand: z.number().int().positive().default(200),
    })
    .prefault({}),

  ingestion: z
    .object({
      maxAttempts: z.number().int().min(1).max(10).default(3),
      /** Backoff before a failed job is retried. */
      retryBackoffSeconds: z.number().int().min(1).default(60),
      /** A job past this is stuck, and the sweep reconciles it. */
      stuckAfterSeconds: z.number().int().min(60).default(900),
      chunkTargetChars: z.number().int().min(200).max(8_000).default(1_200),
      chunkOverlapChars: z.number().int().min(0).max(2_000).default(150),
      /** Ceiling on chunks per document, so one huge upload cannot dominate. */
      maxChunksPerDocument: z.number().int().min(1).default(400),
    })
    .prefault({}),

  /*
   * EXTRACTION BOUNDS (Phase 5B).
   *
   * Every one of these exists because a customer upload is HOSTILE INPUT until
   * proven otherwise, and because the cost of parsing it is paid by the whole
   * platform. A PDF can declare fifty thousand pages; a 40 KB .docx can expand
   * to gigabytes; an XML part can nest until a scanner gives up. Unbounded, any
   * of those is a denial of service that one customer can aim at every other.
   *
   * They are configuration rather than constants for the usual reason: the
   * right ceiling depends on the hardware the workers run on, which is an
   * operator's fact and not a developer's (CLAUDE.md §2.2).
   */
  extraction: z
    .object({
      /** Pages read from one PDF. Pages past this are not read at all. */
      maxPages: z.number().int().min(1).max(5_000).default(300),
      /** Characters kept from one document, across every page or slide. */
      maxTextChars: z.number().int().min(1_000).default(2_000_000),
      /** Entries examined in one OOXML archive. */
      maxArchiveEntries: z.number().int().min(1).max(10_000).default(512),
      /** Total uncompressed bytes read from one archive. */
      maxArchiveBytes: z
        .number()
        .int()
        .min(1_024)
        .default(64 * 1024 * 1024),
      /**
       * Uncompressed-to-compressed ratio at which an archive is refused.
       *
       * A zip bomb IS this number: 42.zip is roughly 4,500,000:1. Real Office
       * documents sit between 2:1 and 20:1, so 200 refuses the attack with a
       * wide margin above anything legitimate.
       */
      maxCompressionRatio: z.number().int().min(2).max(10_000).default(200),
      /** Wall-clock ceiling on extracting one document. */
      timeoutMs: z
        .number()
        .int()
        .min(1_000)
        .max(10 * 60_000)
        .default(60_000),
    })
    .prefault({}),

  /*
   * OWNER, 2026-12-02 (D-619) — READING THE BRAND'S OWN WEBSITE. Only the
   * number of pages is a setting, and it can never pass 10. The reader's
   * safety limits (10 s and 2 MB a page, 3 redirects, https and public
   * addresses only, robots.txt) stay in code: they are bounds, not choices.
   */
  website: z
    .object({
      /** Pages read per website read, the home page included. */
      maxPages: z.number().int().min(1).max(10).default(6),
    })
    .prefault({}),

  knowledge: z
    .object({
      /** How long an ACTIVE item stays fresh before it is marked STALE. */
      reviewIntervalDays: z.number().int().min(1).default(180),
      /** Candidates below this confidence are never auto-surfaced as ready. */
      minimumCandidateConfidenceMilli: z.number().int().min(0).max(1000).default(400),
    })
    .prefault({}),

  chat: z
    .object({
      /**
       * D-78 RETENTION. Brand Brain chat is the first feature that persists
       * customer-visible AI output, so it owns the artifact and must declare
       * how long it keeps it. There is no "forever": the value is bounded, and
       * `purgeExpiredChatContent` clears bodies past it while leaving the
       * accounting intact.
       */
      retentionDays: z.number().int().min(1).max(3650).default(90),
      /** Retrieved knowledge items allowed into one answer context. */
      maxContextItems: z.number().int().min(1).max(100).default(12),
      /**
       * DEPRECATED (Phase 2C, Q14/Q20) and read by nothing. Kept so an activated
       * `brand-brain` document still validates. Raw document chunks never reach
       * an answer: Brand Brain grounds on approved facts only.
       */
      maxContextChunks: z.number().int().min(0).max(100).default(8),
      /** Total characters of grounding text. A context window is finite. */
      maxContextChars: z.number().int().min(500).default(12_000),
    })
    .prefault({}),

  /*
   * PHASE 2C (prototype v90 D4, C1) — THE REVIEW INBOX.
   *
   * A candidate's confidence reads High at or above `highMilli`, Medium at or
   * above `mediumMilli`, Low below it (the owner's D4 thresholds: 85 / 70).
   * "Accept the confident ones" offers candidates at or above
   * `confidentAcceptMilli` — never a conflict, always previewed and confirmed,
   * and always through the one review path.
   */
  review: z
    .object({
      highMilli: z.number().int().min(0).max(1000).default(850),
      mediumMilli: z.number().int().min(0).max(1000).default(700),
      confidentAcceptMilli: z.number().int().min(0).max(1000).default(850),
    })
    .refine((value) => value.mediumMilli <= value.highMilli, {
      message: 'Medium confidence cannot start above High.',
    })
    .prefault({}),

  /*
   * PHASE 2C (Q19, prototype v90 D3) — KEY QUESTIONS PER AREA.
   *
   * Completeness is "answered n of m" per area: no percentage, no overall
   * score. Each question names the `itemKey` of the one fact that answers it,
   * so answering is a lookup, never a guess. Offers questions depend on the
   * brand's industry: an industry names its set in `onboarding.industries`
   * (`offersQuestionSet`, D-329), and that set replaces the general Offers
   * list for that brand. An empty list asks nothing.
   */
  questions: z
    .object({
      areas: z.object(keyQuestionAreas()).prefault({}),
      offersSets: z
        .record(z.string().regex(/^[a-z][a-z0-9_-]{0,39}$/), keyQuestionList)
        .default(
          BRAND_BRAIN_QUESTIONS.offersSets as Record<string, z.infer<typeof keyQuestionList>>,
        ),
    })
    .prefault({}),
});

// --- Asset Library ----------------------------------------------------------

/**
 * The largest file size the schema can record: PostgreSQL `integer`.
 *
 * Named rather than inlined so the reason travels with the number. Raising it
 * is a MIGRATION — `asset.sizeBytes` and `asset_upload_session.declaredSizeBytes`
 * would both have to become `bigint` — not a configuration change.
 */
const MAX_STORED_FILE_BYTES = 2_147_483_647;

/**
 * Asset Library operational policy (Phase 5B-1).
 *
 * CLAUDE.md §2.2: none of this may be hard-coded. What a customer may upload,
 * how large a file may be, how many versions are kept, how long a download link
 * lives and how long a deleted object is retained are all OPERATIONAL settings
 * the owner tunes without a release — and every one of them depends on the
 * hardware and the storage vendor, which are an operator fact rather than a
 * developer one.
 *
 * WHAT IS DELIBERATELY NOT HERE. The STORAGE QUOTA. It is per-plan, it lives in
 * the `plans` document as `limit.storage_gb` (D-10), and it is resolved through
 * the entitlements engine like every other quota. Restating a ceiling here that
 * a plan already sets would be two limits for one question, and the stricter
 * one would win by accident rather than by design.
 */
const assetsSchema = z.object({
  upload: z
    .object({
      /**
       * Accepted media types, per asset kind.
       *
       * KEYED BY KIND rather than a flat list, because the kind decides what
       * the pipeline DOES: an image gets a thumbnail, a document does not, and
       * a font gets neither. A flat list would leave the mapping to be
       * re-derived in code from the MIME string, which is how a type ends up
       * accepted by the door and unhandled by the pipeline.
       *
       * IMAGES ARE ON THIS LIST, unlike `brand-brain`, and the difference is
       * the point rather than an inconsistency: D-93 refuses images as a
       * KNOWLEDGE SOURCE because the only way to get text out of one is OCR
       * and no OCR option clears that feature bar. An Asset Library does not
       * read its files — it stores, lists and serves them — so nothing about
       * D-93 applies. OCR remains unsupported and unbuilt.
       *
       * SVG IS ABSENT, and that is a decision. docs/SECURITY.md §11.5 requires
       * it to be sanitised or converted before it is ever served, because an
       * SVG is a script-bearing document. Nothing sanitises one yet, so
       * admitting it would mean storing an XSS payload the product promises to
       * neutralise and does not. An operator can add it, and the signature
       * check will still refuse a file whose bytes disagree.
       */
      allowedMimeTypes: z
        .object({
          image: z.array(z.string().min(1)).prefault(['image/png', 'image/jpeg', 'image/webp']),
          video: z.array(z.string().min(1)).prefault(['video/mp4', 'video/webm']),
          audio: z.array(z.string().min(1)).prefault(['audio/mpeg', 'audio/wav']),
          document: z
            .array(z.string().min(1))
            .prefault([
              'application/pdf',
              'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
              'application/vnd.openxmlformats-officedocument.presentationml.presentation',
              'text/plain',
              'text/csv',
              'text/markdown',
            ]),
          /*
           * Phase 2C-2 (D2): OTF and WOFF join TTF and WOFF2. A font COLLECTION
           * (`ttcf`) is never admitted, whatever an operator lists here: no
           * signature expectation exists for it.
           */
          font: z
            .array(z.string().min(1))
            .prefault(['font/woff2', 'font/woff', 'font/ttf', 'font/otf']),
        })
        .prefault({}),

      /**
       * Size ceiling per kind. A video is legitimately larger than a font, and
       * one ceiling for both would either refuse real video or admit a font
       * nobody should be storing.
       *
       * EVERY CEILING IS CAPPED AT WHAT THE COLUMN CAN HOLD. `asset.sizeBytes`
       * and `asset_upload_session.declaredSizeBytes` are 32-bit integers, so a
       * value above 2,147,483,647 is not a generous limit — it is an upload
       * that reaches the database and fails with "value out of range", which a
       * customer sees as an unexplained error and an operator has no way to
       * connect back to the number they typed.
       *
       * Refusing it at ACTIVATION turns that into a configuration error the
       * operator sees immediately, next to the field they are editing. Found by
       * the isolation suite, which set a ceiling above the range and got the
       * opaque failure.
       */
      maxFileBytes: z
        .object({
          image: z
            .number()
            .int()
            .positive()
            .max(MAX_STORED_FILE_BYTES)
            .default(25 * 1024 * 1024),
          video: z
            .number()
            .int()
            .positive()
            .max(MAX_STORED_FILE_BYTES)
            .default(500 * 1024 * 1024),
          audio: z
            .number()
            .int()
            .positive()
            .max(MAX_STORED_FILE_BYTES)
            .default(100 * 1024 * 1024),
          document: z
            .number()
            .int()
            .positive()
            .max(MAX_STORED_FILE_BYTES)
            .default(50 * 1024 * 1024),
          font: z
            .number()
            .int()
            .positive()
            .max(MAX_STORED_FILE_BYTES)
            // Phase 2C-2 (D2): exactly 5 MiB (5 × 1024 × 1024 bytes), not 5,000,000.
            .default(5 * 1024 * 1024),
        })
        .prefault({}),

      /** Per-brand ceiling on live assets, so one brand cannot fill a plan. */
      maxAssetsPerBrand: z.number().int().positive().default(5_000),
      /**
       * How long an initiated upload session may be completed within.
       *
       * SHORT ON PURPOSE. A session is a reserved storage key and a spent
       * quota check; one that lives for hours is a way to hold both without
       * uploading anything.
       */
      sessionTtlSeconds: z
        .number()
        .int()
        .min(60)
        .max(24 * 3600)
        .default(900),
      /** Ceiling on the length of a normalised file name. */
      maxFileNameLength: z.number().int().min(16).max(512).default(180),
      /** Ceiling on tags per asset, and on the length of one tag. */
      maxTagsPerAsset: z.number().int().min(0).max(100).default(20),
      maxTagLength: z.number().int().min(1).max(128).default(48),
      /** How deep the folder tree may nest. An unbounded tree is a recursion. */
      maxFolderDepth: z.number().int().min(1).max(20).default(6),
    })
    .prefault({}),

  versions: z
    .object({
      /**
       * Versions kept per asset, the current one included.
       *
       * A CEILING RATHER THAN "UNLIMITED", because every version is a stored
       * object that counts against the plan quota, and a customer who
       * re-uploads a working file forty times should not silently pay for
       * forty copies.
       */
      maxVersionsPerAsset: z.number().int().min(1).max(100).default(10),
    })
    .prefault({}),

  derivatives: z
    .object({
      /**
       * Which derivatives are produced, and how large they may be.
       *
       * BOUNDED AND APPROVED, never open-ended. Every derivative is work one
       * customer causes and the whole platform pays for, so the set is a
       * schema fact (`AssetDerivativeKind`) and the dimensions are an
       * operator setting.
       */
      thumbnailEnabled: z.boolean().default(true),
      thumbnailMaxEdgePx: z.number().int().min(16).max(2_048).default(320),
      previewEnabled: z.boolean().default(true),
      previewMaxEdgePx: z.number().int().min(64).max(8_192).default(1_280),
      /**
       * Ceiling on derivatives per asset.
       *
       * The database already allows one row per kind, so this is the SECOND
       * bound rather than the only one. It exists so an operator can turn the
       * whole pipeline down without editing the enum, and so the ceiling is
       * assertable in a test that does not have to provoke a unique violation.
       */
      maxPerAsset: z.number().int().min(0).max(10).default(2),
      /** Wall-clock ceiling on deriving one asset. */
      timeoutMs: z
        .number()
        .int()
        .min(1_000)
        .max(10 * 60_000)
        .default(60_000),
      /**
       * Owner, 2026-12-02 (D-617) — THE PIXEL CAP. An image whose header
       * declares more pixels than this is never decoded (a "decompression
       * bomb" is a small file that expands to gigabytes). It keeps no
       * thumbnail and shows its typed placeholder. 40 MP covers a full-frame
       * camera; the ceiling is `sharp`'s own default.
       */
      maxInputPixels: z.number().int().min(1_000_000).max(268_402_689).default(40_000_000),
    })
    .prefault({}),

  scanning: z
    .object({
      /**
       * Whether an asset must be scanned before it may become READY.
       *
       * TRUE BY DEFAULT, and turning it off is an operator decision that must
       * be deliberate. docs/SECURITY.md §11.3 requires scanning before an
       * asset becomes usable; the switch exists because an operator with no
       * scanner configured needs a way to say so explicitly rather than having
       * every upload sit in PENDING forever with no explanation.
       */
      required: z.boolean().default(true),
      /**
       * Which scanner the platform uses.
       *
       * - `mock` — deterministic, for development and tests. REFUSED in
       *   production (`createVirusScanner`), the fail-closed default.
       * - `none` — PR F (g), Q13, owner decision: the beta runs with file
       *   scanning OFF and accepts the risk. Uploads become usable without a
       *   scan and each one is recorded as `not_scanned`. Allowed only with
       *   `required: false`, so turning scanning off is said twice, on purpose.
       * - `scanii` — the hosted Scanii API, built and switched off. It needs
       *   `scanii.endpoint` here and the worker's `SCANII_API_KEY` /
       *   `SCANII_API_SECRET`; turning it on is configuration only.
       */
      provider: z.enum(['mock', 'none', 'scanii']).default('mock'),
      /**
       * Scanii's synchronous scan URL (e.g. its regional `/v2.2/files`). NO
       * DEFAULT: the region is the owner's choice and the URL is copied from
       * Scanii's own documentation, never assumed here.
       */
      scanii: z
        .object({
          endpoint: z
            .string()
            .url()
            .refine((value) => value.startsWith('https://'), 'Must be an https:// URL.')
            .nullable()
            .default(null),
        })
        .prefault({}),
      /** Wall-clock ceiling on scanning one asset. */
      timeoutMs: z
        .number()
        .int()
        .min(1_000)
        .max(10 * 60_000)
        .default(30_000),
    })
    .prefault({}),

  processing: z
    .object({
      maxAttempts: z.number().int().min(1).max(10).default(3),
      retryBackoffSeconds: z.number().int().min(1).default(60),
      /** A job past this is stuck, and the sweep reconciles it. */
      stuckAfterSeconds: z.number().int().min(60).default(900),
    })
    .prefault({}),

  download: z
    .object({
      /**
       * How long a signed download grant lives.
       *
       * SHORT, because a grant is a bearer capability: anyone holding the
       * token can fetch those bytes until it expires. Long enough that a
       * library page full of thumbnails does not start 404ing while the
       * customer reads it.
       */
      grantTtlSeconds: z
        .number()
        .int()
        .min(30)
        .max(24 * 3600)
        .default(300),
    })
    .prefault({}),

  retention: z
    .object({
      /**
       * How long a soft-deleted asset is recoverable before its objects and
       * derivatives are purged.
       *
       * U-08 recommends a 30-day grace after cancellation, and the same
       * reasoning applies to a deletion a person may regret. There is no
       * "forever": the value is bounded, and the purge is what stops a delete
       * button from being a promise the platform does not keep.
       */
      purgeDeletedAfterDays: z.number().int().min(1).max(365).default(30),
      /** How long an expired upload session and its partial bytes are kept. */
      purgeExpiredSessionsAfterHours: z.number().int().min(1).max(720).default(24),
    })
    .prefault({}),

  /**
   * PHASE 2C-2 (item 3) — THE BRAND FONTS LOOK & VOICE OFFERS.
   *
   * `catalogue` names the fonts BUNDLED with the application that brands may
   * choose (the files and their licences are packaging facts in
   * `@brandspace/shared` BUNDLED_FONTS; configuration can only select among
   * them). `defaults` are the fonts every slot falls back to. Uploaded fonts are
   * ordinary FONT assets; at most `maxUploadedPerLanguage` ACTIVE ones per brand
   * and language (owner: four).
   */
  brandFonts: z
    .object({
      catalogue: z
        .array(z.enum(BUNDLED_FONT_KEYS))
        .min(1)
        .prefault([...BUNDLED_FONT_KEYS])
        .refine((keys) => new Set(keys).size === keys.length, {
          message: 'A font is listed twice.',
        }),
      defaults: z
        .object({
          en: z.enum(BUNDLED_FONT_KEYS).default('inter'),
          ar: z.enum(BUNDLED_FONT_KEYS).default('cairo'),
        })
        .prefault({}),
      maxUploadedPerLanguage: z.number().int().min(0).max(4).default(4),
    })
    .prefault({})
    .superRefine((value, context) => {
      for (const language of ['en', 'ar'] as const) {
        const key = value.defaults[language];
        const font = BUNDLED_FONTS.find((candidate) => candidate.key === key);
        if (!font || font.language !== language) {
          context.addIssue({
            code: z.ZodIssueCode.custom,
            path: ['defaults', language],
            message: `The ${language} default must be a ${language} font.`,
          });
        } else if (!value.catalogue.includes(key)) {
          context.addIssue({
            code: z.ZodIssueCode.custom,
            path: ['defaults', language],
            message: 'A default font must be in the catalogue.',
          });
        }
      }
    }),
});

// --- Integrations -----------------------------------------------------------
function providerIntegrationSchema() {
  return z.object({
    activeProviderKey: z.string().nullable().default(null),
    providers: z
      .array(
        z.object({
          key: z.string().min(1),
          name: z.string().min(1),
          status: z.enum(['draft', 'validated', 'active', 'disabled']).default('draft'),
          settings: z
            .record(z.string(), z.union([z.string(), z.number(), z.boolean()]))
            .prefault({}),
          /** Every credential is a reference. A value here would be a defect. */
          secretRefs: z.record(z.string(), z.string()).prefault({}),
        }),
      )
      .prefault([]),
  });
}

const socialAppProviderKey = z.enum([
  'facebook',
  'instagram',
  'tiktok',
  'linkedin',
  'youtube',
  'x',
]);

const socialAppsSchema = z
  .object({
    applications: z
      .array(
        z.object({
          providerKey: socialAppProviderKey,
          appId: z.string().min(1),
          redirectUri: z.string().url(),
          scopes: z.array(z.string()).prefault([]),
          clientSecretRef: z.string().min(1).nullable().default(null),
          webhookSecretRef: z.string().min(1).nullable().default(null),
          status: z.enum(['draft', 'validated', 'active', 'disabled']).default('draft'),
          /**
           * CONNECTORS A (W2/W4 groundwork) — the adapter's own settings, as
           * named strings: the platform API version the owner pins, a login
           * configuration id. Generic on purpose: what each key means belongs
           * to the adapter that reads it, and NO SECRET goes here — a secret is
           * a `…SecretRef`, never a setting (CLAUDE.md §2.3).
           */
          settings: z
            .record(z.string().regex(/^[a-zA-Z][a-zA-Z0-9]{0,63}$/), z.string().max(500))
            .prefault({}),
          /**
           * D-505 O3 — ONE PLATFORM APP SERVING TWO PROVIDER KEYS (Facebook and
           * Instagram are one Meta app). The entry naming another here uses
           * THAT entry's secret references, so the one secret rotates once and
           * the two can never drift apart.
           */
          sharesCredentialWith: socialAppProviderKey.nullable().default(null),
        }),
      )
      .prefault([]),
    /**
     * CONNECTORS A (W10) — THE KEYS FOR THE PROVIDER-SUBJECT HASH.
     *
     * A connection stores `v<version>:` + HMAC-SHA256 of the platform's USER id,
     * never the id itself; the key is a Secret Service record, referenced here
     * and resolved only by the API. Every version that may still be on a stored
     * row stays listed, so a lookup can try each; `subjectHashVersion` is the
     * one new hashes are written with. Rotation is: add a version, make it
     * current, and remove the old one only once no row carries it.
     */
    subjectHashKeys: z
      .array(
        z.object({
          version: z.number().int().min(1).max(9_999),
          secretRef: z.string().min(1),
        }),
      )
      .prefault([]),
    subjectHashVersion: z.number().int().min(1).max(9_999).nullable().default(null),
  })
  .superRefine((value, context) => {
    const keys = new Set(value.applications.map((app) => app.providerKey));
    value.applications.forEach((app, index) => {
      const shared = app.sharesCredentialWith;
      if (shared === null) return;
      const target = value.applications.find((other) => other.providerKey === shared);
      const problem =
        shared === app.providerKey
          ? 'An application cannot share its own credential.'
          : !keys.has(shared)
            ? 'The application it shares a credential with is not configured.'
            : target?.sharesCredentialWith
              ? 'An application can only share the credential of one that holds its own.'
              : target?.appId !== app.appId
                ? 'Applications that share a credential must have the same app id.'
                : null;
      if (problem) {
        context.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['applications', index, 'sharesCredentialWith'],
          message: problem,
        });
      }
    });
    const versions = value.subjectHashKeys.map((key) => key.version);
    if (new Set(versions).size !== versions.length) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['subjectHashKeys'],
        message: 'Each subject-hash key version may appear once.',
      });
    }
    if (value.subjectHashVersion !== null && !versions.includes(value.subjectHashVersion)) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['subjectHashVersion'],
        message: 'The current subject-hash version must be one of the listed keys.',
      });
    }
  });

/**
 * Phase 6 — the PUBLISHING policy, and the half of it a customer may see.
 *
 * WHAT A PLATFORM CAN DO IS CONFIGURATION, NOT CODE (CLAUDE.md §2.2). Post
 * kinds, character ceilings, media counts, whether a first comment exists,
 * whether a post can be deleted — every one of these changes when a platform
 * changes its API, and every one of them is something the customer's own screen
 * has to state BEFORE they build something the platform will reject.
 *
 * CAPABILITIES ARE DECLARED, NEVER ASSUMED EQUAL. That is the rule
 * docs/SOCIAL-INTEGRATIONS.md §1.7 sets, and this schema is where it lives: the
 * UI is generated from these declarations, so an option a platform does not
 * support never appears rather than failing at publish time.
 *
 * NO CREDENTIAL IS IN HERE. App ids, client-secret refs and webhook-secret refs
 * stay in `integrations.social-apps`, which is not projected to tenants. What a
 * platform can do is public; what our app may do it with is not.
 */
const publishingPostKind = z.enum([
  'text',
  'image',
  'carousel',
  'video',
  'reel',
  'story',
  'article',
  'thread',
]);

/** One post kind's media rule. Null means "not checked". */
const publishingMediaRuleSchema = z.object({
  /** MIME types accepted, e.g. `image/jpeg`. Empty: any type the library publishes. */
  mimeTypes: z.array(z.string().regex(/^[a-z]+\/[a-z0-9.+-]+$/)).prefault([]),
  maxBytes: z.number().int().positive().nullable().default(null),
  minWidth: z.number().int().positive().nullable().default(null),
  maxWidth: z.number().int().positive().nullable().default(null),
  minHeight: z.number().int().positive().nullable().default(null),
  maxHeight: z.number().int().positive().nullable().default(null),
  /** Width ÷ height. */
  minAspectRatio: z.number().positive().nullable().default(null),
  maxAspectRatio: z.number().positive().nullable().default(null),
  minDurationSeconds: z.number().positive().nullable().default(null),
  maxDurationSeconds: z.number().positive().nullable().default(null),
  minItems: z.number().int().min(0).max(50).nullable().default(null),
  maxItems: z.number().int().min(0).max(50).nullable().default(null),
});

const publishingCapabilitySchema = z.object({
  /** Whether this provider may be connected at all right now. */
  enabled: z.boolean().default(false),
  /** Post shapes the platform accepts. The composer offers exactly these. */
  postKinds: z.array(publishingPostKind).prefault(['text']),
  maxBodyCharacters: z.number().int().positive().max(100_000).default(2_200),
  maxHashtags: z.number().int().min(0).max(100).default(30),
  maxMediaItems: z.number().int().min(0).max(50).default(10),
  supportsFirstComment: z.boolean().default(false),
  supportsDelete: z.boolean().default(false),
  /**
   * Whether the platform will schedule the post itself. FALSE everywhere in
   * this phase: BrandSpace holds the schedule, so a customer sees one calendar
   * rather than one per platform.
   */
  supportsNativeScheduling: z.boolean().default(false),
  /**
   * Whether the adapter can ask "did this post land?" after an uncertain
   * outcome. Where this is false, an indeterminate attempt is NEVER retried —
   * a duplicate post is worse than a missing one (docs/SOCIAL-INTEGRATIONS.md
   * §7.2).
   */
  supportsPostLookup: z.boolean().default(false),
  /** OAuth scopes requested at connection time. */
  scopes: z.array(z.string()).prefault([]),
  /** What kind of thing gets connected: page, profile, channel, organization. */
  targetKind: z.string().min(1).default('profile'),
  /**
   * CONNECTORS A (W3) — WHAT MEDIA EACH POST KIND ACCEPTS, refused before the
   * call with `MEDIA_INVALID` rather than by the platform. Keyed by post kind;
   * a kind with no entry, and any field left null, is not checked. Every value
   * is the owner's, read from the platform's own documentation (D-505): none
   * is a default here.
   */
  // v4: a record keyed by an enum requires every key; partial, as v3 read it (D-623).
  mediaRules: z.partialRecord(publishingPostKind, publishingMediaRuleSchema).prefault({}),
  /**
   * CONNECTORS A (W12) — the request budget publishing spends from, per
   * connected account. Null: no budget is enforced by us.
   */
  rateLimit: z
    .object({
      requestsPerWindow: z.number().int().positive().max(100_000),
      windowSeconds: z.number().int().positive().max(86_400),
    })
    .nullable()
    .default(null),
  /**
   * D-505 O1 — the platform FETCHES media from a URL rather than receiving the
   * bytes. When true, the pipeline mints a short-lived pre-signed GET URL for
   * exactly this post's assets (`publishing.media.fetchUrlTtlSeconds`); the
   * adapter never sees a storage key.
   */
  mediaByUrl: z.boolean().default(false),
  /**
   * CONNECTORS B — THE PLATFORM API VERSION every call for this provider is
   * pinned to (Meta: the Graph API version, `v26.0`). The owner moves it when
   * the platform deprecates one; it is never written in an adapter. Null: an
   * adapter that needs a version is not registered, so the provider cannot be
   * connected (D-533).
   */
  apiVersion: z
    .string()
    .regex(/^v[0-9]{1,3}(\.[0-9]{1,2})?$/)
    .nullable()
    .default(null),
  /**
   * CONNECTORS B — POSTS PER CONNECTED ACCOUNT PER ROLLING 24 HOURS that we
   * allow ourselves (Instagram's content-publishing limit). Checked against
   * the platform's own count immediately before a post is made public; a post
   * over it waits and retries rather than being refused by the platform.
   * Null: not checked by us. The platform's own figure, when it reports a
   * lower one, wins (D-533).
   */
  dailyPublishCap: z.number().int().min(1).max(1_000).nullable().default(null),
  /**
   * CONNECTORS B (owner, #81) — HOW LONG BEFORE THIS PLATFORM'S TOKEN EXPIRES
   * the account is shown as expiring, with the existing notice (the
   * integrations screen, publish readiness and Home's "needs you"). A platform
   * whose tokens last weeks wants days of warning: Instagram's long-lived
   * token lasts about 60 days. Null: `dispatch.expiringSoonHours`.
   */
  expiringSoonHours: z.number().int().min(1).max(2_160).nullable().default(null),
  /**
   * CONNECTORS C — EVERY POST GOES OUT TO THIS AUDIENCE, whatever the author
   * chose. `'private'` while TikTok has not audited the app: TikTok makes an
   * unaudited client's posts "Only me" (developers.tiktok.com/docs/en/
   * content-sharing-guidelines), so the post is sent that way and the Studio
   * offers only that. Going live after the audit is setting this to null —
   * configuration, not code (D-505).
   */
  forcedAudience: z.enum(['private']).nullable().default(null),
});

const publishingSchema = z.object({
  providers: z
    .object({
      facebook: publishingCapabilitySchema.prefault({}),
      instagram: publishingCapabilitySchema.prefault({}),
      tiktok: publishingCapabilitySchema.prefault({}),
      linkedin: publishingCapabilitySchema.prefault({}),
      x: publishingCapabilitySchema.prefault({}),
    })
    .prefault({}),

  oauth: z
    .object({
      /**
       * How long an authorization may stay in flight. Short on purpose: the
       * state row is a live CSRF token, and a long window is a long replay
       * window.
       */
      stateTtlSeconds: z.number().int().positive().max(3_600).default(600),
      /**
       * Connections a single workspace may hold. A ceiling rather than a plan
       * limit: the plan limit lives in `plans` and is enforced separately.
       */
      maxConnectionsPerWorkspace: z.number().int().positive().max(200).default(25),
    })
    .prefault({}),

  retry: z
    .object({
      maxAttempts: z.number().int().min(1).max(10).default(5),
      initialBackoffSeconds: z.number().int().positive().max(3_600).default(30),
      backoffMultiplier: z.number().min(1).max(10).default(2),
      maxBackoffSeconds: z.number().int().positive().max(86_400).default(1_800),
      /** Jitter spreads a thundering herd after a platform outage. */
      jitterRatio: z.number().min(0).max(1).default(0.2),
    })
    .prefault({}),

  dispatch: z
    .object({
      /**
       * How late a post may go out before we stop and ask. Beyond this the job
       * is held rather than published: a time-sensitive message posted six
       * hours late is worse than one not posted at all
       * (docs/SOCIAL-INTEGRATIONS.md §8).
       */
      latenessToleranceMinutes: z.number().int().positive().max(1_440).default(120),
      /** Slots a single reconciliation pass may claim. */
      sweepBatchSize: z.number().int().positive().max(500).default(50),
      /**
       * How long before expiry a token is refreshed. 0.75 of its lifetime, the
       * proactive refresh docs/SOCIAL-INTEGRATIONS.md §5 describes.
       */
      tokenRefreshAtLifetimeRatio: z.number().min(0.1).max(0.95).default(0.75),
      /**
       * How long a worker's claim on a job is believed (D-143).
       *
       * `execute()` moves a job to PUBLISHING BEFORE the external call, so a
       * worker that dies mid-flight leaves a row saying "we may have sent
       * this". Past this lease the claim is treated as dead and the job is
       * RECOVERED — verified where the provider can be asked, handed to a human
       * where it cannot. Never resent on the strength of a timer.
       *
       * It must comfortably exceed the slowest realistic provider call plus the
       * BullMQ lock duration; too short recovers a job a live worker still
       * holds, which is the one way this mechanism could itself cause a
       * duplicate. Fifteen minutes against a two-minute lock.
       */
      claimLeaseSeconds: z.number().int().positive().min(60).max(3_600).default(900),
      /** Stale claims examined per recovery pass. */
      staleClaimBatchSize: z.number().int().positive().max(500).default(50),
      /**
       * Q9 (D-332). How often a post waiting for an account to be RECONNECTED
       * looks again. It waits no longer than `latenessToleranceMinutes` in all,
       * then fails saying to reconnect the account.
       */
      reconnectRecheckSeconds: z.number().int().min(30).max(3_600).default(60),
      /**
       * CONNECTORS A (W14) — how long before its token expires a connection is
       * shown as "expiring soon". 24 hours is what the screen used before it
       * was configuration; a platform whose tokens last weeks wants days.
       */
      expiringSoonHours: z.number().int().min(1).max(2_160).default(24),
      /**
       * CONNECTORS A (W5) — A PUBLISH THE PLATFORM ACCEPTED BUT HAS NOT
       * FINISHED is asked about again every `publishPollSeconds`, for at most
       * `publishPollMaxMinutes` from when it was sent; after that it waits for
       * a person, exactly like any outcome we cannot confirm. Never resent.
       */
      publishPollSeconds: z.number().int().min(10).max(3_600).default(30),
      publishPollMaxMinutes: z.number().int().min(1).max(1_440).default(60),
    })
    .prefault({}),

  media: z
    .object({
      /**
       * D-505 O1 — the lifetime of a pre-signed media URL the pipeline mints
       * for a platform that fetches media itself. Fifteen minutes: long enough
       * for the platform to fetch, short enough that a leaked URL is soon dead.
       */
      fetchUrlTtlSeconds: z.number().int().min(60).max(3_600).default(900),
    })
    .prefault({}),

  /**
   * CONNECTORS B — VERIFIED DELIVERIES FROM A PLATFORM (webhooks, deauthorize
   * and data-deletion callbacks), kept in `social_inbound_event`.
   */
  inbound: z
    .object({
      /**
       * How long a FINISHED delivery (processed, ignored or failed) is kept
       * before the maintenance sweep deletes it. Long enough to answer "did
       * Meta tell us?" in a support case; short because it serves nothing
       * after that. A delivery still waiting or being processed is never
       * purged. A data-deletion request outlives its delivery.
       */
      retentionDays: z.number().int().min(1).max(365).default(30),
      /** Deliveries deleted per purge pass. */
      purgeBatchSize: z.number().int().positive().max(10_000).default(500),
      /**
       * CONNECTORS B — deliveries the maintenance sweep claims and acts on per
       * pass (a deauthorize or data-deletion request disables or erases the
       * connections it names).
       */
      processBatchSize: z.number().int().positive().max(1_000).default(50),
      /**
       * How many times one delivery is tried before it is left FAILED for a
       * person (a failed delivery is never silently dropped: it stays listed
       * until the retention purge).
       */
      maxAttempts: z.number().int().min(1).max(100).default(10),
      /**
       * CONNECTORS C — how far a signed delivery's own timestamp may be from
       * our clock (TikTok's `TikTok-Signature: t=…`). Older or newer is refused
       * even with a good signature, so a captured delivery cannot be replayed
       * later. TikTok names no window; five minutes is ours.
       */
      signatureToleranceSeconds: z.number().int().min(30).max(3_600).default(300),
    })
    .prefault({}),
});

// --- Phase 7: Analytics, Copilot and Automations ----------------------------

/**
 * Analytics ingestion, presentation and retention policy (Phase 7).
 *
 * CLAUDE.md §2.2 again, and this domain is unusually dense with owner decisions
 * because almost every number in an ingestion pipeline is one: how often to ask
 * a platform, how far back to go, when a figure stops being current, how long to
 * keep it, and how large an export a customer may pull. None of it is a
 * developer's choice, and every one of them changes with the hardware, the
 * platform's own limits and the commercial promise.
 *
 * WHAT IS DELIBERATELY NOT HERE:
 *
 *   - THE METRIC VOCABULARY. Metric keys and their units are CODE
 *     (packages/analytics/src/metrics.ts) for the reason AI task keys are:
 *     application code asks for `engagement_rate` by name, and an operator
 *     renaming it would break the anomaly detector rather than retune it.
 *   - THE ANALYTICS RETENTION CEILING PER PLAN. `limit.analytics_retention_days`
 *     lives in `plans` (D-10) and is resolved through the entitlements engine.
 *     `retention.maxRetentionDays` here is the PLATFORM ceiling; the stricter of
 *     the two wins, and the plan is the one that varies by customer.
 *   - ANY CREDENTIAL. Analytics reads a CUSTOMER token from `social_credential`,
 *     resolved on the worker. Nothing about a credential appears in
 *     configuration, projected or otherwise.
 */
const analyticsSchema = z.object({
  ingestion: z
    .object({
      /**
       * How often a connection's recent window is refreshed, per granularity.
       *
       * Daily figures settle slowly — a platform revises yesterday's numbers for
       * hours — so asking every few minutes spends a rate limit to learn
       * nothing. Hourly figures move faster and are asked for more often.
       */
      dailyIntervalMinutes: z.number().int().min(5).max(1_440).default(180),
      hourlyIntervalMinutes: z.number().int().min(5).max(1_440).default(60),
      /**
       * The trailing window a scheduled pull re-asks for.
       *
       * NOT "since we last looked". Platforms revise recent figures for days,
       * and a cursor that only ever moved forward would freeze the first,
       * lowest reading of every day for ever. Re-asking a short trailing window
       * is what lets a revision land — and the idempotent upsert is what makes
       * re-asking free.
       */
      refreshWindowDays: z.number().int().min(1).max(30).default(3),
      /** Post subjects asked about in one provider request. */
      subjectsPerRequest: z.number().int().min(1).max(200).default(25),
      /** Cursors a single scheduling pass may claim. */
      claimBatchSize: z.number().int().min(1).max(500).default(25),
      /**
       * How long a claim on a cursor is believed.
       *
       * Past this lease the claim is treated as abandoned and another pass may
       * take it — the same mechanism, and the same hazard, as D-143's publish
       * claim: too short recovers a cursor a live worker still holds. Generous
       * against a pull measured in seconds.
       */
      claimLeaseSeconds: z.number().int().min(60).max(3_600).default(600),
      /**
       * The share of a provider's request budget that analytics may NOT spend,
       * in parts per mille. Publishing may spend it; a chart may wait.
       */
      publishingReserveMilli: z.number().int().min(0).max(900).default(250),
    })
    .prefault({}),

  backfill: z
    .object({
      /** Whether a newly connected account is backfilled at all. */
      enabled: z.boolean().default(true),
      /**
       * BOUNDED, and the bound matters. An unbounded backfill against a
       * platform that answers for two years is a rate limit spent for a chart
       * nobody asked for, and a bill in provider quota rather than in money.
       * The adapter's own `maxBackfillDays` narrows this further per platform.
       */
      maxDays: z.number().int().min(1).max(730).default(90),
      /** Days fetched per backfill pass, so one account cannot monopolise. */
      daysPerPass: z.number().int().min(1).max(90).default(7),
    })
    .prefault({}),

  freshness: z
    .object({
      /** Within this, a figure is FRESH and the screen says nothing. */
      freshWithinMinutes: z.number().int().min(5).max(10_080).default(360),
      /** Past this, a figure is STALE and every surface drawing it must say so. */
      staleAfterMinutes: z.number().int().min(15).max(43_200).default(1_440),
    })
    .prefault({}),

  retry: z
    .object({
      maxConsecutiveFailures: z.number().int().min(1).max(50).default(8),
      initialBackoffSeconds: z.number().int().min(1).max(3_600).default(60),
      backoffMultiplier: z.number().min(1).max(10).default(2),
      maxBackoffSeconds: z.number().int().min(60).max(86_400).default(7_200),
      /** Jitter spreads a thundering herd after a platform outage. */
      jitterRatio: z.number().min(0).max(1).default(0.2),
    })
    .prefault({}),

  anomaly: z
    .object({
      /**
       * How far from the baseline a value must sit before it is called
       * anomalous, in parts per mille of the baseline.
       *
       * A THRESHOLD IS NOT A MYSTERY. Every anomaly this product reports carries
       * the baseline, the window it was computed over and the observed change,
       * so a customer can disagree with it. This number is what "unusual" means,
       * and it is an owner's judgement rather than a developer's.
       */
      deviationThresholdMilli: z.number().int().min(100).max(10_000).default(500),
      /** Periods the baseline is averaged over. Fewer than this, no anomaly. */
      baselinePeriods: z.number().int().min(3).max(90).default(14),
      /**
       * Below this baseline value, no anomaly is reported at all. A post that
       * went from 2 impressions to 6 is not a 200% surge; it is noise, and
       * calling it a surge is how an insights feed becomes unreadable.
       */
      minimumBaselineValue: z.number().int().min(0).max(1_000_000).default(50),
    })
    .prefault({}),

  explain: z
    .object({
      /** Evidence rows allowed into one explanation's context. */
      maxEvidenceItems: z.number().int().min(1).max(200).default(24),
      /**
       * The minimum evidence an explanation may be attempted on.
       *
       * BELOW IT, NOTHING IS GENERATED AND NOTHING IS CHARGED. A model asked to
       * explain three numbers will produce a confident paragraph about three
       * numbers, and a customer cannot tell that from insight. The honest answer
       * is that there is not enough data yet, and it costs nothing to give.
       */
      minEvidenceItems: z.number().int().min(1).max(50).default(4),
      /** Days of history one explanation may range over. */
      maxWindowDays: z.number().int().min(1).max(400).default(92),
    })
    .prefault({}),

  export: z
    .object({
      /** The widest date range one export may cover. */
      maxWindowDays: z.number().int().min(1).max(400).default(92),
      /** The most rows one export may contain. A bound, not a promise. */
      maxRows: z.number().int().min(100).max(1_000_000).default(50_000),
    })
    .prefault({}),

  retention: z
    .object({
      /**
       * The PLATFORM ceiling on how long observations are kept. The PLAN's
       * `limit.analytics_retention_days` narrows it per customer, and the
       * stricter of the two wins.
       */
      maxRetentionDays: z.number().int().min(30).max(3_650).default(730),
      /** How long an ingestion RUN record is kept. Operations evidence, not data. */
      runRetentionDays: z.number().int().min(1).max(365).default(30),
      /** How long a generated insight is kept before it is purged (D-116/D-117). */
      insightRetentionDays: z.number().int().min(1).max(3_650).default(180),
      /** Rows a single pruning pass may remove. */
      pruneBatchSize: z.number().int().min(1).max(100_000).default(5_000),
    })
    .prefault({}),

  /**
   * How long "Not now" hides a noticed card on Home, in days (D-496, Q4). The
   * insight keeps its status; it is only left out until `snoozedUntil` passes.
   * The default is the prototype's "We will remind you in a week".
   */
  insightSnoozeDays: z.number().int().min(1).max(90).default(7),
});

/**
 * AI Copilot policy (Phase 7).
 *
 * THE CONFIRMATION REQUIREMENT IS NOT HERE, AND THAT IS THE POINT. CLAUDE.md
 * §2.5 and A-17 say the Copilot may never silently perform an external or
 * destructive action; a configuration key that could switch that off would make
 * a permanent product rule an operator setting. It is a CHECK constraint on
 * `copilot_action_plan` instead. What an operator legitimately tunes is how LONG
 * a confirmation stays valid, how large a plan may be, and how much of a
 * conversation is kept — all of which are below.
 */
const copilotSchema = z.object({
  plans: z
    .object({
      /**
       * Steps one plan may contain. A ceiling, because a plan a person cannot
       * read is a plan they cannot meaningfully confirm.
       */
      maxSteps: z.number().int().min(1).max(50).default(8),
      /**
       * How long a confirmation stays valid.
       *
       * SHORT ON PURPOSE. The token is a live authorization to change tenant
       * state, and a long window is a long replay window — the same reasoning
       * `publishing.oauth.stateTtlSeconds` carries.
       */
      confirmationTtlSeconds: z.number().int().min(30).max(3_600).default(600),
      /** How long after execution the undo path stays open. */
      undoWindowSeconds: z.number().int().min(60).max(86_400).default(3_600),
      /** Plans one member may have awaiting confirmation at once. */
      maxOpenPlansPerUser: z.number().int().min(1).max(50).default(5),
    })
    .prefault({}),

  conversation: z
    .object({
      /** Turns kept as context for the next turn. A context window is finite. */
      maxContextMessages: z.number().int().min(1).max(50).default(10),
      /** Total characters of grounding text allowed into one turn. */
      maxContextChars: z.number().int().min(500).max(200_000).default(16_000),
      /** The longest request a customer may send. */
      maxRequestChars: z.number().int().min(10).max(20_000).default(2_000),
      /**
       * D-116 / D-117 RETENTION. The Copilot persists what a customer asked and
       * what they were told, so it owns the artifact and must declare how long
       * it keeps it. There is no "forever".
       */
      retentionDays: z.number().int().min(1).max(3_650).default(90),
    })
    .prefault({}),

  /*
   * PR A (smart Copilot, D-604/D-605) — THE TOOL LOOP.
   *
   * `maxRounds`: model calls one message may make (each read is a round); the
   * last one is asked to answer with no tools, so a message always ends.
   * `maxInputTokensPerMessage`: the cap on what one message sends in total.
   * `autoSpendLimitCredits`: the credits the Copilot may spend on images in ONE
   * message without a confirmation card (owner: "credit spend above a
   * threshold you propose"). Above it, the image is proposed and waits for the
   * person, like scheduling. Whole credits, as customers see them.
   */
  agent: z
    .object({
      maxRounds: z.number().int().min(1).max(12).default(3),
      /*
       * Owner condition (2026-11-11): the input tokens ONE message may send,
       * across all its rounds, counted conservatively (non-Latin text at 1.5
       * characters a token, the rest at 3; an image at 3,000). With 3 rounds
       * of 1,200 output tokens on gpt-5.4 this holds the worst case at
       * $0.114 against 4 credits ($0.232): a 50.9% margin.
       */
      maxInputTokensPerMessage: z.number().int().min(8_000).max(400_000).default(24_000),
      autoSpendLimitCredits: z.number().int().min(0).max(1_000).default(30),
    })
    .prefault({}),
});

/**
 * Automation engine policy (Phase 7).
 *
 * WHAT IS DELIBERATELY NOT CONFIGURABLE: the trigger, condition and action
 * REGISTRIES. They are closed sets in code (packages/automation/src/registry.ts),
 * because a configurable action list is one migration away from an arbitrary
 * webhook, and an arbitrary webhook is customer-controlled egress from a
 * multi-tenant platform. The same reasoning keeps
 * `requiresConfirmationForExternal` out of configuration and in a CHECK
 * constraint.
 */
const automationsSchema = z.object({
  limits: z
    .object({
      /** Rules one workspace may hold. A ceiling, not a plan limit. */
      maxRulesPerWorkspace: z.number().int().min(1).max(1_000).default(50),
      maxRulesPerBrand: z.number().int().min(1).max(500).default(20),
      /** The platform ceiling on a rule's own daily run limit. */
      maxRunsPerRulePerDay: z.number().int().min(1).max(10_000).default(50),
      /** Conditions one rule may carry, so evaluation stays bounded. */
      maxConditionsPerRule: z.number().int().min(1).max(20).default(5),
    })
    .prefault({}),

  execution: z
    .object({
      /**
       * How long an AWAITING_CONFIRMATION run stays open before it expires.
       *
       * An external action proposed on Monday and confirmed on Friday is an
       * action nobody remembers agreeing to. Longer than the Copilot's window
       * because an automation fires without anyone watching.
       */
      confirmationTtlSeconds: z.number().int().min(300).max(604_800).default(86_400),
      /** Runs a single sweeping pass may dispatch. */
      dispatchBatchSize: z.number().int().min(1).max(500).default(50),
      /** How long a run may hold its claim before it is treated as abandoned. */
      claimLeaseSeconds: z.number().int().min(60).max(3_600).default(300),
      /** How long a completed run record is kept. */
      runRetentionDays: z.number().int().min(1).max(365).default(90),
      /**
       * PHASE 2B-3 PR 6 — how many times the AI executor claims one run
       * (DRAFT_IDEAS) before it gives up: FAILED `ai_unavailable`, nothing
       * charged, the cap slot given back. M5b's CHECK bounds attempts at 20.
       */
      aiMaxAttempts: z.number().int().min(1).max(10).default(3),
      /** PHASE 2B-3 PR 6 — runs one AI executor pass claims, platform-wide. */
      aiExecutionBatchSize: z.number().int().min(1).max(100).default(10),
    })
    .prefault({}),

  /*
   * PHASE 2B-3 PR 4 — THE ANALYTICS EVENTS' OPERATOR THRESHOLDS (report §30).
   *
   * NO DEFAULTS, ON PURPOSE. An unset value means the event is not evaluated
   * and the authoring screen shows it as not set up: a platform that guessed a
   * "normal" engagement baseline would fire for a brand with ten likes a week
   * and stay silent for one with ten thousand. What the events MEAN (a 20%
   * drop, the top 10%) is not here — it is the typed registry's (owner
   * decision, report §34 item 5).
   */
  events: z
    .object({
      weeklyEngagementDrop: z
        .object({
          /** The prior week's engagements must reach this before a drop is judged. */
          minBaseline: z.number().int().min(1).max(1_000_000_000).optional(),
        })
        .prefault({}),
      topPost: z
        .object({
          /** N: posts first published in the last N days are ranked. */
          populationDays: z.number().int().min(1).max(365).optional(),
          /** A post needs at least this many impressions to be ranked at all. */
          minImpressions: z.number().int().min(1).max(1_000_000_000).optional(),
          /** Fewer ranked posts than this and nothing is judged. */
          minPopulation: z.number().int().min(1).max(10_000).optional(),
        })
        .prefault({}),
    })
    .prefault({}),
});

// --- Messaging, website, operations ----------------------------------------
const templatesSchema = z.object({
  templates: z
    .array(
      z.object({
        key: z.string().min(1),
        channel: z.enum(['email', 'in_app', 'sms', 'whatsapp', 'push']),
        subject: localizedText,
        body: localizedText,
        status: z.enum(['draft', 'active']).default('draft'),
      }),
    )
    .prefault([]),
});

const websiteSchema = z.object({
  siteName: localizedText.prefault({ ar: 'Brandspace', en: 'Brandspace' }),
  defaultLocale: z.enum(['ar', 'en']).default('ar'),
  announcement: localizedText.nullable().default(null),
  pages: z
    .array(
      z.object({
        slug: z.string().min(1),
        title: localizedText,
        published: z.boolean().default(false),
      }),
    )
    .prefault([]),
});

// --- Commerce (Phase 9) ------------------------------------------------------
/*
 * THE COMMERCIAL GEOGRAPHY OF THE PRODUCT — currencies, markets, tax policies,
 * credit packs, dunning and the invoice's legal identity.
 *
 * WHY IT IS ONE DOMAIN. Every value here answers "what do we sell, where, in
 * what money, under whose tax rules" — an owner's commercial decision, not an
 * engineer's (CLAUDE.md §2.2). Splitting it would mean a plan could be sellable
 * in a market whose currency had been retired, because the two documents would
 * activate independently.
 *
 * WHAT IS DELIBERATELY ABSENT. No payment provider is named, no percentage is
 * presented as a universal tax, and NO CURRENCY IS A DEFAULT. There is no
 * `defaultCurrency` field anywhere in this schema: a workspace's currency is
 * chosen explicitly during onboarding and stored on the workspace (D-194), and
 * a field here would be exactly the silent assumption that decision removed.
 */
const commerceCurrencySchema = z.object({
  code: z.string().length(3),
  name: localizedText,
  /**
   * How many decimal digits this currency's minor unit has.
   *
   * NOT ASSUMED TO BE 2. KWD, BHD and OMR are three-digit currencies, and code
   * that assumed two would be wrong about the price in three of the seven
   * launch markets. `Money` reads this and refuses to combine amounts whose
   * scales disagree.
   */
  minorUnitDigits: z.number().int().min(0).max(4),
  status: z.enum(['active', 'inactive']).default('inactive'),
  sortOrder: z.number().int().nonnegative().default(0),
});

const commerceTaxPolicySchema = z.object({
  key: z.string().min(1),
  name: localizedText,
  /**
   * `none` — nothing is added and no tax line is written.
   * `exclusive` — tax is added on top of the subtotal.
   * `inclusive` — the price already contains the tax, which is shown separately.
   *
   * NO JURISDICTION IS NAMED and no rate is a default. A percentage in source
   * would be this file deciding a country's tax law (§32 of the Phase 9 brief),
   * and the platform sells in several.
   */
  mode: z.enum(['none', 'exclusive', 'inclusive']).default('none'),
  /** Basis points — 1500 is 15%. Integer, because a tax total is not a float. */
  rateBasisPoints: z.number().int().min(0).max(100_000).default(0),
  /** What the customer's own tax identifier is CALLED here, if one is collected. */
  taxIdLabel: localizedText.nullable().default(null),
  taxIdRequired: z.boolean().default(false),
  /** Printed on the invoice under the totals. Owner text, never generated. */
  invoiceNote: localizedText.nullable().default(null),
});

const commerceMarketSchema = z.object({
  /** ISO 3166-1 alpha-2. */
  country: z.string().length(2),
  name: localizedText,
  /**
   * The currencies a customer in this country may CHOOSE from.
   *
   * A list, never a single value: the country may narrow what is offered, but
   * it must not pick for the customer (§4 of the Phase 9 brief). An onboarding
   * screen shows these and requires an explicit selection.
   */
  currencies: z.array(z.string().length(3)).prefault([]),
  /**
   * Which plans are sellable here. `null` means every active plan.
   *
   * THIS IS HOW A PLAN IS AVAILABLE IN ONE MARKET AND NOT ANOTHER, and it is
   * configuration precisely so the answer is not a conditional inside a React
   * component (§33).
   */
  planKeys: z.array(z.string().min(1)).nullable().default(null),
  taxPolicyKey: z.string().min(1).nullable().default(null),
  status: z.enum(['active', 'inactive']).default('inactive'),
});

const commerceCreditPackSchema = z.object({
  key: z.string().min(1),
  name: localizedText,
  description: localizedText.nullable().default(null),
  /** Whole credits granted by one purchase. */
  credits: z.number().int().positive(),
  prices: z
    .array(
      z.object({
        currency: z.string().length(3),
        amountMinor: z.number().int().nonnegative(),
      }),
    )
    .prefault([]),
  /** `null` means every market. Otherwise the ISO-2 countries it is sold in. */
  countries: z.array(z.string().length(2)).nullable().default(null),
  /**
   * D-12: purchased packs expire after twelve months. Kept configurable and
   * nullable — `null` is a non-expiring pack, which the decision allows.
   */
  expiryDays: z.number().int().positive().nullable().default(365),
  status: z.enum(['draft', 'active', 'retired']).default('draft'),
  sortOrder: z.number().int().nonnegative().default(0),
});

const commerceSchema = z.object({
  /*
   * PR F (a), Q6 — WHETHER ANY PAYMENT SURFACE EXISTS AT ALL.
   *
   * Off by default and off for the beta: no payment provider is chosen
   * (D-204), so a "Buy" button could only ever fail. While it is off the
   * customer sees no price, plan picker, credit pack, invoice, accounting
   * export, cancel or resume, no "Upgrade" or "Top up" wording, and every
   * checkout and subscription route answers the same 404 an unknown path
   * does. The trial, its limits and its usage stay visible. The prices
   * themselves stay configured (Q6): a trial still needs one in the
   * workspace's currency, and turning this on later is configuration only.
   */
  payments: z
    .object({
      enabled: z.boolean().default(false),
    })
    .prefault({}),
  currencies: z.array(commerceCurrencySchema).prefault([]),
  markets: z.array(commerceMarketSchema).prefault([]),
  taxPolicies: z.array(commerceTaxPolicySchema).prefault([]),
  creditPacks: z.array(commerceCreditPackSchema).prefault([]),

  /**
   * Which payment provider serves which market.
   *
   * The ADAPTER KEY only. Credentials live in the Secret Service and the
   * provider's own settings live in `integrations.payment`; a key here is a
   * routing decision (docs/BILLING-AND-CREDITS.md §1.1). D-204 leaves the
   * production vendor unchosen, so the only key this resolves to before Phase
   * 10 is the development adapter.
   */
  providerRouting: z
    .array(
      z.object({
        providerKey: z.string().min(1),
        countries: z.array(z.string().length(2)).nullable().default(null),
        currencies: z.array(z.string().length(3)).nullable().default(null),
        priority: z.number().int().nonnegative().default(0),
      }),
    )
    .prefault([]),

  checkout: z
    .object({
      /** How long a hosted session stays usable before it must be re-created. */
      sessionTtlMinutes: z.number().int().min(5).max(1_440).default(60),
      /**
       * Whether a returning browser may be shown "payment received".
       *
       * ALWAYS FALSE AND NOT MEANT TO BE CHANGED — the redirect is a navigation
       * event, not money (§22). It is a field so the refusal is visible in the
       * document an operator reads, rather than an unstated assumption.
       */
      trustBrowserRedirect: z.literal(false).default(false),
    })
    .prefault({}),

  dunning: z
    .object({
      /** Days after the failure on which a retry is attempted. */
      retryOffsetDays: z.array(z.number().int().min(0).max(90)).prefault([1, 3, 5, 7]),
      /** How long full access continues after the first failure. */
      graceDays: z.number().int().min(0).max(90).default(7),
      /** Days suspended before the subscription is cancelled outright. */
      cancelAfterSuspendedDays: z.number().int().min(1).max(365).default(30),
    })
    .prefault({}),

  invoice: z
    .object({
      /** Prefix for the human-readable number — `BS` gives `BS-2026-000001`. */
      numberPrefix: z.string().min(1).max(8).default('BS'),
      /*
       * A SEPARATE SERIES FOR CREDIT NOTES. Sharing one counter would interleave
       * corrections into the sales series and make it non-contiguous, which is
       * exactly what a gapless series is required not to be.
       */
      creditNotePrefix: z.string().min(1).max(8).default('BSCN'),
      numberPadding: z.number().int().min(4).max(12).default(6),
      /** The seller. Owner text: the legal entity is D-05 and still open. */
      legalName: localizedText.nullable().default(null),
      address: localizedText.nullable().default(null),
      taxRegistrationNumber: z.string().min(1).nullable().default(null),
      footerNote: localizedText.nullable().default(null),
    })
    .prefault({}),
});

// --- Onboarding (Phase 9) ----------------------------------------------------
/*
 * THE RULES OF JOINING — what a new account must provide, prove and accept.
 *
 * WHY THESE ARE SETTINGS AND NOT CODE. Whether signup is open, how long a
 * verification link lives, how strong a password must be, which legal documents
 * must be accepted and at which version, and whether a customer may enrol a
 * second factor are all owner decisions that change without a deployment
 * (CLAUDE.md §2.2). A minimum password length written as a constant is a policy
 * nobody can change; written here it is one an owner can raise on a Tuesday.
 *
 * WHAT IS DELIBERATELY ABSENT. No country, no locale, no timezone and no
 * currency (D-194). Onboarding ASKS for all four; it does not carry a default
 * for any of them, and a field here would be exactly the silent assumption that
 * decision removed.
 */
const onboardingSchema = z.object({
  signup: z
    .object({
      /** Closed means invitation only. The public form says so rather than failing. */
      open: z.boolean().default(true),
      /*
       * A FLOOR, NOT A COMPOSITION RULE. Length is the property that actually
       * resists guessing; forced symbol classes mostly produce `Password1!`.
       */
      minPasswordLength: z
        .number()
        .int()
        .min(ABSOLUTE_MIN_PASSWORD_LENGTH)
        .max(ABSOLUTE_MAX_PASSWORD_LENGTH)
        .default(ABSOLUTE_MIN_PASSWORD_LENGTH),
      /** How long a verification link is good for. */
      verificationTtlMinutes: z.number().int().min(15).max(10_080).default(1_440),
      /** How often a customer may ask for another one. */
      verificationResendCooldownSeconds: z.number().int().min(30).max(3_600).default(120),
      /** How many links may be issued to one address in an hour. */
      verificationsPerHour: z.number().int().min(1).max(20).default(5),
    })
    .prefault({}),

  /*
   * THE DOCUMENTS A PERSON MUST ACCEPT, AND AT WHICH VERSION.
   *
   * VERSIONED, because "they agreed to the terms" is not a fact unless it says
   * WHICH terms. Publishing a new version makes the acceptance stale by
   * construction rather than by anyone remembering to re-ask.
   */
  legalDocuments: z
    .array(
      z.object({
        key: z.string().min(1).max(64),
        title: localizedText,
        version: z.string().min(1).max(32),
        url: localizedText.nullable().default(null),
        required: z.boolean().default(true),
        /**
         * PR F, Q11 — the owner's mark that a lawyer has reviewed this
         * version. Until it is set, the Control Center's readiness check reads
         * "draft, legal review pending" (it does not block the closed beta).
         * Publishing a new version means setting it again.
         */
        reviewed: z.boolean().default(false),
      }),
    )
    .prefault([]),

  /*
   * ABUSE CEILINGS FOR THE AUTHENTICATION SURFACE — Phase 4, F-19.
   *
   * CONFIGURATION, NOT CONSTANTS, for the reason CLAUDE.md §2.2 gives: a
   * ceiling an owner cannot move is a ceiling that gets removed from the code
   * the first time it is inconvenient. The schema's defaults are deliberately
   * generous enough that no honest person meets them and tight enough that a
   * script does immediately.
   *
   * TWO DIMENSIONS, AND BOTH ARE NEEDED. Per-account stops one address being
   * ground down; per-source stops one attacker spreading a few attempts each
   * across thousands of accounts, which is the shape F-19 describes and which
   * the existing lockout cannot see. Neither subsumes the other.
   */
  abuse: z
    .object({
      /** The window every ceiling below is counted over. */
      windowSeconds: z.number().int().min(30).max(3_600).default(300),
      /** Failed sign-ins from one source address before it is refused. */
      signInPerIp: z.number().int().min(3).max(500).default(30),
      /** Sign-in attempts against ONE address, whatever their source. */
      signInPerAccount: z.number().int().min(3).max(200).default(15),
      /** Accounts one source may try to create. */
      signUpPerIp: z.number().int().min(1).max(200).default(10),
      /** Password-reset requests one source may make. */
      passwordResetPerIp: z.number().int().min(1).max(200).default(10),
      /** Password-reset requests for ONE address — an inbox is not a weapon. */
      passwordResetPerAccount: z.number().int().min(1).max(50).default(5),
      /** Verification resends from one source. */
      verificationResendPerIp: z.number().int().min(1).max(200).default(10),
      /** Second-factor attempts from one source. */
      mfaPerIp: z.number().int().min(3).max(200).default(20),
      /** Second-factor attempts against one account. */
      mfaPerAccount: z.number().int().min(3).max(100).default(10),
    })
    .prefault({}),

  mfa: z
    .object({
      /** Customers may enrol a second factor. Platform roles always must (D-27). */
      customerEnrolmentEnabled: z.boolean().default(true),
      /** When true, a customer without MFA is asked to enrol before continuing. */
      requiredForCustomers: z.boolean().default(false),
      recoveryCodeCount: z.number().int().min(4).max(20).default(10),
    })
    .prefault({}),

  /*
   * A8 (prototype v94 Phase 2B-1, D-328) — THE OWNER'S DELETION REQUEST.
   *
   * How long a workspace waits, pending deletion, before a job marks it
   * DELETED. During the wait an owner may cancel; nobody can work in it. The
   * 30 days is the grace docs/DATABASE.md and docs/SECURITY.md state for a
   * deleted workspace; changing it is an operator decision, not a deploy.
   */
  workspaceDeletion: z
    .object({
      graceDays: z.number().int().min(1).max(365).default(30),
    })
    .prefault({}),

  /*
   * G6 (prototype v94 Phase 2B-1, D-329) — THE INDUSTRY LIST the setup wizard
   * and Settings offer, with "Something else" always available beside it.
   * Each industry names the Brand Brain OFFERS question set it uses
   * (`offersQuestionSet`, e.g. food / fashion / beauty / services); the
   * questions themselves are Brand Brain v2 (Phase 2C), which reads this key.
   * EMPTY until an operator enters it: with no list, the fields stay free text.
   */
  industries: z
    .array(
      z.object({
        key: z.string().regex(/^[a-z][a-z0-9_-]{0,39}$/),
        name: localizedText,
        offersQuestionSet: z.string().regex(/^[a-z][a-z0-9_-]{0,39}$/),
      }),
    )
    .prefault([]),

  /*
   * THE FIRST-RUN CHECKLIST.
   *
   * KEYS, NOT COPY AND NOT ROUTES. Each step is identified by a key the
   * application knows how to render; the order and which steps are required are
   * the owner's. A step nobody can skip is a product decision, and it belongs
   * here rather than in a component.
   */
  steps: z
    .array(
      z.object({
        key: z.enum([
          'workspace',
          'brand',
          'brand_profile',
          'brand_brain',
          'social',
          'team',
          'plan',
        ]),
        required: z.boolean().default(true),
        sortOrder: z.number().int().min(0).default(0),
      }),
    )
    .prefault([]),
});

const operationsSchema = z.object({
  maintenanceMode: z
    .object({
      enabled: z.boolean().default(false),
      message: localizedText.nullable().default(null),
      allowPlatformAdmin: z.boolean().default(true),
    })
    .prefault({ enabled: false, message: null, allowPlatformAdmin: true }),
  supportModeTtlMinutes: z.number().int().positive().max(480).default(60),

  /*
   * BACKGROUND MAINTENANCE CADENCES.
   *
   * How often the platform reconciles unclaimed work and clears content past
   * its retention window. Configuration rather than constants for the same
   * reason as every other operational number here: the right cadence depends on
   * how much traffic the platform is carrying and how many workers are running,
   * which is an operator's fact (CLAUDE.md §2.2). A retention WINDOW is a
   * privacy commitment and lives with the feature that makes it; this is only
   * how often the sweep that enforces it runs.
   */
  maintenance: z
    .object({
      /**
       * How often unclaimed ingestion jobs are re-dispatched.
       *
       * Dispatch is an optimisation and this sweep is the correctness path
       * (docs/ARCHITECTURE.md §9), so the interval is the worst-case delay
       * before a document whose queue message was lost is picked up.
       */
      ingestionReconcileSeconds: z.number().int().min(5).max(3_600).default(30),
      /** How often expired AI content is cleared. */
      retentionPurgeSeconds: z.number().int().min(60).max(86_400).default(900),
      /** Rows cleared per pass, so one sweep cannot monopolise the database. */
      retentionPurgeBatch: z.number().int().min(1).max(10_000).default(500),
      /** Ingestion jobs re-dispatched per pass, for the same reason. */
      ingestionReconcileBatch: z.number().int().min(1).max(10_000).default(200),
    })
    .prefault({}),
  trialDefaultDays: z.number().int().nonnegative().default(14),
  supportedCurrencies: z.array(z.string().length(3)).prefault(['SAR', 'USD']),
  /**
   * D-573 — WHEN THE PLATFORM'S SECRETS WERE LAST ROTATED (the vault KEK and
   * the database credentials), `YYYY-MM-DD`, set by the owner once it is done.
   * Hosting variables may have leaked on 2026-10-21; until this is set, and for
   * any AI key saved before it, Home → Is Brandspace ready says to reissue the
   * AI key (owner-readiness.ts).
   */
  secretRotation: z
    .object({
      completedAt: z
        .string()
        .regex(/^\d{4}-\d{2}-\d{2}$/)
        .nullable()
        .default(null),
    })
    .prefault({}),
});

/**
 * D-566 — CONNECTED AI APPS (the remote MCP server).
 *
 * A customer connects Claude, ChatGPT or any MCP client to their account; the
 * external AI writes the text and Brandspace runs no AI for these calls and
 * spends no credits. This document holds the operator's switches and numbers
 * for it — nothing about who may connect (that is each member's own
 * permissions) and nothing about which plans (that is the entitlement
 * `feature.ai_apps`, decided per plan, with the kill switch in feature flags).
 *
 * OFF BY DEFAULT. A fresh environment, and production until the owner decides,
 * answers every AI app with "AI apps are turned off" (CLAUDE.md §2.2).
 */
const aiAppsSchema = z.object({
  /** The whole feature, for everyone. Off: no new connection, no tool call. */
  enabled: z.boolean().default(false),
  rateLimit: z
    .object({
      /** The fixed window tool calls are counted in, per connection. */
      windowSeconds: z.number().int().min(10).max(3_600).default(60),
      /** Tool calls one connection may make per window. */
      maxCallsPerConnection: z.number().int().min(1).max(10_000).default(60),
    })
    .prefault({}),
  oauth: z
    .object({
      /** How long a one-time authorization code lives (the database caps it at 10 minutes). */
      authorizationCodeTtlSeconds: z.number().int().min(10).max(600).default(60),
      /** How long an access token lives before the app refreshes it. */
      accessTokenTtlSeconds: z.number().int().min(300).max(86_400).default(3_600),
      /** How long an unused refresh token lives; each refresh rotates it (the database caps it at 90 days). */
      refreshTokenTtlDays: z.number().int().min(1).max(90).default(30),
      /** App registrations accepted per source address per hour (RFC 7591). */
      registrationPerIpPerHour: z.number().int().min(1).max(10_000).default(20),
      /** Token requests accepted per source address per minute. */
      tokenPerIpPerMinute: z.number().int().min(1).max(10_000).default(60),
      /** A registered app that never got a connection is removed after this many days. */
      unusedClientRetentionDays: z.number().int().min(1).max(365).default(30),
    })
    .prefault({}),
  /**
   * Browser origins allowed to call the MCP endpoint (MCP transport spec: an
   * invalid Origin is refused with 403). Claude and ChatGPT call from their
   * servers and send no Origin, so the list is empty by default.
   */
  allowedOrigins: z.array(z.string().url().max(200)).max(20).prefault([]),
});

// --- Theme (Look & feel, LF) ---------------------------------------------------

/**
 * The theme document is `@brandspace/shared`'s, so the Control Center's
 * preview and both apps' stylesheet writer read the very schema activation
 * validates. Every look it holds — the active one and each saved preset — must
 * pass the contrast checks.
 */
const themeSchema = themeDocumentSchema.superRefine((doc, ctx) => {
  const looks = [
    { path: ['look'], look: doc.look },
    ...doc.savedPresets.map((p, i) => ({ path: ['savedPresets', i, 'look'], look: p.look })),
  ];
  for (const { path, look } of looks) {
    for (const issue of contrastIssues(look)) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: [...path, 'colours'], message: issue.en });
    }
  }
});

// --- Registry ---------------------------------------------------------------

export const CONFIG_DOMAINS = {
  // schemaVersion 2 adds the D-13 eligibility gates a provider must clear
  // before it can be activated.
  'ai.providers': { schema: aiProvidersSchema, schemaVersion: 2 },
  // schemaVersion 4 is the Phase 10 catalogue: capability declarations, the
  // feature flags they are checked against, descriptive limits, a latency tier
  // and the prices that are not per token. It absorbed `ai.model-capabilities`,
  // a domain that described the same models in a second document nothing read.
  'ai.models': { schema: aiModelsSchema, schemaVersion: 4 },
  // schemaVersion 3 adds `parameters`, `retryPolicy`, moderation and the
  // output-retention window. All carry defaults, so an earlier payload still
  // parses; the bump records that new drafts are written against the wider
  // shape.
  'ai.routing': { schema: aiRoutingSchema, schemaVersion: 3 },
  // schemaVersion 3 adds the credit-to-currency reference margin needs and the
  // D-15 target gross margin that credit prices are derived from.
  'ai.credit-rules': { schema: aiCreditRulesSchema, schemaVersion: 3 },
  // Phase 10. The capability layer beneath `ai.routing`, plus the active
  // routing profile. It names no vendor: a profile RANKS the catalogue the
  // owner entered, and `custom` turns the ranking off.
  'ai.capability-routing': { schema: aiCapabilityRoutesSchema, schemaVersion: 1 },
  'ai.budgets': { schema: aiBudgetsSchema, schemaVersion: 1 },
  plans: { schema: plansSchema, schemaVersion: 1 },
  entitlements: { schema: entitlementsSchema, schemaVersion: 1 },
  'feature-flags': { schema: featureFlagsSchema, schemaVersion: 1 },
  credits: { schema: creditPolicySchema, schemaVersion: 1 },
  'beta-cohorts': { schema: betaCohortsSchema, schemaVersion: 1 },
  'usage-limits': { schema: usageLimitsSchema, schemaVersion: 1 },
  // Phase 5. Upload rules, ingestion tuning, knowledge freshness and the D-78
  // chat retention window — every one an owner setting, none of them in source.
  'brand-brain': { schema: brandBrainSchema, schemaVersion: 1 },
  // Phase 5B-1. Asset Library upload rules, version and derivative ceilings,
  // scanning, the download-grant window and retention. The storage QUOTA is
  // deliberately absent: it is per-plan and lives in `plans` (D-10).
  assets: { schema: assetsSchema, schemaVersion: 1 },
  // Phase 5B-2. Supported Arabic dialects and the default (D-115), the
  // platforms a variant may target with the limits that decide validation, the
  // generation bounds, and the D-116/D-117 retention windows. It carries no
  // provider, no model, no price and no credential.
  content: { schema: contentStudioSchema, schemaVersion: 1 },
  'integrations.email': { schema: providerIntegrationSchema(), schemaVersion: 1 },
  'integrations.storage': { schema: providerIntegrationSchema(), schemaVersion: 1 },
  'integrations.payment': { schema: providerIntegrationSchema(), schemaVersion: 1 },
  'integrations.observability': { schema: providerIntegrationSchema(), schemaVersion: 1 },
  'integrations.social-apps': { schema: socialAppsSchema, schemaVersion: 1 },
  publishing: { schema: publishingSchema, schemaVersion: 1 },
  // Phase 7. Ingestion cadence, backfill bounds, freshness thresholds, anomaly
  // thresholds, export ceilings and the retention windows. It carries no metric
  // vocabulary (that is code), no plan limit (that is `plans`), no provider and
  // no credential.
  analytics: { schema: analyticsSchema, schemaVersion: 1 },
  // Phase 7. Plan ceilings, the confirmation and undo windows, and the D-116 /
  // D-117 conversation retention. The CONFIRMATION REQUIREMENT itself is not
  // here — it is a CHECK constraint, because CLAUDE.md §2.5 is a product rule
  // rather than an operator setting.
  copilot: { schema: copilotSchema, schemaVersion: 1 },
  // Phase 7. Rule and run ceilings and the confirmation window. The trigger,
  // condition and action registries are closed sets in code: a configurable
  // action list is one step from an arbitrary webhook.
  automations: { schema: automationsSchema, schemaVersion: 1 },
  templates: { schema: templatesSchema, schemaVersion: 1 },
  website: { schema: websiteSchema, schemaVersion: 1 },
  operations: { schema: operationsSchema, schemaVersion: 1 },
  // Phase 9. The commercial geography: the currency catalogue with each
  // currency's own minor-unit scale, the markets that decide which currencies
  // and plans a country is offered, tax policies, credit packs, provider
  // routing, dunning and the invoice's legal identity. It names no payment
  // provider (D-204) and carries NO default currency (D-194).
  commerce: { schema: commerceSchema, schemaVersion: 1 },
  // Phase 9. The rules of joining: whether signup is open, the password floor,
  // how long a verification link lives, which legal documents must be accepted
  // and at which version, customer MFA, and the first-run checklist. It carries
  // no country, locale, timezone or currency default (D-194).
  onboarding: { schema: onboardingSchema, schemaVersion: 1 },
  // D-566. Connected AI apps (the remote MCP server): the whole-feature switch,
  // the per-connection rate limit and the OAuth lifetimes. Off by default. Who
  // may connect is each member's own permissions; which plans is the
  // `feature.ai_apps` entitlement.
  'ai-apps': { schema: aiAppsSchema, schemaVersion: 1 },
  // LF. The Look & feel theme. `{}` is the original look (the prototype,
  // D-468); validation refuses any look that fails WCAG AA contrast in light or
  // dark, so a theme that cannot be read can never be activated.
  theme: { schema: themeSchema, schemaVersion: 1 },
} as const;

export type ConfigDomain = keyof typeof CONFIG_DOMAINS;
export type ConfigPayload<D extends ConfigDomain> = z.infer<(typeof CONFIG_DOMAINS)[D]['schema']>;

export const CONFIG_DOMAIN_KEYS = Object.keys(CONFIG_DOMAINS) as ConfigDomain[];

export function isConfigDomain(value: string): value is ConfigDomain {
  return value in CONFIG_DOMAINS;
}

/** The empty-but-valid document a brand new domain starts from. */
export function defaultPayload<D extends ConfigDomain>(domain: D): ConfigPayload<D> {
  return CONFIG_DOMAINS[domain].schema.parse({}) as ConfigPayload<D>;
}

/**
 * Parse a stored payload against its domain schema.
 *
 * The one entrance for reading a configuration document that did not come from
 * `ConfigurationService.get` — in practice, a row from the tenant-readable
 * catalogue projection. Parsing rather than casting is what makes the schema's
 * defaults apply: a document written before a field existed comes back complete,
 * so a caller never has to supply a default of its own (CLAUDE.md §2.2).
 */
export function parseConfigPayload<D extends ConfigDomain>(
  domain: D,
  payload: unknown,
): ConfigPayload<D> {
  return CONFIG_DOMAINS[domain].schema.parse(payload ?? {}) as ConfigPayload<D>;
}
