// @vitest-environment node
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';

/**
 * MUT-523: the Makefile takes each project's region from config/gcp.json (the old stack stays in me-west1 while the
 * new one is in europe-west1), and turns deploy.env's GCP_ACCOUNT / GCP_ADC_FILE into gcloud's and the client
 * libraries' own variables for its recipes only. Read through a throwaway makefile that includes the real one.
 */
const ROOT = resolve(process.cwd());
const dir = mkdtempSync(join(tmpdir(), 'makefile-gcp-'));
const probe = join(dir, 'probe.mk');
writeFileSync(probe, `include ${join(ROOT, 'Makefile')}\nprint-%: ; @echo "[$($*)]"\n`);
afterAll(() => rmSync(dir, { recursive: true, force: true }));

function value(name: string, ...vars: string[]) {
  const env: NodeJS.ProcessEnv = { ...process.env, HOME: '/home/op' };
  for (const key of ['GCP_REGION', 'GCP_ACCOUNT', 'GCP_ADC_FILE', 'CLOUDSDK_CORE_ACCOUNT', 'GOOGLE_APPLICATION_CREDENTIALS', 'LEGACY_STACK', 'PREVIOUS_STACK', 'GCP_PROJECT_ID']) delete env[key];
  const r = spawnSync('make', ['-s', '-f', probe, `print-${name}`, ...vars], { cwd: ROOT, encoding: 'utf8', env });
  return r.stdout.trim();
}

describe('Makefile GCP settings (MUT-523)', { timeout: 30_000 }, () => {
  it('the old project gets me-west1 and the new one europe-west1, from config/gcp.json', () => {
    expect(value('GCP_REGION', 'GCP_PROJECT_ID=malafat-production')).toBe('[me-west1]');
    expect(value('GCP_REGION', 'GCP_PROJECT_ID=mtb3a-production')).toBe('[europe-west1]');
  });

  it('an explicit GCP_REGION is passed on as it is (deploy.sh refuses it if it disagrees)', () => {
    expect(value('GCP_REGION', 'GCP_PROJECT_ID=mtb3a-production', 'GCP_REGION=me-west1')).toBe('[me-west1]');
  });

  it('maps GCP_ACCOUNT and GCP_ADC_FILE (a literal ~/ expanded) to CLOUDSDK_CORE_ACCOUNT and GOOGLE_APPLICATION_CREDENTIALS', () => {
    const vars = ['GCP_ACCOUNT=ops@example.com', 'GCP_ADC_FILE=~/.config/gcloud/adc-ops.json'];
    expect(value('CLOUDSDK_CORE_ACCOUNT', ...vars)).toBe('[ops@example.com]');
    expect(value('GOOGLE_APPLICATION_CREDENTIALS', ...vars)).toBe('[/home/op/.config/gcloud/adc-ops.json]');
  });

  it('sets neither when deploy.env names no account: the machine\'s defaults, as before', () => {
    // Empty on the command line, so an operator's own deploy.env in this checkout can't change the answer.
    expect(value('CLOUDSDK_CORE_ACCOUNT', 'GCP_ACCOUNT=', 'GCP_ADC_FILE=')).toBe('[]');
    expect(value('GOOGLE_APPLICATION_CREDENTIALS', 'GCP_ACCOUNT=', 'GCP_ADC_FILE=')).toBe('[]');
  });

  /**
   * MUT-1119 (ADR-433): config/gcp.json's legacy list. During the me-west1 move the live project is
   * mtb3a-production-il (me-west1) and the list names the forwarder and the previous project (the move's source).
   */
  describe('with the legacy list (MUT-1119)', () => {
    const fixture = (cutover: string) => {
      const file = join(dir, `gcp-${cutover}.json`);
      writeFileSync(file, JSON.stringify({
        production: {
          project: 'mtb3a-production-il',
          region: 'me-west1',
          cutover,
          legacy: [
            { project: 'malafat-production', region: 'me-west1', role: 'forwarder' },
            { project: 'mtb3a-production', region: 'europe-west1', role: 'previous' },
          ],
        },
      }));
      return `GCP_CONFIG_FILE=${file}`;
    };

    it('gives each project its own entry\'s region', () => {
      expect(value('GCP_REGION', fixture('done'), 'GCP_PROJECT_ID=mtb3a-production-il')).toBe('[me-west1]');
      expect(value('GCP_REGION', fixture('done'), 'GCP_PROJECT_ID=mtb3a-production')).toBe('[europe-west1]');
      expect(value('GCP_REGION', fixture('done'), 'GCP_PROJECT_ID=malafat-production')).toBe('[me-west1]');
    });

    it('while the move is pending acts on the previous project (PREVIOUS_STACK=1, previous.tfvars), not the forwarder', () => {
      expect(value('PREVIOUS_STACK', fixture('pending'))).toBe('[1]');
      expect(value('LEGACY_STACK', fixture('pending'))).toBe('[]');
      expect(value('TFVARS_FILE', fixture('pending'), 'GCP_PROJECT_ID=x')).toMatch(/\/(previous|production)\.tfvars\]$/);
    });

    it('either flag given turns the default off; after the cutover neither is set', () => {
      expect(value('PREVIOUS_STACK', fixture('pending'), 'LEGACY_STACK=0')).toBe('[]');
      expect(value('LEGACY_STACK', fixture('pending'), 'PREVIOUS_STACK=0')).toBe('[]');
      expect(value('TFVARS_FILE', fixture('pending'), 'PREVIOUS_STACK=0', 'GCP_PROJECT_ID=x')).toBe('[server/infrastructure/terraform/production.tfvars]');
      expect(value('PREVIOUS_STACK', fixture('done'))).toBe('[]');
      expect(value('LEGACY_STACK', fixture('done'))).toBe('[]');
    });

    it('MUT-487\'s shape (only a forwarder) still defaults to LEGACY_STACK=1 while pending', () => {
      const file = join(dir, 'gcp-487.json');
      writeFileSync(file, JSON.stringify({ production: { project: 'mtb3a-production', cutover: 'pending', legacy: [{ project: 'malafat-production', region: 'me-west1', role: 'forwarder' }] } }));
      expect(value('LEGACY_STACK', `GCP_CONFIG_FILE=${file}`)).toBe('[1]');
      expect(value('PREVIOUS_STACK', `GCP_CONFIG_FILE=${file}`)).toBe('[]');
    });
  });
});
