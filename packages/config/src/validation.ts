import type { z } from 'zod/v4';
import { systemClock, unsafeHostReason, unsafeProviderUrlReason } from '@brandspace/shared';
import { AI_CAPABILITY_REQUIREMENTS, CONFIG_DOMAINS, type ConfigDomain } from './domains';
import { marginWarnings } from './margin';

/**
 * Two-stage validation — docs/ARCHITECTURE.md §7.2.
 *
 *   Stage 1 STRUCTURAL: does the document match its Zod schema?
 *   Stage 2 SEMANTIC:   is it referentially coherent? A routing rule may not
 *                       point at a disabled model; a plan entitlement may not
 *                       grant a feature that does not exist; a credit cost may
 *                       not be negative.
 *
 * Stage 2 is where most real mistakes live, and it is the reason activation
 * needs the *other* active domains as context rather than validating in
 * isolation.
 */

export interface ValidationIssue {
  readonly severity: 'error' | 'warning';
  readonly path: string;
  readonly message: string;
}

export interface ValidationReport {
  readonly valid: boolean;
  readonly issues: readonly ValidationIssue[];
  readonly checkedAt: string;
}

/** Other domains' currently-active payloads, for cross-domain checks. */
export type ConfigContext = Partial<Record<ConfigDomain, unknown>>;

interface StructuralResult {
  readonly issues: ValidationIssue[];
  /**
   * The payload with every schema default applied.
   *
   * Stage 2 runs against THIS rather than the raw document. An absent optional
   * field is `undefined` in the raw document and its default — usually `null` —
   * in the parsed one, and a semantic rule that compares against `null` would
   * otherwise fire on every document that simply omitted the field. That is not
   * hypothetical: it is exactly what made "a boolean feature takes no limit"
   * reject a plan that had never mentioned a limit at all.
   */
  readonly parsed: unknown;
}

function structural(domain: ConfigDomain, payload: unknown): StructuralResult {
  const schema = CONFIG_DOMAINS[domain].schema as z.ZodTypeAny;
  const result = schema.safeParse(payload);
  if (result.success) return { issues: [], parsed: result.data };
  return {
    issues: result.error.issues.map((issue) => ({
      severity: 'error' as const,
      path: issue.path.join('.') || '(root)',
      message: issue.message,
    })),
    parsed: payload,
  };
}

interface ModelLike {
  key: string;
  providerKey: string;
  status: string;
  costCurrency?: string;
  disableSwitch?: boolean;
  inputCostPerUnitMicroMinor?: number | null;
  outputCostPerUnitMicroMinor?: number | null;
  qualityBenchmarkRef?: string | null;
  // Phase 10 — the catalogue fields a capability check reads.
  modality?: string;
  qualityTier?: string;
  capabilities?: string[];
  supportsVision?: boolean;
  supportsStructuredOutput?: boolean;
  supportsToolUse?: boolean;
  supportsAudioInput?: boolean;
  supportsAudioOutput?: boolean;
  supportsEmbeddings?: boolean;
}

/**
 * Why a model may not serve a capability, or null when it may — Phase 10 §7.
 *
 * The SAME rule the router applies at request time, applied here at activation
 * time. Two places rather than one is deliberate: the router must check because
 * a model can be disabled after a route is activated, and activation must check
 * because discovering an impossible route on a customer request means the
 * customer discovers it too.
 */
function capabilityRefusalFor(capability: string, model: ModelLike): string | null {
  const requirement = AI_CAPABILITY_REQUIREMENTS[capability];
  if (!requirement) return `names capability "${capability}", which is not defined`;
  if (!(model.capabilities ?? []).includes(capability)) {
    return `model "${model.key}" is not declared for ${capability}`;
  }
  if (model.modality !== undefined && model.modality !== requirement.executionModality) {
    return (
      `${capability} needs a ${requirement.executionModality} model, ` +
      `and "${model.key}" is ${model.modality}`
    );
  }
  const missing = requirement.requires.filter(
    (flag) => (model as unknown as Record<string, boolean | undefined>)[flag] !== true,
  );
  if (missing.length > 0) {
    return `model "${model.key}" does not declare ${missing.join(', ')}, which ${capability} requires`;
  }
  return null;
}
interface ProviderLike {
  key: string;
  baseUrl?: string;
  status: string;
  apiKeySecretRef: string | null;
  noTrainingGuarantee: boolean;
  dataRetentionPolicy?: string;
  privacyReviewRef?: string | null;
}

/*
 * CREDIT PRICES THE RUNTIME CAN ACTUALLY FIND (incident 2026-11-01).
 *
 * A credit-rules document whose rows sat under a key the schema does not know
 * parsed to `costs: []` — Zod drops unknown keys and `costs` defaults to empty —
 * so it VALIDATED CLEAN, was activated, and every AI price on staging then
 * failed with "No credit rule prices task …". Validation now refuses what the
 * runtime cannot price, by the runtime's own rule:
 *
 *   - an unknown key at the top of the document or in a row is an error, never
 *     silently dropped;
 *   - every task/model pair the active `ai.routing` can call must be priced:
 *     a text model by a row with no image quality, an image model at every
 *     quality (by one row each, or by one row with no quality);
 *   - two rows for the same task, model and quality are an error (F-114),
 *     since the runtime would silently take the first.
 *
 * `pricedBy` is `findCreditRule` (packages/ai-gateway/src/pricing.ts) restated
 * here because this package cannot import the gateway; the unit test
 * pr-credit-rules-runtime.test.ts proves the two agree by loading every
 * document that validates through `ConfigurationAiSource`.
 */
const IMAGE_QUALITIES = ['low', 'medium', 'high'] as const;

interface CostLike {
  taskKey: string;
  modelKey: string;
  imageQuality?: string | null;
}

function pricedBy(
  costs: readonly CostLike[],
  taskKey: string,
  modelKey: string,
  imageQuality: string | undefined,
): boolean {
  const forModel = costs.filter((c) => c.taskKey === taskKey && c.modelKey === modelKey);
  return (
    (imageQuality !== undefined && forModel.some((c) => c.imageQuality === imageQuality)) ||
    forModel.some((c) => c.imageQuality === null || c.imageQuality === undefined)
  );
}

