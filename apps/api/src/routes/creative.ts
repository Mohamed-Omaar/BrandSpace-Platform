import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { AssetUploadService, TenantAssetPolicySource, type AssetPolicy } from '@brandspace/assets';
import {
  CREATIVE_DO_DONT_AREAS,
  CREATIVE_KNOWLEDGE_AREAS,
  CREATIVE_VOICE_AREAS,
  CREATIVE_KNOWLEDGE_LINES,
  CreativeGenerationJobs,
  CreativeStudioService,
  type BrandIdentityInput,
  type CreativeJobRunHost,
  type OfferedChoices,
  brandTypography,
  findCreativeFormat,
  runCreativeGenerationJob,
} from '@brandspace/creative';
import { TenantContentPolicySource } from '@brandspace/content';
import { priceChanged } from '@brandspace/ai-gateway';
import { resolveLiveAuthorization } from '@brandspace/copilot';
import { createLogger, internalErrorFields, maySpendCredits } from '@brandspace/shared';
import { writingFactsInAreas } from '@brandspace/brand-brain';
import { createObjectStore, type ObjectStore } from '@brandspace/storage';
import { getPrisma, withWorkspace, type TenantScopedClient } from '@brandspace/database';
import type { BrandKnowledgeArea, PrismaClient } from '@brandspace/database';
import {
  EntitlementService,
  QUOTA_FEATURES,
  TenantCatalogueSource,
  UsageService,
} from '@brandspace/entitlements';
import {
  AppError,
  IMAGE_BADGE_MAX,
  IMAGE_COUNTS,
  IMAGE_MODES,
  IMAGE_PRODUCT_MAX,
  brandInScope,
  colourBalanceSchema,
  creditSpendingPermissions,
  imagesCovered,
  type ImageCount,
} from '@brandspace/shared';
import { route } from '../route-contract';
import {
  currentEnvironment,
  fail,
  gateway,
  resolveCaller,
  workspaceFacts,
  type Caller,
} from './phase7-context';

/**
 * THE AI CREATIVE STUDIO'S GENERATION SURFACE (AC-28).
 *
 * IT LIVES HERE FOR THE REASON THE CONTENT STUDIO DOES. The gateway reads
 * platform-owned `ai.*` configuration and settles credits in its own
 * transactions, so it needs the PLATFORM database identity, and F-07 forbids
 * the customer dashboard from holding one. `apps/api` is the designated
 * platform surface; the dashboard calls these two routes and does the rest
 * itself under RLS.
 *
 * TWO IDENTITIES, NEITHER BORROWING THE OTHER'S REACH. The brand read, the
 * asset write and the audit event all run inside `withWorkspace`, so RLS
 * constrains them. The gateway alone uses the platform identity, and it never
 * touches a tenant table.
 *
 * THE BRAND IS READ HERE, NOT TAKEN FROM THE REQUEST. A body can name any uuid;
 * the identity that shapes the prompt comes from the brand row itself, inside
 * the workspace, after the scope check.
 */

const READ_PERMISSION = 'assets.read';
const CREATE_PERMISSION = 'assets.upload';

/** PR A (item 6, F-106) — the image quality the customer chose; absent is the route's default. */
const qualitySchema = z.enum(['low', 'medium', 'high']).optional();

/** PR 4 — how many images one press makes. */
const countSchema = z
  .union(
    IMAGE_COUNTS.map((count) => z.literal(count)) as [
      z.ZodLiteral<1>,
      z.ZodLiteral<2>,
      z.ZodLiteral<4>,
    ],
  )
  .optional();

const quoteSchema = z.object({
  formatKey: z.string().min(1).max(40),
  quality: qualitySchema,
  count: countSchema,
});

