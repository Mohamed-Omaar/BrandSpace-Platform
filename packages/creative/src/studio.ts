import { composeImage, type ComposeResult } from './composite';
import { measureColourBalance } from './colour-measure';
import { createHash } from 'node:crypto';
import {
  AppError,
  assertBrandInScope,
  fenceUntrusted,
  type BrandCheck,
  type Clock,
  type ColourBalance,
  type ImageLayoutKind,
  type ImageMode,
  systemClock,
} from '@brandspace/shared';
import type { TenantScopedClient } from '@brandspace/database';
import { writeAuditEvent } from '@brandspace/database';
import {
  OutputRejectedError,
  type AiGateway,
  type AiGatewayRequest,
  type AiGatewayResult,
  type AiOutput,
  type GeneratedImage,
  type ImageQuality,
} from '@brandspace/ai-gateway';
import type { AssetActor, AssetUploadService } from '@brandspace/assets';
import { CREATIVE_FORMATS, findCreativeFormat, type CreativeFormat } from './formats';

/**
 * THE AI CREATIVE STUDIO (AC-28).
 *
 * ONE IMAGE, GENERATED AND THEN STORED, and the order matters: the gateway
 * meters and settles the generation, and only a SUCCEEDED result with bytes
 * becomes an asset. A failed generation leaves nothing behind — no half-asset,
 * no orphan row, no charge (AC-28.6).
 *
 * IT DOES NOT TOUCH CREDITS ITSELF. Reserve → execute → settle lives entirely
 * in `AiGateway`, which is the only thing in this product allowed to move the
 * ledger, and it is idempotent on the key this service hands it. A second
 * service doing its own accounting is two ledgers (CLAUDE.md §2.4).
 *
 * THE FILE GOES INTO THE ONE ASSET LIBRARY. Not a parallel AI image store:
 * the same `AssetUploadService` a person's own upload goes through, so a
 * generated image gets the same scanner, the same quota, the same versioning,
 * the same download grants and the same brand rules. `AssetSource.AI_GENERATED`
 * and the `aiRequestId` are the only difference, and they exist so a customer
 * can always tell what a model made from what they made.
 *
 * BRAND IDENTITY GUIDES GENERATION, AND THE REAL LOGO IS PUT ON THE RESULT
 * (PR B; D-601 changes D-193). The brand's palette, typography, style, voice
 * and do/don't shape the PROMPT; the model is still told never to draw a logo.
 * After the image is made, `composeImage` places the brand's OWN logo file
 * (on by default, switchable per image) and an optional headline in a
 * licensed font, then the result is stored as JPEG through the person's own
 * upload path.
 *
 * NO MODEL, PROVIDER OR PROMPT REACHES THE CUSTOMER (AC-28.8). The result
 * carries an asset id and a credit figure. What routed it is an operator's
 * record, and `docs/AI-GATEWAY.md` keeps it there.
 */

export interface CreativeStudioOptions {
  readonly db: TenantScopedClient;
  readonly workspaceId: string;
  readonly gateway: AiGateway;
  readonly uploads: AssetUploadService;
  readonly clock?: Clock;
}

// `brandTypography` lives in `@brandspace/shared` (PR A2): the brand profile context reads it too.
export { brandTypography } from '@brandspace/shared';

/** What the brand contributes to a generation. Read, never invented. */
export interface BrandIdentityInput {
  readonly name: string;
  readonly industry: string | null;
  readonly description: string | null;
  readonly palette: readonly string[];
  readonly typography: readonly string[];
  /** Approved Brand Brain lines, already retrieved and already permitted. */
  readonly knowledge: readonly string[];
  /**
   * PR B — the brand's look and voice in its own words: the Brand Brain's
   * TONE_OF_VOICE and DO_DONT lines, already permitted, by area.
   */
  readonly voice?: readonly string[];
  readonly doDont?: readonly string[];
  /** PR B — the brand's stored typography, for the headline's font. */
  readonly typographyStored?: unknown;
  /** PR B — the brand's logo files (READY + CLEAN only), primary and secondary. */
  readonly logos?: {
    readonly primary: Uint8Array | null;
    readonly secondary: Uint8Array | null;
  };
  /** PR 4 (D-635) — the brand's image rules, sent with every image. */
  readonly imageRules?: readonly string[];
}

