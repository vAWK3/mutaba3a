import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

/**
 * lib/legacy-stack.sh (MUT-487, ADR-232): until the cutover, config/gcp.json says `"cutover": "pending"` and every
 * server release acts on MTB3A's old project (LEGACY_STACK=1) without the operator remembering to say so. The old
 * stack's legacy.tfvars is made from production.tfvars the first time, but only while production.tfvars still names
 * the old project; after C1 moved production.tfvars to the new one, a missing legacy.tfvars is an error.
 */
const LIB = resolve(process.cwd(), 'scripts/lib/legacy-stack.sh');
const DEPLOY = resolve(process.cwd(), 'scripts/deploy.sh');
let dir: string;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'legacy-stack-'));
});
afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

function gcpConfig(production: Record<string, unknown>) {
  const file = join(dir, 'gcp.json');
  writeFileSync(file, JSON.stringify({ production }));
  return file;
}

function run(script: string) {
  return spawnSync('bash', ['-c', `die() { echo "DIE: $*" >&2; exit 1; }; info() { echo "INFO: $*"; }; source "${LIB}"; ${script}`], {
    encoding: 'utf8',
  });
}

describe('cutover_pending', () => {
  it('is true while config/gcp.json says the cutover is pending', () => {
    const cfg = gcpConfig({ project: 'mtb3a-production', legacyProject: 'malafat-production', cutover: 'pending' });
    expect(run(`cutover_pending "${cfg}" production && echo yes || echo no`).stdout.trim()).toBe('yes');
  });

  it('is false once the cutover is done', () => {
    const cfg = gcpConfig({ project: 'mtb3a-production', legacyProject: 'malafat-production', cutover: 'done' });
    expect(run(`cutover_pending "${cfg}" production && echo yes || echo no`).stdout.trim()).toBe('no');
  });

  it('is false when the key, the environment or the file is missing', () => {
    const cfg = gcpConfig({ project: 'mtb3a-production' });
    expect(run(`cutover_pending "${cfg}" production && echo yes || echo no`).stdout.trim()).toBe('no');
    expect(run(`cutover_pending "${cfg}" staging && echo yes || echo no`).stdout.trim()).toBe('no');
    expect(run(`cutover_pending "${join(dir, 'nope.json')}" production && echo yes || echo no`).stdout.trim()).toBe('no');
  });
});

describe('default_legacy_stack', () => {
  it('prints 1 while the cutover is pending and 0 after', () => {
    const pending = gcpConfig({ project: 'mtb3a-production', legacyProject: 'malafat-production', cutover: 'pending' });
    expect(run(`default_legacy_stack "${pending}" production`).stdout.trim()).toBe('1');
    const done = gcpConfig({ project: 'mtb3a-production', legacyProject: 'malafat-production', cutover: 'done' });
    expect(run(`default_legacy_stack "${done}" production`).stdout.trim()).toBe('0');
  });
});

/** MUT-523: each project's region comes from config/gcp.json, so the old stack stays in me-west1 and the new one goes to europe-west1. */
describe('gcp_region_of', () => {
  const regions = { project: 'mtb3a-production', region: 'europe-west1', legacyProject: 'malafat-production', legacyRegion: 'me-west1', cutover: 'pending' };

  it('prints the new project\'s region and the old project\'s legacyRegion', () => {
    const cfg = gcpConfig(regions);
    expect(run(`gcp_region_of "${cfg}" production mtb3a-production`).stdout).toBe('europe-west1');
    expect(run(`gcp_region_of "${cfg}" production malafat-production`).stdout).toBe('me-west1');
  });

  it('prints nothing for a project config/gcp.json doesn\'t name, or a missing region or file', () => {
    expect(run(`gcp_region_of "${gcpConfig(regions)}" production someone-else`).stdout).toBe('');
    expect(run(`gcp_region_of "${gcpConfig({ project: 'mtb3a-production' })}" production mtb3a-production`).stdout).toBe('');
    expect(run(`gcp_region_of "${join(dir, 'nope.json')}" production mtb3a-production`).stdout).toBe('');
  });
});

