'use client';

import { Markdown } from './markdown';
import {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
} from 'react';
import {
  colorTokens,
  layoutTokens,
  radiusTokens,
  shadowTokens,
  spacingTokens,
  typographyTokens,
  zIndexTokens,
} from './tokens';
import { AlertIcon, CheckIcon, CloseIcon, PaperclipIcon, SendIcon, SparkIcon } from './icons';
import { Button, IconButton, TEXTAREA_CLASS } from './primitives';
import { Banner, Skeleton } from './feedback';
import { useOverlayBehaviour } from './overlays';
import { Avatar } from './media';
import type { CopilotSurface } from './copilot-types';
import { Backdrop } from './backdrop';

/**
 * The AI Copilot's VISUAL SHELL. No provider, no generation, no credits spent.
 *
 * THIS COMPONENT CANNOT TALK TO A MODEL, and that is deliberate rather than
 * unfinished. It renders a conversation, a prompt field, suggested actions, an
 * attachment area, the tool cards describing what a run would do and — the part
 * that matters — an approval region. Everything it displays is supplied by the
 * caller.
 *
 * THE APPROVAL RULE, which the real phase must not soften: CLAUDE.md §2.5 says
 * the Copilot may PROPOSE and PREVIEW a high-impact action but must never
 * execute one silently. So a proposed action renders as a description, a
 * before/after preview of exactly what would change, and an explicit
 * confirm/reject pair — and this shell offers no code path that performs
 * anything. When the AI phase wires a provider in, the confirmation is already
 * the only door.
 *
 * WHY IT IS CONTEXTUAL rather than a floating chat window: the Copilot is only
 * useful when it knows what the person is looking at. `CopilotContext` names the
 * surface (a calendar week, a selected post, the composer's draft, a design) and
 * the header states it, so a suggestion like "suggest a posting time" is
 * visibly about something rather than a generic prompt starter.
 *
 * In production navigation this stays behind the existing feature-flag and
 * entitlement mechanism until that phase; it appears here and in the isolated
 * design showcase for visual review only.
 */

export type CopilotState = 'idle' | 'streaming' | 'error' | 'insufficient-credits' | 'approval';

export interface CopilotMessage {
  readonly id: string;
  readonly author: 'user' | 'assistant';
  readonly text: string;
  /**
   * PR B (D-594) — the one continuous conversation also shows a day label
   * ("Yesterday", "Today") above each day's first message, and a "New topic"
   * divider where the person started one. Both are rows of the log, not
   * bubbles; `text` is their translated label. Absent means a message.
   */
  readonly kind?: 'message' | 'day' | 'topic_break';
  /**
   * A line ABOVE the answer, never inside it — "Worked on: …" (owner,
   * 2026-11-14). Plain text.
   */
  readonly note?: string | undefined;
  /** The answer is still arriving: its Markdown renders without flicker. */
  readonly streaming?: boolean;
}

/** A suggested action chip. The id is stable; the label is a translated string. */
export interface CopilotSuggestion {
  readonly id: string;
  readonly label: string;
  readonly icon?: ReactNode;
}

/**
 * A TOOL CARD: what the assistant did, or would do, expressed as an operation
 * rather than as prose in a chat bubble.
 */
export interface CopilotToolRun {
  readonly id: string;
  readonly title: string;
  readonly detail: string;
  readonly status: 'running' | 'done' | 'failed';
}

/** One field a proposed action would change, shown before it is applied. */
export interface CopilotChangePreview {
  readonly label: string;
  readonly before?: string | undefined;
  readonly after: string;
}

export interface CopilotProposedAction {
  readonly id: string;
  readonly title: string;
  readonly description: string;
  /** Marked when the action would change tenant state — always confirmable. */
  readonly mutating: boolean;
  /** Exactly what would change. Rendered before the confirm/reject pair. */
  readonly preview?: readonly CopilotChangePreview[];
}

/**
 * The credit indication.
 *
 * OPTIONAL ON PURPOSE. §2.2 forbids inventing allowances, so a surface that
 * cannot read a real balance passes nothing and no number is shown, rather than
 * a plausible-looking placeholder.
 */
export interface CopilotCredits {
  readonly label: string;
  readonly value: string;
}

export interface CopilotContext {
  readonly surface: CopilotSurface;
  /** What the Copilot is currently attached to, e.g. a post title or a week. */
  readonly subject: string;
}

export interface CopilotLabels {
  readonly title: string;
  readonly subtitle: string;
  readonly open: string;
  readonly close: string;
  readonly promptLabel: string;
  readonly promptPlaceholder: string;
  readonly send: string;
  readonly attach: string;
  readonly attachmentsLabel: string;
  readonly suggestionsLabel: string;
  readonly conversationLabel: string;
  readonly streaming: string;
  /** PR 2 (D-598) — the button back to the newest message, when scrolled up. */
  readonly newMessage?: string;
  readonly errorTitle: string;
  readonly errorBody: string;
  readonly insufficientCreditsTitle: string;
  readonly insufficientCreditsBody: string;
  readonly approvalTitle: string;
  readonly approvalBody: string;
  readonly approve: string;
  readonly reject: string;
  readonly mutatingWarning: string;
  readonly disabledNotice: string;
  /** Names the surface the Copilot is attached to, e.g. "Content calendar". */
  readonly surfaceNames: Record<CopilotSurface, string>;
  readonly contextLabel: string;
  readonly toolsLabel: string;
  readonly previewTitle: string;
  readonly beforeLabel: string;
  readonly afterLabel: string;
  readonly assistantName: string;
  readonly userName: string;
}