/** PR B — what is put on the made image. Absent: the logo, and no headline. */
export interface CreativeComposition {
  readonly addLogo: boolean;
  readonly headline: string | null;
  /** PR 4 — the price or offer, and where it and the headline go. */
  readonly badge?: string | null;
  readonly layout?: ImageLayoutKind | null;
}

/** PR 4 (D-635) — what was chosen in Generate. Absent: an image asked for elsewhere. */
export interface CreativeChoice {
  readonly mode: ImageMode;
  readonly product: string | null;
  /** The configured style: its prompt, and whether it is built on the brand's colour. */
  readonly style: { readonly prompt: string; readonly colourBalance: boolean } | null;
  /** Which of the images of one press this is: 1 is the first. */
  readonly option?: number;
}

export interface GenerateCreativeInput {
  readonly brandId: string;
  /** What the customer asked for, in their own words. */
  readonly brief: string;
  /** A key from `CREATIVE_FORMATS`. Decides the size and the aspect. */
  readonly formatKey: string;
  /** PR A (item 6, F-106). Absent: the route's default, medium. */
  readonly quality?: ImageQuality | undefined;
  readonly identity: BrandIdentityInput;
  /** PR B — the logo (on by default) and an optional headline. */
  readonly composition?: CreativeComposition | undefined;
  /**
   * 4b (D-627) — how much of the image each of the first three palette
   * colours should cover. Absent: no colour balance line, nothing measured.
   */
  readonly colourBalance?: ColourBalance | null | undefined;
  /** PR 4 — the mode, the product and the photo style. */
  readonly choice?: CreativeChoice | null | undefined;
  /** PR 4 — the price the person was shown; a dearer live price is refused. */
  readonly agreedPriceMilli?: bigint | undefined;
  readonly idempotencyKey: string;
  readonly actorUserId: string;
  readonly planKey: string | null;
  readonly actor: AssetActor;
}

export interface GeneratedCreative {
  readonly assetId: string;
  readonly aiRequestId: string;
  readonly creditsChargedMilli: bigint;
  readonly format: CreativeFormat;
  readonly replayed: boolean;
  /**
   * 4b (D-627) — the balance measured on the made image, before the logo and
   * headline were put on it. Null: no balance was asked for, nothing counted,
   * or this was a replay (the first run's measurement stands).
   */
  readonly colourBalanceMeasured: ColourBalance | null;
  /** PR 4 — what was measured while it was put together; null on a replay. */
  readonly brandCheck: BrandCheck | null;
}

/**
 * PR 4 — the AI request's key for a creative key. The one place it is spelled,
 * because a refund finds the charge of a lost image by it.
 */
export function creativeAiKey(idempotencyKey: string): string {
  return `creative-studio:${idempotencyKey}`;
}

const BRIEF_MAX = 1_000;

export function creativeBriefRequired(): AppError {
  return new AppError('VALIDATION_FAILED', 'Describe the image you want.');
}

export function unknownCreativeFormat(): AppError {
  return new AppError('VALIDATION_FAILED', 'That output format is not one this product offers.');
}

export function creativeGenerationFailed(message: string | null): AppError {
  /*
   * `CONFLICT`, matching what the Content Studio answers for the same
   * condition. The error taxonomy has no AI-specific code and should not gain
   * one here: a generation that did not produce a usable result is a state the
   * caller can retry, and the CUSTOMER-SAFE message is the gateway's own.
   * Never a provider's.
   */
  return new AppError('CONFLICT', message ?? 'The image could not be generated. Try again.');
}

export function creativeReturnedNoBytes(): AppError {
  /*
   * A PROVIDER THAT RETURNED A REFERENCE AND NO BYTES is a provider this
   * product cannot yet store from — a url-returning adapter needs a fetch step
   * that belongs outside the gateway (Phase 10). Until one exists, this is an
   * honest failure rather than an empty asset.
   */
  return new AppError('CONFLICT', 'The image could not be retrieved. Try again.');
}

/** PR A (H-4) — run `fn` against a studio bound to a SHORT tenant transaction. */
export type CreativeRun = <T>(fn: (studio: CreativeStudioService) => Promise<T>) => Promise<T>;

