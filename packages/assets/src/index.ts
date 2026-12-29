export {
  assertAssetBrandInScope,
  assertPermission,
  assetBrandScopeFilter,
  hasPermission,
  type AssetActor,
} from './actor';
export * from './errors';
export {
  ASSETS_CONFIG_DOMAIN,
  assetPolicyFrom,
  kindForMimeType,
  maxBytesForKind,
  resolveAssetPolicy,
  TenantAssetPolicySource,
  type AssetPolicy,
  type CatalogueReader,
  type DerivativePolicy,
  type ProcessingPolicy,
  type ScanningPolicy,
  type UploadPolicy,
} from './policy';
export {
  checkAssetSignature,
  checkUploadedFile,
  extensionMatchesType,
  normaliseFileName,
  resolveFontType,
  signatureIsKnown,
  type FontTypeResolution,
  type NormalisedFileName,
} from './file-safety';
export {
  assetObjectKey,
  assetVersionAttemptKey,
  derivativeObjectKey,
  uploadStagingKey,
} from './storage-keys';
export {
  createVirusScanner,
  EICAR_TEST_STRING,
  MockVirusScanner,
  NoVirusScanner,
  ScaniiVirusScanner,
  SCAN_FAILURE_PROBE,
  type ScanResult,
  type ScanVerdict,
  type VirusScanner,
} from './scanning';
export {
  canPreviewWithoutDerivative,
  ENCODABLE_KINDS,
  ENCODABLE_MIME_TYPES,
  DerivativeRefusedError,
  type DerivativeEncoder,
  type EncodedDerivative,
  INLINE_PREVIEW_MAX_BYTES,
  planDerivatives,
  type PlannedDerivative,
} from './derivatives';
export {
  AssetUploadService,
  type AssetUploadServiceOptions,
  type InitiatedUpload,
  type InitiateUploadInput,
} from './upload';
export {
  AssetLibraryService,
  isSelectable,
  type AssetLibraryServiceOptions,
  type AssetPage,
  type AssetUse,
  type AssetSortField,
  type BrowseAssetsInput,
  type SortDirection,
} from './library';
export {
  ASSET_WORKER_LOCK_SECONDS,
  AssetProcessingService,
  findStuckAssetJobs,
  recoverStuckAssetJob,
  stuckAssetThresholdSeconds,
  type AssetClaim,
  type AssetProcessingServiceOptions,
  type ProcessAssetResult,
  type StuckAssetJob,
} from './processing';
export {
  AssetVersionService,
  type AssetVersionServiceOptions,
  type VersionCompensationFailure,
} from './versions';
export {
  AssetDownloadService,
  type AssetDownloadServiceOptions,
  type LoadedDerivative,
} from './download';
export {
  AssetMaintenanceService,
  findUnclaimedAssetJobs,
  type AssetMaintenanceOptions,
} from './maintenance';

/*
 * PHASE 8 — the publishable-media predicate and resolver.
 *
 * EXPORTED BECAUSE TWO SUBSYSTEMS ASK THE SAME QUESTION: the Content Studio
 * when an author attaches a picture, and the publish pipeline just before a
 * payload reaches a provider. `ContentVariant.assetIds` is a uuid array and
 * cannot carry a composite foreign key, so this predicate IS the tenant
 * boundary for media, and there must be exactly one of it.
 */
export {
  PUBLISHABLE_ASSET_KINDS,
  PublishMediaResolver,
  publishableAssetWhere,
  publishableMediaNotFound,
} from './publishable';
export type { PublishMediaResolverOptions, ResolvedPublishMedia } from './publishable';
export {
  BrandFontService,
  brandFontNotFound,
  type BrandFontServiceOptions,
  type BrandFontStatus,
  type BrandFontView,
  type PreviousAssetOutcome,
} from './brand-fonts';
export {
  PICTURE_TYPES,
  avatarObjectKey,
  checkPicture,
  pictureContentType,
  workspaceLogoObjectKey,
  type PictureCheck,
  type PictureRefusal,
  type PictureType,
} from './picture';