/* ------------------------------------------------------------------ */
/* Message bubbles                                                     */
/* ------------------------------------------------------------------ */

/**
 * Author distinction WITHOUT an outline.
 *
 * The assistant speaks from a lavender surface aligned to the start with a
 * brand avatar; the person speaks from a neutral surface aligned to the end.
 * Side, fill and avatar carry the distinction together, so it survives both a
 * greyscale render and 1.4.1 (colour is never the only signal).
 */
function bubbleStyle(author: CopilotMessage['author']): CSSProperties {
  const assistant = author === 'assistant';
  return {
    maxInlineSize: '100%',
    padding: spacingTokens.sm,
    paddingInline: spacingTokens.md,
    borderRadius: radiusTokens.lg,
    borderStartStartRadius: assistant ? radiusTokens.xs : radiusTokens.lg,
    borderStartEndRadius: assistant ? radiusTokens.lg : radiusTokens.xs,
    background: assistant ? colorTokens.surfaceLavender : colorTokens.surfaceMuted,
    color: colorTokens.textPrimary,
    ...typographyTokens.bodySm,
    overflowWrap: 'anywhere',
  };
}

function MessageRow({
  message,
  labels,
}: {
  readonly message: CopilotMessage;
  readonly labels: CopilotLabels;
}) {
  // PR B — a day label or a "New topic" divider: a row of the log, styled by
  // class (packages/ui/src/prototype.css), never a bubble.
  if (message.kind === 'day') {
    return (
      <div className="bs-cpb-day" data-testid="copilot-day">
        {message.text}
      </div>
    );
  }
  if (message.kind === 'topic_break') {
    return (
      <div className="bs-cpb-topic" role="separator" data-testid="copilot-topic-break">
        <span>{message.text}</span>
      </div>
    );
  }
  const assistant = message.author === 'assistant';
  return (
    <div
      data-testid={`copilot-message-${message.author}`}
      className="bs-cpb-msg"
      style={{
        display: 'grid',
        gridTemplateColumns: 'auto minmax(0, 1fr)',
        gap: spacingTokens.sm,
        justifyItems: 'start',
        justifyContent: assistant ? 'start' : 'end',
        maxInlineSize: '92%',
        justifySelf: assistant ? 'start' : 'end',
        direction: assistant ? undefined : 'inherit',
      }}
    >
      {assistant ? (
        <span
          aria-hidden="true"
          className="bs-cpb-av"
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            justifyContent: 'center',
            inlineSize: 'var(--bsp-rem-1-75)',
            blockSize: 'var(--bsp-rem-1-75)',
            borderRadius: radiusTokens.full,
            background: colorTokens.brandPurple,
            color: colorTokens.brandPurpleInk,
            flexShrink: 0,
          }}
        >
          <SparkIcon size={14} />
        </span>
      ) : (
        <span aria-hidden="true" className="bs-cpb-av" style={{ gridColumn: 1, flexShrink: 0 }}>
          <Avatar initials={labels.userName.slice(0, 2)} size="var(--bsp-rem-1-75)" seed={3} />
        </span>
      )}
      <div style={{ display: 'grid', gap: spacingTokens['3xs'], minInlineSize: 0 }}>
        <span
          className="bs-cpb-who"
          style={{ ...typographyTokens.caption, color: colorTokens.textSecondary }}
        >
          {assistant ? labels.assistantName : labels.userName}
        </span>
        {/* PR U — the text decides its own direction: Arabic in an English UI
            reads right to left (and its "؟" lands at the end), and the reverse. */}
        {message.note ? (
          <span className="bs-cpb-note" dir="auto" data-testid="copilot-worked-on">
            {message.note}
          </span>
        ) : null}
        <div className="bs-cpb-bubble" dir="auto" style={bubbleStyle(message.author)}>
          {/* An answer is safe Markdown (elements only, never HTML); what the
              person typed is shown exactly as typed, line breaks kept. */}
          {assistant ? (
            <Markdown text={message.text} streaming={message.streaming === true} />
          ) : (
            <span className="bs-cpb-plain">{message.text}</span>
          )}
        </div>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Tool cards                                                          */
/* ------------------------------------------------------------------ */

function toolStatusVisual(status: CopilotToolRun['status']): {
  readonly icon: ReactNode;
  readonly color: string;
  readonly tint: string;
} {
  if (status === 'failed') {
    return {
      icon: <AlertIcon size={14} />,
      color: colorTokens.danger,
      tint: colorTokens.dangerTint,
    };
  }
  if (status === 'running') {
    return {
      icon: <SparkIcon size={14} />,
      color: colorTokens.brandPurple,
      tint: colorTokens.brandPurpleTint,
    };
  }
  return {
    icon: <CheckIcon size={14} />,
    color: colorTokens.success,
    tint: colorTokens.successTint,
  };
}

