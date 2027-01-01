import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { compareVersions, versionOf } from './team-contract.js';

/**
 * MUT-2571: the billing engine's contract, vendored from barmajiyat-platform `services/billing` (consumers never install a
 * service). The files are byte-for-byte copies; `vendored.json` beside them says which commit and each file's SHA-256.
 *
 *   npm run billing:vendor [-- --ref <ref>]   copies them (git show, never the working tree). Refuses an older contract.
 *   npm run billing:check                     nobody edited a copy by hand.
 */
const HERE = dirname(fileURLToPath(import.meta.url));
export const CONTRACT_DIR = resolve(HERE, '../billing/engine/contract');
const SOURCE = 'services/billing';
const CONTRACT = 'engine.openapi.yaml';
/** Source path → where it goes. The layout is kept, so the copies' own imports work. */
export const FILES: Readonly<Record<string, string>> = {
  [CONTRACT]: CONTRACT,
  'catalog/catalog.json': 'catalog.json',
  'catalog/jurisdictions.json': 'jurisdictions.json',
  'src/catalog.schema.ts': 'catalog.schema.ts',
  'src/jurisdictions.ts': 'jurisdictions.ts',
  'src/calendar.ts': 'calendar.ts',
  'src/engine/types.ts': 'engine/types.ts',
  'src/engine/bodies.ts': 'engine/bodies.ts',
  'src/engine/conformance.ts': '__tests__/conformance.ts',
};
interface Manifest { source: string; ref: string; commit: string; version: string; files: Record<string, string> }

const sha256 = (text: string): string => createHash('sha256').update(text).digest('hex');
const read = (name: string): string | null => { try { return readFileSync(join(CONTRACT_DIR, name), 'utf8'); } catch { return null; } };

export function problems(manifest: Manifest, contents: (name: string) => string | null): string[] {
  const found = Object.values(FILES).flatMap((name) => {
    const text = contents(name);
    return text === null ? [`${name} is missing`] : sha256(text) === manifest.files[name] ? [] : [`${name} was edited: run billing:vendor again`];
  });
  const yaml = contents(CONTRACT);
  if (yaml !== null && versionOf(yaml) !== manifest.version) found.push(`vendored.json says ${manifest.version} but the contract says ${versionOf(yaml)}`);
  return found;
}

function main(argv: string[]): number {
  const known = read('vendored.json');
  const manifest = known === null ? null : (JSON.parse(known) as Manifest);
  if (argv.includes('--check')) {
    const found = manifest ? problems(manifest, read) : ['vendored.json is missing'];
    for (const p of found) console.error(p);
    if (found.length === 0) console.log(`billing contract ${manifest!.version} ok`);
    return found.length === 0 ? 0 : 1;
  }
  const at = argv.indexOf('--ref');
  const ref = (at >= 0 && argv[at + 1]) || 'origin/mac-main';
  const dir = process.env.BARMAJIYAT_PLATFORM_DIR ?? join(homedir(), 'Work/Barmajiyat/barmajiyat-platform');
  const git = (...args: string[]) => execFileSync('git', ['-C', dir, ...args], { encoding: 'utf8', maxBuffer: 1 << 26 });
  const texts = Object.entries(FILES).map(([from, to]) => [to, git('show', `${ref}:${SOURCE}/${from}`)] as const);
  const version = versionOf(texts.find(([to]) => to === CONTRACT)![1]);
  if (manifest && compareVersions(version, manifest.version) < 0) throw new Error(`refusing ${version}: ${manifest.version} is already vendored`);
  for (const [to, text] of texts) {
    mkdirSync(dirname(join(CONTRACT_DIR, to)), { recursive: true });
    writeFileSync(join(CONTRACT_DIR, to), text);
  }
  const next: Manifest = { source: `barmajiyat-platform ${SOURCE}`, ref, commit: git('rev-parse', '--short=9', `${ref}^{commit}`).trim(), version, files: Object.fromEntries(texts.map(([to, text]) => [to, sha256(text)])) };
  writeFileSync(join(CONTRACT_DIR, 'vendored.json'), `${JSON.stringify(next, null, 2)}\n`);
  console.log(`vendored billing contract ${version} from ${ref} @ ${next.commit}`);
  return 0;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try { process.exitCode = main(process.argv.slice(2)); } catch (e) { console.error((e as Error).message); process.exitCode = 1; }
}
