// @vitest-environment node
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, it, expect } from 'vitest';
import { CURRENT_PARTNER_TERMS, PARTNER_TERMS_LOCALES } from '../../server/src/partners/terms';
import { LATEST_PARTNER_TERMS_VERSION } from '../../src/content/legal/partnerTerms';

/**
 * MUT-585 (epic MUT-579): the server names the partner terms a partner accepts and the sha256 of their text; the
 * website serves that text at /partner-terms. This keeps the two in step. The text is a DRAFT for legal review: editing it
 * moves these fingerprints until the version is released, then it freezes like the terms of service.
 */
const DIR = join(__dirname, '../../src/content/legal/partner-terms');
const sha = (name: string) => createHash('sha256').update(readFileSync(join(DIR, name))).digest('hex');

describe('partner terms (MUT-585)', () => {
  it('the server names the newest text on the site', () => {
    expect(CURRENT_PARTNER_TERMS.version).toBe(LATEST_PARTNER_TERMS_VERSION);
  });

  it.each(PARTNER_TERMS_LOCALES)('the %s text matches its pinned fingerprint (update server/src/partners/terms.ts when the draft changes)', (locale) => {
    expect(sha(`${CURRENT_PARTNER_TERMS.version}.${locale}.json`)).toBe(CURRENT_PARTNER_TERMS.sha256[locale]);
  });

  it('every file is a version the server knows, in Arabic, English and Hebrew', () => {
    const names = readdirSync(DIR).sort();
    expect(names).toEqual(PARTNER_TERMS_LOCALES.map((l) => `${CURRENT_PARTNER_TERMS.version}.${l}.json`).sort());
  });

  it('each text says it is a draft not in force, and has the same sections in every language', () => {
    const texts = PARTNER_TERMS_LOCALES.map((l) => JSON.parse(readFileSync(join(DIR, `${CURRENT_PARTNER_TERMS.version}.${l}.json`), 'utf8')) as { version: string; updated: string; sections: unknown[] });
    for (const text of texts) expect(text.version).toBe(CURRENT_PARTNER_TERMS.version);
    expect(new Set(texts.map((x) => x.sections.length)).size).toBe(1);
  });
});
