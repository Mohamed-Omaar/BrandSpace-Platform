'use client';

import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type CSSProperties,
  type ReactNode,
} from 'react';
import { AmbientBackground } from './ambient';
import {
  BrandGlyph,
  useCollapsePreference,
  usePageEnterGate,
  type AppShellLabels,
} from './app-shell';
import { CloseIcon, MenuIcon } from './icons';
import { prefersReducedMotion, scaledMs } from './motion';
import { usePresence } from './motion-hooks';
import { Tooltip, useOverlayBehaviour } from './overlays';
import { LinkPendingMark, usePrefetchOnIntent } from './prefetch-link';
import { PrototypeIcon } from './prototype-icons';
import { colorTokens, motionMs, radiusTokens, shadowTokens, spacingTokens } from './tokens';
import { Backdrop } from './backdrop';
import { SkeletonLines, Skeleton } from './feedback';
import { WorkingStatus } from './progress';

/**
 * THE CUSTOMER APPLICATION'S SHELL, PORTED FROM `prototype-2026-09-27` (D-468).
 *
 * The frame, the rail and the top bar are the prototype's own markup
 * (`Main.dc.html` lines 79–191), class for class, with its stylesheet in
 * `prototype.css`. What the prototype draws is drawn the way it draws it; what
 * this component adds is only what a static artboard does not need and a real
 * application does:
 *
 *   - NAVIGATION IS LINKS, not buttons that switch a state. Each one is a real
 *     address, `aria-current` marks the page, and the collapsed rail keeps the
 *     label as the accessible name and a keyboard-reachable tooltip.
 *   - THE PHONE WIDTH (below 768px) keeps the product's existing drawer and
 *     full-window layout, because the owner moved the phone layout to
 *     post-launch (D-468 (b)). Every test hook the drawer had, it still has.
 *   - THE COLLAPSE STATE, the page-entrance gate and the gliding pill are the
 *     same per-browser behaviour the design system's shell already had
 *     (`useCollapsePreference`, `usePageEnterGate`, MO2), reused rather than
 *     written twice.
 *
 * Every hook the suites already read is kept: `app-shell`, `sidebar`,
 * `toggle-sidebar`, `open-navigation`, `navigation-drawer`, `navigation-scrim`,
 * `close-navigation`, `nav-pill-rail`, `heading`, `page-eyebrow`,
 * `description`, `brand` and `brand-mark`; the frame still answers to
 * `.bs-shell`, the rail to `.bs-sidebar` and the bar to `.bs-topbar`.
 *
 * The Control Center keeps `AppShell`. Nothing here is shared with it.
 */

/** A rail count: the prototype draws four kinds. */
export interface CustomerNavCount {
  readonly text: string;
  /** `ink` approvals · `bad` failed publishing · `brand` unread notes · `quiet` team size. */
  readonly tone: 'ink' | 'bad' | 'brand' | 'quiet';
  /** What the count means, for the link's accessible name. */
  readonly label: string;
}

export interface CustomerNavItem {
  readonly href: string;
  readonly label: string;
  readonly icon: ReactNode;
  readonly active?: boolean;
  readonly testId?: string | undefined;
  readonly count?: CustomerNavCount | undefined;
}

export interface CustomerNavSection {
  readonly title?: string | undefined;
  readonly items: readonly CustomerNavItem[];
}

/*
 * MO2 — WHERE THE PILL LAST STOOD in this document, so the next page's pill
 * starts there and glides (`.navInd`, 440 ms). The first placement appears.
 */
let lastPill: { x: number; y: number; w: number; h: number } | null = null;

