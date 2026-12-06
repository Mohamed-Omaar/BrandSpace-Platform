import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { SecretService, buildSecretRef } from '@brandspace/secrets';
import { PLATFORM_PERMISSIONS } from '@brandspace/shared';
import type { Prisma, PrismaClient } from '@prisma/client';
import { ensurePlatformRole, migrationRoleClient, platformRoleClient } from './fixtures';
import {
  deleteTestSecrets,
  purgeSecretRecords,
  testSecretProvider,
} from '../support/secret-fixtures';

/**
 * F-110 — A SECRET VERSION IS NEVER DELETED (owner, 2026-12-05; the strict reading).
 *
 * Migration `20261205120000_secret_version_no_delete`:
 *   - the platform role holds no DELETE on `secret_version` or `secret_record`;
 *   - a trigger refuses every `secret_version` delete, for every role, unless the
 *     transaction has set `app.secret_purge = 'on'`;
 *   - so a record that has a version cannot be deleted either (its cascade hits
 *     the trigger); revoking it is the product's only way out;
 *   - only the tables' owner can purge: RLS lifted inside its own transaction,
 *     the switch on, FORCE restored before commit. No policy is added.
 *
 * Every row here carries this run's test token and is purged at the end.
 */

let platform: PrismaClient;
let migrator: PrismaClient;
let secrets: SecretService;
let ownerId: string;

const PROVIDER = testSecretProvider();
const ENV = 'DEVELOPMENT' as const;

function actor() {
  return {
    platformUserId: ownerId,
    roleKey: 'platform_owner',
    mfaVerified: true,
    permissionKeys: PLATFORM_PERMISSIONS.map((p) => p.key),
  };
}

async function create(name: string): Promise<string> {
  const meta = await secrets.createSecret(actor(), {
    ref: buildSecretRef({
      category: 'ai_provider',
      provider: PROVIDER,
      environment: 'development',
      name,
    }),
    name,
    category: 'ai_provider',
    environment: ENV,
    value: `f110-value-${name}-abcdefghijklmnop`,
  });
  return meta.id;
}

const versionsOf = (secretRecordId: string) =>
  platform.secretVersion.count({ where: { secretRecordId } });

beforeAll(async () => {
  platform = platformRoleClient();
  migrator = migrationRoleClient();
  secrets = new SecretService({ prisma: platform, env: { SECRET_VAULT_KEK: 'k'.repeat(48) } });
  const roleId = await ensurePlatformRole(platform);
  const owner = await platform.platformUser.create({
    data: {
      email: `f110-${crypto.randomUUID()}@brandspace.local`,
      name: 'F-110 Fixture Owner',
      status: 'ACTIVE',
      roleId,
    },
  });
  ownerId = owner.id;
}, 120_000);

afterAll(async () => {
  if (platform) await deleteTestSecrets(platform, PROVIDER);
  await platform?.$disconnect();
  await migrator?.$disconnect();
});

describe('F-110 · the platform role cannot delete a secret', () => {
  it('a version delete is refused by privilege, and the version stays', async () => {
    const id = await create('platform-version');
    await expect(
      platform.secretVersion.deleteMany({ where: { secretRecordId: id } }),
    ).rejects.toThrow(/permission denied/i);
    expect(await versionsOf(id)).toBe(1);
  });

  it('a record delete is refused by privilege, and the record and its version stay', async () => {
    const id = await create('platform-record');
    await expect(platform.secretRecord.delete({ where: { id } })).rejects.toThrow(
      /permission denied/i,
    );
    expect(await platform.secretRecord.count({ where: { id } })).toBe(1);
    expect(await versionsOf(id)).toBe(1);
  });

  it('even with the purge switch on, the platform role is refused', async () => {
    const id = await create('platform-switch');
    await expect(
      platform.$transaction(async (tx) => {
        await tx.$executeRaw`SELECT set_config('app.secret_purge', 'on', true)`;
        await tx.secretVersion.deleteMany({ where: { secretRecordId: id } });
      }),
    ).rejects.toThrow(/permission denied/i);
    expect(await versionsOf(id)).toBe(1);
  });

  it('revoking still works, and keeps every version', async () => {
    const id = await create('revoke');
    await secrets.rotateSecret(
      actor(),
      id,
      'f110-rotated-value-abcdefghijklmnop',
      'F-110 rotation check',
    );
    await secrets.revokeSecret(actor(), id, 'F-110 revocation check');
    const record = await platform.secretRecord.findUniqueOrThrow({ where: { id } });
    expect(record.status).toBe('REVOKED');
    expect(await versionsOf(id)).toBe(2);
  });
});

