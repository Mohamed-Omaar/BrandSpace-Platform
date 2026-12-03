import { readFileSync } from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';
import { describe, expect, it } from 'vitest';
import {
  ASSET_WORKER_LOCK_SECONDS,
  DerivativeRefusedError,
  assetObjectKey,
  derivativeObjectKey,
  stuckAssetThresholdSeconds,
} from '@brandspace/assets';
import { SharpDerivativeEncoder } from '../../apps/worker/src/image-encoder';

/**
 * THE WORKER'S THUMBNAIL ENCODER (owner, 2026-12-02, D-617): what it refuses
 * before decoding, what it keeps out of the output, and `sharp` pinned.
 */

const encoder = new SharpDerivativeEncoder();
const limits = { maxEdgePx: 320, maxInputPixels: 40_000_000, timeoutMs: 10_000 };

const image = async (width: number, height: number, format: 'png' | 'gif' | 'webp' = 'png') => {
  const blank = sharp({ create: { width, height, channels: 3, background: '#7935fe' } });
  const encoded = format === 'gif' ? blank.gif() : format === 'webp' ? blank.webp() : blank.png();
  return new Uint8Array(await encoded.toBuffer());
};

describe('D-617 · refused before anything is decoded', () => {
  it('only PNG, JPEG, WebP and GIF: SVG and every other type are refused', async () => {
    const svg = new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg"/>');
    for (const mimeType of ['image/svg+xml', 'application/pdf', 'video/mp4', 'image/tiff']) {
      await expect(encoder.encode({ ...limits, bytes: svg, mimeType })).rejects.toMatchObject({
        reason: 'unsupported_type',
      });
    }
  });

  it('a file declaring more pixels than the cap is refused from its header', async () => {
    const big = await image(2_000, 2_000);
    const refused = encoder.encode({
      ...limits,
      bytes: big,
      mimeType: 'image/png',
      maxInputPixels: 1_000_000,
    });
    await expect(refused).rejects.toBeInstanceOf(DerivativeRefusedError);
    await expect(refused).rejects.toMatchObject({ reason: 'too_many_pixels' });
  });

  it('a corrupt file is an error, never a half-decoded picture', async () => {
    const whole = await image(400, 400);
    const cut = whole.slice(0, Math.floor(whole.byteLength / 3));
    await expect(
      encoder.encode({ ...limits, bytes: cut, mimeType: 'image/png' }),
    ).rejects.toThrow();
  });

  it('a decode that outlasts its limit is refused as a timeout', async () => {
    const large = await image(4_000, 4_000);
    await expect(
      encoder.encode({ ...limits, bytes: large, mimeType: 'image/png', timeoutMs: 1 }),
    ).rejects.toMatchObject({ reason: 'timeout' });
  });
});

describe('D-617 · the output', () => {
  it('WebP inside the edge, aspect kept, from GIF and WebP alike', async () => {
    for (const format of ['gif', 'webp'] as const) {
      const made = await encoder.encode({
        ...limits,
        bytes: await image(1_000, 500, format),
        mimeType: `image/${format}`,
      });
      expect(made).toMatchObject({ mimeType: 'image/webp', width: 320, height: 160 });
      expect((await sharp(made.bytes).metadata()).format).toBe('webp');
    }
  });

  it('an animated GIF gives one frame', async () => {
    const frames = new Uint8Array(
      await sharp({
        create: { width: 64, height: 64 * 3, channels: 3, background: '#ffdd15' },
      })
        .gif()
        .toBuffer(),
    );
    const animated = new Uint8Array(
      await sharp(frames, { animated: true }).gif({ loop: 0 }).toBuffer(),
    );
    const made = await encoder.encode({ ...limits, bytes: animated, mimeType: 'image/gif' });
    expect((await sharp(made.bytes, { animated: true }).metadata()).pages ?? 1).toBe(1);
  });
});

describe('D-617 · sharp stays pinned, and only where it is approved', () => {
  const root = path.resolve(__dirname, '../..');
  const pkg = (dir: string) =>
    JSON.parse(readFileSync(path.join(root, dir, 'package.json'), 'utf8')) as {
      dependencies?: Record<string, string>;
      devDependencies?: Record<string, string>;
    };
  const sharpOf = (dir: string) => {
    const json = pkg(dir);
    return json.dependencies?.['sharp'] ?? json.devDependencies?.['sharp'];
  };

  it('one exact version everywhere it is used (no range)', () => {
    const versions = ['apps/worker', 'packages/creative', 'tests'].map(sharpOf);
    expect(new Set(versions).size).toBe(1);
    expect(versions[0]).toMatch(/^\d+\.\d+\.\d+$/);
  });

  it('never in the web apps or the API: uploads are decoded in the worker only', () => {
    for (const dir of ['apps/dashboard', 'apps/web', 'apps/admin', 'apps/api', 'packages/assets']) {
      expect(sharpOf(dir), dir).toBeUndefined();
    }
  });
});

describe('D-617 · where a derivative is stored', () => {
  it('beside the version’s object, never inside it (a filesystem store holds both)', () => {
    const ids = {
      workspaceId: '00000000-0000-4000-8000-000000000001',
      brandId: null,
      assetId: '00000000-0000-4000-8000-000000000002',
      versionNumber: 1,
    };
    const original = assetObjectKey(ids);
    const thumbnail = derivativeObjectKey({ ...ids, kind: 'THUMBNAIL' });
    expect(thumbnail).toBe(`${original}-derivative-thumbnail`);
    expect(thumbnail.startsWith(`${original}/`)).toBe(false);
  });
});

describe('D-617 · the stuck-job sweep waits for the thumbnails too', () => {
  it('scan bound + derivative bound + the worker lock', () => {
    expect(
      stuckAssetThresholdSeconds({
        processing: { stuckAfterSeconds: 60 },
        scanning: { timeoutMs: 120_000 },
        derivatives: { timeoutMs: 600_000 },
      }),
    ).toBe(120 + 600 + ASSET_WORKER_LOCK_SECONDS);
  });

  it('the worker’s run transaction outlives the scan and the thumbnails', () => {
    const worker = readFileSync(
      path.resolve(__dirname, '../../apps/worker/src/processors/assets.ts'),
      'utf8',
    );
    expect(worker).toContain('policy.scanning.timeoutMs + policy.derivatives.timeoutMs');
    expect(worker).toContain('encoder: new SharpDerivativeEncoder()');
  });
});
