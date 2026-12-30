import { randomUUID } from 'node:crypto';
import type { Prisma, PrismaClient } from '@prisma/client';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { withWorkspace, withWorkspacePerson } from '@brandspace/database';
import { PersonalProjectsService, type PersonalProjectsOptions } from '@brandspace/collaboration';
import {
  appRoleClient,
  createIsolationFixtures,
  platformRoleClient,
  type IsolationFixtures,
} from './fixtures';

/**
 * MY SPACE (D-632) — A PROJECT'S PICTURES, `PersonalProjectPicture`
 * (`personal_project_picture`), under D-628's rules and Media's own: nobody else
 * can reach them; only a picture the person may see in Media now is put there or
 * shown; and one that is hidden keeps no place the person needs.
 */

let app: PrismaClient;
let platform: PrismaClient;
let fixtures: IsolationFixtures;
let author: string;
let teammate: string;
let brandA: string;
let otherBrand: string;
let projectId: string;

type Db = Parameters<Parameters<typeof withWorkspacePerson>[2]>[0];
type Media = NonNullable<PersonalProjectsOptions['media']>;
const ALL: Media = { mayRead: true, brandScope: [] };

const as = <T>(
  ownerUserId: string,
  fn: (projects: PersonalProjectsService, db: Db) => Promise<T>,
  media: Media | null = ALL,
  workspaceId = fixtures.a.workspaceId,
) =>
  withWorkspacePerson(
    workspaceId,
    ownerUserId,
    (db) =>
      fn(
        new PersonalProjectsService({ db, workspaceId, ownerUserId, ...(media ? { media } : {}) }),
        db,
      ),
    { prisma: app },
  );
const shown = async (media: Media | null = ALL) =>
  (await as(author, (projects) => projects.get(projectId), media)).pictures.map((p) => p.assetId);
const put = (ids: readonly unknown[], media: Media | null = ALL) =>
  as(author, (projects) => projects.setPictures(projectId, ids), media);
const links = () =>
  as(author, (_, db) =>
    db.personalProjectPicture.findMany({ where: { projectId }, orderBy: { position: 'asc' } }),
  );

async function person(roleKey: string, workspaceIds: readonly string[]): Promise<string> {
  const user = await platform.user.create({
    data: {
      email: `my-space-pictures-${randomUUID()}@example.test`,
      name: 'Pictures',
      status: 'ACTIVE',
      locale: 'EN',
      timezone: 'UTC',
    },
  });
  const role = await platform.role.findFirstOrThrow({
    where: { key: roleKey, realm: 'WORKSPACE', workspaceId: null },
  });
  for (const workspaceId of workspaceIds) {
    await platform.membership.create({
      data: { workspaceId, userId: user.id, roleId: role.id, status: 'ACTIVE', brandScope: [] },
    });
  }
  return user.id;
}

/** Pictures in Media, ready and scanned unless said otherwise. */
const pictures = (
  count: number,
  more: Partial<Prisma.AssetUncheckedCreateInput> = {},
  workspaceId = fixtures.a.workspaceId,
): Promise<string[]> =>
  withWorkspace(
    workspaceId,
    async (db) => {
      const ids: string[] = [];
      for (let i = 0; i < count; i += 1) {
        const { id } = await db.asset.create({
          data: {
            workspaceId,
            brandId: null,
            name: `picture-${i}.png`,
            kind: 'IMAGE',
            mimeType: 'image/png',
            sizeBytes: 100,
            storageKey: `ws/${workspaceId}/asset/${randomUUID()}`,
            checksumSha256: randomUUID(),
            scanStatus: 'CLEAN',
            status: 'READY',
            ...more,
          },
        });
        ids.push(id);
      }
      return ids;
    },
    { prisma: app },
  );
const change = (id: string, data: Prisma.AssetUncheckedUpdateInput) =>
  withWorkspace(fixtures.a.workspaceId, (db) => db.asset.update({ where: { id }, data }), {
    prisma: app,
  });

const MISSING = { code: 'NOT_FOUND' };
const INVALID = { code: 'VALIDATION_FAILED' };

beforeAll(async () => {
  app = appRoleClient();
  platform = platformRoleClient();
  fixtures = await createIsolationFixtures(app);
  const { a, b } = fixtures;
  author = await person('designer', [a.workspaceId, b.workspaceId]);
  teammate = await person('workspace_admin', [a.workspaceId]);
  brandA = a.brandId;
  otherBrand = (
    await withWorkspace(
      a.workspaceId,
      (db) =>
        db.brand.create({
          data: { workspaceId: a.workspaceId, slug: `other-${randomUUID()}`, name: 'Other' },
        }),
      { prisma: app },
    )
  ).id;
}, 60_000);

beforeEach(async () => {
  projectId = (await as(author, (projects) => projects.create({ name: 'Launch' }))).id;
});

afterAll(async () => {
  await app?.$disconnect();
  await platform?.$disconnect();
});

