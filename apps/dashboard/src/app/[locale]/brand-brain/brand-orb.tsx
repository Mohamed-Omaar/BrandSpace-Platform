'use client';

import { useEffect, useRef, type DragEvent } from 'react';
import { brandBrainTokens } from '@brandspace/ui';

/**
 * The Brand Brain orb, small — the approved prototype's `makeOrb(canvas, kind)`
 * in its small kind (`docs/visual-reference/prototype-2026-09-27/Main.dc.html`,
 * `orbRef('small')`), drawn at the size the new top card gives it (D-633).
 *
 * EVERY CONSTANT BELOW IS THE PROTOTYPE'S OWN: `S = 1.3`; spheres of 60 and 24
 * particles built and linked at `min(W, H) × 1.25`; rotation 0.000055;
 * perspective 700; neighbour window 24; energy decay 0.965; no hole in the
 * middle. The big orb and its six area dots left with the old hero: the areas
 * are the rows below, where each is a real control.
 *
 * D-86: `prefers-reduced-motion` draws one static frame.
 */

/* --- the prototype's constants, transcribed ------------------------------- */

const S = 1.3;

/*
 * THE PROTOTYPE'S COLOURS, THROUGH NAMED TOKENS THAT CARRY ITS EXACT VALUES
 * (`OUT = '#7935fe', INN = '#ffdd15', INK = '#111114'`, and `#ffffff` for a
 * flaring particle). The design system forbids hex literals in components.
 */
const OUT: string = brandBrainTokens.orbOuter;
const INN: string = brandBrainTokens.orbInner;
const INK: string = brandBrainTokens.orbInk;
const FLARE: string = brandBrainTokens.orbFlare;

/** The prototype's `rgba(hex, a)`. */
function rgba(hex: string, alpha: number): string {
  const value = Number.parseInt(hex.slice(1), 16);
  return `rgba(${(value >> 16) & 255},${(value >> 8) & 255},${value & 255},${alpha})`;
}

interface Particle {
  x: number;
  y: number;
  z: number;
  c: string;
  inner: boolean;
  seed: number;
  e: number;
}

interface Projected {
  x: number;
  y: number;
  z: number;
  s: number;
  c: string;
  inner: boolean;
  e: number;
  seed: number;
}