function useRailPill(
  navRef: React.RefObject<HTMLElement | null>,
  pillRef: React.RefObject<HTMLSpanElement | null>,
  activeHref: string | undefined,
  track: boolean,
): React.RefObject<((link: HTMLElement) => void) | null> {
  const placedOnce = useRef(false);
  const pressRef = useRef<((link: HTMLElement) => void) | null>(null);
  useLayoutEffect(() => {
    const nav = navRef.current;
    const pill = pillRef.current;
    if (!nav || !pill) return undefined;
    // The item pressed on this page, until its page arrives (round 5, E).
    let pressed: HTMLElement | null = null;
    const measure = () => {
      const link = pressed ?? nav.querySelector<HTMLElement>('a[aria-current="page"]');
      if (!link) return null;
      /*
       * `placeNavInd`: the link's position inside the nav, plus its own scroll.
       * Measured against the nav itself (round 4, 2.2): collapsed, each link
       * sits in its label's positioned wrapper, so its own `offsetTop` is 0 —
       * the pill stayed on the first row and the current item was never
       * scrolled into view.
       */
      /*
       * D-484 — measured in fractional pixels. The `offset*` properties are
       * whole pixels: at 0.88 an item can sit at 10.5px and be 33.5px tall,
       * and the pill landed on 11 and 34, half a pixel off on each side, with
       * nothing to correct it (every later measure rounded the same way). The
       * same box, read from the rectangles: the link against the nav's padding
       * edge (its border box less `clientLeft/Top`), plus the nav's scroll.
       */
      const box = link.getBoundingClientRect();
      const navBox = nav.getBoundingClientRect();
      return {
        x: box.left - navBox.left - nav.clientLeft + nav.scrollLeft,
        y: box.top - navBox.top - nav.clientTop + nav.scrollTop,
        w: box.width,
        h: box.height,
      };
    };
    /*
     * Round 5 (F4) — THE LABEL UNDER THE PILL IS WHITE, THE REST INK, ON EVERY
     * FRAME OF THE GLIDE. The label's colour followed `aria-current`, which
     * changes at once, while the pill takes 440 ms to arrive: the item left
     * behind turned ink on the still-dark pill, and the new one turned white
     * on the light rail. Each frame now lights the rows the pill covers more
     * than half of (`data-lit`), and the CSS colours by that alone.
     */
    let frame = 0;
    const light = () => {
      const box = pill.getBoundingClientRect();
      for (const row of Array.from(nav.querySelectorAll<HTMLElement>('.bsp-nav'))) {
        const r = row.getBoundingClientRect();
        const covered =
          Math.max(0, Math.min(r.bottom, box.bottom) - Math.max(r.top, box.top)) *
          (Math.min(r.right, box.right) > Math.max(r.left, box.left) ? 1 : 0);
        const lit = r.height > 0 && covered > r.height / 2;
        if (lit !== row.hasAttribute('data-lit')) row.toggleAttribute('data-lit', lit);
      }
    };
    // Until the pill's own animation has ended — not a fixed time: on a busy
    // page (a click also starts the next page's fetch) frames come late and
    // the glide outlasts any timer. Capped, and `transitionend` lights once
    // more in case the last frame came before it.
    const follow = () => {
      cancelAnimationFrame(frame);
      const started = performance.now();
      const step = () => {
        light();
        const now = performance.now();
        if (now - started < 3000 && (now - started < 100 || pill.getAnimations().length > 0)) {
          frame = requestAnimationFrame(step);
        }
      };
      frame = requestAnimationFrame(step);
    };
    const put = (at: { x: number; y: number; w: number; h: number }, glide: boolean) => {
      const moving = glide && !prefersReducedMotion();
      pill.style.transition = moving ? '' : 'none';
      pill.style.transform = `translate(${at.x}px, ${at.y}px)`;
      pill.style.width = `${at.w}px`;
      pill.style.height = `${at.h}px`;
      light();
      if (moving) follow();
    };
    /*
     * Gate 2b review — THE PILL TAKES OVER BEFORE ANYTHING IS MEASURED. The
     * rail is new on every page, and `measure()` makes the browser style it.
     * With `data-ind` set only afterwards, the current item's first style was
     * its own ink fill; the switch to transparent then ran the item's
     * background transition, so the new page opened with its item dark while
     * the pill glided in from where it last stood — the destination flashed,
     * and the pill seemed to jump onto it. Set first, the item is never
     * styled with its own fill once script runs.
     */
    nav.setAttribute('data-ind', '1');
    // The pressed item's own "on its way" mark ends when its page is shown.
    for (const link of Array.from(nav.querySelectorAll('a[aria-current="page"][data-pending]'))) {
      link.removeAttribute('data-pending');
      link.removeAttribute('aria-busy');
    }
    const target = measure();
    if (!target) {
      nav.removeAttribute('data-ind');
      for (const row of Array.from(nav.querySelectorAll('[data-lit]'))) {
        row.removeAttribute('data-lit');
      }
      return undefined;
    }
    pill.addEventListener('transitionend', light);
    /*
     * Round 3 (C3) — THE ACTIVE ITEM IS IN VIEW, as the prototype's rail
     * scrolls to it: a page low in the rail (Automations, Notes, Team,
     * Settings) opens with its own entry showing, once, without animating.
     */
    const reveal = (at: { y: number; h: number }) => {
      if (at.y < nav.scrollTop || at.y + at.h > nav.scrollTop + nav.clientHeight) {
        nav.scrollTop = Math.max(0, at.y - (nav.clientHeight - at.h) / 2);
      }
    };
    // Kept in view while the rail settles (late counts, fonts), until the
    // member scrolls it themselves.
    let revealing = !placedOnce.current;
    const stopRevealing = () => {
      revealing = false;
    };
    nav.addEventListener('wheel', stopRevealing, { passive: true });
    nav.addEventListener('touchstart', stopRevealing, { passive: true });
    nav.addEventListener('keydown', stopRevealing);
    if (revealing) reveal(target);
    /*
     * A rail that takes over from one standing in the same place (the layer's
     * host after hydration) starts where the old pill stood — the same spot —
     * and places it; there is nothing to glide.
     */
    const samePlace =
      lastPill !== null &&
      Math.abs(lastPill.x - target.x) +
        Math.abs(lastPill.y - target.y) +
        Math.abs(lastPill.w - target.w) +
        Math.abs(lastPill.h - target.h) <
        0.5;
    if (!placedOnce.current && lastPill && track && !samePlace) {
      put(lastPill, false);
      void pill.offsetWidth;
      put(target, true);
    } else {
      put(target, placedOnce.current);
    }
    placedOnce.current = true;
    if (track) lastPill = target;

    let placed = target;
    /*
     * Round 5 (E) — THE PRESS MOVES THE PILL AT ONCE. The prototype changes
     * view on the click; here the next page is a round trip away, and nothing
     * moved until it came. The pill now glides to the pressed item the moment
     * it is pressed, and the next page finds it already there.
     */
    pressRef.current = (link) => {
      pressed = link;
      const at = measure();
      if (!at) return;
      put(at, true);
      placed = at;
      if (track) lastPill = at;
    };
    const observer = new ResizeObserver(() => {
      const now = measure();
      if (!now) return;
      const moved =
        Math.abs(now.x - placed.x) +
        Math.abs(now.y - placed.y) +
        Math.abs(now.w - placed.w) +
        Math.abs(now.h - placed.h);
      if (moved < 0.5) return;
      put(now, false);
      placed = now;
      if (track) lastPill = now;
      if (revealing) reveal(now);
    });
    /*
     * The nav's own box, and every row in it: a row above the current one
     * that grows after the first placement (a count arriving, a font) moves
     * the current link without resizing the nav, and the pill must follow.
     * The rows themselves: the nav's children are the pill and the groups,
     * and a group is `display: contents`, which has no box to observe.
     */
    const watchRows = () => {
      observer.disconnect();
      observer.observe(nav);
      for (const row of Array.from(nav.querySelectorAll('.bsp-nav, .bsp-grp'))) {
        observer.observe(row);
      }
    };
    watchRows();
    /*
     * PR D — ROWS THAT COME OR GO. The rail now stays mounted from page to
     * page, and a page can bring a different set of rows (a brand switched, a
     * permission changed) while the current item stays the same: the rows are
     * re-read and the pill re-measured, so it never keeps a row's old place.
     */
    const onRows = new MutationObserver(() => {
      watchRows();
      const now = measure();
      if (!now) return;
      // Only a moved target: a count arriving mid-glide must not cut it short.
      if (
        Math.abs(now.x - placed.x) +
          Math.abs(now.y - placed.y) +
          Math.abs(now.w - placed.w) +
          Math.abs(now.h - placed.h) <
        0.5
      )
        return;
      put(now, false);
      placed = now;
      if (track) lastPill = now;
    });
    onRows.observe(nav, { childList: true, subtree: true });
    return () => {
      cancelAnimationFrame(frame);
      pill.removeEventListener('transitionend', light);
      pressRef.current = null;
      observer.disconnect();
      onRows.disconnect();
      nav.removeEventListener('wheel', stopRevealing);
      nav.removeEventListener('touchstart', stopRevealing);
      nav.removeEventListener('keydown', stopRevealing);
    };
  }, [navRef, pillRef, activeHref, track]);
  return pressRef;
}

