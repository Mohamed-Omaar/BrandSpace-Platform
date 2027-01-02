import { randomUUID } from 'node:crypto';
import type { PrismaClient } from '@prisma/client';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { withWorkspace, type TenantScopedClient } from '@brandspace/database';
import {
  AiGateway,
  MockProviderAdapter,
  type AiConfiguration,
  deterministicPng,
} from '@brandspace/ai-gateway';
import {
  AssetProcessingService,
  AssetUploadService,
  MockVirusScanner,
  TenantAssetPolicySource,
} from '@brandspace/assets';
import { CreditLedgerService, UsageService } from '@brandspace/entitlements';
import {
  CreativeGenerationJobs,
  CreativeStudioService,
  runCreativeGenerationJob,
  saveBrandColourBalance,
  type CreativeJobRunHost,
} from '@brandspace/creative';
import { measuredColourBalanceSchema } from '@brandspace/shared';
import { createObjectStore } from '@brandspace/storage';
import { appRoleClient, createIsolationFixtures, platformRoleClient } from './fixtures';
import type { IsolationFixtures } from './fixtures';

/**
 * 4b (D-627) — THE BRAND'S COLOUR BALANCE, AGAINST POSTGRESQL.
 *
 *   - "Save as the brand's default" writes `brand.colourBalance` and one
 *     `brand.colour_balance_updated` audit event; saving the same split again
 *     writes nothing;
 *   - TENANT ISOLATION: a member of workspace A saving to workspace B's brand
 *     gets the same NOT_FOUND as a brand that does not exist, and B's row is
 *     untouched;
 *   - without `brand.manage` it is refused, and nothing is written;
 *   - the CHECK `brand_colourBalance_valid` refuses 60/30/15 (and any other
 *     bad shape) even from the platform role, which RLS does not constrain;
 *   - an image job stores the target it was asked for and the balance measured
 *     on the made image, sends the balance line to the provider, and costs the
 *     same as the same image without a balance.
 */

let app: PrismaClient;
let platform: PrismaClient;
let fixtures: IsolationFixtures;
let mock: MockProviderAdapter;
let gateway: AiGateway;
const prompts: string[] = [];
/**
 * The next image is drawn from this seed instead of from its prompt. A brief
 * here is random, and about one drawing in forty comes out almost all white,
 * which rightly measures as no balance at all.
 */
let nextDrawing: string | null = null;

const inWs = <T>(workspaceId: string, fn: (db: TenantScopedClient) => Promise<T>) =>
  withWorkspace(workspaceId, fn as never, { prisma: app }) as Promise<T>;
const inA = <T>(fn: (db: TenantScopedClient) => Promise<T>) => inWs(fixtures.a.workspaceId, fn);

const MODEL_KEY = 'mock-image-d627';
const MANAGE = ['brand.read', 'brand.manage'];

function aiConfiguration(): AiConfiguration {
  return {
    providers: [
      {
        key: 'mock',
        baseUrl: 'https://mock.invalid',
        apiKeySecretRef: null,
        status: 'active',
        timeoutMs: 30_000,
      },
    ],
    models: [
      {
        key: MODEL_KEY,
        providerKey: 'mock',
        modality: 'image',
        qualityTier: 'balanced',
        status: 'available',
        disableSwitch: false,
      },
    ],
    costBases: [
      {
        modelKey: MODEL_KEY,
        inputCostPerUnitMicroMinor: 0,
        outputCostPerUnitMicroMinor: 40_000,
        costUnit: 'image',
        costCurrency: 'USD',
      },
    ],
    routingRules: [
      {
        taskKey: 'image.generate',
        scope: 'global',
        planKey: null,
        workspaceId: null,
        primaryModelKey: MODEL_KEY,
        fallbackModelKeys: [],
        timeoutMs: 10_000,
        maxCostPerRequestMinor: null,
        priority: 0,
        parameters: {
          temperature: 0.4,
          maxOutputTokens: 256,
          promptTemplateVersion: 1,
          persistOutput: false,
          outputRetentionDays: null,
        },
        retryPolicy: { maxAttempts: 1, backoff: 'none', initialDelayMs: 0, jitter: false },
        moderateInput: false,
        moderationModelKey: null,
      },
    ],
    creditRules: [
      {
        taskKey: 'image.generate',
        modelKey: MODEL_KEY,
        baseMilliCredits: 400,
        perUnitMilliCredits: 0,
        unit: 'image',
      },
    ],
    budgets: {
      defaults: {
        creditsPerDayMilli: null,
        creditsPerMonthMilli: null,
        maxConcurrentRequests: null,
      },
      perPlan: [],
    },
  };
}