/** Every task/model pair the routing document can call, with where it is named. */
function routedPairs(
  routing: unknown,
): { taskKey: string; modelKey: string; rule: number; where: string }[] {
  const rules = ((routing as { rules?: unknown[] } | undefined)?.rules ?? []) as Record<
    string,
    unknown
  >[];
  const pairs: { taskKey: string; modelKey: string; rule: number; where: string }[] = [];
  for (const [i, rule] of rules.entries()) {
    const taskKey = String(rule['taskKey'] ?? '');
    const primary = rule['primaryModelKey'];
    if (typeof primary === 'string' && primary !== '') {
      pairs.push({ taskKey, modelKey: primary, rule: i, where: 'primaryModelKey' });
    }
    for (const [j, key] of ((rule['fallbackModelKeys'] ?? []) as unknown[]).entries()) {
      if (typeof key === 'string' && key !== '') {
        pairs.push({ taskKey, modelKey: key, rule: i, where: `fallbackModelKeys.${j}` });
      }
    }
  }
  return pairs;
}

/** Which prices are missing for one routed pair: `[]` when it is fully priced. */
function missingPrices(
  costs: readonly CostLike[],
  taskKey: string,
  modelKey: string,
  models: readonly ModelLike[],
): (string | undefined)[] {
  const isImage = models.find((m) => m.key === modelKey)?.modality === 'image';
  const asked: (string | undefined)[] = isImage ? [...IMAGE_QUALITIES] : [undefined];
  return asked.filter((quality) => !pricedBy(costs, taskKey, modelKey, quality));
}

function unpricedMessage(taskKey: string, modelKey: string, missing: (string | undefined)[]) {
  const quality = missing.filter((q): q is string => q !== undefined);
  return (
    `Task "${taskKey}" on model "${modelKey}" is routed by ai.routing but has no credit price` +
    (quality.length > 0 ? ` for ${quality.join(', ')} quality` : '') +
    ': every such request would fail with "No credit rule". Add a row' +
    (quality.length > 0
      ? ' per quality, or one row with no imageQuality.'
      : ' with no imageQuality.')
  );
}

/** Keys of the credit-rules document and of its rows the schema knows. */
const CREDIT_RULES_KEYS = new Set([
  'unit',
  'costs',
  'targetGrossMarginPercent',
  'minimumGrossMarginPercent',
  'creditValueMicroMinor',
  'referenceCurrency',
]);
const CREDIT_ROW_KEYS = new Set([
  'taskKey',
  'modelKey',
  'baseMilliCredits',
  'perUnitMilliCredits',
  'unit',
  'imageQuality',
  'marginInputTokens',
  'marginImagePixels',
]);

/** An unknown key would be dropped without a word: refuse it instead. */
function unknownCreditRuleKeys(payload: unknown): ValidationIssue[] {
  if (typeof payload !== 'object' || payload === null || Array.isArray(payload)) return [];
  const issues: ValidationIssue[] = [];
  for (const key of Object.keys(payload)) {
    if (!CREDIT_RULES_KEYS.has(key)) {
      issues.push({
        severity: 'error',
        path: key,
        message: `Unknown field "${key}". The runtime would ignore it; the document must start with "costs".`,
      });
    }
  }
  const costs = (payload as { costs?: unknown }).costs;
  if (Array.isArray(costs)) {
    for (const [i, row] of costs.entries()) {
      if (typeof row !== 'object' || row === null) continue;
      for (const key of Object.keys(row)) {
        if (!CREDIT_ROW_KEYS.has(key)) {
          issues.push({
            severity: 'error',
            path: `costs.${i}.${key}`,
            message: `Unknown field "${key}" in a credit rule. The runtime would ignore it.`,
          });
        }
      }
    }
  }
  return issues;
}