function ToolCard({ run }: { readonly run: CopilotToolRun }) {
  const visual = toolStatusVisual(run.status);
  return (
    <div
      data-testid="copilot-tool-card"
      dir="auto"
      data-status={run.status}
      style={{
        display: 'grid',
        gridTemplateColumns: 'auto minmax(0, 1fr)',
        gap: spacingTokens.sm,
        alignItems: 'start',
        padding: spacingTokens.sm,
        paddingInline: spacingTokens.md,
        borderRadius: radiusTokens.lg,
        background: colorTokens.surfaceSoft,
        boxShadow: shadowTokens.card,
      }}
    >
      <span
        aria-hidden="true"
        style={{
          display: 'inline-flex',
          alignItems: 'center',
          justifyContent: 'center',
          inlineSize: 'var(--bsp-rem-1-75)',
          blockSize: 'var(--bsp-rem-1-75)',
          borderRadius: radiusTokens.md,
          background: visual.tint,
          color: visual.color,
        }}
      >
        {visual.icon}
      </span>
      <span style={{ display: 'grid', gap: spacingTokens['3xs'], minInlineSize: 0 }}>
        <span style={{ ...typographyTokens.label, color: colorTokens.textPrimary }}>
          {run.title}
        </span>
        <span style={{ ...typographyTokens.caption, color: colorTokens.textSecondary }}>
          {run.detail}
        </span>
      </span>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Change preview                                                      */
/* ------------------------------------------------------------------ */

/**
 * The PREVIEW of a proposed change.
 *
 * A person approving an action needs to see the actual text that would replace
 * the actual text they have, not a summary of it. Before is struck through in
 * a muted surface, after is on the brand tint — and both are labelled in words,
 * because strike-through alone is a visual-only signal.
 */
function ChangePreview({
  changes,
  labels,
}: {
  readonly changes: readonly CopilotChangePreview[];
  readonly labels: CopilotLabels;
}) {
  return (
    <div data-testid="copilot-change-preview" style={{ display: 'grid', gap: spacingTokens.sm }}>
      <span style={{ ...typographyTokens.caption, color: colorTokens.textSecondary }}>
        {labels.previewTitle}
      </span>
      {changes.map((change) => (
        <div key={change.label} style={{ display: 'grid', gap: spacingTokens['3xs'] }}>
          <span style={{ ...typographyTokens.label, color: colorTokens.textPrimary }}>
            {change.label}
          </span>
          {change.before === undefined ? null : (
            <span
              style={{
                ...typographyTokens.bodySm,
                color: colorTokens.textMuted,
                background: colorTokens.surfaceMuted,
                borderRadius: radiusTokens.md,
                padding: spacingTokens.xs,
                paddingInline: spacingTokens.sm,
                overflowWrap: 'anywhere',
              }}
            >
              <span style={{ ...typographyTokens.caption, display: 'block' }}>
                {labels.beforeLabel}
              </span>
              <s>{change.before}</s>
            </span>
          )}
          <span
            style={{
              ...typographyTokens.bodySm,
              color: colorTokens.textPrimary,
              background: colorTokens.brandPurpleTint,
              borderRadius: radiusTokens.md,
              padding: spacingTokens.xs,
              paddingInline: spacingTokens.sm,
              overflowWrap: 'anywhere',
            }}
          >
            <span
              style={{
                ...typographyTokens.caption,
                display: 'block',
                color: colorTokens.brandPurplePressed,
              }}
            >
              {labels.afterLabel}
            </span>
            {change.after}
          </span>
        </div>
      ))}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Body                                                                */
/* ------------------------------------------------------------------ */

/** The panel's inner content. Shared by the desktop aside and the mobile sheet. */
/**
 * COPILOT CHAT ONLY (owner, 2026-12-02) — THE MESSAGE BOX GROWS WITH WHAT IS
 * TYPED. One line to start, up to five, then it scrolls; no bar until then
 * (`data-overflow`), no resize handle. The height is handed to the stylesheet
 * as `--bs-cpb-grow`, because the panel's rule pins `block-size` with
 * `!important`.
 */
const COMPOSER_MAX_LINES = 5;

function useGrowingComposer(value: string | undefined) {
  const ref = useRef<HTMLTextAreaElement | null>(null);
  const grow = useCallback(() => {
    const box = ref.current;
    if (!box) return;
    const style = getComputedStyle(box);
    const px = (name: string) => Number.parseFloat(style.getPropertyValue(name)) || 0;
    const line = px('line-height') || px('font-size') * 1.4;
    const edges = px('border-block-start-width') + px('border-block-end-width');
    const padding = px('padding-block-start') + px('padding-block-end');
    const most = Math.ceil(line * COMPOSER_MAX_LINES + padding + edges);
    // Its natural height: measured with no height of its own.
    box.style.setProperty('--bs-cpb-grow', '0px');
    const wanted = Math.ceil(box.scrollHeight + edges);
    box.style.setProperty('--bs-cpb-grow', `${Math.min(wanted, most)}px`);
    box.toggleAttribute('data-overflow', wanted > most);
  }, []);
  useLayoutEffect(grow, [grow, value]);
  useEffect(() => {
    const box = ref.current;
    if (!box || typeof ResizeObserver === 'undefined') return undefined;
    // A narrower box wraps sooner: measure again when its width changes.
    let width = box.clientWidth;
    const observer = new ResizeObserver(() => {
      if (box.clientWidth === width) return;
      width = box.clientWidth;
      grow();
    });
    observer.observe(box);
    return () => observer.disconnect();
  }, [grow]);
  return ref;
}

/**
 * COPILOT CHAT ONLY (owner, 2026-12-02) — THE SUGGESTION CHIPS IN ONE ROW,
 * scrolled sideways with no visible bar, fading at an edge that has more
 * behind it (`data-fade`: start, end or both; in Arabic the start is on the
 * right). A mouse wheel scrolls the row sideways, since there is no bar to drag.
 */
function useChipRow(count: number) {
  const ref = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    const row = ref.current;
    if (!row) return undefined;
    const update = () => {
      const room = row.scrollWidth - row.clientWidth;
      // In right-to-left, `scrollLeft` runs from 0 down to -room.
      const along = Math.abs(row.scrollLeft);
      const before = room > 1 && along > 1;
      const after = room > 1 && along < room - 1;
      const fade = before && after ? 'both' : before ? 'start' : after ? 'end' : null;
      if (fade) row.setAttribute('data-fade', fade);
      else row.removeAttribute('data-fade');
    };
    const onWheel = (event: WheelEvent) => {
      if (row.scrollWidth <= row.clientWidth) return;
      if (Math.abs(event.deltaY) <= Math.abs(event.deltaX)) return;
      event.preventDefault();
      const rtl = getComputedStyle(row).direction === 'rtl';
      row.scrollBy({ left: rtl ? -event.deltaY : event.deltaY });
    };
    update();
    row.addEventListener('scroll', update, { passive: true });
    row.addEventListener('wheel', onWheel, { passive: false });
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(update);
    observer?.observe(row);
    return () => {
      row.removeEventListener('scroll', update);
      row.removeEventListener('wheel', onWheel);
      observer?.disconnect();
    };
  }, [count]);
  return ref;
}

export function CopilotBody({
  labels,
  state,
  messages,
  suggestions = [],
  onSuggestion,
  attachments = [],
  tools = [],
  context,
  credits,
  proposedAction,
  onApprove,
  onReject,
  disabled = false,
  composer,
  extra,
  waiting,
}: {
  readonly labels: CopilotLabels;
  readonly state: CopilotState;
  readonly messages: readonly CopilotMessage[];
  readonly suggestions?: readonly CopilotSuggestion[];
  /** What a suggestion chip does when pressed; without it the chips are labels only. */
  readonly onSuggestion?: ((id: string) => void) | undefined;
  readonly attachments?: readonly string[];
  readonly tools?: readonly CopilotToolRun[];
  readonly context?: CopilotContext | undefined;
  /** Omitted where no real balance can be read. Nothing is invented. */
  readonly credits?: CopilotCredits | undefined;
  readonly proposedAction?: CopilotProposedAction | undefined;
  readonly onApprove?: (() => void) | undefined;
  readonly onReject?: (() => void) | undefined;
  /** True until a real provider exists: the composer is inert and says so. */
  readonly disabled?: boolean;
  /**
   * THE LIVE COMPOSER (Phase 6 final acceptance, D-304). When the caller owns
   * the request, this field IS the one place to type it — controlled, sent by
   * the send button or Enter — instead of a second, inert field under a first
   * one. No attach control is drawn: nothing can be attached yet, and a
   * control that does nothing is worse than none.
   */
  readonly composer?:
    | {
        readonly value: string;
        readonly onChange: (value: string) => void;
        readonly onSubmit: () => void;
        readonly busy?: boolean | undefined;
        readonly maxLength?: number | undefined;
        readonly inputTestId?: string | undefined;
        readonly submitTestId?: string | undefined;
        /**
         * PR B (D-594) — THE ONE CHAT COMPOSER, page and panel alike: attach
         * (a file is offered as a card in the conversation, nothing stored
         * before Add), the message's price beside Send, Stop while a turn is
         * under way, and the retention line under it.
         */
        readonly attach?:
          { readonly label: string; readonly onFile: (file: File) => void } | undefined;
        readonly price?: string | null | undefined;
        readonly onStop?: (() => void) | undefined;
        readonly stopLabel?: string | undefined;
        readonly note?: ReactNode;
      }
    | undefined;
  /**
   * PR B — EVERY CARD IS A MESSAGE. Plans, answers' sources, notices and the
   * file card render inside the conversation, after its messages and above
   * the composer — never outside it.
   */
  readonly extra?: ReactNode;
  /** PR B — what the conversation shows while a turn runs (#112's waiting state). */
  readonly waiting?: ReactNode;
}) {
  const promptId = useId();
  const live = composer !== undefined;
  const log = useStickToBottom(messages);
  const promptRef = useGrowingComposer(composer?.value);
  const chipRow = useChipRow(suggestions.length);

  return (
    <div
      className="bs-cpb"
      style={{
        display: 'grid',
        gridTemplateRows: context ? 'auto 1fr auto' : '1fr auto',
        minBlockSize: 0,
        blockSize: '100%',
        background: colorTokens.surface,
      }}
    >
      {/*
        THE CONTEXT STRIP. The Copilot states what it is attached to, so its
        suggestions read as being about something rather than as prompt starters.
      */}
      {context ? (
        <div
          data-testid="copilot-context"
          className="bs-cpb-ctx"
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: spacingTokens.xs,
            flexWrap: 'wrap',
            padding: spacingTokens.sm,
            paddingInline: spacingTokens.md,
            background: colorTokens.surfaceLavender,
          }}
        >
          <span style={{ ...typographyTokens.caption, color: colorTokens.textSecondary }}>
            {labels.contextLabel}
          </span>
          <span
            style={{
              ...typographyTokens.caption,
              fontWeight: 600,
              color: colorTokens.brandPurplePressed,
              background: colorTokens.surface,
              borderRadius: radiusTokens.full,
              paddingInline: spacingTokens.sm,
              paddingBlock: spacingTokens['3xs'],
            }}
          >
            {labels.surfaceNames[context.surface]}
          </span>
          <span
            style={{
              ...typographyTokens.caption,
              color: colorTokens.textPrimary,
              minInlineSize: 0,
              overflow: 'hidden',
              textOverflow: 'ellipsis',
              whiteSpace: 'nowrap',
            }}
          >
            {context.subject}
          </span>
          {credits ? (
            <span
              data-testid="copilot-credits"
              style={{
                marginInlineStart: 'auto',
                ...typographyTokens.caption,
                color: colorTokens.textSecondary,
              }}
            >
              {credits.label}{' '}
              <strong style={{ color: colorTokens.textPrimary }}>{credits.value}</strong>
            </span>
          ) : null}
        </div>
      ) : null}

      <div
        data-testid="copilot-conversation"
        role="log"
        aria-label={labels.conversationLabel}
        aria-live="polite"
        // A region that scrolls with a mouse must also scroll with a keyboard,
        // or its content is unreachable without a pointer (WCAG 2.1.1). axe
        // flags this as `scrollable-region-focusable`, and it did.
        tabIndex={0}
        className="bs-cpb-log"
        ref={log.ref}
        onScroll={log.onScroll}
        style={{
          overflowY: 'auto',
          padding: spacingTokens.md,
          display: 'grid',
          gap: spacingTokens.md,
          alignContent: 'start',
        }}
      >
        {messages.map((message) => (
          <MessageRow key={message.id} message={message} labels={labels} />
        ))}

        {extra}

        {tools.length > 0 ? (
          <section
            aria-label={labels.toolsLabel}
            data-testid="copilot-tools"
            style={{ display: 'grid', gap: spacingTokens.xs }}
          >
            {tools.map((run) => (
              <ToolCard key={run.id} run={run} />
            ))}
          </section>
        ) : null}

        {state === 'streaming' && waiting ? (
          <div data-testid="copilot-streaming" className="bs-cpb-waiting">
            {waiting}
          </div>
        ) : null}

        {state === 'streaming' && !waiting ? (
          <div
            data-testid="copilot-streaming"
            dir="auto"
            className="bs-cpb-bubble"
            style={{ ...bubbleStyle('assistant'), display: 'grid', gap: spacingTokens.xs }}
          >
            <span
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: spacingTokens.xs,
                ...typographyTokens.caption,
                color: colorTokens.brandPurplePressed,
                fontWeight: 600,
              }}
            >
              <span className="bs-pulse" aria-hidden="true" style={{ display: 'inline-flex' }}>
                <SparkIcon size={14} />
              </span>
              {labels.streaming}
            </span>
            <Skeleton width="100%" />
            <Skeleton width="70%" />
          </div>
        ) : null}

        {state === 'error' ? (
          <div data-testid="copilot-error" dir="auto">
            <Banner tone="error" testId="copilot-error-banner">
              <strong>{labels.errorTitle}</strong>
              <span style={{ display: 'block' }}>{labels.errorBody}</span>
            </Banner>
          </div>
        ) : null}

        {state === 'insufficient-credits' ? (
          <div data-testid="copilot-insufficient-credits">
            <Banner tone="warning" testId="copilot-credits-banner">
              <strong>{labels.insufficientCreditsTitle}</strong>
              <span style={{ display: 'block' }}>{labels.insufficientCreditsBody}</span>
            </Banner>
          </div>
        ) : null}

        {/*
          THE APPROVAL REGION. A proposed action is described, PREVIEWED and
          then GATED. There is no "apply" that runs without this, and a mutating
          action additionally states, in words, that it will change data.
        */}
        {proposedAction ? (
          <section
            data-testid="copilot-approval"
            dir="auto"
            aria-label={labels.approvalTitle}
            style={{
              borderRadius: radiusTokens.xl,
              background: colorTokens.surface,
              boxShadow: shadowTokens.raised,
              padding: spacingTokens.md,
              display: 'grid',
              gap: spacingTokens.sm,
            }}
          >
            <span
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: spacingTokens.xs,
                ...typographyTokens.caption,
                fontWeight: 600,
                color: colorTokens.brandPurplePressed,
              }}
            >
              <SparkIcon size={14} />
              {labels.approvalTitle}
            </span>
            <span style={{ ...typographyTokens.label, color: colorTokens.textPrimary }}>
              {proposedAction.title}
            </span>
            <span style={{ ...typographyTokens.bodySm, color: colorTokens.textSecondary }}>
              {proposedAction.description}
            </span>

            {proposedAction.preview && proposedAction.preview.length > 0 ? (
              <ChangePreview changes={proposedAction.preview} labels={labels} />
            ) : null}

            {proposedAction.mutating ? (
              <span
                data-testid="copilot-mutating-warning"
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: spacingTokens.xs,
                  ...typographyTokens.caption,
                  color: colorTokens.warning,
                  background: colorTokens.warningTint,
                  borderRadius: radiusTokens.md,
                  padding: spacingTokens.xs,
                  paddingInline: spacingTokens.sm,
                  fontWeight: 600,
                }}
              >
                <AlertIcon size={14} />
                {labels.mutatingWarning}
              </span>
            ) : null}
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: spacingTokens.sm }}>
              {/*
                Cancel is drawn here only when the screen has no Cancel of its
                own: the dashboard's plan card carries the one Cancel (owner
                decision, 2026-11-11), so it does not pass `onReject`.
              */}
              {onReject ? (
                <Button variant="neutral" size="sm" onClick={onReject} data-testid="copilot-reject">
                  {labels.reject}
                </Button>
              ) : null}
              <Button variant="primary" size="sm" onClick={onApprove} data-testid="copilot-approve">
                {labels.approve}
              </Button>
            </div>
          </section>
        ) : null}
        {log.unseen ? (
          <button
            type="button"
            className="bs-cpb-newer"
            data-testid="copilot-new-message"
            onClick={log.toBottom}
          >
            {labels.newMessage ?? '↓'}
          </button>
        ) : null}
      </div>

      <div
        className="bs-cpb-foot"
        style={{
          padding: spacingTokens.md,
          display: 'grid',
          gap: spacingTokens.sm,
          background: colorTokens.surfaceSoft,
        }}
      >
        {suggestions.length > 0 ? (
          <div
            role="group"
            aria-label={labels.suggestionsLabel}
            data-testid="copilot-suggestions"
            className="bs-cpb-chips"
            ref={chipRow}
            // It scrolls sideways with no bar: the keyboard must reach it even
            // while its chips are disabled (WCAG 2.1.1, axe
            // `scrollable-region-focusable`), as the conversation does.
            tabIndex={0}
          >
            {suggestions.map((suggestion) => (
              <button
                key={suggestion.id}
                type="button"
                disabled={disabled}
                onClick={onSuggestion ? () => onSuggestion(suggestion.id) : undefined}
                data-testid={`copilot-suggestion-${suggestion.id}`}
                dir="auto"
                className="bs-pressable bs-cpb-chip"
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: spacingTokens.xs,
                  minBlockSize: layoutTokens.controlHeightSm,
                  paddingInline: spacingTokens.sm,
                  borderRadius: radiusTokens.full,
                  border: 'none',
                  background: colorTokens.surfaceLavender,
                  color: disabled ? colorTokens.textMuted : colorTokens.brandPurplePressed,
                  ...typographyTokens.caption,
                  fontWeight: 600,
                  cursor: disabled ? 'not-allowed' : 'pointer',
                }}
              >
                {suggestion.icon ? (
                  <span aria-hidden="true" style={{ display: 'inline-flex' }}>
                    {suggestion.icon}
                  </span>
                ) : null}
                {suggestion.label}
              </button>
            ))}
          </div>
        ) : null}

        {attachments.length > 0 ? (
          <ul
            aria-label={labels.attachmentsLabel}
            data-testid="copilot-attachments"
            style={{
              listStyle: 'none',
              margin: 0,
              padding: 0,
              display: 'flex',
              flexWrap: 'wrap',
              gap: spacingTokens.xs,
            }}
          >
            {attachments.map((attachment) => (
              <li
                key={attachment}
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: spacingTokens.xs,
                  paddingInline: spacingTokens.sm,
                  paddingBlock: spacingTokens['3xs'],
                  borderRadius: radiusTokens.full,
                  background: colorTokens.surface,
                  ...typographyTokens.caption,
                  color: colorTokens.textSecondary,
                }}
              >
                <PaperclipIcon size={14} />
                {attachment}
              </li>
            ))}
          </ul>
        ) : null}

        <label
          htmlFor={promptId}
          className="bs-cpb-label"
          style={{ ...typographyTokens.label, color: colorTokens.textPrimary }}
        >
          {labels.promptLabel}
        </label>
        <div
          className="bs-cpb-compose"
          style={{
            display: 'grid',
            gap: spacingTokens.xs,
            borderRadius: radiusTokens.lg,
            background: colorTokens.surface,
            padding: spacingTokens.xs,
            boxShadow: shadowTokens.card,
          }}
        >
          <textarea
            id={promptId}
            data-testid={composer?.inputTestId ?? 'copilot-prompt'}
            dir="auto"
            rows={1}
            ref={promptRef}
            disabled={live ? false : disabled}
            placeholder={labels.promptPlaceholder}
            aria-describedby={!live && disabled ? `${promptId}-notice` : undefined}
            className={TEXTAREA_CLASS}
            {...(composer
              ? {
                  value: composer.value,
                  maxLength: composer.maxLength,
                  onChange: (event: React.ChangeEvent<HTMLTextAreaElement>) =>
                    composer.onChange(event.target.value),
                  onKeyDown: (event: React.KeyboardEvent<HTMLTextAreaElement>) => {
                    // Enter sends; Shift+Enter is a new line.
                    if (event.key === 'Enter' && !event.shiftKey) {
                      event.preventDefault();
                      composer.onSubmit();
                    }
                  },
                }
              : {})}
            style={{
              background: 'transparent',
              boxShadow: 'none',
              color: !live && disabled ? colorTokens.textMuted : colorTokens.textPrimary,
            }}
          />
          <div
            className="bs-cpb-send"
            style={{
              display: 'flex',
              gap: spacingTokens.xs,
              alignItems: 'center',
              justifyContent: 'flex-end',
            }}
          >
            {live ? null : (
              <IconButton
                label={labels.attach}
                variant="ghost"
                size="sm"
                circular
                disabled={disabled}
                icon={<PaperclipIcon size={16} />}
              />
            )}
            {composer?.attach ? (
              <label
                className="bs-cpb-attach"
                title={composer.attach.label}
                data-testid="copilot-attach"
              >
                <PaperclipIcon size={16} />
                <input
                  type="file"
                  className="bs-cpb-file"
                  aria-label={composer.attach.label}
                  data-testid="copilot-attach-input"
                  onChange={(event) => {
                    const file = event.target.files?.[0];
                    if (file) composer.attach?.onFile(file);
                    event.target.value = '';
                  }}
                />
              </label>
            ) : null}
            {composer?.price ? (
              <span className="bs-cpb-price" data-testid="copilot-message-price">
                {composer.price}
              </span>
            ) : null}
            {composer?.busy && composer.onStop ? (
              <Button
                variant="neutral"
                size="sm"
                onClick={composer.onStop}
                data-testid="copilot-stop"
              >
                {composer.stopLabel}
              </Button>
            ) : (
              <Button
                variant="primary"
                size="sm"
                disabled={
                  composer ? composer.busy === true || composer.value.trim().length === 0 : disabled
                }
                icon={<SendIcon size={16} />}
                data-testid={composer?.submitTestId ?? 'copilot-send'}
                {...(composer ? { onClick: () => composer.onSubmit() } : {})}
              >
                <span className="bs-cpb-sendl">{labels.send}</span>
              </Button>
            )}
          </div>
        </div>
        {composer?.note ? <div className="bs-cpb-note">{composer.note}</div> : null}
        {/*
          The composer is INERT and says why. A prompt box that looks live but
          does nothing is precisely the "button that claims an unsupported
          action" this phase must not ship.
        */}
        {!live && disabled ? (
          <p
            id={`${promptId}-notice`}
            data-testid="copilot-disabled-notice"
            style={{ margin: 0, ...typographyTokens.caption, color: colorTokens.textSecondary }}
          >
            {labels.disabledNotice}
          </p>
        ) : null}
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Panel                                                               */
/* ------------------------------------------------------------------ */

