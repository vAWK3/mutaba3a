import { spawnSync } from 'node:child_process';
import { chmodSync, copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

/**
 * MUT-542: deploy.sh through the release gate (scripts/lib/release-gate.sh). The two-step roll (WR-1: the new
 * revision at 0% under the tag rc, smoked, then 100%), the gate's phases, and the stacks and rollbacks that keep
 * the one-step roll or run no phase. gcloud, terraform, npm and the gate are fakes on PATH, driven by a state file
 * that the fake terraform moves the way the real applies move the service's traffic. Nothing reaches GCP.
 */
const LIB = resolve(process.cwd(), 'scripts/lib/release-gate.sh');
const ROLLBACK = resolve(process.cwd(), 'scripts/lib/rollback.sh');
const DEPLOY = resolve(process.cwd(), 'scripts/deploy.sh');
const HEAD = 'c0ffee0123456789abcdef0123456789abcdef01';
let dir: string;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'release-gate-deploy-'));
  mkdirSync(join(dir, 'bin'));
  mkdirSync(join(dir, 'tf'));
  writeFileSync(join(dir, 'state'), 'old');
});
afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

function fake(name: string, body: string) {
  const path = join(dir, 'bin', name);
  writeFileSync(path, `#!/bin/bash\necho "${name} $*" >> "${join(dir, 'calls.log')}"\n${body}\n`);
  chmodSync(path, 0o755);
}

/**
 * The service as gcloud reports it, per state: "old" (the old revision at 100%), "rc" (old at 100%, the new one at
 * 0% under the tag rc), "new" (the new one at 100%), or "missing" (no service yet).
 */
function fakeCloud({ describeError = '' } = {}) {
  const state = join(dir, 'state');
  fake(
    'gcloud',
    `s="$(cat "${state}")"
if [[ "$1 $2 $3" == "run services describe" ]]; then
  ${describeError ? `echo "${describeError}" >&2; exit 1` : ''}
  case "$s" in
    missing) echo "ERROR: (gcloud.run.services.describe) Cannot find service [mutaba3a-api]: could not be found" >&2; exit 1 ;;
    old) echo '{"spec":{"template":{"metadata":{"labels":{}}}},"status":{"traffic":[{"revisionName":"mutaba3a-api-00041-old","percent":100,"latestRevision":true}]}}' ;;
    rc) echo '{"spec":{"template":{"metadata":{"labels":{"release-gate":"a1b2c3d4e5"}}}},"status":{"traffic":[{"revisionName":"mutaba3a-api-00041-old","percent":100},{"revisionName":"mutaba3a-api-00042-new","percent":0,"tag":"candidate","url":"https://candidate---api.run.app"}]}}' ;;
    new) echo '{"spec":{"template":{"metadata":{"labels":{"release-gate":"a1b2c3d4e5"}}}},"status":{"traffic":[{"revisionName":"mutaba3a-api-00042-new","percent":100,"latestRevision":true}]}}' ;;
    pinned) echo '{"spec":{"template":{"metadata":{"labels":{"release-gate":"a1b2c3d4e5"}}}},"status":{"traffic":[{"revisionName":"mutaba3a-api-00041-old","percent":100}]}}' ;;
  esac
  exit 0
fi
if [[ "$1 $2 $3" == "run revisions describe" ]]; then
  echo '{"spec":{"containers":[{"env":[{"name":"SERVICE_VERSION","value":"0ld0ld0"}]}]}}'
  exit 0
fi
exit 1`,
  );
  fake(
    'terraform',
    `if [[ "$1" == "apply" ]]; then
  if [[ " $* " == *" serving_revision="* ]]; then [[ -n "\${TF_RC_FAILS:-}" ]] && exit 1; echo rc > "${state}"; else [[ -n "\${TF_SWITCH_FAILS:-}" ]] && exit 1; echo new > "${state}"; fi
  exit 0
fi
if [[ "$1 $2" == "output -raw" ]]; then
  case "$3" in
    service_url) echo "https://mutaba3a-api.run.app" ;;
    public_portal_origin) echo "https://mutaba3a-api.run.app" ;;
    # TF_OUTPUT_LAGS: what google 5.45.2 really does (MUT-542 rehearsal): traffic_statuses is planned as known, so the
    # output is the one from before the apply: null right after the rc apply.
    rc_url) [[ -n "\${TF_OUTPUT_LAGS:-}" ]] && exit 1; [[ "$(cat "${state}")" == "rc" ]] && echo "https://candidate---api.run.app" || exit 1 ;;
  esac
  exit 0
fi
exit 0`,
  );
  fake('npm', '[[ -n "${SMOKE_FAILS:-}" && " $* " == *" $SMOKE_FAILS "* ]] && exit 1; exit 0');
  // The gate: logs each phase and its facts; GATE_BLOCKS=<phase> makes that phase blocked.
  fake(
    'release-gate',
    `[[ $# == 0 ]] && { [[ -n "\${GATE_OLD:-}" ]] && echo "release-gate web <app> <surface> --env" || echo "release-gate web phase <app> <surface[,surface]> …"; [[ -n "\${GATE_NO_DB:-}" ]] || echo "db: WM-1, WM-3, WM-4"; exit 0; }
phase="$5"; facts=""; for ((i=1;i<=$#;i++)); do [[ "\${!i}" == "--facts" ]] && { j=$((i+1)); facts="$(cat "\${!j}")"; }; done
echo "FACTS $phase $facts" >> "${join(dir, 'calls.log')}"
[[ "\${GATE_BLOCKS:-}" == "$phase" ]] && exit 1; exit 0`,
  );
}

