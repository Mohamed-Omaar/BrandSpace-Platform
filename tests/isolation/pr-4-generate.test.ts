import { randomUUID } from 'node:crypto';
import type { PrismaClient } from '@prisma/client';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { withWorkspace, type TenantScopedClient } from '@brandspace/database';
import {
  AI_USAGE_READ_PERMISSION,
  AiUsageExplorer,
  AiGateway,
  MockProviderAdapter,
  type AiConfiguration,
} from '@brandspace/ai-gateway';
import {
  AssetProcessingService,
  AssetUploadService,
  MockVirusScanner,
  TenantAssetPolicySource,
} from '@brandspace/assets';
import { CreditLedgerService, UsageService } from '@brandspace/entitlements';
import {
  CREATIVE_JOB_MAX_ATTEMPTS,
  CreativeGenerationJobs,
  CreativeStudioService,
  findDueCreativeRefunds,
  finishCreativeRefund,
  runCreativeGenerationJob,
  type CreativeChoiceInput,
  type CreativeJobRunHost,
  type CreativeJobView,
  type OfferedChoices,
} from '@brandspace/creative';
import { createObjectStore } from '@brandspace/storage';
import { defaultPayload } from '@brandspace/config';
import { parseContentPolicy } from '@brandspace/content';
import type { ImageCount } from '@brandspace/shared';
import { appRoleClient, createIsolationFixtures, platformRoleClient } from './fixtures';
import type { IsolationFixtures } from './fixtures';

/**
 * PR 4 (D-635) — GENERATE: EACH IMAGE PAYS FOR ITSELF, ONCE, AND ONLY IF IT IS
 * DELIVERED. The owner's five points (2027-01-02), against the real database,
 * the real ledger and the real gateway:
 *
 *   1. the refund is DUE in the same write that fails the image, and the clean-up
 *      never deletes a job whose refund is still due;
 *   2. a retry after a crash never charges twice, a refund is never given twice;
 *   3. 2 or 4 images each succeed, fail, are charged and refunded on their own;
 *   5. a price that rose after the screen showed it charges nobody.
 *
 * (Point 4, the layouts, is `tests/unit/pr-4-image-layouts*.test.ts`.)
 */

let app: PrismaClient;
let platform: PrismaClient;
let fixtures: IsolationFixtures;
let mock: MockProviderAdapter;
let gateway: AiGateway;
/** What one image costs now, in milli-credits. */
let price = 400;

const MODEL_KEY = 'mock-image-pr4';
const inWs = <T>(workspaceId: string, fn: (db: TenantScopedClient) => Promise<T>) =>
  withWorkspace(workspaceId, fn as never, { prisma: app }) as Promise<T>;
const inA = <T>(fn: (db: TenantScopedClient) => Promise<T>) => inWs(fixtures.a.workspaceId, fn);

const policy = parseContentPolicy(defaultPayload('content'));
const OFFERED: OfferedChoices = {
  photoStyles: policy.photoStyles!,
  imageLayouts: policy.imageLayouts!,
};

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
        baseMilliCredits: price,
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

const IDENTITY = {
  name: 'Creative Alpha',
  industry: 'Coffee',
  description: 'A speciality roastery.',
  palette: ['#7935FE', '#FFDD15', '#111114'],
  typography: ['Inter'],
  knowledge: [],
  imageRules: ['No plastic cups'],
};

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

const store = () => createObjectStore({ appEnv: 'test' });

function host(changes: Partial<CreativeJobRunHost> = {}): CreativeJobRunHost {
  const workspaceId = fixtures.a.workspaceId;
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
          store: store(),
          policy: await new TenantAssetPolicySource(db, 'DEVELOPMENT').load(),
          usage: new UsageService({ prisma: db as unknown as PrismaClient }),
          storageLimitGb: null,
        }),
      }),
    identityFor: async () => IDENTITY,
    offered: async () => OFFERED,
    refund: (input) => gateway.refundInFull({ workspaceId, ...input }),
    authorize: async () => ({
      userId: fixtures.a.userId,
      permissionKeys: ['assets.upload', 'assets.read'],
      brandScope: [],
    }),
    sleep: () => scanQueued(workspaceId),
    ...changes,
  };
}