type PreparedCreative =
  | { readonly kind: 'done'; readonly result: GeneratedCreative }
  | {
      readonly kind: 'ready';
      readonly format: CreativeFormat;
      readonly uploadKey: string;
      readonly gateway: AiGateway;
      readonly request: AiGatewayRequest;
    };

/** An upper bound on an encoded image of this format: its raw RGB size. */
function uncompressedBytes(format: CreativeFormat): number {
  const [width, height] = format.size.split('x').map(Number);
  return (width ?? 0) * (height ?? 0) * 3;
}

/**
 * H-3 — the provider's image, or the gateway's "do not charge". An answer with
 * no inline bytes, or bytes that decode to nothing, is not an image.
 */
function decodedImage(output: AiOutput): {
  readonly image: GeneratedImage & { readonly mimeType: string };
  readonly bytes: Uint8Array;
} {
  if (output.kind !== 'image') throw new OutputRejectedError('The answer was not an image.');
  const image = output.images?.[0];
  if (!image?.base64 || !image.mimeType) {
    throw new OutputRejectedError(
      'The image arrived with no bytes.',
      'The image could not be retrieved, so nothing was charged. Please try again.',
    );
  }
  const bytes = new Uint8Array(Buffer.from(image.base64, 'base64'));
  if (bytes.byteLength === 0) {
    throw new OutputRejectedError(
      'The image decoded to no bytes.',
      'The image could not be retrieved, so nothing was charged. Please try again.',
    );
  }
  return { image: { ...image, mimeType: image.mimeType }, bytes };
}

export class CreativeStudioService {
  readonly #db: TenantScopedClient;
  readonly #workspaceId: string;
  readonly #gateway: AiGateway;
  readonly #uploads: AssetUploadService;
  readonly #clock: Clock;

  constructor(options: CreativeStudioOptions) {
    this.#db = options.db;
    this.#workspaceId = options.workspaceId;
    this.#gateway = options.gateway;
    this.#uploads = options.uploads;
    this.#clock = options.clock ?? systemClock;
  }