const generateSchema = z
  .object({
    brandId: z.string().uuid(),
    /** What to make. A product photo may leave it out: the product says it. */
    brief: z.string().max(1_000).optional(),
    formatKey: z.string().min(1).max(40),
    quality: qualitySchema,
    /** A generation spends credits, so a retry must never bill twice. */
    idempotencyKey: z.string().min(8).max(200),
    /**
     * PR 1 (D-597) — the post variant to attach the image to, when it was
     * asked for from a post. Checked to be this brand's variant in this
     * workspace; anything else is the same miss as a brand out of scope.
     */
    contentVariantId: z.string().uuid().optional(),
    /** PR B — put the brand's real logo on the image (default: yes). */
    addLogo: z.boolean().optional(),
    /** PR B — an optional headline drawn on the image. */
    headline: z.string().max(200).nullable().optional(),
    /**
     * 4b (D-627) — how much of the image each of the brand's first three
     * palette colours should cover: whole multiples of 5 adding up to 100. A
     * prompt instruction only; it changes no price.
     */
    colourBalance: colourBalanceSchema.optional(),
    /**
     * PR 4 (D-635) — GENERATE: what kind of image, the product, the photo style,
     * the layout with its price or offer, and how many. The style's prompt and
     * the brand's image rules are read on the server, never taken from here.
     */
    mode: z.enum(IMAGE_MODES).optional(),
    product: z
      .string()
      .max(IMAGE_PRODUCT_MAX * 2)
      .nullable()
      .optional(),
    styleKey: z.string().max(40).nullable().optional(),
    layoutKey: z.string().max(40).nullable().optional(),
    badge: z
      .string()
      .max(IMAGE_BADGE_MAX * 2)
      .nullable()
      .optional(),
    count: countSchema,
    /** The price of ONE image the screen showed, in milli-credits. */
    expectedPriceMilli: z
      .string()
      .regex(/^\d{1,15}$/)
      .optional(),
  })
  .refine(
    (body) =>
      (body.brief ?? '').trim() !== '' ||
      ((body.mode === 'product' || body.mode === 'offer') && (body.product ?? '').trim() !== ''),
    {
      message: 'Describe the image.',
    },
  )
  // Generate always shows a price first, so it always says which one it showed.
  .refine((body) => body.mode === undefined || body.expectedPriceMilli !== undefined, {
    message: 'Say which price was shown.',
  })
  .refine((body) => body.mode === undefined || body.contentVariantId === undefined, {
    message: 'An image asked for from a post has no Generate choices.',
  });

const jobIdSchema = z.object({ id: z.string().uuid() });
const recentSchema = z.object({
  brandId: z.string().uuid(),
  contentVariantIds: z.string().max(2_000).optional(),
  unfinished: z.enum(['1']).optional(),
});

const log = createLogger({ context: { component: 'api.creative.jobs' } });

let sharedStore: ObjectStore | null = null;

function objectStore(): ObjectStore {
  // APP_ENV, not NODE_ENV: every built app has NODE_ENV=production, including
  // the one the E2E suite serves. The development store is in-process and is
  // what Phase 8 uses; production object storage is Phase 10.
  sharedStore ??= createObjectStore({ appEnv: process.env['APP_ENV'] ?? 'development' });
  return sharedStore;
}

/**
 * The asset policy, read the way every other tenant surface reads it.
 *
 * FROM THE TENANT-READABLE PROJECTION, not from the Configuration Service
 * directly: `entitlement_catalogue_snapshot` is what the activation writes and
 * what the tenant role may read, and reading the platform document here would
 * be a second path to the same setting (CLAUDE.md §2.2).
 */
async function assetPolicyFor(db: TenantScopedClient): Promise<AssetPolicy> {
  return new TenantAssetPolicySource(db, currentEnvironment()).load();
}

/**
 * The scoped client as the services that take a `PrismaClient` want it.
 *
 * The same cast `apps/dashboard`'s customer context makes, and for the same
 * reason: the scoped client is a `PrismaClient` minus the connection-lifecycle
 * and transaction methods, which is exactly the surface these services use —
 * they detect the absence of `$transaction` and run inline. The alternative is
 * handing them the raw pool, and `usage_counter` is tenant-owned, so RLS
 * refuses the write.
 */
function scopedFor(db: TenantScopedClient): PrismaClient {
  return db as unknown as PrismaClient;
}

/**
 * PR A (H-4) — a creative studio, and the upload path it stores through, bound
 * to ONE short tenant transaction.
 */
