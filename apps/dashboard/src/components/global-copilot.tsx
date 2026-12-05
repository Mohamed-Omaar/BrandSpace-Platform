'use client';

import { useCallback, useEffect, useRef, useState, type MouseEvent, type ReactNode } from 'react';
import {
  OpenFullIcon,
  StateMessage,
  useDismissOnOutsidePointer,
  useOverlayBehaviour,
  type CopilotLabels,
} from '@brandspace/ui';
import Link from 'next/link';
import { CopilotView } from '../app/[locale]/copilot/copilot-view';
import { useSearchParams } from 'next/navigation';
import { OPEN_COPILOT_EVENT } from './copilot-link';

/**
 * THE GLOBAL COPILOT (Phase 6 final, D-277 §37).
 *
 * The top bar's Copilot control now opens the Copilot OVER the screen the
 * person is on, in the demo's side drawer, instead of taking them away from
 * it. The conversation knows the workspace (the session), the brand (the
 * rail's), the screen (the surface) and — on a campaign, a post or an insight
 * — the object itself (D-280), and says so in its context line.
 *
 * PROGRESSIVE: the control is still the top bar's LINK to the full Copilot
 * screen. With script, a plain click opens the drawer; a modified click (new
 * tab, new window) and a no-script visit follow the link as before. The full
 * screen stays one click away inside the drawer.
 *
 * THE SAME CONVERSATION COMPONENT as the full screen — `CopilotView`, with its
 * plan / confirm / undo ceremony intact. Nothing is executed from here that
 * the full screen would not execute, and nothing without the same confirmation.
 */