describe('ensure_legacy_tfvars', () => {
  const production = ['project_id          = "malafat-production"', 'db_tier             = "db-g1-small"', 'stripe_enabled      = true', ''].join('\n');

  it('makes legacy.tfvars from production.tfvars with legacy_stack = true, readable by the owner only', () => {
    const cfg = gcpConfig({ project: 'mtb3a-production', legacyProject: 'malafat-production', cutover: 'pending' });
    writeFileSync(join(dir, 'production.tfvars'), production);
    const out = run(`ensure_legacy_tfvars "${dir}" production "${cfg}"`);
    expect(out.status).toBe(0);
    const made = readFileSync(join(dir, 'legacy.tfvars'), 'utf8');
    expect(made).toContain('project_id          = "malafat-production"');
    expect(made).toContain('stripe_enabled      = true');
    expect(made).toMatch(/^legacy_stack = true$/m);
    expect(statSync(join(dir, 'legacy.tfvars')).mode & 0o077).toBe(0);
    expect(out.stdout).toContain('legacy.tfvars');
  });

  it('adds the old project\'s region (config/gcp.json legacyRegion) when production.tfvars sets none (MUT-523)', () => {
    const cfg = gcpConfig({ project: 'mtb3a-production', region: 'europe-west1', legacyProject: 'malafat-production', legacyRegion: 'me-west1', cutover: 'pending' });
    writeFileSync(join(dir, 'production.tfvars'), production);
    expect(run(`ensure_legacy_tfvars "${dir}" production "${cfg}"`).status).toBe(0);
    expect(readFileSync(join(dir, 'legacy.tfvars'), 'utf8')).toMatch(/^region = "me-west1"$/m);
  });

  it('keeps a region production.tfvars already sets', () => {
    const cfg = gcpConfig({ project: 'mtb3a-production', region: 'europe-west1', legacyProject: 'malafat-production', legacyRegion: 'me-west1', cutover: 'pending' });
    writeFileSync(join(dir, 'production.tfvars'), `${production}region              = "me-west1"\n`);
    expect(run(`ensure_legacy_tfvars "${dir}" production "${cfg}"`).status).toBe(0);
    const made = readFileSync(join(dir, 'legacy.tfvars'), 'utf8');
    expect(made.match(/^\s*region\s*=/gm)).toHaveLength(1);
  });

  it('replaces a legacy_stack line production.tfvars already carries instead of setting it twice', () => {
    const cfg = gcpConfig({ project: 'mtb3a-production', legacyProject: 'malafat-production', cutover: 'pending' });
    writeFileSync(join(dir, 'production.tfvars'), `${production}legacy_stack = false\n`);
    expect(run(`ensure_legacy_tfvars "${dir}" production "${cfg}"`).status).toBe(0);
    const made = readFileSync(join(dir, 'legacy.tfvars'), 'utf8');
    expect(made.match(/^\s*legacy_stack\s*=/gm)).toHaveLength(1);
    expect(made).toMatch(/^legacy_stack = true$/m);
  });

  it('leaves an existing legacy.tfvars alone', () => {
    const cfg = gcpConfig({ project: 'mtb3a-production', legacyProject: 'malafat-production', cutover: 'pending' });
    writeFileSync(join(dir, 'production.tfvars'), production);
    writeFileSync(join(dir, 'legacy.tfvars'), 'project_id = "malafat-production"\nlegacy_forwarder = true\n');
    expect(run(`ensure_legacy_tfvars "${dir}" production "${cfg}"`).status).toBe(0);
    expect(readFileSync(join(dir, 'legacy.tfvars'), 'utf8')).toBe('project_id = "malafat-production"\nlegacy_forwarder = true\n');
  });

  it('refuses when production.tfvars already names the new project (C1 moved it): legacy.tfvars must be made by hand', () => {
    const cfg = gcpConfig({ project: 'mtb3a-production', legacyProject: 'malafat-production', cutover: 'pending' });
    writeFileSync(join(dir, 'production.tfvars'), 'project_id = "mtb3a-production"\n');
    const out = run(`ensure_legacy_tfvars "${dir}" production "${cfg}"`);
    expect(out.status).not.toBe(0);
    expect(out.stderr).toContain('DIE:');
    expect(out.stderr).toContain('mtb3a-production');
    expect(existsSync(join(dir, 'legacy.tfvars'))).toBe(false);
  });

  it('refuses when production.tfvars is missing', () => {
    const cfg = gcpConfig({ project: 'mtb3a-production', legacyProject: 'malafat-production', cutover: 'pending' });
    const out = run(`ensure_legacy_tfvars "${dir}" production "${cfg}"`);
    expect(out.status).not.toBe(0);
    expect(existsSync(join(dir, 'legacy.tfvars'))).toBe(false);
  });
});