/** Three palette colours: the colour balance applies. */
const IDENTITY = {
  name: 'Balance Alpha',
  industry: 'Coffee',
  description: 'A speciality roastery.',
  palette: ['#7935FE', '#FFDD15', '#111114'],
  typography: ['Inter'],
  knowledge: [],
};

/** The asset worker, in the test (as `pr1-creative-jobs.test.ts` does). */
async function scanQueued(workspaceId: string): Promise<void> {
  const queued = await inWs(workspaceId, (db) =>
    db.assetProcessingJob.findMany({ where: { stage: 'QUEUED' }, select: { id: true } }),
  );
  for (const job of queued) {
    await inWs(workspaceId, async (db) =>
      new AssetProcessingService({
        db,
        workspaceId,
        store: createObjectStore({ appEnv: 'test' }),
        policy: await new TenantAssetPolicySource(db, 'DEVELOPMENT').load(),
        scanner: new MockVirusScanner(),
      }).process(job.id),
    );
  }
}

function host(workspaceId: string, userId: string): CreativeJobRunHost {
  return {
    workspaceId,
    planKey: null,
    inWorkspace: (fn) => inWs(workspaceId, fn),
    studioFor: async (db) =>
      new CreativeStudioService({
        db,
        workspaceId,
        gateway,
        uploads: new AssetUploadService({
          db,
          workspaceId,
          store: createObjectStore({ appEnv: 'test' }),
          policy: await new TenantAssetPolicySource(db, 'DEVELOPMENT').load(),
          usage: new UsageService({ prisma: db as unknown as PrismaClient }),
          storageLimitGb: null,
        }),
      }),
    identityFor: async () => IDENTITY,
    refund: (input) => gateway.refundInFull({ workspaceId, ...input }),
    authorize: async () => ({
      userId,
      permissionKeys: ['assets.upload', 'assets.read'],
      brandScope: [],
    }),
    sleep: () => scanQueued(workspaceId),
  };
}

const saveA = (overrides: {
  brandId?: string;
  permissionKeys?: readonly string[];
  colourBalance?: unknown;
}) =>
  inA((db) =>
    saveBrandColourBalance(db, {
      workspaceId: fixtures.a.workspaceId,
      actorUserId: fixtures.a.userId,
      permissionKeys: overrides.permissionKeys ?? MANAGE,
      brandScope: [],
      brandId: overrides.brandId ?? fixtures.a.brandId,
      colourBalance: overrides.colourBalance ?? { main: 70, second: 20, accent: 10 },
    }),
  );

const audits = (workspaceId: string, brandId: string) =>
  platform.auditEvent.count({
    where: { workspaceId, action: 'brand.colour_balance_updated', resourceId: brandId },
  });
const stored = async (brandId: string) =>
  (
    await platform.brand.findUniqueOrThrow({
      where: { id: brandId },
      select: { colourBalance: true },
    })
  ).colourBalance;

