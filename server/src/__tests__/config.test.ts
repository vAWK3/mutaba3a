import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { collectionsConfig, ConfigError, loadConfig as loadConfigRaw, readOidcAudience, registrationNumberWarning } from '../config.js';
import { UNOWNED_DOMAINS } from '../email/ports.js';
import { ACCOUNTANT_INVITE_POLICY } from '../accountants/grants.js';
import { OWNER_INVITE_POLICY } from '../co-owner-invites.js';
import { FIRM_INVITE_POLICY } from '../firm.js';
import { PERIOD_DOWNLOAD_POLICY } from '../period-pack/index.js';

const base = {
  DATABASE_URL: 'postgresql://u:p@localhost:5432/db',
  MUTABA3A_ADMIN_TOKEN: 'x'.repeat(32),
  API_KEY_ENVIRONMENT: 'test',
  SESSION_TOKEN_PEPPER: 's'.repeat(32),
  // MUT-710: production and staging refuse to start without it; set here so the other production cases load.
  TWO_FACTOR_SEAL_KEY: 't'.repeat(32),
  // MUT-872: production and staging refuse to start without the shared rate-limit store; set here so the other production cases load.
  UPSTASH_REDIS_REST_URL: 'https://example-123.upstash.io',
  UPSTASH_REDIS_REST_TOKEN: 'test-token',
};

// MUT-2243: production and staging refuse to start without PORTAL_ORIGIN; the other production cases get one here.
// The cases that test the rule itself call loadConfigRaw.
const loadConfig: typeof loadConfigRaw = (env = process.env, ...rest) =>
  loadConfigRaw((env.NODE_ENV === 'production' || env.NODE_ENV === 'staging') && !env.PORTAL_ORIGIN ? { ...env, PORTAL_ORIGIN: 'https://app.deployed.example' } : env, ...rest);

describe('loadConfig — argon2 parameters (MUT-37)', () => {
  it('defaults to OWASP argon2id profile 1', () => {
    const config = loadConfig(base);
    expect(config.ARGON2_MEMORY_KIB).toBe(19456);
    expect(config.ARGON2_TIME_COST).toBe(2);
    expect(config.ARGON2_PARALLELISM).toBe(1);
  });

  it('accepts values above the minimums', () => {
    const config = loadConfig({ ...base, ARGON2_MEMORY_KIB: '65536', ARGON2_TIME_COST: '3', ARGON2_PARALLELISM: '2' });
    expect(config).toMatchObject({ ARGON2_MEMORY_KIB: 65536, ARGON2_TIME_COST: 3, ARGON2_PARALLELISM: 2 });
  });

  it.each([
    ['ARGON2_MEMORY_KIB', '19455'],
    ['ARGON2_TIME_COST', '1'],
    ['ARGON2_PARALLELISM', '0'],
  ])('refuses %s=%s at boot, naming the variable', (name, value) => {
    expect(() => loadConfig({ ...base, [name]: value })).toThrow(ConfigError);
    expect(() => loadConfig({ ...base, [name]: value })).toThrow(name);
  });
});

describe('loadConfig — sessions (MUT-38)', () => {
  it('requires a session pepper of at least 32 characters', () => {
    const { SESSION_TOKEN_PEPPER: _omit, ...withoutPepper } = base;
    void _omit;
    expect(() => loadConfig(withoutPepper)).toThrow('SESSION_TOKEN_PEPPER');
    expect(() => loadConfig({ ...base, SESSION_TOKEN_PEPPER: 'short' })).toThrow('SESSION_TOKEN_PEPPER');
  });

  it('defaults idle to 120 minutes, absolute to 12 hours, one trusted proxy hop, no portal origin', () => {
    const config = loadConfig(base);
    expect(config).toMatchObject({ SESSION_IDLE_MINUTES: 120, SESSION_ABSOLUTE_HOURS: 12, TRUSTED_PROXY_HOPS: 1 });
    expect(config.PORTAL_ORIGIN).toBeUndefined();
  });

  it.each([
    ['SESSION_IDLE_MINUTES', '4'],
    ['SESSION_IDLE_MINUTES', '1441'],
    ['SESSION_ABSOLUTE_HOURS', '0'],
    ['SESSION_ABSOLUTE_HOURS', '169'],
    ['TRUSTED_PROXY_HOPS', '6'],
    ['PORTAL_ORIGIN', 'not a url'],
  ])('refuses %s=%s', (name, value) => {
    expect(() => loadConfig({ ...base, [name]: value })).toThrow(name);
  });

  it('accepts a portal origin', () => {
    expect(loadConfig({ ...base, PORTAL_ORIGIN: 'https://portal.example.com' }).PORTAL_ORIGIN).toBe('https://portal.example.com');
  });
});

describe('loadConfig: the billing details deadline (MUT-2743)', () => {
  it('needs core issuing on, which opens the form that ends it', () => {
    expect(() => loadConfig({ ...base, BILLING_DETAILS_DUE: '2027-02-01' })).toThrow('BILLING_DETAILS_DUE');
    expect(loadConfig({ ...base, BILLING_DETAILS_DUE: '2027-02-01', CORE_INVOICING: 'true' })).toMatchObject({ CORE_INVOICING: true });
    expect(loadConfig(base).BILLING_DETAILS_DUE).toBeNull();
  });
});

describe('loadConfig — placeholder secrets (MUT-472, ADR-211)', () => {
  const PLACEHOLDER = 'replace-with-32-plus-random-characters-from-secret-manager';

  it.each(['MUTABA3A_ADMIN_TOKEN', 'SESSION_TOKEN_PEPPER', 'FRONT_DOOR_TOKEN', 'FORWARDER_TOKEN', 'MUTABA3A_JOB_TOKEN', 'OAUTH_DERIVE_KEY'])(
    'refuses the .env.example placeholder as %s, naming the variable',
    (name) => {
      const env = { ...base, PORTAL_ORIGIN: 'https://portal.example.com', [name]: PLACEHOLDER };
      expect(() => loadConfig(env)).toThrow(ConfigError);
      expect(() => loadConfig(env)).toThrow(`${name}: ${name} is the placeholder from server/.env.example`);
    },
  );

  it('refuses the admin token exactly as server/.env.example ships it', () => {
    const example = readFileSync(resolve(process.cwd(), '.env.example'), 'utf8');
    const shipped = /^MUTABA3A_ADMIN_TOKEN=(.+)$/m.exec(example)?.[1];
    expect(shipped).toBeDefined();
    expect(() => loadConfig({ ...base, MUTABA3A_ADMIN_TOKEN: shipped })).toThrow(/MUTABA3A_ADMIN_TOKEN is the placeholder/);
  });

  it('matches the prefix in any case', () => {
    expect(() => loadConfig({ ...base, SESSION_TOKEN_PEPPER: PLACEHOLDER.toUpperCase() })).toThrow(/SESSION_TOKEN_PEPPER is the placeholder/);
  });

  it('accepts a real secret, even one with the words later on', () => {
    const token = `${'a'.repeat(32)}-replace-with-`;
    expect(loadConfig({ ...base, MUTABA3A_ADMIN_TOKEN: token }).MUTABA3A_ADMIN_TOKEN).toBe(token);
  });
});

describe('loadConfig — custom-domain front door (MUT-326)', () => {
  const door = { PORTAL_ORIGIN: 'https://app.placeholder.example', FRONT_DOOR_TOKEN: 't'.repeat(48) };

  it('has no front door and no redirect by default', () => {
    const config = loadConfig(base);
    expect(config.FRONT_DOOR_TOKEN).toBeUndefined();
    expect(config.PORTAL_LEGACY_REDIRECT).toBe(false);
  });

  it('accepts a token with the portal origin it serves', () => {
    expect(loadConfig({ ...base, ...door }).FRONT_DOOR_TOKEN).toBe(door.FRONT_DOOR_TOKEN);
  });

  it('refuses a short token', () => {
    expect(() => loadConfig({ ...base, ...door, FRONT_DOOR_TOKEN: 'short' })).toThrow(/FRONT_DOOR_TOKEN/);
  });

  it('refuses a token without PORTAL_ORIGIN', () => {
    expect(() => loadConfig({ ...base, FRONT_DOOR_TOKEN: door.FRONT_DOOR_TOKEN })).toThrow(/needs PORTAL_ORIGIN/);
  });

  it('reads PORTAL_LEGACY_REDIRECT="false" as off (z.coerce.boolean would read it as on)', () => {
    expect(loadConfig({ ...base, ...door, PORTAL_LEGACY_REDIRECT: 'false' }).PORTAL_LEGACY_REDIRECT).toBe(false);
    expect(loadConfig({ ...base, ...door, PORTAL_LEGACY_REDIRECT: 'true' }).PORTAL_LEGACY_REDIRECT).toBe(true);
  });

  it.each(['1', 'yes', 'TRUE', ''])('refuses PORTAL_LEGACY_REDIRECT=%j', (value) => {
    expect(() => loadConfig({ ...base, ...door, PORTAL_LEGACY_REDIRECT: value })).toThrow(/PORTAL_LEGACY_REDIRECT/);
  });

  it('refuses the redirect without the front door', () => {
    expect(() => loadConfig({ ...base, PORTAL_LEGACY_REDIRECT: 'true' })).toThrow(/needs FRONT_DOOR_TOKEN/);
  });
});

describe('loadConfig — passkeys (MUT-115 D2)', () => {
  it('has no passkeys by default', () => {
    expect(loadConfig(base).WEBAUTHN_RP_ID).toBeUndefined();
  });

  it('accepts the apex with the portal on a subdomain', () => {
    expect(loadConfig({ ...base, WEBAUTHN_RP_ID: 'placeholder.example', PORTAL_ORIGIN: 'https://app.placeholder.example' }).WEBAUTHN_RP_ID).toBe('placeholder.example');
  });

  it('refuses a portal origin outside the RP ID, and origins without an RP ID', () => {
    expect(() => loadConfig({ ...base, WEBAUTHN_RP_ID: 'placeholder.example', PORTAL_ORIGIN: 'https://service.a.run.example' })).toThrow(ConfigError);
    expect(() => loadConfig({ ...base, WEBAUTHN_ORIGINS: 'http://localhost:5173' })).toThrow(/needs WEBAUTHN_RP_ID/);
  });

  it('takes an explicit localhost list for local QA', () => {
    expect(loadConfig({ ...base, WEBAUTHN_RP_ID: 'localhost', WEBAUTHN_ORIGINS: 'http://localhost:8791,https://localhost' }).WEBAUTHN_ORIGINS).toBe('http://localhost:8791,https://localhost');
  });
});

describe('loadConfig — receipts library switch (MUT-389)', () => {
  it('enforces the lapse gate unless BILLING_GATE is exactly "false" (MUT-361 D7 kill switch)', () => {
    expect(loadConfig(base).BILLING_GATE).toBe(true);
    expect(loadConfig({ ...base, BILLING_GATE: 'true' }).BILLING_GATE).toBe(true);
    expect(loadConfig({ ...base, BILLING_GATE: 'false' }).BILLING_GATE).toBe(false);
  });

  it('is on by default (MUT-659); only "false" turns it off (z.coerce.boolean would read "false" as on)', () => {
    expect(loadConfig(base).RECEIPTS_LIBRARY).toBe(true);
    expect(loadConfig({ ...base, RECEIPTS_LIBRARY: 'false' }).RECEIPTS_LIBRARY).toBe(false);
    expect(loadConfig({ ...base, RECEIPTS_LIBRARY: 'true' }).RECEIPTS_LIBRARY).toBe(true);
  });

  it.each(['1', 'yes', 'TRUE', ''])('refuses RECEIPTS_LIBRARY=%j', (value) => {
    expect(() => loadConfig({ ...base, RECEIPTS_LIBRARY: value })).toThrow(/RECEIPTS_LIBRARY/);
  });
});