describe('deploy.sh', { timeout: 30_000 }, () => {
  // ROLLBACK_TO with IMAGE_TAG is refused right after the project and region guards, before anything is touched: a
  // run that gets that far chose its stack and region and passed the guards. DEPLOY_TF_DIR keeps the tfvars in a tmp dir.
  const REGIONS = { project: 'mtb3a-production', region: 'europe-west1', legacyProject: 'malafat-production', legacyRegion: 'me-west1' };
  function deploy(cfg: string, extra: Record<string, string>, productionTfvars = 'project_id = "malafat-production"\n') {
    writeFileSync(join(dir, 'production.tfvars'), productionTfvars);
    const env: Record<string, string | undefined> = { ...process.env, GCP_CONFIG: cfg, DEPLOY_TF_DIR: dir, TF_STATE_BUCKET: 'b', ROLLBACK_TO: 'HEAD~1', IMAGE_TAG: 'hotfix', ...extra };
    for (const key of ['LEGACY_STACK', 'PREVIOUS_STACK', 'GCP_REGION', 'GCP_ACCOUNT', 'GCP_ADC_FILE']) if (!(key in extra)) delete env[key];
    return spawnSync('bash', [DEPLOY], { encoding: 'utf-8', env });
  }

  it('acts on the old project on its own while the cutover is pending', () => {
    const cfg = gcpConfig({ ...REGIONS, cutover: 'pending' });
    const r = deploy(cfg, { GCP_PROJECT_ID: 'mtb3a-production' });
    expect(r.stderr).toContain('LEGACY_STACK=1 is for the old project malafat-production');
  });

  it('lets an explicit LEGACY_STACK=0 win while the cutover is pending', () => {
    const cfg = gcpConfig({ ...REGIONS, cutover: 'pending' });
    const r = deploy(cfg, { GCP_PROJECT_ID: 'mtb3a-production', LEGACY_STACK: '0' }, 'project_id = "mtb3a-production"\nregion = "europe-west1"\n');
    expect(r.stderr).not.toContain('LEGACY_STACK=1 is for the old project');
    expect(r.stderr).toMatch(/ROLLBACK_TO and IMAGE_TAG are both set/);
  });

  it('acts on the new project once the cutover is done', () => {
    const cfg = gcpConfig({ ...REGIONS, cutover: 'done' });
    const r = deploy(cfg, { GCP_PROJECT_ID: 'mtb3a-production' }, 'project_id = "mtb3a-production"\nregion = "europe-west1"\n');
    expect(r.stderr).toMatch(/ROLLBACK_TO and IMAGE_TAG are both set/);
  });

  // MUT-523 AC2: a release to the old project (pending cutover) still targets me-west1; one to the new project, europe-west1.
  it('a release to the old project while the cutover is pending targets me-west1, from a legacy.tfvars it makes with that region', () => {
    const cfg = gcpConfig({ ...REGIONS, cutover: 'pending' });
    const r = deploy(cfg, { GCP_PROJECT_ID: 'malafat-production' });
    expect(r.stdout).toMatch(/stack: project=malafat-production region=me-west1 /);
    expect(r.stderr).toMatch(/ROLLBACK_TO and IMAGE_TAG are both set/);
    expect(readFileSync(join(dir, 'legacy.tfvars'), 'utf8')).toMatch(/^region = "me-west1"$/m);
  });

  it('a release to the new project after the cutover targets europe-west1', () => {
    const cfg = gcpConfig({ ...REGIONS, cutover: 'done' });
    const r = deploy(cfg, { GCP_PROJECT_ID: 'mtb3a-production' }, 'project_id = "mtb3a-production"\nregion = "europe-west1"\n');
    expect(r.stdout).toMatch(/stack: project=mtb3a-production region=europe-west1 /);
  });

  it('refuses a GCP_REGION or a tfvars region that isn\'t the project\'s', () => {
    const cfg = gcpConfig({ ...REGIONS, cutover: 'done' });
    const env = deploy(cfg, { GCP_PROJECT_ID: 'mtb3a-production', GCP_REGION: 'me-west1' }, 'project_id = "mtb3a-production"\nregion = "europe-west1"\n');
    expect(env.status).not.toBe(0);
    expect(env.stderr).toMatch(/GCP_REGION=me-west1 but config\/gcp.json puts mtb3a-production in europe-west1/);
    const vars = deploy(cfg, { GCP_PROJECT_ID: 'mtb3a-production' }, 'project_id = "mtb3a-production"\nregion = "me-west1"\n');
    expect(vars.status).not.toBe(0);
    expect(vars.stderr).toMatch(/sets region = "me-west1", but config\/gcp.json puts mtb3a-production in europe-west1/);
    for (const r of [env, vars]) expect(r.stderr).not.toMatch(/ROLLBACK_TO and IMAGE_TAG/);
  });

  it('runs as deploy.env\'s GCP_ACCOUNT, with GCP_ADC_FILE as the credentials, and says so (MUT-523)', () => {
    const cfg = gcpConfig({ ...REGIONS, cutover: 'done' });
    const adc = join(dir, 'adc.json');
    writeFileSync(adc, '{"type":"authorized_user"}');
    const r = deploy(cfg, { GCP_PROJECT_ID: 'mtb3a-production', GCP_ACCOUNT: 'ops@example.com', GCP_ADC_FILE: adc }, 'project_id = "mtb3a-production"\nregion = "europe-west1"\n');
    expect(r.stdout).toContain(`identity: gcloud account ops@example.com, credentials ${adc}`);
    expect(r.stderr).toMatch(/ROLLBACK_TO and IMAGE_TAG are both set/);
  });
});

