import type { PrismaClient } from '@prisma/client';
import sharp from 'sharp';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  AssetDownloadService,
  AssetProcessingService,
  AssetUploadService,
  EICAR_TEST_STRING,
  assetPolicyFrom,
  createVirusScanner,
  type AssetActor,
  type DerivativeEncoder,
} from '@brandspace/assets';
import { parseConfigPayload } from '@brandspace/config';
import { withWorkspace } from '@brandspace/database';
import { UsageService } from '@brandspace/entitlements';
import { DownloadGrantIssuer, InMemoryObjectStore } from '@brandspace/storage';
import { WORKSPACE_PERMISSIONS } from '@brandspace/shared';
import { SharpDerivativeEncoder } from '../../apps/worker/src/image-encoder';
import { appRoleClient, createIsolationFixtures, type IsolationFixtures } from './fixtures';

/**
 * THUMBNAILS FOR UPLOADS (owner, 2026-12-02, D-617) — against real
 * PostgreSQL, through the real upload and processing services, the mock
 * scanner and the worker's own `sharp` encoder:
 *
 *   - a clean photo gets a THUMBNAIL and a PREVIEW (WebP, inside their edge,
 *     no metadata), each a row and an object;
 *   - an infected file is NEVER decoded: the encoder is not called;
 *   - without an encoder (any process but the worker) nothing is decoded;
 *   - an image over the pixel cap keeps no derivative, becomes READY, and the
 *     skip is audited with a stable reason;
 *   - a tile's grant serves the thumbnail, and another workspace's assets
 *     have no derivatives to find.
 */

let fixtures: IsolationFixtures;
let app: PrismaClient;

beforeAll(async () => {
  app = appRoleClient();
  fixtures = await createIsolationFixtures(app);
}, 60_000);

afterAll(async () => {
  await app?.$disconnect();
});

const ALL: readonly string[] = WORKSPACE_PERMISSIONS.map((p) => p.key);
const actor = (userId: string): AssetActor => ({ userId, permissionKeys: ALL, brandScope: [] });

const shade = () => Math.floor(Math.random() * 256);

/** A camera-like JPEG: 2000×1000, EXIF says "turn 90°", with a copyright line. */
async function photo(width = 2_000, height = 1_000): Promise<Uint8Array> {
  const buffer = await sharp({
    // A different colour each time: the library refuses a byte-identical upload.
    create: { width, height, channels: 3, background: { r: shade(), g: shade(), b: shade() } },
  })
    .jpeg()
    .withMetadata({ orientation: 6, exif: { IFD0: { Copyright: 'Someone, 2026' } } })
    .toBuffer();
  return new Uint8Array(buffer);
}

/** Records what reached the decoder. */
class CountingEncoder implements DerivativeEncoder {
  calls = 0;
  readonly #inner = new SharpDerivativeEncoder();
  async encode(input: Parameters<DerivativeEncoder['encode']>[0]) {
    this.calls += 1;
    return this.#inner.encode(input);
  }
}

let counter = 0;

async function upload(input: {
  readonly bytes: Uint8Array;
  readonly mimeType: string;
  readonly encoder?: DerivativeEncoder;
  readonly derivatives?: Record<string, unknown>;
  readonly workspace?: 'a' | 'b';
}) {
  const side = fixtures[input.workspace ?? 'a'];
  const policy = assetPolicyFrom(
    parseConfigPayload('assets', {
      scanning: { required: true, provider: 'mock' },
      ...(input.derivatives ? { derivatives: input.derivatives } : {}),
    }),
  );
  const scanner = createVirusScanner({ appEnv: 'development', policy: policy.scanning });
  const store = new InMemoryObjectStore();
  return withWorkspace(
    side.workspaceId,
    async (db) => {
      const usage = new UsageService({ prisma: db as unknown as PrismaClient });
      const uploads = new AssetUploadService({
        db,
        workspaceId: side.workspaceId,
        policy,
        store,
        usage,
        storageLimitGb: null,
      });
      const processing = new AssetProcessingService({
        db,
        workspaceId: side.workspaceId,
        policy,
        store,
        scanner,
        ...(input.encoder ? { encoder: input.encoder } : {}),
      });
      counter += 1;
      const session = await uploads.initiate({
        brandId: null,
        folderId: null,
        fileName: input.mimeType === 'image/jpeg' ? 'photo.jpg' : 'file.png',
        mimeType: input.mimeType,
        sizeBytes: input.bytes.byteLength,
        idempotencyKey: `d617-${counter}-${crypto.randomUUID().slice(0, 8)}`,
        actor: actor(side.userId),
      });
      const completed = await uploads.complete({
        sessionId: session.session.id,
        bytes: input.bytes,
        actor: actor(side.userId),
      });
      if (!completed.job) throw new Error('an upload must queue its processing job');
      const result = await processing.process(completed.job.id);
      const asset = await db.asset.findUniqueOrThrow({ where: { id: completed.asset.id } });
      const derivatives = await db.assetDerivative.findMany({
        where: { assetId: asset.id },
        orderBy: { kind: 'asc' },
      });
      const skipped = await db.auditEvent.findMany({
        where: { resourceId: asset.id, action: 'assets.derivative_skipped' },
      });
      return { result, asset, derivatives, skipped, store, policy };
    },
    { prisma: app, timeoutMs: 60_000 },
  );
}

