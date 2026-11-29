import type { AiFailureClass } from './errors';

/**
 * The provider adapter contract — docs/AI-GATEWAY.md §3.
 *
 * Every provider implements this and nothing else changes. The pipeline in
 * `gateway.ts` never mentions a provider by name, never branches on one, and
 * never sees a provider-shaped error: adapters translate both directions.
 *
 * NOTHING HERE IMPORTS A PROVIDER SDK. A lint rule blocks such an import
 * outside this package, and this file is the reason the rule can hold — the
 * contract is expressed in terms the gateway owns.
 */

export const AI_MODALITIES = [
  'text',
  'image',
  'video',
  'voice',
  'embedding',
  'moderation',
] as const;
export type AiModality = (typeof AI_MODALITIES)[number];

/**
 * What an adapter is given for one call.
 *
 * THE CREDENTIAL IS IN MEMORY AND NOWHERE ELSE. It arrives already resolved
 * from the Secret Service; an adapter must not log it, attach it to a span, or
 * include it in an error. `AiProviderError.operatorDetail` exists so an adapter
 * has somewhere to put diagnostics that is explicitly not the customer's.
 */
export interface AdapterContext {
  readonly environment: 'DEVELOPMENT' | 'STAGING' | 'PRODUCTION';
  readonly apiKey: string | null;
  readonly baseUrl: string;
  readonly timeoutMs: number;
  /**
   * Aborted when the request's deadline passes. An adapter MUST pass this to
   * its transport: a timeout the caller cannot enforce is a request that
   * outlives its reservation, which docs/AI-GATEWAY.md §6.1 forbids.
   */
  readonly signal: AbortSignal;
  readonly requestId: string;
  /**
   * D-573 — the owner's allow-list of provider hosts (`ai.providers.allowedHosts`).
   * An adapter that reaches the network allows its own official host plus
   * these, and nothing else (`egress.ts`). Optional: the mock never connects.
   */
  readonly allowedHosts?: readonly string[];
}

/** Usage as the gateway counts it, normalised from whatever the provider reports. */
export interface UsageUnits {
  readonly promptTokens?: number;
  readonly completionTokens?: number;
  readonly imageCount?: number;
  readonly durationSeconds?: number;
  /** For models priced per character rather than per token (voice synthesis). */
  readonly characters?: number;
}

export interface TextRequest {
  readonly modelKey: string;
  readonly prompt: string;
  readonly maxOutputTokens: number;
  /** Absent when the request reasons: a reasoning model refuses one. */
  readonly temperature?: number;
  /** Sent as the provider's reasoning effort only when the route names one. */
  readonly reasoningEffort?: string;
  /** Untrusted context, inserted as clearly delimited data (§10.3). */
  readonly untrustedContext?: readonly string[];
  /**
   * WHAT KIND OF WORK THIS IS — the platform's own task key, never a customer
   * string.
   *
   * WHY AN ADAPTER MAY KNOW IT. A real provider adapter routinely varies by
   * task: a system prompt, a response-format hint, a JSON-mode flag. Passing
   * the task is how that becomes possible without each adapter guessing from
   * the prompt text.
   *
   * IT IS NOT AN INSTRUCTION CHANNEL. The key comes from the CLOSED registry in
   * `tasks.ts`, is chosen by the routing rule rather than by any request body,
   * and nothing a customer writes can change it.
   *
   * OPTIONAL, so an adapter that does not care never has to look.
   */
  readonly taskKey?: string;
  /**
   * D-573 — whether the caller parses the answer as JSON. Set by the GATEWAY
   * from the task (a capability that requires structured output, or a task
   * whose caller parses JSON), never by a request body, so a real model can be
   * asked for its JSON mode instead of an adapter guessing from the prompt.
   * Optional: an adapter that does not care never has to look.
   */
  readonly outputFormat?: 'text' | 'json';
  /** PR A (D-605) — the turns after the instruction; the instruction is `prompt`. */
  readonly conversation?: readonly ChatTurn[];
  readonly tools?: readonly ToolSpec[];
  /** Called with each piece of the answer as it arrives. Absent: one answer at the end. */
  readonly onDelta?: (text: string) => void;
  /**
   * 2026-11-29 (owner) — an answer the provider stopped at the output limit
   * is RETURNED, marked `truncated`, instead of failing — only for a text
   * answer with no tool call. Absent: a cut-off answer fails (M-12).
   */
  readonly acceptTruncated?: boolean;
}

/*
 * PR A (smart Copilot, D-605) — A CONVERSATION, TOOLS, IMAGES AND STREAMING.
 *
 * All optional: a task that sends one prompt is unchanged. The Copilot sends
 * its turns as `conversation`, offers `tools` the model may call, attaches the
 * images a person sent in the chat, and asks for the answer word by word.
 * Tool results come back as `tool` turns and are UNTRUSTED data, like every
 * other reference material.
 */

