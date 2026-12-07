/**
 * `npm run guides:phone` (MUT-677, epic MUT-672): the phone's guide bundle. Reads every live guide in
 * `src/content/guides/*.json`, keeps those whose `surfaces` include `phone`, checks each through `parseGuide`, and
 * writes one stable `guides.json` (guides sorted by id, keys in file order, two-space JSON, trailing newline).
 *
 * The phone keeps a byte-identical copy at `assets/guides/guides.json` in mutaba3a-flutter; its sha256 is pinned in
 * `scripts/__tests__/phone-guides.test.ts` here, so a guide edit that reaches the phone bumps the pin and the copy in
 * the same change (the moments catalog pattern). Drafts (`src/content/guide-drafts/`) are never read: a draft joins
 * the phone only when it is promoted into `src/content/guides/`.
 *
 *   npx tsx scripts/build-phone-guides.ts                 # prints the bundle and its sha256 to stderr
 *   npx tsx scripts/build-phone-guides.ts --out <file>    # writes it (e.g. the Flutter repo's assets/guides/guides.json)
 */
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { parseGuide, type Guide } from '../src/content/guides/guideSchema';

/** Bumped when the bundle's shape (not its guides) changes, so the phone can refuse a bundle it cannot read. */
export const PHONE_GUIDES_FORMAT = 1;

export const GUIDES_DIR = fileURLToPath(new URL('../src/content/guides', import.meta.url));

export interface PhoneGuideBundle {
  format: number;
  guides: Guide[];
}

/** Every guide file in `dir`, parsed; throws on the first invalid file (CI's guides test names its problems). */
export function readGuides(dir: string = GUIDES_DIR): Guide[] {
  return readdirSync(dir)
    .filter((name) => name.endsWith('.json'))
    .sort()
    .map((name) => {
      const id = name.replace(/\.json$/, '');
      const result = parseGuide(JSON.parse(readFileSync(join(dir, name), 'utf8')), id);
      if (!result.ok) throw new Error(`${name}: ${result.problems.join('; ')}`);
      return result.guide;
    });
}

/** The bundle: phone guides only, sorted by id. */
export function phoneBundleOf(guides: readonly Guide[]): PhoneGuideBundle {
  const phone = guides.filter((guide) => guide.surfaces.includes('phone')).sort((a, b) => a.id.localeCompare(b.id));
  return { format: PHONE_GUIDES_FORMAT, guides: phone };
}

/** The exact bytes the phone ships. */
export function serializeBundle(bundle: PhoneGuideBundle): string {
  return `${JSON.stringify(bundle, null, 2)}\n`;
}

export const sha256Of = (text: string) => createHash('sha256').update(text).digest('hex');

function main(argv: string[]): void {
  const text = serializeBundle(phoneBundleOf(readGuides()));
  const outAt = argv.indexOf('--out');
  if (outAt >= 0) {
    const out = argv[outAt + 1];
    if (!out) throw new Error('--out needs a file path');
    writeFileSync(out, text);
    process.stderr.write(`wrote ${out}\n`);
  } else {
    process.stdout.write(text);
  }
  process.stderr.write(`sha256 ${sha256Of(text)}\n`);
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) main(process.argv.slice(2));