describe('loadConfig — the server reads receipts (MUT-441)', () => {
  const queue = 'projects/p/locations/me-west1/queues/receipt-reads';
  const deployed = { ...base, NODE_ENV: 'production', SERVER_OCR: 'true', OCR_URL: 'https://receipt-ocr.example.run.app', READ_QUEUE: queue, API_ORIGIN: 'https://api.example.test', READ_INVOKER_SA: 'reads@p.iam.gserviceaccount.com' };

  it('is off by default, and only "true" turns it on', () => {
    expect(loadConfig(base).SERVER_OCR).toBe(false);
    expect(() => loadConfig({ ...base, SERVER_OCR: 'yes' })).toThrow(/SERVER_OCR/);
  });

  it('needs OCR_URL, https or a local http sidecar', () => {
    expect(() => loadConfig({ ...base, SERVER_OCR: 'true' })).toThrow(/OCR_URL/);
    expect(loadConfig({ ...base, SERVER_OCR: 'true', OCR_URL: 'http://localhost:8790' }).OCR_URL).toBe('http://localhost:8790');
    expect(() => loadConfig({ ...base, SERVER_OCR: 'true', OCR_URL: 'http://ocr.example.test' })).toThrow(/OCR_URL/);
  });

  it('AGENT_REVIEWS (MUT-1391): off by default; on needs BANK_STATEMENTS', () => {
    const statements = { ...base, SERVER_OCR: 'true', OCR_URL: 'http://localhost:8790', BANK_STATEMENTS: 'true' };
    expect(loadConfig(statements).AGENT_REVIEWS).toBe(false);
    expect(() => loadConfig({ ...base, AGENT_REVIEWS: 'true' })).toThrow(/BANK_STATEMENTS/);
    expect(loadConfig({ ...statements, AGENT_REVIEWS: 'true' }).AGENT_REVIEWS).toBe(true);
  });
  it('INVOICE_COPIES (MUT-1297): off by default; on needs INVOICE_INBOX', () => {
    const inbox = { ...base, SERVER_OCR: 'true', OCR_URL: 'http://localhost:8790', INVOICE_INBOX: 'true' };
    expect(loadConfig(base).INVOICE_COPIES).toBe(false);
    expect(() => loadConfig({ ...base, INVOICE_COPIES: 'yes' })).toThrow(/INVOICE_COPIES/);
    expect(() => loadConfig({ ...base, INVOICE_COPIES: 'true' })).toThrow(/INVOICE_COPIES/);
    expect(loadConfig({ ...inbox, INVOICE_COPIES: 'true' }).INVOICE_COPIES).toBe(true);
  });

  it('a deployed service reads through Cloud Tasks only: READ_QUEUE, with API_ORIGIN and READ_INVOKER_SA', () => {
    expect(loadConfig(deployed).READ_QUEUE).toBe(queue);
    expect(() => loadConfig({ ...deployed, READ_QUEUE: undefined })).toThrow(/READ_QUEUE/);
    expect(() => loadConfig({ ...deployed, API_ORIGIN: undefined })).toThrow(/API_ORIGIN/);
    expect(() => loadConfig({ ...deployed, READ_INVOKER_SA: undefined })).toThrow(/READ_INVOKER_SA/);
    expect(() => loadConfig({ ...deployed, READ_QUEUE: 'receipt-reads' })).toThrow(/READ_QUEUE/);
  });

  it('TWO_FACTOR_SEAL_KEY_PREVIOUS (MUT-838): optional earlier keys, each a real secret, never the current one', () => {
    expect(loadConfig({ ...base }).TWO_FACTOR_SEAL_KEY_PREVIOUS).toBeUndefined();
    expect(loadConfig({ ...base, TWO_FACTOR_SEAL_KEY_PREVIOUS: `${'o'.repeat(32)},${'p'.repeat(32)}` }).TWO_FACTOR_SEAL_KEY_PREVIOUS).toBe(`${'o'.repeat(32)},${'p'.repeat(32)}`);
    expect(() => loadConfig({ ...base, TWO_FACTOR_SEAL_KEY_PREVIOUS: 'short' })).toThrow('TWO_FACTOR_SEAL_KEY_PREVIOUS');
    expect(() => loadConfig({ ...base, TWO_FACTOR_SEAL_KEY_PREVIOUS: 't'.repeat(32) })).toThrow('TWO_FACTOR_SEAL_KEY_PREVIOUS');
  });

  it('UPSTASH_REDIS_REST_* (MUT-872): both or neither, https only, required on production and staging', () => {
    const without = { ...base, UPSTASH_REDIS_REST_URL: undefined, UPSTASH_REDIS_REST_TOKEN: undefined };
    for (const env of ['production', 'staging']) expect(() => loadConfig({ ...without, NODE_ENV: env }), env).toThrow('UPSTASH_REDIS_REST_URL');
    expect(loadConfig({ ...without, NODE_ENV: 'development' }).UPSTASH_REDIS_REST_URL).toBeUndefined();
    expect(loadConfig({ ...without, NODE_ENV: 'test' }).UPSTASH_REDIS_REST_TOKEN).toBeUndefined();
    expect(loadConfig({ ...base, NODE_ENV: 'production' }).UPSTASH_REDIS_REST_URL).toBe('https://example-123.upstash.io');
    expect(() => loadConfig({ ...without, UPSTASH_REDIS_REST_URL: 'https://example-123.upstash.io' })).toThrow('UPSTASH_REDIS_REST_TOKEN');
    expect(() => loadConfig({ ...without, UPSTASH_REDIS_REST_TOKEN: 'x' })).toThrow('UPSTASH_REDIS_REST_URL');
    expect(() => loadConfig({ ...base, UPSTASH_REDIS_REST_URL: 'http://example.upstash.io' })).toThrow('UPSTASH_REDIS_REST_URL');
  });

  it('TWO_FACTOR_SEAL_KEY (MUT-710 D4): required on production and staging, optional elsewhere', () => {
    const without = { ...base, TWO_FACTOR_SEAL_KEY: undefined };
    for (const env of ['production', 'staging']) expect(() => loadConfig({ ...without, NODE_ENV: env }), env).toThrow('TWO_FACTOR_SEAL_KEY');
    expect(loadConfig({ ...without, NODE_ENV: 'development' }).TWO_FACTOR_SEAL_KEY).toBeUndefined();
    expect(loadConfig({ ...base, NODE_ENV: 'production' }).TWO_FACTOR_SEAL_KEY).toBe('t'.repeat(32));
  });

  it('TWO_FACTOR_ISSUING_GATE_ENABLED (MUT-710 D10): off unless exactly "true", production included', () => {
    expect(loadConfig(base).TWO_FACTOR_ISSUING_GATE_ENABLED).toBe(false);
    expect(loadConfig({ ...base, NODE_ENV: 'production' }).TWO_FACTOR_ISSUING_GATE_ENABLED).toBe(false);
    expect(loadConfig({ ...base, TWO_FACTOR_ISSUING_GATE_ENABLED: 'true' }).TWO_FACTOR_ISSUING_GATE_ENABLED).toBe(true);
    expect(loadConfig({ ...base, TWO_FACTOR_ISSUING_GATE_ENABLED: 'false' }).TWO_FACTOR_ISSUING_GATE_ENABLED).toBe(false);
  });

  it('INVOICING_FOR_ALL (MUT-736): off unless exactly "true", production included', () => {
    expect(loadConfig(base).INVOICING_FOR_ALL).toBe(false);
    expect(loadConfig({ ...base, NODE_ENV: 'production' }).INVOICING_FOR_ALL).toBe(false);
    expect(loadConfig({ ...base, INVOICING_FOR_ALL: 'true' }).INVOICING_FOR_ALL).toBe(true);
    expect(loadConfig({ ...base, INVOICING_FOR_ALL: 'false' }).INVOICING_FOR_ALL).toBe(false);
    expect(() => loadConfig({ ...base, INVOICING_FOR_ALL: 'yes' })).toThrow(/INVOICING_FOR_ALL/);
  });

  it('BILLING_TAX_JURISDICTIONS (MUT-2740): none by default, production included; junk or a country with no layer refuses the boot', () => {
    expect(loadConfig(base).BILLING_TAX_JURISDICTIONS).toEqual([]);
    expect(loadConfig({ ...base, NODE_ENV: 'production' }).BILLING_TAX_JURISDICTIONS).toEqual([]);
    expect(loadConfig({ ...base, BILLING_TAX_JURISDICTIONS: '' }).BILLING_TAX_JURISDICTIONS).toEqual([]);
    expect(loadConfig({ ...base, BILLING_TAX_JURISDICTIONS: 'il' }).BILLING_TAX_JURISDICTIONS).toEqual(['IL']);
    expect(() => loadConfig({ ...base, BILLING_TAX_JURISDICTIONS: 'ISR' })).toThrow(/BILLING_TAX_JURISDICTIONS.*two-letter/);
    expect(() => loadConfig({ ...base, BILLING_TAX_JURISDICTIONS: 'IL,JO' })).toThrow(/BILLING_TAX_JURISDICTIONS.*no billing tax layer for JO/);
  });

  it('INVOICING_JURISDICTIONS (MUT-740): Israel by default; a comma list of ISO codes; junk refuses the boot', () => {
    expect(loadConfig(base).INVOICING_JURISDICTIONS).toEqual(['IL']);
    expect(loadConfig({ ...base, NODE_ENV: 'production' }).INVOICING_JURISDICTIONS).toEqual(['IL']);
    expect(loadConfig({ ...base, INVOICING_JURISDICTIONS: 'il, sa' }).INVOICING_JURISDICTIONS).toEqual(['IL', 'SA']);
    expect(() => loadConfig({ ...base, INVOICING_JURISDICTIONS: 'ISR' })).toThrow(/INVOICING_JURISDICTIONS/);
    expect(() => loadConfig({ ...base, INVOICING_JURISDICTIONS: '' })).toThrow(/INVOICING_JURISDICTIONS/);
  });

  it('STARTER_PLAN (MUT-731): off unless exactly "true", production included', () => {
    expect(loadConfig(base).STARTER_PLAN).toBe(false);
    expect(loadConfig({ ...base, NODE_ENV: 'production' }).STARTER_PLAN).toBe(false);
    expect(loadConfig({ ...base, STARTER_PLAN: 'true' }).STARTER_PLAN).toBe(true);
    expect(() => loadConfig({ ...base, STARTER_PLAN: 'yes' })).toThrow(/STARTER_PLAN/);
  });

  it('PAID_HARD_CAPS (MUT-733): off unless exactly "true"', () => {
    expect(loadConfig(base).PAID_HARD_CAPS).toBe(false);
    expect(loadConfig({ ...base, PAID_HARD_CAPS: 'true' }).PAID_HARD_CAPS).toBe(true);
    expect(() => loadConfig({ ...base, PAID_HARD_CAPS: 'yes' })).toThrow(/PAID_HARD_CAPS/);
  });

  it('PAID_BUSINESS_CAPS (MUT-734): off unless exactly "true"', () => {
    expect(loadConfig(base).PAID_BUSINESS_CAPS).toBe(false);
    expect(loadConfig({ ...base, PAID_BUSINESS_CAPS: 'true' }).PAID_BUSINESS_CAPS).toBe(true);
    expect(() => loadConfig({ ...base, PAID_BUSINESS_CAPS: 'yes' })).toThrow(/PAID_BUSINESS_CAPS/);
  });

  it('DEVICE_SIGNUP (MUT-1044): off unless exactly "true"; refused without SELF_SIGNUP_ENABLED and OPEN_SIGNUP', () => {
    expect(loadConfig(base).DEVICE_SIGNUP).toBe(false);
    expect(() => loadConfig({ ...base, DEVICE_SIGNUP: 'yes' })).toThrow(/DEVICE_SIGNUP/);
    expect(() => loadConfig({ ...base, DEVICE_SIGNUP: 'true' })).toThrow(/DEVICE_SIGNUP: needs SELF_SIGNUP_ENABLED and OPEN_SIGNUP/);
    expect(() => loadConfig({ ...base, DEVICE_SIGNUP: 'true', OPEN_SIGNUP: 'true', STARTER_PLAN: 'true' })).toThrow(/DEVICE_SIGNUP/);
    expect(() => loadConfig({ ...base, DEVICE_SIGNUP: 'true', SELF_SIGNUP_ENABLED: 'true', MAILER: 'log' })).toThrow(/DEVICE_SIGNUP/);
    expect(loadConfig({ ...base, DEVICE_SIGNUP: 'true', SELF_SIGNUP_ENABLED: 'true', MAILER: 'log', OPEN_SIGNUP: 'true', STARTER_PLAN: 'true' }).DEVICE_SIGNUP).toBe(true);
  });

  it('DEVICE_SIGNUP_CAPTCHA (MUT-1045): off unless exactly "true"; refused without DEVICE_SIGNUP or an explicit TURNSTILE_SECRET', () => {
    const deviceSignup = { ...base, DEVICE_SIGNUP: 'true', SELF_SIGNUP_ENABLED: 'true', MAILER: 'log', OPEN_SIGNUP: 'true', STARTER_PLAN: 'true' };
    expect(loadConfig(base).DEVICE_SIGNUP_CAPTCHA).toBe(false);
    expect(loadConfig(deviceSignup).DEVICE_SIGNUP_CAPTCHA).toBe(false);
    expect(() => loadConfig({ ...deviceSignup, DEVICE_SIGNUP_CAPTCHA: 'yes', TURNSTILE_SECRET: '1x0000000000000000000000000000000AA' })).toThrow(/DEVICE_SIGNUP_CAPTCHA/);
    // Without the phone's create ask there is nothing to check.
    expect(() => loadConfig({ ...base, DEVICE_SIGNUP_CAPTCHA: 'true', TURNSTILE_SECRET: '1x0000000000000000000000000000000AA' })).toThrow(/DEVICE_SIGNUP_CAPTCHA: needs DEVICE_SIGNUP/);
    // Outside production an unset secret would fall back to the always-pass one: the switch needs it named.
    expect(() => loadConfig({ ...deviceSignup, DEVICE_SIGNUP_CAPTCHA: 'true' })).toThrow(/DEVICE_SIGNUP_CAPTCHA: needs TURNSTILE_SECRET/);
    // QA names a test secret on purpose (the always-pass or the always-fail one).
    expect(loadConfig({ ...deviceSignup, DEVICE_SIGNUP_CAPTCHA: 'true', TURNSTILE_SECRET: '1x0000000000000000000000000000000AA' }).DEVICE_SIGNUP_CAPTCHA).toBe(true);
    expect(loadConfig({ ...deviceSignup, DEVICE_SIGNUP_CAPTCHA: 'true', TURNSTILE_SECRET: '2x0000000000000000000000000000000AA' }).TURNSTILE_SECRET).toBe('2x0000000000000000000000000000000AA');
  });

  it('OPEN_SIGNUP (MUT-737): off unless exactly "true"; refused without STARTER_PLAN', () => {
    expect(loadConfig(base).OPEN_SIGNUP).toBe(false);
    expect(loadConfig({ ...base, OPEN_SIGNUP: 'true', STARTER_PLAN: 'true' }).OPEN_SIGNUP).toBe(true);
    expect(() => loadConfig({ ...base, OPEN_SIGNUP: 'yes', STARTER_PLAN: 'true' })).toThrow(/OPEN_SIGNUP/);
    expect(() => loadConfig({ ...base, OPEN_SIGNUP: 'true' })).toThrow(/OPEN_SIGNUP: needs STARTER_PLAN/);
  });

  it('QA_READ_DELAY_MS: a local QA delay before an in-process read, refused in production and staging', () => {
    expect(loadConfig(base).QA_READ_DELAY_MS).toBeUndefined();
    expect(loadConfig({ ...base, QA_READ_DELAY_MS: '5000' }).QA_READ_DELAY_MS).toBe(5000);
    expect(() => loadConfig({ ...base, QA_READ_DELAY_MS: '-1' })).toThrow(/QA_READ_DELAY_MS/);
    expect(() => loadConfig({ ...base, QA_READ_DELAY_MS: '60001' })).toThrow(/QA_READ_DELAY_MS/);
    expect(() => loadConfig({ ...deployed, QA_READ_DELAY_MS: '5000' })).toThrow(/QA_READ_DELAY_MS/);
    expect(() => loadConfig({ ...deployed, NODE_ENV: 'staging', QA_READ_DELAY_MS: '5000' })).toThrow(/QA_READ_DELAY_MS/);
  });

  it('MALAFAT_ORIGIN_TEMPLATE (MUT-595): {slug} required; the QA stub’s plain http only off production and staging', () => {
    expect(loadConfig(base).MALAFAT_ORIGIN_TEMPLATE).toBe('https://{slug}.malafat.app');
    expect(loadConfig({ ...base, MALAFAT_ORIGIN_TEMPLATE: 'http://{slug}.lvh.me:3939' }).MALAFAT_ORIGIN_TEMPLATE).toBe('http://{slug}.lvh.me:3939');
    expect(() => loadConfig({ ...base, MALAFAT_ORIGIN_TEMPLATE: 'https://malafat.app' })).toThrow(/MALAFAT_ORIGIN_TEMPLATE/);
    expect(() => loadConfig({ ...deployed, MALAFAT_ORIGIN_TEMPLATE: 'http://{slug}.lvh.me:3939' })).toThrow(/MALAFAT_ORIGIN_TEMPLATE/);
    expect(() => loadConfig({ ...deployed, NODE_ENV: 'staging', MALAFAT_ORIGIN_TEMPLATE: 'http://{slug}.lvh.me:3939' })).toThrow(/MALAFAT_ORIGIN_TEMPLATE/);
  });

  it('OAUTH_CLIENT_LOCAL_HTTP (MUT-596): off by default; the QA stub\'s http keys only off production and staging', () => {
    expect(loadConfig(base).OAUTH_CLIENT_LOCAL_HTTP).toBe(false);
    expect(loadConfig({ ...base, OAUTH_CLIENT_LOCAL_HTTP: 'true' }).OAUTH_CLIENT_LOCAL_HTTP).toBe(true);
    expect(() => loadConfig({ ...deployed, OAUTH_CLIENT_LOCAL_HTTP: 'true' })).toThrow(/OAUTH_CLIENT_LOCAL_HTTP/);
    expect(() => loadConfig({ ...deployed, NODE_ENV: 'staging', OAUTH_CLIENT_LOCAL_HTTP: 'true' })).toThrow(/OAUTH_CLIENT_LOCAL_HTTP/);
  });

  it('the read job\'s audience defaults to API_ORIGIN', () => {
    expect(readOidcAudience(loadConfig(deployed))).toBe('https://api.example.test');
    expect(readOidcAudience(loadConfig({ ...deployed, READ_OIDC_AUDIENCE: 'https://other.example.test' }))).toBe('https://other.example.test');
  });
});