/** An image a person sent in the chat, read from their own Asset Library. */
export interface ChatImage {
  readonly mimeType: 'image/png' | 'image/jpeg' | 'image/webp' | 'image/gif';
  readonly base64: string;
}

/** A tool the model asked to run: its id, name and JSON-encoded arguments. */
export interface ToolCallRequest {
  readonly id: string;
  readonly name: string;
  readonly arguments: string;
}

export type ChatTurn =
  | { readonly role: 'user'; readonly text: string; readonly images?: readonly ChatImage[] }
  | {
      readonly role: 'assistant';
      readonly text: string;
      readonly toolCalls?: readonly ToolCallRequest[];
    }
  | { readonly role: 'tool'; readonly toolCallId: string; readonly text: string };

/** A tool offered to the model: a name, what it does, and its JSON Schema. */
export interface ToolSpec {
  readonly name: string;
  readonly description: string;
  readonly parameters: Readonly<Record<string, unknown>>;
}

export interface TextResult {
  readonly text: string;
  /** PR A (D-605) — the tools the model asked to run instead of (or before) answering. */
  readonly toolCalls?: readonly ToolCallRequest[];
  readonly usage: UsageUnits;
  /** What the provider says it used, when it differs from what was asked for. */
  readonly modelKey: string;
  /** The provider stopped at the output limit (`acceptTruncated` only). */
  readonly truncated?: boolean;
}

/** PR A (item 6, F-106) — the provider's image quality setting. */
export type ImageQuality = 'low' | 'medium' | 'high';

export interface ImageRequest {
  readonly modelKey: string;
  readonly prompt: string;
  readonly count: number;
  /** A size the model ACCEPTS — resolved by the gateway from the caller's request. */
  readonly size: string;
  readonly quality?: ImageQuality;
}

/** One generated image, as the provider handed it back. */
export interface GeneratedImage {
  /**
   * An OPAQUE reference — a provider url, a mock scheme, an id. Recorded on the
   * request row so an image can be traced to the call that made it. It is never
   * treated as a fetchable url by the gateway, which fetches nothing.
   */
  readonly ref: string;
  /**
   * The bytes, base64-encoded, WHEN the provider returned them inline.
   *
   * PHASE 8. Real image APIs return either a url or base64 (`b64_json`), and
   * the product needs bytes: a generated image becomes an ordinary Asset in the
   * one library, which means somebody has to hold the file. The GATEWAY still
   * persists nothing — it hands these to its caller in memory and forgets them,
   * exactly as it hands back generated text. A provider that returns a url
   * leaves this absent and the caller fetches it itself, outside this package,
   * where an outbound request is allowed to live.
   */
  readonly base64?: string | undefined;
  /** The type the bytes actually are, when they are present. */
  readonly mimeType?: string | undefined;
  readonly width?: number | undefined;
  readonly height?: number | undefined;
}

export interface ImageResult {
  /**
   * Opaque references. The gateway does not persist image bytes.
   *
   * KEPT ALONGSIDE `images` rather than replaced by it, because it is what the
   * request row records and what every existing caller reads.
   */
  readonly imageRefs: readonly string[];
  /** The same images, with whatever the provider returned inline. */
  readonly images?: readonly GeneratedImage[] | undefined;
  readonly usage: UsageUnits;
  readonly modelKey: string;
}

export interface ModerationRequest {
  readonly modelKey: string;
  readonly text: string;
}

export interface ModerationResult {
  readonly flagged: boolean;
  /** Category keys, for the operator record. Never the offending text. */
  readonly categories: readonly string[];
  readonly usage: UsageUnits;
}

export interface ConnectionTestResult {
  readonly ok: boolean;
  readonly latencyMs: number;
  /** Safe to display. Never a credential or a raw provider error. */
  readonly message: string;
}

export interface AiProviderAdapter {
  readonly key: string;
  readonly supportedModalities: readonly AiModality[];

  testConnection(ctx: AdapterContext): Promise<ConnectionTestResult>;

  generateText?(request: TextRequest, ctx: AdapterContext): Promise<TextResult>;
  generateImage?(request: ImageRequest, ctx: AdapterContext): Promise<ImageResult>;
  moderate?(request: ModerationRequest, ctx: AdapterContext): Promise<ModerationResult>;

  /**
   * Translate a provider error into the gateway's taxonomy.
   *
   * The single place a provider's own vocabulary is allowed to matter. Every
   * decision downstream — retry, fall back, charge, what the customer reads —
   * is made from the returned class.
   */
  classifyError(error: unknown): AiFailureClass;
}

/** A registry of adapters by provider key. */
export type AdapterRegistry = ReadonlyMap<string, AiProviderAdapter>;