describe('whose they are', () => {
  let picture: string;
  beforeEach(async () => {
    [picture] = (await pictures(1)) as [string];
    await put([picture]);
  });

  it('a teammate cannot read, count, change or delete them', async () => {
    await as(teammate, async (projects, db) => {
      expect(await db.personalProjectPicture.count()).toBe(0);
      expect(await db.$queryRaw`SELECT "assetId" FROM "personal_project_picture"`).toEqual([]);
      expect((await db.personalProjectPicture.updateMany({ data: { position: 9 } })).count).toBe(0);
      expect((await db.personalProjectPicture.deleteMany({})).count).toBe(0);
      await expect(projects.setPictures(projectId, [picture])).rejects.toMatchObject(MISSING);
    });
    expect(await shown()).toEqual([picture]);
  });

  it('nor write one in the author’s name, or onto the author’s project', async () => {
    const one = { workspaceId: fixtures.a.workspaceId, projectId, position: 5 };
    const [other] = (await pictures(1)) as [string];
    for (const ownerUserId of [author, teammate]) {
      await expect(
        as(teammate, (_, db) =>
          db.personalProjectPicture.create({ data: { ...one, ownerUserId, assetId: other } }),
        ),
      ).rejects.toThrow();
    }
  });

  it('a transaction with only the workspace sees none; the platform role has no privilege', async () => {
    const seen = await withWorkspace(
      fixtures.a.workspaceId,
      (db) => db.personalProjectPicture.count(),
      { prisma: app },
    );
    expect(seen).toBe(0);
    await expect(platform.personalProjectPicture.count()).rejects.toThrow(/permission denied/i);
  });

  it('a file of another workspace is not found, and the database refuses the link', async () => {
    const { a, b } = fixtures;
    const [theirs] = (await pictures(1, {}, b.workspaceId)) as [string];
    await expect(put([theirs])).rejects.toMatchObject(MISSING);
    const missing = await put([randomUUID()]).catch((e: Error) => e.message);
    expect(await put([theirs]).catch((e: Error) => e.message)).toBe(missing);
    await expect(
      as(author, (_, db) =>
        db.personalProjectPicture.create({
          data: {
            workspaceId: a.workspaceId,
            ownerUserId: author,
            projectId,
            assetId: theirs,
            position: 5,
          },
        }),
      ),
    ).rejects.toThrow();
    // And the project is not there in the person's other workspace.
    await expect(
      as(author, (projects) => projects.setPictures(projectId, [theirs]), ALL, b.workspaceId),
    ).rejects.toMatchObject(MISSING);
  });
});

describe('twelve, in the person’s own order', () => {
  it('keeps the order, swaps two places, and takes them all off', async () => {
    const ids = await pictures(3);
    await put(ids);
    expect(await shown()).toEqual(ids);
    const swapped = [ids[1]!, ids[0]!, ids[2]!];
    await put(swapped);
    expect(await shown()).toEqual(swapped);
    await put([]);
    expect(await links()).toEqual([]);
  });

  it('one statement can swap two places in the database', async () => {
    const [one, two] = (await pictures(2)) as [string, string];
    await put([one, two]);
    await as(
      author,
      (_, db) => db.$executeRaw`
      UPDATE "personal_project_picture" SET "position" = 1 - "position"
       WHERE "projectId" = ${projectId}::uuid`,
    );
    expect(await shown()).toEqual([two, one]);
  });

  it('a thirteenth, one twice, and what is not a list are refused, and change nothing', async () => {
    const ids = await pictures(13);
    await put(ids.slice(0, 12));
    await expect(put(ids)).rejects.toMatchObject(INVALID);
    await expect(put([ids[0], ids[0]])).rejects.toMatchObject(INVALID);
    for (const bad of ['x', null, { 0: ids[0] }, [1]]) {
      await expect(put(bad as never)).rejects.toMatchObject(INVALID);
    }
    expect(await shown()).toEqual(ids.slice(0, 12));
  });

  it('two saves at once leave one of the two whole', async () => {
    const [a, b] = [await pictures(12), await pictures(12)];
    await Promise.allSettled([put(a), put(b)]);
    const now = await shown();
    expect([a, b]).toContainEqual(now);
  });
});