/** A host whose image is made and charged, and then cannot be put together. */
const losesTheImage = (changes: Partial<CreativeJobRunHost> = {}) =>
  host({
    identityFor: async () => ({
      ...IDENTITY,
      // Not an image: placing it throws, after the charge.
      logos: { primary: new Uint8Array([1, 2, 3]), secondary: null },
    }),
    ...changes,
  });

/** A host whose process dies (every database call fails) once `dead()` says so. */
const dies = (dead: () => boolean, from: CreativeJobRunHost = host()): CreativeJobRunHost => ({
  ...from,
  inWorkspace: async (fn) => {
    if (dead()) throw new Error('the process died');
    return from.inWorkspace(fn);
  },
});

const press = (
  count: ImageCount = 1,
  changes: {
    key?: string;
    choice?: Partial<CreativeChoiceInput>;
    headline?: string | null;
    colourBalance?: { main: number; second: number; accent: number };
    agreedPriceMilli?: bigint;
  } = {},
) => {
  const product = `قهوة سعودية ${randomUUID().slice(0, 8)}`;
  return inA((db) =>
    new CreativeGenerationJobs({ db, workspaceId: fixtures.a.workspaceId }).enqueueBatch(
      {
        brandId: fixtures.a.brandId,
        requestedByUserId: fixtures.a.userId,
        brandScope: [],
        idempotencyKey: changes.key ?? `pr4-${randomUUID()}`,
        brief: product,
        formatKey: 'square',
        headline: changes.headline,
        colourBalance: changes.colourBalance,
        agreedPriceMilli: changes.agreedPriceMilli ?? BigInt(price),
        choice: {
          mode: 'product',
          product,
          styleKey: 'morning-light',
          offered: OFFERED,
          ...changes.choice,
        },
      },
      count,
    ),
  );
};

const one = async (changes: Parameters<typeof press>[1] = {}): Promise<CreativeJobView> =>
  (await press(1, changes)).jobs[0]!;

const jobRow = (id: string) => platform.creativeGenerationJob.findUniqueOrThrow({ where: { id } });
const balance = async () =>
  (
    await platform.creditWallet.findUniqueOrThrow({
      where: { workspaceId: fixtures.a.workspaceId },
    })
  ).balanceMilliCredits;
const imageCalls = () => mock.calls.filter((call) => call.operation === 'generateImage').length;
/** The ledger's own rows for one image: what was charged, what was given back. */
async function ledgerOf(jobId: string): Promise<{ charged: bigint[]; refunded: bigint[] }> {
  const { idempotencyKey } = await jobRow(jobId);
  const request = await platform.aiRequest.findUnique({
    where: { idempotencyKey: `creative-studio:${idempotencyKey}` },
  });
  if (!request?.creditReservationId) return { charged: [], refunded: [] };
  const rows = await platform.creditTransaction.findMany({
    where: { reservationId: request.creditReservationId },
  });
  const of = (type: string) =>
    rows.filter((row) => row.type === type).map((row) => row.amountMilliCredits);
  return { charged: of('USAGE_CHARGE'), refunded: of('REFUND') };
}
/** Make a claim look silent for 20 minutes, as the recovery sweep finds it. */
const silent = (id: string) =>
  platform.creativeGenerationJob.update({
    where: { id },
    data: { startedAt: new Date(Date.now() - 20 * 60_000) },
  });
const rerun = (id: string, from = host()) =>
  runCreativeGenerationJob(from, id, { staleBefore: new Date(Date.now() - 15 * 60_000) });

beforeAll(async () => {
  app = appRoleClient();
  platform = platformRoleClient();
  fixtures = await createIsolationFixtures(app);
  const ledger = new CreditLedgerService({ prisma: platform });
  mock = new MockProviderAdapter({});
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
    reason: 'pr4 allowance',
    idempotencyKey: `pr4-grant-${fixtures.a.workspaceId}`,
  });
}, 90_000);