async function creativeStudioFor(
  caller: Pick<Caller, 'workspaceId'>,
  db: TenantScopedClient,
): Promise<CreativeStudioService> {
  const uploads = new AssetUploadService({
    db,
    workspaceId: caller.workspaceId,
    store: objectStore(),
    policy: await assetPolicyFor(db),
    usage: new UsageService({ prisma: scopedFor(db) }),
    /*
     * THE STORAGE CEILING COMES FROM THE ENTITLEMENTS ENGINE (D-10),
     * resolved through plan, override, flag and default — not from a
     * number in this file. A generated image counts against the same
     * quota a person's own upload does, because it is the same
     * library.
     *
     * READ FROM THE TENANT-SIDE CATALOGUE PROJECTION, exactly as the
     * dashboard and the Copilot's gate read it. This was built with
     * the PLATFORM client and no catalogue source at all, which the
     * service refuses outright — so every generation through this
     * route answered 500 before it reached the gateway. The
     * isolation suite could not see it: it constructs the service
     * itself and supplies the ceiling directly, which is the right
     * shape for a domain test and leaves the WIRING untested. The
     * functional end-to-end flow is what found it.
     *
     * `entitlement_catalogue_snapshot` is the projection the
     * Configuration Service writes on activation; two sources for one
     * answer is how a limit comes out different on two surfaces.
     */
    storageLimitGb: await new EntitlementService({
      prisma: scopedFor(db),
      catalogueSource: new TenantCatalogueSource(scopedFor(db), currentEnvironment()),
      environment: currentEnvironment(),
    }).limit(caller.workspaceId, QUOTA_FEATURES.storageGb),
  });

  return new CreativeStudioService({
    db,
    workspaceId: caller.workspaceId,
    gateway: gateway(),
    uploads,
  });
}

