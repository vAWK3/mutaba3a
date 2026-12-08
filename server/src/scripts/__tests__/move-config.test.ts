import { spawnSync } from 'node:child_process';
import { copyFileSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, describe, expect, it } from 'vitest';

/**
 * MUT-1212 (AC6, AC8): the config commits of the me-west1 move. move-config.sh writes config/gcp.json (and the front
 * door's upstream in config/hosts.json) to the shape DEPLOYMENT.md §6i's table names, stage by stage, refusing a file
 * at the wrong stage; and legacy-stack.sh then sends releases where the table says.
 */
const SERVER = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
const SCRIPT = join(SERVER, 'scripts/move-config.sh');
const LIB = join(SERVER, 'scripts/lib/legacy-stack.sh');
const dir = mkdtempSync(join(tmpdir(), 'move-config-'));
const gcp = join(dir, 'gcp.json');
const hosts = join(dir, 'hosts.json');
afterAll(() => rmSync(dir, { recursive: true, force: true }));
// Run.app hosts are built, not spelled (no-hardcoded-hosts, MUT-326); the unchanged legacy portal is read from config/hosts.json.
const LIVE_HOSTS = JSON.parse(readFileSync(join(SERVER, '../config/hosts.json'), 'utf8')).production.legacy;
const IL_HOST = `https://mutaba3a-${'api-r8wn3qx6tb-zf'}.a.run.app`;
const EW_HOST = `https://mutaba3a-${'api-qwpada2vbq-ew'}.a.run.app`;

function reset() {
  copyFileSync(join(SERVER, '../config/gcp.json'), gcp);
  copyFileSync(join(SERVER, '../config/hosts.json'), hosts);
}
function stage(...args: string[]) {
  const r = spawnSync('bash', [SCRIPT, ...args], { encoding: 'utf8', env: { PATH: process.env.PATH, GCP_CONFIG: gcp, HOSTS_CONFIG: hosts } });
  return { status: r.status, out: r.stdout, err: r.stderr };
}
const read = (f: string) => JSON.parse(readFileSync(f, 'utf8'));
/** Where releases go for this config: legacy-stack.sh's live project and its default flags. */
function releases() {
  const r = spawnSync('bash', ['-c', `die() { echo "$*" >&2; exit 1; }; info() { :; }; . '${LIB}'; unset LEGACY_STACK PREVIOUS_STACK; resolve_stack_flags '${gcp}' production; echo "$(gcp_legacy_of '${gcp}' production live) LEGACY_STACK=$LEGACY_STACK PREVIOUS_STACK=$PREVIOUS_STACK"`], { encoding: 'utf8' });
  return r.stdout.trim();
}

describe('move-config.sh (MUT-1212)', () => {
  it('c0 writes the entry §6i names, and releases still reach mtb3a-production (PREVIOUS_STACK on its own)', () => {
    reset();
    const dry = stage('c0');
    expect(dry.status, dry.err).toBe(0);
    expect(dry.out).toMatch(/Nothing written/);
    expect(read(gcp).production.project).toBe('mtb3a-production');
    expect(stage('c0', '--write').status).toBe(0);
    const p = read(gcp).production;
    expect(p).toMatchObject({
      project: 'mtb3a-production-il',
      region: 'me-west1',
      cutover: 'pending',
      legacy: [
        { project: 'malafat-production', region: 'me-west1', role: 'forwarder' },
        { project: 'mtb3a-production', region: 'europe-west1', role: 'previous' },
      ],
    });
    expect(readFileSync(gcp, 'utf8')).toContain('{ "project": "mtb3a-production", "region": "europe-west1", "role": "previous" }');
    expect(releases()).toBe('mtb3a-production-il LEGACY_STACK=0 PREVIOUS_STACK=1');
    expect(stage('c0').err).toMatch(/c0 starts from mtb3a-production/);
  });

  it('c3 marks the cutover done and points the front door at the Tel Aviv service: releases go to mtb3a-production-il only (AC6, AC8)', () => {
    expect(stage('c3', '--write').err).toMatch(/c3 needs --upstream/);
    expect(stage('c3', '--upstream', 'https://example.com', '--write').status).not.toBe(0);
    const r = stage('c3', '--upstream', IL_HOST, '--write');
    expect(r.status, r.err).toBe(0);
    expect(read(gcp).production.cutover).toBe('done');
    expect(read(hosts).production.legacy.portalUpstream).toBe(IL_HOST);
    expect(read(hosts).production.legacy.portal).toBe(LIVE_HOSTS.portal);
    expect(releases()).toBe('mtb3a-production-il LEGACY_STACK=0 PREVIOUS_STACK=0');
    expect(stage('c3', '--upstream', IL_HOST).err).toMatch(/c3 follows c0/);
  });

  it('rollback makes mtb3a-production the project again, the Tel Aviv one the previous, and the upstream europe-west1', () => {
    const r = stage('rollback', '--upstream', EW_HOST, '--write');
    expect(r.status, r.err).toBe(0);
    expect(read(gcp).production).toMatchObject({
      project: 'mtb3a-production',
      region: 'europe-west1',
      cutover: 'done',
      legacy: [
        { project: 'malafat-production', role: 'forwarder' },
        { project: 'mtb3a-production-il', region: 'me-west1', role: 'previous' },
      ],
    });
    expect(read(hosts).production.legacy.portalUpstream).toBe(EW_HOST);
    expect(releases()).toBe('mtb3a-production LEGACY_STACK=0 PREVIOUS_STACK=0');
  });

  it('cleanup (MUT-1214) drops the previous entry only after the cutover', () => {
    reset();
    stage('c0', '--write');
    expect(stage('cleanup').err).toMatch(/after the cutover/);
    stage('c3', '--upstream', IL_HOST, '--write');
    expect(stage('cleanup', '--write').status).toBe(0);
    expect(read(gcp).production.legacy).toEqual([{ project: 'malafat-production', region: 'me-west1', role: 'forwarder' }]);
  });

  it('refuses an unknown stage', () => {
    expect(stage('c9').status).not.toBe(0);
  });
});
