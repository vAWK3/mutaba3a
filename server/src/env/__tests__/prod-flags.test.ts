import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseEnv } from 'node:util';
import { describe, expect, it } from 'vitest';
import { loadConfig } from '../../config.js';
import { NEXT_RELEASE_FLAGS_FILE } from '../flag-layers.js';
import {
  discoverMappings,
  LOCAL_BACKED_MAPPINGS,
  LOCAL_STAND_INS,
  NO_LOCAL_FAKE,
  NOT_API_FLAGS,
  parseTfvarsBooleans,
  parseVariables,
  PORTAL_BUILD_FLAGS,
  productionFlags,
  renderEnvFile,
  REQUIRES,
} from '../prod-flags.js';
import { readTerraformInputs, SERVER_DIR, TERRAFORM_DIR } from '../prod-flags-files.js';

const VARIABLES_FIXTURE = `
variable "region" {
  type = string
}
variable "alpha_enabled" {
  description = "A"
  type        = bool
  default     = false
}
variable "beta" {
  type    = bool
  default = true
}
variable "gamma" {
  type    = bool
  default = false
}
variable "needs_alpha" {
  type    = bool
  default = false
}
`;

const MAIN_FIXTURE = `
  env = merge(
    var.alpha_enabled ? { ALPHA = "true" } : {},
    var.beta ? {} : { BETA = "false" },
    local.x && var.needs_alpha ? { NEEDS_ALPHA = "true" } : {},
  )
  dynamic "env" {
    for_each = var.gamma ? { GAMMA = "true" } : {}
  }
  RECEIPTS = var.rl ? "true" : "false"
  env {
    name  = "SCAN"
    value = var.scan ? "true" : "false"
  }
  SIGNUP = tostring(var.signup)
`;

describe('parseVariables and parseTfvarsBooleans', () => {
  it('reads each variable block with its type and default', () => {
    const variables = parseVariables(VARIABLES_FIXTURE);
    expect(variables.map((v) => [v.name, v.type, v.defaultValue])).toEqual([
      ['region', 'string', undefined],
      ['alpha_enabled', 'bool', 'false'],
      ['beta', 'bool', 'true'],
      ['gamma', 'bool', 'false'],
      ['needs_alpha', 'bool', 'false'],
    ]);
  });

  it('keeps only uncommented true/false lines, with trailing comments, and nothing else', () => {
    const text = ['project_id = "x"', 'alpha_enabled = true   # note', '# beta = true', 'gamma=false', 'db_pool_size = 5', 'mailer = "resend"'].join('\n');
    expect(parseTfvarsBooleans(text)).toEqual({ alpha_enabled: true, gamma: false });
  });
});

describe('discoverMappings', () => {
  it('finds each env mapping pattern the .tf files use', () => {
    expect(discoverMappings([MAIN_FIXTURE])).toEqual({
      alpha_enabled: 'ALPHA',
      beta: 'BETA',
      needs_alpha: 'NEEDS_ALPHA',
      gamma: 'GAMMA',
      rl: 'RECEIPTS',
      scan: 'SCAN',
      signup: 'SIGNUP',
    });
  });
});

describe('productionFlags', () => {
  const variablesTf = VARIABLES_FIXTURE;
  const tfSources = [MAIN_FIXTURE];

  it('takes tfvars over the variable default, and the default otherwise', () => {
    const { flags } = productionFlags({ variablesTf, tfSources, tfvarsBooleans: { alpha_enabled: true } });
    expect(flags).toMatchObject({ ALPHA: 'true', BETA: 'true', GAMMA: 'false' });
  });

  it('lists a boolean variable with no mapping and no NOT_API_FLAGS entry as unmapped', () => {
    const { unmapped } = productionFlags({ variablesTf: `${variablesTf}\nvariable "brand_new" {\n  type = bool\n  default = false\n}\n`, tfSources, tfvarsBooleans: {} });
    expect(unmapped).toEqual(['brand_new']);
  });

  it('turns a flag off when what it requires is off', () => {
    const on = productionFlags({ variablesTf: `${VARIABLES_FIXTURE}\nvariable "server_ocr_enabled" {\n  type = bool\n  default = false\n}\n`, tfSources, tfvarsBooleans: { bank_statements_enabled: true } });
    expect(on.flags.BANK_STATEMENTS).toBeUndefined(); // not in this fixture's variables
    const real = readTerraformInputs(TERRAFORM_DIR, join(TERRAFORM_DIR, 'production.tfvars.example'));
    const off = productionFlags({ variablesTf: real.variablesTf, tfSources: real.tfSources, tfvarsBooleans: { bank_statements_enabled: true, server_ocr_enabled: false } });
    expect(off.flags.BANK_STATEMENTS).toBe('false');
    const yes = productionFlags({ variablesTf: real.variablesTf, tfSources: real.tfSources, tfvarsBooleans: { bank_statements_enabled: true, server_ocr_enabled: true } });
    expect(yes.flags.BANK_STATEMENTS).toBe('true');
  });
});