export function registerCreativeRoutes(app: FastifyInstance): void {
  /*
   * AC-28.5 — the price BEFORE it is spent.
   *
   * A READ: it reserves nothing, writes no `ai_request` and moves no credit.
   * Gated on `assets.read` rather than on the upload permission, so a member
   * who may look at the library can be shown what a generation would cost.
   */
  route(
    app,
    'POST',
    '/v1/creative/quote',
    {
      scope: 'workspace',
      permission: READ_PERMISSION,
      rateLimit: 'ai.quote',
      confirmation: 'not_required',
    },
    async (req: FastifyRequest, reply: FastifyReply) => {
      const caller = await resolveCaller(req, reply, READ_PERMISSION);
      if (!caller) return reply;

      const parsed = quoteSchema.safeParse(req.body);
      if (!parsed.success) return reply.code(422).send({ error: { code: 'VALIDATION_FAILED' } });
      if (!findCreativeFormat(parsed.data.formatKey)) {
        return reply.code(422).send({ error: { code: 'VALIDATION_FAILED' } });
      }

      const facts = await workspaceFacts(caller.workspaceId);
      try {
        /*
         * PR 4 (D-635) — THE LIVE PRICE OF ONE IMAGE, and how many of the ones
         * asked for the credits pay for. Counts, never the wallet's balance: a
         * member who may look at the library is not shown the workspace's money.
         */
        const { eachMilli, coverage } = await withWorkspace(
          caller.workspaceId,
          async (db) => priceAndCoverage(db, caller.workspaceId, facts.planKey, parsed.data),
          { prisma: getPrisma() },
        );
        // THE ESTIMATE AND NOTHING ELSE. No provider, no model, no prompt.
        return reply.send({ estimateMilli: eachMilli.toString(), ...coverage });
      } catch (error: unknown) {
        return fail(reply, 'creative-quote', error);
      }
    },
  );

  /*
   * AC-28.1 … AC-28.8, PR 1 (D-597) — ONE GENERATION, AS A BACKGROUND JOB.
   *
   * The request writes the job and answers 202 at once; the image is made in
   * this process right after, and the recovery sweep (`scheduler.ts`) finishes
   * any job a restart left behind. Nothing waits on the provider here: on
   * staging the synchronous wait failed at 90 s (three 30 s attempts).
   */
  route(
    app,
    'POST',
    '/v1/creative/generate',
    {
      scope: 'workspace',
      permission: CREATE_PERMISSION,
      spendsCredits: true,
      idempotent: true,
      rateLimit: 'ai.generate',
      confirmation: 'not_required',
    },
    async (req: FastifyRequest, reply: FastifyReply) => {
      const caller = await resolveCaller(req, reply, creditSpendingPermissions(CREATE_PERMISSION));
      if (!caller) return reply;

      const parsed = generateSchema.safeParse(req.body);
      if (!parsed.success) return reply.code(422).send({ error: { code: 'VALIDATION_FAILED' } });

      /*
       * BEFORE THE QUERY. A brand outside the caller's scope must be
       * indistinguishable from one that does not exist, and a read that happens
       * first is a read that happened (docs/SECURITY.md §4.2).
       */
      if (!brandInScope(caller.brandScope, parsed.data.brandId)) {
        return reply.code(404).send({ error: { code: 'NOT_FOUND' } });
      }

      try {
        const facts = await workspaceFacts(caller.workspaceId);
        const body = parsed.data;
        const count: ImageCount = body.count ?? 1;
        const queue = () =>
          withWorkspace(
            caller.workspaceId,
            async (db) => {
              const jobs = new CreativeGenerationJobs({ db, workspaceId: caller.workspaceId });
              const ask = {
                brandId: body.brandId,
                requestedByUserId: caller.userId,
                brandScope: caller.brandScope,
                idempotencyKey: body.idempotencyKey,
              };
              /*
               * THE SAME PRESS SENT AGAIN is answered with its own jobs before
               * any price is looked at: it is not asking for anything new.
               */
              const already = await jobs.batch(ask);
              if (already.length > 0) return already;

              const agreed =
                body.expectedPriceMilli === undefined ? undefined : BigInt(body.expectedPriceMilli);
              if (agreed !== undefined) {
                await assertPriceAndCredits(db, caller.workspaceId, facts.planKey, {
                  formatKey: body.formatKey,
                  quality: body.quality,
                  count,
                  agreed,
                });
              }
              const queued = await jobs.enqueueBatch(
                {
                  ...ask,
                  brief: (body.brief ?? '').trim() || (body.product ?? ''),
                  formatKey: body.formatKey,
                  ...(body.quality ? { quality: body.quality } : {}),
                  ...(body.addLogo !== undefined ? { addLogo: body.addLogo } : {}),
                  ...(body.headline ? { headline: body.headline } : {}),
                  ...(body.colourBalance ? { colourBalance: body.colourBalance } : {}),
                  ...(body.contentVariantId ? { contentVariantId: body.contentVariantId } : {}),
                  ...(agreed !== undefined ? { agreedPriceMilli: agreed } : {}),
                  ...(body.mode
                    ? {
                        choice: {
                          mode: body.mode,
                          product: body.product,
                          styleKey: body.styleKey,
                          layoutKey: body.layoutKey,
                          badge: body.badge,
                          offered: await offeredChoices(db),
                        },
                      }
                    : {}),
                },
                count,
              );
              return queued.jobs;
            },
            { prisma: getPrisma() },
          );
        /*
         * TWO PRESSES AT THE SAME MOMENT race for the same key; the unique index
         * lets one through and the other is answered with the winner's jobs.
         */
        const jobs = await queue().catch((error: unknown) => {
          if ((error as { code?: unknown } | null)?.code === 'P2002') return queue();
          throw error;
        });

        const waiting = jobs.filter((job) => job.status === 'QUEUED').map((job) => job.id);
        if (waiting.length > 0) startCreativeJobs(caller.workspaceId, waiting, facts.planKey);
        // JOB IDS AND THEIR STATE. Never a model, a provider or a prompt.
        return reply.code(202).send({ jobId: jobs[0]!.id, job: jobs[0], jobs });
      } catch (error: unknown) {
        return fail(reply, 'creative-generate', error);
      }
    },
  );

  /* PR 1 (D-597) — one job's state, for the person who asked. */
  route(
    app,
    'GET',
    '/v1/creative/jobs/:id',
    {
      scope: 'workspace',
      permission: READ_PERMISSION,
      rateLimit: 'read',
      confirmation: 'not_required',
    },
    async (req: FastifyRequest, reply: FastifyReply) => {
      const caller = await resolveCaller(req, reply, READ_PERMISSION);
      if (!caller) return reply;
      const parsed = jobIdSchema.safeParse(req.params);
      if (!parsed.success) return reply.code(404).send({ error: { code: 'NOT_FOUND' } });
      try {
        const job = await withWorkspace(
          caller.workspaceId,
          async (db) =>
            new CreativeGenerationJobs({ db, workspaceId: caller.workspaceId }).get(
              parsed.data.id,
              {
                userId: caller.userId,
                brandScope: caller.brandScope,
              },
            ),
          { prisma: getPrisma() },
        );
        return reply.header('cache-control', 'no-store').send({ job });
      } catch (error: unknown) {
        return fail(reply, 'creative-job', error);
      }
    },
  );

  /* PR 1 (D-597) — the person's recent jobs on a brand (Studio page, the editor). */
  route(
    app,
    'GET',
    '/v1/creative/jobs',
    {
      scope: 'workspace',
      permission: READ_PERMISSION,
      rateLimit: 'read',
      confirmation: 'not_required',
    },
    async (req: FastifyRequest, reply: FastifyReply) => {
      const caller = await resolveCaller(req, reply, READ_PERMISSION);
      if (!caller) return reply;
      const parsed = recentSchema.safeParse(req.query);
      if (!parsed.success) return reply.code(422).send({ error: { code: 'VALIDATION_FAILED' } });
      if (!brandInScope(caller.brandScope, parsed.data.brandId)) {
        return reply.code(404).send({ error: { code: 'NOT_FOUND' } });
      }
      const variantIds = parsed.data.contentVariantIds
        ?.split(',')
        .map((id) => id.trim())
        .filter((id) => z.string().uuid().safeParse(id).success)
        .slice(0, 20);
      try {
        const jobs = await withWorkspace(
          caller.workspaceId,
          async (db) =>
            new CreativeGenerationJobs({ db, workspaceId: caller.workspaceId }).recent({
              userId: caller.userId,
              brandId: parsed.data.brandId,
              ...(variantIds ? { contentVariantIds: variantIds } : {}),
              unfinishedOnly: parsed.data.unfinished === '1',
            }),
          { prisma: getPrisma() },
        );
        return reply.header('cache-control', 'no-store').send({ jobs });
      } catch (error: unknown) {
        return fail(reply, 'creative-jobs', error);
      }
    },
  );
}