/**
 * The Copilot's header. Premium, and the ONE place the soft purple glow the
 * brief permits outside the hero is used.
 */
export function CopilotHeader({
  labels,
  onClose,
}: {
  readonly labels: CopilotLabels;
  readonly onClose?: (() => void) | undefined;
}) {
  return (
    <header
      data-testid="copilot-header"
      style={{
        display: 'flex',
        alignItems: 'center',
        gap: spacingTokens.sm,
        padding: spacingTokens.md,
        background: `radial-gradient(120% 140% at 100% 0%, ${colorTokens.surfaceLavenderStrong} 0%, ${colorTokens.surface} 70%)`,
      }}
    >
      <span
        aria-hidden="true"
        style={{
          display: 'inline-flex',
          alignItems: 'center',
          justifyContent: 'center',
          inlineSize: 'var(--bsp-rem-2-25)',
          blockSize: 'var(--bsp-rem-2-25)',
          borderRadius: radiusTokens.lg,
          background: colorTokens.brandPurple,
          color: colorTokens.brandPurpleInk,
          boxShadow: shadowTokens.brandGlow,
        }}
      >
        <SparkIcon size={18} />
      </span>
      <span style={{ display: 'grid', minInlineSize: 0 }}>
        <span style={{ ...typographyTokens.h3, color: colorTokens.textPrimary }}>
          {labels.title}
        </span>
        <span style={{ ...typographyTokens.caption, color: colorTokens.textSecondary }}>
          {labels.subtitle}
        </span>
      </span>
      {onClose ? (
        <span style={{ marginInlineStart: 'auto' }}>
          <IconButton
            label={labels.close}
            variant="ghost"
            circular
            onClick={onClose}
            icon={<CloseIcon size={18} />}
            data-testid="copilot-close"
          />
        </span>
      ) : null}
    </header>
  );
}