beforeAll(async () => {
  app = appRoleClient();
  platform = platformRoleClient();
  fixtures = await createIsolationFixtures(app);

  const ledger = new CreditLedgerService({ prisma: platform });
  mock = new MockProviderAdapter({});
  const generateImage = mock.generateImage.bind(mock);
  mock.generateImage = async (request, ctx) => {
    prompts.push(request.prompt);
    const result = await generateImage(request, ctx);
    if (nextDrawing === null) return result;
    const drawn = deterministicPng(nextDrawing, request.size);
    nextDrawing = null;
    return {
      ...result,
      images: [
        {
          ref: result.imageRefs[0]!,
          base64: Buffer.from(drawn.bytes).toString('base64'),
          mimeType: drawn.mimeType,
          width: drawn.width,
          height: drawn.height,
        },
      ],
    };
  };
  gateway = new AiGateway({
    prisma: platform,
    ledger,
    adapters: new Map([['mock', mock]]),
    configuration: { load: async () => aiConfiguration() },
    credentials: { resolve: async () => null },
    environment: 'DEVELOPMENT',
  });
  await platform.creditWallet.upsert({
    where: { workspaceId: fixtures.a.workspaceId },
    create: { workspaceId: fixtures.a.workspaceId },
    update: {},
  });
  await ledger.grant({
    workspaceId: fixtures.a.workspaceId,
    source: 'PLAN_GRANT',
    credits: 5_000,
    reason: 'd627 colour balance allowance',
    idempotencyKey: `d627-grant-${fixtures.a.workspaceId}`,
  });
}, 90_000);

afterAll(async () => {
  await app?.$disconnect();
  await platform?.$disconnect();
});

describe('D-627 · saving the brand default', () => {
  it('writes the split and one audit event; the same split again writes nothing', async () => {
    const before = await audits(fixtures.a.workspaceId, fixtures.a.brandId);
    const first = await saveA({ colourBalance: { main: 70, second: 20, accent: 10 } });
    expect(first.outcome).toBe('saved');
    expect(await stored(fixtures.a.brandId)).toEqual({ main: 70, second: 20, accent: 10 });
    expect(await audits(fixtures.a.workspaceId, fixtures.a.brandId)).toBe(before + 1);

    const event = await platform.auditEvent.findFirstOrThrow({
      where: {
        workspaceId: fixtures.a.workspaceId,
        action: 'brand.colour_balance_updated',
        resourceId: fixtures.a.brandId,
      },
      orderBy: { occurredAt: 'desc' },
    });
    expect(event.actorId).toBe(fixtures.a.userId);
    expect(event.after).toEqual({ colourBalance: { main: 70, second: 20, accent: 10 } });

    // Idempotent: the same split is "unchanged", with no second event.
    const again = await saveA({ colourBalance: { main: 70, second: 20, accent: 10 } });
    expect(again.outcome).toBe('unchanged');
    expect(await audits(fixtures.a.workspaceId, fixtures.a.brandId)).toBe(before + 1);

    // A different split is a change, audited with the one before it.
    await saveA({ colourBalance: { main: 50, second: 30, accent: 20 } });
    expect(await stored(fixtures.a.brandId)).toEqual({ main: 50, second: 30, accent: 20 });
    expect(await audits(fixtures.a.workspaceId, fixtures.a.brandId)).toBe(before + 2);
  });

  it('another workspace’s brand is the same NOT_FOUND as a brand that does not exist', async () => {
    const bBefore = await stored(fixtures.b.brandId);
    const bAudits = await audits(fixtures.b.workspaceId, fixtures.b.brandId);
    const crossTenant = await saveA({ brandId: fixtures.b.brandId }).catch(
      (error: unknown) => error,
    );
    const miss = await saveA({ brandId: randomUUID() }).catch((error: unknown) => error);

    expect(crossTenant).toMatchObject({ code: 'NOT_FOUND' });
    // Identical in every visible respect: no "forbidden" that would confirm it exists.
    expect({
      code: (crossTenant as { code: string }).code,
      message: (crossTenant as Error).message,
    }).toEqual({ code: (miss as { code: string }).code, message: (miss as Error).message });
    expect(await stored(fixtures.b.brandId)).toEqual(bBefore);
    expect(await audits(fixtures.b.workspaceId, fixtures.b.brandId)).toBe(bAudits);
    // And nothing was written to A's trail about B's brand either.
    expect(await audits(fixtures.a.workspaceId, fixtures.b.brandId)).toBe(0);
  });

  it('a brand outside the member’s scope reads as the same miss', async () => {
    const outOfScope = await inA((db) =>
      saveBrandColourBalance(db, {
        workspaceId: fixtures.a.workspaceId,
        actorUserId: fixtures.a.userId,
        permissionKeys: MANAGE,
        brandScope: [randomUUID()],
        brandId: fixtures.a.brandId,
        colourBalance: { main: 60, second: 30, accent: 10 },
      }),
    ).catch((error: unknown) => error);
    expect(outOfScope).toMatchObject({ code: 'NOT_FOUND' });
  });

  it('is refused without brand.manage, and nothing is written', async () => {
    const value = await stored(fixtures.a.brandId);
    const count = await audits(fixtures.a.workspaceId, fixtures.a.brandId);
    await expect(
      saveA({
        permissionKeys: ['brand.read', 'assets.upload'],
        colourBalance: { main: 60, second: 30, accent: 10 },
      }),
    ).rejects.toMatchObject({ code: 'FORBIDDEN' });
    expect(await stored(fixtures.a.brandId)).toEqual(value);
    expect(await audits(fixtures.a.workspaceId, fixtures.a.brandId)).toBe(count);
  });

  it('refuses a split that is not valid before it reaches the database', async () => {
    await expect(
      saveA({ colourBalance: { main: 60, second: 30, accent: 15 } }),
    ).rejects.toMatchObject({ code: 'VALIDATION_FAILED' });
  });
});