/** `makeOrb`, small — the particle field, its rotation, links, flares and tilt. */
function useOrbCanvas(canvasRef: React.RefObject<HTMLCanvasElement | null>): void {
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    // No 2D context — a hardened browser, or a headless run with canvas off.
    // The button around it still works.
    if (!ctx) return;
    const reduce =
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    let W = 0;
    let H = 0;
    let parts: Particle[] = [];
    let raf = 0;
    let alive = true;
    const tilt = { x: 0, y: 0, tx: 0, ty: 0 };

    const sphere = (n: number, r: number, inner: boolean): void => {
      const g = (1 + Math.sqrt(5)) / 2;
      for (let i = 0; i < n; i += 1) {
        const t = i / (n - 1);
        const inc = Math.acos(1 - 2 * t);
        const az = 2 * Math.PI * g * i;
        let c = OUT;
        if (i % 3 === 0) c = INN;
        if (i % 7 === 0) c = INK;
        parts.push({
          x: r * Math.sin(inc) * Math.cos(az),
          y: r * Math.sin(inc) * Math.sin(az),
          z: r * Math.cos(inc),
          c,
          inner,
          // The prototype seeds each link's bend randomly; it shapes nothing else.
          seed: Math.random() * 6.28,
          e: 0,
        });
      }
    };

    const size = (): void => {
      const r = canvas.getBoundingClientRect();
      W = r.width || 92;
      H = r.height || 92;
      const d = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.round(W * d);
      canvas.height = Math.round(H * d);
      ctx.setTransform(d, 0, 0, d, 0, 0);
      const u = Math.min(W, H) * 1.25;
      parts = [];
      sphere(60, u * 0.32 * S, false);
      sphere(24, u * 0.15 * S, true);
    };

    const draw = (t: number): void => {
      if (!alive) return;
      const cx = W / 2;
      const cy = H / 2;
      const u = Math.min(W, H) * 1.25;
      ctx.clearRect(0, 0, W, H);
      tilt.x += (tilt.tx - tilt.x) * 0.025;
      tilt.y += (tilt.ty - tilt.y) * 0.025;
      const ay = t * 0.000055 + tilt.x;
      const ax = -0.08 + tilt.y;
      const cX = Math.cos(ax);
      const sX = Math.sin(ax);
      const cY = Math.cos(ay);
      const sY = Math.sin(ay);
      const pr: Projected[] = [];
      for (const p of parts) {
        if (Math.random() < 0.00035) p.e = 1;
        p.e *= 0.965;
        const rx = p.x * cY - p.z * sY;
        const rz = p.x * sY + p.z * cY;
        const ry = p.y * cX - rz * sX;
        const fz = p.y * sX + rz * cX;
        const sc = 700 / (700 + fz);
        pr.push({
          x: cx + rx * sc,
          y: cy + ry * sc,
          z: fz,
          s: sc,
          c: p.c,
          inner: p.inner,
          e: p.e,
          seed: p.seed,
        });
      }
      pr.sort((a, b) => b.z - a.z);
      ctx.lineCap = 'round';
      for (let i = 0; i < pr.length; i += 1) {
        const a = pr[i]!;
        const md = (a.inner ? u * 0.145 : u * 0.11) * S * a.s;
        for (let j = i + 1; j < Math.min(i + 24, pr.length); j += 1) {
          const b = pr[j]!;
          if (a.inner !== b.inner) continue;
          const d2 = Math.hypot(a.x - b.x, a.y - b.y);
          if (d2 >= md) continue;
          const al = Math.min(
            0.52,
            (1 - d2 / md) * a.s * (a.inner ? 0.38 : 0.25) + Math.max(a.e, b.e) * 0.2,
          );
          ctx.beginPath();
          ctx.moveTo(a.x, a.y);
          if (a.inner) ctx.lineTo(b.x, b.y);
          else {
            const bend = Math.sin(a.seed) * 4;
            ctx.quadraticCurveTo((a.x + b.x) / 2 + bend, (a.y + b.y) / 2 - bend, b.x, b.y);
          }
          ctx.strokeStyle = rgba(a.inner ? INN : OUT, al);
          ctx.lineWidth = Math.max(0.3, (a.inner ? 1.25 : 0.8) * a.s * 0.6);
          ctx.stroke();
        }
      }
      for (const p of pr) {
        const r = Math.max(0.5, (p.inner ? 2.7 : 2) * p.s * 0.55);
        const al = Math.min(1, Math.max(0.24, p.s * 0.86 + p.e * 0.35));
        if (p.e > 0.1) {
          const g = ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, r * 4);
          g.addColorStop(0, rgba(p.c === INN ? INN : OUT, p.e * p.s * 0.42));
          g.addColorStop(1, rgba(OUT, 0));
          ctx.fillStyle = g;
          ctx.beginPath();
          ctx.arc(p.x, p.y, r * 4, 0, 6.283);
          ctx.fill();
        }
        ctx.beginPath();
        ctx.arc(p.x, p.y, r, 0, 6.283);
        ctx.fillStyle = p.e > 0.58 ? rgba(FLARE, al) : rgba(p.c, al);
        ctx.fill();
      }
      if (!reduce && !document.hidden) raf = requestAnimationFrame(draw);
      else if (!reduce) raf = 0;
    };

    const mv = (e: PointerEvent): void => {
      const r = canvas.getBoundingClientRect();
      tilt.tx = ((e.clientX - r.left) / W - 0.5) * 0.24;
      tilt.ty = ((e.clientY - r.top) / H - 0.5) * 0.16;
    };
    const lv = (): void => {
      tilt.tx = 0;
      tilt.ty = 0;
    };
    const vis = (): void => {
      if (!reduce && !document.hidden && alive && !raf) raf = requestAnimationFrame(draw);
    };

    canvas.addEventListener('pointermove', mv);
    canvas.addEventListener('pointerleave', lv);
    document.addEventListener('visibilitychange', vis);
    const ro = new ResizeObserver(() => {
      const r = canvas.getBoundingClientRect();
      if (Math.abs(r.width - W) < 1 && Math.abs(r.height - H) < 1) return;
      size();
      if (reduce) draw(0);
    });
    ro.observe(canvas);
    size();
    // D-86: with motion reduced, ONE frame — the prototype's `draw(0)` — and no
    // loop, so the static orb is the same on every load.
    if (reduce) draw(0);
    else raf = requestAnimationFrame(draw);
    return () => {
      alive = false;
      cancelAnimationFrame(raf);
      ro.disconnect();
      canvas.removeEventListener('pointermove', mv);
      canvas.removeEventListener('pointerleave', lv);
      document.removeEventListener('visibilitychange', vis);
    };
  }, [canvasRef]);
}

/**
 * The top card's orb. Pressing it asks in the Copilot; while the Copilot cannot
 * answer it is a picture and not a button (final walk, Q9). A file dropped on it
 * is placed on the upload form, as it was on the big one.
 */
export function TopOrb({
  label,
  onOpen,
  canUpload,
  onDropFile,
}: {
  readonly label: string;
  readonly onOpen: (() => void) | null;
  readonly canUpload: boolean;
  readonly onDropFile: (file: File) => void;
}) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  useOrbCanvas(canvasRef);
  const canvas = <canvas ref={canvasRef} aria-hidden="true" />;
  const drop = canUpload
    ? {
        onDragOver: (event: DragEvent<HTMLElement>) => {
          event.preventDefault();
          event.currentTarget.dataset['dragging'] = 'true';
        },
        onDragLeave: (event: DragEvent<HTMLElement>) => {
          delete event.currentTarget.dataset['dragging'];
        },
        onDrop: (event: DragEvent<HTMLElement>) => {
          event.preventDefault();
          delete event.currentTarget.dataset['dragging'];
          const file = event.dataTransfer.files?.[0];
          if (file) onDropFile(file);
        },
      }
    : {};
  return (
    <span className="bsp-bb-orb" data-testid="brand-orb" {...drop}>
      {onOpen ? (
        <button
          type="button"
          className="bsp-bb-orb-b"
          aria-label={label}
          data-testid="orb-center"
          onClick={onOpen}
        >
          {canvas}
        </button>
      ) : (
        canvas
      )}
    </span>
  );
}