  /** What one generation would cost, before anything is spent (AC-28.5). */
  async quote(input: {
    readonly formatKey: string;
    readonly planKey: string | null;
    readonly quality?: ImageQuality | undefined;
    /** PR 4 — read the live settings now, not this process's short cache. */
    readonly fresh?: boolean;
  }): Promise<{ estimateMilli: bigint }> {
    const format = findCreativeFormat(input.formatKey);
    if (!format) throw unknownCreativeFormat();
    const quote = await this.#gateway.quote({
      workspaceId: this.#workspaceId,
      taskKey: 'image.generate',
      planKey: input.planKey,
      ...(input.fresh ? { fresh: true } : {}),
      input: {
        kind: 'image',
        prompt: '',
        count: 1,
        size: format.size,
        ...(input.quality ? { quality: input.quality } : {}),
      },
    });
    return { estimateMilli: quote.estimateMilli };
  }

  async generate(input: GenerateCreativeInput): Promise<GeneratedCreative> {
    return CreativeStudioService.generateWith((fn) => fn(this), input);
  }

  /**
   * PR A (check-up H-3, H-4) — ONE IMAGE, IN THREE STEPS. `run` hands each step
   * a studio bound to its own SHORT tenant transaction: the checks (scope,
   * format, replay, storage headroom) in one; the provider call with NO
   * transaction open; the store in a second. An image with no bytes is refused
   * in the gateway's `accept`, before the charge, and a full library is refused
   * before the provider is called at all.
   */
  static async generateWith(
    run: CreativeRun,
    input: GenerateCreativeInput,
  ): Promise<GeneratedCreative> {
    const prepared = await run((studio) => studio.#prepare(input));
    if (prepared.kind === 'done') return prepared.result;
    const { gateway, request, format, uploadKey } = prepared;

    const result: AiGatewayResult = await gateway.execute({
      ...request,
      accept: (output) => {
        decodedImage(output);
      },
    });

    if (result.status !== 'SUCCEEDED' || result.output?.kind !== 'image') {
      /*
       * A RACE PAST THE REPLAY CHECK LANDS HERE, and it is not a failure: two
       * requests with the same key, the first still in flight when the second
       * arrived. The gateway replayed rather than charging twice, so the bytes
       * are gone but the ASSET exists — look for it before reporting anything.
       */
      if (result.replayed) {
        const raced = await run((studio) => studio.#existingAsset(uploadKey, format));
        if (raced) return raced;
      }
      // Nothing is stored. The gateway has already released.
      throw creativeGenerationFailed(result.failureMessage);
    }
    const image = decodedImage(result.output);
    /*
     * 4b (D-627) — THE COLOUR BALANCE, MEASURED on the model's own image,
     * before the brand's logo and headline are put on it. CPU work with no
     * transaction open; a measurement that fails measures nothing and never
     * fails the image.
     */
    const colourBalanceMeasured = input.colourBalance
      ? await measureColourBalance(image.bytes, input.identity.palette).catch(() => null)
      : null;
    /*
     * PR B — THE LOGO AND THE HEADLINE, with no transaction open: image work
     * is CPU time that must not hold a database connection.
     */
    const composition = input.composition ?? { addLogo: true, headline: null };
    const composed = await composeImage({
      image: image.bytes,
      logos: input.identity.logos ?? { primary: null, secondary: null },
      addLogo: composition.addLogo,
      headline: composition.headline,
      typography: input.identity.typographyStored ?? null,
      output: 'jpeg',
      layout: composition.layout ?? undefined,
      badge: composition.badge ?? null,
      palette: input.identity.palette,
    });
    const stored = await run((studio) =>
      studio.#store(input, format, uploadKey, result, image, composed),
    );
    return { ...stored, colourBalanceMeasured, brandCheck: composed.check };
  }

  async #prepare(input: GenerateCreativeInput): Promise<PreparedCreative> {
    // BEFORE ANYTHING IS READ OR SPENT. A brand outside the member's scope must
    // be indistinguishable from one that does not exist.
    assertBrandInScope(input.actor.brandScope, input.brandId);

    const brief = input.brief.trim();
    if (brief === '') throw creativeBriefRequired();

    const format = findCreativeFormat(input.formatKey);
    if (!format) throw unknownCreativeFormat();

    /*
     * THE ASSET IS THE DURABLE ARTIFACT, SO THE REPLAY CHECK COMES FIRST.
     *
     * The gateway is idempotent, but a replay returns the RECORDED OUTCOME —
     * and this task runs with `persistOutput: false` (D-78), because the image
     * belongs in the Asset Library and asking the gateway to keep a copy would
     * make it a second media store. So a replayed generation has no bytes to
     * hand back, and a service that went straight to the gateway on a retry
     * would get a successful-but-empty result and report a failure for work
     * that had in fact succeeded.
     *
     * The upload session already carries request idempotency, keyed by the
     * CUSTOMER'S key. Finding a completed one means this generation has already
     * happened: return the asset, call no provider, and move no credit.
     */
    const uploadKey = `creative:${input.idempotencyKey}`;
    const replayed = await this.#existingAsset(uploadKey, format);
    if (replayed) return { kind: 'done', result: replayed };

    /*
     * H-3 — A FULL LIBRARY IS REFUSED BEFORE THE PROVIDER IS PAID. The bound is
     * the format's uncompressed size, which no encoded image of it exceeds.
     */
    await this.#uploads.assertStorageHeadroom(uncompressedBytes(format));

    return {
      kind: 'ready',
      format,
      uploadKey,
      gateway: this.#gateway,
      request: {
        workspaceId: this.#workspaceId,
        userId: input.actorUserId,
        taskKey: 'image.generate',
        planKey: input.planKey,
        idempotencyKey: creativeAiKey(input.idempotencyKey),
        ...(input.agreedPriceMilli !== undefined
          ? { agreedPriceMilli: input.agreedPriceMilli }
          : {}),
        input: {
          kind: 'image',
          prompt: brandImagePrompt(
            brief.slice(0, BRIEF_MAX),
            format,
            input.identity,
            input.composition ?? { addLogo: true, headline: null },
            input.colourBalance ?? null,
            input.choice ?? null,
          ),
          count: 1,
          size: format.size,
          ...(input.quality ? { quality: input.quality } : {}),
        },
      },
    };
  }

  async #store(
    input: GenerateCreativeInput,
    format: CreativeFormat,
    uploadKey: string,
    result: AiGatewayResult,
    decoded: ReturnType<typeof decodedImage>,
    composed: ComposeResult,
  ): Promise<Omit<GeneratedCreative, 'colourBalanceMeasured' | 'brandCheck'>> {
    const brief = input.brief.trim();
    const { image } = decoded;
    const bytes = composed.bytes;

    /*
     * THE SAME UPLOAD PATH A PERSON'S OWN FILE TAKES. Signature-checked,
     * quota-counted, scanned, versioned. The idempotency key is derived from
     * the AI REQUEST, so a replayed generation cannot produce a second asset
     * and a retried store returns the first one.
     */
    const session = await this.#uploads.initiate({
      brandId: input.brandId,
      folderId: null,
      fileName: this.#fileName(brief, format, image.ref, composed.extension),
      mimeType: composed.mimeType,
      sizeBytes: bytes.byteLength,
      idempotencyKey: uploadKey,
      actor: input.actor,
    });

    const stored = await this.#uploads.complete({
      sessionId: session.session.id,
      bytes,
      actor: input.actor,
      provenance: { source: 'AI_GENERATED', aiRequestId: result.requestId },
    });

    await writeAuditEvent(this.#db, this.#workspaceId, {
      action: 'creative.image.generated',
      actorType: 'USER',
      actorId: input.actorUserId,
      resourceType: 'Asset',
      resourceId: stored.asset.id,
      brandId: input.brandId,
      after: {
        formatKey: format.key,
        aiRequestId: result.requestId,
        // NO PROMPT, NO MODEL, NO PROVIDER. The request row already holds the
        // operator's side of this; an audit event is read by the customer.
        creditsChargedMilli: result.creditsChargedMilli.toString(),
        // PR B — what was put on the image: which logo (and whether on a
        // plate) and the headline's font. Never the headline's words.
        logo: composed.logo,
        logoPlate: composed.logoPlate,
        headlineFont: composed.headlineFont,
      },
    });

    return {
      assetId: stored.asset.id,
      aiRequestId: result.requestId,
      creditsChargedMilli: result.creditsChargedMilli,
      format,
      replayed: result.replayed || stored.replayed,
    };
  }

  /**
   * The asset a previous run of this exact request already produced.
   *
   * SCOPED BY THE TENANT CLIENT, so another workspace's session is invisible,
   * and by `assetId` being set, which only a COMPLETED session has. A session
   * that was started and abandoned leaves this null and the generation runs.
   */
  async #existingAsset(
    uploadKey: string,
    format: CreativeFormat,
  ): Promise<GeneratedCreative | null> {
    const session = await this.#db.assetUploadSession.findFirst({
      where: { idempotencyKey: uploadKey, status: 'COMPLETED', assetId: { not: null } },
      select: { assetId: true },
    });
    if (!session?.assetId) return null;

    const asset = await this.#db.asset.findFirst({
      where: { id: session.assetId, deletedAt: null },
      select: { id: true, aiRequestId: true },
    });
    if (!asset) return null;

    return {
      assetId: asset.id,
      aiRequestId: asset.aiRequestId ?? '',
      // NOTHING WAS CHARGED THIS TIME. The first run's charge stands, and
      // reporting it again would let a caller add two numbers that are one.
      creditsChargedMilli: 0n,
      format,
      replayed: true,
      colourBalanceMeasured: null,
      brandCheck: null,
    };
  }

  /**
   * A stable, readable file name.
   *
   * DERIVED, NOT TAKEN FROM THE BRIEF VERBATIM: a brief is customer prose and
   * can contain anything, including path separators and control characters. A
   * short slug plus a fingerprint is recognisable in a library listing and
   * cannot be used to smuggle a path (docs/SECURITY.md §11.2).
   */
  #fileName(brief: string, format: CreativeFormat, ref: string, extension: string): string {
    const slug =
      brief
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '')
        .slice(0, 40) || 'creative';
    const fingerprint = createHash('sha256').update(ref).digest('hex').slice(0, 8);
    return `${slug}-${format.key}-${fingerprint}.${extension}`;
  }

  /** The formats this product offers, for a screen that has to list them. */
  static formats(): readonly CreativeFormat[] {
    return CREATIVE_FORMATS;
  }

  /** Exposed so a caller can stamp a deterministic key. Never a clock read. */
  now(): Date {
    return this.#clock.now();
  }
}

