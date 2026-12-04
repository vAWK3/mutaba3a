import { spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, describe, expect, it } from 'vitest';

/**
 * MUT-327: the restore drill runs against production backups, so it is only
 * ever run by the operator. What we can prove here without a cloud: a dry run
 * prints the whole sequence and calls nothing, and every command that creates,
 * changes or deletes an instance refuses anything but a drill scratch name.
 * A fake `gcloud` (and proxy, and psql) on PATH fails the run if touched.
 */
const SCRIPT = resolve(dirname(fileURLToPath(import.meta.url)), '../../../scripts/restore-drill.sh');
const bin = mkdtempSync(join(tmpdir(), 'restore-drill-'));
const touched = join(bin, 'touched');
for (const tool of ['gcloud', 'cloud-sql-proxy', 'psql']) {
  const path = join(bin, tool);
  writeFileSync(path, `#!/bin/sh\necho "$0 $*" >> "${touched}"\nexit 99\n`);
  chmodSync(path, 0o755);
}
afterAll(() => rmSync(bin, { recursive: true, force: true }));

function drill(...args: string[]) {
  return drillWith({}, ...args);
}

// The developer's own deploy.env and config/gcp.json never reach a test unless it names its own.
const NO_FILE = join(tmpdir(), 'restore-drill-no-such-file');

function drillWith(env: Record<string, string>, ...args: string[]) {
  rmSync(touched, { force: true });
  // setsid: a new session with no controlling terminal, so a prompt can never block on the developer's keyboard.
  const run = spawnSync('perl', ['-MPOSIX', '-e', 'POSIX::setsid(); exec @ARGV', 'bash', SCRIPT, ...args], {
    encoding: 'utf8',
    env: { PATH: `${bin}:/usr/bin:/bin`, HOME: bin, DEPLOY_ENV_FILE: NO_FILE, GCP_CONFIG: NO_FILE, ...env },
    input: '',
  });
  return { status: run.status, out: run.stdout, err: run.stderr, touched: existsSync(touched) };
}

/**
 * MUT-381: without --instance the drill asks terraform state which instance the API serves from. A fake
 * `terraform` answers init with $FAKE_TF_INIT (default 0) and `output -raw cloud_sql_instance_name` with
 * $FAKE_TF_INSTANCE (no output, exit 1, when empty). The fake gcloud then stops the run at its first call.
 */
const tfBin = mkdtempSync(join(tmpdir(), 'restore-drill-tf-'));
writeFileSync(
  join(tfBin, 'terraform'),
  [
    '#!/bin/sh',
    'case "$1" in',
    '  init) exit "${FAKE_TF_INIT:-0}" ;;',
    '  output) [ -z "$FAKE_TF_OUTPUT_ERR" ] || { echo "Error: Failed to load state: 503" >&2; exit 1; }',
    '          [ -n "$FAKE_TF_INSTANCE" ] || { echo "Error: Output \\"cloud_sql_instance_name\\" not found" >&2; exit 1; }',
    '          printf "%s" "$FAKE_TF_INSTANCE"; exit 0 ;;',
    'esac',
    'exit 0',
  ].join('\n') + '\n',
);
chmodSync(join(tfBin, 'terraform'), 0o755);
afterAll(() => rmSync(tfBin, { recursive: true, force: true }));

function drillFromState(env: Record<string, string>, ...args: string[]) {
  return drillWith({ PATH: `${tfBin}:${bin}:/usr/bin:/bin`, TF_STATE_BUCKET: 'demo-state', ...env }, ...args);
}

const mutatingLines = (out: string) =>
  out.split('\n').filter((l) => /^\+ gcloud sql (instances (create|clone|patch|delete)|backups restore|users set-password)/.test(l));