describe('D-627 · the CHECK holds the rule in the database itself', () => {
  it.each([
    ['60/30/15 (sum 105)', { main: 60, second: 30, accent: 15 }],
    ['62/28/10 (not a multiple of 5)', { main: 62, second: 28, accent: 10 }],
    ['an extra key', { main: 60, second: 30, accent: 10, extra: 0 }],
    ['a string share', { main: '60', second: 30, accent: 10 }],
    ['a negative share', { main: 110, second: -5, accent: -5 }],
    ['an array', [60, 30, 10]],
  ])('refuses %s, even from the platform role', async (_label, value) => {
    await expect(
      platform.brand.update({
        where: { id: fixtures.a.brandId },
        data: { colourBalance: value as never },
      }),
    ).rejects.toThrow(/brand_colourBalance_valid/);
  });

  /*
   * A KEY MISSING IS REFUSED BY THE DATABASE TOO (owner amendment, 2026-12-05).
   * Without `?& ARRAY['main','second','accent']` a missing key made the CHECK's
   * conditions NULL, and a CHECK whose result is NULL passes; this test used to
   * pin that gap ("KNOWN GAP: … lets a split with a key missing through").
   */
  it('the CHECK refuses a split with a key missing', async () => {
    const before = await stored(fixtures.a.brandId);
    for (const colourBalance of [{ main: 70, second: 30 }, { main: 100 }, {}]) {
      await expect(
        platform.brand.update({ where: { id: fixtures.a.brandId }, data: { colourBalance } }),
      ).rejects.toThrow(/brand_colourBalance_valid/);
    }
    expect(await stored(fixtures.a.brandId)).toEqual(before);
  });

  it('refuses 60/30/15 from the application role inside the workspace too', async () => {
    await expect(
      inA((db) =>
        db.brand.update({
          where: { id: fixtures.a.brandId },
          data: { colourBalance: { main: 60, second: 30, accent: 15 } },
        }),
      ),
    ).rejects.toThrow(/brand_colourBalance_valid/);
  });

  it('accepts a valid split and NULL', async () => {
    await platform.brand.update({
      where: { id: fixtures.a.brandId },
      data: { colourBalance: { main: 100, second: 0, accent: 0 } },
    });
    expect(await stored(fixtures.a.brandId)).toEqual({ main: 100, second: 0, accent: 0 });
    await platform.brand.update({
      where: { id: fixtures.a.brandId },
      data: { colourBalance: { main: 60, second: 30, accent: 10 } },
    });
  });
});

