import catalogFile from './catalog.json' with { type: 'json' };
import type { ConsentRuleEntry } from './rules.js';

/**
 * MUT-1112 (epic MUT-1110, ADR-386): the one consent catalog. `catalog.json` beside this file is the canonical copy
 * (the server's image carries only `server/src`); the portal imports it from here and the phone keeps a byte-identical
 * copy pinned by sha256 (`scripts/__tests__/consent-catalog.test.ts`, the events.json pattern). How to add an ask or
 * bump a version: `docs/consent/README.md`.
 *
 * Validated when this module loads, so a broken catalog stops the server at boot rather than answering wrongly.
 */
export const CONSENT_SCOPES = ['person', 'device'] as const;
export const CONSENT_SURFACES = ['ios', 'android', 'portal'] as const;
export const CONSENT_PERMISSIONS = ['notifications'] as const;
/** Basel 2026-12-03: each list on a consent screen holds 3 to 4 items, never a paragraph. */
export const CONSENT_LIST_MIN = 3;
export const CONSENT_LIST_MAX = 4;
/** MUT-1253: plain points (an agreement's short sentences, no ✓/✕), 1 to 4 of them. */
export const CONSENT_POINTS_MIN = 1;
export const CONSENT_POINTS_MAX = 4;

export type ConsentScope = (typeof CONSENT_SCOPES)[number];
export type ConsentSurface = (typeof CONSENT_SURFACES)[number];

export interface ConsentEntry extends ConsentRuleEntry {
  readonly id: string;
  readonly scope: ConsentScope;
  readonly permission?: (typeof CONSENT_PERMISSIONS)[number];
  readonly surfaces: readonly ConsentSurface[];
  /** The picture above the title; none for a text-only ask (MUT-1253). */
  readonly illustration?: string;
  /** The small picture beside the ✕ list. */
  readonly motif?: string;
  /**
   * The ask's string ids. Either the two data lists (`taken` ✓ / `notTaken` ✕, together, 3 to 4 each), or plain
   * `points` (MUT-1253: 1 to 4 short sentences, for an agreement rather than a data ask), or both.
   * MUT-2318 (ADR-724): absent on a consent the engine never asks (`marketing_email`: asked on the sign-up screen and
   * changed from the mail settings); such an entry has no illustration or motif either.
   */
  readonly strings?: {
    readonly title: string;
    readonly taken?: readonly string[];
    readonly notTaken?: readonly string[];
    readonly points?: readonly string[];
    readonly accept: string;
    readonly decline: string;
  };
}

export interface ConsentCatalog {
  readonly version: string;
  readonly consents: readonly ConsentEntry[];
}

const ID = /^[a-z][a-z0-9_]{1,47}$/;
const STRING_ID = /^[a-z][A-Za-z0-9]*(\.[a-z][A-Za-z0-9]*)+$/;
const ASSET_KEY = /^[a-z][a-z0-9_]*$/;
const SEMVER = /^\d+\.\d+\.\d+$/;
const ENTRY_KEYS = ['id', 'version', 'history', 'scope', 'permission', 'surfaces', 'illustration', 'motif', 'strings', 'reask'];
const STRING_KEYS = ['title', 'taken', 'notTaken', 'points', 'accept', 'decline'];

const isInt = (v: unknown): v is number => typeof v === 'number' && Number.isInteger(v) && v >= 1;
const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

/** Every problem with a catalog, as readable lines; empty means valid. Exported for the catalog test. */
export function catalogProblems(raw: unknown): string[] {
  const problems: string[] = [];
  if (!isRecord(raw)) return ['the catalog is not an object'];
  if (typeof raw.version !== 'string' || !SEMVER.test(raw.version)) problems.push('version must be a semver string');
  if (!Array.isArray(raw.consents) || raw.consents.length === 0) return [...problems, 'consents must be a non-empty list'];
  const ids = new Set<string>();
  const stringIds = new Set<string>();
  for (const [index, entry] of raw.consents.entries()) {
    const at = isRecord(entry) && typeof entry.id === 'string' ? entry.id : `consents[${index}]`;
    if (!isRecord(entry)) {
      problems.push(`${at}: not an object`);
      continue;
    }
    for (const key of Object.keys(entry)) if (!ENTRY_KEYS.includes(key)) problems.push(`${at}: unknown key ${key}`);
    if (typeof entry.id !== 'string' || !ID.test(entry.id)) problems.push(`${at}: id must be snake_case, up to 48 characters`);
    else if (ids.has(entry.id)) problems.push(`${at}: duplicate id`);
    else ids.add(entry.id);
    if (!isInt(entry.version)) problems.push(`${at}: version must be a positive integer`);
    if (!Array.isArray(entry.history) || !entry.history.every(isInt)) problems.push(`${at}: history must be a list of positive integers`);
    else {
      if (new Set(entry.history).size !== entry.history.length) problems.push(`${at}: history repeats a version`);
      if (isInt(entry.version) && entry.history.some((v) => v >= (entry.version as number))) problems.push(`${at}: every history version must be older than version`);
    }
    if (!CONSENT_SCOPES.includes(entry.scope as ConsentScope)) problems.push(`${at}: scope must be person or device`);
    if (entry.permission !== undefined && !CONSENT_PERMISSIONS.includes(entry.permission as 'notifications')) problems.push(`${at}: unknown permission`);
    if (entry.permission !== undefined && entry.scope !== 'device') problems.push(`${at}: an OS permission is per device (scope device)`);
    if (!Array.isArray(entry.surfaces) || entry.surfaces.length === 0 || !entry.surfaces.every((s) => CONSENT_SURFACES.includes(s as ConsentSurface)) || new Set(entry.surfaces).size !== entry.surfaces.length) {
      problems.push(`${at}: surfaces must be distinct ios, android or portal`);
    }
    if (entry.scope === 'device' && Array.isArray(entry.surfaces) && entry.surfaces.includes('portal')) problems.push(`${at}: a device-scope ask has no portal surface`);
    for (const key of ['illustration', 'motif'] as const) if (entry[key] !== undefined && (typeof entry[key] !== 'string' || !ASSET_KEY.test(entry[key] as string))) problems.push(`${at}: ${key} must be an asset key`);
    if (entry.strings !== undefined) problems.push(...stringProblems(at, entry.strings, stringIds));
    else if (entry.illustration !== undefined || entry.motif !== undefined) problems.push(`${at}: an entry without strings is never shown, so it has no illustration or motif`);
    const reask = entry.reask;
    if (!reaskOk(reask)) {
      problems.push(`${at}: reask must be { accepted: never, declinedOlderVersion: once | never, declinedPromptAfterDays?: whole days ≥ 1 }`);
    }
  }
  return problems;
}

