import { spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';

/**
 * MUT-1211 (ADR-433 decision 3, ADR-453) AC1, AC2, AC8: scripts/israel-backup.sh, the weekly Cloud Run job that copies
 * the books to AWS S3 il-central-1. Every CLI is a fake on PATH (jq is the real one):
 *   curl     the metadata server (Google ID token, access token) and the GCS JSON API (list, read an object)
 *   psql     the snapshot holder and the per-table sums
 *   pg_dump  a dump that carries a plaintext marker
 *   age      "encrypts" by rot13 under age's header, so a plaintext marker can't survive it
 *   aws      `s3 cp -` stores what it reads under FAKE_S3/<bucket>/<key>, records its arguments and the web identity
 *            it was given, and checks the temp dir for plaintext at every upload
 * Proven: every object is encrypted (to both recipients) before upload; quarter copies go to the quarter bucket with
 * the quarter tag; a failed upload exits non-zero and uploads no manifest; nothing plaintext stays in, or ever passes
 * through, the temp dir; the job refuses an AWS access key.
 */
const SCRIPT = resolve(dirname(fileURLToPath(import.meta.url)), '../../../scripts/israel-backup.sh');
const root = mkdtempSync(join(tmpdir(), 'israel-backup-'));
const bin = join(root, 'bin');
const calls = join(root, 'calls.log');
const leaks = join(root, 'leaks.log');
const s3 = join(root, 's3');
const work = join(root, 'tmp');
mkdirSync(bin);
afterAll(() => rmSync(root, { recursive: true, force: true }));

const R1 = `age1${'q'.repeat(58)}`;
const R2 = `age1${'z'.repeat(58)}`;
const ROLE = 'arn:aws:iam::123456789012:role/mtb3a-israel-backup-writer';
const OBJECTS = [
  { name: 'org/o1/expense-receipts/r1', size: '11', md5Hash: 'bWQ1LXIx' },
  { name: 'org/o1/a 2.pdf', size: '22', md5Hash: 'bWQ1LWEy' },
];

const fakes: Record<string, string> = {
  curl: `#!/bin/bash
echo "curl $*" >> "${calls}"
url="\${@: -1}"
[[ -n "$FAKE_CURL_FAIL" && "$url" == *"$FAKE_CURL_FAIL"* ]] && exit 22
case "$url" in
  *computeMetadata*/identity*) printf 'fake-google-id-token' ;;
  *computeMetadata*/token*) printf '{"access_token":"fake-access-token","expires_in":3599}' ;;
  *alt=media*) printf 'PLAINTEXT-FILE %s' "$url" ;;
  *storage/v1/b/*/o*) printf '%s' "$FAKE_LISTING" ;;
  *) echo "unexpected url $url" >&2; exit 2 ;;
esac
`,
  psql: `#!/bin/bash
echo "psql $*" >> "${calls}"
args="$*"
if [[ "$args" != *" -c "* ]]; then
  while IFS= read -r line; do
    echo "psql-holder $line" >> "${calls}"
    case "$line" in
      *pg_export_snapshot*) echo "00000003-0000001B-1" ;;
      COMMIT*) exit 0 ;;
    esac
  done
  exit 0
fi
case "$args" in
  *"SET TRANSACTION SNAPSHOT '00000003-0000001B-1'"*) printf 'customers|2|c0ffee\\nentries|5|beef01\\n' ;;
  *pg_tables*) printf 'customers\\nentries\\n' ;;
  *) echo "unexpected psql $args" >&2; exit 3 ;;
esac
`,
  pg_dump: `#!/bin/bash
echo "pg_dump $* host=$PGHOST user=$PGUSER db=$PGDATABASE" >> "${calls}"
printf 'PGDMP PLAINTEXT-DB-ROW'
`,
  age: `#!/bin/bash
echo "age $*" >> "${calls}"
printf 'age-encryption.org/v1\\n'
tr 'A-Za-z' 'N-ZA-Mn-za-m'
`,
  aws: `#!/bin/bash
echo "aws $* role=$AWS_ROLE_ARN token=$(cat "$AWS_WEB_IDENTITY_TOKEN_FILE" 2>/dev/null) key=$AWS_ACCESS_KEY_ID" >> "${calls}"
find "$TMPDIR" -type f -exec grep -l PLAINTEXT {} + >> "${leaks}" 2>/dev/null
[[ "$1 $2 $3" == "s3 cp -" ]] || { echo "unexpected aws $*" >&2; exit 4; }
dest="\${4#s3://}"
if [[ -n "$FAKE_AWS_FAIL" && "$dest" == *"$FAKE_AWS_FAIL"* ]]; then cat >/dev/null; echo "upload failed: $dest" >&2; exit 1; fi
mkdir -p "${s3}/$(dirname "$dest")"
cat > "${s3}/$dest"
`,
};
for (const [tool, body] of Object.entries(fakes)) {
  writeFileSync(join(bin, tool), body);
  chmodSync(join(bin, tool), 0o755);
}

const ENV = {
  DATABASE_URL: 'postgresql://mutaba3a_api:dbpass0123456789@localhost/mutaba3a?host=/cloudsql/p:me-west1:mutaba3a-pg&connection_limit=5',
  BACKUP_BUCKETS: 'p-mutaba3a-attachments',
  AGE_RECIPIENTS: `${R1},${R2}`,
  AWS_ROLE_ARN: ROLE,
  AWS_REGION: 'il-central-1',
  S3_WEEKLY_BUCKET: 'weekly-b',
  S3_QUARTER_BUCKET: 'quarter-b',
  BACKUP_DATE: '2027-02-14',
  FAKE_LISTING: JSON.stringify({ items: OBJECTS }),
};

function backup(env: Record<string, string> = {}) {
  const run = spawnSync('bash', [SCRIPT], {
    encoding: 'utf8',
    env: { PATH: `${bin}:/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin`, HOME: root, TMPDIR: work, ...ENV, ...env },
    input: '',
    timeout: 20_000,
  });
  const log = existsSync(calls) ? readFileSync(calls, 'utf8') : '';
  return { status: run.status, out: run.stdout, err: run.stderr, log };
}

function uploaded(): string[] {
  const out: string[] = [];
  const walk = (dir: string) => {
    for (const e of readdirSync(dir, { withFileTypes: true })) {
      const p = join(dir, e.name);
      if (e.isDirectory()) walk(p);
      else out.push(p.slice(s3.length + 1));
    }
  };
  if (existsSync(s3)) walk(s3);
  return out.sort();
}

beforeEach(() => {
  for (const p of [calls, leaks, s3, work]) rmSync(p, { recursive: true, force: true });
  mkdirSync(work);
});

describe('israel-backup.sh', { timeout: 30_000 }, () => {
  it('exports the database, every stored object and the manifest last, each one age-encrypted to both recipients', () => {
    const r = backup();
    expect(r.status, r.err).toBe(0);
    expect(uploaded()).toEqual([
      'weekly-b/2027-02-14/db/mutaba3a.dump.age',
      'weekly-b/2027-02-14/files/p-mutaba3a-attachments/org/o1/a 2.pdf.age',
      'weekly-b/2027-02-14/files/p-mutaba3a-attachments/org/o1/expense-receipts/r1.age',
      'weekly-b/2027-02-14/manifest.age',
    ]);
    for (const key of uploaded()) {
      const body = readFileSync(join(s3, key), 'utf8');
      expect(body.startsWith('age-encryption.org/v1\n'), key).toBe(true);
      expect(body, key).not.toContain('PLAINTEXT');
    }
    const ages = r.log.split('\n').filter((l) => l.startsWith('age '));
    expect(ages).toHaveLength(4);
    for (const line of ages) expect(line).toBe(`age -r ${R1} -r ${R2}`);
    const uploads = r.log.split('\n').filter((l) => l.startsWith('aws s3 cp'));
    expect(uploads.at(-1)).toContain('/manifest.age');
    expect(r.out).toContain('"severity":"NOTICE"');
  });

  it('dumps the database in custom format from the snapshot the sums were read in', () => {
    const r = backup();
    expect(r.status, r.err).toBe(0);
    expect(r.log).toContain('psql-holder BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY;');
    expect(r.log).toMatch(/pg_dump -Fc --snapshot=00000003-0000001B-1 host=\/cloudsql\/p:me-west1:mutaba3a-pg user=mutaba3a_api db=mutaba3a/);
    const manifest = readFileSync(join(s3, 'weekly-b/2027-02-14/manifest.age'), 'utf8');
    // rot13 of the manifest's lines: "table|customers|2|c0ffee" and the objects with their GCS md5.
    const plain = manifest.replace(/[A-Za-z]/g, (c) => String.fromCharCode(((c.toLowerCase().charCodeAt(0) - 97 + 13) % 26) + (c === c.toLowerCase() ? 97 : 65)));
    expect(plain).toContain('table|customers|2|c0ffee');
    expect(plain).toContain('table|entries|5|beef01');
    expect(plain).toContain('object|p-mutaba3a-attachments|org/o1/a 2.pdf|22|bWQ1LWEy');
    expect(plain).toContain('bucket|p-mutaba3a-attachments|2|33');
    expect(plain).toContain('kind|weekly');
  });

  it('reaches AWS by web identity only: a Google ID token for the role, no access key', () => {
    const r = backup();
    expect(r.status, r.err).toBe(0);
    expect(r.log).toContain(`computeMetadata/v1/instance/service-accounts/default/identity?audience=${ROLE}&format=full`);
    for (const line of r.log.split('\n').filter((l) => l.startsWith('aws '))) {
      expect(line).toContain(`role=${ROLE} token=fake-google-id-token key=`);
      expect(line).toMatch(/key=$/);
      expect(line).toContain('--region il-central-1');
    }
  });

  it('refuses to run with an AWS access key in its environment', () => {
    const r = backup({ AWS_ACCESS_KEY_ID: 'AKIAFAKEFAKEFAKEFAKE' });
    expect(r.status).not.toBe(0);
    expect(r.err).toContain('AWS_ACCESS_KEY_ID');
    expect(uploaded()).toEqual([]);
  });

  it('refuses a recipient that is not an age public key', () => {
    const r = backup({ AGE_RECIPIENTS: `${R1},AGE-SECRET-KEY-1ABC` });
    expect(r.status).not.toBe(0);
    expect(r.err).toMatch(/not an age public key/);
    expect(uploaded()).toEqual([]);
  });

  it.each([
    ['2027-01-03', 'quarter'],
    ['2027-04-07', 'quarter'],
    ['2027-07-05', 'quarter'],
    ['2027-10-01', 'quarter'],
    ['2027-01-08', 'weekly'],
    ['2027-02-02', 'weekly'],
    ['2027-12-05', 'weekly'],
  ])('%s is a %s copy: its bucket and its tag', (date, kind) => {
    const r = backup({ BACKUP_DATE: date });
    expect(r.status, r.err).toBe(0);
    const bucket = kind === 'quarter' ? 'quarter-b' : 'weekly-b';
    expect(uploaded().every((k) => k.startsWith(`${bucket}/${date}/`))).toBe(true);
    for (const line of r.log.split('\n').filter((l) => l.startsWith('aws s3 cp'))) {
      expect(line).toContain(`--metadata mtb3a-copy=${kind}`);
    }
  });

  it('a failed upload exits non-zero, logs an error and uploads no manifest', () => {
    const r = backup({ FAKE_AWS_FAIL: 'expense-receipts/r1' });
    expect(r.status).not.toBe(0);
    expect(r.err).toContain('"severity":"ERROR"');
    expect(uploaded()).not.toContain('weekly-b/2027-02-14/manifest.age');
  });

  it('a failed database dump exits non-zero and uploads no manifest', () => {
    const failbin = join(root, 'failbin');
    mkdirSync(failbin, { recursive: true });
    writeFileSync(join(failbin, 'pg_dump'), '#!/bin/bash\nprintf "PGDMP partial"\nexit 1\n');
    chmodSync(join(failbin, 'pg_dump'), 0o755);
    const r = backup({ PATH: `${failbin}:${bin}:/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin` });
    expect(r.status).not.toBe(0);
    expect(r.err).toContain('"severity":"ERROR"');
    expect(uploaded()).not.toContain('weekly-b/2027-02-14/manifest.age');
  });

  it('a stored object it cannot read exits non-zero', () => {
    const r = backup({ FAKE_CURL_FAIL: 'alt=media' });
    expect(r.status).not.toBe(0);
    expect(uploaded()).not.toContain('weekly-b/2027-02-14/manifest.age');
  });

  it('leaves nothing in its temp dir and never holds plaintext there, on success and on failure', () => {
    expect(backup().status).toBe(0);
    expect(readdirSync(work)).toEqual([]);
    expect(backup({ FAKE_AWS_FAIL: 'db/' }).status).not.toBe(0);
    expect(readdirSync(work)).toEqual([]);
    expect(existsSync(leaks) ? readFileSync(leaks, 'utf8') : '').toBe('');
  });
});
