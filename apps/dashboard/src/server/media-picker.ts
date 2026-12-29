import 'server-only';
import { assetBrandScopeFilter } from '@brandspace/assets';
import { systemClock } from '@brandspace/shared';
import { holdsPermission, type WorkspaceSession } from './customer-context';
import { inAssetLibrary } from './assets-context';

function rightsLapsed(expiry: Date | null): boolean {
  return expiry !== null && expiry.getTime() <= systemClock.now().getTime();
}

/**
 * THE MEDIA A COMPOSER MAY OFFER, AND A PREVIEW TOKEN FOR EACH (AC-27.2).
 *
 * ONE LIBRARY, NOT A SECOND ONE. This reads the SAME `Asset` table the Asset
 * Library screen reads, through the same tenant-scoped client and the same
 * download-grant issuer. There is no Content Studio media store and there must
 * never be one: a second library is two answers to "where is our artwork?"
 * (D-193).
 *
 * WHAT IS OFFERED: the brand's own images and video, plus the workspace-SHARED
 * shelf (`brandId IS NULL`), READY and CLEAN only. A quarantined, failed, still
 * uploading or soft-deleted asset is not shown, because offering one would let
 * an author build a post around a file that can never publish.
 *
 * THE TOKEN IS AN OPAQUE, EXPIRING GRANT — never a storage key and never a
 * signed URL in a column. Exactly what the Asset Library screen uses; the route
 * that redeems it re-checks the session, the workspace and the expiry.
 */

export interface MediaOption {
  readonly id: string;
  readonly name: string;
  readonly kind: string;
  readonly mimeType: string;
  readonly width: number | null;
  readonly height: number | null;
  /** PHASE 6 FINAL — a video's length, when the processor measured it. */
  readonly durationMs: number | null;
  /** D-286 — the licence has ended; the file can no longer be published. */
  readonly rightsExpired: boolean;
  /** True for the workspace-shared shelf, so the screen can say so. */
  readonly shared: boolean;
  /** `null` when no inline preview can be issued; the row still lists. */
  readonly previewToken: string | null;
}

export async function listMediaOptions(input: {
  readonly workspaceId: string;
  readonly brandId: string;
  readonly userId: string;
  readonly permissionKeys: readonly string[];
  readonly brandScope: readonly string[];
  readonly limit?: number;
}): Promise<readonly MediaOption[]> {
  /*
   * A MEMBER WITHOUT `assets.read` IS OFFERED NOTHING, and that is not a
   * silent failure: the composer shows the honest "no media" state, and the
   * download service would refuse the grant anyway. Checking here as well keeps
   * a pointless query off the request.
   */
  if (!input.permissionKeys.includes('assets.read')) return [];

  return inAssetLibrary(input.workspaceId, async (services) => {
    const library = await services.library();
    const download = await services.download();
    const actor = {
      userId: input.userId,
      permissionKeys: input.permissionKeys,
      brandScope: input.brandScope,
    };

    const page = await library.browse({
      actor,
      brandId: input.brandId,
      // The brand's own shelf AND the shared one, which is what an author means
      // by "our pictures".
      includeShared: true,
      kinds: ['IMAGE', 'VIDEO'],
      statuses: ['READY'],
      limit: input.limit ?? 60,
    });

    // D-617 — one query for the page's thumbnails.
    const thumbnails = await download.derivativesFor(
      page.items.map((asset) => asset.id),
      'THUMBNAIL',
    );
    return Promise.all(
      page.items
        // D-286: a lapsed licence is not offered, exactly as publishing refuses it.
        .filter(
          (asset) =>
            asset.scanStatus === 'CLEAN' &&
            asset.deletedAt === null &&
            !rightsLapsed(asset.rightsExpiryAt),
        )
        .map(async (asset): Promise<MediaOption> => {
          // B1 — from the row already loaded: no second read per tile.
          const token =
            download.inlineGrantForLoaded(asset, actor, thumbnails.get(asset.id) ?? null)?.token ??
            null;
          return {
            id: asset.id,
            name: asset.name,
            kind: asset.kind,
            mimeType: asset.mimeType,
            width: asset.width,
            height: asset.height,
            durationMs: asset.durationMs ?? null,
            rightsExpired: false,
            shared: asset.brandId === null,
            previewToken: token,
          };
        }),
    );
  });
}

/**
 * A preview grant for ONE asset, for a screen that has just created it.
 *
 * SAME ISSUER, SAME CHECKS as the Asset Library's listing: the download service
 * re-verifies `assets.read`, the workspace and the member's BrandScope, and
 * refuses an asset that is not selectable. This is a convenience for the
 * Creative Studio, never a shortcut past any of that.
 *
 * It returns the asset's NAME too, because the screen that shows the picture
 * also has to label it, and a second round trip for a string is a second round
 * trip.
 */
export async function issuePreviewToken(input: {
  readonly workspaceId: string;
  readonly assetId: string;
  readonly userId: string;
  readonly permissionKeys: readonly string[];
  readonly brandScope: readonly string[];
}): Promise<{ previewToken: string | null; name: string }> {
  return inAssetLibrary(input.workspaceId, async (services) => {
    const download = await services.download();
    const issued = await download.grantFor({
      assetId: input.assetId,
      actor: {
        userId: input.userId,
        permissionKeys: input.permissionKeys,
        brandScope: input.brandScope,
      },
      disposition: 'inline',
    });
    return { previewToken: issued.grant.token, name: issued.asset.name };
  });
}

