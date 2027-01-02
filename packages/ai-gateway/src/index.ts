/**
 * Provider-agnostic AI Gateway — docs/AI-GATEWAY.md.
 *
 * The public surface of the package. No provider SDK may be imported outside
 * this package (lint-enforced), and nothing outside it may import a provider
 * adapter's module directly: callers work through the contracts exported here.
 */
export {
  AI_FAILURE_CLASSES,
  AI_NOT_AVAILABLE_MESSAGE,
  AiProviderError,
  OutputRejectedError,
  customerMessageFor,
  gatewayError,
  isFallbackEligible,
  isRetryable,
} from './errors';
export type { AiFailureClass } from './errors';

export { AI_MODALITIES } from './adapter';
export {
  IMAGE_ATTEMPT_TIMEOUT_MS,
  attemptTimeoutMsFor,
  fallsBackAfter,
  retriesAfter,
} from './attempt-policy';
export {
  DEFAULT_IMAGE_SIZING,
  parseImageSize,
  resolveImageSize,
  type ImageSizing,
} from './image-sizing';
export type {
  ImageQuality,
  AdapterContext,
  AdapterRegistry,
  AiModality,
  AiProviderAdapter,
  ConnectionTestResult,
  ImageRequest,
  ImageResult,
  ModerationRequest,
  ModerationResult,
  TextRequest,
  TextResult,
  UsageUnits,
  GeneratedImage,
  ChatImage,
  ChatTurn,
  ToolCallRequest,
  ToolSpec,
} from './adapter';

/**
 * The development image encoder, exported so a fixture can make a REAL picture.
 *
 * WHY A TEST NEEDS IT. The Asset Library checks a file's own signature before
 * storing it and refuses a duplicate checksum, both correctly — so a fixture
 * cannot hand it a fake buffer and cannot hand it the same buffer twice. This
 * is the one PNG encoder in the repository that is dependency-free and seeded,
 * which makes it exactly the right thing for a run-unique upload.
 *
 * IT REMAINS A DEVELOPMENT DOUBLE. Nothing in the product calls it outside the
 * mock adapter.
 */
export { deterministicPng } from './adapters/deterministic-image';

export { MockProviderAdapter } from './adapters/mock';
export type { MockAdapterOptions, MockCall, MockDirective } from './adapters/mock';

export {
  AI_TASK_KEYS,
  AI_TASKS,
  capabilityForTask,
  findAiTask,
  isAiTaskKey,
  MVP_AI_TASK_KEYS,
  REQUESTED_AI_CAPABILITIES,
  tasksForCapability,
  tasksWithInconsistentModality,
} from './tasks';
export type { AiTaskDefinition, AiTaskKey } from './tasks';

export {
  assessCapability,
  NO_CAPABILITY_ROUTING,
  resolveCapabilityRoute,
  reasonsWith,
  resolveRoute,
  RoutingError,
} from './routing';
export type {
  AiRoutingProfile,
  CapabilityCandidate,
  CapabilityRoute,
  CapabilityRouting,
  RegisteredModel,
  ResolvedRoute,
  RoutingQuery,
  ReasoningEffort,
  RoutingRule,
} from './routing';

/* Phase 10 — the capability vocabulary (§5) and the catalogue it checks. */
export {
  AI_CAPABILITIES,
  AI_CAPABILITY_KEYS,
  capabilityRefusal,
  findAiCapability,
  isAiCapabilityKey,
  modelSatisfies,
  NO_MODEL_FEATURES,
} from './capabilities';
export type {
  AiCapabilityDefinition,
  AiCapabilityKey,
  ModelFeatureDeclaration,
  ModelFeatureRequirements,
} from './capabilities';

export {
  assessMargin,
  billableMilliUnits,
  creditsChargedMilli,
  estimateReservationMilli,
  findCreditRule,
  isFixedPrice,
  PricingError,
  providerCostMicroMinor,
  requiredPriceMicroMinor,
} from './pricing';
export type { AiBillingUnit, CreditRule, MarginAssessment, ModelCostBasis } from './pricing';

export {
  estimatePromptTokens,
  reservationOverrun,
  measurePlatformSpend,
  operatorFailureDetail,
  operatorFailureReason,
  purgeExpiredOutputs,
} from './gateway';
export { AiGateway, PRICE_CHANGED, isPriceChanged, priceChanged } from './gateway';
export type {
  AiConfiguration,
  AiQuote,
  AiSweepResult,
  AiConfigurationSource,
  AiGatewayOptions,
  AiGatewayRequest,
  AiGatewayResult,
  AiImageInput,
  AiInput,
  AiOutput,
  AiProviderConfig,
  AiTextInput,
  ProviderCredentialSource,
  ReservationOverrun,
} from './gateway';

export {
  assessBudget,
  assessPlatformBudget,
  budgetRefusal,
  BudgetExceededError,
  PLATFORM_ALERT_THRESHOLDS,
  PlatformAiPausedError,
  platformPeriodStarts,
  platformThresholdsReached,
  resolveBudget,
  withinRequestCostCap,
} from './budgets';
export type {
  AiBudgets,
  BudgetBreach,
  BudgetDecision,
  BudgetLimits,
  BudgetUsage,
  PlanBudgetLimits,
  PlatformAlertThreshold,
  PlatformBudgetDecision,
  PlatformBudgetLimits,
  PlatformPeriod,
  PlatformSpend,
  PlatformThresholdCrossing,
} from './budgets';

export { ConfigurationAiSource } from './config-source';
export { aiAvailability, aiAvailableFor } from './availability';

export {
  AI_PAGE_SIZES,
  AI_REFUND_WINDOW_DAYS,
  AI_USAGE_READ_PERMISSION,
  AiUsageExplorer,
  DEFAULT_AI_PAGE_SIZE,
  MAX_AI_PAGE_SIZE,
} from './explorer';
export type {
  AiExplorerActor,
  AiLedgerEntry,
  AiPage,
  AiRequestDetail,
  AiRequestFilter,
  AiRequestListItem,
  AiUsageExplorerOptions,
  AiUsageRollupRow,
} from './explorer';

export {
  answerLanguageInstruction,
  ENGLISH_INSTRUCTION,
  FORMAL_ARABIC_INSTRUCTION,
  languageInstruction,
} from './prompt-language';