function semantic(
  domain: ConfigDomain,
  payload: unknown,
  context: ConfigContext,
): ValidationIssue[] {
  const issues: ValidationIssue[] = [];
  const doc = payload as Record<string, unknown>;

  if (domain === 'ai.models') {
    const providers = ((context['ai.providers'] as { providers?: ProviderLike[] })?.providers ??
      []) as ProviderLike[];
    const known = new Set(providers.map((p) => p.key));
    const seenModelKeys = new Set<string>();
    // D-573 — one currency with the platform ceiling; there is no conversion.
    const budgets = context['ai.budgets'] as { platform?: { currency?: string } } | undefined;
    const platformCurrency = budgets
      ? String(budgets.platform?.currency ?? 'USD').toUpperCase()
      : null;
    for (const [i, model] of ((doc['models'] ?? []) as ModelLike[]).entries()) {
      if (
        platformCurrency &&
        String(model.costCurrency ?? 'USD').toUpperCase() !== platformCurrency
      ) {
        issues.push({
          severity: 'error',
          path: `models.${i}.costCurrency`,
          message: `Priced in ${String(model.costCurrency ?? 'USD').toUpperCase()}, but the platform AI ceiling is in ${platformCurrency}. There is no conversion: use ${platformCurrency}.`,
        });
      }
      if (known.size > 0 && !known.has(model.providerKey)) {
        issues.push({
          severity: 'error',
          path: `models.${i}.providerKey`,
          message: `References provider "${model.providerKey}", which is not defined in ai.providers.`,
        });
      }

      // A duplicate key makes routing ambiguous and margin double-counted.
      if (seenModelKeys.has(model.key)) {
        issues.push({
          severity: 'error',
          path: `models.${i}.key`,
          message: `Duplicate model key "${model.key}".`,
        });
      }
      seenModelKeys.add(model.key);

      /*
       * docs/AI-GATEWAY.md §4: "cost fields must be present before a model can
       * be activated". A servable model with no cost basis records a provider
       * cost of zero on every request, which reports infinite margin — the one
       * number the margin floor exists to catch.
       */
      const servable = model.status === 'available' || model.status === 'beta';
      const missingCost =
        model.inputCostPerUnitMicroMinor === null ||
        model.inputCostPerUnitMicroMinor === undefined ||
        model.outputCostPerUnitMicroMinor === null ||
        model.outputCostPerUnitMicroMinor === undefined;
      /*
       * D-17 (approved 2026-09-13): no model reaches production customer
       * routing until it has passed a documented side-by-side Arabic
       * marketing-content benchmark. `available` is the status that puts
       * customer traffic on a model, so that is where the gate sits.
       *
       * `beta` is deliberately exempt — beta is the status a model occupies
       * WHILE it is being benchmarked, and a gate that blocked the evaluation
       * itself would make the evaluation impossible to run.
       */
      if (model.status === 'available' && !model.disableSwitch && !model.qualityBenchmarkRef) {
        issues.push({
          severity: 'error',
          path: `models.${i}.qualityBenchmarkRef`,
          message:
            `D-17: model "${model.key}" cannot be generally available until it has passed the Arabic ` +
            'quality benchmark. Record the benchmark reference, or keep the model in beta while it is evaluated. ' +
            'See docs/AI-QUALITY-BENCHMARK.md.',
        });
      }

      if (servable && !model.disableSwitch && missingCost) {
        issues.push({
          severity: 'error',
          path: `models.${i}.inputCostPerUnitMicroMinor`,
          message:
            `Model "${model.key}" is servable but has no cost basis. ` +
            'Enter the provider input and output rates before activating it.',
        });
      }
    }

    /*
     * PHASE 10 — a capability a model DECLARES but cannot actually serve.
     *
     * A tick box is not a capability. If an operator declares VISION_ANALYSIS
     * on a model whose vision flag is off, the declaration is refused here
     * rather than becoming a route that fails on a customer request.
     */
    for (const [i, model] of ((doc['models'] ?? []) as ModelLike[]).entries()) {
      for (const capability of model.capabilities ?? []) {
        if (!AI_CAPABILITY_REQUIREMENTS[capability]) continue; // the enum refused it
        const refusal = capabilityRefusalFor(capability, model);
        if (refusal !== null) {
          issues.push({
            severity: 'error',
            path: `models.${i}.capabilities`,
            message: `Declares ${capability} but ${refusal}.`,
          });
        }
      }
    }
  }

  if (domain === 'ai.capability-routing') {
    const models = ((context['ai.models'] as { models?: ModelLike[] })?.models ??
      []) as ModelLike[];
    const byKey = new Map(models.map((m) => [m.key, m]));
    const profile = String(doc['activeProfile'] ?? 'custom');
    const seen = new Set<string>();

    for (const [i, raw] of ((doc['routes'] ?? []) as Record<string, unknown>[]).entries()) {
      const capability = String(raw['capability']);
      if (seen.has(capability)) {
        issues.push({
          severity: 'error',
          path: `routes.${i}.capability`,
          message: `A route for ${capability} is already defined. One capability, one route.`,
        });
      }
      seen.add(capability);

      const enabled = raw['enabled'] !== false;
      const primary = raw['primaryModelKey'] === null ? null : String(raw['primaryModelKey'] ?? '');
      const fallbacks = ((raw['fallbackModelKeys'] ?? []) as unknown[]).map(String);

      /*
       * `custom` means the routes ARE the answer, so an enabled capability with
       * no primary model is a gap the operator has to close. Under a strategy
       * profile the same row legitimately means "let the profile choose".
       */
      if (profile === 'custom' && enabled && !primary) {
        issues.push({
          severity: 'error',
          path: `routes.${i}.primaryModelKey`,
          message:
            `The custom profile routes by this table, and ${capability} has no primary model. ` +
            'Name one, switch the capability off, or choose a routing profile.',
        });
      }

      // A named model must be able to do the work — PRIMARY AND FALLBACK ALIKE.
      // §7: a fallback may never silently violate the required capabilities.
      for (const [position, key] of [primary, ...fallbacks].entries()) {
        if (!key) continue;
        const model = byKey.get(key);
        if (byKey.size === 0) continue; // no catalogue in context yet
        const where = position === 0 ? 'primaryModelKey' : `fallbackModelKeys.${position - 1}`;
        if (!model) {
          issues.push({
            severity: 'error',
            path: `routes.${i}.${where}`,
            message: `Routes to model "${key}", which is not defined in ai.models.`,
          });
          continue;
        }
        if (model.status === 'disabled' || model.disableSwitch === true) {
          issues.push({
            severity: 'error',
            path: `routes.${i}.${where}`,
            message: `Routes to model "${key}", which is disabled.`,
          });
          continue;
        }
        const refusal = capabilityRefusalFor(capability, model);
        if (refusal !== null) {
          issues.push({
            severity: 'error',
            path: `routes.${i}.${where}`,
            message: `${position === 0 ? 'Primary' : 'Fallback'} for ${capability} cannot serve it: ${refusal}.`,
          });
        }
      }

      const minimum = raw['minimumQualityTier'];
      if (typeof minimum === 'string' && byKey.size > 0) {
        const rank: Record<string, number> = { fast: 1, balanced: 2, premium: 3 };
        const floor = rank[minimum] ?? 0;
        const anyAbove = models.some(
          (m) =>
            (m.capabilities ?? []).includes(capability) &&
            (rank[m.qualityTier ?? 'fast'] ?? 0) >= floor,
        );
        if (!anyAbove) {
          issues.push({
            severity: 'warning',
            path: `routes.${i}.minimumQualityTier`,
            message:
              `No model declared for ${capability} reaches the "${minimum}" tier, so this route ` +
              'cannot resolve. Lower the floor or add a model.',
          });
        }
      }
    }
  }

  if (domain === 'ai.routing') {
    const models = ((context['ai.models'] as { models?: ModelLike[] })?.models ??
      []) as ModelLike[];
    const usable = new Map(models.map((m) => [m.key, m]));

    /*
     * Two rules that select the same task, in the same scope, for the same
     * plan or workspace, at the same priority express no operator intent: the
     * resolver would have to pick one, and whichever it picked would be a
     * guess. docs/AI-GATEWAY.md §5.3 forbids the gateway guessing a model, so
     * the ambiguity is refused here, at activation, rather than resolved
     * silently on a live request.
     */
    const seenSelectors = new Map<string, number>();
    for (const [i, rule] of ((doc['rules'] ?? []) as Record<string, unknown>[]).entries()) {
      const selector = [
        String(rule['taskKey']),
        String(rule['scope'] ?? 'global'),
        String(rule['planKey'] ?? ''),
        String(rule['workspaceId'] ?? ''),
        String(rule['priority'] ?? 0),
      ].join('|');
      const first = seenSelectors.get(selector);
      if (first === undefined) {
        seenSelectors.set(selector, i);
      } else {
        issues.push({
          severity: 'error',
          path: `rules.${i}.priority`,
          message:
            `Duplicates rule ${first}: same task, scope and target at the same priority. ` +
            'Give one of them a higher priority so the resolution order is unambiguous.',
        });
      }
    }

    for (const [i, rule] of ((doc['rules'] ?? []) as Record<string, unknown>[]).entries()) {
      const primary = String(rule['primaryModelKey']);
      const model = usable.get(primary);
      if (usable.size > 0 && !model) {
        issues.push({
          severity: 'error',
          path: `rules.${i}.primaryModelKey`,
          message: `Routes to model "${primary}", which is not defined in ai.models.`,
        });
      } else if (model && (model.status === 'disabled' || model.disableSwitch)) {
        // Exactly the case docs/ARCHITECTURE.md §7.2 names.
        issues.push({
          severity: 'error',
          path: `rules.${i}.primaryModelKey`,
          message: `Routes to model "${primary}", which is disabled.`,
        });
      }
      /*
       * The approved output-persistence policy (2026-09-13) requires a DEFINED
       * retention and deletion policy for anything persisted. Persisting with
       * no expiry is how a gateway quietly becomes a permanent content store,
       * which the policy explicitly forbids, so the two settings are refused
       * apart.
       */
      const parameters = (rule['parameters'] ?? {}) as Record<string, unknown>;
      if (parameters['persistOutput'] === true && !parameters['outputRetentionDays']) {
        issues.push({
          severity: 'error',
          path: `rules.${i}.parameters.outputRetentionDays`,
          message:
            'Persisting AI output requires a retention window. Set outputRetentionDays, or turn persistOutput off.',
        });
      }

      if (rule['moderateInput'] === true && !rule['moderationModelKey']) {
        // A moderation step with no model would have to either pass everything
        // or fail everything. Both are worse than not claiming to moderate.
        issues.push({
          severity: 'error',
          path: `rules.${i}.moderationModelKey`,
          message: 'Input moderation is enabled but no moderation model is named.',
        });
      }
      if (rule['moderationModelKey']) {
        const moderationModel = usable.get(String(rule['moderationModelKey']));
        if (usable.size > 0 && !moderationModel) {
          issues.push({
            severity: 'error',
            path: `rules.${i}.moderationModelKey`,
            message: `Moderates with "${String(rule['moderationModelKey'])}", which is not defined in ai.models.`,
          });
        }
      }

      for (const [j, fallback] of ((rule['fallbackModelKeys'] ?? []) as string[]).entries()) {
        const fb = usable.get(fallback);
        if (usable.size > 0 && !fb) {
          issues.push({
            severity: 'error',
            path: `rules.${i}.fallbackModelKeys.${j}`,
            message: `Fallback model "${fallback}" is not defined in ai.models.`,
          });
        } else if (fb && (fb.status === 'disabled' || fb.disableSwitch)) {
          issues.push({
            severity: 'error',
            path: `rules.${i}.fallbackModelKeys.${j}`,
            message: `Fallback model "${fallback}" is disabled.`,
          });
        }
        if (fallback === primary) {
          issues.push({
            severity: 'warning',
            path: `rules.${i}.fallbackModelKeys.${j}`,
            message: 'The fallback is the same as the primary, so it adds no resilience.',
          });
        }
      }
    }
  }

  if (domain === 'ai.providers') {
    // D-573 — the owner's allow-list holds host NAMES, never an address.
    for (const [i, host] of ((doc['allowedHosts'] ?? []) as string[]).entries()) {
      const problem = unsafeHostReason(host);
      if (problem) {
        issues.push({ severity: 'error', path: `allowedHosts.${i}`, message: problem });
      }
    }
    for (const [i, provider] of ((doc['providers'] ?? []) as ProviderLike[]).entries()) {
      // D-573 — at every status: a draft is where an unsafe address would first appear.
      const urlProblem = unsafeProviderUrlReason(provider.baseUrl);
      if (urlProblem) {
        issues.push({ severity: 'error', path: `providers.${i}.baseUrl`, message: urlProblem });
      }
      if (provider.status === 'active' && !provider.apiKeySecretRef) {
        issues.push({
          severity: 'error',
          path: `providers.${i}.apiKeySecretRef`,
          message: 'An active provider must reference a stored API key secret.',
        });
      }
      /*
       * D-13 (approved 2026-09-13) turned these from advice into gates.
       *
       * The owner approved the provider ARCHITECTURE and made vendor selection
       * conditional on a privacy and data-processing review, a confirmation
       * that customer data is not used for training, and zero retention or an
       * acceptable equivalent. A warning was the right severity while the
       * decision was open; now that it is approved, a provider that has not
       * cleared these must not be activatable at all. An advisory gate is one
       * somebody eventually clicks past.
       */
      if (provider.status === 'active' && !provider.noTrainingGuarantee) {
        issues.push({
          severity: 'error',
          path: `providers.${i}.noTrainingGuarantee`,
          message:
            'D-13: a provider may not be activated until it is confirmed that customer data is not used for its training.',
        });
      }
      const retention = provider.dataRetentionPolicy ?? 'unverified';
      if (provider.status === 'active' && retention === 'unverified') {
        issues.push({
          severity: 'error',
          path: `providers.${i}.dataRetentionPolicy`,
          message:
            'D-13: a provider may not be activated before its data-retention terms have been reviewed.',
        });
      }
      if (provider.status === 'active' && retention === 'retains_data') {
        issues.push({
          severity: 'error',
          path: `providers.${i}.dataRetentionPolicy`,
          message:
            'D-13: this provider retains our data, which is not an acceptable equivalent to zero retention.',
        });
      }
      if (provider.status === 'active' && !provider.privacyReviewRef) {
        issues.push({
          severity: 'error',
          path: `providers.${i}.privacyReviewRef`,
          message:
            'D-13: record where the privacy and data-processing review is written down before activating this provider.',
        });
      }
    }
  }

  if (domain === 'entitlements') {
    const features = (doc['features'] ?? []) as {
      key: string;
      dependsOn: string[];
      valueType?: string;
      enumValues?: string[];
    }[];
    const featureKeys = new Set(features.map((f) => f.key));
    for (const [i, feature] of features.entries()) {
      for (const [j, dep] of (feature.dependsOn ?? []).entries()) {
        if (!featureKeys.has(dep)) {
          issues.push({
            severity: 'error',
            path: `features.${i}.dependsOn.${j}`,
            message: `Depends on feature "${dep}", which is not defined.`,
          });
        }
      }
    }
    const planKeys = new Set(
      (((context['plans'] as { plans?: { key: string }[] })?.plans ?? []) as { key: string }[]).map(
        (p) => p.key,
      ),
    );
    const entitlements = (doc['planEntitlements'] ?? []) as Record<string, unknown>[];
    const byFeature = new Map(features.map((f) => [f.key, f]));

    /** Which features one plan turns ON — the input to the dependency check. */
    const enabledByPlan = new Map<string, Set<string>>();
    for (const ent of entitlements) {
      if (ent['enabled'] !== true) continue;
      const planKey = String(ent['planKey']);
      const set = enabledByPlan.get(planKey) ?? new Set<string>();
      set.add(String(ent['featureKey']));
      enabledByPlan.set(planKey, set);
    }

    const seenPairs = new Set<string>();

    for (const [i, ent] of entitlements.entries()) {
      const featureKey = String(ent['featureKey']);
      const planKey = String(ent['planKey']);

      if (!featureKeys.has(featureKey)) {
        issues.push({
          severity: 'error',
          path: `planEntitlements.${i}.featureKey`,
          message: `Grants feature "${featureKey}", which is not defined.`,
        });
      }
      if (planKeys.size > 0 && !planKeys.has(planKey)) {
        issues.push({
          severity: 'error',
          path: `planEntitlements.${i}.planKey`,
          message: `References plan "${planKey}", which is not defined in plans.`,
        });
      }

      const pair = `${planKey}::${featureKey}`;
      if (seenPairs.has(pair)) {
        issues.push({
          severity: 'error',
          path: `planEntitlements.${i}`,
          message: `Plan "${planKey}" grants "${featureKey}" twice, so which row wins is undefined.`,
        });
      }
      seenPairs.add(pair);

      // D-62 / AC-04.9. The `client_viewer` RBAC key stays in the role catalogue
      // untouched; what the decision removed is SELLING it as a plan feature.
      if (/client[._-]?viewer/i.test(featureKey)) {
        issues.push({
          severity: 'error',
          path: `planEntitlements.${i}.featureKey`,
          message:
            'D-62: Client Viewer is not offered as a plan feature. The RBAC key is unchanged; it is simply not sold.',
        });
      }

      // AC-05.4, per plan rather than globally: enabling a feature whose
      // dependency that SAME plan leaves off is rejected here, at validation
      // time, with the dependency named — not discovered at runtime by a
      // customer whose button does nothing.
      if (ent['enabled'] === true) {
        const feature = byFeature.get(featureKey);
        for (const dependency of feature?.dependsOn ?? []) {
          if (!(enabledByPlan.get(planKey)?.has(dependency) ?? false)) {
            issues.push({
              severity: 'error',
              path: `planEntitlements.${i}.featureKey`,
              message: `Plan "${planKey}" enables "${featureKey}", which depends on "${dependency}" — and that is not enabled on this plan.`,
            });
          }
        }

        const valueType = feature?.valueType;
        if (valueType === 'enum') {
          const allowed = feature?.enumValues ?? [];
          const value = ent['enumValue'];
          if (typeof value !== 'string' || value.length === 0) {
            issues.push({
              severity: 'error',
              path: `planEntitlements.${i}.enumValue`,
              message: `"${featureKey}" is an enum feature, so the plan must say which value it grants.`,
            });
          } else if (allowed.length > 0 && !allowed.includes(value)) {
            issues.push({
              severity: 'error',
              path: `planEntitlements.${i}.enumValue`,
              message: `"${value}" is not one of the values "${featureKey}" defines.`,
            });
          }
        }
        if (valueType === 'boolean' && ent['limitValue'] !== null) {
          issues.push({
            severity: 'error',
            path: `planEntitlements.${i}.limitValue`,
            message: `"${featureKey}" is a boolean feature and takes no limit.`,
          });
        }
      }
    }
  }

  if (domain === 'plans') {
    const plans = (doc['plans'] ?? []) as Record<string, unknown>[];

    // The supported-currency list is the `operations` domain's, so "complete
    // price table" means complete against what the owner actually sells in —
    // not against whatever this document happens to mention (AC-04.4, AC-04.10).
    const supported = (
      ((context['operations'] as { supportedCurrencies?: string[] })?.supportedCurrencies ??
        []) as string[]
    ).map((c) => c.toUpperCase());

    // D-11 is a policy in the `credits` domain. A plan may not promise postpaid
    // overage while the platform is configured to hard-stop, because nothing
    // implements the charge — the plan would be selling a capability that does
    // not exist.
    const hardStop = (context['credits'] as { hardStopAtZero?: boolean })?.hardStopAtZero ?? true;

    const seenKeys = new Set<string>();

    for (const [i, plan] of plans.entries()) {
      const key = String(plan['key'] ?? '');
      if (seenKeys.has(key)) {
        issues.push({
          severity: 'error',
          path: `plans.${i}.key`,
          message: `Duplicate plan key "${key}".`,
        });
      }
      seenKeys.add(key);

      // D-62: BrandSpace is not an agency operating system. This is a commercial
      // decision the owner recorded, so it is enforced where plans are created
      // rather than left to reviewer memory (AC-04.9).
      const name = (plan['name'] ?? {}) as Record<string, string>;
      const agencyNamed = [key, name['en'] ?? '', name['ar'] ?? ''].some((value) =>
        /agency|وكالة/i.test(value),
      );
      if (agencyNamed) {
        issues.push({
          severity: 'error',
          path: `plans.${i}.key`,
          message:
            'D-62: the MVP is not an agency operating system, so there is no Agency plan. Use "scale" for larger and multi-brand businesses.',
        });
      }

      const prices = (plan['prices'] ?? []) as {
        currency: string;
        monthlyMinor: number;
        annualMinor: number;
      }[];
      const isActive = plan['status'] === 'active';

      if (isActive && prices.length === 0) {
        issues.push({
          severity: 'error',
          path: `plans.${i}.prices`,
          message: 'An active plan must define at least one currency price (owner decision D-07).',
        });
      }

      const currencies = prices.map((p) => p.currency.toUpperCase());
      if (new Set(currencies).size !== currencies.length) {
        issues.push({
          severity: 'error',
          path: `plans.${i}.prices`,
          message: 'Duplicate currency in the price table.',
        });
      }

      // AC-04.10. Every supported currency needs its OWN explicitly set price:
      // there is no runtime FX conversion anywhere, so a missing row is not a
      // gap the system can fill — it is a plan nobody in that market can buy.
      if (isActive) {
        for (const currency of supported) {
          if (!currencies.includes(currency)) {
            issues.push({
              severity: 'error',
              path: `plans.${i}.prices`,
              message: `No ${currency} price. Every supported currency needs an explicit price — no rate converts one at runtime (D-08).`,
            });
          }
        }
      }

      for (const [j, price] of prices.entries()) {
        if (price.annualMinor > price.monthlyMinor * 12) {
          issues.push({
            severity: 'warning',
            path: `plans.${i}.prices.${j}.annualMinor`,
            message: 'The annual price is higher than twelve monthly payments.',
          });
        }
      }

      const overage = (plan['overagePolicy'] ?? {}) as { mode?: string };
      if (hardStop && overage.mode && overage.mode !== 'block') {
        issues.push({
          severity: 'error',
          path: `plans.${i}.overagePolicy.mode`,
          message:
            'D-11: the MVP hard-stops at zero credits. Postpaid overage is not implemented, so a plan cannot promise it.',
        });
      }

      const downgrade = (plan['downgradeBehavior'] ?? {}) as { excessResources?: string };
      if (downgrade.excessResources && downgrade.excessResources !== 'read_only') {
        issues.push({
          severity: 'error',
          path: `plans.${i}.downgradeBehavior.excessResources`,
          message:
            'D-12: a downgrade never deletes or archives a customer resource. Excess resources become read-only.',
        });
      }

      const rollover = (plan['creditRollover'] ?? {}) as {
        policy?: string;
        capMultiplier?: number;
      };
      if (rollover.policy === 'capped' && !(Number(rollover.capMultiplier) > 0)) {
        issues.push({
          severity: 'error',
          path: `plans.${i}.creditRollover.capMultiplier`,
          message: 'A capped rollover needs a cap above zero, or the policy is really "none".',
        });
      }

      if (Number(plan['trialDays'] ?? 0) > 0 && Number(plan['trialCredits'] ?? 0) === 0) {
        issues.push({
          severity: 'warning',
          path: `plans.${i}.trialCredits`,
          message: 'The trial grants no credits, so no AI action can be tried during it.',
        });
      }

      // PR 6: a trial never gets MORE AI automation actions than the plan it
      // trials. "Not set" on the plan is off, so a trial cap under an unset
      // plan cap would be a trial-only capability nobody can keep.
      const quotas = (plan['quotas'] ?? {}) as Record<string, unknown>;
      const trialCap = capCeiling(quotas['trialAutomationAiActionsPerMonth']);
      const planCap = capCeiling(quotas['automationAiActionsPerMonth']);
      if (trialCap !== 0 && trialCap !== undefined && exceeds(trialCap, planCap)) {
        issues.push({
          severity: 'error',
          path: `plans.${i}.quotas.trialAutomationAiActionsPerMonth`,
          message:
            'The trial allows more AI automation actions per month than the plan itself. Set the trial value at or below the plan value.',
        });
      }

      for (const [j, addOn] of ((plan['addOns'] ?? []) as Record<string, unknown>[]).entries()) {
        const addOnCurrencies = ((addOn['prices'] ?? []) as { currency: string }[]).map((p) =>
          p.currency.toUpperCase(),
        );
        for (const currency of supported) {
          if (isActive && !addOnCurrencies.includes(currency)) {
            issues.push({
              severity: 'error',
              path: `plans.${i}.addOns.${j}.prices`,
              message: `Add-on "${String(addOn['key'])}" has no ${currency} price.`,
            });
          }
        }
      }
    }
  }

  if (domain === 'assets') {
    // PR F (g), Q13 — turning scanning off is said twice, on purpose.
    const scanning = (doc['scanning'] ?? {}) as {
      required?: boolean;
      provider?: string;
      scanii?: { endpoint?: string | null };
    };
    if (scanning.provider === 'none' && scanning.required !== false) {
      issues.push({
        severity: 'error',
        path: 'scanning.required',
        message:
          'Scanning provider "none" means uploads are not scanned. Set scanning.required to false to say so.',
      });
    }
    if (scanning.provider !== 'none' && scanning.required === false) {
      issues.push({
        severity: 'error',
        path: 'scanning.provider',
        message:
          'scanning.required is false, so the provider must be "none": a configured scanner is always used.',
      });
    }
    if (scanning.provider === 'scanii' && !scanning.scanii?.endpoint) {
      issues.push({
        severity: 'error',
        path: 'scanning.scanii.endpoint',
        message: "The Scanii provider needs its scan URL, copied from Scanii's documentation.",
      });
    }
  }

  if (domain === 'credits') {
    // D-11 was approved and nothing implements postpaid overage. Letting this
    // be switched off would silently produce a wallet that goes negative with
    // no billing path behind it.
    if (doc['hardStopAtZero'] === false) {
      issues.push({
        severity: 'error',
        path: 'hardStopAtZero',
        message:
          'D-11: postpaid overage is not implemented for the MVP. The hard stop cannot be switched off until it is.',
      });
    }
    const thresholds = (doc['lowBalanceThresholdPercents'] ?? []) as number[];
    if (new Set(thresholds).size !== thresholds.length) {
      issues.push({
        severity: 'error',
        path: 'lowBalanceThresholdPercents',
        message: 'Duplicate low-balance threshold.',
      });
    }
  }

  if (domain === 'beta-cohorts') {
    const cohorts = (doc['cohorts'] ?? []) as { key: string }[];
    const seen = new Set<string>();
    for (const [i, cohort] of cohorts.entries()) {
      if (seen.has(cohort.key)) {
        issues.push({
          severity: 'error',
          path: `cohorts.${i}.key`,
          message: `Duplicate cohort key "${cohort.key}".`,
        });
      }
      seen.add(cohort.key);
    }
  }

  if (domain === 'ai.budgets') {
    // D-573 — the platform ceiling is in one currency and no model is priced in another.
    const platformCurrency = String(
      ((doc['platform'] ?? {}) as { currency?: string }).currency ?? 'USD',
    ).toUpperCase();
    const models = ((context['ai.models'] as { models?: ModelLike[] })?.models ??
      []) as ModelLike[];
    for (const model of models) {
      const currency = String(model.costCurrency ?? 'USD').toUpperCase();
      if (currency !== platformCurrency) {
        issues.push({
          severity: 'error',
          path: 'platform.currency',
          message: `Model "${model.key}" is priced in ${currency}, the platform ceiling in ${platformCurrency}. There is no conversion: price every model in the ceiling's currency.`,
        });
      }
    }
    const platform = (doc['platform'] ?? {}) as Record<string, number | null>;
    const platformDay = platform['providerCostPerDayMicroMinor'];
    const platformMonth = platform['providerCostPerMonthMicroMinor'];
    if (
      typeof platformDay === 'number' &&
      typeof platformMonth === 'number' &&
      platformDay > platformMonth
    ) {
      issues.push({
        severity: 'error',
        path: 'platform.providerCostPerDayMicroMinor',
        message:
          'The daily platform ceiling exceeds the monthly one, so the monthly one is unreachable.',
      });
    }

    const perPlan = (doc['perPlan'] ?? []) as { planKey: string }[];
    const seen = new Set<string>();
    for (const [i, entry] of perPlan.entries()) {
      if (seen.has(entry.planKey)) {
        // Two entries for one plan means the ceiling depends on iteration
        // order, so a customer's refusal would too.
        issues.push({
          severity: 'error',
          path: `perPlan.${i}.planKey`,
          message: `Duplicate budget entry for plan "${entry.planKey}".`,
        });
      }
      seen.add(entry.planKey);
    }

    const scopes = [
      { path: 'defaults', value: doc['defaults'] },
      ...perPlan.map((entry, i) => ({ path: `perPlan.${i}`, value: entry })),
    ];
    for (const scope of scopes) {
      const limits = (scope.value ?? {}) as Record<string, number | null>;
      const day = limits['creditsPerDayMilli'];
      const month = limits['creditsPerMonthMilli'];
      const dayIsSet = typeof day === 'number';
      const monthIsSet = typeof month === 'number';
      if (dayIsSet && monthIsSet && day > month) {
        // The monthly ceiling would be unreachable, and the daily one would
        // never bind — an operator has almost certainly transposed them.
        issues.push({
          severity: 'error',
          path: `${scope.path}.creditsPerDayMilli`,
          message:
            'The daily credit ceiling exceeds the monthly one, so the monthly one is unreachable.',
        });
      }
    }
  }

  /*
   * M-9 (D-586): MAINTENANCE MODE IS NOT ACTIVE YET. Nothing in the product
   * reads `operations.maintenanceMode`, so turning it on changes nothing for
   * customers. Said here, as a warning on the field, so an operator in an
   * incident is not misled; it is labelled the same way in
   * docs/CONTROL-CENTER-SETTINGS.md and the Simple mode never offers it.
   */
  if (domain === 'operations') {
    const maintenance = doc['maintenanceMode'] as Record<string, unknown> | undefined;
    if (maintenance?.['enabled'] === true) {
      issues.push({
        severity: 'warning',
        path: 'maintenanceMode.enabled',
        message:
          'Not active yet: maintenance mode does nothing for customers in this release. Do not rely on it in an incident.',
      });
    }
  }

  if (domain === 'ai.credit-rules') {
    const costs = (doc['costs'] ?? []) as CostLike[];
    const seenRows = new Map<string, number>();
    for (const [i, cost] of costs.entries()) {
      const selector = `${cost.taskKey}|${cost.modelKey}|${cost.imageQuality ?? ''}`;
      const first = seenRows.get(selector);
      if (first !== undefined) {
        issues.push({
          severity: 'error',
          path: `costs.${i}`,
          message: `Duplicates costs.${first}: the same task, model and image quality are priced twice, and only the first would ever apply.`,
        });
      } else {
        seenRows.set(selector, i);
      }
    }
    const models = ((context['ai.models'] as { models?: ModelLike[] })?.models ??
      []) as ModelLike[];
    const reported = new Set<string>();
    for (const pair of routedPairs(context['ai.routing'])) {
      const key = `${pair.taskKey}|${pair.modelKey}`;
      if (reported.has(key)) continue;
      const missing = missingPrices(costs, pair.taskKey, pair.modelKey, models);
      if (missing.length > 0) {
        reported.add(key);
        issues.push({
          severity: 'error',
          path: 'costs',
          message: unpricedMessage(pair.taskKey, pair.modelKey, missing),
        });
      }
    }
    for (const [i, cost] of ((doc['costs'] ?? []) as Record<string, unknown>[]).entries()) {
      if (Number(cost['baseMilliCredits']) === 0 && Number(cost['perUnitMilliCredits']) === 0) {
        issues.push({
          severity: 'warning',
          path: `costs.${i}`,
          message: 'This task is free at every volume. Confirm that is intended.',
        });
      }
      /*
       * F-109 (D-14): customers see whole credits, rounded up. A rule that is
       * not a whole number of credits per action shows a price above the
       * actual charge; one that is, shows exactly the charge.
       */
      const wholePerAction =
        cost['unit'] === 'request' &&
        Number(cost['perUnitMilliCredits'] ?? 0) === 0 &&
        Number(cost['baseMilliCredits']) % 1000 === 0;
      if (!wholePerAction) {
        issues.push({
          severity: 'warning',
          path: `costs.${i}`,
          message:
            'Customers see whole credits, rounded up. Price this task in whole credits per action (unit "request", no per-unit amount, base a multiple of 1,000 milli-credits) so the shown price equals the charge.',
        });
      }
    }
  }

  /*
   * PR 3 (F-113, D-15) — WHAT EACH PRICE EARNS AT ITS WORST CASE, as a
   * warning, whichever of the three documents is changing: a credit price, a
   * model rate, or a route's output ceiling moves the same margin.
   */
  if (domain === 'ai.credit-rules') {
    issues.push(
      ...marginWarnings(doc, context['ai.models'], context['ai.routing'], (i) =>
        i < 0 ? 'creditValueMicroMinor' : `costs.${i}`,
      ),
    );
  }
  if (domain === 'ai.models' || domain === 'ai.routing') {
    issues.push(
      ...marginWarnings(
        context['ai.credit-rules'],
        domain === 'ai.models' ? doc : context['ai.models'],
        domain === 'ai.routing' ? doc : context['ai.routing'],
        (i) => (i < 0 ? '' : `ai.credit-rules.costs.${i}`),
      ).filter((issue) => issue.path !== ''),
    );
  }

  /*
   * THE SAME GUARANTEE FROM THE OTHER SIDE: a routing change may not send a task
   * to a model the ACTIVE credit rules do not price. Checked only once credit
   * rules exist, so a fresh installation can still be configured in any order;
   * the order that always works is "price it, then route to it".
   */
  if (domain === 'ai.routing' && context['ai.credit-rules'] !== undefined) {
    const active = CONFIG_DOMAINS['ai.credit-rules'].schema.safeParse(context['ai.credit-rules']);
    if (active.success) {
      const costs = (active.data as { costs: CostLike[] }).costs;
      const models = ((context['ai.models'] as { models?: ModelLike[] })?.models ??
        []) as ModelLike[];
      for (const pair of routedPairs(doc)) {
        const missing = missingPrices(costs, pair.taskKey, pair.modelKey, models);
        if (missing.length > 0) {
          issues.push({
            severity: 'error',
            path: `rules.${pair.rule}.${pair.where}`,
            message: unpricedMessage(pair.taskKey, pair.modelKey, missing).replace(
              'is routed by ai.routing but has no credit price',
              'has no price in the active ai.credit-rules',
            ),
          });
        }
      }
    }
  }

  if (domain === 'feature-flags') {
    const flags = (doc['flags'] ?? []) as Record<string, unknown>[];
    for (const [i, flag] of flags.entries()) {
      const enabled = (flag['enabledForWorkspaces'] ?? []) as string[];
      const disabled = (flag['disabledForWorkspaces'] ?? []) as string[];
      const overlap = enabled.filter((w) => disabled.includes(w));
      if (overlap.length > 0) {
        issues.push({
          severity: 'error',
          path: `flags.${i}`,
          message: `Workspace ${overlap[0]} appears in both the enabled and disabled lists.`,
        });
      }
    }
  }

  return issues;
}