/** PR 4 — the photo styles and layouts on offer, from the activated `content` settings. */
async function offeredChoices(db: TenantScopedClient): Promise<OfferedChoices> {
  const policy = await new TenantContentPolicySource(db, currentEnvironment()).load();
  return { photoStyles: policy.photoStyles ?? [], imageLayouts: policy.imageLayouts ?? [] };
}

/**
 * PR 4 (D-635) — THE PRICE, READ FROM THE LIVE SETTINGS EVERY TIME (`fresh`),
 * and how many of the images asked for the workspace's free credits cover.
 */
async function priceAndCoverage(
  db: TenantScopedClient,
  workspaceId: string,
  planKey: string | null,
  ask: {
    readonly formatKey: string;
    readonly quality?: 'low' | 'medium' | 'high' | undefined;
    readonly count?: ImageCount | undefined;
  },
): Promise<{ eachMilli: bigint; coverage: ReturnType<typeof imagesCovered> }> {
  const format = findCreativeFormat(ask.formatKey);
  if (!format) throw new AppError('VALIDATION_FAILED', 'That output format is not offered.');
  const quote = await gateway().quote({
    workspaceId,
    taskKey: 'image.generate',
    planKey,
    fresh: true,
    input: {
      kind: 'image',
      prompt: '',
      count: 1,
      size: format.size,
      ...(ask.quality ? { quality: ask.quality } : {}),
    },
  });
  const wallet = await db.creditWallet.findFirst({
    where: { workspaceId },
    select: { balanceMilliCredits: true, reservedMilliCredits: true },
  });
  return {
    eachMilli: quote.estimateMilli,
    coverage: imagesCovered({
      count: ask.count ?? 1,
      eachMilli: quote.estimateMilli,
      availableMilli: wallet ? wallet.balanceMilliCredits - wallet.reservedMilliCredits : 0n,
    }),
  };
}

