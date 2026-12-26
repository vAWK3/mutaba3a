import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { parse } from 'yaml';

/**
 * BAR-66: the Team service contract, vendored (consumers never install a service, barmajiyat-platform CLAUDE.md).
 *
 *   npm run team:vendor   copies `services/team/openapi.yaml` from barmajiyat-platform's `main` (git show, never the
 *                         working tree) into `src/identity/team-openapi.yaml` under a stamp: source commit, version and
 *                         the body's SHA-256. Refuses a source whose `info.version` is older than the vendored one.
 *                         The strong sign-in vectors (BAR-221) come with it, from the same commit, their SHA-256 in the stamp.
 *   npm run team:check    the vendored body and vectors still match their stamp (nobody edited it by hand) and its version is the
 *                         one `team-client.ts` was written against (`TEAM_CONTRACT_VERSION`).
 *
 * The platform checkout is `BARMAJIYAT_PLATFORM_DIR`, else `~/Work/Barmajiyat/barmajiyat-platform`.
 */
const HERE = dirname(fileURLToPath(import.meta.url));
export const VENDORED_PATH = resolve(HERE, '../identity/team-openapi.yaml');
const SOURCE_PATH = 'services/team/openapi.yaml';
/** BAR-221: what counts as a strong sign-in, the same answers for the Team service and every app. */
export const VECTORS_PATH = resolve(HERE, '../identity/strong-sign-in.vectors.json');
const VECTORS_SOURCE_PATH = 'services/team/strong-sign-in.vectors.json';
const VECTORS_STAMP = /^# Do not edit by hand: .* strong-sign-in\.vectors\.json sha256 ([0-9a-f]{64})$/m;
const STAMP = /^# vendored: barmajiyat-platform (\S+) @ (\S+) \(([^)]+)\) version (\S+) sha256 ([0-9a-f]{64})\n/;

export interface Vendored { commit: string; ref: string; version: string; sha256: string; body: string }

const sha256 = (text: string): string => createHash('sha256').update(text).digest('hex');

export function versionOf(yamlText: string): string {
  const version = (parse(yamlText) as { info?: { version?: unknown } } | null)?.info?.version;
  if (typeof version !== 'string' || !/^\d+\.\d+\.\d+$/.test(version)) throw new Error('the contract has no info.version x.y.z');
  return version;
}

export function compareVersions(a: string, b: string): number {
  const pa = a.split('.').map(Number);
  const pb = b.split('.').map(Number);
  for (let i = 0; i < 3; i += 1) if (pa[i] !== pb[i]) return (pa[i] ?? 0) - (pb[i] ?? 0);
  return 0;
}

export function stamp(body: string, vectors: string, commit: string, ref: string): string {
  return `# vendored: barmajiyat-platform ${SOURCE_PATH} @ ${commit} (${ref}) version ${versionOf(body)} sha256 ${sha256(body)}\n`
    + `# Do not edit by hand: npm --prefix server run team:vendor; strong-sign-in.vectors.json sha256 ${sha256(vectors)}\n`
    + body;
}

export function readVendored(text: string): Vendored {
  const m = STAMP.exec(text);
  if (!m) throw new Error('team-openapi.yaml has no vendored stamp');
  const body = text.slice(text.indexOf('\n', m[0].length) + 1);
  return { commit: m[2]!, ref: m[3]!, version: m[4]!, sha256: m[5]!, body };
}

/** Problems with the vendored file; empty when it is sound. */
export function checkVendored(text: string, vectors: string, clientVersion: string): string[] {
  let v: Vendored;
  try {
    v = readVendored(text);
  } catch (e) {
    return [(e as Error).message];
  }
  const problems: string[] = [];
  if (sha256(v.body) !== v.sha256) problems.push('the vendored body was edited: run team:vendor again');
  if (versionOf(v.body) !== v.version) problems.push(`the stamp says ${v.version} but the body says ${versionOf(v.body)}`);
  if (VECTORS_STAMP.exec(text)?.[1] !== sha256(vectors)) problems.push('strong-sign-in.vectors.json was edited or not vendored with the contract: run team:vendor again');
  if (v.version !== clientVersion) problems.push(`team-client.ts is written against ${clientVersion}, the vendored contract is ${v.version}`);
  return problems;
}

/** The new file's text; throws when the source is older than what is vendored. */
export function vendorText(source: string, vectors: string, commit: string, ref: string, current: string | null): string {
  if (current) {
    const was = readVendored(current).version;
    if (compareVersions(versionOf(source), was) < 0) throw new Error(`refusing ${versionOf(source)}: ${was} is already vendored`);
  }
  return stamp(source, vectors, commit, ref);
}

function platformDir(): string {
  return process.env.BARMAJIYAT_PLATFORM_DIR ?? join(homedir(), 'Work/Barmajiyat/barmajiyat-platform');
}

async function main(argv: string[]): Promise<number> {
  if (argv.includes('--check')) {
    const { TEAM_CONTRACT_VERSION } = await import('../identity/team-client.js');
    const problems = checkVendored(readFileSync(VENDORED_PATH, 'utf8'), readFileSync(VECTORS_PATH, 'utf8'), TEAM_CONTRACT_VERSION);
    for (const p of problems) console.error(p);
    if (problems.length === 0) console.log(`team contract ${TEAM_CONTRACT_VERSION} ok`);
    return problems.length === 0 ? 0 : 1;
  }
  const refAt = argv.indexOf('--ref');
  const ref = refAt >= 0 && argv[refAt + 1] ? argv[refAt + 1]! : 'main';
  const git = (...args: string[]) => execFileSync('git', ['-C', platformDir(), ...args], { encoding: 'utf8' });
  const source = git('show', `${ref}:${SOURCE_PATH}`);
  const vectors = git('show', `${ref}:${VECTORS_SOURCE_PATH}`);
  const commit = git('rev-parse', '--short=9', `${ref}^{commit}`).trim();
  let current: string | null = null;
  try {
    current = readFileSync(VENDORED_PATH, 'utf8');
  } catch {
    current = null;
  }
  writeFileSync(VENDORED_PATH, vendorText(source, vectors, commit, ref, current));
  writeFileSync(VECTORS_PATH, vectors);
  console.log(`vendored team contract ${versionOf(source)} from ${ref} @ ${commit}`);
  return 0;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main(process.argv.slice(2)).then((code) => { process.exitCode = code; }, (e: Error) => { console.error(e.message); process.exitCode = 1; });
}