function RailLink({
  item,
  collapsed,
  onNavigate,
  onPress,
  frame,
}: {
  readonly item: CustomerNavItem;
  readonly collapsed: boolean;
  readonly onNavigate?: (() => void) | undefined;
  readonly onPress?: ((link: HTMLElement) => void) | undefined;
  /** The layout's host, for the page's own rail (not the phone drawer's). */
  readonly frame?: FrameStore | null | undefined;
}) {
  const name = item.count ? `${item.label}, ${item.count.label}` : item.label;
  const intent = usePrefetchOnIntent(item.href);
  const router = useRouter();
  const link = (
    <Link
      href={item.href}
      className="bsp-nav"
      data-testid={item.testId}
      aria-label={name}
      aria-current={item.active ? 'page' : undefined}
      {...(collapsed ? {} : { title: item.label })}
      prefetch={intent.prefetch}
      onPointerEnter={intent.onPointerEnter}
      onFocus={intent.onFocus}
      onClick={(event) => {
        const plain =
          event.button === 0 &&
          !event.defaultPrevented &&
          !event.metaKey &&
          !event.ctrlKey &&
          !event.shiftKey &&
          !event.altKey;
        if (plain && !item.active && onPress && frame && !frame.active()) {
          /*
           * PR D (review of #75) — THE HOST TAKES THE RAIL OVER AT THE FIRST
           * PRESS, not after the page loads. The page's own rail stays the one
           * in the server's HTML for as long as the page is only being read,
           * so nothing replaces it after loading. The press hands the rail to
           * the host — the same rail, drawn in the same place, in the same
           * commit — and presses the host's copy of this link, which glides
           * and navigates as every later press does.
           */
          event.preventDefault();
          const href = item.href;
          const pressed = event.currentTarget;
          // The host's rail opens where this one was scrolled to: the pressed
          // item stays in view, under the pill.
          const scrolled = pressed.closest('nav')?.scrollTop ?? 0;
          frame.activate();
          const pressTwin = (retry: boolean) => {
            const twin = Array.from(
              document.querySelectorAll<HTMLAnchorElement>('[data-testid="sidebar"] nav a.bsp-nav'),
            ).find((anchor) => anchor.getAttribute('href') === href && anchor !== pressed);
            if (twin) {
              const hostNav = twin.closest('nav');
              if (hostNav) hostNav.scrollTop = scrolled;
              twin.click();
            } else if (retry) requestAnimationFrame(() => pressTwin(false));
            else router.push(href);
          };
          // After React has committed the host's rail (the update is a sync one).
          queueMicrotask(() => pressTwin(true));
          onNavigate?.();
          return;
        }
        if (plain && !item.active && onPress) {
          /*
           * PR D — THE GLIDE STARTS BEFORE THE NAVIGATION DOES. A click hands
           * the router its navigation at once, and that work holds the main
           * thread for tens of milliseconds (about 75 ms measured), so the
           * pill moved by the press could not start until it was done — about
           * 130 ms after the press. The press now moves the pill, lets the
           * browser start that glide in the next frame (a transform transition
           * then runs off the main thread), and navigates right after it: a
           * frame later, and the glide is never held by the page's work. The
           * link keeps its address for every other way of opening it.
           */
          event.preventDefault();
          const link = event.currentTarget;
          onPress(link);
          link.setAttribute('data-pending', '');
          link.setAttribute('aria-busy', 'true');
          requestAnimationFrame(() => {
            window.setTimeout(() => router.push(item.href), 0);
          });
        }
        onNavigate?.();
      }}
    >
      {item.icon}
      <span className="bsp-nl bs-nav-label">{item.label}</span>
      {item.count ? (
        <span
          className={item.count.tone === 'quiet' ? 'bsp-cnt bsp-nl' : 'bsp-cnt'}
          data-tone={item.count.tone}
          {...(item.testId ? { 'data-testid': `${item.testId}-count` } : {})}
          aria-hidden="true"
        >
          {item.count.text}
        </span>
      ) : null}
      <LinkPendingMark />
    </Link>
  );
  return collapsed ? (
    <Tooltip label={item.label} placement="inline-end" stretch>
      {link}
    </Tooltip>
  ) : (
    link
  );
}