/**
 * The Copilot as a docked panel on desktop and a full-height sheet on mobile.
 *
 * ONE COMPONENT, two presentations, driven by the same CSS breakpoint the shell
 * uses — so the panel cannot end up docked on a phone. The mobile sheet is a
 * real modal: focus trapped, Escape closes, focus restored to the trigger.
 */
export function CopilotPanel({
  open,
  onClose,
  labels,
  children,
  testId,
}: {
  readonly open: boolean;
  readonly onClose: () => void;
  readonly labels: CopilotLabels;
  readonly children: ReactNode;
  readonly testId?: string | undefined;
}) {
  const panelRef = useRef<HTMLDivElement | null>(null);
  // Only the mobile sheet traps focus. On desktop the panel sits beside the
  // page and must NOT trap: it is a region, not a modal.
  const [isSheet, setIsSheet] = useState(false);

  const measure = useCallback((node: HTMLDivElement | null) => {
    panelRef.current = node;
    if (node) setIsSheet(window.matchMedia('(max-width: 767px)').matches);
  }, []);

  useOverlayBehaviour({ open: open && isSheet, onClose, containerRef: panelRef });

  if (!open) return null;

  return (
    <>
      <Backdrop
        layer="overlay"
        className="bs-copilot-scrim"
        testId="copilot-scrim"
        onDismiss={onClose}
      />
      <aside
        ref={measure}
        // MO7: enters from its bottom end corner (340 ms).
        className="bs-copilot-panel bs-copilot-in"
        role={isSheet ? 'dialog' : 'complementary'}
        aria-modal={isSheet ? true : undefined}
        aria-label={labels.title}
        data-testid={testId ?? 'copilot-panel'}
        tabIndex={-1}
        style={{
          position: 'fixed',
          insetBlock: 0,
          insetInlineEnd: 0,
          zIndex: zIndexTokens.dialog,
          inlineSize: `min(${layoutTokens.copilotPanelWidth}, 100vw)`,
          display: 'grid',
          gridTemplateRows: 'auto 1fr',
          background: colorTokens.surface,
          boxShadow: shadowTokens.overlay,
        }}
      >
        <CopilotHeader labels={labels} onClose={onClose} />
        <div style={{ minBlockSize: 0 }}>{children}</div>
      </aside>
    </>
  );
}