describe('loadConfig — device sessions (MUT-64)', () => {
  it('defaults idle to 30 days, absolute to 180 days', () => {
    const config = loadConfig(base);
    expect(config).toMatchObject({ DEVICE_SESSION_IDLE_DAYS: 30, DEVICE_SESSION_ABSOLUTE_DAYS: 180 });
  });

  it.each([
    ['DEVICE_SESSION_IDLE_DAYS', '0'],
    ['DEVICE_SESSION_IDLE_DAYS', '366'],
    ['DEVICE_SESSION_ABSOLUTE_DAYS', '0'],
    ['DEVICE_SESSION_ABSOLUTE_DAYS', '731'],
  ])('refuses %s=%s', (name, value) => {
    expect(() => loadConfig({ ...base, [name]: value })).toThrow(name);
  });
});

describe('loadConfig — portal serving (MUT-45)', () => {
  it('defaults to no portal dist dir (API-only)', () => {
    expect(loadConfig(base).PORTAL_DIST_DIR).toBeUndefined();
  });

  it('accepts a portal dist dir path', () => {
    expect(loadConfig({ ...base, PORTAL_DIST_DIR: '/app/portal' }).PORTAL_DIST_DIR).toBe('/app/portal');
  });

  it('refuses an empty PORTAL_DIST_DIR', () => {
    expect(() => loadConfig({ ...base, PORTAL_DIST_DIR: '' })).toThrow('PORTAL_DIST_DIR');
  });
});

describe('loadConfig — app association files (MUT-111)', () => {
  const appAssociation = {
    APPLE_TEAM_ID: '4LCWA596X7',
    APPLE_BUNDLE_ID: 'com.barmajiyat.mutaba3a',
    ANDROID_PACKAGE_NAME: 'com.barmajiyat.mutaba3a',
    ANDROID_SHA256_FINGERPRINTS: 'AA:BB:CC,DD:EE:FF',
  };

  it('defaults to none set (feature off)', () => {
    const config = loadConfig(base);
    expect(config.APPLE_TEAM_ID).toBeUndefined();
    expect(config.APPLE_BUNDLE_ID).toBeUndefined();
    expect(config.ANDROID_PACKAGE_NAME).toBeUndefined();
    expect(config.ANDROID_SHA256_FINGERPRINTS).toBeUndefined();
  });

  it('refuses the Android debug key in production, in any letter case, and allows it elsewhere (MUT-2379)', () => {
    const debug = 'B1:21:BC:06:04:1F:71:00:CD:E0:9E:48:AB:89:E9:74:3B:74:79:10:58:48:EC:32:BB:62:E4:A2:40:23:46:5E';
    for (const fingerprints of [debug, `AA:BB:CC, ${debug.toLowerCase()}`]) {
      const env = { ...base, ...appAssociation, ANDROID_SHA256_FINGERPRINTS: fingerprints };
      expect(() => loadConfig({ ...env, NODE_ENV: 'production' })).toThrow('the Android debug key is not allowed in production');
      expect(() => loadConfig(env)).not.toThrow();
    }
  });

  it('accepts all four set', () => {
    const config = loadConfig({ ...base, ...appAssociation });
    expect(config).toMatchObject(appAssociation);
  });

  it.each([
    ['APPLE_TEAM_ID'],
    ['APPLE_BUNDLE_ID'],
    ['ANDROID_PACKAGE_NAME'],
    ['ANDROID_SHA256_FINGERPRINTS'],
  ])('refuses %s set alone, naming it an all-or-nothing group', (missing) => {
    const partial = { ...appAssociation };
    delete (partial as Record<string, string>)[missing];
    expect(() => loadConfig({ ...base, ...partial })).toThrow(ConfigError);
    expect(() => loadConfig({ ...base, ...partial })).toThrow('APPLE_TEAM_ID, APPLE_BUNDLE_ID, ANDROID_PACKAGE_NAME, ANDROID_SHA256_FINGERPRINTS');
  });

  it('refuses an empty string for any one of them', () => {
    expect(() => loadConfig({ ...base, ...appAssociation, APPLE_TEAM_ID: '' })).toThrow(ConfigError);
  });

  it.each([[','], [' , '], [',,']])(
    'refuses ANDROID_SHA256_FINGERPRINTS=%j — passes schema validation but trims/filters to zero fingerprints',
    (fingerprints) => {
      // A typo'd list like "," is a non-empty string (passes min(1)) but every
      // entry is blank once well-known.ts trims and filters it — the server
      // would otherwise boot fine and silently serve assetlinks.json with an
      // empty sha256_cert_fingerprints array, which Android's verifier rejects
      // with no error surfaced anywhere.
      expect(() => loadConfig({ ...base, ...appAssociation, ANDROID_SHA256_FINGERPRINTS: fingerprints })).toThrow(
        'ANDROID_SHA256_FINGERPRINTS',
      );
    },
  );
});

describe('loadConfig — minimum app version (MUT-293)', () => {
  it('defaults to no floor configured on either platform, check not disabled', () => {
    const config = loadConfig(base);
    expect(config.IOS_MIN_BUILD).toBeUndefined();
    expect(config.ANDROID_MIN_BUILD).toBeUndefined();
    expect(config.IOS_RECOMMENDED_BUILD).toBeUndefined();
    expect(config.ANDROID_RECOMMENDED_BUILD).toBeUndefined();
    expect(config.MIN_BUILD_CHECK_DISABLED).toBe(false);
  });

  it('accepts a floor and a recommended build per platform', () => {
    const config = loadConfig({ ...base, IOS_MIN_BUILD: '10', IOS_RECOMMENDED_BUILD: '12', ANDROID_MIN_BUILD: '5', ANDROID_RECOMMENDED_BUILD: '5' });
    expect(config).toMatchObject({ IOS_MIN_BUILD: 10, IOS_RECOMMENDED_BUILD: 12, ANDROID_MIN_BUILD: 5, ANDROID_RECOMMENDED_BUILD: 5 });
  });

  it('accepts the kill switch', () => {
    expect(loadConfig({ ...base, MIN_BUILD_CHECK_DISABLED: 'true' }).MIN_BUILD_CHECK_DISABLED).toBe(true);
  });

  it('reads MIN_BUILD_CHECK_DISABLED="false" as a working gate (MUT-457: z.coerce.boolean read it as off)', () => {
    expect(loadConfig({ ...base, MIN_BUILD_CHECK_DISABLED: 'false' }).MIN_BUILD_CHECK_DISABLED).toBe(false);
  });

  it.each(['1', 'yes', 'TRUE', ''])('refuses MIN_BUILD_CHECK_DISABLED=%j', (value) => {
    expect(() => loadConfig({ ...base, MIN_BUILD_CHECK_DISABLED: value })).toThrow(/MIN_BUILD_CHECK_DISABLED/);
  });

  // MUT-551: the phone maintenance switch reads like the kill switch: only "true" is on.
  it('reads MAINTENANCE_MODE: off by default, on only for "true"', () => {
    expect(loadConfig({ ...base }).MAINTENANCE_MODE).toBe(false);
    expect(loadConfig({ ...base, MAINTENANCE_MODE: 'true' }).MAINTENANCE_MODE).toBe(true);
    expect(loadConfig({ ...base, MAINTENANCE_MODE: 'false' }).MAINTENANCE_MODE).toBe(false);
    expect(() => loadConfig({ ...base, MAINTENANCE_MODE: '1' })).toThrow(/MAINTENANCE_MODE/);
  });

  it.each([
    ['IOS_MIN_BUILD', '0'],
    ['IOS_MIN_BUILD', '-1'],
    ['IOS_MIN_BUILD', 'not-a-number'],
    ['ANDROID_RECOMMENDED_BUILD', '0'],
  ])('refuses %s=%s at boot, naming the variable', (name, value) => {
    expect(() => loadConfig({ ...base, [name]: value })).toThrow(name);
  });

  it('refuses a recommended build below the floor on the same platform', () => {
    expect(() => loadConfig({ ...base, IOS_MIN_BUILD: '10', IOS_RECOMMENDED_BUILD: '9' })).toThrow(ConfigError);
    expect(() => loadConfig({ ...base, IOS_MIN_BUILD: '10', IOS_RECOMMENDED_BUILD: '9' })).toThrow('IOS_RECOMMENDED_BUILD');
  });

  it('does not cross-check recommended/floor across different platforms', () => {
    expect(loadConfig({ ...base, IOS_MIN_BUILD: '10', ANDROID_RECOMMENDED_BUILD: '1' })).toMatchObject({ IOS_MIN_BUILD: 10, ANDROID_RECOMMENDED_BUILD: 1 });
  });
});