function RailNav({
  sections,
  collapsed,
  label,
  onNavigate,
  scope,
}: {
  readonly sections: readonly CustomerNavSection[];
  readonly collapsed: boolean;
  readonly label: string;
  readonly onNavigate?: (() => void) | undefined;
  readonly scope: 'rail' | 'drawer';
}) {
  const navRef = useRef<HTMLElement | null>(null);
  const pillRef = useRef<HTMLSpanElement | null>(null);
  const activeHref = sections.flatMap((section) => section.items).find((item) => item.active)?.href;
  const pressRef = useRailPill(navRef, pillRef, activeHref, scope === 'rail');
  const onPress = useCallback((link: HTMLElement) => pressRef.current?.(link), [pressRef]);
  const frame = useContext(FrameContext);
  const groupId = useId();
  return (
    <nav ref={navRef} aria-label={label} className="bsp-sbnav">
      <span
        ref={pillRef}
        className="bsp-nav-ind"
        aria-hidden="true"
        data-testid={`nav-pill-${scope}`}
      />
      {sections.map((section, index) => (
        <div
          key={section.title ?? `section-${index}`}
          role="group"
          {...(section.title ? { 'aria-labelledby': `${groupId}-${index}` } : {})}
          style={{ display: 'contents' }}
        >
          {section.title ? (
            <div id={`${groupId}-${index}`} className="bsp-grp bsp-nl">
              <bdi>{section.title}</bdi>
            </div>
          ) : null}
          {section.items.map((item) => (
            <RailLink
              key={item.href}
              item={item}
              collapsed={collapsed}
              onNavigate={onNavigate}
              onPress={onPress}
              frame={scope === 'rail' ? frame : null}
            />
          ))}
        </div>
      ))}
    </nav>
  );
}

/** What the rail draws: everything in it comes from the page being shown. */
/**
 * LF: the Look & feel theme's logo, when the owner set one. `src` is the
 * light logo; `darkSrc`, when present, is drawn instead wherever the page is
 * dark (`<html data-color-scheme>`, or `system` on a dark device — PR E);
 * `mark` stands in for the brand glyph. Absent, the rail draws the original
 * wordmark.
 */
export interface ShellLogo {
  readonly src?: string | undefined;
  readonly darkSrc?: string | undefined;
  readonly mark?: string | undefined;
}

export interface CustomerRailModel {
  readonly wordmark: string;
  readonly logo?: ShellLogo | undefined;
  readonly sections: readonly CustomerNavSection[];
  readonly labels: AppShellLabels;
  readonly brandCard?: ReactNode;
  readonly profile?: ReactNode;
  readonly banner?: ReactNode;
  readonly contentLang?: string | undefined;
  /**
   * What floats over the frame — the Copilot button and the phone drawer. It
   * stands outside the rounded shell: the shell's blur makes it the containing
   * block and stacking context of anything inside, so a fixed button drawn in
   * it would sit in the shell's box, under its top bar. Under the host, the
   * host draws it at its own top level (the page's refs still attach).
   */
  readonly floating?: ReactNode;
}

/*
 * PR D — ONE RAIL FOR THE WHOLE VISIT. Every customer page renders its own
 * shell, and a page change replaced the whole of it, rail included: a new
 * `nav`, a new pill, and the glide restarted from where the old pill stood (or
 * not at all, when the new page arrived before it began). The Control Center
 * keeps its rail in a layout, which a page change never replaces, and glides.
 *
 * The customer pages keep their shells — each still reads its own rail (the
 * counts, the brand, the menus' return address) on the server — and the
 * layout keeps the rail: the page's shell PUBLISHES its rail to this store and
 * the host, which never unmounts between pages, draws it. Only one shell is on
 * screen at a time; the owner token stops a page that is leaving from clearing
 * the rail the arriving page has just published.
 */
interface FrameStore {
  readonly subscribe: (listener: () => void) => () => void;
  /** The rail the host draws: none until the host has taken over. */
  readonly get: () => CustomerRailModel | null;
  readonly publish: (owner: object, model: CustomerRailModel) => void;
  readonly retract: (owner: object) => void;
  /** Whether the host has taken the rail over for this visit. */
  readonly active: () => boolean;
  /** The host takes the rail over, at the visit's first page change. */
  readonly activate: () => void;
}

function createFrameStore(): FrameStore {
  let model: CustomerRailModel | null = null;
  let current: object | null = null;
  let taken = false;
  const listeners = new Set<() => void>();
  const emit = () => {
    for (const listener of Array.from(listeners)) listener();
  };
  return {
    subscribe: (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    get: () => (taken ? model : null),
    publish: (owner, next) => {
      current = owner;
      model = next;
      if (taken) emit();
    },
    retract: (owner) => {
      if (current !== owner) return;
      current = null;
      model = null;
      if (taken) emit();
    },
    active: () => taken,
    activate: () => {
      if (taken) return;
      taken = true;
      emit();
    },
  };
}

const FrameContext = createContext<FrameStore | null>(null);
/** The host's collapse state, so the page's own rail and the host's are one. */
const FrameCollapseContext = createContext<SidebarCollapse | null>(null);

const subscribeNowhere = () => () => undefined;
const noRail = () => null;

/** The rail's collapse state and its motion (MO3), one per frame. */
interface SidebarCollapse {
  readonly collapsed: boolean;
  readonly layoutCollapsed: boolean;
  readonly state: 'collapsing' | 'collapsed' | 'expanded';
  readonly motion: boolean;
  readonly toggle: () => void;
}

function useSidebarCollapse(): SidebarCollapse {
  const [collapsed, setCollapsed, hydrated] = useCollapsePreference();
  const [sidebarMotion, setSidebarMotion] = useState(false);
  const [fadingOut, setFadingOut] = useState(false);
  const motionTimer = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(motionTimer.current), []);
  const toggle = useCallback(() => {
    const next = !collapsed;
    setCollapsed(next);
    window.clearTimeout(motionTimer.current);
    if (prefersReducedMotion()) {
      setFadingOut(false);
      setSidebarMotion(false);
      return;
    }
    // `transition: grid-template-columns .38s` — present only after a click.
    setSidebarMotion(true);
    const settle = () => {
      motionTimer.current = window.setTimeout(
        () => setSidebarMotion(false),
        scaledMs(Math.max(motionMs.collapse, motionMs.labelInDelay + motionMs.labelIn)) + 50,
      );
    };
    if (next) {
      setFadingOut(true);
      motionTimer.current = window.setTimeout(() => {
        setFadingOut(false);
        settle();
      }, scaledMs(motionMs.labelOut));
    } else {
      setFadingOut(false);
      settle();
    }
  }, [collapsed, setCollapsed]);
  // The column follows the labels: it narrows only once they have left.
  const layoutCollapsed = collapsed && !fadingOut;
  const state = hydrated
    ? fadingOut
      ? 'collapsing'
      : layoutCollapsed
        ? 'collapsed'
        : 'expanded'
    : 'expanded';
  // One object while nothing changes: the host hands it down through context,
  // and a new one on every render would render every page's shell again.
  return useMemo(
    () => ({ collapsed, layoutCollapsed, state, motion: sidebarMotion, toggle }),
    [collapsed, layoutCollapsed, state, sidebarMotion, toggle],
  );
}