afterAll(async () => {
  await app?.$disconnect();
  await platform?.$disconnect();
});

describe('PR 4 · 1. the refund is due in the same write that fails the image', () => {
  it('an image charged and then lost is FAILED and DUE together, whoever refunds it', async () => {
    const before = await balance();
    const job = await one();
    // The process dies on the very next step after the write that fails the job.
    let failed = false;
    const from = losesTheImage({
      refund: async () => {
        failed = true;
        throw new Error('the process died before the refund');
      },
    });
    expect(await runCreativeGenerationJob(from, job.id)).toBe('failed');
    expect(failed).toBe(true);

    const row = await jobRow(job.id);
    expect(row).toMatchObject({
      status: 'FAILED',
      failureReason: 'generation_failed',
      refundState: 'DUE',
      creditsRefundedMilli: null,
      creditsChargedMilli: 400n,
    });
    expect(row.aiRequestId).not.toBeNull();
    expect(before - (await balance())).toBe(400n);

    // The sweep finds it and gives the credits back.
    const due = await findDueCreativeRefunds(platform as never, { limit: 500 });
    expect(due.map((entry) => entry.id)).toContain(job.id);
    expect(await finishCreativeRefund(host(), job.id)).toBe(true);
    expect(await balance()).toBe(before);
    expect(await jobRow(job.id)).toMatchObject({
      refundState: 'DONE',
      creditsRefundedMilli: 400n,
    });
    expect(
      await platform.auditEvent.count({
        where: { resourceId: job.id, action: 'creative.generation.refunded' },
      }),
    ).toBe(1);
  });

  it('the clean-up never deletes a job whose refund is still due, and does once it is given', async () => {
    const job = await one();
    await runCreativeGenerationJob(
      losesTheImage({ refund: () => Promise.reject(new Error('later')) }),
      job.id,
    );
    const purge = () =>
      inA((db) =>
        new CreativeGenerationJobs({ db, workspaceId: fixtures.a.workspaceId }).purgeExpired({
          expiryFrom: () => new Date(0), // everything finished has expired
          limit: 500,
        }),
      );
    await purge();
    expect((await jobRow(job.id)).refundState).toBe('DUE');
    await finishCreativeRefund(host(), job.id);
    await purge();
    expect(await platform.creativeGenerationJob.findUnique({ where: { id: job.id } })).toBeNull();
  });

  it('a job the sweep gives up on is owed its charge in the same write too', async () => {
    const before = await balance();
    const job = await one();
    // Charged, then the process dies before the image is stored.
    const calls = imageCalls();
    await expect(
      runCreativeGenerationJob(
        dies(() => imageCalls() > calls),
        job.id,
      ),
    ).rejects.toThrow('the process died');
    await platform.creativeGenerationJob.update({
      where: { id: job.id },
      data: { attempts: CREATIVE_JOB_MAX_ATTEMPTS },
    });
    expect(before - (await balance())).toBe(400n);
    const gaveUp = await inA((db) =>
      new CreativeGenerationJobs({ db, workspaceId: fixtures.a.workspaceId }).fail(
        { id: job.id, attempts: CREATIVE_JOB_MAX_ATTEMPTS },
        'stuck_timeout',
      ),
    );
    expect(gaveUp).toBe(true);
    expect(await jobRow(job.id)).toMatchObject({
      failureReason: 'stuck_timeout',
      refundState: 'DUE',
    });
    await finishCreativeRefund(host(), job.id);
    expect(await balance()).toBe(before);
  });

  it('an image the check refuses after the charge is given back', async () => {
    const before = await balance();
    const job = await one();
    const outcome = await runCreativeGenerationJob(
      host({
        sleep: async () => {
          const { assetId } = await jobRow(job.id);
          await platform.asset.update({
            where: { id: assetId! },
            data: { status: 'QUARANTINED', scanStatus: 'INFECTED' },
          });
        },
      }),
      job.id,
    );
    expect(outcome).toBe('failed');
    expect(await jobRow(job.id)).toMatchObject({
      failureReason: 'image_not_checked',
      refundState: 'DONE',
      creditsRefundedMilli: 400n,
    });
    expect(await balance()).toBe(before);
  });

  it('an image that was never charged is owed nothing', async () => {
    const before = await balance();
    const job = await one();
    mock.program({ failWith: 'PROVIDER_UNAVAILABLE', times: 5 });
    expect(await runCreativeGenerationJob(host(), job.id)).toBe('failed');
    mock.reset();
    expect(await jobRow(job.id)).toMatchObject({ status: 'FAILED', refundState: null });
    expect(await balance()).toBe(before);
  });
});

