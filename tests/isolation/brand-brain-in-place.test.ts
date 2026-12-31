import { randomUUID } from 'node:crypto';
import type { PrismaClient } from '@prisma/client';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { withWorkspace, type TenantScopedClient } from '@brandspace/database';
import {
  BrandKnowledgeService,
  calendarDate,
  type KnowledgeActor,
  type StalenessPolicy,
} from '@brandspace/brand-brain';
import {
  appRoleClient,
  createIsolationFixtures,
  platformRoleClient,
  type IsolationFixtures,
} from './fixtures';

/**
 * D-633 — the new Brand Brain's two service changes, against real PostgreSQL:
 *
 *   - a key question answered again after its fact was archived or expired
 *     writes the next VERSION of that fact (the key is unique over archived
 *     rows too, so a second row was never possible);
 *   - a rule read from a file is filed under "we do" or "we don't" by the
 *     person who accepts it.
 *
 * No table is new, so what is proven beside them is that neither path reaches
 * another workspace's rows.
 */

const POLICY: StalenessPolicy = { reviewIntervalDays: 90 };

let app: PrismaClient;
let platform: PrismaClient;
let fixtures: IsolationFixtures;

const actor = (over: Partial<KnowledgeActor> = {}): KnowledgeActor => ({
  userId: fixtures.a.userId,
  permissionKeys: ['brand_brain.edit', 'brand_brain.review'],
  brandScope: [],
  ...over,
});

const inA = <T>(fn: (svc: BrandKnowledgeService, db: TenantScopedClient) => Promise<T>) =>
  withWorkspace(
    fixtures.a.workspaceId,
    (db) => fn(new BrandKnowledgeService({ db, workspaceId: fixtures.a.workspaceId }), db),
    { prisma: app },
  );

const key = (stem: string) => `${stem}.${randomUUID().slice(0, 8)}`;

const write = (itemKey: string, text: string, validUntil?: Date) =>
  inA((svc) =>
    svc.createItem({
      brandId: fixtures.a.brandId,
      area: 'OFFERS',
      itemKey,
      title: { en: text },
      body: { en: text },
      actor: actor(),
      policy: POLICY,
      ...(validUntil ? { validUntil } : {}),
    }),
  );

const rule = (itemKey: string, area: 'DO_DONT' | 'AUDIENCE' = 'DO_DONT') =>
  platform.brandKnowledgeCandidate.create({
    data: {
      workspaceId: fixtures.a.workspaceId,
      brandId: fixtures.a.brandId,
      sourceDocumentId: fixtures.a.sourceDocumentId,
      area,
      itemKey,
      extractedTitle: { en: `Words ${itemKey}` },
      extractedBody: { en: `Words ${itemKey}` },
      confidenceMilli: 900,
      evidence: [{ locator: 'page 1', quote: 'q' }],
      status: 'PENDING',
    },
  });

const accept = (candidateId: string, fileAs?: 'do' | 'dont') =>
  inA((svc) =>
    svc.reviewCandidate({
      candidateId,
      decision: 'accept',
      actor: actor(),
      policy: POLICY,
      fileAs,
    }),
  );

const stored = (id: string) => platform.brandKnowledgeItem.findUniqueOrThrow({ where: { id } });

beforeAll(async () => {
  app = appRoleClient();
  platform = platformRoleClient();
  fixtures = await createIsolationFixtures(app);
});

afterAll(async () => {
  await app?.$disconnect();
  await platform?.$disconnect();
});

