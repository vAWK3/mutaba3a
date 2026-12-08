import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

/**
 * MUT-1211 (ADR-433 decision 3, ADR-453) AC6: `npm run backup:restore-drill`
 * (scripts/israel-backup-restore-drill.sh). Run by Basel with his age identity, never by CI against production. Proven
 * here with fakes on PATH: the dry run prints the whole sequence and calls nothing; every command that creates or
 * deletes an instance names a scratch instance in me-west1; a full run finds the latest export across both buckets,
 * restores it decrypted as a stream (no plaintext on disk), compares every table's rows and checksum and a sample of
 * stored objects with the manifest, prints the INFRA.md rows, and deletes the scratch instance on success and on a
 * mismatch.
 *
 * The fake age "decrypts" what israel-backup.test.ts's fake encrypts: the age header, then rot13.
 */
const SCRIPT = resolve(dirname(fileURLToPath(import.meta.url)), '../../../scripts/israel-backup-restore-drill.sh');
const root = mkdtempSync(join(tmpdir(), 'israel-drill-'));
const bin = join(root, 'bin');
const calls = join(root, 'calls.log');
const s3 = join(root, 's3');
const work = join(root, 'tmp');
const identity = join(root, 'identity.txt');
const NO_FILE = join(root, 'no-such-file');
mkdirSync(bin);
writeFileSync(identity, 'AGE-SECRET-KEY-1FAKEFAKEFAKE\n', { mode: 0o600 });
afterAll(() => rmSync(root, { recursive: true, force: true }));

let port = 0;
beforeAll(async () => {
  port = await new Promise<number>((done) => {
    const srv = createServer();
    srv.listen(0, '127.0.0.1', () => {
      const p = (srv.address() as { port: number }).port;
      srv.close(() => done(p));
    });
  });
});

const rot13 = (s: string) =>
  s.replace(/[A-Za-z]/g, (c) => {
    const base = c <= 'Z' ? 65 : 97;
    return String.fromCharCode(((c.charCodeAt(0) - base + 13) % 26) + base);
  });
const sealed = (plain: string) => `age-encryption.org/v1\n${rot13(plain)}`;

function put(key: string, plain: string) {
  const path = join(s3, key);
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, sealed(plain));
}

// An object's md5, base64, as GCS reports md5Hash.
const md5b64 = (s: string) => createHash('md5').update(s).digest('base64');

function seed(manifestSums = 'table|customers|2|c0ffee\ntable|entries|5|beef01\n') {
  rmSync(s3, { recursive: true, force: true });
  // An older weekly export, a newer quarter one, and an even newer weekly one with no manifest (unfinished).
  for (const [bucket, date] of [['weekly-b', '2026-12-27'], ['quarter-b', '2027-01-03']] as const) {
    put(`${bucket}/${date}/db/mutaba3a.dump.age`, 'PGDMP RESTORABLE');
    put(`${bucket}/${date}/files/p-mutaba3a-attachments/org/o1/r1.age`, 'FILE-ONE');
    put(`${bucket}/${date}/files/p-mutaba3a-attachments/org/o1/r2.age`, 'FILE-TWO');
    put(
      `${bucket}/${date}/manifest.age`,
      `mtb3a-israel-backup|1\ndate|${date}\nkind|${bucket === 'quarter-b' ? 'quarter' : 'weekly'}\nsnapshot|00000003-1\n` +
        manifestSums +
        `bucket|p-mutaba3a-attachments|2|16\n` +
        `object|p-mutaba3a-attachments|org/o1/r1|8|${md5b64('FILE-ONE')}\n` +
        `object|p-mutaba3a-attachments|org/o1/r2|8|${md5b64('FILE-TWO')}\n`,
    );
  }
  put('weekly-b/2027-01-10/db/mutaba3a.dump.age', 'PGDMP UNFINISHED');
}

