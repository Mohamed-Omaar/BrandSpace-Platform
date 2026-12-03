import type { AssetDerivativeKind, AssetKind } from '@brandspace/database';
import type { DerivativePolicy } from './policy';

/**
 * Derivatives — the bounded, approved transformations of an asset's bytes.
 *
 * BUILT, AND WHERE (owner, 2026-12-02, D-617). The record, the bounds, the
 * lifecycle and the deletion of a derivative were real from Phase 5B; the
 * encoder is now `sharp`, approved for uploads, and it runs ONLY in the worker
 * (`apps/worker/src/image-encoder.ts`), injected into the processing service as
 * a `DerivativeEncoder`. It decodes only after the scan cleared the file, only
 * the four browser types, under a pixel cap and a time limit, and writes WebP
 * with no metadata. A file it cannot or may not decode keeps no derivative and
 * the screen shows its own bytes (small images) or a typed placeholder, as
 * before; it never shows a broken thumbnail.
 *
 * WHY THE PLANNER EXISTS ANYWAY. The decision of WHICH derivatives an asset
 * should have is policy — it depends on the kind, on what an operator enabled
 * and on the ceiling — and it is testable without any encoder at all. Keeping
 * it separate means the day an image processor is approved, the change is one
 * function that produces bytes, and nothing about the bounds, the records, the
 * quota accounting or the deletion path moves.
 */

/** One derivative that SHOULD exist for an asset, per policy. */
export interface PlannedDerivative {
  readonly kind: AssetDerivativeKind;
  /** The longest edge the output may have. */
  readonly maxEdgePx: number;
}

/** Which kinds an encoder may produce bytes for (D-617): images only. */
export const ENCODABLE_KINDS: readonly AssetKind[] = ['IMAGE'];

/**
 * Owner, 2026-12-02 — THE TYPES AN ENCODER MAY DECODE. The four a browser
 * already shows; never SVG (a document, not pixels), never anything else a
 * stranger could hand a decoder. Checked against the type the file's own
 * signature proved at upload.
 */
export const ENCODABLE_MIME_TYPES: ReadonlySet<string> = new Set([
  'image/png',
  'image/jpeg',
  'image/webp',
  'image/gif',
]);

/**
 * Owner, 2026-12-02 (D-617) — WHAT MAKES A DERIVATIVE'S BYTES. Injected, so
 * only the process that is allowed to decode customers' files (the worker,
 * with `sharp`) ever does; everything else builds the service with none and
 * the asset becomes READY with no derivatives, exactly as before.
 */
export interface DerivativeEncoder {
  encode(input: {
    readonly bytes: Uint8Array;
    readonly mimeType: string;
    readonly maxEdgePx: number;
    /** Refused above this many pixels, before anything is decoded. */
    readonly maxInputPixels: number;
    readonly timeoutMs: number;
  }): Promise<EncodedDerivative>;
}

export interface EncodedDerivative {
  readonly bytes: Uint8Array;
  readonly mimeType: string;
  readonly width: number;
  readonly height: number;
}

/**
 * The derivatives an asset should have.
 *
 * Bounded THREE times over, and each bound is a different failure it prevents:
 *   - by KIND, because a font has no thumbnail and asking for one is work with
 *     no output;
 *   - by the operator's enable switches, so a pipeline can be turned down
 *     without a release;
 *   - by `maxPerAsset`, which is the ceiling that holds even if the enum grows
 *     and nobody revisits the switches.
 */
export function planDerivatives(
  kind: AssetKind,
  policy: DerivativePolicy,
  mimeType?: string,
): readonly PlannedDerivative[] {
  if (!ENCODABLE_KINDS.includes(kind)) return [];
  if (mimeType !== undefined && !ENCODABLE_MIME_TYPES.has(mimeType)) return [];

  const planned: PlannedDerivative[] = [];
  if (policy.thumbnailEnabled) {
    planned.push({ kind: 'THUMBNAIL', maxEdgePx: policy.thumbnailMaxEdgePx });
  }
  if (policy.previewEnabled) {
    planned.push({ kind: 'PREVIEW', maxEdgePx: policy.previewMaxEdgePx });
  }
  return planned.slice(0, Math.max(0, policy.maxPerAsset));
}

/**
 * Whether the library can render this asset from its OWN bytes, with no
 * derivative.
 *
 * THE HONEST MIDDLE GROUND between "show a thumbnail" and "show nothing". A
 * browser decodes PNG, JPEG, WebP and GIF natively, so an image with no
 * derivative is still previewable — at the cost of sending the full-size object
 * to a grid, which is precisely what a thumbnail would fix and why the ceiling
 * below exists. Anything larger falls back to the typed placeholder rather than
 * pushing a 20 MB file into a gallery.
 */
const BROWSER_DECODABLE = new Set(['image/png', 'image/jpeg', 'image/webp', 'image/gif']);

/** Above this, an image is NOT sent to a grid without a derivative. */
export const INLINE_PREVIEW_MAX_BYTES = 2 * 1024 * 1024;

export function canPreviewWithoutDerivative(mimeType: string, sizeBytes: number): boolean {
  return BROWSER_DECODABLE.has(mimeType) && sizeBytes <= INLINE_PREVIEW_MAX_BYTES;
}

/**
 * A derivative the encoder refused on purpose, with a stable reason for the
 * audit trail: `too_many_pixels`, `unsupported_type`, `timeout`.
 */
export class DerivativeRefusedError extends Error {
  constructor(readonly reason: 'too_many_pixels' | 'unsupported_type' | 'timeout') {
    super(`derivative refused: ${reason}`);
    this.name = 'DerivativeRefusedError';
  }
}