function run(call: string, o: { env?: Record<string, string> } = {}) {
  const cmd = [
    'info() { echo "INFO $*" >&2; }; die() { echo "DIE $*" >&2; exit 1; }; warn() { echo "WARN $*" >&2; }',
    `guard_release() { echo "guard_release" >> "${join(dir, 'calls.log')}"; }`,
    `REPO_ROOT="${dir}"; SERVER_DIR="${dir}"; TF_DIR="${join(dir, 'tf')}"; ENVIRONMENT="\${ENVIRONMENT:-production}"`,
    'SERVICE_NAME=mutaba3a-api; GCP_REGION=europe-west1; GCP_PROJECT_ID=mtb3a-production',
    'LEGACY_STACK="${LEGACY_STACK:-0}"; PREVIOUS_STACK="${PREVIOUS_STACK:-0}"; ROLLBACK_TO="${ROLLBACK_TO:-}"',
    `SHORT_SHA=c0ffee0; HEAD_SHA=${HEAD}; EXPECT_ERROR_REPORTING=on`,
    'TF_ARGS=(-input=false -var-file=production.tfvars -var image_tag=c0ffee0); APPROVE=()',
    `RELEASE_GATE="${join(dir, 'bin', 'release-gate')}"`,
    `source "${LIB}"`,
    call,
  ].join('\n');
  const env = { ...process.env, RELEASE_GATE_RUN: 'a1b2c3d4e5', ...o.env, PATH: `${join(dir, 'bin')}:${process.env.PATH}` };
  const r = spawnSync('bash', ['-euo', 'pipefail', '-c', cmd], { cwd: dir, encoding: 'utf-8', env });
  const log = join(dir, 'calls.log');
  const calls = existsSync(log) ? readFileSync(log, 'utf-8').trim().split('\n') : [];
  return { status: r.status, out: r.stdout.trim(), err: r.stderr, calls, state: readFileSync(join(dir, 'state'), 'utf-8').trim() };
}

const applies = (calls: string[]) => calls.filter((c) => c.startsWith('terraform apply'));
const phases = (calls: string[]) => calls.filter((c) => c.startsWith('FACTS')).map((c) => c.split(' ')[1]);
const facts = (calls: string[], phase: string) => JSON.parse(calls.find((c) => c.startsWith(`FACTS ${phase} `))!.slice(`FACTS ${phase} `.length));

