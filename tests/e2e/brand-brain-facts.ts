import { randomUUID } from 'node:crypto';
import { withPlatformPrisma } from './platform-prisma';

/**
 * Brand Brain data for a test's own workspace (D-633): approved facts, facts
 * waiting for review and one source, seeded through the platform client. A
 * fictional café; every assertion is made through the screen.
 */

type Area =
  | 'IDENTITY'
  | 'AUDIENCE'
  | 'TONE_OF_VOICE'
  | 'OFFERS'
  | 'PROOF_POINTS'
  | 'DO_DONT'
  | 'COMPETITORS'
  | 'GLOSSARY'
  | 'STRATEGY'
  | 'LEARNINGS';

export interface Words {
  readonly en?: string;
  readonly ar?: string;
}

const MEMORY = (area: Area) =>
  area === 'STRATEGY' ? 'STRATEGY' : area === 'LEARNINGS' ? 'LEARNING' : 'CANONICAL';

export async function seedFact(
  workspaceId: string,
  brandId: string,
  input: {
    readonly area: Area;
    readonly itemKey: string;
    readonly body: Words;
    readonly title?: Words;
    readonly validUntil?: string;
    readonly status?: 'ACTIVE' | 'STALE';
  },
): Promise<string> {
  return withPlatformPrisma(async (prisma) => {
    const shared = {
      workspaceId,
      brandId,
      area: input.area,
      memory: MEMORY(input.area),
      origin: 'HUMAN',
      status: input.status ?? 'ACTIVE',
      title: { ...(input.title ?? input.body) },
      body: { ...input.body },
      version: 1,
    } as const;
    const item = await prisma.brandKnowledgeItem.create({
      data: {
        ...shared,
        itemKey: input.itemKey,
        ...(input.validUntil ? { validUntil: new Date(`${input.validUntil}T00:00:00Z`) } : {}),
      },
      select: { id: true },
    });
    await prisma.brandKnowledgeVersion.create({
      data: { ...shared, knowledgeItemId: item.id, changeKind: 'created' },
    });
    return item.id;
  });
}

/** One READY source and the facts it proposed, oldest first. */
export async function seedProposals(
  workspaceId: string,
  brandId: string,
  rows: readonly {
    readonly area: Area;
    readonly itemKey: string;
    readonly text: Words;
    readonly confidenceMilli?: number;
    readonly quote?: string;
  }[],
  fileName = 'brand-guide.pdf',
): Promise<string[]> {
  return withPlatformPrisma(async (prisma) => {
    const run = randomUUID().slice(0, 8);
    const document = await prisma.brandSourceDocument.create({
      data: {
        workspaceId,
        brandId,
        fileName,
        mimeType: 'application/pdf',
        byteSize: 184_320,
        checksum: `e2e-${run}`,
        storageKey: `ws/${workspaceId}/brand-brain/e2e-${run}`,
        status: 'READY',
        idempotencyKey: `e2e-${run}`,
      },
      select: { id: true },
    });
    const ids: string[] = [];
    for (const [index, row] of rows.entries()) {
      const quote = row.quote ?? row.text.en ?? row.text.ar ?? '';
      const created = await prisma.brandKnowledgeCandidate.create({
        data: {
          workspaceId,
          brandId,
          sourceDocumentId: document.id,
          area: row.area,
          itemKey: row.itemKey,
          extractedTitle: { ...row.text },
          extractedBody: { ...row.text },
          confidenceMilli: row.confidenceMilli ?? 900,
          evidence: [{ locator: 'page 1', quote, method: 'keyword', keywordHits: 2 }],
          status: 'PENDING',
          createdAt: new Date(Date.now() - 60_000 + index * 1_000),
        },
        select: { id: true },
      });
      ids.push(created.id);
    }
    return ids;
  });
}
