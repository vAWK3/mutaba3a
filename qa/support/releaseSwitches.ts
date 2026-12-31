/**
 * The `/v1/me` features production shows everyone after the next release, for the stubbed portal's flows. Read from the
 * same two files the local API starts with (MUT-1950): server/.env.prod-flags (production.tfvars; written by
 * qa/support/prod-flags.mjs, here too when it is missing) and server/.env.next-release-flags.
 * QA_RELEASE_SWITCHES=off leaves a flow with only what its stub names; QA_RELEASE_SWITCHES=a,b turns on just those.
 */
import { existsSync, readFileSync } from 'node:fs';
import { productionFlagsEnv } from './prod-flags.mjs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseEnv } from 'node:util';

const SERVER = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'server');
/** On in production, but /v1/me shows them only to some people, so a stub says who has them. */
const PER_PERSON = new Set(['payroll', 'form_101', 'form_101_sign_in_app', 'general_ledger', 'invoice_inbox', 'invoice_copies']);

/** Features whose switch has another name; `true` = no switch, always on. */
const SWITCH_OF: Record<string, string | true> = { moments: 'MOMENTS_ENGINE', support: 'SUPPORT_DESK_ENABLED', bill_search: 'SECTION_TOOLS', expense_events: true };

const envFile = (name: string) => {
  const file = path.join(SERVER, name);
  return existsSync(file) ? parseEnv(readFileSync(file, 'utf8')) : {};
};

export function releaseSwitches(): string[] {
  const asked = process.env.QA_RELEASE_SWITCHES;
  if (asked === 'off') return [];
  if (asked) return asked.split(',').filter(Boolean);
  if (!existsSync(path.join(SERVER, '.env.prod-flags'))) productionFlagsEnv();
  const flags = { ...envFile('.env.prod-flags'), ...envFile('.env.next-release-flags') };
  const route = readFileSync(path.join(SERVER, 'src', 'routes', 'me.ts'), 'utf8');
  const names = new Set([...route.matchAll(/features\.push\('([a-z0-9_]+)'\)/g)].map((match) => match[1]!));
  const on = (name: string) => {
    const flag = SWITCH_OF[name] ?? name.toUpperCase();
    return flag === true || flags[flag] === 'true';
  };
  return [...names].filter((name) => !PER_PERSON.has(name) && on(name)).sort();
}

/** ADR-811: whether GET /v1/billing says nobody can pay, as the release will. QA_PAYMENTS_OPEN=true opens them. */
export function paymentsClosedAsReleased(): boolean {
  if (process.env.QA_PAYMENTS_OPEN) return process.env.QA_PAYMENTS_OPEN !== 'true';
  if (!existsSync(path.join(SERVER, '.env.prod-flags'))) productionFlagsEnv();
  return { ...envFile('.env.prod-flags'), ...envFile('.env.next-release-flags') }.PAYMENTS_OPEN !== 'true';
}