/**
 * The table owner, with RLS lifted for one transaction exactly as the purge
 * helper does, but WITHOUT the switch: what is left to refuse is the trigger.
 * The transaction rolls back on the refusal, so FORCE is never left lifted.
 */
function asOwnerWithoutSwitch(run: (tx: Prisma.TransactionClient) => Promise<unknown>) {
  return migrator.$transaction(async (tx) => {
    await tx.$executeRawUnsafe('ALTER TABLE "secret_version" NO FORCE ROW LEVEL SECURITY');
    await tx.$executeRawUnsafe('ALTER TABLE "secret_record" NO FORCE ROW LEVEL SECURITY');
    await run(tx);
  });
}

async function rlsForced(): Promise<boolean[]> {
  const rows = await migrator.$queryRaw<{ relforcerowsecurity: boolean }[]>`
    SELECT relforcerowsecurity FROM pg_class
     WHERE relname IN ('secret_record', 'secret_version') AND relnamespace = 'public'::regnamespace`;
  return rows.map((r) => r.relforcerowsecurity);
}

describe('F-110 · the trigger refuses every role without the switch', () => {
  it('the table owner is refused by the trigger, not by privilege or RLS', async () => {
    const id = await create('owner-version');
    await expect(
      asOwnerWithoutSwitch((tx) => tx.secretVersion.deleteMany({ where: { secretRecordId: id } })),
    ).rejects.toThrow(/never deleted; revoke the secret instead/);
    expect(await versionsOf(id)).toBe(1);
    expect(await rlsForced()).toEqual([true, true]);
  });

  it('a record with a version cannot be deleted by the owner either: the cascade hits the trigger', async () => {
    const id = await create('owner-record');
    await expect(
      asOwnerWithoutSwitch((tx) => tx.secretRecord.delete({ where: { id } })),
    ).rejects.toThrow(/never deleted; revoke the secret instead/);
    expect(await platform.secretRecord.count({ where: { id } })).toBe(1);
  });

  it('the purge removes only what it names, leaves RLS forced, and the switch is gone after it commits', async () => {
    const purged = await create('purged');
    const kept = await create('kept');
    expect(await purgeSecretRecords([purged])).toBe(1);
    expect(await platform.secretRecord.count({ where: { id: purged } })).toBe(0);
    expect(await versionsOf(purged)).toBe(0);
    expect(await versionsOf(kept)).toBe(1);
    expect(await rlsForced()).toEqual([true, true]);

    await expect(
      asOwnerWithoutSwitch((tx) =>
        tx.secretVersion.deleteMany({ where: { secretRecordId: kept } }),
      ),
    ).rejects.toThrow(/never deleted; revoke the secret instead/);
    expect(await versionsOf(kept)).toBe(1);
  });

  it('both tables keep their single platform-only policy (the D-29 gate)', async () => {
    const policies = await migrator.$queryRaw<{ tablename: string; roles: string[] }[]>`
      SELECT tablename::text AS tablename, roles::text[] AS roles FROM pg_policies
       WHERE tablename IN ('secret_record', 'secret_version') ORDER BY tablename`;
    expect(policies.map((p) => [p.tablename, p.roles])).toEqual([
      ['secret_record', ['brandspace_platform']],
      ['secret_version', ['brandspace_platform']],
    ]);
  });
});
