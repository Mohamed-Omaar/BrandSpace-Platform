/**
 * THE AI CREATIVE STUDIO — image generation and adaptation (D-16, AC-28).
 *
 * IMAGES ONLY, AND THAT IS A DECISION RATHER THAN A STOPPING POINT. D-16
 * excluded video and voice from the MVP; `AI_TASKS` marks both as
 * `mvpApproved: false`, and nothing in this package can reach them.
 *
 * WHY A PACKAGE OF ITS OWN. It is the one place that needs BOTH the AI Gateway
 * (which carries the platform's database identity and moves the credit ledger)
 * and the Asset Library (which is tenant-scoped under RLS). Putting it inside
 * either would drag that dependency into a place F-07 keeps it out of — and
 * `packages/content` would then import the asset upload path purely so that a
 * different feature could live there.
 */
export {
  CREATIVE_BRAND_BRAIN_AREAS,
  CREATIVE_DO_DONT_AREAS,
  CREATIVE_KNOWLEDGE_AREAS,
  CREATIVE_VOICE_AREAS,
  CREATIVE_KNOWLEDGE_LINES,
  CreativeStudioService,
  brandImagePrompt,
  creativeAiKey,
  brandTypography,
  colourBalancePromptLine,
  creativeBriefRequired,
  creativeGenerationFailed,
  creativeReturnedNoBytes,
  unknownCreativeFormat,
} from './studio';
export type {
  BrandIdentityInput,
  CreativeChoice,
  CreativeComposition,
  CreativeRun,
  CreativeStudioOptions,
  GenerateCreativeInput,
  GeneratedCreative,
} from './studio';
export { CREATIVE_FORMATS, adaptationsFor, findCreativeFormat } from './formats';
export type { CreativeFormat } from './formats';
export {
  CREATIVE_JOB_CHECK_POLL_MS,
  CREATIVE_JOB_CHECK_WAIT_MS,
  CREATIVE_JOB_MAX_ATTEMPTS,
  CREATIVE_JOB_QUEUED_STALE_MS,
  CREATIVE_JOB_RUNNING_STALE_MS,
  CREATIVE_HEADLINE_MAX,
  CreativeGenerationJobs,
  batchKey,
  creativeChoice,
  creativeColourBalance,
  creativeHeadline,
  failureReasonOf,
  findDueCreativeRefunds,
  finishCreativeRefund,
  findStaleCreativeJobs,
  runCreativeGenerationJob,
} from './generation-jobs';
export { recentCreativeJobs, viewOf } from './job-view';
export type { CreativeJobStatus, CreativeJobView } from './job-view';
export type {
  CreativeChoiceInput,
  CreativeImageCheck,
  CreativeJobFailure,
  CreativeJobFinish,
  CreativeJobOutcome,
  CreativeJobRunHost,
  EnqueueCreativeJobInput,
  OfferedChoices,
  StaleCreativeJob,
} from './generation-jobs';
export {
  DEFAULT_HEADLINE_FONT_KEY,
  LOGO_MIN_CONTRAST,
  composeImage,
  headlineFontFor,
  headlineLanguage,
} from './composite';
export type { ComposeInput, ComposePlacement, ComposeResult, Rect } from './composite';
export {
  MEASURE_SIZE,
  NEUTRAL_MATCH_DISTANCE,
  NEUTRAL_MAX_BLACK_LIGHTNESS,
  NEUTRAL_MAX_CHROMA,
  NEUTRAL_MIN_WHITE_LIGHTNESS,
  isNeutral,
  measureColourBalance,
  oklab,
  parseHexColour,
  percentagesOf,
} from './colour-measure';
export { BRAND_COLOUR_BALANCE_PERMISSION, saveBrandColourBalance } from './brand-colour-balance';
export type {
  SaveBrandColourBalanceInput,
  SaveBrandColourBalanceOutcome,
} from './brand-colour-balance';