// Each case spawns bash and fake CLIs; under the full suite's parallel load one can pass 5 s.
describe('scripts/lib/release-gate.sh', { timeout: 30_000 }, () => {
  describe('apply_release: the two-step roll (WR-1)', () => {
    it('keeps the serving revision at 100% while the new one is smoked at 0% under rc, then switches; gate rc and switch in between', () => {
      fakeCloud();
      const r = run('gate_init; apply_release; echo "url=$SERVICE_URL rc=$RC_URL"');
      expect(r.status, r.err).toBe(0);
      expect(r.state).toBe('new');
      const a = applies(r.calls);
      expect(a).toHaveLength(2);
      expect(a[0]).toBe('terraform apply -input=false -var-file=production.tfvars -var image_tag=c0ffee0 -var release_gate_run=a1b2c3d4e5 -var serving_revision=mutaba3a-api-00041-old');
      expect(a[1]).toBe('terraform apply -input=false -var-file=production.tfvars -var image_tag=c0ffee0 -var release_gate_run=a1b2c3d4e5');
      // Order: guards, read what serves, rc apply, smoke the rc URL, gate rc, gate switch, then the switch apply.
      const i = (re: RegExp) => r.calls.findIndex((c) => re.test(c));
      expect(i(/^guard_release/)).toBeLessThan(i(/^gcloud run services describe/));
      expect(i(/serving_revision=/)).toBeLessThan(i(/^npm run --silent smoke -- --url https:\/\/candidate---api\.run\.app --expect-version c0ffee0 --expect-error-reporting on/));
      expect(i(/^npm run --silent smoke -- --url https:\/\/candidate---/)).toBeLessThan(i(/^FACTS rc /));
      expect(i(/^FACTS rc /)).toBeLessThan(i(/^FACTS switch /));
      expect(i(/^FACTS switch /)).toBeLessThan(r.calls.lastIndexOf(a[1]!));
      expect(phases(r.calls)).toEqual(['rc', 'switch']);
      expect(facts(r.calls, 'rc')).toEqual({ rc: { id: 'mutaba3a-api-00042-new', url: 'https://candidate---api.run.app', sha: HEAD, image: 'c0ffee0' } });
      expect(facts(r.calls, 'switch')).toEqual({ previous: { id: 'mutaba3a-api-00041-old', version: '0ld0ld0' }, current: { id: 'mutaba3a-api-00042-new', version: 'c0ffee0' } });
      expect(r.calls.find((c) => c.startsWith('release-gate web'))).toMatch(/^release-gate web phase mini-crm api,portal rc --run a1b2c3d4e5 --dir /);
      expect(r.out).toBe('url=https://mutaba3a-api.run.app rc=');
    });

    it('takes the rc revision and its URL from the service, not from terraform output rc_url, which lags one apply (MUT-542 rehearsal)', () => {
      fakeCloud();
      const r = run('gate_init; apply_release', { env: { TF_OUTPUT_LAGS: '1' } });
      expect(r.status, r.err).toBe(0);
      expect(r.state).toBe('new');
      expect(r.calls.some((c) => /^npm run --silent smoke -- --url https:\/\/candidate---api\.run\.app /.test(c))).toBe(true);
      expect(facts(r.calls, 'rc')).toEqual({ rc: { id: 'mutaba3a-api-00042-new', url: 'https://candidate---api.run.app', sha: HEAD, image: 'c0ffee0' } });
    });

    it('a failing rc smoke stops before the switch: what served keeps 100%, the gate is not asked to switch', () => {
      fakeCloud();
      const r = run('gate_init; apply_release', { env: { SMOKE_FAILS: 'https://candidate---api.run.app' } });
      expect(r.status).not.toBe(0);
      expect(r.state).toBe('rc');
      expect(applies(r.calls)).toHaveLength(1);
      expect(phases(r.calls)).toEqual([]);
    });

    it('a blocked rc phase (enforced) stops before the switch and says the old revision still serves', () => {
      fakeCloud();
      const r = run('gate_init; apply_release', { env: { GATE_BLOCKS: 'rc' } });
      expect(r.status).not.toBe(0);
      expect(r.err).toMatch(/blocked phase rc.*what served before still does/);
      expect(r.state).toBe('rc');
      expect(applies(r.calls)).toHaveLength(1);
      expect(phases(r.calls)).toEqual(['rc']);
    });

    // Review S2: every stop between the two applies leaves Terraform's template on the unsmoked image. The message says
    // so, names the re-run and the reconcile, and forbids a plain apply (which would send 100% to that image).
    it.each([
      ['the rc smoke fails', { SMOKE_FAILS: 'https://candidate---api.run.app' }, 'rc', 1],
      ['the gate blocks rc', { GATE_BLOCKS: 'rc' }, 'rc', 1],
      ['the gate blocks switch', { GATE_BLOCKS: 'switch' }, 'rc', 1],
      ['the switch apply fails', { TF_SWITCH_FAILS: '1' }, 'rc', 2],
    ])('%s: the message says half-rolled, re-run deploy.sh, the reconcile, and no plain terraform apply', (_, env, state, nApplies) => {
      fakeCloud();
      const r = run('gate_init; apply_release', { env });
      expect(r.status).not.toBe(0);
      expect(r.state).toBe(state);
      expect(applies(r.calls)).toHaveLength(nApplies);
      expect(r.err).toMatch(/half-rolled/);
      expect(r.err).toMatch(/re-run \.\/scripts\/deploy\.sh/);
      expect(r.err).toMatch(/make rollback-server SHA=0ld0ld0/);
      expect(r.err).toMatch(/no plain terraform apply/);
    });

    it('the rc apply fails: what served still serves; re-run, and no plain apply', () => {
      fakeCloud();
      const r = run('gate_init; apply_release', { env: { TF_RC_FAILS: '1' } });
      expect(r.status).not.toBe(0);
      expect(applies(r.calls)).toHaveLength(1);
      expect(r.err).toMatch(/the rc apply failed.*mutaba3a-api-00041-old.*re-run \.\/scripts\/deploy\.sh.*no plain terraform apply/s);
      expect(phases(r.calls)).toEqual([]);
    });

    it('WS-1 (review note): the rc facts name the image tag, and a dirty tree’s image never passes as HEAD', () => {
      fakeCloud();
      const r = run('gate_init; apply_release', { env: { TREE_DIRTY: 'true' } });
      expect(r.status, r.err).toBe(0);
      expect(facts(r.calls, 'rc').rc).toEqual({ id: 'mutaba3a-api-00042-new', url: 'https://candidate---api.run.app', sha: `${HEAD}+dirty`, image: 'c0ffee0' });
    });

    it('resume: a re-run after a failed rc reads the old revision (still at 100%) and goes again', () => {
      fakeCloud();
      run('gate_init; apply_release', { env: { SMOKE_FAILS: 'https://candidate---api.run.app' } });
      rmSync(join(dir, 'calls.log'));
      const r = run('gate_init; apply_release');
      expect(r.status, r.err).toBe(0);
      expect(applies(r.calls)[0]).toMatch(/serving_revision=mutaba3a-api-00041-old$/);
      expect(r.state).toBe('new');
    });

    it('a first deploy (no service yet) takes 100% in one apply, labelled', () => {
      fakeCloud();
      writeFileSync(join(dir, 'state'), 'missing');
      const r = run('gate_init; apply_release');
      expect(r.status, r.err).toBe(0);
      expect(applies(r.calls)).toEqual(['terraform apply -input=false -var-file=production.tfvars -var image_tag=c0ffee0 -var release_gate_run=a1b2c3d4e5']);
      expect(r.err).toMatch(/doesn't exist yet: the first deploy takes 100% at once/);
      expect(phases(r.calls)).toEqual([]);
    });

    it('a service it can’t read stops the release: it never guesses "no service" and sends 100% unsmoked', () => {
      fakeCloud({ describeError: 'ERROR: (gcloud.run.services.describe) PERMISSION_DENIED' });
      const r = run('gate_init; apply_release');
      expect(r.status).not.toBe(0);
      expect(r.err).toMatch(/PERMISSION_DENIED/);
      expect(applies(r.calls)).toEqual([]);
    });

    it.each([
      ['LEGACY_STACK', { LEGACY_STACK: '1' }],
      ['PREVIOUS_STACK', { PREVIOUS_STACK: '1' }],
      ['ENVIRONMENT=staging', { ENVIRONMENT: 'staging' }],
    ])('%s: one apply as before MUT-542, no label, no read, no gate', (_, env) => {
      fakeCloud();
      const r = run('gate_init; apply_release', { env });
      expect(r.status, r.err).toBe(0);
      expect(applies(r.calls)).toEqual(['terraform apply -input=false -var-file=production.tfvars -var image_tag=c0ffee0']);
      expect(r.calls.some((c) => c.startsWith('gcloud'))).toBe(false);
      expect(phases(r.calls)).toEqual([]);
    });

    // Review 21378 note: a rollback that stops between its two applies is re-run as the rollback, not as a release.
    it.each([
      ['the rc smoke fails', { SMOKE_FAILS: 'https://candidate---api.run.app' }],
      ['the switch apply fails', { TF_SWITCH_FAILS: '1' }],
    ])('a rollback (ROLLBACK_TO) that stops half-rolled (%s) names the rollback again, not a forward release', (_, env) => {
      fakeCloud();
      const r = run('gate_init; apply_release', { env: { ROLLBACK_TO: 'api-v0.9.0', RELEASE_GATE_RUN: 'feed0beef1', ...env } });
      expect(r.status).not.toBe(0);
      expect(r.err).toMatch(/half-rolled/);
      expect(r.err).toMatch(/re-run the rollback: make rollback-server SHA=api-v0\.9\.0/);
      expect(r.err).not.toMatch(/re-run \.\/scripts\/deploy\.sh/);
      expect(r.err).toMatch(/no plain terraform apply/);
    });

    it('a rollback (ROLLBACK_TO) rolls in two steps too, labelled with the gate’s run, and runs no gate phase', () => {
      fakeCloud();
      const r = run('gate_init; apply_release', { env: { ROLLBACK_TO: 'api-v0.9.0', RELEASE_GATE_RUN: 'feed0beef1' } });
      expect(r.status, r.err).toBe(0);
      expect(applies(r.calls)).toHaveLength(2);
      expect(applies(r.calls)[0]).toMatch(/-var release_gate_run=feed0beef1 -var serving_revision=mutaba3a-api-00041-old$/);
      expect(phases(r.calls)).toEqual([]);
    });
  });

  describe('gate_phase', () => {
    it('passes the run, the surfaces and the facts; a blocked preflight stops with nothing changed', () => {
      fakeCloud();
      const ok = run('gate_init; gate_phase db \'{"database":{"connection":"p:r:i"}}\'');
      expect(ok.status, ok.err).toBe(0);
      expect(facts(ok.calls, 'db')).toEqual({ database: { connection: 'p:r:i' } });
      const r = run('gate_init; gate_phase preflight', { env: { GATE_BLOCKS: 'preflight' } });
      expect(r.status).not.toBe(0);
      expect(r.err).toMatch(/blocked phase preflight.*nothing was changed/);
    });

    it('a failed post_deploy names the rollback', () => {
      fakeCloud();
      const r = run('gate_init; gate_phase post_deploy', { env: { GATE_BLOCKS: 'post_deploy' } });
      expect(r.status).not.toBe(0);
      expect(r.err).toMatch(/post-deploy checks failed.*make rollback-server/);
    });

    it('runs nothing for the old projects, a non-production environment or a rollback', () => {
      fakeCloud();
      for (const env of [{ LEGACY_STACK: '1' }, { PREVIOUS_STACK: '1' }, { ENVIRONMENT: 'staging' }, { ROLLBACK_TO: 'api-v0.9.0' }]) {
        const r = run('gate_init; gate_phase preflight', { env: { ...env, GATE_BLOCKS: 'preflight' } });
        expect(r.status, JSON.stringify(env)).toBe(0);
      }
      expect(existsSync(join(dir, 'calls.log'))).toBe(false);
    });

    it('a gate without web phase (its MUT-542 branch not merged) stops a release up front, not a rollback', () => {
      fakeCloud();
      const r = run('gate_init', { env: { GATE_OLD: '1' } });
      expect(r.status).not.toBe(0);
      expect(r.err).toMatch(/has no 'web phase' yet.*feature\/mut-542-cloudrun-phases/);
      expect(run('gate_init', { env: { GATE_OLD: '1', ROLLBACK_TO: 'api-v0.9.0' } }).status).toBe(0);
      expect(run('gate_init', { env: { GATE_OLD: '1', LEGACY_STACK: '1' } }).status).toBe(0);
    });

    it('a gate with no backup or clone dry run (its MUT-543 branch not merged) stops a release up front, not a rollback', () => {
      fakeCloud();
      const r = run('gate_init', { env: { GATE_NO_DB: '1' } });
      expect(r.status).not.toBe(0);
      expect(r.err).toMatch(/takes no backup before a migration yet.*update .*release-gate/);
      expect(run('gate_init', { env: { GATE_NO_DB: '1', ROLLBACK_TO: 'api-v0.9.0' } }).status).toBe(0);
    });

    it('a stopped db phase (MUT-543) ends the deploy before the migration and says nothing changed', () => {
      fakeCloud();
      const r = run('gate_init; gate_phase db "{}"; echo MIGRATED', { env: { GATE_BLOCKS: 'db' } });
      expect(r.status).not.toBe(0);
      expect(r.out).not.toMatch(/MIGRATED/);
      expect(r.err).toMatch(/stopped before the migration.*database and the service are unchanged.*re-run \.\/scripts\/deploy\.sh/);
    });

    it('deploy.sh runs the db phase before the proxy and `prisma migrate deploy`, with the guards again after it', () => {
      const text = readFileSync(DEPLOY, 'utf-8');
      const at = (s: string) => text.indexOf(s);
      expect(at('gate_db_phase ')).toBeGreaterThan(0);
      expect(at('gate_db_phase ')).toBeLessThan(at("guard_release # and again after the db phase's minutes"));
      expect(at("guard_release # and again after the db phase's minutes")).toBeLessThan(at('npx prisma migrate deploy'));
    });

    describe('REUSE_DB_RUN: a re-run after a passed db phase', () => {
      const RUN = 'feed0beef1';
      const item = (id: string, extra = {}) => ({ id, status: 'pass', ...extra });
      const good = () => ({ run: RUN, phase: 'db', verdict: 'pass', production: true, sha: HEAD, at: new Date().toISOString(), results: [item('WM-1'), item('WM-3', { dryRun: { pending: ['m1'], ok: true, deleted: true } }), item('WM-4')] });
      const record = (surface: string, change: object = {}) => {
        mkdirSync(join(dir, 'records', surface), { recursive: true });
        writeFileSync(join(dir, 'records', surface, 'c0ffee0-web-production-db-1.json'), JSON.stringify({ ...good(), ...change }));
      };
      const reuse = (env: Record<string, string> = {}, first = '') => {
        fakeCloud();
        mkdirSync(join(dir, 'scripts/lib'), { recursive: true });
        copyFileSync(resolve(process.cwd(), 'scripts/lib/reuse-db-phase.mjs'), join(dir, 'scripts/lib/reuse-db-phase.mjs'));
        return run(`unset RELEASE_GATE_RUN; ${first} gate_init; gate_db_phase "{}"; echo "GO $RELEASE_GATE_RUN"`, { env: { REUSE_DB_RUN: RUN, RELEASE_GATE_RECORDS: join(dir, 'records'), ...env } });
      };

      it('goes on under the same run without a second db phase', () => {
        record('api');
        record('portal');
        const r = reuse();
        expect(r.status, r.err).toBe(0);
        expect(r.out).toMatch(/reused from run feed0beef1 .*rehearsal of m1\nGO feed0beef1$/);
        expect(phases(r.calls)).toEqual([]);
      });

      it.each([
        ['another commit', { sha: 'f'.repeat(40) }, /was checked for f+/],
        ['a blocked run', { verdict: 'blocked' }, /api is blocked/],
        ['a run in report mode', { verdict: 'would-block' }, /api is would-block/],
        ['a preview run', { production: false }, /not a production run/],
        ['an old run', { at: new Date(Date.now() - 7 * 36e5).toISOString() }, /7\.0 hours old/],
        ['no backup', { results: good().results.slice(1) }, /WM-1 is missing/],
        ['a clone left behind', { results: [item('WM-1'), item('WM-3', { dryRun: { pending: ['m1'], ok: true, deleted: false } }), item('WM-4')] }, /clone is not deleted/],
      ])('refuses %s', (_, change, why) => {
        record('api', change);
        record('portal');
        const r = reuse();
        expect(r.status).not.toBe(0);
        expect(r.out).not.toMatch(/GO/);
        expect(r.err).toMatch(why);
        expect(r.err).toMatch(/nothing was changed/);
      });

      it('refuses a run with no record, a second run id, a rollback and a dirty tree', () => {
        expect(reuse().err).toMatch(/api has no db record/);
        record('api');
        expect(reuse().err).toMatch(/portal has no db record/);
        record('portal');
        expect(reuse({}, 'RELEASE_GATE_RUN=a1b2c3d4e5;').err).toMatch(/are two runs/);
        expect(reuse({ ROLLBACK_TO: '0ld0ld0' }).err).toMatch(/a rollback has no db phase/);
        expect(reuse({}, 'TREE_DIRTY=true;').err).toMatch(/needs a clean tree/);
      });

      it('without it the db phase runs as before', () => {
        fakeCloud();
        expect(phases(run('gate_init; gate_db_phase "{}"').calls)).toEqual(['db']);
      });
    });

    it('gate_init keeps the run id the gate’s rollback passed in, makes one otherwise, and refuses a bad one', () => {
      fakeCloud();
      expect(run('gate_init; echo "$RELEASE_GATE_RUN"', { env: { RELEASE_GATE_RUN: 'feed0beef1' } }).out).toBe('feed0beef1');
      expect(run('unset RELEASE_GATE_RUN; gate_init; echo "$RELEASE_GATE_RUN"').out).toMatch(/^[0-9a-f]{10}$/);
      expect(run('gate_init', { env: { RELEASE_GATE_RUN: 'Bad Run' } }).status).not.toBe(0);
    });
  });
});

describe('lib/rollback.sh with the release-gate label (MUT-542)', { timeout: 30_000 }, () => {
  it('the infra-drift plan passes the serving revision’s label, so the label alone is never drift', () => {
    fakeCloud();
    writeFileSync(join(dir, 'state'), 'new');
    fake('terraform', 'exit 0');
    const r = run(`source "${ROLLBACK}"; label="$(rollback_deployed_label)"; echo "label=$label"; (cd "$TF_DIR" && rollback_infra_gate 5119667b "" "$label")`);
    expect(r.status, r.err).toBe(0);
    expect(r.out).toMatch(/^label=a1b2c3d4e5/);
    expect(r.calls).toContain('terraform plan -detailed-exitcode -input=false -no-color -var-file=production.tfvars -var image_tag=5119667b -var release_gate_run=a1b2c3d4e5');
  });

  it('rollback_pinned_revision: the revision traffic is pinned to by name (half-rolled, or the fast path), with its version; empty when LATEST serves', () => {
    fakeCloud();
    const read = (state: string) => {
      writeFileSync(join(dir, 'state'), state);
      return run(`source "${ROLLBACK}"; rollback_pinned_revision`);
    };
    expect(read('rc').out).toBe('mutaba3a-api-00041-old 0ld0ld0');
    expect(read('pinned').out).toBe('mutaba3a-api-00041-old 0ld0ld0');
    expect(read('new').out).toBe('');
    expect(read('old').out).toBe('');
  });

  describe('rollback_infra_gate on a pinned service (review S2, S4)', () => {
    const plan = (changes: unknown[]) => writeFileSync(join(dir, 'plan.json'), JSON.stringify({ format_version: '1.2', resource_changes: changes }));
    const api = (before: object, after: object, afterUnknown: object = {}) => ({ address: 'google_cloud_run_v2_service.api', change: { actions: ['update'], before, after, after_unknown: afterUnknown } });
    const TEMPLATE = { template: [{ containers: [{ image: 'x:c0ffee0' }], labels: { 'release-gate': 'a1b2c3d4e5' } }] };
    const tf = (exit: number) =>
      fake('terraform', `[[ "$1" == plan ]] && { for a in "$@"; do [[ "$a" == -out=* ]] && : > "\${a#-out=}"; done; exit ${exit}; }\n[[ "$1" == show ]] && { cat "${join(dir, 'plan.json')}"; exit 0; }\nexit 0`);

    it('plans with serving_revision, so the half-rolled split is not drift', () => {
      fakeCloud();
      tf(0);
      const r = run(`source "${ROLLBACK}"; (cd "$TF_DIR" && rollback_infra_gate c0ffee0 "" a1b2c3d4e5 mutaba3a-api-00041-old)`);
      expect(r.status, r.err).toBe(0);
      expect(r.calls.find((c) => c.startsWith('terraform plan'))).toMatch(/-var image_tag=c0ffee0 -var release_gate_run=a1b2c3d4e5 -var serving_revision=mutaba3a-api-00041-old -out=/);
    });

    it('passes when the only change is the api service’s traffic (the fast path moved it by name), and says so', () => {
      fakeCloud();
      tf(2);
      plan([
        api({ ...TEMPLATE, traffic: [{ revision: 'mutaba3a-api-00041-old', percent: 100 }], etag: 'a' }, { ...TEMPLATE, traffic: [{ revision: 'mutaba3a-api-00041-old', percent: 100 }, { type: 'TRAFFIC_TARGET_ALLOCATION_TYPE_LATEST', percent: 0, tag: 'rc' }] }, { etag: true, traffic_statuses: true }),
        { address: 'google_storage_bucket.x', change: { actions: ['no-op'], before: {}, after: {} } },
      ]);
      const r = run(`source "${ROLLBACK}"; (cd "$TF_DIR" && rollback_infra_gate c0ffee0 "" a1b2c3d4e5 mutaba3a-api-00041-old)`);
      expect(r.status, r.err).toBe(0);
      expect(r.err).toMatch(/only the api service's traffic differs/);
    });

    it('refuses any other change, in the api service or elsewhere', () => {
      fakeCloud();
      tf(2);
      plan([api({ ...TEMPLATE, traffic: [] }, { template: [{ containers: [{ image: 'x:c0ffee0', env: [{ name: 'NEW', value: '1' }] }], labels: { 'release-gate': 'a1b2c3d4e5' } }], traffic: [] })]);
      const r = run(`source "${ROLLBACK}"; (cd "$TF_DIR" && rollback_infra_gate c0ffee0 "" a1b2c3d4e5 mutaba3a-api-00041-old)`);
      expect(r.status).not.toBe(0);
      expect(r.err).toMatch(/infrastructure differs from what is deployed/);
      // Review 21378 note: traffic is pinned by name, so the way out is a forward deploy.sh (it rolls two-step from the
      // pinned revision), not a checkout of the commit that deployed the template's image.
      expect(r.err).toMatch(/traffic is pinned to mutaba3a-api-00041-old.*\.\/scripts\/deploy\.sh.*two applies from mutaba3a-api-00041-old/s);
      expect(r.err).not.toMatch(/Check out the commit that deployed/);
      plan([api({ traffic: [] }, { traffic: [{ percent: 100 }] }), { address: 'google_cloud_run_v2_service.scanner', change: { actions: ['update'], before: { a: 1 }, after: { a: 2 } } }]);
      expect(run(`source "${ROLLBACK}"; (cd "$TF_DIR" && rollback_infra_gate c0ffee0 "" a1b2c3d4e5 mutaba3a-api-00041-old)`).status).not.toBe(0);
    });

    // Review 21378 note: an api attribute that becomes wholly unknown at plan time (a var that changed to a computed
    // value) is a real change. Only the attributes Cloud Run computes may be unknown.
    it('refuses a top-level api attribute that is unknown at plan time unless Cloud Run computes it', () => {
      fakeCloud();
      tf(2);
      const traffic = { traffic: [{ revision: 'mutaba3a-api-00041-old', percent: 100 }] };
      plan([api({ ...TEMPLATE, ...traffic, ingress: 'INGRESS_TRAFFIC_ALL' }, { ...TEMPLATE, traffic: [] }, { ingress: true })]);
      expect(run(`source "${ROLLBACK}"; (cd "$TF_DIR" && rollback_infra_gate c0ffee0 "" a1b2c3d4e5 mutaba3a-api-00041-old)`).status).not.toBe(0);
      plan([api({ ...TEMPLATE, ...traffic, etag: 'a', uid: 'u', latest_ready_revision: 'r', conditions: [], update_time: 't' }, { ...TEMPLATE, traffic: [] }, { etag: true, uid: true, latest_ready_revision: true, conditions: true, update_time: true, traffic_statuses: true })]);
      const r = run(`source "${ROLLBACK}"; (cd "$TF_DIR" && rollback_infra_gate c0ffee0 "" a1b2c3d4e5 mutaba3a-api-00041-old)`);
      expect(r.status, r.err).toBe(0);
    });

    it('without a pinned revision the plan, and its refusal of a traffic change, are as before', () => {
      fakeCloud();
      tf(2);
      plan([api({ traffic: [] }, { traffic: [{ percent: 100 }] })]);
      const r = run(`source "${ROLLBACK}"; (cd "$TF_DIR" && rollback_infra_gate c0ffee0 "" a1b2c3d4e5)`);
      expect(r.status).not.toBe(0);
      expect(r.calls.find((c) => c.startsWith('terraform plan'))).toBe('terraform plan -detailed-exitcode -input=false -no-color -var-file=production.tfvars -var image_tag=c0ffee0 -var release_gate_run=a1b2c3d4e5');
    });
  });

  it('a revision from before MUT-542 (no label) plans as before', () => {
    fakeCloud();
    fake('terraform', 'exit 0');
    const r = run(`source "${ROLLBACK}"; label="$(rollback_deployed_label)"; (cd "$TF_DIR" && rollback_infra_gate 5119667b "" "$label")`);
    expect(r.status, r.err).toBe(0);
    expect(r.calls).toContain('terraform plan -detailed-exitcode -input=false -no-color -var-file=production.tfvars -var image_tag=5119667b');
  });
});

describe('deploy.sh runs the gate at its steps (MUT-542)', () => {
  const src = readFileSync(DEPLOY, 'utf-8');
  const at = (s: string) => {
    const i = src.indexOf(s);
    expect(i, s).toBeGreaterThan(-1);
    return i;
  };

  it('preflight before anything builds, db before the migration, post_deploy after the post-roll repairs', () => {
    expect(at('gate_init')).toBeLessThan(at('rollback_main'));
    expect(at('gate_phase preflight')).toBeLessThan(at('npm ci --no-audit'));
    expect(at('gate_phase preflight')).toBeLessThan(at('terraform init -reconfigure'));
    expect(at('gate_db_phase')).toBeLessThan(at('npx prisma migrate deploy'));
    expect(at('gate_db_phase')).toBeGreaterThan(at('docker push "${IMAGE}"'));
    expect(at('gate_phase post_deploy')).toBeGreaterThan(at('npm run --silent post-roll'));
    expect(src).toContain('source "${SERVER_DIR}/scripts/lib/release-gate.sh"');
  });
});