describe('a question answered again', () => {
  it('after its fact was archived: the same fact comes back with the new words and its history', async () => {
    const itemKey = key('offers.what');
    const first = await write(itemKey, 'Coffee beans');
    await inA((svc) => svc.archiveItem({ itemId: first.id, actor: actor() }));
    expect((await stored(first.id)).status).toBe('ARCHIVED');

    const again = await write(itemKey, 'Coffee beans and cake');
    expect(again.id).toBe(first.id);
    const row = await stored(first.id);
    expect(row).toMatchObject({
      status: 'ACTIVE',
      archivedAt: null,
      body: { en: 'Coffee beans and cake' },
    });
    const versions = await platform.brandKnowledgeVersion.findMany({
      where: { knowledgeItemId: first.id },
      orderBy: { version: 'asc' },
      select: { body: true },
    });
    expect(versions[0]!.body).toEqual({ en: 'Coffee beans' });
    expect(versions.at(-1)!.body).toEqual({ en: 'Coffee beans and cake' });
  });

  it('after its fact expired: a new version with no end date left over', async () => {
    const itemKey = key('offers.now');
    const first = await write(itemKey, 'Summer offer', calendarDate('2020-08-31'));
    const again = await write(itemKey, 'Winter offer');
    expect(again.id).toBe(first.id);
    expect(await stored(first.id)).toMatchObject({
      status: 'ACTIVE',
      validUntil: null,
      version: 2,
      body: { en: 'Winter offer' },
    });
  });

  it('while its fact is in use: refused, and the fact is untouched', async () => {
    const itemKey = key('offers.used');
    const first = await write(itemKey, 'In use');
    await expect(write(itemKey, 'Another')).rejects.toThrow();
    expect(await stored(first.id)).toMatchObject({ version: 1, body: { en: 'In use' } });
  });

  it('never finds another workspace’s fact with the same key', async () => {
    const itemKey = key('offers.shared');
    const theirs = await platform.brandKnowledgeItem.create({
      data: {
        workspaceId: fixtures.b.workspaceId,
        brandId: fixtures.b.brandId,
        area: 'OFFERS',
        memory: 'CANONICAL',
        origin: 'HUMAN',
        status: 'ARCHIVED',
        itemKey,
        title: { en: 'Theirs' },
        body: { en: 'Theirs' },
        version: 1,
      },
    });
    const ours = await write(itemKey, 'Ours');
    expect(ours.id).not.toBe(theirs.id);
    expect(await stored(theirs.id)).toMatchObject({ status: 'ARCHIVED', body: { en: 'Theirs' } });
    // And naming their brand outright reaches nothing.
    await expect(
      inA((svc) =>
        svc.createItem({
          brandId: fixtures.b.brandId,
          area: 'OFFERS',
          itemKey,
          title: { en: 'x' },
          body: { en: 'x' },
          actor: actor(),
          policy: POLICY,
        }),
      ),
    ).rejects.toThrow();
    expect(await stored(theirs.id)).toMatchObject({ status: 'ARCHIVED', body: { en: 'Theirs' } });
  });
});

describe('a rule filed by its reviewer', () => {
  it.each(['do', 'dont'] as const)(
    'is kept under "%s" with an audit event naming it',
    async (side) => {
      const candidate = await rule(key('do-dont.rule'));
      const { itemId } = await accept(candidate.id, side);
      const row = await stored(itemId!);
      expect(row.itemKey.startsWith(`${side}.`)).toBe(true);
      expect(row).toMatchObject({ area: 'DO_DONT', status: 'ACTIVE' });
      const event = await platform.auditEvent.findFirstOrThrow({
        where: { workspaceId: fixtures.a.workspaceId, resourceId: candidate.id },
        orderBy: { occurredAt: 'desc' },
      });
      expect(JSON.stringify(event)).toContain(row.itemKey);
    },
  );

  it('two rules with the same words each keep their own fact', async () => {
    const stem = key('do-dont.same');
    const one = await accept((await rule(stem)).id, 'do');
    const two = await accept((await rule(stem)).id, 'do');
    expect(one.itemId).not.toBe(two.itemId);
  });

  it('a rule that already has a side keeps it, and other areas ignore the choice', async () => {
    const filed = await accept((await rule(key('dont.filed'))).id, 'do');
    expect((await stored(filed.itemId!)).itemKey.startsWith('dont.filed')).toBe(true);
    const audience = await accept((await rule(key('audience.x'), 'AUDIENCE')).id, 'do');
    expect((await stored(audience.itemId!)).itemKey.startsWith('audience.x')).toBe(true);
  });

  it('without a choice the key is unchanged, as Copilot and the setup wizard send it', async () => {
    const itemKey = key('do-dont.plain');
    const { itemId } = await accept((await rule(itemKey)).id);
    expect((await stored(itemId!)).itemKey).toBe(itemKey);
  });

  it('accepting onto an archived fact brings it back', async () => {
    const itemKey = key('do.archived');
    const first = await accept((await rule(itemKey)).id);
    await inA((svc) => svc.archiveItem({ itemId: first.itemId!, actor: actor() }));
    const again = await accept((await rule(itemKey)).id);
    expect(again.itemId).toBe(first.itemId);
    expect((await stored(first.itemId!)).status).toBe('ACTIVE');
  });

  it('another workspace’s rule cannot be filed', async () => {
    const theirs = await platform.brandKnowledgeCandidate.create({
      data: {
        workspaceId: fixtures.b.workspaceId,
        brandId: fixtures.b.brandId,
        sourceDocumentId: fixtures.b.sourceDocumentId,
        area: 'DO_DONT',
        itemKey: key('do-dont.theirs'),
        extractedTitle: { en: 'x' },
        extractedBody: { en: 'x' },
        confidenceMilli: 900,
        evidence: [{ locator: 'page 1', quote: 'q' }],
        status: 'PENDING',
      },
    });
    await expect(accept(theirs.id, 'do')).rejects.toThrow();
    expect(
      (await platform.brandKnowledgeCandidate.findUniqueOrThrow({ where: { id: theirs.id } }))
        .status,
    ).toBe('PENDING');
  });
});