describe('D-627 · an image job stores its target and the measured balance', () => {
  const enqueue = (colourBalance?: { main: number; second: number; accent: number }) =>
    inA((db) =>
      new CreativeGenerationJobs({ db, workspaceId: fixtures.a.workspaceId }).enqueue({
        brandId: fixtures.a.brandId,
        requestedByUserId: fixtures.a.userId,
        brandScope: [],
        idempotencyKey: `d627-${randomUUID()}`,
        // A distinct brief per job: the deterministic provider draws the same
        // bytes for the same prompt, and the library refuses a duplicate file.
        brief: `A cup on a table (${randomUUID().slice(0, 8)}).`,
        formatKey: 'square',
        ...(colourBalance ? { colourBalance } : {}),
      }),
    );

  it('target on the row at once; measured after the run; both in the view', async () => {
    const { job } = await enqueue({ main: 60, second: 30, accent: 10 });
    expect(job.colourBalance).toEqual({ main: 60, second: 30, accent: 10 });
    expect(job.colourBalanceMeasured).toBeNull();

    nextDrawing = 'd627-in-the-brand-colours';
    const before = prompts.length;
    const outcome = await runCreativeGenerationJob(
      host(fixtures.a.workspaceId, fixtures.a.userId),
      job.id,
    );
    expect(outcome).toBe('succeeded');

    const row = await platform.creativeGenerationJob.findUniqueOrThrow({ where: { id: job.id } });
    expect(row.colourBalance).toEqual({ main: 60, second: 30, accent: 10 });
    // The deterministic image is drawn in the approved palette, so its colours count.
    expect(measuredColourBalanceSchema.safeParse(row.colourBalanceMeasured).success).toBe(true);

    const view = await inA((db) =>
      new CreativeGenerationJobs({ db, workspaceId: fixtures.a.workspaceId }).get(job.id, {
        userId: fixtures.a.userId,
        brandScope: [],
      }),
    );
    expect(view.colourBalance).toEqual({ main: 60, second: 30, accent: 10 });
    expect(view.colourBalanceMeasured).toEqual(row.colourBalanceMeasured);

    // The provider was asked for the balance in one plain line.
    expect(prompts.slice(before).join('\n')).toContain(
      'Colour balance: about 60% of the image area in #7935FE (backgrounds and large surfaces), 30% in #FFDD15, 10% in #111114 (small details);',
    );

    // Another workspace cannot read the job, or its balance.
    await expect(
      inWs(fixtures.b.workspaceId, (db) =>
        new CreativeGenerationJobs({ db, workspaceId: fixtures.b.workspaceId }).get(job.id, {
          userId: fixtures.a.userId,
          brandScope: [],
        }),
      ),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' });
  });

  it('no balance asked for: nothing stored, nothing measured, no line; the same price', async () => {
    const withBalance = await enqueue({ main: 70, second: 20, accent: 10 });
    const without = await enqueue();
    expect(without.job.colourBalance).toBeNull();

    const before = prompts.length;
    await runCreativeGenerationJob(host(fixtures.a.workspaceId, fixtures.a.userId), without.job.id);
    expect(prompts.slice(before).join('\n')).not.toContain('Colour balance');
    await runCreativeGenerationJob(
      host(fixtures.a.workspaceId, fixtures.a.userId),
      withBalance.job.id,
    );

    const plain = await platform.creativeGenerationJob.findUniqueOrThrow({
      where: { id: without.job.id },
    });
    const balanced = await platform.creativeGenerationJob.findUniqueOrThrow({
      where: { id: withBalance.job.id },
    });
    expect(plain.colourBalance).toBeNull();
    expect(plain.colourBalanceMeasured).toBeNull();
    expect(plain.status).toBe('SUCCEEDED');
    expect(balanced.status).toBe('SUCCEEDED');
    // Colour balance adds no credits.
    expect(balanced.creditsChargedMilli).toBe(plain.creditsChargedMilli);
  });

  it('an invalid balance is refused at enqueue and no job is written', async () => {
    const count = await platform.creativeGenerationJob.count({
      where: { workspaceId: fixtures.a.workspaceId },
    });
    await expect(enqueue({ main: 60, second: 30, accent: 15 })).rejects.toMatchObject({
      code: 'VALIDATION_FAILED',
    });
    expect(
      await platform.creativeGenerationJob.count({
        where: { workspaceId: fixtures.a.workspaceId },
      }),
    ).toBe(count);
  });
});
