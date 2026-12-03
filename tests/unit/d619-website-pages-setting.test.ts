import { describe, expect, it } from 'vitest';
import {
  WEBSITE_MAX_PAGES,
  brandBrainPolicyFrom,
  readWebsite,
  readWebsiteIntoSource,
  type WebReader,
  type WebPage,
} from '@brandspace/brand-brain';
import { parseConfigPayload } from '@brandspace/config';

/**
 * PAGES PER WEBSITE READ IS A CONTROL CENTER SETTING, NEVER ABOVE 10
 * (owner, 2026-12-02, D-619). Only the page count; the reader's safety limits
 * (time, size, redirects, addresses, robots.txt) stay in code.
 */

/** A site whose home page links to twenty pages of its own. */
function site(): { reader: WebReader; read: string[] } {
  const read: string[] = [];
  const page = (url: string): WebPage => ({
    url,
    title: url,
    description: null,
    text: `Text of ${url}`,
    links:
      url === 'https://brand.example/'
        ? Array.from({ length: 20 }, (_, i) => `https://brand.example/page-${i + 1}`)
        : [],
    truncated: false,
  });
  const reader = {
    async read(address: string) {
      read.push(address);
      return page(address);
    },
  } as unknown as WebReader;
  return { reader, read };
}

describe('D-619 · the setting', () => {
  it('defaults to 6 pages (the home page and five more), as before', () => {
    const policy = brandBrainPolicyFrom(parseConfigPayload('brand-brain', {}));
    expect(policy.website.maxPages).toBe(6);
  });

  it('accepts 1 to 10 and refuses anything outside', () => {
    for (const maxPages of [1, 3, 10]) {
      expect(
        brandBrainPolicyFrom(parseConfigPayload('brand-brain', { website: { maxPages } })).website
          .maxPages,
      ).toBe(maxPages);
    }
    for (const maxPages of [0, 11, 50, 2.5]) {
      expect(
        () => parseConfigPayload('brand-brain', { website: { maxPages } }),
        String(maxPages),
      ).toThrow();
    }
  });
});

describe('D-619 · the reader keeps to it', () => {
  it('reads exactly the configured number of pages, the home page included', async () => {
    for (const maxPages of [1, 3, 10]) {
      const { reader, read } = site();
      const reading = await readWebsite(reader, 'https://brand.example/', {
        extraPages: maxPages - 1,
      });
      expect(reading.pages).toHaveLength(maxPages);
      expect(read).toHaveLength(maxPages);
    }
  });

  it('never more than 10, whatever a caller asks for', async () => {
    expect(WEBSITE_MAX_PAGES).toBe(10);
    const { reader, read } = site();
    const reading = await readWebsite(reader, 'https://brand.example/', { extraPages: 50 });
    expect(reading.pages).toHaveLength(10);
    expect(read).toHaveLength(10);
  });

  it('the website source carries the setting through to one source of that many pages', async () => {
    const { reader } = site();
    const uploads: { fileName: string }[] = [];
    await readWebsiteIntoSource({
      reader,
      home: 'https://brand.example/',
      workspaceId: '00000000-0000-4000-8000-000000000001',
      brandId: '00000000-0000-4000-8000-000000000002',
      actorUserId: '00000000-0000-4000-8000-000000000003',
      actorBrandScope: [],
      maxPages: 3,
      receive: async (upload) => {
        uploads.push({ fileName: upload.fileName });
        return {} as never;
      },
    });
    expect(uploads).toEqual([{ fileName: 'brand.example — website (3 pages).txt' }]);
  });

  it('the Brand Brain action reads the number from the Control Center', async () => {
    const { readFileSync } = await import('node:fs');
    const path = await import('node:path');
    const action = readFileSync(
      path.resolve(__dirname, '../../apps/dashboard/src/app/[locale]/brand-brain/actions.ts'),
      'utf8',
    );
    expect(action).toContain('(await policy()).website.maxPages');
    expect(action).toMatch(/readWebsiteIntoSource\(\{[\s\S]*?maxPages,/);
  });
});