const fakes: Record<string, string> = {
  gcloud: `#!/bin/bash
echo "gcloud $*" >> "${calls}"
[[ -n "$FAKE_GCLOUD_TOUCH_FAILS" ]] && exit 99
exit 0
`,
  'cloud-sql-proxy': `#!/bin/bash
echo "cloud-sql-proxy $*" >> "${calls}"
exec "${process.execPath}" -e "require('net').createServer((s) => s.end()).listen(Number(process.argv[1]), '127.0.0.1')" "$3"
`,
  psql: `#!/bin/bash
echo "psql $* db=$PGDATABASE port=$PGPORT" >> "${calls}"
case "$*" in
  *pg_tables*) printf 'customers\\nentries\\n' ;;
  *md5*) printf 'customers|2|c0ffee\\nentries|5|beef01\\n' ;;
  *) exit 0 ;;
esac
`,
  pg_restore: `#!/bin/bash
echo "pg_restore $* stdin=$(head -c 5)" >> "${calls}"
cat >/dev/null
`,
  age: `#!/bin/bash
echo "age $*" >> "${calls}"
[[ "$1" == "-d" ]] || exit 9
tail -n +2 | tr 'A-Za-z' 'N-ZA-Mn-za-m'
`,
  aws: `#!/bin/bash
echo "aws $*" >> "${calls}"
case "$1 $2" in
  "s3 ls")
    path="\${3#s3://}"
    dir="${s3}/$path"
    if [[ "$4" == "--recursive" ]]; then
      [[ -d "$dir" ]] && (cd "$dir" && find . -type f | sed 's|^\\./|2027-01-01 00:00:00 1 |')
    else
      [[ -d "$dir" ]] && for d in "$dir"/*/; do [[ -d "$d" ]] && echo "                           PRE $(basename "$d")/"; done
    fi
    exit 0 ;;
  "s3api head-object")
    bucket=""; key=""
    while [[ $# -gt 0 ]]; do case "$1" in --bucket) bucket="$2"; shift 2 ;; --key) key="$2"; shift 2 ;; *) shift ;; esac; done
    [[ -f "${s3}/$bucket/$key" ]] && { echo '{}'; exit 0; }
    echo "Not Found" >&2; exit 254 ;;
  "s3 cp")
    [[ "$4" == "-" ]] || exit 8
    src="\${3#s3://}"
    [[ -f "${s3}/$src" ]] || { echo "NoSuchKey $src" >&2; exit 1; }
    cat "${s3}/$src" ;;
  *) echo "unexpected aws $*" >&2; exit 4 ;;
esac
`,
};
for (const [tool, body] of Object.entries(fakes)) {
  writeFileSync(join(bin, tool), body);
  chmodSync(join(bin, tool), 0o755);
}

function drill(env: Record<string, string>, ...args: string[]) {
  const run = spawnSync('perl', ['-MPOSIX', '-e', 'POSIX::setsid(); exec @ARGV', 'bash', SCRIPT, ...args], {
    encoding: 'utf8',
    env: {
      PATH: `${bin}:/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin`,
      HOME: root,
      TMPDIR: work,
      DEPLOY_ENV_FILE: NO_FILE,
      GCP_CONFIG: NO_FILE,
      DRILL_PROXY_PORT: String(port),
      ...env,
    },
    input: '',
    timeout: 25_000,
  });
  const log = existsSync(calls) ? readFileSync(calls, 'utf8') : '';
  return { status: run.status, out: run.stdout, err: run.stderr, log };
}

const BASE = ['--project', 'mtb3a-production-il', '--identity', identity, '--weekly-bucket', 'weekly-b', '--quarter-bucket', 'quarter-b'];

beforeEach(() => {
  for (const p of [calls, work]) rmSync(p, { recursive: true, force: true });
  mkdirSync(work);
  seed();
});

const scratchTargets = (log: string) =>
  log
    .split('\n')
    .filter((l) => /^gcloud sql (instances (create|delete)|databases create|users set-password)/.test(l))
    .map((l) => l.match(/^gcloud sql (?:instances (?:create|delete) (\S+)|databases create \S+ --instance=(\S+)|users set-password \S+ --instance=(\S+))/)?.slice(1).find(Boolean));