describe('loadConfig — reference exchange rates (MUT-228)', () => {
  it('defaults to Frankfurter, a 4-hour window and a 3-second timeout', () => {
    expect(loadConfig(base)).toMatchObject({
      FX_RATES_URL: 'https://api.frankfurter.dev/v1/latest',
      FX_RATES_TTL_MINUTES: 240,
      FX_RATES_TIMEOUT_MS: 3000,
    });
  });

  it('accepts values inside the bounds', () => {
    const config = loadConfig({ ...base, FX_RATES_URL: 'http://localhost:9999/latest', FX_RATES_TTL_MINUTES: '15', FX_RATES_TIMEOUT_MS: '10000' });
    expect(config).toMatchObject({ FX_RATES_URL: 'http://localhost:9999/latest', FX_RATES_TTL_MINUTES: 15, FX_RATES_TIMEOUT_MS: 10000 });
    expect(loadConfig({ ...base, FX_RATES_TTL_MINUTES: '1440', FX_RATES_TIMEOUT_MS: '500' })).toMatchObject({ FX_RATES_TTL_MINUTES: 1440, FX_RATES_TIMEOUT_MS: 500 });
  });

  it('accepts plain http only for a local stub', () => {
    expect(loadConfig({ ...base, FX_RATES_URL: 'http://127.0.0.1:9999/latest' }).FX_RATES_URL).toBe('http://127.0.0.1:9999/latest');
    expect(loadConfig({ ...base, FX_RATES_URL: 'http://localhost/latest' }).FX_RATES_URL).toBe('http://localhost/latest');
  });

  it.each([
    ['FX_RATES_URL', 'not a url'],
    ['FX_RATES_URL', 'http://api.frankfurter.dev/v1/latest'],
    ['FX_RATES_URL', 'ftp://localhost/latest'],
    ['FX_RATES_TTL_MINUTES', '14'],
    ['FX_RATES_TTL_MINUTES', '1441'],
    ['FX_RATES_TIMEOUT_MS', '499'],
    ['FX_RATES_TIMEOUT_MS', '10001'],
  ])('refuses %s=%s at boot, naming the variable', (name, value) => {
    expect(() => loadConfig({ ...base, [name]: value })).toThrow(name);
  });
});

describe('loadConfig — phone push (MUT-780)', () => {
  it('is off by default, on with a project id alone, and a key needs the project id', () => {
    const config = loadConfig(base);
    expect(config.FCM_PROJECT_ID).toBeUndefined();
    expect(config.FCM_SERVICE_ACCOUNT_JSON).toBeUndefined();
    expect(loadConfig({ ...base, FCM_PROJECT_ID: 'mtb3a-barmajiyat' }).FCM_PROJECT_ID).toBe('mtb3a-barmajiyat');
    expect(loadConfig({ ...base, FCM_PROJECT_ID: 'mtb3a-barmajiyat', FCM_SERVICE_ACCOUNT_JSON: '{"client_email":"x"}' }).FCM_SERVICE_ACCOUNT_JSON).toBe('{"client_email":"x"}');
    expect(() => loadConfig({ ...base, FCM_SERVICE_ACCOUNT_JSON: '{"client_email":"x"}' })).toThrow(/FCM_PROJECT_ID/);
  });
});

describe('loadConfig — Stripe and the job token (MUT-360)', () => {
  const stripe = { STRIPE_SECRET_KEY: 'rk_test_mut360', STRIPE_WEBHOOK_SECRET: 'whsec_mut360' };

  it('has no Stripe and no job token by default', () => {
    const config = loadConfig(base);
    expect(config.STRIPE_SECRET_KEY).toBeUndefined();
    expect(config.STRIPE_WEBHOOK_SECRET).toBeUndefined();
    expect(config.MUTABA3A_JOB_TOKEN).toBeUndefined();
  });

  it('accepts a restricted or secret test key with its webhook secret', () => {
    expect(loadConfig({ ...base, ...stripe }).STRIPE_SECRET_KEY).toBe('rk_test_mut360');
    expect(loadConfig({ ...base, ...stripe, STRIPE_SECRET_KEY: 'sk_test_x' }).STRIPE_SECRET_KEY).toBe('sk_test_x');
  });

  it('wants both Stripe values or neither', () => {
    expect(() => loadConfig({ ...base, STRIPE_SECRET_KEY: stripe.STRIPE_SECRET_KEY })).toThrow(/STRIPE_WEBHOOK_SECRET/);
    expect(() => loadConfig({ ...base, STRIPE_WEBHOOK_SECRET: stripe.STRIPE_WEBHOOK_SECRET })).toThrow(/STRIPE_SECRET_KEY/);
  });

  it('refuses values that are not a Stripe key or a webhook secret', () => {
    expect(() => loadConfig({ ...base, ...stripe, STRIPE_SECRET_KEY: 'pk_test_publishable' })).toThrow(/STRIPE_SECRET_KEY/);
    expect(() => loadConfig({ ...base, ...stripe, STRIPE_WEBHOOK_SECRET: 'secret' })).toThrow(/STRIPE_WEBHOOK_SECRET/);
  });

  it('refuses a live key outside the live environment, and accepts it in it', () => {
    expect(() => loadConfig({ ...base, ...stripe, STRIPE_SECRET_KEY: 'rk_live_x' })).toThrow(/live Stripe key/);
    expect(loadConfig({ ...base, API_KEY_ENVIRONMENT: 'live', ...stripe, STRIPE_SECRET_KEY: 'rk_live_x' }).STRIPE_SECRET_KEY).toBe('rk_live_x');
  });

  it('a QA coupon id is for test servers only, never a live one (MUT-525 R6)', () => {
    expect(loadConfig({ ...base, ...stripe, BILLING_OFFER_COUPON_ID: 'qa_offer_k3x9' }).BILLING_OFFER_COUPON_ID).toBe('qa_offer_k3x9');
    expect(loadConfig({ ...base, ...stripe }).BILLING_OFFER_COUPON_ID).toBeUndefined();
    const live = { ...base, API_KEY_ENVIRONMENT: 'live', ...stripe, STRIPE_SECRET_KEY: 'rk_live_x' };
    expect(() => loadConfig({ ...live, BILLING_OFFER_COUPON_ID: 'qa_offer_k3x9' })).toThrow(/BILLING_OFFER_COUPON_ID/);
    expect(() => loadConfig({ ...base, ...stripe, BILLING_OFFER_COUPON_ID: 'not a coupon id' })).toThrow(/BILLING_OFFER_COUPON_ID/);
  });

  it('a QA stay coupon id is for test servers only, never a live one (MUT-532)', () => {
    expect(loadConfig({ ...base, ...stripe, BILLING_STAY_COUPON_ID: 'qa_stay_k3x9' }).BILLING_STAY_COUPON_ID).toBe('qa_stay_k3x9');
    const live = { ...base, API_KEY_ENVIRONMENT: 'live', ...stripe, STRIPE_SECRET_KEY: 'rk_live_x' };
    expect(() => loadConfig({ ...live, BILLING_STAY_COUPON_ID: 'qa_stay_k3x9' })).toThrow(/BILLING_STAY_COUPON_ID/);
  });

  it('a live server takes only a restricted live key: no full-access key, no test key (MUT-360 review)', () => {
    const live = { ...base, API_KEY_ENVIRONMENT: 'live', ...stripe };
    expect(() => loadConfig({ ...live, STRIPE_SECRET_KEY: 'sk_live_full_access' })).toThrow(/restricted live key/);
    expect(() => loadConfig({ ...live, STRIPE_SECRET_KEY: 'rk_test_x' })).toThrow(/restricted live key/);
    expect(loadConfig({ ...base, ...stripe, STRIPE_SECRET_KEY: 'sk_test_local' }).STRIPE_SECRET_KEY).toBe('sk_test_local');
  });

  it('wants a job token of at least 32 characters', () => {
    expect(loadConfig({ ...base, MUTABA3A_JOB_TOKEN: 'j'.repeat(32) }).MUTABA3A_JOB_TOKEN).toBe('j'.repeat(32));
    expect(() => loadConfig({ ...base, MUTABA3A_JOB_TOKEN: 'short' })).toThrow(/MUTABA3A_JOB_TOKEN/);
  });
});

describe('loadConfig — Sentry (MUT-148, ADR-091)', () => {
  const EU_DSN = 'https://publickey@o4501.ingest.de.sentry.io/4502';

  it('leaves Sentry off when SENTRY_DSN is unset', () => {
    expect(loadConfig(base).SENTRY_DSN).toBeUndefined();
  });

  it('accepts an EU-region DSN', () => {
    expect(loadConfig({ ...base, SENTRY_DSN: EU_DSN }).SENTRY_DSN).toBe(EU_DSN);
  });

  it.each([
    ['a US-region DSN', 'https://publickey@o4501.ingest.us.sentry.io/4502'],
    ['a DSN with no region', 'https://publickey@o4501.ingest.sentry.io/4502'],
    ['plain http', 'http://publickey@o4501.ingest.de.sentry.io/4502'],
    ['not a DSN', 'sentry'],
  ])('refuses %s at boot, naming SENTRY_DSN', (_label, dsn) => {
    expect(() => loadConfig({ ...base, SENTRY_DSN: dsn })).toThrow(/SENTRY_DSN/);
  });

  it('takes SENTRY_ENABLED as true or false only (ADR-236)', () => {
    expect(loadConfig(base).SENTRY_ENABLED).toBeUndefined();
    expect(loadConfig({ ...base, SENTRY_ENABLED: 'false' }).SENTRY_ENABLED).toBe('false');
    expect(loadConfig({ ...base, SENTRY_ENABLED: 'true' }).SENTRY_ENABLED).toBe('true');
    expect(() => loadConfig({ ...base, SENTRY_ENABLED: 'yes' })).toThrow(/SENTRY_ENABLED/);
  });

  it('reports under NODE_ENV unless SENTRY_ENVIRONMENT names another environment', () => {
    expect(loadConfig({ ...base, NODE_ENV: 'production' }).SENTRY_ENVIRONMENT).toBe('production');
    expect(loadConfig({ ...base, NODE_ENV: 'production', SENTRY_ENVIRONMENT: 'operator' }).SENTRY_ENVIRONMENT).toBe('operator');
  });
});