describe('PR 4 · 2. never charged twice, never refunded twice', () => {
  it('a crash between the charge and the save: one provider call, one charge, one refund', async () => {
    const before = await balance();
    const job = await one();
    const calls = imageCalls();
    await expect(
      runCreativeGenerationJob(
        dies(() => imageCalls() > calls),
        job.id,
      ),
    ).rejects.toThrow('the process died');
    expect((await jobRow(job.id)).status).toBe('RUNNING');
    expect(before - (await balance())).toBe(400n);

    await silent(job.id);
    expect(await rerun(job.id)).toBe('failed');
    expect(imageCalls()).toBe(calls + 1);
    expect(await ledgerOf(job.id)).toEqual({ charged: [-400n], refunded: [400n] });
    expect(await jobRow(job.id)).toMatchObject({ refundState: 'DONE', attempts: 2 });
    expect(await balance()).toBe(before);

    // The Control Center shows it: the credits given back, and what it cost us.
    const explorer = new AiUsageExplorer({ prisma: platform });
    const operator = {
      platformUserId: crypto.randomUUID(),
      permissionKeys: [AI_USAGE_READ_PERMISSION],
    };
    const request = await platform.aiRequest.findUniqueOrThrow({
      where: { idempotencyKey: `creative-studio:${(await jobRow(job.id)).idempotencyKey}` },
    });
    const report = await explorer.refunds(operator);
    expect(report.latest.find((row) => row.requestId === request.id)).toMatchObject({
      creditsRefundedMilli: 400n,
      providerCostMicroMinor: request.providerCostMicroMinor,
    });
    expect(report.count).toBeGreaterThanOrEqual(report.latest.length);
    expect((await explorer.request(operator, request.id)).creditsRefundedMilli).toBe(400n);
    await expect(explorer.refunds({ ...operator, permissionKeys: [] })).rejects.toMatchObject({
      code: 'FORBIDDEN',
    });
  });

  it('a crash after the save: the image is kept, charged once, and says what it cost', async () => {
    const before = await balance();
    const job = await one();
    const calls = imageCalls();
    const from = host();
    let steps = 0;
    await expect(
      runCreativeGenerationJob(
        dies(() => {
          // Claim, prepare, check, save; then the process dies.
          steps += 1;
          return steps > 4;
        }, from),
        job.id,
      ),
    ).rejects.toThrow('the process died');
    await silent(job.id);
    expect(await rerun(job.id)).toBe('succeeded');
    expect(imageCalls()).toBe(calls + 1);
    expect(await ledgerOf(job.id)).toEqual({ charged: [-400n], refunded: [] });
    expect(await jobRow(job.id)).toMatchObject({
      status: 'SUCCEEDED',
      creditsChargedMilli: 400n,
      refundState: null,
    });
    expect(before - (await balance())).toBe(400n);
  });

  it('a crash between giving the credits back and writing it down gives them back once', async () => {
    const before = await balance();
    const job = await one();
    const real = host();
    await runCreativeGenerationJob(
      losesTheImage({
        refund: async (input) => {
          await real.refund(input);
          throw new Error('the process died after the refund');
        },
      }),
      job.id,
    );
    expect(await balance()).toBe(before);
    expect((await jobRow(job.id)).refundState).toBe('DUE');
    expect(await finishCreativeRefund(host(), job.id)).toBe(true);
    // The whole amount is written down, though this call moved nothing.
    expect(await jobRow(job.id)).toMatchObject({
      refundState: 'DONE',
      creditsRefundedMilli: 400n,
    });
    expect((await ledgerOf(job.id)).refunded).toEqual([400n]);
    expect(await balance()).toBe(before);
  });

  it('two sweeps at once give one refund, recorded once', async () => {
    const before = await balance();
    const job = await one();
    await runCreativeGenerationJob(
      losesTheImage({ refund: () => Promise.reject(new Error('later')) }),
      job.id,
    );
    const given = await Promise.all([
      finishCreativeRefund(host(), job.id),
      finishCreativeRefund(host(), job.id),
      finishCreativeRefund(host(), job.id),
    ]);
    expect(given.filter(Boolean)).toHaveLength(1);
    expect((await ledgerOf(job.id)).refunded).toEqual([400n]);
    expect(await balance()).toBe(before);
    expect(
      await platform.auditEvent.count({
        where: { resourceId: job.id, action: 'creative.generation.refunded' },
      }),
    ).toBe(1);
  });

  it('a run that was overtaken after its job was given up on still has its charge returned', async () => {
    const before = await balance();
    const job = await one();
    const outcome = await runCreativeGenerationJob(
      host({
        identityFor: async () => {
          // While this run works, the sweep gives the job up (not yet charged).
          await inA((db) =>
            new CreativeGenerationJobs({ db, workspaceId: fixtures.a.workspaceId }).fail(
              { id: job.id },
              'stuck_timeout',
            ),
          ).catch(() => false);
          return IDENTITY;
        },
      }),
      job.id,
    );
    expect(outcome).toBe('skipped');
    expect(await jobRow(job.id)).toMatchObject({ status: 'FAILED', refundState: 'DONE' });
    expect(await balance()).toBe(before);
  });
});