// Each case spawns bash and fake CLIs; under the full suite's parallel load one can pass 5 s.
describe('restore-drill.sh', { timeout: 30_000 }, () => {
  it('prints usage and exits 2 without --project', () => {
    const r = drill('--dry-run');
    expect(r.status).toBe(2);
    expect(r.err).toContain('usage:');
    expect(r.touched).toBe(false);
  });

  it('dry run prints the backup restore, the point-in-time clone, the checks and the teardown, and calls nothing', () => {
    const r = drill('--project', 'demo-project', '--dry-run');
    expect(r.status, r.err).toBe(0);
    expect(r.touched).toBe(false);
    expect(r.out).toContain('+ terraform output -raw cloud_sql_instance_name');
    expect(r.out).toMatch(/\+ gcloud sql backups list --instance=<active-instance> --project=demo-project .*type=AUTOMATED/);
    expect(r.out).toMatch(/\+ gcloud sql instances create mutaba3a-pg-drill-\d{8}t\d{6}-b /);
    expect(r.out).toMatch(/--no-deletion-protection/);
    expect(r.out).toMatch(/\+ gcloud sql backups restore <backup-id> --restore-instance=mutaba3a-pg-drill-\d{8}t\d{6}-b --backup-instance=<active-instance> /);
    expect(r.out).toMatch(/\+ gcloud sql instances clone <active-instance> mutaba3a-pg-drill-\d{8}t\d{6}-p --point-in-time=\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.000Z /);
    expect(r.out).toMatch(/\+ gcloud storage objects describe gs:\/\/demo-project-mutaba3a-attachments\//);
    expect(r.out).toMatch(/\+ gcloud sql instances delete mutaba3a-pg-drill-\d{8}t\d{6}-b /);
    expect(r.out).toMatch(/\+ gcloud sql instances delete mutaba3a-pg-drill-\d{8}t\d{6}-p /);
    expect(r.out).toContain('| Step | Seconds |');
  });

  it('names only drill scratch instances as the target of a command that creates, changes or deletes', () => {
    const lines = mutatingLines(drill('--project', 'demo-project', '--dry-run').out);
    expect(lines.length).toBeGreaterThanOrEqual(8);
    for (const line of lines) {
      const target = line.match(/^\+ gcloud sql (?:instances (?:create|patch|delete) (\S+)|instances clone \S+ (\S+)|backups restore \S+ --restore-instance=(\S+)|users set-password \S+ --instance=(\S+))/);
      const name = target?.slice(1).find(Boolean);
      expect(name, line).toMatch(/^mutaba3a-pg-drill-\d{8}t\d{6}-[bp]$/);
    }
  });

  it('--instance names the source, and terraform is not asked', () => {
    const r = drill('--project', 'demo-project', '--dry-run', '--instance', 'mutaba3a-pg');
    expect(r.status, r.err).toBe(0);
    expect(r.out).not.toContain('terraform output');
    expect(r.out).toMatch(/\+ gcloud sql backups list --instance=mutaba3a-pg --project=demo-project /);
  });

  it('creates the backup scratch instance without a KMS key: CMEK is gone (MUT-487)', () => {
    const r = drill('--project', 'demo-project', '--dry-run');
    expect(r.out).toMatch(/\+ gcloud sql instances create mutaba3a-pg-drill-\d{8}t\d{6}-b .* --no-deletion-protection --quiet/);
    expect(r.out).not.toContain('kmsKeyName');
    expect(r.out).not.toContain('--disk-encryption-key');
  });

  it('without --instance, drills the instance terraform says the API serves from', () => {
    const r = drillFromState({ FAKE_TF_INSTANCE: 'mutaba3a-pg2' }, '--project', 'demo-project');
    expect(r.out).toContain('source mutaba3a-pg2 (read-only)');
  });

  it('falls back to mutaba3a-pg when the state predates the output, and says so', () => {
    const r = drillFromState({ FAKE_TF_INSTANCE: '' }, '--project', 'demo-project');
    expect(r.err).toContain('no cloud_sql_instance_name output yet');
    expect(r.out).toContain('source mutaba3a-pg (read-only)');
  });

  it('stops when the output cannot be read, rather than drilling the frozen instance', () => {
    const r = drillFromState({ FAKE_TF_OUTPUT_ERR: '1', FAKE_TF_INSTANCE: 'mutaba3a-pg2' }, '--project', 'demo-project');
    expect(r.status).not.toBe(0);
    expect(r.err).toMatch(/could not read cloud_sql_instance_name/);
    expect(r.out).not.toContain('(read-only)');
  });

  it('stops when terraform state cannot be read, rather than guessing the source', () => {
    const r = drillFromState({ FAKE_TF_INIT: '1', FAKE_TF_INSTANCE: 'mutaba3a-pg2' }, '--project', 'demo-project');
    expect(r.status).not.toBe(0);
    expect(r.err).toContain('terraform init failed');
    expect(r.out).not.toContain('(read-only)');
    expect(r.touched).toBe(false);
  });

  it('reads a describe row with an empty edition and no key without shifting fields (CSV)', () => {
    const csvBin = mkdtempSync(join(tmpdir(), 'restore-drill-csv-'));
    writeFileSync(
      join(csvBin, 'gcloud'),
      [
        '#!/bin/bash',
        'case "$*" in',
        '  "config get-value account"*) echo ops@example.com ;;',
        '  "sql instances describe"*) echo "me-west1,db-custom-1-3840,,10,POSTGRES_16,True" ;;',
        '  *) exit 99 ;;',
        'esac',
      ].join('\n') + '\n',
    );
    chmodSync(join(csvBin, 'gcloud'), 0o755);
    for (const tool of ['cloud-sql-proxy', 'psql']) {
      writeFileSync(join(csvBin, tool), '#!/bin/sh\nexit 99\n');
      chmodSync(join(csvBin, tool), 0o755);
    }
    const r = drillWith({ PATH: `${csvBin}:/usr/bin:/bin` }, '--project', 'demo-project', '--instance', 'mutaba3a-pg');
    rmSync(csvBin, { recursive: true, force: true });
    expect(r.out).toContain('source: POSTGRES_16, db-custom-1-3840 (enterprise), 10 GB, me-west1');
    expect(r.out).not.toContain('encrypted with');
  });

  it('YES=1 in the environment does not skip the drill\'s paid-step prompts', () => {
    const yesBin = mkdtempSync(join(tmpdir(), 'restore-drill-yes-'));
    const log = join(yesBin, 'calls.log');
    writeFileSync(
      join(yesBin, 'gcloud'),
      [
        '#!/bin/bash',
        `echo "gcloud $*" >> "${log}"`,
        'case "$*" in',
        '  "config get-value account"*) echo ops@example.com ;;',
        '  "sql instances describe"*) echo "me-west1,db-f1-micro,ENTERPRISE,10,POSTGRES_16,True" ;;',
        '  "sql backups list"*) printf "123\\t2026-10-21T03:00:00Z\\n" ;;',
        '  *) exit 99 ;;',
        'esac',
      ].join('\n') + '\n',
    );
    chmodSync(join(yesBin, 'gcloud'), 0o755);
    for (const tool of ['cloud-sql-proxy', 'psql']) {
      writeFileSync(join(yesBin, tool), '#!/bin/sh\nexit 99\n');
      chmodSync(join(yesBin, tool), 0o755);
    }
    const r = drillWith({ PATH: `${yesBin}:/usr/bin:/bin`, YES: '1' }, '--project', 'demo-project', '--instance', 'mutaba3a-pg', '--only', 'backup');
    const created = existsSync(log) && readFileSync(log, 'utf8').includes('instances create');
    rmSync(yesBin, { recursive: true, force: true });
    expect(r.status).not.toBe(0);
    expect(created).toBe(false);
  });

  it('--only pitr skips the backup restore', () => {
    const r = drill('--project', 'demo-project', '--dry-run', '--only', 'pitr');
    expect(r.status, r.err).toBe(0);
    expect(r.out).not.toContain('gcloud sql backups restore');
    expect(r.out).toContain('gcloud sql instances clone');
  });

  it('refuses to tear down the production instance or any name outside the drill pattern', () => {
    for (const name of ['mutaba3a-pg', 'mutaba3a-pg-restore-1', 'mutaba3a-pg-drill-x']) {
      const r = drill('teardown', '--project', 'demo-project', '--name', name, '--dry-run');
      expect(r.status, name).not.toBe(0);
      expect(r.err).toMatch(/refusing/i);
      expect(r.touched).toBe(false);
    }
  });

  it('tears down a named drill instance in a dry run', () => {
    const r = drill('teardown', '--project', 'demo-project', '--name', 'mutaba3a-pg-drill-20261020t180000-b', '--dry-run');
    expect(r.status, r.err).toBe(0);
    expect(r.out).toContain('+ gcloud sql instances delete mutaba3a-pg-drill-20261020t180000-b --project=demo-project --quiet');
  });

  /**
   * Run by hand, not by make (MUT-487/523): the drill takes who it acts as and the state bucket from deploy.env,
   * as make does, and refuses MTB3A's old project once the move is done. A fake gcloud logs the account each call
   * runs as; a fake terraform logs the state bucket it was pointed at.
   */
  describe('project, identity and state bucket (MUT-487/523)', () => {
    let dir: string;
    let calls: string;

    function setUp(config?: Record<string, unknown>) {
      dir = mkdtempSync(join(tmpdir(), 'restore-drill-env-'));
      calls = join(dir, 'calls.log');
      writeFileSync(
        join(dir, 'gcloud'),
        `#!/bin/bash\necho "gcloud $* ACCOUNT=\${CLOUDSDK_CORE_ACCOUNT:-}" >> "${calls}"\nexit 99\n`,
      );
      writeFileSync(
        join(dir, 'terraform'),
        `#!/bin/bash\necho "terraform $*" >> "${calls}"\n[ "$1" = output ] && printf mutaba3a-pg\nexit 0\n`,
      );
      for (const tool of ['gcloud', 'terraform']) chmodSync(join(dir, tool), 0o755);
      writeFileSync(join(dir, 'adc.json'), '{}');
      writeFileSync(
        join(dir, 'gcp.json'),
        JSON.stringify({ production: config ?? { project: 'new-project', legacyProject: 'old-project', cutover: 'done' } }),
      );
    }

    /** `deployEnv`: that deploy.env's lines; `$ADC` in it, or in env, is a credentials file that exists. */
    function run(opts: { env?: Record<string, string>; deployEnv?: string; config?: Record<string, unknown> }, ...args: string[]) {
      setUp(opts.config);
      const adc = join(dir, 'adc.json');
      const env: Record<string, string> = {
        PATH: `${dir}:${bin}:${dirname(process.execPath)}:/usr/bin:/bin`,
        GCP_CONFIG: join(dir, 'gcp.json'),
      };
      if (opts.deployEnv !== undefined) {
        env.DEPLOY_ENV_FILE = join(dir, 'deploy.env');
        writeFileSync(env.DEPLOY_ENV_FILE, opts.deployEnv.replaceAll('$ADC', adc));
      }
      for (const [k, v] of Object.entries(opts.env ?? {})) env[k] = v.replaceAll('$ADC', adc);
      const r = drillWith(env, ...args);
      const log = existsSync(calls) ? readFileSync(calls, 'utf8') : '';
      rmSync(dir, { recursive: true, force: true });
      return { ...r, log };
    }

    const COMPANY = 'GCP_PROJECT_ID=new-project\nGCP_ACCOUNT=company@example.com\nGCP_ADC_FILE=$ADC\n';

    it("acts as deploy.env's GCP_ACCOUNT when the shell sets none", () => {
      const r = run({ deployEnv: COMPANY }, '--project', 'new-project', '--instance', 'mutaba3a-pg');
      expect(r.log).toContain('ACCOUNT=company@example.com');
    });

    it('lets the shell win over deploy.env, as a make command line does', () => {
      const r = run(
        { deployEnv: COMPANY, env: { GCP_ACCOUNT: 'shell@example.com', GCP_ADC_FILE: '$ADC' } },
        '--project', 'new-project', '--instance', 'mutaba3a-pg',
      );
      expect(r.log).toContain('ACCOUNT=shell@example.com');
      expect(r.log).not.toContain('company@example.com');
    });

    it('runs on the machine defaults when deploy.env names no account', () => {
      const r = run({ deployEnv: 'GCP_PROJECT_ID=new-project\n' }, '--project', 'new-project', '--instance', 'mutaba3a-pg');
      expect(r.log).toMatch(/ACCOUNT=$/m);
    });

    it('reads the state bucket from deploy.env when the shell sets none', () => {
      const r = run({ deployEnv: 'TF_STATE_BUCKET=new-project-terraform-state\n' }, '--project', 'new-project');
      expect(r.log).toContain('-backend-config=bucket=new-project-terraform-state');
    });

    it("else from this checkout's terraform state for that project, as make does", () => {
      const tfDir = mkdtempSync(join(tmpdir(), 'restore-drill-tfdir-'));
      mkdirSync(join(tfDir, '.terraform-new-project'));
      writeFileSync(
        join(tfDir, '.terraform-new-project', 'terraform.tfstate'),
        JSON.stringify({ backend: { type: 'gcs', config: { bucket: 'new-project-terraform-state', prefix: 'p' } } }, null, 2),
      );
      const r = run({ env: { RESTORE_DRILL_TF_DIR: tfDir } }, '--project', 'new-project');
      rmSync(tfDir, { recursive: true, force: true });
      expect(r.log).toContain('-backend-config=bucket=new-project-terraform-state');
    });

    it("refuses a state bucket that is another project's, before reading it", () => {
      const r = run({ env: { TF_STATE_BUCKET: 'old-project-terraform-state' } }, '--project', 'new-project');
      expect(r.status).not.toBe(0);
      expect(r.err).toContain('old-project-terraform-state');
      expect(r.err).toContain('new-project');
      expect(r.log).not.toContain('terraform ');
    });

    it('refuses the old project once the move is done, naming the live one', () => {
      const r = run({}, '--project', 'old-project', '--dry-run');
      expect(r.status).not.toBe(0);
      expect(r.err).toMatch(/old-project is MTB3A's old project.*new-project/);
    });

    it('drills the old project with LEGACY_STACK=1 (the 14-day overlap)', () => {
      const r = run({ env: { LEGACY_STACK: '1' } }, '--project', 'old-project', '--dry-run');
      expect(r.status, r.err).toBe(0);
    });

    /** MUT-1119: the me-west1 move's previous project, from config/gcp.json's legacy list. */
    const TWO = (cutover: string) => ({
      project: 'new-project',
      cutover,
      legacy: [
        { project: 'fwd-project', role: 'forwarder' },
        { project: 'prev-project', role: 'previous' },
      ],
    });

    it('MUT-1119: the previous project needs PREVIOUS_STACK=1 once the move is done; LEGACY_STACK=1 doesn\'t reach it', () => {
      expect(run({ config: TWO('done') }, '--project', 'prev-project', '--dry-run').err).toMatch(/prev-project is MTB3A's old project.*set PREVIOUS_STACK=1/);
      expect(run({ config: TWO('done'), env: { LEGACY_STACK: '1' } }, '--project', 'prev-project', '--dry-run').status).not.toBe(0);
      const ok = run({ config: TWO('done'), env: { PREVIOUS_STACK: '1' } }, '--project', 'prev-project', '--dry-run');
      expect(ok.status, ok.err).toBe(0);
    });

    it('MUT-1119: while the move is pending its source (the previous project) still serves, so it may be drilled; the forwarder may not', () => {
      const ok = run({ config: TWO('pending') }, '--project', 'prev-project', '--dry-run');
      expect(ok.status, ok.err).toBe(0);
      expect(run({ config: TWO('pending') }, '--project', 'fwd-project', '--dry-run').err).toMatch(/set LEGACY_STACK=1/);
    });

    it('still tears down drill instances in the old project', () => {
      const r = run({}, 'teardown', '--project', 'old-project', '--name', 'mutaba3a-pg-drill-20261023t082326-b', '--dry-run');
      expect(r.status, r.err).toBe(0);
    });
  });

  /**
   * 2026-11-01: gcloud refuses the PITR flag next to --no-backup (client side), and Cloud SQL refuses --no-backup
   * while PITR is on ("Point in time recovery must be disabled when backup is disabled"). So two patches, in order.
   */
  it('patches the clone in two calls: point-in-time recovery off first, then backups', () => {
    const r = drill('--project', 'demo-project', '--dry-run');
    const patches = r.out.split('\n').filter((l) => l.startsWith('+ gcloud sql instances patch '));
    expect(patches).toHaveLength(2);
    expect(patches[0]).toContain('--no-enable-point-in-time-recovery');
    expect(patches[0]).toContain('--no-deletion-protection');
    expect(patches[0]).not.toContain('--no-backup');
    expect(patches[1]).toContain('--no-backup');
    expect(patches[1]).not.toMatch(/point-in-time-recovery/);
  });

  it('uses no flag that only gcloud alpha/beta has (the first production run stopped on --labels)', () => {
    const r = drill('--project', 'demo-project', '--dry-run');
    expect(r.status, r.err).toBe(0);
    expect(r.out).not.toMatch(/--(update-)?labels/);
  });

  /**
   * 2026-10-31, first run on mtb3a-production: the backup restore onto db-f1-micro outlasted gcloud's own wait, so
   * gcloud said "failed" while the restore went on, and the teardown's delete then got 409 (an operation in
   * progress). Long steps now start with --async and wait with no limit; teardown waits out running operations.
   */
  it('starts each long step without blocking and waits for it with no time limit', () => {
    const r = drill('--project', 'demo-project', '--dry-run');
    expect(r.status, r.err).toBe(0);
    for (const step of [
      /\+ gcloud sql instances create mutaba3a-pg-drill-\d{8}t\d{6}-b .* --async /,
      /\+ gcloud sql backups restore <backup-id> .* --async /,
      /\+ gcloud sql instances clone <active-instance> mutaba3a-pg-drill-\d{8}t\d{6}-p .* --async /,
      /\+ gcloud sql instances patch mutaba3a-pg-drill-\d{8}t\d{6}-p .* --async /,
    ]) {
      expect(r.out).toMatch(step);
    }
    const waits = r.out.split('\n').filter((l) => l.startsWith('+ gcloud sql operations wait '));
    expect(waits.length).toBeGreaterThanOrEqual(4);
    for (const line of waits) expect(line).toContain('--project=demo-project --timeout=unlimited');
  });

  describe('teardown of a named instance, against a fake gcloud', () => {
    /** `running`: the operation ids still running on the instance, one per line. */
    function teardownWhere(listed: string, running = '') {
      const fakeBin = mkdtempSync(join(tmpdir(), 'restore-drill-teardown-'));
      const log = join(fakeBin, 'calls.log');
      writeFileSync(
        join(fakeBin, 'gcloud'),
        [
          '#!/bin/bash',
          `echo "gcloud $*" >> "${log}"`,
          'case "$*" in',
          `  "sql instances list"*) printf "%s" "${listed}" ;;`,
          `  "sql operations list"*) printf "%s" "${running}" ;;`,
          '  "sql operations wait"*) exit 0 ;;',
          '  "sql instances delete"*) echo op-delete ;;',
          '  *) exit 99 ;;',
          'esac',
        ].join('\n') + '\n',
      );
      chmodSync(join(fakeBin, 'gcloud'), 0o755);
      const name = 'mutaba3a-pg-drill-20261023t082326-b';
      const r = drillWith({ PATH: `${fakeBin}:/usr/bin:/bin` }, 'teardown', '--project', 'demo-project', '--name', name);
      const calls = existsSync(log) ? readFileSync(log, 'utf8') : '';
      rmSync(fakeBin, { recursive: true, force: true });
      return { ...r, calls };
    }

    it('skips an instance that was never created, instead of a misleading delete error', () => {
      const r = teardownWhere('');
      expect(r.status, r.err).toBe(0);
      expect(r.out + r.err).toContain('never created');
      expect(r.calls).not.toContain('sql instances delete');
    });

    it('deletes an instance that exists, and waits for the delete', () => {
      const r = teardownWhere('mutaba3a-pg-drill-20261023t082326-b');
      expect(r.status, r.err).toBe(0);
      expect(r.calls).toContain('sql instances delete mutaba3a-pg-drill-20261023t082326-b --project=demo-project --quiet');
      expect(r.calls).toContain('sql operations wait op-delete --project=demo-project --timeout=unlimited');
    });

    it('waits out an operation still running on the instance before deleting it (the 409)', () => {
      const r = teardownWhere('mutaba3a-pg-drill-20261023t082326-b', 'op-restore');
      expect(r.status, r.err).toBe(0);
      const calls = r.calls.split('\n');
      const waited = calls.findIndex((l) => l.includes('sql operations wait op-restore --project=demo-project --timeout=unlimited'));
      const deleted = calls.findIndex((l) => l.includes('sql instances delete'));
      expect(waited).toBeGreaterThan(-1);
      expect(deleted).toBeGreaterThan(waited);
      expect(r.calls).toContain("sql operations list --instance=mutaba3a-pg-drill-20261023t082326-b --project=demo-project --filter=status!=DONE");
    });
  });

  it('refuses a drill scratch name as the source instance', () => {
    const r = drill('--project', 'demo-project', '--instance', 'mutaba3a-pg-drill-20261020t180000-b', '--dry-run');
    expect(r.status).not.toBe(0);
    expect(r.err).toMatch(/refusing/i);
  });

  it('refuses a point in time older than the 7 days of logs, or not in the past', () => {
    expect(drill('--project', 'demo-project', '--dry-run', '--pitr-minutes', '20000').status).not.toBe(0);
    expect(drill('--project', 'demo-project', '--dry-run', '--pitr-minutes', '0').status).not.toBe(0);
  });
});
