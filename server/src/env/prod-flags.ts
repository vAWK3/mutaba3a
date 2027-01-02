/**
 * MUT-1950: local dev and QA start like production. Production's feature flags are Terraform variables
 * (variables.tf, set in production.tfvars) that main.tf and the per-feature .tf files turn into API environment
 * variables. This module reads those files and derives the API environment production runs with; the CLI
 * (server/scripts/prod-flags-env.ts) writes it to server/.env.prod-flags.
 *
 * Only boolean flag variables are read. Secrets, hosts and sizes in production.tfvars are never copied.
 * External services map to their local stand-ins (LOCAL_STAND_INS), never just off.
 */

export interface TfVariable {
  name: string;
  type: string;
  defaultValue: string | undefined;
}

/** Every `variable "x" { ... }` block with its type and default (only the first line of a default is read). */
export function parseVariables(hcl: string): TfVariable[] {
  const out: TfVariable[] = [];
  const blocks = hcl.split(/^variable\s+"/m).slice(1);
  for (const block of blocks) {
    const name = /^([a-z0-9_]+)"/.exec(block)?.[1];
    if (!name) continue;
    const body = block.split(/^}/m)[0] ?? '';
    const type = /^\s*type\s*=\s*(\S+)/m.exec(body)?.[1] ?? 'string';
    const defaultValue = /^\s*default\s*=\s*(.+?)\s*$/m.exec(body)?.[1];
    out.push({ name, type, defaultValue });
  }
  return out;
}