describe('PR 4 · 3. two or four images, each on its own', () => {
  it('four images: two arrive, one is refused by the model, one is lost; each is settled alone', async () => {
    const before = await balance();
    const { jobs, created } = await press(4);
    expect(created).toBe(true);
    expect(jobs).toHaveLength(4);
    expect(new Set(jobs.map((job) => job.batchId)).size).toBe(1);
    expect(new Set(jobs.map((job) => job.id)).size).toBe(4);

    expect(await runCreativeGenerationJob(host(), jobs[0]!.id)).toBe('succeeded');
    mock.program({ failWith: 'PROVIDER_UNAVAILABLE', times: 5 });
    expect(await runCreativeGenerationJob(host(), jobs[1]!.id)).toBe('failed');
    mock.reset();
    expect(await runCreativeGenerationJob(losesTheImage(), jobs[2]!.id)).toBe('failed');
    expect(await runCreativeGenerationJob(host(), jobs[3]!.id)).toBe('succeeded');

    const rows = await Promise.all(jobs.map((job) => jobRow(job.id)));
    expect(rows.map((row) => [row.status, row.refundState])).toEqual([
      ['SUCCEEDED', null],
      ['FAILED', null],
      ['FAILED', 'DONE'],
      ['SUCCEEDED', null],
    ]);
    // Two delivered, two paid for; two different pictures.
    expect(before - (await balance())).toBe(800n);
    expect(rows[0]!.assetId).not.toBe(rows[3]!.assetId);
    expect(rows[0]!.brandCheck).toMatchObject({ logo: null, headlineContrast: null });
  });

  it('the same press sent twice, even at once, is the same four images', async () => {
    const key = `pr4-${randomUUID()}`;
    const first = await press(4, { key });
    const again = await press(4, { key });
    expect(again.created).toBe(false);
    expect(again.jobs.map((job) => job.id)).toEqual(first.jobs.map((job) => job.id));

    const raced = `pr4-${randomUUID()}`;
    await Promise.allSettled([press(2, { key: raced }), press(2, { key: raced })]);
    expect(
      await platform.creativeGenerationJob.count({
        where: { idempotencyKey: { startsWith: raced } },
      }),
    ).toBe(2);
  });
});