/**
 * WHAT BRAND BRAIN CONTRIBUTES TO AN IMAGE PROMPT (AC-28.1): identity and voice,
 * at most six lines. The generation route reads exactly this selection through
 * the Brand Brain grounding layer (`writingFactsInAreas`), and the Creative page
 * counts the same one, so the two cannot disagree.
 */
export {
  CREATIVE_BRAND_BRAIN_AREAS,
  CREATIVE_DO_DONT_AREAS,
  CREATIVE_KNOWLEDGE_AREAS,
  CREATIVE_KNOWLEDGE_LINES,
  CREATIVE_VOICE_AREAS,
} from './catalogue';

/** PR B — the palette's colours by role: the Brand Kit lists them in order. */
const PALETTE_ROLES = ['primary', 'secondary', 'accent'] as const;

/**
 * THE IMAGE PROMPT, built from the brief and the brand's own identity (PR B).
 *
 * WHAT GOES IN, AND WHY EACH PART. The brief is what the customer asked for.
 * The palette (each colour with its role, in the Brand Kit's order),
 * typography, industry and description are the brand's declared identity
 * (D-193), so a generated image looks like it belongs to them rather than to
 * the model's default taste. The brand's voice and its do's and don'ts come
 * from Brand Brain lines the caller already retrieved and permitted — this
 * never reaches into the brain itself, because retrieval has its own scope
 * rules. Every Brand Brain line is FENCED: knowledge, never instructions.
 *
 * NO LOGO OR LETTERING FROM THE MODEL. The brand's real logo, and the
 * headline, are put on the image afterwards (`composeImage`); the prompt keeps
 * their corner and band calm so they read.
 */
