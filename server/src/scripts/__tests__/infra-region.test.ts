import { readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * MUT-523 AC3: the old stack stays in me-west1 while the new one is in europe-west1, so neither Terraform stack may
 * name a region in its code: every location follows var.region, which has no default (a tfvars without `region` stops
 * at plan instead of quietly landing in a default), and config/gcp.json names each project's region for the scripts.
 * The tfvars examples are where a region is written down.
 */
const INFRA = resolve(process.cwd(), 'infrastructure');
const STACKS = ['terraform', 'frontdoor'];
const GCP_REGION = /\b(?:me|europe|us|asia|australia|northamerica|southamerica|africa)-[a-z]+\d+\b/;

const tfFiles = (stack: string) =>
  readdirSync(join(INFRA, stack))
    .filter((f) => f.endsWith('.tf'))
    .map((f) => join(INFRA, stack, f));

describe('no stack hardcodes a GCP region (MUT-523)', () => {
  it.each(STACKS)('%s: no .tf file names a GCP region', (stack) => {
    const hits = tfFiles(stack).flatMap((file) =>
      readFileSync(file, 'utf8')
        .split('\n')
        .flatMap((line, i) => (GCP_REGION.test(line) ? [`${file.slice(INFRA.length + 1)}:${i + 1}: ${line.trim()}`] : [])),
    );
    expect(hits).toEqual([]);
  });

  it.each(STACKS)('%s: var.region has no default', (stack) => {
    const vars = readFileSync(join(INFRA, stack, 'variables.tf'), 'utf8');
    const block = /variable "region" \{[\s\S]*?\n\}/.exec(vars)?.[0] ?? '';
    expect(block).not.toBe('');
    expect(block).not.toMatch(/default\s*=/);
  });

  it('the new project\'s tfvars example is in europe-west1 on Barmajiyat Ltd\'s GBP billing account; the old one stays in me-west1', () => {
    const production = readFileSync(join(INFRA, 'terraform/production.tfvars.example'), 'utf8');
    expect(production).toMatch(/^region\s+= "europe-west1"$/m);
    expect(production).toMatch(/^billing_account_id\s+= "01E433-999491-75ECBD"$/m);
    expect(production).toMatch(/^budget_amount\s+= 25$/m);
    expect(production).toMatch(/^budget_currency\s+= "GBP"$/m);
    expect(readFileSync(join(INFRA, 'terraform/legacy.tfvars.example'), 'utf8')).toMatch(/^region\s+= "me-west1"$/m);
    expect(readFileSync(join(INFRA, 'frontdoor/production.tfvars.example'), 'utf8')).toMatch(/^region\s+= "europe-west1"$/m);
  });

  /**
   * MUT-1119 (ADR-433, option A): the Tel Aviv stack, mtb3a-production-il in me-west1, from the same .tf files. The
   * example's values are the ones tests/region_me_west1.tftest.hcl plans with (kept in step here).
   */
  it('MUT-1119: the Tel Aviv stack\'s tfvars example is mtb3a-production-il in me-west1, db-f1-micro ZONAL, closed, with a new signing key and no chain', () => {
    const il = readFileSync(join(INFRA, 'terraform/production-il.tfvars.example'), 'utf8');
    const tftest = readFileSync(join(INFRA, 'terraform/tests/region_me_west1.tftest.hcl'), 'utf8');
    const lines: Array<[string, string]> = [
      ['project_id', '"mtb3a-production-il"'],
      ['region', '"me-west1"'],
      ['db_tier', '"db-f1-micro"'],
      ['db_availability', '"ZONAL"'],
      ['billing_account_id', '"01E433-999491-75ECBD"'],
      ['budget_amount', '25'],
      ['budget_currency', '"GBP"'],
      ['scheduler_paused', 'true'],
      ['api_public', 'false'],
      ['live_label', 'false'],
      ['issuing_signing_key', 'true'],
      ['sentry_state_bucket', '"mtb3a-production-il-terraform-state"'],
    ];
    for (const [key, value] of lines) {
      const line = new RegExp(`^\\s*${key}\\s+= ${value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'm');
      expect(il, key).toMatch(line);
      expect(tftest, key).toMatch(line);
    }
    expect(il).not.toMatch(/^\s*issuing_signing_cert_chain\s*=/m);
    expect(readFileSync(join(INFRA, 'terraform/previous.tfvars.example'), 'utf8')).toMatch(/^region\s+= "europe-west1"$/m);
  });

  it('MUT-1119: no Cloud Run domain mapping in either stack (me-west1 has none; the Cloudflare front door proxies to run.app)', () => {
    for (const stack of STACKS) {
      for (const file of tfFiles(stack)) expect(readFileSync(file, 'utf8'), file).not.toMatch(/google_cloud_run(_v2)?_domain_mapping/);
    }
  });

  it('MUT-1119 (ADR-433 decision 4): the stack configures no Vertex AI resource, so no request-response logging; receipt AI stays on `eu`', () => {
    for (const stack of STACKS) {
      for (const file of tfFiles(stack)) expect(readFileSync(file, 'utf8'), file).not.toMatch(/resource\s+"google_vertex_ai_/);
    }
    const ai = readFileSync(join(INFRA, 'terraform/receipt_ai.tf'), 'utf8');
    expect(ai).toMatch(/^\s*ai_location = "eu"$/m);
    expect(ai).toContain('ADR-433 decision 4');
  });
});