/** Uncommented `name = true|false` lines of a tfvars file. Anything else (strings, numbers, heredocs) is ignored. */
export function parseTfvarsBooleans(text: string): Record<string, boolean> {
  const out: Record<string, boolean> = {};
  for (const line of text.split('\n')) {
    const match = /^([a-z0-9_]+)\s*=\s*(true|false)\s*(?:#.*)?$/.exec(line.trim());
    if (match) out[match[1]!] = match[2] === 'true';
  }
  return out;
}

/**
 * Terraform variable -> API environment variable, found in the .tf files:
 *   cond ? { ENV = "true" } : {}          cond ? {} : { ENV = "false" }
 *   ENV = var.x ? "true" : "false"        name = "ENV" ... value = var.x ? "true" : "false"
 *   ENV = tostring(var.x)
 * A condition with several terms (`local.a && var.b`) maps the LAST variable in it; the earlier ones are
 * REQUIRES below.
 */
export function discoverMappings(tfSources: string[]): Record<string, string> {
  const out: Record<string, string> = {};
  const add = (variable: string | undefined, env: string | undefined) => {
    if (variable && env && !(variable in out)) out[variable] = env;
  };
  for (const src of tfSources) {
    for (const m of src.matchAll(/([^\n?]*)\?\s*\{\s*([A-Z][A-Z0-9_]+)\s*=\s*"true"\s*\}\s*:\s*\{\s*\}/g)) {
      add([...m[1]!.matchAll(/var\.([a-z0-9_]+)/g)].pop()?.[1], m[2]);
    }
    for (const m of src.matchAll(/var\.([a-z0-9_]+)\s*\?\s*\{\s*\}\s*:\s*\{\s*([A-Z][A-Z0-9_]+)\s*=\s*"false"\s*\}/g)) add(m[1], m[2]);
    for (const m of src.matchAll(/([A-Z][A-Z0-9_]+)\s*=\s*var\.([a-z0-9_]+)\s*\?\s*"true"\s*:\s*"false"/g)) add(m[2], m[1]);
    for (const m of src.matchAll(/name\s*=\s*"([A-Z][A-Z0-9_]+)"\s*\n\s*value\s*=\s*var\.([a-z0-9_]+)\s*\?\s*"true"\s*:\s*"false"/g)) add(m[2], m[1]);
    for (const m of src.matchAll(/([A-Z][A-Z0-9_]+)\s*=\s*tostring\(var\.([a-z0-9_]+)\)/g)) add(m[2], m[1]);
  }
  return out;
}

/** Flags the .tf files only reach through a local (`local.x = var.y && ...`), so discoverMappings cannot see them. */
export const LOCAL_BACKED_MAPPINGS: Record<string, string> = {
  server_ocr_enabled: 'SERVER_OCR', // receipt_ocr.tf: local.ocr_enabled
  bank_statements_enabled: 'BANK_STATEMENTS', // bank_statements.tf: local.statements_enabled
  invoice_inbox_enabled: 'INVOICE_INBOX', // income_invoices.tf: local.invoice_inbox_enabled
  receipt_ai_enabled: 'RECEIPT_AI', // receipt_ai.tf: local.ai_enabled
  email_receipts: 'EMAIL_RECEIPTS', // email_receipts.tf: local.email_receipts_on
  invoice_copies: 'INVOICE_COPIES', // income_invoices.tf: local.invoice_copies_on
  document_sms: 'DOCUMENT_SMS', // sms.tf: local.sms_on
};

/** A flag the API only honours when these are on too (Terraform builds the env behind the same condition). */
export const REQUIRES: Record<string, string[]> = {
  bank_statements_enabled: ['server_ocr_enabled'],
  invoice_inbox_enabled: ['server_ocr_enabled'],
  invoice_inbox_for_all: ['invoice_inbox_enabled'],
  invoice_copies: ['invoice_inbox_enabled'],
  receipt_ai_enabled: ['server_ocr_enabled'],
  statement_ai_enabled: ['receipt_ai_enabled', 'bank_statements_enabled'],
  email_receipts_all_paid: ['email_receipts'],
  books_check_public: ['books_check'],
};

/**
 * Boolean Terraform variables that never become an API feature flag: infrastructure, jobs-only switches, rollout of
 * the stack itself. Adding a boolean variable to variables.tf fails the drift test until it is mapped or listed here.
 */
export const NOT_API_FLAGS: Record<string, string> = {
  db_backup_enabled: 'infrastructure',
  deletion_protection: 'infrastructure',
  enable_uptime_check: 'infrastructure',
  scheduler_paused: 'infrastructure',
  api_public: 'infrastructure',
  live_label: 'infrastructure',
  legacy_stack: 'infrastructure',
  previous_stack: 'infrastructure',
  legacy_forwarder: 'infrastructure',
  registry_cleanup_dry_run: 'infrastructure',
  auth_log_bucket_locked: 'infrastructure',
  auth_log_archive: 'infrastructure',
  israel_backup_enabled: 'infrastructure',
  comeback_mail_enabled: 'scheduler job only (main.tf comeback_mail); the route is always mounted',
  monthly_summary_mail_enabled: 'scheduler job only (main.tf monthly_summary_mail)',
  tax_authority_reminders_enabled: 'scheduler job only (main.tf tax_authority_reminders)',
  team_reconciler_enabled: 'scheduler job only (team_reconciler.tf); sets TEAM_RECONCILER_ENABLED beside TEAM_SERVICE_URL and a secret that have no local stand-in, so a local run keeps it off (404)',
  team_brand: 'part of the Team reconciler job, which stays off locally; TEAM_BRAND stays off with it (no name or logo is sent)',
  team_names: 'part of the Team reconciler job, which stays off locally; TEAM_NAMES stays off with it (no name is sent)',
  team_confirm: 'needs the Team service and its secret, which have no local stand-in; TEAM_CONFIRM stays off locally (/v1/team/* answers 404)',
  team_profile_list: 'needs the Team service and its secret, which have no local stand-in; TEAM_PROFILE_LIST stays off locally (the list is MTB3A’s own)',
  team_access: 'needs the Team service and its secret, which have no local stand-in; TEAM_ACCESS stays off locally (MTB3A’s own memberships decide)',
  sentry_enabled: 'telemetry: local runs never report (SENTRY_ENABLED=false), whatever production says',
  accountant_plan_enabled: 'retired in the API (MUT-1724): ACCOUNTANT_PLAN is no longer read',
  oauth_enabled: 'mounts the OAUTH_DERIVE_KEY secret; the local stand-in below supplies a throwaway key',
  issuing_signing_key: 'a Cloud KMS key; the local stand-in below signs with the development authority (ISSUING_SIGNER=dev)',
  stripe_enabled: 'Stripe secrets and webhook; NO LOCAL FAKE (see NO_LOCAL_FAKE)',
  support_ai_drafts: 'Claude through a key; NO LOCAL FAKE (see NO_LOCAL_FAKE)',
  billing_engine_enabled: 'needs Stripe, two service secrets and the billing service; NO LOCAL FAKE (see NO_LOCAL_FAKE)',
};

/**
 * Production services with no local fake in the API. They stay off locally (unset) until a developer supplies a
 * sandbox credential in .env; the generated file lists them so nobody assumes they run.
 */
export const NO_LOCAL_FAKE: Record<string, string> = {
  stripe_enabled: 'Stripe: no STRIPE_SECRET_KEY locally; billing runs only on a sandbox key (qa/support/billing-live.mjs)',
  support_ai_drafts: 'Support AI drafts: SUPPORT_AI_DRAFTS_ENABLED stays off; it needs RECEIPT_AI_ANTHROPIC_API_KEY or Vertex',
  billing_engine_enabled: 'Billing engine: BILLING_ENGINE stays off; it needs STRIPE_SECRET_KEY, and its own tests run it on a fake card processor',
};

/** Telemetry stays off locally, whatever production says. */
export const TELEMETRY_OFF: Record<string, string> = { SENTRY_ENABLED: 'false', POSTHOG_ENABLED: 'false' };

export interface ProductionFlags {
  /** API environment variable -> 'true' | 'false', exactly what production runs with. */
  flags: Record<string, string>;
  /** Terraform variable -> its effective boolean (after REQUIRES). */
  effective: Record<string, boolean>;
  /** Terraform variable -> API environment variable. */
  mapping: Record<string, string>;
  /** Boolean variables with no mapping and no NOT_API_FLAGS entry: the drift test fails while this is not empty. */
  unmapped: string[];
}

export function productionFlags(input: { variablesTf: string; tfSources: string[]; tfvarsBooleans: Record<string, boolean> }): ProductionFlags {
  const variables = parseVariables(input.variablesTf).filter((v) => v.type === 'bool');
  const mapping = Object.fromEntries(Object.entries({ ...discoverMappings(input.tfSources), ...LOCAL_BACKED_MAPPINGS }).filter(([variable]) => !(variable in NOT_API_FLAGS)));
  const raw: Record<string, boolean> = {};
  for (const v of variables) raw[v.name] = input.tfvarsBooleans[v.name] ?? v.defaultValue === 'true';
  const effective: Record<string, boolean> = {};
  const resolve = (name: string): boolean => {
    if (name in effective) return effective[name]!;
    effective[name] = false; // breaks a cycle
    effective[name] = (raw[name] ?? false) && (REQUIRES[name] ?? []).every(resolve);
    return effective[name]!;
  };
  const flags: Record<string, string> = {};
  const unmapped: string[] = [];
  for (const v of variables) {
    const env = mapping[v.name];
    const on = resolve(v.name);
    if (env) flags[env] = String(on);
    else if (!(v.name in NOT_API_FLAGS)) unmapped.push(v.name);
  }
  return { flags, effective, mapping, unmapped };
}

/** One local stand-in: what production reaches for real, replaced by what runs on this machine. */
export interface StandIn {
  /** The production setting it replaces, for the file's comments. */
  replaces: string;
  /** Applies when this Terraform variable is on in production (or always, when absent). */
  when?: string;
  env: Record<string, string>;
}

export const LOCAL_PORTAL_ORIGIN = 'http://localhost:5173';

/**
 * External services map to the fakes the API already has (never to off). The shell, `.env` and the WIP file still win.
 * Stripe has no local fake: its keys stay unset and billing runs only where a sandbox key is supplied (qa/support/billing-live.mjs).
 */
export const LOCAL_STAND_INS: StandIn[] = [
  { replaces: 'mailer = "resend": the memory mailer, read at GET /admin/v1/dev-outbox; a cap of its own', env: { MAILER: 'memory', MAIL_DAILY_CAP: '100000' } },
  { replaces: 'telemetry: Sentry and PostHog never report from a local run', env: TELEMETRY_OFF },
  { replaces: 'document_send: links in the mail need the portal origin (else Send answers 503 MAILER_NOT_CONFIGURED)', when: 'document_send', env: { PORTAL_ORIGIN: LOCAL_PORTAL_ORIGIN } },
  { replaces: 'oauth_enabled: Secret Manager derive key; the issuer is the portal origin', when: 'oauth_enabled', env: { OAUTH_DERIVE_KEY: 'local-dev-oauth-derive-key-not-a-secret-0001', PORTAL_ORIGIN: LOCAL_PORTAL_ORIGIN } },
  { replaces: 'server_ocr_enabled: Cloud Run OCR service and Cloud Tasks; the local sidecar (server/ocr/run_local.sh), reads in process', when: 'server_ocr_enabled', env: { OCR_URL: 'http://127.0.0.1:8090' } },
  { replaces: 'receipt_ai_enabled: Claude on Vertex AI; the fake model (no network)', when: 'receipt_ai_enabled', env: { RECEIPT_AI_FAKE: 'true' } },
  { replaces: 'issuing_signing_key: Cloud KMS; the development authority', when: 'issuing_signing_key', env: { ISSUING_SIGNER: 'dev' } },
  { replaces: 'document_sms: the SMS provider; the memory transport', when: 'document_sms', env: { SMS_PROVIDER: 'memory' } },
  { replaces: 'email_receipts: the inbound mail Worker secret', when: 'email_receipts', env: { INBOUND_HMAC_SECRET: 'local-dev-inbound-hmac-secret-not-a-secret-01' } },
];

export const FLAGS_SECTION = '# --- production flags';
export const STAND_INS_SECTION = '# --- local stand-ins';

export function renderEnvFile(input: { production: ProductionFlags; source: string }): string {
  const lines = [
    '# Generated by server/scripts/prod-flags-env.ts (MUT-1950). Do not edit: `npm --prefix server run dev` rewrites it.',
    `# Source: ${input.source}. Only boolean feature flags are read; no secret from production.tfvars is copied.`,
    '',
    `${FLAGS_SECTION}: what the API runs with in production (lower priority than .env and the shell)`,
  ];
  for (const [name, value] of Object.entries(input.production.flags).sort(([a], [b]) => a.localeCompare(b))) lines.push(`${name}=${value}`);
  lines.push('', `${STAND_INS_SECTION}: external services run on their local fakes`);
  for (const standIn of LOCAL_STAND_INS) {
    if (standIn.when !== undefined && !input.production.effective[standIn.when]) continue;
    lines.push(`# ${standIn.replaces}`);
    for (const [name, value] of Object.entries(standIn.env)) lines.push(`${name}=${value}`);
  }
  const missing = Object.entries(NO_LOCAL_FAKE).filter(([variable]) => input.production.effective[variable]);
  if (missing.length > 0) {
    lines.push('', '# on in production, no local fake (off here):');
    for (const [, note] of missing) lines.push(`# - ${note}`);
  }
  lines.push('');
  return lines.join('\n');
}