/**
 * MUT-1119 (ADR-433): config/gcp.json's `legacy` list, {project, region, role}. During the me-west1 move it names the
 * forwarder (malafat-production, LEGACY_STACK=1, legacy.tfvars) and the previous project (mtb3a-production, the
 * move's source and rollback target, PREVIOUS_STACK=1, previous.tfvars); `project` is mtb3a-production-il.
 */
const IL_MOVE = (cutover: string) => ({
  project: 'mtb3a-production-il',
  region: 'me-west1',
  cutover,
  legacy: [
    { project: 'malafat-production', region: 'me-west1', role: 'forwarder' },
    { project: 'mtb3a-production', region: 'europe-west1', role: 'previous' },
  ],
});

describe('the legacy list (MUT-1119)', () => {
  it('gcp_stacks prints one line per project, live first; MUT-487\'s keys read as the forwarder entry', () => {
    expect(run(`gcp_stacks "${gcpConfig(IL_MOVE('done'))}" production`).stdout).toBe(
      'live mtb3a-production-il me-west1\nforwarder malafat-production me-west1\nprevious mtb3a-production europe-west1\n',
    );
    const old = gcpConfig({ project: 'mtb3a-production', region: 'europe-west1', legacyProject: 'malafat-production', legacyRegion: 'me-west1' });
    expect(run(`gcp_stacks "${old}" production`).stdout).toBe('live mtb3a-production europe-west1\nforwarder malafat-production me-west1\n');
  });

  it('gcp_stacks fails on an unreadable file, a role named twice or a project named twice; skips unknown roles', () => {
    writeFileSync(join(dir, 'bad.json'), '{');
    expect(run(`gcp_stacks "${join(dir, 'bad.json')}" production`).status).not.toBe(0);
    const twice = gcpConfig({ project: 'a', legacy: [{ project: 'b', role: 'previous' }, { project: 'c', role: 'previous' }] });
    expect(run(`gcp_stacks "${twice}" production`).stderr).toContain('two legacy entries with role previous');
    const self = gcpConfig({ project: 'a', legacy: [{ project: 'a', role: 'previous' }] });
    expect(run(`gcp_stacks "${self}" production`).stderr).toContain('a is named twice');
    const odd = gcpConfig({ project: 'a', legacy: [{ project: 'b', role: 'spare' }] });
    expect(run(`gcp_stacks "${odd}" production`).stdout).toBe('live a -\n');
  });

  it('gcp_role_of, gcp_legacy_of and gcp_region_of read each entry', () => {
    const cfg = gcpConfig(IL_MOVE('done'));
    expect(run(`gcp_role_of "${cfg}" production mtb3a-production-il`).stdout).toBe('live');
    expect(run(`gcp_role_of "${cfg}" production malafat-production`).stdout).toBe('forwarder');
    expect(run(`gcp_role_of "${cfg}" production mtb3a-production`).stdout).toBe('previous');
    expect(run(`gcp_role_of "${cfg}" production someone-else`).stdout).toBe('');
    expect(run(`gcp_legacy_of "${cfg}" production previous`).stdout).toBe('mtb3a-production');
    expect(run(`gcp_legacy_of "${cfg}" production forwarder`).stdout).toBe('malafat-production');
    expect(run(`gcp_region_of "${cfg}" production mtb3a-production-il`).stdout).toBe('me-west1');
    expect(run(`gcp_region_of "${cfg}" production mtb3a-production`).stdout).toBe('europe-west1');
    expect(run(`gcp_region_of "${cfg}" production malafat-production`).stdout).toBe('me-west1');
  });

  it('while the move is pending its source is the previous project, not the forwarder', () => {
    const pending = gcpConfig(IL_MOVE('pending'));
    expect(run(`cutover_source_role "${pending}" production`).stdout.trim()).toBe('previous');
    expect(run(`default_previous_stack "${pending}" production`).stdout.trim()).toBe('1');
    expect(run(`default_legacy_stack "${pending}" production`).stdout.trim()).toBe('0');
    const done = gcpConfig(IL_MOVE('done'));
    expect(run(`default_previous_stack "${done}" production`).stdout.trim()).toBe('0');
    const only = gcpConfig({ project: 'mtb3a-production', cutover: 'pending', legacy: [{ project: 'malafat-production', role: 'forwarder' }] });
    expect(run(`cutover_source_role "${only}" production`).stdout.trim()).toBe('forwarder');
    expect(run(`default_legacy_stack "${only}" production`).stdout.trim()).toBe('1');
  });

  it('resolve_stack_flags: the pending defaults when neither flag is given; either one given turns them off', () => {
    const pending = gcpConfig(IL_MOVE('pending'));
    const flags = (pre: string) => run(`${pre} resolve_stack_flags "${pending}" production; echo "$LEGACY_STACK $PREVIOUS_STACK"`).stdout.trim();
    expect(flags('unset LEGACY_STACK PREVIOUS_STACK;')).toBe('0 1');
    expect(flags('LEGACY_STACK=1;')).toBe('1 0');
    expect(flags('PREVIOUS_STACK=0;')).toBe('0 0');
    expect(flags('LEGACY_STACK=0;')).toBe('0 0');
  });

  it('ensure_stack_tfvars makes previous.tfvars from production.tfvars as it is (no legacy_stack), owner-only, with the region', () => {
    const cfg = gcpConfig(IL_MOVE('pending'));
    writeFileSync(join(dir, 'production.tfvars'), 'project_id = "mtb3a-production"\nstripe_enabled = true\n');
    const out = run(`ensure_stack_tfvars "${dir}" production "${cfg}" previous`);
    expect(out.status, out.stderr).toBe(0);
    const made = readFileSync(join(dir, 'previous.tfvars'), 'utf8');
    expect(made).toContain('project_id = "mtb3a-production"');
    expect(made).toContain('stripe_enabled = true');
    expect(made).not.toMatch(/legacy_stack/);
    // MUT-1212: the previous project keeps serving the API; previous_stack only adds the forwarder's account.
    expect(made).toMatch(/^previous_stack = true$/m);
    expect(made).toMatch(/^region = "europe-west1"$/m);
    expect(statSync(join(dir, 'previous.tfvars')).mode & 0o077).toBe(0);
  });

  it('ensure_stack_tfvars refuses once production.tfvars names the new project (C1 moved it)', () => {
    const cfg = gcpConfig(IL_MOVE('pending'));
    writeFileSync(join(dir, 'production.tfvars'), 'project_id = "mtb3a-production-il"\n');
    const out = run(`ensure_stack_tfvars "${dir}" production "${cfg}" previous`);
    expect(out.status).not.toBe(0);
    expect(out.stderr).toMatch(/not the previous project mtb3a-production; make previous.tfvars by hand/);
    expect(existsSync(join(dir, 'previous.tfvars'))).toBe(false);
  });
});

