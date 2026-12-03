import sharp from 'sharp';
import {
  DerivativeRefusedError,
  ENCODABLE_MIME_TYPES,
  type DerivativeEncoder,
  type EncodedDerivative,
} from '@brandspace/assets';

/**
 * THUMBNAILS FOR UPLOADS, MADE IN THE WORKER (owner, 2026-12-02, D-617).
 *
 * The one place a customer's uploaded file is decoded, and only after the
 * virus scan cleared it and its signature was proved again
 * (`AssetProcessingService.run`). `sharp` is pinned to the exact version
 * D-602 approved for the Image Studio, and is covered by the dependency audit.
 *
 *   - ONLY THE FOUR BROWSER TYPES (PNG, JPEG, WebP, GIF), checked against the
 *     type the signature proved; never SVG.
 *   - THE PIXEL CAP FIRST. The header is read, and a file declaring more pixels
 *     than `maxInputPixels` is refused before a single pixel is decoded;
 *     `limitInputPixels` holds the same cap inside the decoder as well.
 *   - THE FIRST FRAME ONLY of an animated GIF or WebP.
 *   - METADATA STRIPPED. The output carries no EXIF, GPS, ICC comment or XMP:
 *     `sharp` writes none unless asked (`withMetadata`), and nothing here asks.
 *     The picture is turned upright from its EXIF orientation first, so the
 *     thumbnail looks as the photo did.
 *   - NEVER ENLARGED, aspect kept, WebP out.
 *   - A TIME LIMIT. A file that takes longer is refused (`timeout`).
 */

/** WebP quality for derivatives: small, and indistinguishable at tile size. */
const WEBP_QUALITY = 80;

export class SharpDerivativeEncoder implements DerivativeEncoder {
  async encode(input: {
    readonly bytes: Uint8Array;
    readonly mimeType: string;
    readonly maxEdgePx: number;
    readonly maxInputPixels: number;
    readonly timeoutMs: number;
  }): Promise<EncodedDerivative> {
    if (!ENCODABLE_MIME_TYPES.has(input.mimeType)) {
      throw new DerivativeRefusedError('unsupported_type');
    }
    const options = {
      limitInputPixels: input.maxInputPixels,
      // The first frame of an animation, never every frame.
      animated: false,
      // A truncated or corrupt file is an error, not a half-decoded picture.
      failOn: 'error' as const,
      sequentialRead: true,
    };

    let timer: ReturnType<typeof setTimeout> | undefined;
    const work = (async () => {
      // The header alone: how many pixels the file says it has.
      const header = await sharp(input.bytes, options).metadata();
      const pixels = (header.width ?? 0) * (header.height ?? 0);
      if (pixels === 0 || pixels > input.maxInputPixels) {
        throw new DerivativeRefusedError('too_many_pixels');
      }
      const { data, info } = await sharp(input.bytes, options)
        .rotate()
        .resize({
          width: input.maxEdgePx,
          height: input.maxEdgePx,
          fit: 'inside',
          withoutEnlargement: true,
        })
        .webp({ quality: WEBP_QUALITY })
        .toBuffer({ resolveWithObject: true });
      return {
        bytes: new Uint8Array(data.buffer, data.byteOffset, data.byteLength),
        mimeType: 'image/webp',
        width: info.width,
        height: info.height,
      };
    })();
    const deadline = new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new DerivativeRefusedError('timeout')), input.timeoutMs);
    });
    try {
      return await Promise.race([work, deadline]);
    } catch (error: unknown) {
      // `sharp`'s own refusal of an over-large input is the same refusal.
      if (error instanceof Error && /pixel limit/i.test(error.message)) {
        throw new DerivativeRefusedError('too_many_pixels');
      }
      throw error;
    } finally {
      if (timer) clearTimeout(timer);
      // A losing race leaves `work` to settle on its own; never unhandled.
      work.catch(() => undefined);
    }
  }
}
