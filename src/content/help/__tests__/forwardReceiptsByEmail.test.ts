import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { helpCatalog } from '../catalog.ts';
import { parseHelpPage } from '../helpPageSchema.ts';

/** MUT-1079 (epic MUT-1067): the receipts-by-email help page: valid in ar, en and he, and a draft until the feature is on. */
const file = resolve(process.cwd(), 'src/content/help/pages/forward-receipts-by-email.json');
const json = JSON.parse(readFileSync(file, 'utf8')) as unknown;

describe('help page: forward-receipts-by-email', () => {
  it('passes the help page schema with no problems', () => {
    const result = parseHelpPage(json, 'forward-receipts-by-email');
    expect(result.ok ? [] : result.problems).toEqual([]);
  });

  it('is in Arabic, English and Hebrew and names the address in each', () => {
    const result = parseHelpPage(json, 'forward-receipts-by-email');
    if (!result.ok) throw new Error('invalid');
    expect(result.page.languages).toEqual(['ar', 'en', 'he']);
    for (const language of ['ar', 'en', 'he'] as const) expect(result.page.lead[language]).toContain('receipts@inbox.mtb3a.com');
  });

  it('stays out of the production build while it is a draft, and shows in the QA build', () => {
    const files = [{ name: 'forward-receipts-by-email.json', json }];
    expect(helpCatalog({ files, reviews: [] }).page('forward-receipts-by-email')).toBeUndefined();
    expect(helpCatalog({ files, reviews: [], includeDrafts: true }).page('forward-receipts-by-email')).toBeDefined();
  });

  it('does not claim tax validity or a figure for the limit', () => {
    const text = JSON.stringify(json);
    expect(text).not.toMatch(/\b\d+ (?:receipts|emails)\b/i);
    expect(text).not.toMatch(/valid for tax|tax[- ]valid|מסמך תקף/i);
  });
});