export function GlobalCopilot({
  locale,
  now,
  children,
  href,
  brand,
  surface,
  subject,
  labels,
  rateMetricKeys = [],
  retentionDays = null,
  sources = null,
  factsEditable = false,
  denials = {},
  strings,
}: {
  /** PR B — how long the one conversation is kept (the line under the composer). */
  readonly retentionDays?: number | null;
  /** PR B — "+" adds a file to Brand Brain (`brand_brain.upload`). */
  readonly sources?: { readonly review: boolean } | null;
  readonly factsEditable?: boolean;
  /** PR B — the screen's own refusal per permission this member lacks. */
  readonly denials?: Readonly<Record<string, string>>;
  readonly locale: string;
  /**
   * The server's `systemClock.now()`, as ISO: what this client view reads
   * its dates against (a date in another year shows its year). It never reads
   * the real clock for a label.
   */
  readonly now: string;
  /** The top bar's Copilot link, rendered on the server. */
  readonly children: ReactNode;
  /** The full Copilot screen, for this surface. */
  readonly href: string;
  readonly brand: { readonly id: string; readonly name: string } | null;
  readonly surface: string;
  readonly subject: {
    readonly type: 'CAMPAIGN' | 'CONTENT_ITEM' | 'INSIGHT';
    readonly id: string;
    readonly title: string;
  } | null;
  readonly labels: CopilotLabels;
  /** The metrics stored in parts per mille, from the server (Phase 2B-2b). */
  readonly rateMetricKeys?: readonly string[];
  readonly strings: {
    readonly chooseBrandTitle: string;
    readonly chooseBrandBody: string;
    /** "Working on: Home · Reema Café" — the head's second line. */
    readonly context: string;
    /** The balance for the head's pill; null where it may not be read (§2.2). */
    readonly credits: string | null;
    readonly creditsLabel: string;
    readonly greeting: string;
    readonly placeholder: string;
    readonly suggestions: readonly {
      readonly id: string;
      readonly label: string;
      readonly prompt?: string;
    }[];
    /** PR B — "Open in Copilot page": the same conversation, full screen. */
    readonly openFull: string;
  };
}) {
  const [open, setOpen] = useState(false);
  const wrapRef = useRef<HTMLSpanElement | null>(null);
  const panelRef = useRef<HTMLElement | null>(null);
  const close = useCallback(() => setOpen(false), []);
  // Focus in, Escape, focus back to the button that opened it (C8).
  const overlayId = useOverlayBehaviour({ open, onClose: close, containerRef: panelRef });
  useDismissOnOutsidePointer(wrapRef, open, close, overlayId);
  /*
   * A NEW CONVERSATION EACH TIME THE DRAWER OPENS on a different subject: the
   * key remounts `CopilotView`, whose session is fixed to what it was opened
   * with. Closing and reopening on the same screen keeps the conversation.
   */
  const [conversation, setConversation] = useState({ key: 0, context: '' });

  const [handedRequest, setHandedRequest] = useState('');
  const openHere = useCallback(
    (request = '') => {
      setHandedRequest(request);
      const context = `${brand?.id ?? ''}|${surface}|${subject?.id ?? ''}|${request}`;
      setConversation((current) =>
        current.context === context ? current : { key: current.key + 1, context },
      );
      setOpen(true);
    },
    [brand?.id, surface, subject?.id],
  );

  const intercept = useCallback(
    (event: MouseEvent) => {
      if (event.defaultPrevented || event.button !== 0) return;
      if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      event.preventDefault();
      openHere('');
    },
    [openHere],
  );

  /*
   * D-294 — "Give to Copilot" and "Ask about this Brand" inside a page ask for
   * THIS drawer (`CopilotLink`), rather than navigating away from the screen
   * the question is about.
   */
  useEffect(() => {
    const onRequest = (event: Event) => {
      event.preventDefault();
      const detail = (event as CustomEvent<{ request?: unknown }>).detail;
      openHere(typeof detail?.request === 'string' ? detail.request : '');
    };
    window.addEventListener(OPEN_COPILOT_EVENT, onRequest);
    return () => window.removeEventListener(OPEN_COPILOT_EVENT, onRequest);
  }, [openHere]);

  /*
   * PR D (Home 3) — A HAND-OFF ACROSS A NAVIGATION: Home's "Explain" goes to
   * Performance with `?copilot=open&ask=<request>`, and the drawer opens there
   * with the request in its box (not sent). The two parameters are taken off
   * the address at once, so a reload or a shared link does not reopen it.
   * Keyed to the address, not to mounting: the shell's floating parts are
   * drawn by the frame host and survive a page change (PR D, the rail).
   */
  const search = useSearchParams();
  const handoff = search.get('copilot') === 'open' ? (search.get('ask') ?? '') : null;
  useEffect(() => {
    if (handoff === null) return;
    try {
      const url = new URL(window.location.href);
      url.searchParams.delete('copilot');
      url.searchParams.delete('ask');
      window.history.replaceState(window.history.state, '', url);
    } catch {
      // A sandboxed frame keeps the address; the drawer still opens.
    }
    openHere(handoff.slice(0, 500));
  }, [handoff, openHere]);

  /*
   * THE PROTOTYPE'S COPILOT PANEL (`Main.dc.html` lines 1493–1525, D-468): a
   * 380px glass card at the bottom inline end, in the floating button's place
   * (the button steps aside while it is open), its head — the spark tile,
   * "Copilot" and where it is attached — then the conversation.
   */
  return (
    <span ref={wrapRef} className="bsp-cp-wrap" data-open={open ? 'true' : undefined}>
      <span
        onClickCapture={intercept}
        // Its link opens an overlay, not a page: the layout shows no "page on
        // its way" for a press inside (owner, 2026-12-02).
        data-opens-overlay=""
        data-testid="global-copilot-trigger"
        style={{ display: 'contents' }}
      >
        {children}
      </span>
      {open ? (
        <aside
          ref={panelRef}
          role="dialog"
          aria-label={labels.title}
          data-testid="copilot-drawer"
          tabIndex={-1}
          // MO7: enters from its bottom end corner (340 ms).
          className="bs-copilot-in bsp-cp"
        >
          <div className="bsp-cp-head" data-testid="copilot-header">
            <span className="bsp-cp-mark" aria-hidden="true">
              <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor">
                <path d="M12 3.5 13.6 9l5.4 1.6-5.4 1.6L12 17.5l-1.6-5.3L5 10.6 10.4 9z" />
              </svg>
            </span>
            {/*
              Round 3: the title and, under it, what the Copilot is working on
              (`x.ctx`, "Working on: Home") — with the brand every step acts on
              (D-190) — then the credits pill (`pill p-ai`) before the close.
              Gate 2b review (4f, 4g) — no "⋯": the title is the way to the full
              Copilot, whose page carries the line on how it works; the context
              keeps to one line, its whole text on hover.
            */}
            <span className="bsp-cp-t">
              <Link
                href={href}
                className="bsp-cp-title"
                title={labels.subtitle}
                data-testid="global-copilot-full"
              >
                {labels.title}
              </Link>
              <span data-testid="copilot-context" title={strings.context}>
                {strings.context}
              </span>
            </span>
            {strings.credits ? (
              <span
                className="bsp-pill bsp-p-ai"
                data-testid="copilot-credits"
                role="img"
                aria-label={strings.creditsLabel}
              >
                {strings.credits}
              </span>
            ) : null}
            {brand ? (
              // PR B — "Open in Copilot page", an icon button in the head:
              // its name and its tooltip are the same words.
              <Link
                href={href}
                className="bs-cp-open"
                aria-label={strings.openFull}
                title={strings.openFull}
                data-testid="copilot-open-full"
              >
                <OpenFullIcon size={17} />
              </Link>
            ) : null}
            <button
              type="button"
              className="bsp-cp-x"
              aria-label={labels.close}
              title={labels.close}
              data-testid="copilot-close"
              onClick={close}
            >
              <svg
                width="17"
                height="17"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <path d="m6 9 6 6 6-6" />
              </svg>
            </button>
          </div>
          <div className="bsp-cp-body">
            {brand ? (
              <CopilotView
                key={conversation.key}
                locale={locale}
                now={now}
                brand={brand}
                surface={surface}
                subject={subject}
                initialRequest={handedRequest}
                creditsLabel={null}
                labels={labels}
                rateMetricKeys={rateMetricKeys}
                retentionDays={retentionDays}
                sources={sources}
                factsEditable={factsEditable}
                denials={denials}
                panel={{
                  greeting: strings.greeting,
                  placeholder: strings.placeholder,
                  suggestions: strings.suggestions,
                }}
              />
            ) : (
              <StateMessage
                kind="empty"
                title={strings.chooseBrandTitle}
                description={strings.chooseBrandBody}
              />
            )}
          </div>
        </aside>
      ) : null}
    </span>
  );
}