describe('deploy.sh with the legacy list (MUT-1119)', { timeout: 30_000 }, () => {
  function deploy(cfg: string, extra: Record<string, string>, productionTfvars: string) {
    writeFileSync(join(dir, 'production.tfvars'), productionTfvars);
    const env: Record<string, string | undefined> = { ...process.env, GCP_CONFIG: cfg, DEPLOY_TF_DIR: dir, TF_STATE_BUCKET: 'b', ROLLBACK_TO: 'HEAD~1', IMAGE_TAG: 'hotfix', ...extra };
    for (const key of ['LEGACY_STACK', 'PREVIOUS_STACK', 'GCP_REGION', 'GCP_ACCOUNT', 'GCP_ADC_FILE']) if (!(key in extra)) delete env[key];
    return spawnSync('bash', [DEPLOY], { encoding: 'utf-8', env });
  }

  it('while the move is pending, releases to the previous project in europe-west1, from a previous.tfvars it makes', () => {
    const r = deploy(gcpConfig(IL_MOVE('pending')), { GCP_PROJECT_ID: 'mtb3a-production' }, 'project_id = "mtb3a-production"\nregion = "europe-west1"\n');
    expect(r.stdout).toMatch(/stack: project=mtb3a-production region=europe-west1 .*LEGACY_STACK=0 PREVIOUS_STACK=1 tfvars=previous.tfvars/);
    expect(r.stderr).toMatch(/PREVIOUS_STACK=1: acting on the PREVIOUS project mtb3a-production/);
    expect(r.stderr).toMatch(/ROLLBACK_TO and IMAGE_TAG are both set/);
    expect(readFileSync(join(dir, 'previous.tfvars'), 'utf8')).toMatch(/^region\s*= "europe-west1"$/m);
  });

  it('while pending, the new project is reached only with an explicit flag (PREVIOUS_STACK=0), in me-west1', () => {
    const cfg = gcpConfig(IL_MOVE('pending'));
    const il = 'project_id = "mtb3a-production-il"\nregion = "me-west1"\n';
    expect(deploy(cfg, { GCP_PROJECT_ID: 'mtb3a-production-il' }, il).stderr).toMatch(/PREVIOUS_STACK=1 is for the previous project mtb3a-production/);
    const r = deploy(cfg, { GCP_PROJECT_ID: 'mtb3a-production-il', PREVIOUS_STACK: '0' }, il);
    expect(r.stdout).toMatch(/stack: project=mtb3a-production-il region=me-west1 .*tfvars=production.tfvars/);
    expect(r.stderr).toMatch(/ROLLBACK_TO and IMAGE_TAG are both set/);
  });

  it('after the cutover releases go to mtb3a-production-il in me-west1, and a europe-west1 tfvars is refused', () => {
    const cfg = gcpConfig(IL_MOVE('done'));
    const ok = deploy(cfg, { GCP_PROJECT_ID: 'mtb3a-production-il' }, 'project_id = "mtb3a-production-il"\nregion = "me-west1"\n');
    expect(ok.stdout).toMatch(/stack: project=mtb3a-production-il region=me-west1 .*LEGACY_STACK=0 PREVIOUS_STACK=0 tfvars=production.tfvars/);
    const wrong = deploy(cfg, { GCP_PROJECT_ID: 'mtb3a-production-il' }, 'project_id = "mtb3a-production-il"\nregion = "europe-west1"\n');
    expect(wrong.status).not.toBe(0);
    expect(wrong.stderr).toMatch(/sets region = "europe-west1", but config\/gcp.json puts mtb3a-production-il in me-west1/);
    const prev = deploy(cfg, { GCP_PROJECT_ID: 'mtb3a-production' }, 'project_id = "mtb3a-production-il"\nregion = "me-west1"\n');
    expect(prev.status).not.toBe(0);
    expect(prev.stderr).toMatch(/mtb3a-production is MTB3A's previous project/);
  });
});