describe('israel-backup-restore-drill.sh', { timeout: 30_000 }, () => {
  it('prints usage and exits 2 without the identity file', () => {
    const r = drill({}, '--project', 'p', '--weekly-bucket', 'w', '--quarter-bucket', 'q', '--dry-run');
    expect(r.status).toBe(2);
    expect(r.err).toContain('usage:');
    expect(r.log).toBe('');
  });

  it('dry run prints the sequence in me-west1 and calls nothing', () => {
    const r = drill({ FAKE_GCLOUD_TOUCH_FAILS: '1' }, ...BASE, '--dry-run');
    expect(r.status, r.err).toBe(0);
    expect(r.log).toBe('');
    expect(r.out).toMatch(/\+ gcloud sql instances create mutaba3a-pg-ildrill-\d{8}t\d{6} --project=mtb3a-production-il --region=me-west1 /);
    expect(r.out).toMatch(/--database-version=POSTGRES_16/);
    expect(r.out).toMatch(/\+ aws s3 cp s3:\/\/<bucket>\/<date>\/db\/mutaba3a\.dump\.age - \| age -d -i \S+ \| pg_restore /);
    expect(r.out).toMatch(/\+ gcloud sql instances delete mutaba3a-pg-ildrill-\d{8}t\d{6} /);
  });

  it('restores the latest finished export (both buckets), compares every table and a sample of files, and deletes the scratch instance', () => {
    const r = drill({}, ...BASE, '--yes');
    expect(r.status, r.err + r.out).toBe(0);
    expect(r.out).toContain('export 2027-01-03 (quarter) in s3://quarter-b/2027-01-03/');
    expect(r.log).toContain('aws s3 cp s3://quarter-b/2027-01-03/db/mutaba3a.dump.age -');
    expect(r.log).toMatch(/pg_restore .*--no-owner .* stdin=PGDMP/);
    expect(r.log).toContain(`age -d -i ${identity}`);
    expect(r.out).toMatch(/\| 2027-01-03 \| quarter \| 2\/2 tables match \| 2\/2 objects \| 2\/2 sampled match \| pass \|/);
    const targets = scratchTargets(r.log);
    expect(targets.length).toBeGreaterThanOrEqual(2);
    for (const t of targets) expect(t).toMatch(/^mutaba3a-pg-ildrill-\d{8}t\d{6}$/);
    expect(r.log).toMatch(/gcloud sql instances create \S+ --project=mtb3a-production-il --region=me-west1 /);
    expect(r.log).toMatch(/gcloud sql instances delete mutaba3a-pg-ildrill-/);
  });

  it('--date picks that export', () => {
    const r = drill({}, ...BASE, '--yes', '--date', '2026-12-27');
    expect(r.status, r.err).toBe(0);
    expect(r.out).toContain('export 2026-12-27 (weekly) in s3://weekly-b/2026-12-27/');
  });

  it('a table that differs from the manifest fails the drill, names the table, and still deletes the instance', () => {
    seed('table|customers|2|c0ffee\ntable|entries|6|beef02\n');
    const r = drill({}, ...BASE, '--yes');
    expect(r.status).not.toBe(0);
    expect(r.out + r.err).toContain('entries');
    expect(r.out).toMatch(/\| 1\/2 tables match \| .* \| fail \|/);
    expect(r.log).toMatch(/gcloud sql instances delete mutaba3a-pg-ildrill-/);
  });

  it('a missing stored object fails the drill', () => {
    rmSync(join(s3, 'quarter-b/2027-01-03/files/p-mutaba3a-attachments/org/o1/r2.age'));
    const r = drill({}, ...BASE, '--yes');
    expect(r.status).not.toBe(0);
    expect(r.out).toMatch(/\| 1\/2 objects \|/);
  });

  it('keeps nothing decrypted in its temp dir', () => {
    expect(drill({}, ...BASE, '--yes').status).toBe(0);
    expect(readdirSync(work)).toEqual([]);
  });

  it('refuses an identity file anyone else can read', () => {
    chmodSync(identity, 0o644);
    try {
      const r = drill({}, ...BASE, '--yes');
      expect(r.status).not.toBe(0);
      expect(r.err).toMatch(/chmod 600/);
    } finally {
      chmodSync(identity, 0o600);
    }
  });
});