describe('loadConfig — mail (MUT-359)', () => {
  const resend = {
    MAILER: 'resend',
    MAIL_FROM_ADDRESS: 'no-reply@mail.example.test',
    MAIL_REPLY_TO: 'help@example.test',
    RESEND_API_KEY: 're_test_mut359',
    RESEND_WEBHOOK_SECRET: 'whsec_bXV0MzU5LXNlY3JldA==',
    MAIL_DAILY_CAP: '90',
    // MUT-366 (review #6): a server that really sends mail names its Turnstile secret (here, Cloudflare's test one).
    TURNSTILE_SECRET: '1x0000000000000000000000000000000AA',
  };

  it('defaults to no mailer, signup off, a 500 cap with a 10 % security reserve and 10 per recipient', () => {
    const config = loadConfig(base);
    expect(config).toMatchObject({ MAILER: 'noop', SELF_SIGNUP_ENABLED: false, MAIL_DAILY_CAP: 500, MAIL_SECURITY_RESERVE: 50, MAIL_RECIPIENT_DAILY_CAP: 10 });
    expect(config.RESEND_API_KEY).toBeUndefined();
  });

  it('starts with every Resend value set, and rounds the reserve up', () => {
    expect(loadConfig({ ...base, ...resend })).toMatchObject({ MAILER: 'resend', MAIL_DAILY_CAP: 90, MAIL_SECURITY_RESERVE: 9 });
    expect(loadConfig({ ...base, ...resend, MAIL_DAILY_CAP: '95' }).MAIL_SECURITY_RESERVE).toBe(10);
    expect(loadConfig({ ...base, ...resend, MAIL_SECURITY_RESERVE: '0' }).MAIL_SECURITY_RESERVE).toBe(0);
    // Terraform accepts a cap of 1: it boots with no reserve rather than refusing.
    expect(loadConfig({ ...base, ...resend, MAIL_DAILY_CAP: '1' })).toMatchObject({ MAIL_DAILY_CAP: 1, MAIL_SECURITY_RESERVE: 0 });
  });

  it.each(['MAIL_FROM_ADDRESS', 'MAIL_REPLY_TO', 'RESEND_API_KEY', 'RESEND_WEBHOOK_SECRET', 'MAIL_DAILY_CAP'])('refuses MAILER=resend without %s', (name) => {
    const env: Record<string, string> = { ...base, ...resend };
    delete env[name];
    expect(() => loadConfig(env)).toThrow(name);
  });

  it('refuses noop while self-signup is on', () => {
    expect(() => loadConfig({ ...base, SELF_SIGNUP_ENABLED: 'true' })).toThrow('SELF_SIGNUP_ENABLED');
    expect(loadConfig({ ...base, SELF_SIGNUP_ENABLED: 'true', MAILER: 'memory' }).SELF_SIGNUP_ENABLED).toBe(true);
    expect(loadConfig({ ...base, SELF_SIGNUP_ENABLED: 'false' }).SELF_SIGNUP_ENABLED).toBe(false);
  });

  it.each(['log', 'memory'])('refuses MAILER=%s in production, where links would land in logs or nowhere', (mailer) => {
    expect(() => loadConfig({ ...base, NODE_ENV: 'production', MAILER: mailer })).toThrow('MAILER');
    expect(loadConfig({ ...base, NODE_ENV: 'development', MAILER: mailer }).MAILER).toBe(mailer);
  });

  it('refuses an unowned domain as the sender or the reply-to', () => {
    expect(() => loadConfig({ ...base, ...resend, MAIL_FROM_ADDRESS: `no-reply@${UNOWNED_DOMAINS[0]}` })).toThrow('MAIL_FROM_ADDRESS');
    expect(() => loadConfig({ ...base, ...resend, MAIL_REPLY_TO: `help@${UNOWNED_DOMAINS[0]}` })).toThrow('MAIL_REPLY_TO');
  });

  it('allows the webhook secret alone, but only with the sender address it filters events by', () => {
    expect(() => loadConfig({ ...base, RESEND_WEBHOOK_SECRET: resend.RESEND_WEBHOOK_SECRET })).toThrow('MAIL_FROM_ADDRESS');
    expect(loadConfig({ ...base, RESEND_WEBHOOK_SECRET: resend.RESEND_WEBHOOK_SECRET, MAIL_FROM_ADDRESS: resend.MAIL_FROM_ADDRESS }).MAILER).toBe('noop');
  });

  it('refuses malformed keys, secrets and caps', () => {
    expect(() => loadConfig({ ...base, ...resend, RESEND_API_KEY: 'sk_live_x' })).toThrow('RESEND_API_KEY');
    expect(() => loadConfig({ ...base, ...resend, RESEND_WEBHOOK_SECRET: 'secret' })).toThrow('RESEND_WEBHOOK_SECRET');
    expect(() => loadConfig({ ...base, ...resend, MAIL_DAILY_CAP: '0' })).toThrow('MAIL_DAILY_CAP');
    expect(() => loadConfig({ ...base, ...resend, MAIL_SECURITY_RESERVE: '90' })).toThrow('MAIL_SECURITY_RESERVE');
    expect(() => loadConfig({ ...base, MAIL_FROM_ADDRESS: 'MTB3A <no-reply@mail.example.test>' })).toThrow('MAIL_FROM_ADDRESS');
  });

  it('MUT-468: WEBSITE_ORIGIN (the Privacy link in every mail) is an https origin and nothing more', () => {
    expect(loadConfig({ ...base, WEBSITE_ORIGIN: 'https://site.example.test' }).WEBSITE_ORIGIN).toBe('https://site.example.test');
    expect(loadConfig(base).WEBSITE_ORIGIN).toBeUndefined();
    for (const bad of ['http://site.example.test', 'https://site.example.test/', 'https://site.example.test/privacy', 'https://site.example.test?x=1', 'site.example.test', 'https://']) {
      expect(() => loadConfig({ ...base, WEBSITE_ORIGIN: bad }), bad).toThrow('WEBSITE_ORIGIN');
    }
  });

  it('MUT-468: production mail needs PORTAL_ORIGIN, where the mail art is served; WEBSITE_ORIGIN stays optional', () => {
    const production = { ...base, NODE_ENV: 'production', ...resend, TURNSTILE_SECRET: '0x4AAAAAAAmut468livesecretforconfigtests' };
    expect(() => loadConfigRaw(production)).toThrow('PORTAL_ORIGIN');
    expect(loadConfig({ ...production, PORTAL_ORIGIN: 'https://app.example.test' }).WEBSITE_ORIGIN).toBeUndefined();
    // The art origin must be an https origin there, or every mail would point at broken or mixed-content pictures.
    for (const bad of ['http://app.example.test', 'HTTPS://APP.EXAMPLE.TEST', 'https://app.example.test/portal']) {
      expect(() => loadConfig({ ...production, PORTAL_ORIGIN: bad }), bad).toThrow('PORTAL_ORIGIN');
    }
    // Outside production a mail without art is fine (development, QA, tests render the images-off layout).
    expect(loadConfig({ ...base, ...resend }).PORTAL_ORIGIN).toBeUndefined();
  });
});

describe('loadConfig — signup and recovery (MUT-366)', () => {
  const resend = {
    MAILER: 'resend',
    MAIL_FROM_ADDRESS: 'no-reply@mail.example.test',
    MAIL_REPLY_TO: 'help@example.test',
    RESEND_API_KEY: 're_test_mut366',
    RESEND_WEBHOOK_SECRET: 'whsec_bXV0MzY2LXNlY3JldA==',
    MAIL_DAILY_CAP: '90',
  };
  const LIVE_TURNSTILE = '0x4AAAAAAAmut366livesecretforconfigtests';

  it('defaults the floors to ADR-159’s 3000 and 1500 ms, and Turnstile to Cloudflare’s always-pass test secret outside production', () => {
    const config = loadConfig(base);
    expect(config).toMatchObject({ SIGNUP_RESPONSE_FLOOR_MS: 3000, RECOVERY_RESPONSE_FLOOR_MS: 1500, TURNSTILE_SECRET: '1x0000000000000000000000000000000AA' });
    expect(loadConfig({ ...base, SIGNUP_RESPONSE_FLOOR_MS: '4000', RECOVERY_RESPONSE_FLOOR_MS: '2000' })).toMatchObject({ SIGNUP_RESPONSE_FLOOR_MS: 4000, RECOVERY_RESPONSE_FLOOR_MS: 2000 });
  });

  it('keeps a floor between 0 and 10 seconds', () => {
    expect(() => loadConfig({ ...base, SIGNUP_RESPONSE_FLOOR_MS: '20000' })).toThrow('SIGNUP_RESPONSE_FLOOR_MS');
    expect(() => loadConfig({ ...base, RECOVERY_RESPONSE_FLOOR_MS: '-1' })).toThrow('RECOVERY_RESPONSE_FLOOR_MS');
  });

  it('lets QA choose the always-fail test secret outside production', () => {
    expect(loadConfig({ ...base, TURNSTILE_SECRET: '2x0000000000000000000000000000000AA' }).TURNSTILE_SECRET).toBe('2x0000000000000000000000000000000AA');
  });

  it('production needs a real Turnstile secret once mail or signup is on, and never a test one', () => {
    // MUT-468: production mail also needs PORTAL_ORIGIN (the mail art's origin).
    const production = { ...base, NODE_ENV: 'production', PORTAL_ORIGIN: 'https://app.example.test' };
    expect(loadConfig(production).TURNSTILE_SECRET).toBeUndefined();
    expect(() => loadConfig({ ...production, ...resend })).toThrow('TURNSTILE_SECRET');
    expect(loadConfig({ ...production, ...resend, TURNSTILE_SECRET: LIVE_TURNSTILE }).TURNSTILE_SECRET).toBe(LIVE_TURNSTILE);
    expect(() => loadConfig({ ...production, ...resend, TURNSTILE_SECRET: '1x0000000000000000000000000000000AA' })).toThrow('TURNSTILE_SECRET');
  });

  it('DEVICE_SIGNUP_CAPTCHA (MUT-1045) in production takes a real Turnstile secret only, as signup does', () => {
    const production = { ...base, NODE_ENV: 'production', PORTAL_ORIGIN: 'https://app.example.test', ...resend, SELF_SIGNUP_ENABLED: 'true', OPEN_SIGNUP: 'true', STARTER_PLAN: 'true', DEVICE_SIGNUP: 'true', DEVICE_SIGNUP_CAPTCHA: 'true' };
    expect(() => loadConfig(production)).toThrow('TURNSTILE_SECRET');
    expect(() => loadConfig({ ...production, TURNSTILE_SECRET: '1x0000000000000000000000000000000AA' })).toThrow('TURNSTILE_SECRET');
    expect(loadConfig({ ...production, TURNSTILE_SECRET: LIVE_TURNSTILE })).toMatchObject({ DEVICE_SIGNUP_CAPTCHA: true, TURNSTILE_SECRET: LIVE_TURNSTILE });
  });

  it('any server that really sends mail needs an explicit Turnstile secret, staging included (review #6)', () => {
    expect(() => loadConfig({ ...base, NODE_ENV: 'staging', ...resend })).toThrow('TURNSTILE_SECRET');
    expect(loadConfig({ ...base, NODE_ENV: 'staging', ...resend, TURNSTILE_SECRET: LIVE_TURNSTILE }).TURNSTILE_SECRET).toBe(LIVE_TURNSTILE);
  });
});

describe('loadConfig — signup domain checker (MUT-367, D3)', () => {
  it('asks DNS in production and the fixture elsewhere, unless told; production refuses the fixture', () => {
    expect(loadConfig(base).EMAIL_DOMAIN_CHECKER).toBe('fixture');
    expect(loadConfig({ ...base, EMAIL_DOMAIN_CHECKER: 'dns' }).EMAIL_DOMAIN_CHECKER).toBe('dns');
    expect(loadConfig({ ...base, NODE_ENV: 'production' }).EMAIL_DOMAIN_CHECKER).toBe('dns');
    expect(() => loadConfig({ ...base, NODE_ENV: 'production', EMAIL_DOMAIN_CHECKER: 'fixture' })).toThrow('EMAIL_DOMAIN_CHECKER');
  });
});

describe('loadConfig — attachment storage (MUT-396)', () => {
  it('leaves storage unset by default and resolves the local folder under the server package', () => {
    const config = loadConfig(base);
    expect(config.ATTACHMENTS_DRIVER).toBeUndefined();
    expect(config.ATTACHMENTS_DIR.endsWith('/server/.data/attachments')).toBe(true);
  });

  it('accepts the local driver in development and test, and keeps an absolute folder as given', () => {
    expect(loadConfig({ ...base, ATTACHMENTS_DRIVER: 'local' }).ATTACHMENTS_DRIVER).toBe('local');
    expect(loadConfig({ ...base, NODE_ENV: 'test', ATTACHMENTS_DRIVER: 'local', ATTACHMENTS_DIR: '/tmp/receipts' }).ATTACHMENTS_DIR).toBe('/tmp/receipts');
  });

  it.each(['production', 'staging'])('refuses the local driver in %s', (env) => {
    expect(() => loadConfig({ ...base, NODE_ENV: env, ATTACHMENTS_DRIVER: 'local' })).toThrow(ConfigError);
    expect(() => loadConfig({ ...base, NODE_ENV: env, ATTACHMENTS_DRIVER: 'local' })).toThrow(/ATTACHMENTS_DRIVER: local storage is for the dev server/);
  });

  it('refuses local together with a bucket, and gcs without one', () => {
    expect(() => loadConfig({ ...base, ATTACHMENTS_DRIVER: 'local', ATTACHMENTS_BUCKET: 'my-bucket' })).toThrow(/ambiguous/);
    expect(() => loadConfig({ ...base, ATTACHMENTS_DRIVER: 'gcs' })).toThrow(/gcs needs ATTACHMENTS_BUCKET/);
    expect(loadConfig({ ...base, ATTACHMENTS_DRIVER: 'gcs', ATTACHMENTS_BUCKET: 'my-bucket' }).ATTACHMENTS_DRIVER).toBe('gcs');
  });
});