/**
 * THE GLOBAL COPILOT DRAWER (Phase 6 final, D-277 §37).
 *
 * The Copilot opened from the top bar, over whatever screen the person is on,
 * so the conversation can start from where they are rather than on a page of
 * its own. THE DEMO'S `.side-drawer`, token for token — the same floating,
 * inset, rounded panel `PostDetailDrawer` transcribes (430px, 22px padding,
 * the drawer surface and shadow) — with the Copilot's own header on top. No
 * new geometry: the 300px `CopilotPanel` stays the composer's docked column.
 *
 * A MODAL DIALOG: focus moves in, is trapped, Escape closes it from anywhere
 * inside and focus returns to the top-bar control that opened it — the same
 * `useOverlayBehaviour` every other overlay uses.
 */
export function CopilotDrawer({
  open,
  onClose,
  labels,
  children,
  testId = 'copilot-drawer',
}: {
  readonly open: boolean;
  readonly onClose: () => void;
  readonly labels: CopilotLabels;
  readonly children: ReactNode;
  readonly testId?: string | undefined;
}) {
  const panelRef = useRef<HTMLDivElement | null>(null);
  useOverlayBehaviour({ open, onClose, containerRef: panelRef });
  if (!open) return null;
  return (
    <Backdrop layer="drawer" testId={`${testId}-scrim`} onDismiss={onClose}>
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-label={labels.title}
        data-testid={testId}
        tabIndex={-1}
        // MO7: enters from its bottom end corner (340 ms).
        className="bs-copilot-in"
        style={{
          position: 'fixed',
          insetBlock: layoutTokens.shellInset,
          insetInlineEnd: layoutTokens.shellInset,
          inlineSize: `min(${layoutTokens.drawerWidth}, calc(100vw - ${layoutTokens.shellInset} * 2))`,
          zIndex: zIndexTokens.overlay,
          overflowY: 'auto',
          background: colorTokens.drawerAlpha,
          backdropFilter: 'blur(24px)',
          borderRadius: radiusTokens['3xl'],
          boxShadow: shadowTokens.drawer,
          display: 'grid',
          gridTemplateRows: 'auto 1fr',
          alignContent: 'start',
        }}
      >
        <CopilotHeader labels={labels} onClose={onClose} />
        <div style={{ minBlockSize: 0, padding: '0 var(--bsp-rem-1-375) var(--bsp-rem-1-375)' }}>
          {children}
        </div>
      </div>
    </Backdrop>
  );
}

