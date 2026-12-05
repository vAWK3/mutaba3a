import { spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

/**
 * MUT-1212 (ADR-433): project-move.sh for the me-west1 move, mtb3a-production (europe-west1, the "previous" project)
 * → mtb3a-production-il (me-west1, config/gcp.json's project), and back (the rollback). malafat-production (me-west1)
 * is still the forwarder project. Every CLI is a fake on PATH; the fake gcloud refuses a call in the wrong region for
 * its project, so each step proves it uses each project's own region in both directions.
 *
 * Proven here: pre-check is read-only and prints the counts (AC3); secrets carries the three keys added since MUT-487
 * and the previous project's forwarder token (AC2); verify compares the carried keys and both object buckets (AC5);
 * signing makes the certificate for the new key and open refuses to switch signing off (AC4); freeze → open is timed
 * (AC8); forward from the previous project and the forwarder project's repoint both need one shared token (AC2, AC6);
 * malafat-url is a no-op when Malafat already uses the front door (AC6); the auth log is archived; the rollback.
 */
const SCRIPT = resolve(dirname(fileURLToPath(import.meta.url)), '../../../scripts/project-move.sh');
const SERVER_DIR = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
const IL = 'mtb3a-production-il';
const PREV = 'mtb3a-production';
const MAL = 'malafat-production';
const NODE_DIR = dirname(process.execPath);
const bin = mkdtempSync(join(tmpdir(), 'project-move-il-'));
const calls = join(bin, 'calls.log');
const home = join(bin, 'home');
const SECRETS = { db: 'PREVDBPASSWORDvalue0123456789abcdef', ilDb: 'ILDBPASSWORDvalue0123456789abcdef', pepper: 'PEPPERvalue0123456789abcdef0123456789', token: 'FWDTOKENvalue0123456789abcdef0123456789', seal: 'SEALvalue0123456789abcdef0123456789' };
// The commit the fake services run: this checkout's HEAD, which has src/forwarder.ts (forward's AM12 check).
const HEAD = spawnSync('git', ['-C', SERVER_DIR, 'rev-parse', 'HEAD'], { encoding: 'utf8' }).stdout.trim();

const fakes: Record<string, string> = {
  gcloud: `#!/bin/bash
echo "gcloud $*" >> "${calls}"
args="$*"
proj=""; reg=""; for a in "$@"; do case "$a" in --project=*) proj="\${a#--project=}" ;; --region=*|--location=*) reg="\${a#--*=}" ;; esac; done
if [[ -z "$proj" ]]; then
  case "$args" in *"gs://${IL}-"*) proj="${IL}" ;; *"gs://${PREV}-"*) proj="${PREV}" ;; *"gs://${MAL}-"*) proj="${MAL}" ;; esac
fi
want="me-west1"; [[ "$proj" == "${PREV}" ]] && want="europe-west1"
if [[ -n "$reg" && "$reg" != "$want" ]]; then echo "wrong region: $proj is in $want, not $reg" >&2; exit 95; fi
key=$(echo "$proj" | tr 'a-z-' 'A-Z_')
case "$args" in
  "run services describe"*)
    ing=all; grep -q -- "--project=$proj --ingress=internal" "${calls}" && ing=internal
    v="FAKE_\${key}_INGRESS"; [[ -n "\${!v}" ]] && ing="\${!v}"
    lv="FAKE_\${key}_LABEL"; av="FAKE_\${key}_ARGS"
    label="\${!lv-true}"; [[ "$proj" == "${IL}" ]] && label="\${FAKE_MTB3A_PRODUCTION_IL_LABEL-false}"
    printf 'https://%s.example.run\\t%s-docker.pkg.dev/%s/mutaba3a/mutaba3a-api:${HEAD}\\t%s\\t%s\\t%s\\n' "$proj" "$want" "$proj" "$label" "\${!av:-}" "$ing" ;;
  "run services update"*) ;;
  "scheduler jobs list"*) printf 'mutaba3a-account-purge,ENABLED\\n' ;;
  "scheduler jobs pause"*) ;;
  "sql instances describe"*) echo "$proj:$want:mutaba3a-pg" ;;
  "sql backups create"*|"sql backups restore"*) ;;
  "sql backups list"*) echo "1700000000000" ;;
  "storage rsync"*) ;;
  "storage ls gs://"*"-auth-log-archive/"*) exit 0 ;;
  "storage ls gs://${IL}-"*) printf 'gs://b/org/a/1\\ngs://b/org/a/2\\n'; [[ -n "$FAKE_IL_OBJECT_MISSING" ]] || printf 'gs://b/org/a/3\\n' ;;
  "storage ls"*) printf 'gs://b/org/a/1\\ngs://b/org/a/2\\ngs://b/org/a/3\\n' ;;
  "storage sign-url"*) echo "https://storage.example/signed" ;;
  "storage buckets describe"*) [[ -n "$FAKE_NO_ARCHIVE" ]] && exit 1; echo "the-bucket" ;;
  "storage cp"*) ;;
  "logging read"*) printf '[{"jsonPayload":{"event":"auth_event"}},{"jsonPayload":{"event":"auth_event"}}]' ;;
  "kms keys versions describe"*) printf '%s\\n' "\${FAKE_KMS_STATE:-ENABLED	HSM}" ;;
  "auth print-access-token"*) echo "ya29.ACCESSTOKENvalue" ;;
  "secrets versions access"*)
    case "$args" in
      *mutaba3a-api-forwarder-token*) v="FAKE_\${key}_TOKEN"; printf '%s' "\${!v:-${SECRETS.token}}" ;;
      *mutaba3a-api-session-pepper*) v="FAKE_\${key}_PEPPER"; printf '%s' "\${!v:-${SECRETS.pepper}}" ;;
      *mutaba3a-api-two-factor-seal-key*) printf '%s' "${SECRETS.seal}" ;;
      *malafat-web-mutaba3a-api-url*) [[ "$proj" == "${MAL}" ]] || exit 1; printf '%s' "\${FAKE_MALAFAT_URL-https://app.mtb3a.example}" ;;
      *) exit 1 ;;
    esac ;;
  "secrets versions add"*) n=$(wc -c | tr -d ' '); echo "added-bytes $n" >> "${calls}" ;;
  "artifacts docker images describe europe-west1-docker.pkg.dev/${PREV}"*) echo "sha256:src" ;;
  "artifacts docker images describe me-west1-docker.pkg.dev/${IL}"*) exit 1 ;;
  "container images add-tag"*) ;;
  *) echo "unexpected gcloud call: $args" >&2; exit 98 ;;
esac
`,
  terraform: `#!/bin/bash
proj="\${TF_DATA_DIR##*/.terraform-}"
echo "terraform[$proj] $*" >> "${calls}"
case "$1 $2" in
  "init "*) exit 0 ;;
  "state list") [[ "$proj" == "${IL}" && -n "$FAKE_IL_HAS_SECRETS" ]] && for r in db admin_token session_pepper job_token oauth_derive_key two_factor_seal_key payroll_pii_key inbound_hmac_secret 'forwarder_token[0]'; do echo "random_password.$r"; done; exit 0 ;;
  "state pull") [[ "$proj" == "${PREV}" ]] && printf '{"resources":[{"type":"random_password","name":"db","instances":[{"attributes":{"result":"${SECRETS.db}"}}]}]}'; exit 0 ;;
  "state mv") for a in "$@"; do case "$a" in -state-out=*) touch "\${a#-state-out=}" ;; esac; done; exit 0 ;;
  "state push") exit 0 ;;
  "plan "*) for a in "$@"; do case "$a" in -out=*) touch "\${a#-out=}" ;; esac; done; exit 0 ;;
  "show "*)
    act='"no-op"'; [[ -n "$FAKE_PLAN_REPLACE_SEAL" ]] && act='"delete","create"'
    printf '{"resource_changes":[{"address":"random_password.two_factor_seal_key","change":{"actions":[%s]}},{"address":"random_password.forwarder_token[0]","change":{"actions":["no-op"]}}]}' "$act" ;;
  "output -raw") if [[ "$proj" == "${IL}" ]]; then printf 'postgresql://mutaba3a_api:${SECRETS.ilDb}@127.0.0.1:5440/mutaba3a'; else printf 'postgresql://mutaba3a_api:${SECRETS.db}@127.0.0.1:5440/mutaba3a'; fi ;;
  "apply "*) exit 0 ;;
  *) echo "unexpected terraform call: $*" >&2; exit 97 ;;
esac
`,
  'cloud-sql-proxy': `#!/bin/bash
echo "cloud-sql-proxy $*" >> "${calls}"
exec "${process.execPath}" -e "require('net').createServer((s) => s.end()).listen(Number(process.argv[1]), '127.0.0.1')" "$3" fake-proxy-mut1212
`,
  psql: `#!/bin/bash
args="$*"
echo "psql options=$PGOPTIONS" >> "${calls}"
if [[ "$args" == *pg_stat_database* ]]; then echo "on,10,5,0"; exit 0; fi
if [[ "$args" == *issuer_details* ]]; then
  printf 'accounts|ACTIVE|-|12\\naccounts closing|-|-|1\\nissued documents|-|-|40\\nprofiles|BUSINESS|-|9\\nprofiles by invoicing country and dealer type|IL|EXEMPT|4\\nprofiles by invoicing country and dealer type|IL|LICENSED|3\\nprofiles by invoicing country and dealer type|none|none|14\\n'; exit 0
fi
if [[ "$args" == *pg_tables* ]]; then printf 'users\\n'; exit 0; fi
if [[ "$args" == *md5* ]]; then printf 'users|1|aaa\\n'; exit 0; fi
exit 96
`,
  curl: `#!/bin/bash
echo "curl $*" >> "${calls}"
if [[ "$*" == *http_code* ]]; then printf '404'; exit 0; fi
if [[ "$*" == *"-X PUT"* ]]; then cat >/dev/null; exit 0; fi
exit 0
`,
  npm: `#!/bin/bash
echo "npm $*" >> "${calls}"
out=""; prev=""; for a in "$@"; do [[ "$prev" == "--out" ]] && out="$a"; prev="$a"; done
[[ -n "$out" ]] && printf -- '-----BEGIN CERTIFICATE-----\\nMIIB\\n-----END CERTIFICATE-----\\n' > "$out"
exit 0
`,
};
for (const [tool, body] of Object.entries(fakes)) {
  writeFileSync(join(bin, tool), body);
  chmodSync(join(bin, tool), 0o755);
}

const cfg = join(bin, 'gcp.json');
writeFileSync(cfg, JSON.stringify({
  production: {
    project: IL,
    region: 'me-west1',
    cutover: 'pending',
    legacy: [
      { project: MAL, region: 'me-west1', role: 'forwarder' },
      { project: PREV, region: 'europe-west1', role: 'previous' },
    ],
  },
}));
const hosts = join(bin, 'hosts.json');
writeFileSync(hosts, JSON.stringify({ production: { domain: 'mtb3a.example', portalSubdomain: 'app', stage: 'live', legacy: {} } }));
const tfDir = join(bin, 'tf');
mkdirSync(tfDir);
const writeTfvars = (extra: { il?: string; prev?: string } = {}) => {
  writeFileSync(join(tfDir, 'production.tfvars'), `project_id = "${IL}"\nregion = "me-west1"\nissuing_signing_key = true\n${extra.il ?? ''}`);
  writeFileSync(join(tfDir, 'previous.tfvars'), `project_id = "${PREV}"\nregion = "europe-west1"\nprevious_stack = true\n${extra.prev ?? ''}`);
  writeFileSync(join(tfDir, 'legacy.tfvars'), `project_id = "${MAL}"\nregion = "me-west1"\nlegacy_stack = true\n`);
};
const CHAIN = 'issuing_signing_cert_chain = <<-EOT\n-----BEGIN CERTIFICATE-----\nMIIB\n-----END CERTIFICATE-----\nEOT\n';

const ports: number[] = [];
beforeAll(async () => {
  for (let i = 0; i < 2; i++) {
    const server = createServer();
    await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
    ports.push((server.address() as { port: number }).port);
    await new Promise((done) => server.close(done));
  }
});
beforeEach(() => writeTfvars());
afterAll(() => {
  // Only this file's fake proxies: the files run side by side.
  spawnSync('pkill', ['-f', 'fake-proxy-mut1212']);
  rmSync(bin, { recursive: true, force: true });
});

function move(env: Record<string, string>, ...args: string[]) {
  rmSync(calls, { force: true });
  const yes = args.includes('--dry-run') ? [] : ['--yes'];
  const r = spawnSync('perl', ['-MPOSIX', '-e', 'POSIX::setsid(); exec @ARGV', 'bash', SCRIPT, ...args, ...yes], {
    encoding: 'utf8',
    env: {
      PATH: `${bin}:${NODE_DIR}:/usr/bin:/bin`, HOME: home, GCP_CONFIG: cfg, HOSTS_CONFIG: hosts, MOVE_TF_DIR: tfDir,
      PROXY_PORT_SOURCE: String(ports[0]), PROXY_PORT_TARGET: String(ports[1]), DRAIN_SECONDS: '0', ...env,
    },
    input: '',
    timeout: 60_000,
  });
  const log = existsSync(calls) ? readFileSync(calls, 'utf8').trim().split('\n') : [];
  return { status: r.status, out: r.stdout, err: r.stderr, calls: log };
}
const there = (step: string, env: Record<string, string> = {}, ...extra: string[]) => move(env, step, '--from', PREV, '--to', IL, ...extra);
const back = (step: string, env: Record<string, string> = {}, ...extra: string[]) => move(env, step, '--from', IL, '--to', PREV, ...extra);
const has = (lines: string[], pattern: RegExp) => lines.some((l) => pattern.test(l));
const noSecretIn = (text: string) => Object.values(SECRETS).forEach((value) => expect(text).not.toContain(value));
const evidence = (from: string, to: string) => join(home, '.mtb3a-move', `${from}--${to}`);

describe('project-move.sh: mtb3a-production → mtb3a-production-il (MUT-1212)', { timeout: 60_000 }, () => {
  it('pre-check reads the source only, read-only, and prints accounts and profiles by country and dealer type (AC3)', () => {
    const r = there('pre-check');
    expect(r.status, r.err).toBe(0);
    expect(r.out).toContain('| profiles by invoicing country and dealer type | IL | EXEMPT | 4 |');
    expect(r.out).toContain('| accounts | ACTIVE | - | 12 |');
    expect(r.calls.filter((l) => l.startsWith('psql'))).toEqual(['psql options=-c default_transaction_read_only=on']);
    expect(r.calls.filter((l) => l.startsWith('cloud-sql-proxy'))).toEqual([expect.stringMatching(new RegExp(`^cloud-sql-proxy ${PREV}:europe-west1:mutaba3a-pg `))]);
    expect(has(r.calls, /gcloud (run services update|sql backups|scheduler jobs pause|secrets versions add)/)).toBe(false);
    expect(readFileSync(join(evidence(PREV, IL), 'pre-check.txt'), 'utf8')).toContain('IL|LICENSED|3');
  });

  it('secrets carries the eight generated secrets and the previous project\'s forwarder token into the Tel Aviv state (AC2)', () => {
    const r = there('secrets');
    expect(r.status, r.err).toBe(0);
    const moved = r.calls.filter((l) => / state mv /.test(l));
    expect(moved).toHaveLength(9);
    for (const name of ['two_factor_seal_key', 'payroll_pii_key', 'inbound_hmac_secret', 'forwarder_token[0]', 'session_pepper', 'oauth_derive_key']) {
      expect(moved.some((l) => l.startsWith(`terraform[${IL}] state mv `) && l.endsWith(` random_password.${name} random_password.${name}`)), name).toBe(true);
    }
    expect(has(r.calls, new RegExp(`^terraform\\[${PREV}\\] state (push|mv|rm)`))).toBe(false);
    expect(r.out).toMatch(/the plan keeps all 9 generated secrets/);
    noSecretIn(r.out + r.err);
  });

  it('secrets stops when the Tel Aviv plan would replace the two-step seal key, and is a safe re-run', () => {
    const replaced = there('secrets', { FAKE_PLAN_REPLACE_SEAL: '1' });
    expect(replaced.status).not.toBe(0);
    expect(replaced.err).toMatch(/would change random_password.two_factor_seal_key delete\+create/);
    const again = there('secrets', { FAKE_IL_HAS_SECRETS: '1' });
    expect(again.status, again.err).toBe(0);
    expect(again.out).toMatch(/already holds all 9/);
  });

  it('images go from the europe-west1 registry into the me-west1 one', () => {
    const r = there('images', {}, '--tags', 'aaa1111');
    expect(r.status, r.err).toBe(0);
    expect(r.calls).toContain(`gcloud container images add-tag europe-west1-docker.pkg.dev/${PREV}/mutaba3a/mutaba3a-api:aaa1111 me-west1-docker.pkg.dev/${IL}/mutaba3a/mutaba3a-api:aaa1111 --quiet`);
  });

  it('rehearse restores europe-west1 → me-west1, copies both object buckets and checks the carried keys (AC5)', () => {
    const r = there('rehearse');
    expect(r.status, r.err).toBe(0);
    expect(has(r.calls, new RegExp(`^gcloud sql backups restore 1700000000000 .*--backup-project=${PREV} --project=${IL} `))).toBe(true);
    for (const kind of ['attachments', 'quarantine']) {
      expect(has(r.calls, new RegExp(`^gcloud storage rsync gs://${PREV}-mutaba3a-${kind} gs://${IL}-mutaba3a-${kind} --recursive --delete-unmatched-destination-objects`)), kind).toBe(true);
    }
    expect(r.out).toMatch(/Restore into mtb3a-production-il \(europe-west1 → me-west1\)/);
    expect(r.out).toMatch(/mutaba3a-api-session-pepper: the same value in both projects/);
    expect(r.out).toMatch(/mutaba3a-api-forwarder-token: the same value in both projects/);
    expect(r.out).toMatch(/every quarantine object is present: 3 objects/);
    expect(has(r.calls, new RegExp(`^gcloud storage sign-url gs://${IL}-mutaba3a-attachments/.* --region=me-west1`))).toBe(true);
    const kept = readdirSync(evidence(PREV, IL));
    expect(kept.some((f) => /^rehearse-.*-to\.sums$/.test(f))).toBe(true);
    noSecretIn(r.out + r.err + r.calls.join('\n'));
  });

  it('verify stops on a carried key that differs (everyone would be signed out) or a missing object', () => {
    const pepper = there('verify', { FAKE_MTB3A_PRODUCTION_IL_PEPPER: 'OTHERPEPPERvalue0123456789abcdef01234' });
    expect(pepper.status).not.toBe(0);
    expect(pepper.err).toMatch(/mutaba3a-api-session-pepper: mtb3a-production-il doesn't hold mtb3a-production's value/);
    expect(pepper.err).toMatch(/doesn't match mtb3a-production: mtb3a-production stays closed/);
    const object = there('verify', { FAKE_IL_OBJECT_MISSING: '1' });
    expect(object.status).not.toBe(0);
    expect(object.err).toMatch(/attachments objects differ/);
    noSecretIn(pepper.out + pepper.err);
  });

  it('freeze closes europe-west1 and stamps the window; open records the minutes against the 75-minute target (AC8)', () => {
    const f = there('freeze');
    expect(f.status, f.err).toBe(0);
    expect(f.calls).toContain(`gcloud run services update mutaba3a-api --region=europe-west1 --project=${PREV} --ingress=internal --quiet`);
    expect(existsSync(join(evidence(PREV, IL), 'freeze-started'))).toBe(true);
    const o = there('open', { FAKE_MTB3A_PRODUCTION_INGRESS: 'internal' });
    expect(o.status, o.err).toBe(0);
    expect(o.calls.find((l) => l.startsWith(`terraform[${IL}] apply`))).toBe(`terraform[${IL}] apply -input=false -var-file=production.tfvars -var image_tag=${HEAD} -var api_public=true -var scheduler_paused=false -var live_label=true -auto-approve`);
    expect(o.out).toMatch(/freeze → open: \d+ min, within the 75-minute target/);
    expect(readFileSync(join(evidence(PREV, IL), 'window.md'), 'utf8')).toMatch(/^\| mtb3a-production → mtb3a-production-il \| freeze .* \| \d+ min \| within the 75-minute target \|$/m);
  });

  it('open refuses to switch signing off: the old stack signs and the new tfvars have no certificate yet (AC4)', () => {
    writeTfvars({ prev: CHAIN });
    const r = there('open');
    expect(r.status).not.toBe(0);
    expect(r.err).toMatch(/mtb3a-production signs issued documents but production.tfvars has no issuing_signing_cert_chain: run signing/);
    expect(r.calls).toEqual([]);
    writeTfvars({ prev: CHAIN, il: CHAIN });
    expect(there('open', { FAKE_MTB3A_PRODUCTION_INGRESS: 'internal' }).status).toBe(0);
  });

  it('signing makes the interim certificate for the me-west1 HSM key into the evidence dir, and nothing else (AC4)', () => {
    expect(there('signing').err).toMatch(/signing needs --organization/);
    const r = there('signing', {}, '--organization', 'Barmajiyat Ltd');
    expect(r.status, r.err).toBe(0);
    const key = `projects/${IL}/locations/me-west1/keyRings/mutaba3a-issuing/cryptoKeys/issued-documents/cryptoKeyVersions/1`;
    expect(r.calls).toContain(`gcloud kms keys versions describe 1 --key=issued-documents --keyring=mutaba3a-issuing --location=me-west1 --project=${IL} --format=value(state,protectionLevel)`);
    expect(r.calls.find((l) => l.startsWith('npm'))).toBe(`npm --prefix ${SERVER_DIR} run --silent signing:interim-cert -- --key ${key} --organization Barmajiyat Ltd --out ${join(evidence(PREV, IL), `interim-${IL}.pem`)}`);
    expect(readFileSync(join(evidence(PREV, IL), `interim-${IL}.pem`), 'utf8')).toMatch(/BEGIN CERTIFICATE/);
    expect(r.out).toMatch(/Keep previous.tfvars's chain as it is: it is the rollback's certificate/);
    expect(has(r.calls, / apply /)).toBe(false);
  });

  it('signing refuses a key version that isn\'t an enabled HSM one, and the rollback direction', () => {
    const disabled = there('signing', { FAKE_KMS_STATE: 'DISABLED\tHSM' }, '--organization', 'Barmajiyat Ltd');
    expect(disabled.status).not.toBe(0);
    expect(disabled.err).toMatch(/is DISABLED\s+HSM, not an enabled HSM key version/);
    expect(has(disabled.calls, /^npm/)).toBe(false);
    expect(back('signing', {}, '--organization', 'Barmajiyat Ltd').err).toMatch(/a rollback goes back to the old certificate in previous.tfvars/);
  });

  it('auth-log archives europe-west1\'s last 365 days into the Tel Aviv archive bucket', () => {
    const r = there('auth-log');
    expect(r.status, r.err).toBe(0);
    expect(r.calls).toContain(`gcloud logging read --freshness=365d --project=${PREV} --bucket=auth-events --location=europe-west1 --view=_AllLogs --format=json`);
    expect(has(r.calls, new RegExp(`^gcloud storage cp .*auth-log.json.gz gs://${IL}-mutaba3a-auth-log-archive/${PREV}-auth-events-\\d{8}T\\d{6}Z.json.gz --quiet$`))).toBe(true);
    expect(r.out).toMatch(/2 authentication-log entries from mtb3a-production kept in/);
    const none = there('auth-log', { FAKE_NO_ARCHIVE: '1' });
    expect(none.status).not.toBe(0);
    expect(none.err).toMatch(/has no mtb3a-production-il-mutaba3a-auth-log-archive: apply mtb3a-production-il with auth_log_archive = true/);
  });
});

describe('forwarding after the cutover (MUT-1212 AC2, AC6)', { timeout: 60_000 }, () => {
  const open = { FAKE_MTB3A_PRODUCTION_IL_LABEL: 'true' };

  it('forward turns the previous project into a forwarder to the Tel Aviv service, keeping it a full stack', () => {
    const r = there('forward', open);
    expect(r.status, r.err).toBe(0);
    expect(r.calls.find((l) => l.startsWith(`terraform[${PREV}] apply`))).toBe(`terraform[${PREV}] apply -input=false -var-file=previous.tfvars -var image_tag=${HEAD} -var previous_stack=true -var legacy_forwarder=true -var forward_to=https://${IL}.example.run -var api_ingress=INGRESS_TRAFFIC_ALL -var min_instances=0 -auto-approve`);
    expect(has(r.calls, /state rm/)).toBe(false);
    expect(r.out).toMatch(/forward --from malafat-production --to mtb3a-production-il/);
  });

  it('forward refuses when the two projects hold different forwarder tokens (relays would go untrusted)', () => {
    const r = there('forward', { ...open, FAKE_MTB3A_PRODUCTION_IL_TOKEN: 'OTHERTOKENvalue0123456789abcdef0123456' });
    expect(r.status).not.toBe(0);
    expect(r.err).toMatch(/mtb3a-production's mutaba3a-api-forwarder-token isn't mtb3a-production-il's: secrets carries it/);
    expect(has(r.calls, / apply /)).toBe(false);
  });

  it('forward from the forwarder project repoints malafat-production\'s forward_to at Tel Aviv, with the shared token only', () => {
    const r = move(open, 'forward', '--from', MAL, '--to', IL);
    expect(r.status, r.err).toBe(0);
    expect(r.calls.find((l) => l.startsWith(`terraform[${MAL}] apply`))).toBe(`terraform[${MAL}] apply -input=false -var-file=legacy.tfvars -var image_tag=${HEAD} -var legacy_forwarder=true -var forward_to=https://${IL}.example.run -var api_ingress=INGRESS_TRAFFIC_ALL -var min_instances=0 -auto-approve`);
    const other = move({ ...open, FAKE_MALAFAT_PRODUCTION_TOKEN: 'OTHERTOKENvalue0123456789abcdef0123456' }, 'forward', '--from', MAL, '--to', IL);
    expect(other.status).not.toBe(0);
    expect(other.err).toMatch(/copy it: gcloud secrets versions access latest --secret=mutaba3a-api-forwarder-token --project=mtb3a-production-il/);
    noSecretIn(r.out + r.err + other.out + other.err);
  });

  it('malafat-url changes nothing when Malafat already calls the front door host', () => {
    const r = there('malafat-url');
    expect(r.status, r.err).toBe(0);
    expect(r.out).toMatch(/malafat-web-mutaba3a-api-url in malafat-production is already https:\/\/app.mtb3a.example/);
    expect(has(r.calls, /secrets versions add/)).toBe(false);
  });

  it('malafat-url sets it through a pipe when it still names a run.app host', () => {
    const r = there('malafat-url', { FAKE_MALAFAT_URL: `https://mutaba3a-${'api-abc-ew'}.a.run.app` });
    expect(r.status, r.err).toBe(0);
    expect(r.calls).toContain(`gcloud secrets versions add malafat-web-mutaba3a-api-url --project=${MAL} --data-file=-`);
    expect(r.calls).toContain(`added-bytes ${'https://app.mtb3a.example'.length}`);
    expect(r.out).toMatch(/Roll malafat-tenant-app and malafat-cron-worker/);
  });
});

describe('the rollback: mtb3a-production-il → mtb3a-production (MUT-1212 AC2)', { timeout: 60_000 }, () => {
  it('freeze closes the Tel Aviv service in me-west1', () => {
    const r = back('freeze');
    expect(r.status, r.err).toBe(0);
    expect(r.calls).toContain(`gcloud run services update mutaba3a-api --region=me-west1 --project=${IL} --ingress=internal --quiet`);
    expect(r.calls).toContain(`gcloud scheduler jobs pause mutaba3a-account-purge --location=me-west1 --project=${IL} --quiet`);
  });

  it('copy goes back into the previous project\'s forwarder only with --rollback, me-west1 → europe-west1', () => {
    const env = { FAKE_MTB3A_PRODUCTION_IL_INGRESS: 'internal', FAKE_MTB3A_PRODUCTION_ARGS: 'dist/forwarder.js' };
    expect(back('copy', env).err).toMatch(/is the legacy forwarder: copying into it is the rollback, so pass --rollback/);
    const r = back('copy', env, '--rollback');
    expect(r.status, r.err).toBe(0);
    expect(has(r.calls, new RegExp(`^gcloud sql backups restore 1700000000000 .*--backup-project=${IL} --project=${PREV} `))).toBe(true);
    expect(r.out).toMatch(/Restore into mtb3a-production \(me-west1 → europe-west1\)/);
    expect(has(r.calls, new RegExp(`^gcloud storage rsync gs://${IL}-mutaba3a-quarantine gs://${PREV}-mutaba3a-quarantine `))).toBe(true);
  });

  it('open --rollback turns the previous project\'s forwarder off from previous.tfvars, with the old certificate kept', () => {
    writeTfvars({ prev: CHAIN });
    const env = { FAKE_MTB3A_PRODUCTION_IL_INGRESS: 'internal' };
    expect(back('open', env).err).toMatch(/pass --rollback/);
    const r = back('open', env, '--rollback');
    expect(r.status, r.err).toBe(0);
    expect(r.calls.find((l) => l.startsWith(`terraform[${PREV}] apply`))).toBe(`terraform[${PREV}] apply -input=false -var-file=previous.tfvars -var image_tag=${HEAD} -var legacy_forwarder=false -var api_ingress=INGRESS_TRAFFIC_ALL -var scheduler_paused=false -auto-approve`);
  });

  it('secrets never moves anything out of the Tel Aviv state', () => {
    expect(back('secrets').err).toMatch(/into mtb3a-production-il's state only/);
  });
});