describe('PR 4 · 5. the price shown is the most anyone is charged', () => {
  it('a price that rose before the image started charges nothing and calls nobody', async () => {
    const before = await balance();
    const job = await one({ agreedPriceMilli: 400n });
    const calls = imageCalls();
    price = 900;
    try {
      expect(await runCreativeGenerationJob(host(), job.id)).toBe('failed');
    } finally {
      price = 400;
    }
    expect(await jobRow(job.id)).toMatchObject({
      failureReason: 'price_changed',
      refundState: null,
    });
    expect(imageCalls()).toBe(calls);
    expect(await balance()).toBe(before);
  });

  it('a price that fell is simply charged', async () => {
    const before = await balance();
    const job = await one({ agreedPriceMilli: 400n });
    price = 300;
    try {
      expect(await runCreativeGenerationJob(host(), job.id)).toBe('succeeded');
    } finally {
      price = 400;
    }
    expect(before - (await balance())).toBe(300n);
  });
});

describe('PR 4 · what was chosen is used or refused, never dropped', () => {
  const refused = (changes: Parameters<typeof press>[1]) =>
    expect(press(1, changes)).rejects.toMatchObject({ code: 'VALIDATION_FAILED' });
  const split = { main: 60, second: 30, accent: 10 };

  it('the style’s prompt, the product and the image rules reach the model', async () => {
    const job = await one({
      choice: { styleKey: 'white-studio', product: 'كيكة الفستق', mode: 'product' },
    });
    const sent = vi.spyOn(mock, 'generateImage');
    await runCreativeGenerationJob(host(), job.id);
    const prompt = JSON.stringify(sent.mock.calls.at(-1)![0]);
    sent.mockRestore();
    expect(prompt).toContain('A white studio background');
    expect(prompt).toContain('كيكة الفستق');
    expect(prompt).toContain('No plastic cups');
  });

  it('a style the brand turned off is refused; a new style starts on', async () => {
    await platform.brand.update({
      where: { id: fixtures.a.brandId },
      data: { photoStylesOff: ['warm-evening'] },
    });
    await refused({ choice: { styleKey: 'warm-evening' } });
    await one({ choice: { styleKey: 'morning-light' } });
  });

  it('a style taken off the list before the image starts fails it, uncharged', async () => {
    const before = await balance();
    const job = await one({ choice: { styleKey: 'saudi-heritage' } });
    const outcome = await runCreativeGenerationJob(
      host({ offered: async () => ({ ...OFFERED, photoStyles: OFFERED.photoStyles.slice(0, 2) }) }),
      job.id,
    );
    expect(outcome).toBe('failed');
    expect((await jobRow(job.id)).failureReason).toBe('choice_unavailable');
    expect(await balance()).toBe(before);
  });

  it('the colour balance: with "Brand colour" and "Your words" only', async () => {
    await refused({ colourBalance: split });
    await refused({ colourBalance: split, choice: { styleKey: 'white-studio' } });
    const withStyle = await one({ colourBalance: split, choice: { styleKey: 'brand-colour' } });
    expect(withStyle.colourBalance).toEqual(split);
    const withWords = await one({
      colourBalance: split,
      choice: { mode: 'words', product: null, styleKey: null },
    });
    expect(withWords.colourBalance).toEqual(split);
  });

  it('an offer needs a headline and a layout, and "price first" needs a price', async () => {
    const offer = { mode: 'offer' as const, layoutKey: 'corner-badge' };
    await refused({ choice: offer });
    await refused({ choice: { mode: 'offer' }, headline: 'عرض' });
    await refused({ choice: { ...offer, layoutKey: 'price-first' }, headline: 'عرض' });
    await refused({ choice: { ...offer, layoutKey: 'not-a-layout' }, headline: 'عرض' });
    await refused({ choice: { ...offer, badge: 'x'.repeat(25) }, headline: 'عرض' });
    await refused({ headline: 'a product photo has no headline' });
    const job = await one({ choice: { ...offer, badge: '15 ر.س' }, headline: 'وصلت قهوتنا' });
    await runCreativeGenerationJob(host(), job.id);
    const row = await jobRow(job.id);
    expect(row).toMatchObject({ status: 'SUCCEEDED', mode: 'offer', badge: '15 ر.س' });
    expect(row.brandCheck).toMatchObject({ width: expect.any(Number), logo: null });
    expect((row.brandCheck as { badgeContrast: number }).badgeContrast).toBeGreaterThan(4);
  });
});