/** The launcher. Hidden in production navigation until the AI phase ships. */
export function CopilotLauncher({
  label,
  onOpen,
  expanded,
}: {
  readonly label: string;
  readonly onOpen: () => void;
  readonly expanded: boolean;
}) {
  return (
    <button
      type="button"
      onClick={onOpen}
      aria-expanded={expanded}
      data-testid="copilot-launcher"
      className="bs-pressable"
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        gap: spacingTokens.xs,
        minBlockSize: layoutTokens.controlHeightSm,
        paddingInline: spacingTokens.md,
        borderRadius: radiusTokens.full,
        border: 'none',
        background: colorTokens.brandPurpleTint,
        color: colorTokens.brandPurplePressed,
        ...typographyTokens.label,
        cursor: 'pointer',
      }}
    >
      <span style={{ display: 'inline-flex' }} aria-hidden="true">
        <SparkIcon size={16} />
      </span>
      {label}
    </button>
  );
}

/** How close to the bottom still counts as "at the bottom", in pixels. */
const STICK_SLACK_PX = 48;

/**
 * PR 2 (D-598) — THE CONVERSATION STAYS AT ITS NEWEST MESSAGE.
 *
 * Staging: after sending, the new bubble was cut off below and the reader had
 * to scroll; the side panel opened at the top of a long history. Now the log
 * sticks to the bottom — when it opens, when the person sends (their own
 * message is the newest), while the reply arrives and when it lands — unless
 * the person has scrolled up to read, in which case it stays where they are
 * and offers "New message ↓". Any growth of the log (a card loading, an
 * answer arriving) is watched, not only new messages.
 */