function RailLogo({
  wordmark,
  logo,
}: {
  readonly wordmark: string;
  readonly logo?: ShellLogo | undefined;
}) {
  return (
    <span
      data-testid="brand"
      style={{
        display: 'flex',
        alignItems: 'center',
        gap: 'var(--bsp-px-10)',
        flexGrow: 1,
        minInlineSize: 0,
      }}
    >
      <span className="bsp-sb-logo-mark">
        {logo?.mark ? (
          <img className="bs-theme-logo-mark" src={logo.mark} alt="" />
        ) : (
          <BrandGlyph size="var(--bsp-px-34)" />
        )}
      </span>
      <span className="bsp-sb-wordmark bsp-nl bs-brand-text bsp-ltr">
        {logo?.src ? (
          logo.darkSrc ? (
            // PR E: both are on the page; `<html data-color-scheme>` shows one
            // (tokens.css), so a switch needs no new render.
            <>
              <img className="bs-theme-logo bs-theme-logo-light" src={logo.src} alt={wordmark} />
              <img className="bs-theme-logo bs-theme-logo-dark" src={logo.darkSrc} alt={wordmark} />
            </>
          ) : (
            <img className="bs-theme-logo" src={logo.src} alt={wordmark} />
          )
        ) : (
          wordmark
        )}
      </span>
    </span>
  );
}

function RailAside({
  rail,
  collapse,
}: {
  readonly rail: CustomerRailModel;
  readonly collapse: SidebarCollapse;
}) {
  const { labels } = rail;
  // `sbArrow`: the chevron points to the start edge, and flips when collapsed.
  const arrow = collapse.collapsed ? 'scaleX(-1)' : 'none';
  return (
    <aside
      className={collapse.layoutCollapsed ? 'bs-sidebar bsp-sb bsp-min' : 'bs-sidebar bsp-sb'}
      data-testid="sidebar"
    >
      <div className="bsp-sb-top">
        <div className="bsp-sb-logo">
          <RailLogo wordmark={rail.wordmark} logo={rail.logo} />
          <button
            type="button"
            className="bsp-ibtn bsp-sbt"
            data-testid="toggle-sidebar"
            aria-label={collapse.collapsed ? labels.expandSidebar : labels.collapseSidebar}
            title={collapse.collapsed ? labels.expandSidebar : labels.collapseSidebar}
            aria-pressed={collapse.collapsed}
            onClick={collapse.toggle}
          >
            <PrototypeIcon glyph="chevron" size={16} stroke={2} style={{ transform: arrow }} />
          </button>
        </div>
        {rail.brandCard ? <div style={{ position: 'relative' }}>{rail.brandCard}</div> : null}
      </div>
      <RailNav
        sections={rail.sections}
        collapsed={collapse.layoutCollapsed}
        label={labels.primaryNavigation}
        scope="rail"
      />
      <div className="bsp-sb-foot">
        {rail.profile ? <div style={{ position: 'relative' }}>{rail.profile}</div> : null}
      </div>
    </aside>
  );
}

/**
 * The frame: the ambient ground, the rounded shell and its rail. Without a
 * rail it PASSES THROUGH — its two boxes become `display: contents` — so the
 * same elements stand in the same places whether the frame is drawn here or
 * by the layout's host, and nothing inside is ever re-created by the switch.
 */
function CustomerFrame({
  rail,
  collapse,
  contentLang,
  after,
  away,
  children,
}: {
  readonly rail: CustomerRailModel | null;
  readonly collapse: SidebarCollapse;
  readonly contentLang?: string | undefined;
  readonly after?: ReactNode;
  /** B2 — the page on its way: shown in the panel's place, the old panel hidden. */
  readonly away?: ReactNode;
  readonly children: ReactNode;
}) {
  const on = rail !== null;
  // `sbW = s.sbMin ? 'var(--bsp-px-76)' : 'var(--bsp-px-250)'`.
  const sidebarWidth = collapse.layoutCollapsed
    ? 'var(--bsp-sidebar-collapsed)'
    : 'var(--bsp-sidebar-expanded)';
  return (
    <div
      className={on ? 'bs-ambient-host' : 'bs-frame-pass'}
      style={on ? undefined : { display: 'contents' }}
      lang={contentLang}
      {...(on
        ? {
            'data-testid': 'app-shell',
            'data-sidebar-state': collapse.state,
            ...(collapse.motion ? { 'data-sidebar-motion': '' } : {}),
          }
        : {})}
    >
      {on ? <AmbientBackground /> : null}
      {on ? rail.banner : null}
      <div
        className={on ? 'bs-shell bsp-frame' : 'bs-frame-pass'}
        style={
          on
            ? ({ '--bs-shell-sidebar-width': sidebarWidth } as CSSProperties)
            : { display: 'contents' }
        }
        data-nav-away={on && away ? '' : undefined}
      >
        {on ? <RailAside rail={rail} collapse={collapse} /> : null}
        {children}
        {on ? away : null}
      </div>
      {on ? rail.floating : null}
      {after}
    </div>
  );
}