describe('loadConfig — listen address (MUT-463)', () => {
  it('leaves HOST unset by default, so the server keeps Node’s all-interface bind', () => {
    expect(loadConfig(base).HOST).toBeUndefined();
  });

  it.each(['127.0.0.1', '::1', '0.0.0.0', '::'])('accepts the IP address %s', (host) => {
    expect(loadConfig({ ...base, HOST: host }).HOST).toBe(host);
  });

  // A name binds to its first resolved address (localhost is ::1 first on macOS), so only IP literals are accepted.
  it.each(['', 'localhost', 'my-mac.local', '256.1.1.1', '127.0.0.1:8787', '[::1]', ' 127.0.0.1'])(
    'refuses HOST=%j at boot, naming the variable',
    (host) => {
      expect(() => loadConfig({ ...base, HOST: host })).toThrow(ConfigError);
      expect(() => loadConfig({ ...base, HOST: host })).toThrow(/HOST: must be an IP address, such as 127\.0\.0\.1/);
    },
  );
});

describe('loadConfig — local QA profile cap (MUT-474)', () => {
  it('leaves the cap override unset by default', () => {
    expect(loadConfig(base).QA_MAX_OWNED_PROFILES).toBeUndefined();
  });

  it('accepts an override in development and test', () => {
    expect(loadConfig({ ...base, QA_MAX_OWNED_PROFILES: '100' }).QA_MAX_OWNED_PROFILES).toBe(100);
    expect(loadConfig({ ...base, NODE_ENV: 'test', QA_MAX_OWNED_PROFILES: '8' }).QA_MAX_OWNED_PROFILES).toBe(8);
  });

  it('refuses an override below the product limit', () => {
    expect(() => loadConfig({ ...base, QA_MAX_OWNED_PROFILES: '3' })).toThrow(ConfigError);
  });

  it.each(['production', 'staging'])('refuses an override in %s', (env) => {
    expect(() => loadConfig({ ...base, NODE_ENV: env, QA_MAX_OWNED_PROFILES: '100' })).toThrow(/QA_MAX_OWNED_PROFILES: the profile cap override is for the dev server and local QA only/);
  });
});

describe('loadConfig — local QA rate-limit overrides (MUT-1187)', () => {
  it('leaves both overrides unset by default, so production keeps the product limits', () => {
    expect(loadConfig(base).QA_INVITE_RATE_PER_HOUR).toBeUndefined();
    expect(loadConfig(base).QA_DOWNLOAD_MINT_PER_HOUR).toBeUndefined();
    expect(loadConfig({ ...base, NODE_ENV: 'production' }).QA_INVITE_RATE_PER_HOUR).toBeUndefined();
  });

  it('accepts them in development and test', () => {
    expect(loadConfig({ ...base, QA_INVITE_RATE_PER_HOUR: '1000', QA_DOWNLOAD_MINT_PER_HOUR: '1000' }).QA_INVITE_RATE_PER_HOUR).toBe(1000);
    expect(loadConfig({ ...base, NODE_ENV: 'test', QA_DOWNLOAD_MINT_PER_HOUR: '500' }).QA_DOWNLOAD_MINT_PER_HOUR).toBe(500);
  });

  it('refuses a value below the product limit', () => {
    expect(() => loadConfig({ ...base, QA_INVITE_RATE_PER_HOUR: '5' })).toThrow(ConfigError);
    expect(() => loadConfig({ ...base, QA_DOWNLOAD_MINT_PER_HOUR: '10' })).toThrow(ConfigError);
  });

  it.each([
    ['production', 'QA_INVITE_RATE_PER_HOUR'],
    ['staging', 'QA_INVITE_RATE_PER_HOUR'],
    ['production', 'QA_DOWNLOAD_MINT_PER_HOUR'],
    ['staging', 'QA_DOWNLOAD_MINT_PER_HOUR'],
  ])('refuses an override in %s (%s)', (env, name) => {
    expect(() => loadConfig({ ...base, NODE_ENV: env, [name]: '1000' })).toThrow(new RegExp(`${name}: the rate-limit override is for the dev server and local QA only`));
  });

  it('keeps the product limits as the unchanged defaults', () => {
    expect(ACCOUNTANT_INVITE_POLICY.perUserPerHour).toBe(20);
    expect(OWNER_INVITE_POLICY.perUserPerHour).toBe(20);
    expect(FIRM_INVITE_POLICY).toEqual({ perOwnerPerHour: 10, perFirmPerDay: 20 });
    expect(PERIOD_DOWNLOAD_POLICY.mintsPerSubjectPerHour).toBe(30);
  });
});

describe('loadConfig — DOCUMENTS_ZIP_DIRECT_MAX_SECONDS (MUT-2434)', () => {
  it('defaults to 600 and takes a lower value outside production', () => {
    expect(loadConfig(base).DOCUMENTS_ZIP_DIRECT_MAX_SECONDS).toBe(600);
    expect(loadConfig({ ...base, DOCUMENTS_ZIP_DIRECT_MAX_SECONDS: '1' }).DOCUMENTS_ZIP_DIRECT_MAX_SECONDS).toBe(1);
    expect(loadConfig({ ...base, NODE_ENV: 'production' }).DOCUMENTS_ZIP_DIRECT_MAX_SECONDS).toBe(600);
  });

  it.each(['production', 'staging'])('refuses another value in %s', (env) => {
    expect(() => loadConfig({ ...base, NODE_ENV: env, DOCUMENTS_ZIP_DIRECT_MAX_SECONDS: '1' })).toThrow(/DOCUMENTS_ZIP_DIRECT_MAX_SECONDS: the stream-time override is for the dev server and local QA only/);
  });

  it('refuses zero', () => {
    expect(() => loadConfig({ ...base, DOCUMENTS_ZIP_DIRECT_MAX_SECONDS: '0' })).toThrow(ConfigError);
  });
});

describe('loadConfig — the issued-document signer (MUT-641, ADR-265)', () => {
  const CERT = '-----BEGIN CERTIFICATE-----\nMIIB\n-----END CERTIFICATE-----\n';
  const KEY = 'projects/p/locations/europe-west1/keyRings/issuing/cryptoKeys/documents/cryptoKeyVersions/1';
  const kms = { ISSUING_SIGNER: 'kms', ISSUING_SIGNING_KMS_KEY: KEY, ISSUING_SIGNING_CERT_CHAIN: CERT, ISSUING_TSA_URL: 'https://tsa.example/' };

  it('is unset by default (dev outside production, off in production) with a 10 s timeout', () => {
    expect(loadConfig(base).ISSUING_SIGNER).toBeUndefined();
    expect(loadConfig(base).ISSUING_SIGNING_TIMEOUT_MS).toBe(10_000);
    expect(loadConfig({ ...base, NODE_ENV: 'production' }).ISSUING_SIGNER).toBeUndefined();
  });

  it('refuses the development authority in production', () => {
    expect(() => loadConfig({ ...base, NODE_ENV: 'production', ISSUING_SIGNER: 'dev' })).toThrow(/ISSUING_SIGNER: the development authority signs for development, tests and QA only/);
    expect(loadConfig({ ...base, NODE_ENV: 'staging', ISSUING_SIGNER: 'dev' }).ISSUING_SIGNER).toBe('dev');
  });

  it('a kms signer needs its key version, certificate chain and time-stamp authority', () => {
    expect(loadConfig({ ...base, NODE_ENV: 'production', ...kms })).toMatchObject(kms);
    for (const name of ['ISSUING_SIGNING_KMS_KEY', 'ISSUING_SIGNING_CERT_CHAIN', 'ISSUING_TSA_URL']) {
      expect(() => loadConfig({ ...base, ...kms, [name]: undefined })).toThrow(new RegExp(`${name}: ISSUING_SIGNER=kms needs`));
    }
  });

  it('never takes key material or a malformed key name; a time-stamp authority is http(s)', () => {
    expect(() => loadConfig({ ...base, ...kms, ISSUING_SIGNING_CERT_CHAIN: `${CERT}-----BEGIN PRIVATE KEY-----\nAA\n-----END PRIVATE KEY-----\n` })).toThrow(/holds a private key/);
    expect(() => loadConfig({ ...base, ...kms, ISSUING_SIGNING_KMS_KEY: 'documents' })).toThrow(/ISSUING_SIGNING_KMS_KEY/);
    expect(loadConfig({ ...base, ...kms, ISSUING_TSA_URL: 'http://timestamp.digicert.com' }).ISSUING_TSA_URL).toBe('http://timestamp.digicert.com');
    expect(() => loadConfig({ ...base, NODE_ENV: 'production', ...kms, ISSUING_TSA_URL: 'http://timestamp.digicert.com' })).toThrow(/ISSUING_TSA_URL: a time-stamp authority is reached over https on production/);
    expect(() => loadConfig({ ...base, ...kms, ISSUING_TSA_URL: 'ftp://tsa.example/' })).toThrow(/ISSUING_TSA_URL/);
  });
});

describe('server/.env.example: the Switch rollout target for dev (Basel, 2026-11-27)', () => {
  /** The uncommented KEY=value lines, with the real-looking secrets from `base` over the shipped placeholders. */
  function shippedEnv(): Record<string, string> {
    const example = readFileSync(resolve(process.cwd(), '.env.example'), 'utf8');
    const env: Record<string, string> = {};
    for (const line of example.split('\n')) {
      const match = /^([A-Z][A-Z0-9_]*)=(.*)$/.exec(line);
      if (match) env[match[1]!] = match[2]!;
    }
    return { ...env, ...base };
  }

  it('boots with every target switch on and INVOICING_FOR_ALL off', () => {
    const config = loadConfig(shippedEnv());
    expect(config).toMatchObject({
      STARTER_PLAN: true,
      PLAN_CHECKOUT: true,
      OPEN_SIGNUP: true,
      PAID_BUSINESS_CAPS: true,
      PAID_HARD_CAPS: true,
      ACCOUNTANT_PROVISIONING: true,
      TWO_FACTOR_ISSUING_GATE_ENABLED: true,
      MALAFAT_SIGN_IN: true,
      MALAFAT_DELEGATION: true,
      INVOICING_FOR_ALL: false,
    });
    // MUT-1724: ACCOUNTANT_PLAN is retired; the plan is a real one, so there is no switch to hold off.
    expect(config).not.toHaveProperty('ACCOUNTANT_PLAN');
  });
});

describe('loadConfig — the receipt AI fallback (MUT-1014)', () => {
  const queue = 'projects/p/locations/me-west1/queues/receipt-reads';
  const ocr = { SERVER_OCR: 'true', OCR_URL: 'http://localhost:8790' };
  const ai = { ...base, ...ocr, RECEIPT_AI: 'true', RECEIPT_AI_PROVIDER: 'vertex', VERTEX_PROJECT: 'mtb3a-prod' };
  const deployed = { ...ai, NODE_ENV: 'production', OCR_URL: 'https://receipt-ocr.example.run.app', READ_QUEUE: queue, API_ORIGIN: 'https://api.example.test', READ_INVOKER_SA: 'reads@p.iam.gserviceaccount.com' };

  it('is off by default, and only "true" turns it on', () => {
    const config = loadConfig(base);
    expect(config.RECEIPT_AI).toBe(false);
    expect(config.RECEIPT_AI_FAKE).toBe(false);
    expect(() => loadConfig({ ...base, RECEIPT_AI: 'yes' })).toThrow(/RECEIPT_AI/);
  });

  it('on, it needs SERVER_OCR and VERTEX_PROJECT', () => {
    expect(loadConfig(ai).RECEIPT_AI).toBe(true);
    expect(() => loadConfig({ ...ai, SERVER_OCR: 'false' })).toThrow(/SERVER_OCR/);
    expect(() => loadConfig({ ...ai, VERTEX_PROJECT: undefined })).toThrow(/VERTEX_PROJECT/);
  });

  it('defaults the location to eu and the models to Haiku 5.5, then Sonnet 5.5', () => {
    const config = loadConfig(ai);
    expect(config.VERTEX_LOCATION).toBe('eu');
    expect(config.RECEIPT_AI_MODEL).toBe('claude-haiku-5-5');
    expect(config.RECEIPT_AI_ESCALATION_MODEL).toBe('claude-sonnet-5-5');
    expect(loadConfig({ ...ai, RECEIPT_AI_MODEL: 'claude-haiku-5-5@20261101' }).RECEIPT_AI_MODEL).toBe('claude-haiku-5-5@20261101');
  });

  it('production and staging process in the EU only', () => {
    expect(loadConfig(deployed).VERTEX_LOCATION).toBe('eu');
    for (const env of ['production', 'staging']) {
      expect(() => loadConfig({ ...deployed, NODE_ENV: env, VERTEX_LOCATION: 'us-east5' }), env).toThrow(/VERTEX_LOCATION/);
    }
    expect(loadConfig({ ...ai, VERTEX_LOCATION: 'us-east5' }).VERTEX_LOCATION).toBe('us-east5');
  });

  it('RECEIPT_AI_FAKE (the QA fake model): local QA only, refused in production and staging', () => {
    expect(loadConfig({ ...base, RECEIPT_AI_FAKE: 'true' }).RECEIPT_AI_FAKE).toBe(true);
    expect(() => loadConfig({ ...base, RECEIPT_AI_FAKE: 'yes' })).toThrow(/RECEIPT_AI_FAKE/);
    expect(() => loadConfig({ ...deployed, RECEIPT_AI_FAKE: 'true' })).toThrow(/RECEIPT_AI_FAKE/);
    expect(() => loadConfig({ ...deployed, NODE_ENV: 'staging', RECEIPT_AI_FAKE: 'true' })).toThrow(/RECEIPT_AI_FAKE/);
    expect(loadConfig({ ...deployed, RECEIPT_AI_FAKE: 'false' }).RECEIPT_AI_FAKE).toBe(false);
  });

  it('the fake model needs no VERTEX_PROJECT', () => {
    expect(loadConfig({ ...base, ...ocr, RECEIPT_AI: 'true', RECEIPT_AI_FAKE: 'true' }).RECEIPT_AI).toBe(true);
  });
});

