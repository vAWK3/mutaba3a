// @vitest-environment node
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { PHONE_GUIDES_FORMAT, phoneBundleOf, readGuides, serializeBundle, sha256Of } from '../build-phone-guides';

/**
 * MUT-677 (epic MUT-672): the phone ships a byte-identical copy of this bundle at `assets/guides/guides.json` in
 * mutaba3a-flutter, pinned there by the same sha256 as below. A change to a guide that has `phone` in its surfaces (or
 * a guide gaining or losing `phone`) fails here until the pin moves; then copy the bundle in the same phone release:
 *
 *   npx tsx scripts/build-phone-guides.ts --out <mutaba3a-flutter>/assets/guides/guides.json
 *
 * and set the same hash in the phone's `test/domain/guides/guide_bundle_test.dart`.
 */
const PINNED_SHA256 = '97467bde737dbb654e1e58519a6655f3d6865f8dd45fa62d49d74646d64677e2';

/** The live guides the phone ships (Basel, 2026-12-07; MUT-672 promoted seven more). A draft joins only when he promotes it into src/content/guides/. */
const PHONE_GUIDE_IDS = [
  'accountant-access',
  'books-check-after-upload',
  'convert-between-currencies',
  'issue-first-invoice',
  'owed-and-payments',
  'record-income-and-expenses',
  'save-for-a-goal',
  'scan-a-receipt',
  'see-what-you-kept',
  'share-a-bank-text',
  'tax-authority',
  'use-mtb3a-on-the-web',
  'what-an-event-costs',
  'your-business-page',
  'your-clients-books',
  'your-customers',
];

describe('the phone guide bundle', () => {
  const text = serializeBundle(phoneBundleOf(readGuides()));

  it('carries exactly the live phone guides, sorted by id', () => {
    const bundle = JSON.parse(text) as { format: number; guides: Array<{ id: string; surfaces: string[] }> };
    expect(bundle.format).toBe(PHONE_GUIDES_FORMAT);
    expect(bundle.guides.map((g) => g.id)).toEqual(PHONE_GUIDE_IDS);
    for (const guide of bundle.guides) expect(guide.surfaces).toContain('phone');
  });

  it('is pinned by sha256 (the phone keeps a byte-identical copy)', () => {
    expect(sha256Of(text), 'a phone guide changed: re-copy the bundle to the phone and move both pins').toBe(PINNED_SHA256);
  });

  it('leaves out guides that are not for the phone and refuses an invalid file', () => {
    const dir = mkdtempSync(join(tmpdir(), 'phone-guides-'));
    const guide = (id: string, surfaces: string[]) => ({
      id,
      surfaces,
      title: { ar: 'ع', en: 'T' },
      lead: { ar: 'ع', en: 'L' },
      hero: 'guide-tax-hero',
      steps: [{ text: { ar: 'ع', en: 'S' }, scene: 'guide-tax-1' }],
    });
    writeFileSync(join(dir, 'b-phone.json'), JSON.stringify(guide('b-phone', ['portal', 'phone'])));
    writeFileSync(join(dir, 'a-web.json'), JSON.stringify(guide('a-web', ['portal', 'web'])));
    expect(phoneBundleOf(readGuides(dir)).guides.map((g) => g.id)).toEqual(['b-phone']);

    writeFileSync(join(dir, 'c-bad.json'), JSON.stringify({ ...guide('c-bad', ['phone']), steps: [] }));
    expect(() => readGuides(dir)).toThrow(/c-bad\.json: steps/);
  });

  it('never reads the drafts folder', () => {
    expect(readGuides().map((g) => g.id)).not.toContain('share-your-partner-link');
  });
});
