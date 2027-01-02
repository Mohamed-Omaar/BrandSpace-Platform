import type { ImageLayoutKind, PhotoStyle } from '@brandspace/shared';

/**
 * PR 4 (D-635) — THE DRAWN SAMPLES of a photo style and of an image layout.
 *
 * DRAWN, NEVER GENERATED (owner, 2027-01-02): a sample says what kind of
 * picture a style asks for, and a made-up photo would say what the product
 * looks like, which nobody knows yet. Decorative, so hidden from a screen
 * reader; the name beside it says the same.
 *
 * The brand's own colours arrive as data and are painted as SVG attributes;
 * everything else is a token through a class (`packages/ui/src/studio.css`).
 */

export interface SampleColours {
  readonly main: string | null;
  readonly accent: string | null;
}

const fillOf = (colour: string | null) => (colour ? { fill: colour } : {});

export function StyleSample({
  sample,
  colours,
}: {
  readonly sample: PhotoStyle['sample'];
  readonly colours: SampleColours;
}) {
  return (
    <svg
      viewBox="0 0 80 100"
      preserveAspectRatio="xMidYMid slice"
      className="bsp-smp"
      data-sample={sample}
      aria-hidden="true"
      focusable="false"
    >
      <rect className="bsp-smp-wall" width="80" height="100" {...brandFill(sample, colours)} />
      {sample === 'window' ? (
        <path className="bsp-smp-sun" d="M0 8 60 62v22L0 44Z" />
      ) : sample === 'evening' ? (
        <g className="bsp-smp-glow">
          <circle cx="14" cy="20" r="7" />
          <circle cx="38" cy="12" r="4.5" />
          <circle cx="64" cy="24" r="8" />
        </g>
      ) : sample === 'arch' ? (
        <path className="bsp-smp-arch" d="M16 78V42a24 24 0 0 1 48 0v36Z" />
      ) : null}
      {sample === 'brand' ? (
        <ellipse className="bsp-smp-stand" cx="40" cy="80" rx="29" ry="9" />
      ) : (
        <rect className="bsp-smp-table" y="76" width="80" height="24" />
      )}
      {sample === 'arch' ? (
        <path className="bsp-smp-weave" d="M0 90l8-6 8 6 8-6 8 6 8-6 8 6 8-6 8 6 8-6 8 6" />
      ) : null}
      <ellipse className="bsp-smp-shade" cx="44" cy="80" rx="20" ry="4" />
      <path className="bsp-smp-cup" d="M26 50h28l-4 27a4 4 0 0 1-4 3H34a4 4 0 0 1-4-3Z" />
      <rect className="bsp-smp-lid" x="24" y="45" width="32" height="6" rx="3" />
      <rect
        className="bsp-smp-band"
        x="28"
        y="59"
        width="24"
        height="9"
        {...fillOf(colours.accent)}
      />
    </svg>
  );
}

const brandFill = (sample: PhotoStyle['sample'], colours: SampleColours) =>
  sample === 'brand' ? fillOf(colours.main) : {};

/** Where each layout puts the headline (lines), the price (the accent shape) and the logo. */
export function LayoutSample({
  kind,
  colours,
}: {
  readonly kind: ImageLayoutKind;
  readonly colours: SampleColours;
}) {
  const accent = fillOf(colours.accent);
  return (
    <svg
      viewBox="0 0 80 100"
      preserveAspectRatio="xMidYMid slice"
      className="bsp-smp"
      data-sample="layout"
      data-layout={kind}
      aria-hidden="true"
      focusable="false"
    >
      <rect className="bsp-smp-wall" width="80" height="100" />
      <rect className="bsp-smp-table" y="68" width="80" height="32" />
      <path className="bsp-smp-cup" d="M30 46h22l-3 21a3 3 0 0 1-3 3H36a3 3 0 0 1-3-3Z" />
      <rect className="bsp-smp-lid" x="28" y="42" width="26" height="5" rx="2.5" />
      {kind === 'headline-top' ? (
        <>
          <Lines y={9} />
          <rect className="bsp-smp-band" x="25" y="26" width="30" height="9" rx="4.5" {...accent} />
        </>
      ) : kind === 'corner-badge' ? (
        <>
          <Lines y={9} />
          <circle className="bsp-smp-band" cx="18" cy="82" r="12" {...accent} />
        </>
      ) : kind === 'colour-strip' ? (
        <>
          <rect className="bsp-smp-strip" y="74" width="80" height="26" {...fillOf(colours.main)} />
          <rect className="bsp-smp-on" x="14" y="82" width="44" height="4.5" rx="2.2" />
          <rect className="bsp-smp-on" x="28" y="90" width="30" height="4.5" rx="2.2" />
          <rect className="bsp-smp-band" x="32" y="70" width="26" height="8" rx="4" {...accent} />
        </>
      ) : (
        <>
          <rect className="bsp-smp-band" x="16" y="7" width="48" height="16" rx="8" {...accent} />
          <Lines y={28} />
        </>
      )}
      <rect className="bsp-smp-logo" x="62" y="87" width="12" height="6" rx="1.5" />
    </svg>
  );
}

function Lines({ y }: { readonly y: number }) {
  return (
    <>
      <rect className="bsp-smp-line" x="14" y={y} width="52" height="5" rx="2.5" />
      <rect className="bsp-smp-line" x="23" y={y + 8} width="34" height="5" rx="2.5" />
    </>
  );
}

/** The brand's colours as round swatches, painted from data. */
export function ColourDots({ colours }: { readonly colours: readonly string[] }) {
  return (
    <svg
      viewBox={`0 0 ${Math.max(1, colours.length) * 16 + 6} 22`}
      className="bsp-smp-dots"
      data-count={colours.length}
      aria-hidden="true"
      focusable="false"
    >
      {colours.map((colour, index) => (
        <circle key={`${colour}-${index}`} cx={11 + index * 16} cy="11" r="9.5" fill={colour} />
      ))}
    </svg>
  );
}