describe('loadConfig — receipt AI on Anthropic\'s own API (MUT-1319, ADR-464)', () => {
  const queue = 'projects/p/locations/me-west1/queues/receipt-reads';
  const ocr = { SERVER_OCR: 'true', OCR_URL: 'http://localhost:8790' };
  const key = 'sk-ant-api03-ZZSECRETKEYZZ';
  const ai = { ...base, ...ocr, RECEIPT_AI: 'true', RECEIPT_AI_ANTHROPIC_API_KEY: key };
  const deployed = { ...ai, NODE_ENV: 'production', OCR_URL: 'https://receipt-ocr.example.run.app', READ_QUEUE: queue, API_ORIGIN: 'https://api.example.test', READ_INVOKER_SA: 'reads@p.iam.gserviceaccount.com' };

  it('the provider defaults to anthropic; only anthropic or vertex', () => {
    expect(loadConfig(base).RECEIPT_AI_PROVIDER).toBe('anthropic');
    expect(loadConfig({ ...base, RECEIPT_AI_PROVIDER: 'vertex' }).RECEIPT_AI_PROVIDER).toBe('vertex');
    expect(() => loadConfig({ ...base, RECEIPT_AI_PROVIDER: 'openai' })).toThrow(/RECEIPT_AI_PROVIDER/);
  });

  it('on, with no key, it refuses to start with a clear message that never holds a value', () => {
    expect(() => loadConfig({ ...ai, RECEIPT_AI_ANTHROPIC_API_KEY: undefined })).toThrow(/RECEIPT_AI_ANTHROPIC_API_KEY: RECEIPT_AI_PROVIDER=anthropic needs the Anthropic API key \(Secret Manager\)/);
    expect(() => loadConfig({ ...ai, RECEIPT_AI_ANTHROPIC_API_KEY: '' })).toThrow(/RECEIPT_AI_ANTHROPIC_API_KEY/);
  });

  it('a key that is no Anthropic key is refused, and the refusal does not quote it', () => {
    let message = '';
    try {
      loadConfig({ ...ai, RECEIPT_AI_ANTHROPIC_API_KEY: 'not-a-key-ZZLEAK' });
    } catch (err) {
      message = (err as Error).message;
    }
    expect(message).toMatch(/RECEIPT_AI_ANTHROPIC_API_KEY/);
    expect(message).not.toContain('ZZLEAK');
  });

  it('with the key it starts, needs no Vertex project, and production takes no location rule', () => {
    const config = loadConfig(ai);
    expect(config.RECEIPT_AI_ANTHROPIC_API_KEY).toBe(key);
    expect(config.VERTEX_PROJECT).toBeUndefined();
    expect(loadConfig(deployed).RECEIPT_AI).toBe(true);
    expect(loadConfig({ ...deployed, VERTEX_LOCATION: 'us-east5' }).RECEIPT_AI).toBe(true);
  });

  it('vertex still works as before: it needs the project, not the key, and the EU on production', () => {
    const vertex = { ...ai, RECEIPT_AI_PROVIDER: 'vertex', RECEIPT_AI_ANTHROPIC_API_KEY: undefined, VERTEX_PROJECT: 'mtb3a-prod' };
    expect(loadConfig(vertex).RECEIPT_AI_PROVIDER).toBe('vertex');
    expect(() => loadConfig({ ...vertex, VERTEX_PROJECT: undefined })).toThrow(/VERTEX_PROJECT/);
    expect(() => loadConfig({ ...deployed, ...vertex, NODE_ENV: 'production', VERTEX_LOCATION: 'us-east5' })).toThrow(/VERTEX_LOCATION/);
  });

  it('off, or on the QA fake, no key is needed', () => {
    expect(loadConfig({ ...base, RECEIPT_AI_PROVIDER: 'anthropic' }).RECEIPT_AI).toBe(false);
    expect(loadConfig({ ...base, ...ocr, RECEIPT_AI: 'true', RECEIPT_AI_FAKE: 'true' }).RECEIPT_AI_PROVIDER).toBe('anthropic');
  });
});

describe('loadConfig — the malware scanner (MUT-56)', () => {
  const deployed = { ...base, NODE_ENV: 'production', ATTACHMENTS_BUCKET: 'proj-attachments', ATTACHMENT_SCAN: 'true' };

  it('a deployed service with an attachments bucket refuses to start without SCANNER_URL and QUARANTINE_BUCKET', () => {
    for (const env of ['production', 'staging']) {
      expect(() => loadConfig({ ...deployed, NODE_ENV: env })).toThrow('SCANNER_URL');
      expect(() => loadConfig({ ...deployed, NODE_ENV: env, SCANNER_URL: 'https://scanner.example.run.app' })).toThrow('QUARANTINE_BUCKET');
    }
    const ok = loadConfig({ ...deployed, SCANNER_URL: 'https://scanner.example.run.app', QUARANTINE_BUCKET: 'proj-quarantine' });
    expect(ok.SCANNER_URL).toBe('https://scanner.example.run.app');
    expect(ok.SCAN_TIMEOUT_MS).toBe(120_000);
  });

  it('the scan is off by default, and off it needs no scanner even on production', () => {
    expect(loadConfig({ ...base }).ATTACHMENT_SCAN).toBe(false);
    const off = loadConfig({ ...base, NODE_ENV: 'production', ATTACHMENTS_BUCKET: 'proj-attachments' });
    expect(off.ATTACHMENT_SCAN).toBe(false);
    expect(() => loadConfig({ ...base, NODE_ENV: 'production', ATTACHMENTS_BUCKET: 'proj-attachments', ATTACHMENT_SCAN: 'maybe' })).toThrow('ATTACHMENT_SCAN');
  });

  it('dev needs neither: the fake scanner applies', () => {
    expect(loadConfig({ ...base, ATTACHMENTS_BUCKET: 'proj-attachments' }).SCANNER_URL).toBeUndefined();
  });
});

describe('loadConfig — moments holdout (MUT-1232, ADR-444)', () => {
  it('holds out 10% with a default salt', () => {
    const config = loadConfig(base);
    expect(config.MOMENTS_HOLDOUT_PCT).toBe(10);
    expect(config.MOMENTS_HOLDOUT_SALT.length).toBeGreaterThanOrEqual(8);
  });

  it('takes a percentage from 0 to 50 and a salt of at least 8 characters, and refuses the rest', () => {
    expect(loadConfig({ ...base, MOMENTS_HOLDOUT_PCT: '0', MOMENTS_HOLDOUT_SALT: 'a-long-enough-salt' })).toMatchObject({ MOMENTS_HOLDOUT_PCT: 0, MOMENTS_HOLDOUT_SALT: 'a-long-enough-salt' });
    expect(() => loadConfig({ ...base, MOMENTS_HOLDOUT_PCT: '51' })).toThrow(ConfigError);
    expect(() => loadConfig({ ...base, MOMENTS_HOLDOUT_PCT: '-1' })).toThrow(ConfigError);
    expect(() => loadConfig({ ...base, MOMENTS_HOLDOUT_PCT: '2.5' })).toThrow(ConfigError);
    expect(() => loadConfig({ ...base, MOMENTS_HOLDOUT_SALT: 'short' })).toThrow(ConfigError);
  });
});

describe('loadConfig — moments learning (MUT-1230, ADR-445)', () => {
  it('is off by default and takes true or false only', () => {
    expect(loadConfig(base).MOMENTS_LEARNING).toBe(false);
    expect(loadConfig({ ...base, MOMENTS_LEARNING: 'true' }).MOMENTS_LEARNING).toBe(true);
    expect(() => loadConfig({ ...base, MOMENTS_LEARNING: 'yes' })).toThrow(ConfigError);
  });
});

describe('loadConfig — support AI drafts (MUT-1244, ADR-471)', () => {
  it('off by default, with Sonnet as the model', () => {
    const config = loadConfig(base);
    expect(config.SUPPORT_AI_DRAFTS_ENABLED).toBe(false);
    expect(config.SUPPORT_AI_MODEL).toBe('claude-sonnet-5-5');
  });

  it('MUT-1512: on is refused until a privacy basis (policy or consent) is named', () => {
    const on = { ...base, SUPPORT_AI_DRAFTS_ENABLED: 'true', RECEIPT_AI_ANTHROPIC_API_KEY: 'sk-ant-api03-ZZ' };
    expect(() => loadConfig(on)).toThrow(/SUPPORT_AI_DRAFTS_PRIVACY_BASIS/);
    expect(() => loadConfig({ ...on, SUPPORT_AI_DRAFTS_PRIVACY_BASIS: 'yes' })).toThrow(ConfigError);
    expect(loadConfig({ ...on, SUPPORT_AI_DRAFTS_PRIVACY_BASIS: 'consent' }).SUPPORT_AI_DRAFTS_PRIVACY_BASIS).toBe('consent');
    expect(loadConfig(base).SUPPORT_AI_DRAFTS_PRIVACY_BASIS).toBe('');
  });

  it('on needs the provider’s key or project, independent of RECEIPT_AI', () => {
    expect(() => loadConfig({ ...base, SUPPORT_AI_DRAFTS_ENABLED: 'true' })).toThrow(/RECEIPT_AI_ANTHROPIC_API_KEY: SUPPORT_AI_DRAFTS_ENABLED/);
    expect(loadConfig({ ...base, SUPPORT_AI_DRAFTS_ENABLED: 'true', SUPPORT_AI_DRAFTS_PRIVACY_BASIS: 'policy', RECEIPT_AI_ANTHROPIC_API_KEY: 'sk-ant-api03-ZZ' }).SUPPORT_AI_DRAFTS_ENABLED).toBe(true);
    expect(() => loadConfig({ ...base, SUPPORT_AI_DRAFTS_ENABLED: 'true', SUPPORT_AI_DRAFTS_PRIVACY_BASIS: 'policy', RECEIPT_AI_PROVIDER: 'vertex' })).toThrow(/VERTEX_PROJECT: SUPPORT_AI_DRAFTS_ENABLED/);
    expect(loadConfig({ ...base, SUPPORT_AI_DRAFTS_ENABLED: 'true', SUPPORT_AI_DRAFTS_PRIVACY_BASIS: 'consent', RECEIPT_AI_PROVIDER: 'vertex', VERTEX_PROJECT: 'p' }).RECEIPT_AI).toBe(false);
  });
});

describe('registrationNumberWarning (MUT-1886)', () => {
  it('warns while the certificate number is the placeholder and the production Tax Authority is on', () => {
    expect(registrationNumberWarning({ TAX_AUTHORITY_ENV: 'production', UNIFORM_FILE_REGISTRATION_NUMBER: '00000000' })).toContain('UNIFORM_FILE_REGISTRATION_NUMBER');
  });
  it('is quiet once the number is set, on sandbox, or when the connection is off', () => {
    expect(registrationNumberWarning({ TAX_AUTHORITY_ENV: 'production', UNIFORM_FILE_REGISTRATION_NUMBER: '12345678' })).toBeUndefined();
    expect(registrationNumberWarning({ TAX_AUTHORITY_ENV: 'sandbox', UNIFORM_FILE_REGISTRATION_NUMBER: '00000000' })).toBeUndefined();
    expect(registrationNumberWarning({ TAX_AUTHORITY_ENV: undefined, UNIFORM_FILE_REGISTRATION_NUMBER: '00000000' })).toBeUndefined();
  });
});

describe('loadConfig — PAYROLL_HOURS (MUT-2431)', () => {
  it('is off unless "true", and only beside PAYROLL', () => {
    expect(loadConfig(base).PAYROLL_HOURS).toBe(false);
    expect(loadConfig({ ...base, PAYROLL: 'true', PAYROLL_HOURS: 'true' }).PAYROLL_HOURS).toBe(true);
    expect(() => loadConfig({ ...base, PAYROLL_HOURS: 'true' })).toThrow('PAYROLL_HOURS');
    expect(() => loadConfig({ ...base, PAYROLL: 'false', PAYROLL_HOURS: 'true' })).toThrow('turn PAYROLL on first');
  });
});