/**
 * PR 4 (D-635) — BEFORE ANYTHING STARTS: the price shown is still the price, and
 * the credits cover every image asked for. Otherwise nothing is queued, and the
 * answer says the new price, or how many the credits cover.
 */
async function assertPriceAndCredits(
  db: TenantScopedClient,
  workspaceId: string,
  planKey: string | null,
  ask: {
    readonly formatKey: string;
    readonly quality?: 'low' | 'medium' | 'high' | undefined;
    readonly count: ImageCount;
    readonly agreed: bigint;
  },
): Promise<void> {
  const { eachMilli, coverage } = await priceAndCoverage(db, workspaceId, planKey, ask);
  if (eachMilli !== ask.agreed) throw priceChanged(eachMilli);
  if (coverage.covered >= ask.count) return;
  if (coverage.covered === 0) {
    throw new AppError('INSUFFICIENT_CREDITS', 'The credits do not cover one image.');
  }
  throw new AppError('CONFLICT', 'The credits cover only some of the images.', {
    reason: 'CREDITS_COVER_SOME',
    covered: coverage.covered,
    offer: coverage.offer ?? 0,
  });
}

/**
 * A stored JSON array of strings, read defensively.
 *
 * The columns are `Json?`, so what comes back is whatever was written. A reader
 * that assumed an array of strings would throw while building a prompt.
 */
function stringArray(value: unknown): readonly string[] {
  if (!Array.isArray(value)) return [];
  return value.filter((entry): entry is string => typeof entry === 'string');
}

/**
 * One line of approved knowledge, in whichever language it was written.
 *
 * `body` is `{ ar?, en? }` and the boundary schema refuses one with neither, so
 * either half is a real line. English first only because the prompt's own
 * scaffolding is English; the CONTENT is the brand's, in the brand's language.
 */
function localizedLine(value: unknown): string {
  if (typeof value !== 'object' || value === null) return '';
  const record = value as Record<string, unknown>;
  const en = typeof record['en'] === 'string' ? record['en'] : '';
  const ar = typeof record['ar'] === 'string' ? record['ar'] : '';
  return (en || ar).slice(0, 300);
}

/**
 * PR 1 (D-597) — THE BRAND'S IDENTITY FOR A PROMPT (AC-28.1), read inside the
 * workspace so RLS constrains it. A request cannot supply a palette: the
 * point is that the image looks like THIS brand. Only APPROVED Brand Brain
 * knowledge, a handful of lines, through the one grounding layer (Q20, D9,
 * D-354): nothing at all when "Use Brand Brain" is off.
 */
export async function creativeIdentity(
  db: TenantScopedClient,
  brandId: string,
): Promise<BrandIdentityInput | null> {
  const brand = await db.brand.findFirst({
    where: { id: brandId, deletedAt: null },
    select: {
      id: true,
      name: true,
      industry: true,
      description: true,
      colorPalette: true,
      typography: true,
      primaryLogoAssetId: true,
      secondaryLogoAssetId: true,
      imageRules: true,
    },
  });
  if (!brand) return null;
  const lines = async (areas: readonly BrandKnowledgeArea[]) =>
    (
      await writingFactsInAreas(db, {
        brandId: brand.id,
        areas,
        maxItems: CREATIVE_KNOWLEDGE_LINES,
      })
    )
      .map((item) => localizedLine(item.body))
      .filter((line) => line !== '');
  const [knowledge, voice, doDont, logos] = await Promise.all([
    lines(CREATIVE_KNOWLEDGE_AREAS),
    lines(CREATIVE_VOICE_AREAS),
    lines(CREATIVE_DO_DONT_AREAS),
    brandLogos(db, brand.primaryLogoAssetId, brand.secondaryLogoAssetId),
  ]);
  return {
    name: brand.name,
    industry: brand.industry,
    description: brand.description,
    palette: stringArray(brand.colorPalette),
    typography: brandTypography(brand.typography),
    typographyStored: brand.typography,
    knowledge,
    voice,
    doDont,
    logos,
    imageRules: brand.imageRules,
  };
}