/**
 * PR D — THE LAYOUT'S HOST FOR THE CUSTOMER RAIL. Placed once around every
 * page (`app/[locale]/layout.tsx`); it draws nothing of its own until a page's
 * `CustomerShell` publishes a rail, and then keeps that one rail — its `nav`,
 * its pill, its scroll and its collapse state — for every page that follows.
 */
export function CustomerFrameHost({
  loadingLabel,
  children,
}: {
  /** B2 — "Loading…" in the page's language, for a page on its way. */
  readonly loadingLabel?: string;
  readonly children: ReactNode;
}) {
  const [store] = useState(createFrameStore);
  const rail = useSyncExternalStore(store.subscribe, store.get, noRail);
  const collapse = useSidebarCollapse();
  /*
   * B2 — A PAGE ON ITS WAY. A press on a link to another page shows the
   * loading panel in the old one's place — after 150 ms, so a quick change
   * never flashes — until the new page arrives (its path is the frame's), or
   * after 10 s. Only the browser's view changes: the server answers exactly
   * as before, with its own status (a missing record is still a 404).
   */
  const pathname = usePathname();
  const [heading, setHeading] = useState<string | null>(null);
  const [away, setAway] = useState(false);
  useEffect(() => {
    setHeading(null);
  }, [pathname]);
  useEffect(() => {
    if (heading === null) {
      setAway(false);
      return undefined;
    }
    const show = window.setTimeout(() => setAway(true), 150);
    const giveUp = window.setTimeout(() => setHeading(null), 10_000);
    return () => {
      window.clearTimeout(show);
      window.clearTimeout(giveUp);
    };
  }, [heading]);
  useEffect(() => {
    const onClick = (event: MouseEvent) => {
      if (event.button !== 0) return;
      if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      const target = event.target instanceof Element ? event.target : null;
      const anchor = target?.closest<HTMLAnchorElement>('a[href]');
      if (!anchor || (anchor.target && anchor.target !== '_self')) return;
      if (anchor.hasAttribute('download')) return;
      // A link that opens an overlay instead (Notes, Notifications, the
      // Copilot panel: their own handlers cancel the navigation) is not a
      // page on its way (owner, 2026-12-02).
      if (anchor.closest('[data-opens-overlay]')) return;
      const url = new URL(anchor.href, window.location.href);
      if (url.origin !== window.location.origin) return;
      if (url.pathname === window.location.pathname) return;
      setHeading(url.pathname);
    };
    // Captured, before `Link` takes the click over (it cancels the browser's
    // own navigation to run the app's, so a cancelled click is the normal case).
    document.addEventListener('click', onClick, true);
    return () => document.removeEventListener('click', onClick, true);
  }, []);
  /*
   * PR D (review of #75) — THE HOST TAKES OVER AT THE VISIT'S FIRST PAGE
   * CHANGE, never on loading. Until then the page's shell draws its own rail,
   * the one in the server's HTML, so a loaded page's rail is never replaced.
   * A rail press hands it over itself (`RailLink`); a link in the page and the
   * browser's back and forward do here, before the next page renders. Links
   * inside the rail, its menus and the floating parts are left to the shell:
   * the hand-over must not take the element being pressed out of the page.
   */
  useEffect(() => {
    const onClick = (event: MouseEvent) => {
      if (store.active()) return;
      if (event.button !== 0 || event.defaultPrevented) return;
      if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      const target = event.target instanceof Element ? event.target : null;
      const anchor = target?.closest<HTMLAnchorElement>('a[href]');
      if (!anchor?.closest('.bs-panel')) return;
      if ((anchor.target && anchor.target !== '_self') || anchor.hasAttribute('download')) return;
      if (new URL(anchor.href, window.location.href).origin !== window.location.origin) return;
      store.activate();
    };
    /*
     * FINAL REVIEW (owner, item 2) — A FORM'S REDIRECT IS A PAGE CHANGE TOO.
     * A form in the page (Duplicate, Pause, Resume…) posts its action and the
     * answer may be a redirect to another page, which used to arrive before
     * any hand-over and draw its own rail. The host now takes over when such
     * a form is submitted, before its action leaves: the form itself is in the
     * page's panel, which the hand-over never re-creates. Forms in the rail,
     * its menus and the floating parts stay with the shell, as links do.
     */
    const onSubmit = (event: SubmitEvent) => {
      if (store.active()) return;
      const form = event.target instanceof HTMLFormElement ? event.target : null;
      if (!form?.closest('.bs-panel')) return;
      const target = event.submitter?.getAttribute('formtarget') ?? form.target;
      if (target && target !== '_self') return;
      store.activate();
    };
    const onHistory = () => store.activate();
    document.addEventListener('click', onClick, true);
    document.addEventListener('submit', onSubmit, true);
    window.addEventListener('popstate', onHistory);
    return () => {
      document.removeEventListener('click', onClick, true);
      document.removeEventListener('submit', onSubmit, true);
      window.removeEventListener('popstate', onHistory);
    };
  }, [store]);
  return (
    <FrameContext.Provider value={store}>
      <FrameCollapseContext.Provider value={collapse}>
        <CustomerFrame
          rail={rail}
          collapse={collapse}
          contentLang={rail?.contentLang}
          away={away && loadingLabel ? <CustomerPageLoading label={loadingLabel} /> : null}
        >
          {children}
        </CustomerFrame>
      </FrameCollapseContext.Provider>
    </FrameContext.Provider>
  );
}