/** MUT-778: `declinedPromptAfterDays` is optional; when present, a whole number of days from 1. */
function reaskOk(reask: unknown): boolean {
  if (!isRecord(reask) || reask.accepted !== 'never' || (reask.declinedOlderVersion !== 'once' && reask.declinedOlderVersion !== 'never')) return false;
  const days = reask.declinedPromptAfterDays;
  if (days !== undefined && !(typeof days === 'number' && Number.isInteger(days) && days >= 1)) return false;
  return Object.keys(reask).every((key) => ['accepted', 'declinedOlderVersion', 'declinedPromptAfterDays'].includes(key));
}

function stringProblems(at: string, strings: unknown, seen: Set<string>): string[] {
  if (!isRecord(strings)) return [`${at}: strings must be an object`];
  const problems: string[] = [];
  const one = (name: string, value: unknown) => {
    if (typeof value !== 'string' || !STRING_ID.test(value)) problems.push(`${at}: strings.${name} must be a string id like usage.title`);
    else if (seen.has(value)) problems.push(`${at}: strings.${name} repeats ${value}`);
    else seen.add(value);
  };
  const list = (name: string, min: number, max: number) => {
    const items = strings[name];
    if (!Array.isArray(items) || items.length < min || items.length > max) problems.push(`${at}: strings.${name} must hold ${min} to ${max} items`);
    else items.forEach((item, i) => one(`${name}[${i}]`, item));
  };
  for (const key of Object.keys(strings)) if (!STRING_KEYS.includes(key)) problems.push(`${at}: unknown string key ${key}`);
  const lists = strings.taken !== undefined || strings.notTaken !== undefined;
  if (lists && (strings.taken === undefined || strings.notTaken === undefined)) problems.push(`${at}: strings.taken and strings.notTaken go together`);
  if (!lists && strings.points === undefined) problems.push(`${at}: strings needs points or the taken and notTaken lists`);
  one('title', strings.title);
  if (strings.taken !== undefined) list('taken', CONSENT_LIST_MIN, CONSENT_LIST_MAX);
  if (strings.notTaken !== undefined) list('notTaken', CONSENT_LIST_MIN, CONSENT_LIST_MAX);
  if (strings.points !== undefined) list('points', CONSENT_POINTS_MIN, CONSENT_POINTS_MAX);
  one('accept', strings.accept);
  one('decline', strings.decline);
  return problems;
}

/** The catalog, checked. Throws with every problem listed. */
export function parseCatalog(raw: unknown): ConsentCatalog {
  const problems = catalogProblems(raw);
  if (problems.length > 0) throw new Error(`consent catalog is invalid:\n- ${problems.join('\n- ')}`);
  return raw as ConsentCatalog;
}

export const CONSENT_CATALOG: ConsentCatalog = parseCatalog(catalogFile);

export function consentEntry(id: string, catalog: ConsentCatalog = CONSENT_CATALOG): ConsentEntry | null {
  return catalog.consents.find((c) => c.id === id) ?? null;
}

/** The person-scope consents, in catalog order: the ones whose answer the server keeps. */
export function personConsents(catalog: ConsentCatalog = CONSENT_CATALOG): readonly ConsentEntry[] {
  return catalog.consents.filter((c) => c.scope === 'person');
}

/** MUT-2318 (ADR-724): the engine asks an entry only when it has strings; one without is recorded by its own routes. */
export function askedByEngine(entry: ConsentEntry): boolean {
  return entry.strings !== undefined;
}

/** The versions a client may still answer: the current one and those in `history`. */
export function answerableVersions(entry: ConsentEntry): readonly number[] {
  return [entry.version, ...entry.history];
}