describe('D-617 · a clean photo gets its thumbnails, made in the worker', () => {
  it('THUMBNAIL and PREVIEW: WebP, upright, inside their edge, no metadata, stored', async () => {
    const encoder = new CountingEncoder();
    const { result, asset, derivatives, store } = await upload({
      bytes: await photo(),
      mimeType: 'image/jpeg',
      encoder,
    });
    expect(asset.status).toBe('READY');
    expect(result.derivativesCreated).toBe(2);
    expect(encoder.calls).toBe(2);
    expect(derivatives.map((row) => row.kind)).toEqual(['THUMBNAIL', 'PREVIEW']);

    const [thumbnail, preview] = derivatives;
    // Upright: 2000×1000 turned by EXIF 6 is 1000×2000, so the long edge is the height.
    expect(thumbnail).toMatchObject({ mimeType: 'image/webp', width: 160, height: 320 });
    expect(preview).toMatchObject({ mimeType: 'image/webp', width: 640, height: 1_280 });

    for (const row of derivatives) {
      const bytes = await store.get(row.storageKey);
      expect(bytes, row.kind).not.toBeNull();
      expect(bytes!.byteLength).toBe(row.sizeBytes);
      const meta = await sharp(bytes!).metadata();
      expect(meta.format).toBe('webp');
      // No EXIF (the copyright line, a camera's GPS), no XMP, no IPTC.
      expect(meta.exif).toBeUndefined();
      expect(meta.xmp).toBeUndefined();
      expect(meta.iptc).toBeUndefined();
      expect(row.storageKey).toContain(asset.id);
    }
  });

  it('a small image is never enlarged', async () => {
    const small = new Uint8Array(
      await sharp({
        create: { width: 120, height: 60, channels: 3, background: { r: shade(), g: 221, b: 21 } },
      })
        .png()
        .toBuffer(),
    );
    const { derivatives } = await upload({
      bytes: small,
      mimeType: 'image/png',
      encoder: new CountingEncoder(),
    });
    expect(derivatives.map((row) => [row.width, row.height])).toEqual([
      [120, 60],
      [120, 60],
    ]);
  });
});

describe('D-617 · nothing is decoded that should not be', () => {
  it('an infected file is never decoded: the encoder is not called', async () => {
    const bytes = new Uint8Array([
      ...(await photo(64, 64)),
      ...new TextEncoder().encode(EICAR_TEST_STRING),
    ]);
    const encoder = new CountingEncoder();
    const { asset, derivatives } = await upload({ bytes, mimeType: 'image/jpeg', encoder });
    expect(asset.scanStatus).toBe('INFECTED');
    expect(asset.status).not.toBe('READY');
    expect(encoder.calls).toBe(0);
    expect(derivatives).toEqual([]);
  });

  it('without an encoder (any process but the worker) nothing is decoded', async () => {
    const { asset, derivatives, result } = await upload({
      bytes: await photo(),
      mimeType: 'image/jpeg',
    });
    expect(asset.status).toBe('READY');
    expect(result.derivativesCreated).toBe(0);
    expect(derivatives).toEqual([]);
  });

  it('over the pixel cap: no derivative, READY, and the skip audited with a stable reason', async () => {
    const encoder = new CountingEncoder();
    const { asset, derivatives, skipped } = await upload({
      bytes: await photo(1_200, 1_000),
      mimeType: 'image/jpeg',
      encoder,
      derivatives: { maxInputPixels: 1_000_000 },
    });
    expect(asset.status).toBe('READY');
    expect(derivatives).toEqual([]);
    expect(skipped.map((event) => (event.after as { reason?: string }).reason)).toEqual([
      'too_many_pixels',
      'too_many_pixels',
    ]);
  });

  it('turned off by an operator: no derivative is made', async () => {
    const encoder = new CountingEncoder();
    const { derivatives } = await upload({
      bytes: await photo(),
      mimeType: 'image/jpeg',
      encoder,
      derivatives: { thumbnailEnabled: false, previewEnabled: false },
    });
    expect(encoder.calls).toBe(0);
    expect(derivatives).toEqual([]);
  });
});

describe('D-617 · serving', () => {
  it('a tile’s grant serves the thumbnail; another workspace finds no derivatives', async () => {
    const { asset, policy, derivatives } = await upload({
      bytes: await photo(),
      mimeType: 'image/jpeg',
      encoder: new CountingEncoder(),
    });
    const issuer = new DownloadGrantIssuer({
      signingKey: 'd617-test-signing-key-0123456789abcdef',
    });
    const thumbnail = derivatives.find((row) => row.kind === 'THUMBNAIL')!;

    await withWorkspace(
      fixtures.a.workspaceId,
      async (db) => {
        const download = new AssetDownloadService({
          db,
          workspaceId: fixtures.a.workspaceId,
          policy,
          issuer,
        });
        const found = await download.derivativesFor([asset.id], 'THUMBNAIL');
        expect(found.get(asset.id)).toEqual({
          storageKey: thumbnail.storageKey,
          mimeType: 'image/webp',
        });
        const grant = download.inlineGrantForLoaded(
          asset,
          actor(fixtures.a.userId),
          found.get(asset.id),
        );
        const claims = issuer.verify(grant!.token);
        expect(claims.storageKey).toBe(thumbnail.storageKey);
        expect(claims.contentType).toBe('image/webp');
      },
      { prisma: app },
    );

    // Workspace B asks for A's asset: row-level security finds nothing.
    await withWorkspace(
      fixtures.b.workspaceId,
      async (db) => {
        const download = new AssetDownloadService({
          db,
          workspaceId: fixtures.b.workspaceId,
          policy,
          issuer,
        });
        expect((await download.derivativesFor([asset.id], 'THUMBNAIL')).size).toBe(0);
        expect(await db.assetDerivative.count({ where: { assetId: asset.id } })).toBe(0);
      },
      { prisma: app },
    );
  });
});