describe('PR 4 · tenant isolation', () => {
  it('another workspace cannot read, count, refund or finish a job, nor its brand’s kit', async () => {
    const before = await balance();
    const job = await one();
    await runCreativeGenerationJob(
      losesTheImage({ refund: () => Promise.reject(new Error('later')) }),
      job.id,
    );
    const other = fixtures.b.workspaceId;
    const row = await jobRow(job.id);
    await inWs(other, async (db) => {
      const jobs = new CreativeGenerationJobs({ db, workspaceId: other });
      expect(await db.creativeGenerationJob.count({ where: { batchId: row.batchId } })).toBe(0);
      expect(await db.creativeGenerationJob.count({ where: { refundState: 'DUE' } })).toBe(0);
      expect(await jobs.refundOwed(job.id)).toBeNull();
      expect(await jobs.refundDone(job.id, 400n)).toBe(false);
      expect(await jobs.oweLateCharge(job.id)).toBe(false);
      expect(await jobs.agreedPrice(job.id)).toBeUndefined();
      expect(
        await db.brand.findFirst({
          where: { id: fixtures.a.brandId },
          select: { imageRules: true, photoStylesOff: true },
        }),
      ).toBeNull();
      expect(
        (
          await db.brand.updateMany({
            where: { id: fixtures.a.brandId },
            data: { imageRules: ['not yours'] },
          })
        ).count,
      ).toBe(0);
    });
    // Asking the gateway for it from the other workspace gives nothing to anyone.
    expect(
      await gateway.refundInFull({
        workspaceId: other,
        requestId: row.aiRequestId!,
        reason: 'not yours',
      }),
    ).toEqual({ refundedMilli: 0n, chargedMilli: 0n });
    expect(before - (await balance())).toBe(400n);
    expect((await jobRow(job.id)).refundState).toBe('DUE');
    // The same key in the other workspace is a new press there, never this job.
    await finishCreativeRefund(host(), job.id);
  });

  it('another person’s press with the same key is a miss', async () => {
    const key = `pr4-${randomUUID()}`;
    await press(2, { key });
    await expect(
      inA((db) =>
        new CreativeGenerationJobs({ db, workspaceId: fixtures.a.workspaceId }).batch({
          brandId: fixtures.a.brandId,
          requestedByUserId: randomUUID(),
          idempotencyKey: key,
        }),
      ),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' });
  });
});

describe('PR 4 · the database refuses what the code must never write', () => {
  it('a refund on an image that did not fail, or DONE with no amount', async () => {
    const job = await one();
    const set = (data: object) =>
      platform.creativeGenerationJob.update({ where: { id: job.id }, data });
    await expect(set({ refundState: 'DUE' })).rejects.toThrow();
    await expect(set({ status: 'FAILED', refundState: 'DONE' })).rejects.toThrow();
    await expect(set({ status: 'FAILED', refundState: 'LATER' })).rejects.toThrow();
    await expect(set({ mode: 'video' })).rejects.toThrow();
  });

  it('a brand with eleven image rules, a blank rule, or a style key that is not one', async () => {
    const set = (data: object) =>
      platform.brand.update({ where: { id: fixtures.a.brandId }, data });
    await expect(set({ imageRules: Array.from({ length: 11 }, String) })).rejects.toThrow();
    await expect(set({ imageRules: [''] })).rejects.toThrow();
    await expect(set({ photoStylesOff: ['Not A Key'] })).rejects.toThrow();
  });
});