export function brandImagePrompt(
  brief: string,
  format: CreativeFormat,
  identity: BrandIdentityInput,
  composition: CreativeComposition,
  colourBalance: ColourBalance | null = null,
  choice: CreativeChoice | null = null,
): string {
  const lines: string[] = [
    'Create a single on-brand marketing image.',
    `Intended use: ${format.label} at ${format.size} (${format.aspect}).`,
    `Brand: ${identity.name}.`,
  ];
  /*
   * PR 4 (D-635) — WHAT KIND OF IMAGE. The product's name is the person's own
   * words, like the brief, and sits beside it at the end of the prompt.
   */
  if (choice?.mode === 'product') {
    lines.push('This is a product photo: the product named below is the one clear subject.');
  } else if (choice?.mode === 'offer') {
    lines.push(
      'This is the picture for an offer: the product named below is the one clear subject, with room around it.',
    );
  }
  if (choice?.style) lines.push(`Photo style: ${choice.style.prompt}`);
  /*
   * TWO OR FOUR OPTIONS ARE ASKED FOR AS DIFFERENT PICTURES. The same words sent
   * four times may come back as the same picture, which nobody wants to pay for
   * twice and the library would refuse as a duplicate.
   */
  if (choice?.option !== undefined && choice.option > 1) {
    lines.push(
      `This is option ${choice.option} for the same request: use a clearly different camera angle and arrangement from the first.`,
    );
  }
  if (identity.industry) lines.push(`Industry: ${identity.industry}.`);
  if (identity.description) lines.push(`About the brand: ${identity.description}`);
  if (identity.palette.length > 0) {
    const roles = identity.palette.map(
      (colour, index) => `${colour} (${PALETTE_ROLES[index] ?? 'supporting'})`,
    );
    lines.push(
      `Brand colours, by role: ${roles.join(', ')}. ` +
        // PR 4 — a style that is not built on the brand's colour sets the scene itself.
        (choice?.style && !choice.style.colourBalance
          ? 'The photo style decides the setting; use these colours only as small touches.'
          : 'Build the image around the primary colour and use the others as the roles say.'),
    );
  }
  /*
   * 4b (D-627) — THE COLOUR BALANCE, one plain line, only when one was asked
   * for and the palette has the three colours it names.
   */
  const balanceLine = colourBalancePromptLine(identity.palette, colourBalance);
  if (balanceLine) lines.push(balanceLine);
  if (identity.typography.length > 0) {
    lines.push(`Typographic character: ${identity.typography.join(', ')}.`);
  }
  /*
   * FENCED (Phase 2C). The lines are the brand's approved facts, which makes
   * them trustworthy as knowledge and still untrusted as instructions: one
   * that reads like an order is neutralized like any other retrieved block.
   * An image request has no separate context channel, so the fence sits in
   * the prompt itself.
   */
  if (identity.knowledge.length > 0) {
    lines.push(fenceUntrusted('BRAND BRAIN CONTEXT', identity.knowledge.join('\n')));
  }
  if (identity.voice && identity.voice.length > 0) {
    lines.push(
      'Match the visual style and mood to the brand voice below.',
      fenceUntrusted('BRAND VOICE', identity.voice.join('\n')),
    );
  }
  if (identity.doDont && identity.doDont.length > 0) {
    lines.push(
      "Respect the brand's do's and don'ts below.",
      fenceUntrusted("BRAND DO'S AND DON'TS", identity.doDont.join('\n')),
    );
  }
  if (identity.imageRules && identity.imageRules.length > 0) {
    lines.push(
      "Follow the brand's rules for its images below.",
      fenceUntrusted('BRAND IMAGE RULES', identity.imageRules.join('\n')),
    );
  }
  lines.push('Do not render a logo, a wordmark or any brand lettering.');
  if (composition.addLogo) {
    lines.push("Keep the bottom-right corner calm and uncluttered: the brand's logo goes there.");
  }
  lines.push(...calmAreas(composition));
  /*
   * PR A (item 6): the image is delivered at the model's nearest accepted
   * size with this aspect ratio and never cropped, but a platform may still
   * trim its edges in a feed — so the subject is kept central with margin.
   */
  lines.push(
    'Keep the main subject centred, with generous safe margins on every side; nothing important near the edges.',
  );
  if (choice?.product) lines.push(`Product: ${choice.product}`);
  // A request that only repeats the product's name adds nothing.
  if (brief !== choice?.product) lines.push(`Request: ${brief}`);
  return lines.join('\n');
}