function useStickToBottom(messages: readonly CopilotMessage[]) {
  const ref = useRef<HTMLDivElement | null>(null);
  const stick = useRef(true);
  const [unseen, setUnseen] = useState(false);

  const toBottom = useCallback(() => {
    const el = ref.current;
    if (!el) return;
    el.scrollTop = el.scrollHeight;
    stick.current = true;
    setUnseen(false);
  }, []);

  const onScroll = useCallback(() => {
    const el = ref.current;
    if (!el) return;
    const atBottom = el.scrollHeight - el.scrollTop - el.clientHeight <= STICK_SLACK_PX;
    stick.current = atBottom;
    if (atBottom) setUnseen(false);
  }, []);

  // Sending: the person's own new message brings the log back down.
  const last = messages[messages.length - 1];
  const lastKey = last ? `${last.id}:${last.author}` : '';
  useLayoutEffect(() => {
    if (last?.author === 'user') stick.current = true;
    if (stick.current) toBottom();
    else if (lastKey) setUnseen(true);
    // The newest message's identity is the dependency.
  }, [lastKey, toBottom]);

  // Any other growth: cards, the waiting line, a streamed answer.
  useEffect(() => {
    const el = ref.current;
    if (!el || typeof MutationObserver === 'undefined') return;
    const observer = new MutationObserver(() => {
      if (stick.current) el.scrollTop = el.scrollHeight;
      else setUnseen(true);
    });
    observer.observe(el, { childList: true, subtree: true, characterData: true });
    // Open at the newest message (the panel used to open at the top).
    el.scrollTop = el.scrollHeight;
    return () => observer.disconnect();
  }, []);

  return { ref, onScroll, unseen, toBottom };
}
