'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import type { BrandCheck, ImageMode } from '@brandspace/shared';

/**
 * PR 1 (D-597) — FOLLOW ONE IMAGE JOB.
 *
 * An image is a background job: the screen asks its state from a small
 * status route rather than re-rendering the page (`router.refresh()` every
 * few seconds was the staging request storm). Owner rules for a status poll:
 *
 *   - it NEVER SHOWS A WRONG STATE: only what the job's row says. A failed
 *     request keeps the last known state; nothing is guessed from time;
 *   - it PAUSES WHILE THE TAB IS HIDDEN, and asks again as soon as it is
 *     visible;
 *   - it STOPS after `maxMs` with `stale: true`, so the screen says "still
 *     working, refresh to check" instead of polling for ever.
 */
export interface CreativeJobState {
  readonly id: string;
  readonly status: 'QUEUED' | 'RUNNING' | 'SUCCEEDED' | 'FAILED';
  readonly assetId: string | null;
  readonly attached: boolean;
  readonly failureReason: string | null;
  readonly creditsChargedMilli: string | null;
  readonly formatKey: string;
  readonly contentVariantId: string | null;
  /** 4b (D-627) — the colour balance asked for and the one measured on the image. */
  readonly colourBalance?: { main: number; second: number; accent: number } | null;
  readonly colourBalanceMeasured?: { main: number; second: number; accent: number } | null;
  /** PR 4 (D-635) — what was asked for in Generate, and what was measured. */
  readonly brief?: string;
  readonly quality?: 'low' | 'medium' | 'high' | null;
  readonly addLogo?: boolean;
  readonly headline?: string | null;
  readonly mode?: ImageMode | null;
  readonly product?: string | null;
  readonly styleKey?: string | null;
  readonly layoutKey?: string | null;
  readonly badge?: string | null;
  readonly batchId?: string | null;
  readonly brandCheck?: BrandCheck | null;
  readonly refund?: 'due' | 'done' | null;
  readonly creditsRefundedMilli?: string | null;
  readonly createdAt?: string;
  readonly completedAt?: string | null;
}

export interface FollowedJob {
  readonly job: CreativeJobState | null;
  /** A short-lived preview token for the finished image, when it has one. */
  readonly previewToken: string | null;
  /** The finished image's name in the library, when known. */
  readonly name: string | null;
  /** The poll gave up after `maxMs`: the job may still be working. */
  readonly stale: boolean;
}

export const CREATIVE_JOB_POLL_MS = 2_500;
export const CREATIVE_JOB_POLL_MAX_MS = 5 * 60_000;

export function finished(job: CreativeJobState | null): boolean {
  return job?.status === 'SUCCEEDED' || job?.status === 'FAILED';
}

/** PR 4 — follow the images of one press together; the same rules for each. */
const NOTHING: FollowedJob = { job: null, previewToken: null, name: null, stale: false };

export function useCreativeJobs(
  jobIds: readonly string[],
  options: { readonly locale: string; readonly everyMs?: number; readonly maxMs?: number },
): readonly FollowedJob[] {
  const everyMs = options.everyMs ?? CREATIVE_JOB_POLL_MS;
  const maxMs = options.maxMs ?? CREATIVE_JOB_POLL_MAX_MS;
  const key = jobIds.join(',');
  const [state, setState] = useState<{
    readonly key: string;
    readonly jobs: Readonly<Record<string, FollowedJob>>;
    readonly stale: boolean;
  }>({ key: '', jobs: {}, stale: false });
  const locale = useRef(options.locale);
  locale.current = options.locale;

  useEffect(() => {
    setState({ key, jobs: {}, stale: false });
    if (key === '') return;
    let stopped = false;
    let timer = 0;
    const started = Date.now();
    const waiting = new Set(key.split(','));

    const ask = async (jobId: string): Promise<void> => {
      const response = await fetch(
        `/api/creative/jobs/${encodeURIComponent(jobId)}?locale=${encodeURIComponent(locale.current)}`,
        { cache: 'no-store' },
      ).catch(() => null);
      if (stopped || !response?.ok) return;
      const payload = (await response.json().catch(() => null)) as {
        job?: CreativeJobState;
        previewToken?: string;
        name?: string;
      } | null;
      if (!payload?.job || stopped) return;
      const followed: FollowedJob = {
        job: payload.job,
        previewToken: payload.previewToken ?? null,
        name: payload.name ?? null,
        stale: false,
      };
      if (finished(payload.job)) waiting.delete(jobId);
      setState((current) => ({
        key,
        jobs: { ...current.jobs, [jobId]: followed },
        stale: false,
      }));
    };

    const tick = async () => {
      if (stopped) return;
      if (Date.now() - started > maxMs) {
        setState((current) => ({ ...current, stale: true }));
        return;
      }
      if (document.visibilityState === 'hidden') return; // resumed by `onVisible`
      await Promise.all([...waiting].map(ask));
      if (waiting.size > 0 && !stopped) timer = window.setTimeout(() => void tick(), everyMs);
    };
    const onVisible = () => {
      if (document.visibilityState !== 'visible' || stopped || waiting.size === 0) return;
      window.clearTimeout(timer);
      void tick();
    };
    document.addEventListener('visibilitychange', onVisible);
    void tick();
    return () => {
      stopped = true;
      window.clearTimeout(timer);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [key, everyMs, maxMs]);

  return useMemo(
    () =>
      (key === '' ? [] : key.split(',')).map((id) => {
        const followed = state.key === key ? state.jobs[id] : undefined;
        // Gave up on this one: still working as far as anyone here knows.
        const stale = state.key === key && state.stale && !finished(followed?.job ?? null);
        return stale ? { ...(followed ?? NOTHING), stale } : (followed ?? NOTHING);
      }),
    [key, state],
  );
}

export function useCreativeJob(
  jobId: string | null,
  options: { readonly locale: string; readonly everyMs?: number; readonly maxMs?: number },
): FollowedJob {
  return useCreativeJobs(jobId ? [jobId] : NONE, options)[0] ?? NOTHING;
}

const NONE: readonly string[] = [];