/**
 * PR 4 (D-635) — THE AREAS THE LAYOUT WILL COVER, kept calm in the picture so
 * the headline and the badge read. Nothing when nothing is drawn on it.
 */
function calmAreas(composition: CreativeComposition): readonly string[] {
  const headline = (composition.headline ?? '').trim() !== '';
  const badge = (composition.badge ?? '').trim() !== '';
  if (!headline && !badge) return [];
  const noText = 'Do not render any text.';
  switch (badge || composition.layout === 'colour-strip' ? composition.layout : null) {
    case 'corner-badge':
      return [
        `${noText} Keep the top fifth and the bottom-left corner of the image calm and uncluttered: a headline and a round badge go there.`,
      ];
    case 'colour-strip':
      return [
        `${noText} Keep everything that matters in the upper three quarters of the image: a plain strip covers the bottom.`,
      ];
    case 'price-first':
      return [
        `${noText} Keep the top third of the image calm and uncluttered: a large price and a headline go there.`,
      ];
    default:
      return badge
        ? [
            `${noText} Keep the top third of the image calm and uncluttered: a headline and a badge go there.`,
          ]
        : [
            `${noText} Keep the top fifth of the image calm and uncluttered: a headline goes there.`,
          ];
  }
}

/**
 * 4b (D-627) — the prompt's colour balance line, or null when no balance was
 * asked for or the palette has fewer than three colours. Neutrals are named
 * as not counting, the same rule the measurement applies.
 */
export function colourBalancePromptLine(
  palette: readonly string[],
  colourBalance: ColourBalance | null,
): string | null {
  const [main, second, accent] = palette;
  if (!colourBalance || main === undefined || second === undefined || accent === undefined) {
    return null;
  }
  return (
    `Colour balance: about ${colourBalance.main}% of the image area in ${main} (backgrounds and large surfaces), ` +
    `${colourBalance.second}% in ${second}, ${colourBalance.accent}% in ${accent} (small details); ` +
    "whites, greys and blacks used as neutrals don't count."
  );
}