export function CustomerShell({
  wordmark,
  logo,
  sections,
  labels,
  brandCard,
  profile,
  pageEyebrow,
  pageTitle,
  pageDescription,
  pageMeta,
  actions,
  fab,
  fabLabel,
  banner,
  contentLang,
  children,
}: {
  readonly wordmark: string;
  /** LF: the theme's logo, when set. */
  readonly logo?: ShellLogo | undefined;
  readonly sections: readonly CustomerNavSection[];
  readonly labels: AppShellLabels;
  /** The rail's brand / business card, under the logo. */
  readonly brandCard?: ReactNode;
  /** The user card at the foot of the rail, with its menu. */
  readonly profile?: ReactNode;
  readonly pageEyebrow?: string | undefined;
  readonly pageTitle: string;
  readonly pageDescription?: string | undefined;
  readonly pageMeta?: ReactNode;
  /** The top bar's controls: notes, notifications, language, Create. */
  readonly actions?: ReactNode;
  /**
   * The language tag of the words inside, when it is narrower than the
   * document's. Absent otherwise (one Arabic for every country since round 4).
   */
  readonly contentLang?: string | undefined;
  /** The floating Copilot. */
  readonly fab?: ReactNode;
  /** The words on `fab`: the phone header keeps room for them from the first paint. */
  readonly fabLabel?: string;
  readonly banner?: ReactNode;
  readonly children: ReactNode;
}) {
  const pathname = usePathname();
  usePageEnterGate();
  /*
   * PR D — THE RAIL LIVES IN THE LAYOUT. Under `CustomerFrameHost` this shell
   * hands its rail to the host, which keeps one rail mounted across every page
   * change, and draws only its own panel. Until the host has it (the visit's
   * first page change: the loaded page keeps the rail in the server's HTML),
   * and wherever there is no host, the shell draws the whole frame itself,
   * exactly as before.
   */
  const frameStore = useContext(FrameContext);
  const hosted = useSyncExternalStore(
    frameStore?.subscribe ?? subscribeNowhere,
    () => (frameStore?.get() ?? null) !== null,
    () => false,
  );
  const railModel = useMemo<CustomerRailModel>(
    () => ({ wordmark, logo, sections, labels, brandCard, profile, banner, contentLang }),
    [wordmark, logo, sections, labels, brandCard, profile, banner, contentLang],
  );
  // This shell's own token: a page that is leaving cannot clear the rail the
  // arriving page has just published.
  const [owner] = useState(() => ({}));
  useLayoutEffect(() => {
    if (!frameStore) return undefined;
    return () => frameStore.retract(owner);
  }, [frameStore, owner]);
  // One collapse state for the page's rail and the host's: a hand-over never
  // opens or closes the rail.
  const ownCollapse = useSidebarCollapse();
  const collapse = useContext(FrameCollapseContext) ?? ownCollapse;

  const fabHostRef = useRef<HTMLDivElement | null>(null);
  const fabSlotRef = useRef<HTMLSpanElement | null>(null);
  useEffect(() => {
    const host = fabHostRef.current;
    const slot = fabSlotRef.current;
    if (!host || !slot) return undefined;
    const phone = window.matchMedia('(max-width: 767.98px)');
    let frame = 0;
    const place = () => {
      frame = 0;
      const control = host.querySelector<HTMLElement>('.bsp-fab');
      const anchor = host.closest<HTMLElement>('.bs-ambient-host');
      if (!control || !anchor) return;
      if (!phone.matches) {
        slot.removeAttribute('data-on');
        slot.style.removeProperty('inline-size');
        control.style.removeProperty('--bsp-fab-x');
        control.style.removeProperty('--bsp-fab-left');
        control.style.removeProperty('--bsp-fab-y');
        return;
      }
      slot.setAttribute('data-on', '');
      slot.style.setProperty('inline-size', `${control.offsetWidth}px`);
      const at = slot.getBoundingClientRect();
      const origin = anchor.getBoundingClientRect();
      control.style.setProperty('--bsp-fab-x', `${at.left - origin.left}px`);
      /*
       * Fix PR 2c — held inside the frame whatever its width: between a
       * resize and the next placement an old offset must never push the
       * page sideways.
       */
      control.style.setProperty(
        '--bsp-fab-left',
        `clamp(0px, ${at.left - origin.left}px, calc(100% - ${control.offsetWidth}px))`,
      );
      control.style.setProperty('--bsp-fab-y', `${at.top - origin.top}px`);
    };
    const schedule = () => {
      if (!frame) frame = requestAnimationFrame(place);
    };
    const observer = new ResizeObserver(schedule);
    const shell = host.closest<HTMLElement>('.bs-ambient-host');
    if (shell) observer.observe(shell);
    const control = host.querySelector<HTMLElement>('.bsp-fab');
    if (control) observer.observe(control);
    const header = slot.closest('header');
    if (header) observer.observe(header);
    // The row itself and the slot: a reflow inside the row moves the slot
    // without resizing the header.
    if (slot.parentElement) observer.observe(slot.parentElement);
    observer.observe(slot);
    window.addEventListener('resize', schedule);
    window.addEventListener('load', schedule);
    phone.addEventListener('change', schedule);
    void document.fonts?.ready.then(schedule);
    place();
    return () => {
      observer.disconnect();
      phone.removeEventListener('change', schedule);
      window.removeEventListener('resize', schedule);
      window.removeEventListener('load', schedule);
      if (frame) cancelAnimationFrame(frame);
    };
  }, [fab, hosted]);

  const [drawerOpen, setDrawerOpen] = useState(false);
  const drawerRef = useRef<HTMLDivElement | null>(null);
  /*
   * Under the layout's rail host the drawer is drawn by the host, a render
   * after this shell opens it, so the overlay behaviour waits for the drawer
   * to be in the page: focus moves into it and the trap holds from the start.
   */
  const [drawerMounted, setDrawerMounted] = useState(false);
  const drawerNode = useCallback((node: HTMLDivElement | null) => {
    drawerRef.current = node;
    setDrawerMounted(node !== null);
  }, []);
  const drawerId = useId();
  const closeDrawer = useCallback(() => setDrawerOpen(false), []);
  useOverlayBehaviour({
    open: drawerOpen && drawerMounted,
    onClose: closeDrawer,
    containerRef: drawerRef,
  });
  const drawer = usePresence(drawerOpen, drawerRef);
  useEffect(() => {
    if (!drawerOpen) return undefined;
    const query = window.matchMedia('(min-width: 768px)');
    const onChange = () => {
      if (query.matches) setDrawerOpen(false);
    };
    query.addEventListener('change', onChange);
    return () => query.removeEventListener('change', onChange);
  }, [drawerOpen]);

  const drawerElement = drawer.present ? (
    <Backdrop
      layer="drawer"
      testId="navigation-scrim"
      leaving={drawer.leaving}
      onDismiss={closeDrawer}
    >
      <div
        id={drawerId}
        ref={drawerNode}
        role="dialog"
        aria-modal="true"
        aria-label={labels.primaryNavigation}
        data-testid="navigation-drawer"
        tabIndex={-1}
        className="bs-pop bsp-sb"
        data-origin="start"
        style={{
          position: 'absolute',
          insetBlock: 0,
          insetInlineStart: 0,
          inlineSize: 'min(var(--bsp-rem-19), 88vw)',
          background: colorTokens.surface,
          borderStartEndRadius: radiusTokens['2xl'],
          borderEndEndRadius: radiusTokens['2xl'],
          boxShadow: shadowTokens.overlay,
          overflowY: 'auto',
          display: 'grid',
          alignContent: 'start',
        }}
      >
        <div className="bsp-sb-top">
          <div className="bsp-sb-logo">
            <RailLogo wordmark={wordmark} logo={logo} />
            <button
              type="button"
              className="bsp-ibtn bsp-sbt"
              aria-label={labels.closeNavigation}
              data-testid="close-navigation"
              onClick={closeDrawer}
            >
              <CloseIcon size={16} />
            </button>
          </div>
          {brandCard ? <div style={{ position: 'relative' }}>{brandCard}</div> : null}
        </div>
        <RailNav
          sections={sections}
          collapsed={false}
          label={labels.primaryNavigation}
          onNavigate={closeDrawer}
          scope="drawer"
        />
        <div className="bsp-sb-foot">{profile}</div>
      </div>
    </Backdrop>
  ) : null;

  const floating = (
    <>
      <div ref={fabHostRef} style={{ display: 'contents' }}>
        {fab}
      </div>
      {drawerElement}
    </>
  );

  /*
   * Published on every render, so the host always draws this page's rail and
   * floating parts as they are now (the drawer's state lives here). Rendering
   * the host does not render this shell again, so this cannot loop.
   */
  useLayoutEffect(() => {
    frameStore?.publish(owner, { ...railModel, floating });
  });

  return (
    <CustomerFrame
      rail={hosted ? null : railModel}
      collapse={collapse}
      contentLang={contentLang}
      after={hosted ? null : floating}
    >
      <div className="bs-panel bsp-main" data-fab={fab ? '' : undefined}>
        <header className="bs-topbar bsp-header">
          <div
            style={{
              display: 'flex',
              alignItems: 'flex-start',
              gap: spacingTokens.sm,
              minInlineSize: 0,
            }}
          >
            <button
              type="button"
              className="bs-drawer-trigger bsp-ibtn"
              aria-label={labels.openNavigation}
              aria-expanded={drawerOpen}
              aria-controls={drawerId}
              data-testid="open-navigation"
              onClick={() => setDrawerOpen(true)}
              style={{ display: 'none' }}
            >
              <MenuIcon size={20} />
            </button>
            <div className="bsp-header-title">
              {pageEyebrow ? (
                <span className="bsp-lbl" data-testid="page-eyebrow">
                  {pageEyebrow}
                </span>
              ) : null}
              <h1 className="bsp-h1" data-testid="heading" style={{ overflowWrap: 'anywhere' }}>
                {pageTitle}
              </h1>
              {pageDescription ? (
                <p className="bsp-sub" data-testid="description">
                  {pageDescription}
                </p>
              ) : null}
            </div>
          </div>
          <div className="bsp-actions">
            {pageMeta}
            {actions}
            {fab ? (
              <span ref={fabSlotRef} className="bsp-fab-slot" aria-hidden="true">
                {/* The button's own width, there before the page's code can measure it. */}
                <span className="bsp-fab-size" data-label={fabLabel} />
              </span>
            ) : null}
          </div>
        </header>
        <main id="main" className="bsp-scroll">
          {/* MO1: keyed by the path, so a page change enters and a re-render does not. */}
          <div key={pathname ?? ''} className="bs-page-flow bsp-page">
            {children}
          </div>
        </main>
      </div>
    </CustomerFrame>
  );
}