describe('drift: every Terraform flag is mapped (MUT-1950)', () => {
  const inputs = readTerraformInputs(TERRAFORM_DIR, join(TERRAFORM_DIR, 'production.tfvars.example'));
  const production = productionFlags(inputs);
  const boolVariables = parseVariables(inputs.variablesTf).filter((v) => v.type === 'bool').map((v) => v.name);

  it('has no boolean variable in variables.tf without a mapping in server/src/env/prod-flags.ts', () => {
    expect(production.unmapped, `map these in prod-flags.ts (LOCAL_BACKED_MAPPINGS) or list them in NOT_API_FLAGS with a reason: ${production.unmapped.join(', ')}`).toEqual([]);
  });

  it('keeps no stale entries: every name in the tables is a boolean variable', () => {
    const names = [...Object.keys(NOT_API_FLAGS), ...Object.keys(LOCAL_BACKED_MAPPINGS), ...Object.keys(NO_LOCAL_FAKE), ...Object.keys(REQUIRES), ...Object.values(REQUIRES).flat()];
    expect(names.filter((name) => !boolVariables.includes(name))).toEqual([]);
  });

  it('maps every flag to a variable the API config reads', () => {
    const config = readFileSync(join(SERVER_DIR, 'src', 'config.ts'), 'utf8');
    const unknown = Object.values(production.mapping).filter((env) => !new RegExp(`^\\s+${env}:`, 'm').test(config));
    expect(unknown).toEqual([]);
  });

  it('lists in .env.next-release-flags only flags that are mapped', () => {
    const next = parseEnv(readFileSync(join(SERVER_DIR, NEXT_RELEASE_FLAGS_FILE), 'utf8'));
    const mapped = new Set(Object.values(production.mapping));
    expect(Object.keys(next).filter((name) => !mapped.has(name))).toEqual([]);
    expect(Object.values(next).every((v) => v === 'true' || v === 'false')).toBe(true);
  });
});

describe('the generated file', () => {
  const inputs = readTerraformInputs(TERRAFORM_DIR, join(TERRAFORM_DIR, 'production.tfvars.example'));
  const production = productionFlags(inputs);
  const text = renderEnvFile({ production, source: 'test' });
  const env = parseEnv(text);

  it('starts a valid API config on the local stand-ins', () => {
    const config = loadConfig({
      DATABASE_URL: 'postgresql://u:p@localhost:5432/db',
      MUTABA3A_ADMIN_TOKEN: 'x'.repeat(32),
      API_KEY_ENVIRONMENT: 'test',
      SESSION_TOKEN_PEPPER: 's'.repeat(32),
      ...env,
    });
    expect(config.MAILER).toBe('memory');
    expect(config.SENTRY_ENABLED).toBe('false');
  });

  it('never leaves telemetry on, and puts an external service on its fake rather than off', () => {
    expect(env.SENTRY_ENABLED).toBe('false');
    expect(env.POSTHOG_ENABLED).toBe('false');
    expect(env.MAILER).toBe('memory');
    for (const standIn of LOCAL_STAND_INS.filter((s) => s.when !== undefined && production.effective[s.when])) {
      for (const [name, value] of Object.entries(standIn.env)) expect(env[name]).toBe(value);
    }
  });

  it('mirrors the portal build flags from the same values', () => {
    for (const [apiFlag, viteFlag] of Object.entries(PORTAL_BUILD_FLAGS)) expect(env[viteFlag]).toBe(production.flags[apiFlag]);
  });

  it('carries only flag names and local stand-in values: no URL, key or token from production', () => {
    expect(text).not.toMatch(/https?:\/\/(?!localhost|127\.0\.0\.1)/);
    expect(text).not.toMatch(/BEGIN CERTIFICATE|sk_live|rk_live|@/);
  });
});
