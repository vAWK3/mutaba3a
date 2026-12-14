import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { ApiError } from '../../api/client';
import en from '../../i18n/en.json';
import ar from '../../i18n/ar.json';
import he from '../../i18n/he.json';
import { GENERIC, GENERIC_CODES, ISSUE_REFUSAL_KEYS, PROMPT_CODES, issueRefusalKey } from '../issueRefusals';

/**
 * MUT-1952: a code the issue path can answer with no entry in the portal's map fails here, so no refusal is ever silent.
 * The codes are read from the server's issuing sources (the routes and the services the issue calls).
 */
const server = (path: string) => readFileSync(resolve(process.cwd(), 'server/src', path), 'utf8');

/** The text between two markers of the route file. */
function between(text: string, from: string, to: string): string {
  const start = text.indexOf(from);
  const end = text.indexOf(to, start + from.length);
  expect(start, `${from} not found`).toBeGreaterThan(-1);
  expect(end, `${to} not found`).toBeGreaterThan(start);
  return text.slice(start, end);
}

/** `reason: 'X'`, `validationError('X'` and `new ApiError('X'` in a piece of source. */
const codesIn = (text: string): string[] => [...text.matchAll(/(?:reason: |validationError\(\s*|ApiError\(\s*)'([A-Z][A-Z0-9_]+)'/g)].map((m) => m[1]!);

const routes = server('routes/issuing.ts');
const issuePath = [
  between(routes, 'function allocationError(', '/** MUT-571/572: the Tax Authority connection'),
  between(routes, 'async function issueOne(', 'async function allocationMode('),
  server('issuing/compose.ts'),
  server('issuing/rules.ts'),
  server('issuing/jurisdictions.ts'),
  server('issuing/transfer.ts'),
  server('jurisdictions/il/allocation-number.ts'),
  server('jurisdictions/il/dealers.ts'),
];
const serverCodes = [...new Set(issuePath.flatMap(codesIn))].sort();

const lookup = (tree: unknown, key: string): unknown => key.split('.').reduce<unknown>((node, part) => (node as Record<string, unknown> | undefined)?.[part], tree);

describe('the issue path refusal map (MUT-1952)', () => {
  it('finds the server codes it should check', () => {
    expect(serverCodes.length).toBeGreaterThan(40);
    expect(serverCodes).toEqual(expect.arrayContaining(['ALLOCATION_HELD', 'ALLOCATION_REFUSED', 'TAX_AUTHORITY_UNAVAILABLE', 'ALLOCATION_GRANT_NUMBER_MOVED', 'FX_RATE_UNAVAILABLE', 'CUSTOMER_TAX_ID_REQUIRED']));
  });

  it('has an entry for every code the server raises on the issue path', () => {
    const missing = serverCodes.filter((code) => !(code in ISSUE_REFUSAL_KEYS));
    expect(missing).toEqual([]);
  });

  it('has an entry for the codes the middleware and the plan answer', () => {
    for (const code of ['TWO_FACTOR_SETUP_REQUIRED', 'PLAN_LIMIT', 'TAX_AUTHORITY_UNAVAILABLE', 'READ_ONLY_PROFILE', 'INTERNAL', 'NETWORK', 'RATE_LIMITED']) expect(ISSUE_REFUSAL_KEYS, code).toHaveProperty(code);
    expect(PROMPT_CODES).toContain('PLAN_LIMIT');
  });

  it('points every code at a message that exists in Arabic, English and Hebrew', () => {
    for (const [code, key] of Object.entries(ISSUE_REFUSAL_KEYS)) {
      for (const [name, tree] of [['en', en], ['ar', ar], ['he', he]] as const) expect(typeof lookup(tree, key), `${code} -> ${key} (${name})`).toBe('string');
    }
  });

  it('answers with the code\'s own message, the reason before the code, and the general failure for the unknown', () => {
    const err = (code: string, reason?: string) => new ApiError(422, code as never, 'x', reason ? { reason } : null);
    expect(issueRefusalKey(err('VALIDATION_FAILED', 'QUANTITY_INVALID'))).toBe('hosted.issue.refusals.QUANTITY_INVALID');
    expect(issueRefusalKey(err('VALIDATION_FAILED', 'ALLOCATION_REFUSED'))).toBe(GENERIC);
    expect(issueRefusalKey(err('SOMETHING_NEW'))).toBe(GENERIC);
  });

  it('lists the codes still on the general message', () => {
    expect(GENERIC_CODES).toContain('ALLOCATION_REFUSED');
    for (const code of GENERIC_CODES) expect(ISSUE_REFUSAL_KEYS[code]).toBe(GENERIC);
  });
});