/**
 * Preview grants for a specific set of asset ids, keyed by id.
 *
 * FOR A SCREEN THAT ALREADY KNOWS WHAT IT IS SHOWING — an approval under
 * review, a calendar entry — rather than one browsing a library. It issues the
 * same expiring, per-viewer grants through the same download service, which
 * re-checks the permission, the workspace and the member's BrandScope.
 *
 * AN ID THAT CANNOT BE RESOLVED IS SIMPLY ABSENT FROM THE MAP. A deleted or
 * quarantined asset is not shown as a broken tile: the publish pipeline would
 * refuse it too, and a broken tile would suggest the post is still whole.
 */
export async function mediaForVariants(input: {
  readonly workspaceId: string;
  readonly userId: string;
  readonly permissionKeys: readonly string[];
  readonly brandScope: readonly string[];
  readonly assetIds: readonly string[];
}): Promise<Map<string, MediaOption>> {
  const unique = [...new Set(input.assetIds)];
  if (unique.length === 0 || !input.permissionKeys.includes('assets.read')) {
    return new Map();
  }

  return inAssetLibrary(input.workspaceId, async (services) => {
    const library = await services.library();
    const download = await services.download();
    const actor = {
      userId: input.userId,
      permissionKeys: input.permissionKeys,
      brandScope: input.brandScope,
    };

    const found = new Map<string, MediaOption>();
    for (const assetId of unique) {
      const asset = await library.get(assetId, actor).catch(() => null);
      if (!asset || asset.status !== 'READY' || asset.scanStatus !== 'CLEAN') continue;
      const token = await download
        .grantFor({ assetId, actor, disposition: 'inline' })
        .then((issued) => issued.grant.token)
        .catch(() => null);
      found.set(assetId, {
        id: asset.id,
        name: asset.name,
        kind: asset.kind,
        mimeType: asset.mimeType,
        width: asset.width,
        height: asset.height,
        durationMs: asset.durationMs ?? null,
        // Still drawn, so the author can see WHICH slide lapsed and replace it.
        rightsExpired: rightsLapsed(asset.rightsExpiryAt),
        shared: asset.brandId === null,
        previewToken: token,
      });
    }
    return found;
  });
}

/** One picture to choose, or one already chosen. */
export interface PictureTile {
  readonly assetId: string;
  readonly name: string;
  readonly url: string;
}

const assetActor = ({ customer, workspace }: WorkspaceSession) => ({
  userId: customer.userId,
  permissionKeys: workspace.permissionKeys,
  brandScope: workspace.brandScope,
});

/** How many pictures My Space offers at a time. */
const PICTURES_PAGE = 48;

/**
 * MY SPACE (D-632) — THE PICTURES A PERSON MAY PUT ON A PROJECT: every image
 * they may see in Media, in any brand of theirs, newest first. A lapsed licence
 * is not offered, as in the composer. Someone without `assets.read` has none.
 */
export async function pictureChoices(
  session: WorkspaceSession,
  locale: string,
  input: { readonly search: string; readonly cursor: string | null },
): Promise<{ readonly pictures: readonly PictureTile[]; readonly next: string | null }> {
  if (!holdsPermission(session.workspace, 'assets.read')) return { pictures: [], next: null };
  const actor = assetActor(session);
  return inAssetLibrary(session.workspace.workspaceId, async (services) => {
    const page = await (
      await services.library()
    ).browse({
      actor,
      kinds: ['IMAGE'],
      statuses: ['READY'],
      search: input.search,
      cursor: input.cursor,
      limit: PICTURES_PAGE,
    });
    const download = await services.download();
    const thumbnails = await download.derivativesFor(
      page.items.map((asset) => asset.id),
      'THUMBNAIL',
    );
    const pictures = page.items.flatMap((asset): PictureTile[] => {
      if (rightsLapsed(asset.rightsExpiryAt)) return [];
      const grant = download.inlineGrantForLoaded(asset, actor, thumbnails.get(asset.id) ?? null);
      return grant
        ? [{ assetId: asset.id, name: asset.name, url: fileUrl(locale, grant.token) }]
        : [];
    });
    return { pictures, next: page.nextCursor };
  });
}

const fileUrl = (locale: string, token: string) => `/${locale}/assets/file/${token}`;

/**
 * Where to show these files from, for this person, now. The download service
 * decides again for each one, so a file that has left Media since has no entry.
 */
export async function pictureUrls(
  session: WorkspaceSession,
  locale: string,
  assetIds: readonly string[],
): Promise<ReadonlyMap<string, string>> {
  const { workspaceId } = session.workspace;
  if (assetIds.length === 0 || !holdsPermission(session.workspace, 'assets.read')) return new Map();
  const actor = assetActor(session);
  const ids = [...new Set(assetIds)];
  return inAssetLibrary(workspaceId, async (services) => {
    const rows = await services.db.asset.findMany({
      where: { workspaceId, id: { in: ids }, ...assetBrandScopeFilter(actor) },
    });
    const download = await services.download();
    const thumbnails = await download.derivativesFor(ids, 'THUMBNAIL');
    return new Map(
      rows.flatMap((asset) => {
        const grant = download.inlineGrantForLoaded(asset, actor, thumbnails.get(asset.id) ?? null);
        return grant ? [[asset.id, fileUrl(locale, grant.token)] as const] : [];
      }),
    );
  });
}