/**
 * PR B — THE BRAND'S OWN LOGO FILES, for the image. Only a logo the library
 * would publish: READY + CLEAN, an image, not deleted, in this workspace (RLS
 * and the explicit predicate). Anything else contributes nothing.
 */
async function brandLogos(
  db: TenantScopedClient,
  primaryId: string | null,
  secondaryId: string | null,
): Promise<{ primary: Uint8Array | null; secondary: Uint8Array | null }> {
  const read = async (assetId: string | null): Promise<Uint8Array | null> => {
    if (!assetId) return null;
    const asset = await db.asset.findFirst({
      where: {
        id: assetId,
        deletedAt: null,
        status: 'READY',
        scanStatus: 'CLEAN',
        kind: 'IMAGE',
      },
      select: { storageKey: true },
    });
    if (!asset) return null;
    return (await objectStore().get(asset.storageKey)) ?? null;
  };
  const [primary, secondary] = await Promise.all([read(primaryId), read(secondaryId)]);
  return { primary, secondary };
}

/**
 * PR 1 (D-597) — what a job run needs from this process. The requester's
 * authorization is read LIVE when the job runs: a person removed, or no
 * longer allowed to spend credits or upload, since asking gets nothing made.
 */
export function creativeJobHost(workspaceId: string, planKey: string | null): CreativeJobRunHost {
  return {
    workspaceId,
    planKey,
    inWorkspace: (fn) => withWorkspace(workspaceId, fn, { prisma: getPrisma() }),
    studioFor: (db) => creativeStudioFor({ workspaceId }, db),
    identityFor: creativeIdentity,
    offered: offeredChoices,
    refund: (input) => gateway().refundInFull({ workspaceId, ...input }),
    authorize: async (db, userId, brandId) => {
      const live = await resolveLiveAuthorization(db, workspaceId, userId);
      if (!live) return null;
      if (!maySpendCredits(live.permissionKeys, CREATE_PERMISSION)) return null;
      if (!brandInScope(live.brandScope, brandId)) return null;
      return {
        userId,
        permissionKeys: [CREATE_PERMISSION, READ_PERMISSION],
        brandScope: live.brandScope,
      };
    },
  };
}

/**
 * Start a job in this process, after the response. Never awaited by the
 * request and never throws: a run that dies here leaves the row QUEUED or
 * RUNNING, and the recovery sweep finishes it.
 */
export function startCreativeJob(workspaceId: string, jobId: string, planKey: string | null): void {
  void runAndLog(workspaceId, jobId, planKey);
}

/** Run one job to its end. Never throws. */
async function runAndLog(
  workspaceId: string,
  jobId: string,
  planKey: string | null,
): Promise<void> {
  try {
    const outcome = await runCreativeGenerationJob(creativeJobHost(workspaceId, planKey), jobId);
    log.info('creative job finished', { workspaceId, jobId, outcome });
  } catch (error: unknown) {
    log.error('creative job run failed', { workspaceId, jobId, ...internalErrorFields(error) });
  }
}

/**
 * PR 4 (D-635) — START THE IMAGES OF ONE PRESS. Side by side, but never more at
 * once than the workspace's plan lets run (`ai.budgets`, live): a fourth image
 * over that limit would fail as "busy" for no reason of the person's. Each is
 * its own job, so one that fails stops nothing.
 */
export function startCreativeJobs(
  workspaceId: string,
  jobIds: readonly string[],
  planKey: string | null,
): void {
  if (jobIds.length === 1) return startCreativeJob(workspaceId, jobIds[0]!, planKey);
  void (async () => {
    const status = await gateway()
      .budgetStatus(workspaceId, planKey)
      .catch(() => null);
    const limit = status?.limits.maxConcurrentRequests ?? null;
    const free =
      status && limit !== null
        ? Math.max(1, limit - status.usage.concurrentRequests)
        : jobIds.length;
    const waiting = [...jobIds];
    const lane = async () => {
      for (let id = waiting.shift(); id !== undefined; id = waiting.shift()) {
        await runAndLog(workspaceId, id, planKey);
      }
    };
    await Promise.all(Array.from({ length: Math.min(free, jobIds.length) }, lane));
  })();
}