describe('what Media says now', () => {
  const hiding: readonly (readonly [string, Prisma.AssetUncheckedUpdateInput])[] = [
    ['archived', { status: 'ARCHIVED' }],
    ['deleted', { status: 'ARCHIVED', deletedAt: new Date() }],
    ['being processed', { status: 'PROCESSING' }],
    ['that failed', { status: 'PROCESSING_FAILED' }],
    ['quarantined', { status: 'QUARANTINED' }],
    ['infected', { scanStatus: 'INFECTED' }],
    ['not scanned', { scanStatus: 'PENDING' }],
  ];
  it.each(hiding)('one %s is not shown, listed or named, and cannot be added', async (_, data) => {
    const [stays, goes] = (await pictures(2)) as [string, string];
    await put([goes, stays]);
    await change(goes, data);
    expect(await shown()).toEqual([stays]);
    const listed = await as(author, (projects) => projects.list());
    expect(JSON.stringify(listed)).not.toContain(goes);

    const next = (await as(author, (projects) => projects.create({ name: 'Next' }))).id;
    await expect(
      as(author, (projects) => projects.setPictures(next, [goes])),
    ).rejects.toMatchObject(MISSING);
  });

  it('a document is not a picture', async () => {
    const [file] = await pictures(1, { kind: 'DOCUMENT', mimeType: 'application/pdf' });
    await expect(put([file])).rejects.toMatchObject(MISSING);
  });

  it('without assets.read nothing is shown or added, nor when Media was not asked about', async () => {
    const [one] = (await pictures(1)) as [string];
    await put([one]);
    for (const media of [{ mayRead: false, brandScope: [] }, null]) {
      expect(await shown(media)).toEqual([]);
      await expect(put([(await pictures(1))[0]], media)).rejects.toMatchObject(MISSING);
    }
    expect(await shown()).toEqual([one]);
  });

  it('only the member’s own brands, and the workspace’s own files', async () => {
    const [shared] = (await pictures(1)) as [string];
    const [mine] = (await pictures(1, { brandId: brandA })) as [string];
    const [other] = (await pictures(1, { brandId: otherBrand })) as [string];
    const scoped: Media = { mayRead: true, brandScope: [brandA] };
    await expect(put([other], scoped)).rejects.toMatchObject(MISSING);
    await put([other, mine, shared]);
    expect(await shown(scoped)).toEqual([mine, shared]);
    expect(await shown()).toEqual([other, mine, shared]);
  });

  it('hidden ones take none of the twelve places, and come back while there is room', async () => {
    const ids = await pictures(12);
    await put(ids);
    const [hidden, ...seen] = ids as [string, ...string[]];
    await change(hidden, { status: 'ARCHIVED' });

    // One off leaves room, so the hidden one keeps its link and returns, last.
    await put(seen.slice(0, 10));
    expect(await shown()).toEqual(seen.slice(0, 10));
    await change(hidden, { status: 'READY' });
    expect(await shown()).toEqual([...seen.slice(0, 10), hidden]);

    // Twelve they can see fit, and the hidden one gives way.
    await change(hidden, { status: 'ARCHIVED' });
    const full = [...seen, ...(await pictures(1))];
    expect(full).toHaveLength(12);
    await put(full);
    expect(await shown()).toEqual(full);
    expect(await links()).toHaveLength(12);
  });

  it('one hidden since the page was opened does not stop a save; a deleted one goes', async () => {
    const [one, two] = (await pictures(2)) as [string, string];
    await put([one, two]);
    await change(one, { status: 'ARCHIVED' });
    await put([two, one]);
    expect(await shown()).toEqual([two]);
    await change(one, { deletedAt: new Date() });
    await put([two]);
    expect((await links()).map((link) => link.assetId)).toEqual([two]);
  });
});

describe('gone, and back', () => {
  it('deleting a project takes its pictures, and Undo brings them back, hidden ones too', async () => {
    const [one, two] = (await pictures(2)) as [string, string];
    await put([one, two]);
    await change(one, { status: 'ARCHIVED' });
    const was = await as(author, (projects) => projects.remove(projectId));
    expect(await links()).toEqual([]);
    const back = await as(author, (projects) => projects.restore(was));
    expect(back.project.pictures.map((p) => p.assetId)).toEqual([two]);
    await change(one, { status: 'READY' });
    expect(await shown()).toEqual([one, two]);
  });

  it('a receipt from the release before, with no pictures in it, still works', async () => {
    const { pictures: _none, ...was } = await as(author, (projects) => projects.remove(projectId));
    const back = await as(author, (projects) => projects.restore(was));
    expect(back.project).toMatchObject({ id: projectId, pictures: [] });
  });

  it('writes no audit event, and goes with the account in every workspace', async () => {
    const { a, b } = fixtures;
    const events = () =>
      withWorkspace(a.workspaceId, (db) => db.auditEvent.count(), { prisma: app });
    const before = await events();
    await put(await pictures(2));
    expect(await events()).toBe(before);
    const [inB] = (await pictures(1, {}, b.workspaceId)) as [string];
    await as(
      author,
      async (projects) => {
        const project = await projects.create({ name: 'In B' });
        await projects.setPictures(project.id, [inB]);
      },
      ALL,
      b.workspaceId,
    );
    const left = async () => [
      await as(author, (_, db) => db.personalProjectPicture.count()),
      await as(author, (_, db) => db.personalProjectPicture.count(), ALL, b.workspaceId),
    ];
    expect((await left()).every((n) => n > 0)).toBe(true);
    await platform.membership.deleteMany({ where: { userId: author } });
    await platform.user.delete({ where: { id: author } });
    expect(await left()).toEqual([0, 0]);
  });
});