describe('loadConfig — FORM_101 (MUT-1901)', () => {
  it('is off unless "true", and only beside PAYROLL', () => {
    expect(loadConfig(base).FORM_101).toBe(false);
    expect(loadConfig({ ...base, PAYROLL: 'true', FORM_101: 'true' }).FORM_101).toBe(true);
    expect(() => loadConfig({ ...base, FORM_101: 'true' })).toThrow('FORM_101');
    expect(() => loadConfig({ ...base, PAYROLL: 'false', FORM_101: 'true' })).toThrow('PAYROLL on first');
  });
});

describe('loadConfig — FORM_101_SIGNER (MUT-1903)', () => {
  it('upload by default; in-app signing only with FORM_101_SIGNER_A; production upload needs the CA bundle', () => {
    expect(loadConfig(base).FORM_101_SIGNER).toBe('upload');
    expect(() => loadConfig({ ...base, FORM_101_SIGNER: 'inApp' })).toThrow('FORM_101_SIGNER_A');
    expect(loadConfig({ ...base, FORM_101_SIGNER: 'inApp', FORM_101_SIGNER_A: 'true' }).FORM_101_SIGNER).toBe('inApp');
  });
});

describe('loadConfig — PORTAL_ORIGIN is required where deployed (MUT-2243)', () => {
  it.each(['production', 'staging'])('refuses %s without PORTAL_ORIGIN, naming it', (env) => {
    expect(() => loadConfigRaw({ ...base, NODE_ENV: env })).toThrow(ConfigError);
    expect(() => loadConfigRaw({ ...base, NODE_ENV: env })).toThrow('PORTAL_ORIGIN');
  });

  it.each(['http://app.example.com', 'https://app.example.com/portal', 'https://app.example.com?x=1'])('refuses %s on production', (value) => {
    expect(() => loadConfigRaw({ ...base, NODE_ENV: 'production', PORTAL_ORIGIN: value })).toThrow('PORTAL_ORIGIN');
  });

  it.each(['production', 'staging'])('accepts a bare https origin on %s', (env) => {
    expect(loadConfigRaw({ ...base, NODE_ENV: env, PORTAL_ORIGIN: 'https://app.example.com' }).PORTAL_ORIGIN).toBe('https://app.example.com');
  });

  it.each(['development', 'test'])('leaves %s free of it', (env) => {
    expect(loadConfigRaw({ ...base, NODE_ENV: env }).PORTAL_ORIGIN).toBeUndefined();
  });
});

describe('loadConfig — Collections needs an approved country in production (MUT-2322, MUT-2326)', () => {
  it('is off by default, and on freely outside production', () => {
    expect(loadConfig(base).COLLECTIONS).toBe(false);
    for (const NODE_ENV of ['development', 'test', 'staging']) expect(loadConfig({ ...base, NODE_ENV, COLLECTIONS: 'true' }).COLLECTIONS).toBe(true);
  });

  it('production accepts it with Israel’s pack as shipped (approved, MUT-2326)', () => {
    expect(loadConfig({ ...base, NODE_ENV: 'production', COLLECTIONS: 'true' }).COLLECTIONS).toBe(true);
    expect(loadConfig({ ...base, NODE_ENV: 'production' }).COLLECTIONS).toBe(false);
  });

  it('production runs it once every country is approved, and refuses one that is not', () => {
    expect(() => collectionsConfig({ COLLECTIONS: true, NODE_ENV: 'production' }, () => [])).not.toThrow();
    expect(() => collectionsConfig({ COLLECTIONS: true, NODE_ENV: 'production' }, () => ['IL'])).toThrow(ConfigError);
  });
});

describe('loadConfig: Makhzan (MUT-2398)', () => {
  const makhzan = { MAKHZAN_URL: 'https://makhzan-api.example.test', MAKHZAN_SERVICE_KEY: 'mtb3a.not-a-real-key', MAKHZAN_WEBHOOK_SECRET: 'not-a-real-webhook-secret' };

  it('is off unless all three are set', () => {
    expect(loadConfig(base).MAKHZAN_URL).toBeUndefined();
    expect(loadConfig({ ...base, ...makhzan })).toMatchObject(makhzan);
    for (const name of Object.keys(makhzan)) expect(() => loadConfig({ ...base, ...makhzan, [name]: undefined })).toThrow(/MAKHZAN_URL, MAKHZAN_SERVICE_KEY and MAKHZAN_WEBHOOK_SECRET/);
  });

  it('takes the whole key, and never prints a wrong one', () => {
    const wrong = () => loadConfig({ ...base, ...makhzan, MAKHZAN_SERVICE_KEY: 'only-the-secret-part' });
    expect(wrong).toThrow(/mtb3a\.<secret>/);
    expect(wrong).not.toThrow(/only-the-secret-part/);
  });

  it('knows where Makhzan’s pages are, over https on production (MUT-2591)', () => {
    expect(loadConfig(base).MAKHZAN_PAGES_URL).toBe('https://makhzan.brmajiyat.com');
    expect(loadConfig({ ...base, MAKHZAN_PAGES_URL: 'http://localhost:5183' }).MAKHZAN_PAGES_URL).toBe('http://localhost:5183');
    expect(() => loadConfig({ ...base, NODE_ENV: 'production', MAKHZAN_PAGES_URL: 'http://localhost:5183' })).toThrow(/MAKHZAN_PAGES_URL: .*https only on production/);
  });

  it('speaks plain http to a local Makhzan only', () => {
    const local = { ...base, ...makhzan, MAKHZAN_URL: 'http://127.0.0.1:8798' };
    expect(loadConfig(local).MAKHZAN_URL).toBe(local.MAKHZAN_URL);
    expect(() => loadConfig({ ...local, NODE_ENV: 'production' })).toThrow(/MAKHZAN_URL: .*https only on production/);
  });
});

describe('loadConfig — the Team service switches (BAR-46, BAR-85, MUT-1893)', () => {
  const service = { TEAM_SERVICE_URL: 'https://team.example.com', TEAM_SERVICE_SECRET: 'team-service-test-secret' };

  it('are all off by default', () => {
    expect(loadConfig(base)).toMatchObject({ TEAM_RECONCILER_ENABLED: false, TEAM_CONFIRM: false, TEAM_PROFILE_LIST: false, TEAM_ACCESS: false, TEAM_NAMES: false });
  });

  it('TEAM_NAMES needs the job that sends them (MUT-2722)', () => {
    expect(() => loadConfig({ ...base, ...service, TEAM_NAMES: 'true' })).toThrow('TEAM_NAMES');
    expect(loadConfig({ ...base, ...service, TEAM_RECONCILER_ENABLED: 'true', TEAM_NAMES: 'true' }).TEAM_NAMES).toBe(true);
  });

  it('TEAM_BRAND is off by default, reads true or false only, and needs the job that sends names and logos (MUT-2862)', () => {
    const job = { ...base, ...service, TEAM_RECONCILER_ENABLED: 'true' };
    expect(loadConfig(job).TEAM_BRAND).toBe(false);
    expect(loadConfig({ ...job, TEAM_BRAND: 'false' }).TEAM_BRAND).toBe(false);
    expect(loadConfig({ ...job, TEAM_BRAND: 'true' }).TEAM_BRAND).toBe(true);
    expect(() => loadConfig({ ...job, TEAM_BRAND: 'yes' })).toThrow('TEAM_BRAND');
    expect(() => loadConfig({ ...base, ...service, TEAM_BRAND: 'true' })).toThrow('TEAM_BRAND');
  });

  it('TEAM_ACCESS needs the service, its key and the job that records which businesses are TEAM', () => {
    expect(() => loadConfig({ ...base, TEAM_ACCESS: 'true' })).toThrow('TEAM_ACCESS');
    expect(() => loadConfig({ ...base, ...service, TEAM_ACCESS: 'true' })).toThrow('TEAM_RECONCILER_ENABLED');
    expect(loadConfig({ ...base, ...service, TEAM_RECONCILER_ENABLED: 'true', TEAM_ACCESS: 'true' }).TEAM_ACCESS).toBe(true);
  });

  it('MALAFAT_MONEY_RIGHTS is off by default and needs TEAM_ACCESS (MUT-2856)', () => {
    const team = { ...base, ...service, TEAM_RECONCILER_ENABLED: 'true' };
    expect(loadConfig(base).MALAFAT_MONEY_RIGHTS).toBe(false);
    expect(() => loadConfig({ ...team, MALAFAT_MONEY_RIGHTS: 'true' })).toThrow('MALAFAT_MONEY_RIGHTS');
    expect(loadConfig({ ...team, TEAM_ACCESS: 'true', MALAFAT_MONEY_RIGHTS: 'true' }).MALAFAT_MONEY_RIGHTS).toBe(true);
  });
});

describe('loadConfig — SIGNUP_BARMAJIYAT_ONLY (MUT-2598)', () => {
  it('is off by default', () => {
    expect(loadConfig(base).SIGNUP_BARMAJIYAT_ONLY).toBe(false);
  });

  it('refuses to start without Sign in with Barmajiyat, which would leave no way to make an account', () => {
    expect(() => loadConfig({ ...base, SIGNUP_BARMAJIYAT_ONLY: 'true' })).toThrow('SIGNUP_BARMAJIYAT_ONLY');
    expect(loadConfig({ ...base, SIGNUP_BARMAJIYAT_ONLY: 'true', IDENTITY_PROJECT_ID: 'barmajiyat-identity' }).SIGNUP_BARMAJIYAT_ONLY).toBe(true);
  });
});

describe('loadConfig — BARMAJIYAT_REQUIRED', () => {
  const identity = { IDENTITY_PROJECT_ID: 'barmajiyat-identity' };
  it('is off by default, with no phone build asked', () => {
    expect(loadConfig(base)).toMatchObject({ BARMAJIYAT_REQUIRED: false });
    expect(loadConfig({ ...base, ...identity, BARMAJIYAT_REQUIRED: 'true' }).BARMAJIYAT_REQUIRED_IOS_FROM_BUILD).toBeUndefined();
  });
  it('takes a build per platform', () => {
    expect(loadConfig({ ...base, ...identity, BARMAJIYAT_REQUIRED: 'true', BARMAJIYAT_REQUIRED_IOS_FROM_BUILD: '60', BARMAJIYAT_REQUIRED_ANDROID_FROM_BUILD: '61' })).toMatchObject({ BARMAJIYAT_REQUIRED: true, BARMAJIYAT_REQUIRED_IOS_FROM_BUILD: 60, BARMAJIYAT_REQUIRED_ANDROID_FROM_BUILD: 61 });
  });
  it('refuses to start when nobody could link, or with a build while it is off', () => {
    expect(() => loadConfig({ ...base, BARMAJIYAT_REQUIRED: 'true' })).toThrow('IDENTITY_PROJECT_ID');
    expect(() => loadConfig({ ...base, ...identity, BARMAJIYAT_REQUIRED_IOS_FROM_BUILD: '60' })).toThrow('BARMAJIYAT_REQUIRED');
  });
  it.each(['IOS', 'ANDROID'])('refuses to start with only the %s build: a phone could name the other platform', (platform) => {
    expect(() => loadConfig({ ...base, ...identity, BARMAJIYAT_REQUIRED: 'true', [`BARMAJIYAT_REQUIRED_${platform}_FROM_BUILD`]: '60' })).toThrow('set both or neither');
  });
});

describe('loadConfig — CLIENT_ANSWERS_OFFICES (MUT-1851)', () => {
  const [one, two] = ['0b9a1c5e-5a55-4a3c-9d0e-6f1d2c3b4a5f', '1C9A1C5E-5A55-4A3C-9D0E-6F1D2C3B4A5F'];
  const offices = (value?: string) => loadConfig({ ...base, CLIENT_ANSWERS: 'true', ...(value === undefined ? {} : { CLIENT_ANSWERS_OFFICES: value }) }).CLIENT_ANSWERS_OFFICES;
  it('names nobody unless it says so, also with CLIENT_ANSWERS on', () => {
    expect([offices(), offices(''), offices(' , ')]).toEqual([[], [], []]);
  });
  it('takes organization ids, or `all`', () => {
    expect(offices(` ${one}, ${two} `)).toEqual([one, two!.toLowerCase()]);
    expect(offices('all')).toBe('all');
  });
  it('refuses to start on anything else', () => {
    for (const wrong of ['true', '*', 'ALL', `all,${one}`, `${one};${two}`]) expect(() => offices(wrong)).toThrow('CLIENT_ANSWERS_OFFICES');
  });
});
