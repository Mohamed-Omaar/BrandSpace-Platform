import { randomUUID } from 'node:crypto';
import type { PrismaClient } from '@prisma/client';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { withWorkspace, type TenantScopedClient } from '@brandspace/database';
import { saveBrandProfile } from '../../apps/dashboard/src/server/brand-profile-save';
import {
  appRoleClient,
  createIsolationFixtures,
  platformRoleClient,
  type IsolationFixtures,
} from './fixtures';

/**
 * PR 4 (D-635) — THE BRAND KIT'S NEW CHOICES, against PostgreSQL: the photo
 * styles a brand does not use, its image rules and its logo for dark
 * backgrounds are its own. Another workspace can neither read nor change them,
 * and every change is audited with what it was before.
 */

let app: PrismaClient;
let platform: PrismaClient;
let fixtures: IsolationFixtures;

const as = <T>(workspaceId: string, fn: (db: TenantScopedClient) => Promise<T>) =>
  withWorkspace(workspaceId, fn as never, { prisma: app }) as Promise<T>;

const save = (
  workspaceId: string,
  brandId: string,
  patch: Parameters<typeof saveBrandProfile>[1]['patch'],
) =>
  as(workspaceId, (db) =>
    saveBrandProfile(db, { workspaceId, actorUserId: fixtures.a.userId, brandId, patch }),
  );

const KIT = {
  photoStylesOff: ['warm-evening'],
  imageRules: ['لا نستخدم أكوابًا بلاستيكية'],
};

beforeAll(async () => {
  app = appRoleClient();
  platform = platformRoleClient();
  fixtures = await createIsolationFixtures(app);
}, 90_000);

afterAll(async () => {
  await app?.$disconnect();
  await platform?.$disconnect();
});

describe('PR 4 · the Brand kit belongs to its workspace', () => {
  it('saves the styles and the rules, leaves the rest alone, and audits the change', async () => {
    const before = await platform.brand.findUniqueOrThrow({ where: { id: fixtures.a.brandId } });
    await save(fixtures.a.workspaceId, fixtures.a.brandId, KIT);
    const after = await platform.brand.findUniqueOrThrow({ where: { id: fixtures.a.brandId } });
    expect(after).toMatchObject(KIT);
    expect(after.colorPalette).toEqual(before.colorPalette);
    expect(after.primaryLogoAssetId).toBe(before.primaryLogoAssetId);
    const event = await platform.auditEvent.findFirst({
      where: { workspaceId: fixtures.a.workspaceId, action: 'brand.profile.updated' },
      orderBy: { occurredAt: 'desc' },
    });
    expect(event?.before).toMatchObject({ photoStylesOff: [], imageRules: [] });
    expect(event?.after).toMatchObject(KIT);
  });

  it('another workspace changes nothing, answered as if the brand were not there', async () => {
    const attempt = (brandId: string) =>
      save(fixtures.b.workspaceId, brandId, { imageRules: ['taken over'], photoStylesOff: [] });
    expect(await attempt(fixtures.a.brandId)).toBe('not_found');
    expect(await attempt(randomUUID())).toBe('not_found');
    expect(
      await platform.brand.findUniqueOrThrow({ where: { id: fixtures.a.brandId } }),
    ).toMatchObject(KIT);
  });

  it('another workspace reads nothing of it', async () => {
    const seen = await as(fixtures.b.workspaceId, (db) =>
      db.brand.findMany({
        where: {
          OR: [
            { photoStylesOff: { has: KIT.photoStylesOff[0]! } },
            { imageRules: { has: KIT.imageRules[0]! } },
          ],
        },
        select: { id: true },
      }),
    );
    expect(seen).toEqual([]);
  });
});