export function validateConfiguration(
  domain: ConfigDomain,
  payload: unknown,
  context: ConfigContext = {},
): ValidationReport {
  const { issues: structuralIssues, parsed } = structural(domain, payload);
  if (domain === 'ai.credit-rules') structuralIssues.push(...unknownCreditRuleKeys(payload));
  // Semantic checks assume a well-formed document, so they only run once the
  // structure holds — otherwise every error would be reported twice. They run
  // against the PARSED document, so a field the author omitted is seen as its
  // default rather than as `undefined`.
  const semanticIssues = structuralIssues.length === 0 ? semantic(domain, parsed, context) : [];
  const issues = [...structuralIssues, ...semanticIssues];
  return {
    valid: issues.every((i) => i.severity !== 'error'),
    issues,
    // A report stamp, not an input to any decision — the same exemption the
    // logger takes for its own timestamps.
    checkedAt: systemClock.now().toISOString(),
  };
}

/**
 * An AI automation cap as a ceiling: 0 when not set (off), the number when
 * limited, `null` when unlimited. `undefined` for a shape the schema refused
 * already, so this check adds no second error to it.
 */
function capCeiling(raw: unknown): number | null | undefined {
  if (raw === undefined || raw === null) return 0;
  const cap = raw as { kind?: unknown; value?: unknown };
  if (cap.kind === 'unlimited') return null;
  if (cap.kind === 'limited' && typeof cap.value === 'number') return cap.value;
  return undefined;
}

/** Is ceiling `a` above ceiling `b`? `null` is unlimited. */
function exceeds(a: number | null, b: number | null | undefined): boolean {
  if (b === undefined) return false;
  if (b === null) return false;
  if (a === null) return true;
  return a > b;
}