/**
 * B2 (performance, owner 2026-11-14) — A PAGE ON ITS WAY, SHOWN AT ONCE.
 *
 * When a link leads to another page, the frame (`CustomerFrameHost`) shows
 * this in the panel's place until the page arrives, so a click answers at
 * once instead of leaving the old page up. It is the panel's own geometry —
 * the header row, then cards — drawn as skeletons with the shared progress
 * line ("Loading…", with no clock: owner 2026-12-02), so nothing jumps when
 * the page comes. The rail stays as it is.
 */
export function CustomerPageLoading({ label }: { readonly label: string }) {
  return (
    <div
      className="bs-panel bsp-main bsp-loading-panel"
      aria-busy="true"
      data-testid="page-loading"
    >
      <header className="bs-topbar bsp-header">
        <div className="bsp-header-title">
          <Skeleton width="var(--bsp-rem-12)" height="var(--bsp-rem-1-75)" />
        </div>
      </header>
      <main className="bsp-scroll">
        <div className="bsp-page bsp-loading-page">
          <WorkingStatus label={label} testId="page-loading-status" />
          {[0, 1, 2].map((card) => (
            <section key={card} className="bsp-card bsp-loading-card">
              <SkeletonLines lines={3} />
            </section>
          ))}
        </div>
      </main>
    </div>
  );
}
