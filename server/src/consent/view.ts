import { ApiError } from '../errors.js';
import type { ConsentAnswerRecord, ConsentCountRecord, LedgerStore } from '../repositories/ports.js';
import { answerableVersions, askedByEngine, consentEntry, CONSENT_CATALOG, personConsents, type ConsentCatalog, type ConsentSurface } from './catalog.js';
import { shouldAsk, type ConsentChoice, type ConsentSource } from './rules.js';

/**
 * MUT-1112 (epic MUT-1110, ADR-386): what the routes and /v1/me say about consents, and how an answer is taken in.
 */
export interface ConsentState {
  id: string;
  version: number;
  answer: { version: number; choice: ConsentChoice; answeredAt: string } | null;
  ask: boolean;
}

/**
 * Each person-scope consent the engine asks, in catalog order, with the person's answer and `ask`. MUT-2318: a consent
 * the engine never asks (`marketing_email`) is left out, so no client shows a screen for it.
 */
export function consentStatesOf(answers: readonly ConsentAnswerRecord[], catalog: ConsentCatalog = CONSENT_CATALOG, now: Date = new Date()): ConsentState[] {
  return personConsents(catalog).filter(askedByEngine).map((entry) => {
    const answer = answers.find((a) => a.consentId === entry.id) ?? null;
    return {
      id: entry.id,
      version: entry.version,
      answer: answer ? { version: answer.version, choice: answer.choice, answeredAt: answer.answeredAt.toISOString() } : null,
      ask: shouldAsk(entry, answer, now),
    };
  });
}

/**
 * MUT-1253: the person said yes to consent `consentId` under its current version. An agreement (`receipt_ai`) is
 * checked this way: a yes under an older version is not enough once its wording changes, and a no is no agreement.
 */
export function acceptedCurrent(answers: readonly ConsentAnswerRecord[], consentId: string, catalog: ConsentCatalog = CONSENT_CATALOG): boolean {
  const entry = consentEntry(consentId, catalog);
  const answer = answers.find((a) => a.consentId === consentId);
  return entry !== null && answer !== undefined && answer.choice === 'yes' && answer.version === entry.version;
}

export async function consentStatesFor(store: Pick<LedgerStore, 'consents'>, userId: string): Promise<ConsentState[]> {
  return consentStatesOf(await store.consents.answersOf(userId));
}

export interface ConsentAnswerInput {
  version: number;
  choice: ConsentChoice;
  source: ConsentSource;
  surface: ConsentSurface;
}

/**
 * Checks an answer against the catalog: 404 for an unknown id; 422 for a version that is neither current nor in its
 * history, a surface the ask doesn't run on, or a `legacy` answer to a device-scope ask (a device keeps those itself).
 */
export function checkedEntry(consentId: string, input: ConsentAnswerInput, catalog: ConsentCatalog = CONSENT_CATALOG) {
  const entry = consentEntry(consentId, catalog);
  // MUT-2318: a consent the engine never asks is changed only by its own routes (marketing_email: the mail settings).
  if (!entry || !askedByEngine(entry)) throw new ApiError('NOT_FOUND', 'No such consent');
  if (!answerableVersions(entry).includes(input.version)) throw new ApiError('VALIDATION_FAILED', 'This version of the consent is not answerable', { field: 'version' });
  if (!entry.surfaces.includes(input.surface)) throw new ApiError('VALIDATION_FAILED', 'This consent is not asked on that surface', { field: 'surface' });
  if (entry.scope === 'device' && input.source === 'legacy') throw new ApiError('VALIDATION_FAILED', 'A device-scope consent takes no legacy answer', { field: 'source' });
  return entry;
}

/**
 * Takes one answer in. Person scope: the person's row (legacy only when none exists) and, for a new or changed prompt
 * answer, the counter, in one transaction; returns the consent's new state. Device scope: nothing about the person;
 * a prompt answer bumps the counter (the route's Idempotency-Key stops a retry from counting twice); returns null.
 */
export async function answerConsent(
  store: Pick<LedgerStore, 'consents'>,
  input: { userId: string; consentId: string; answer: ConsentAnswerInput; at: Date },
  catalog: ConsentCatalog = CONSENT_CATALOG,
): Promise<ConsentState | null> {
  const entry = checkedEntry(input.consentId, input.answer, catalog);
  if (entry.scope === 'device') {
    if (input.answer.source === 'prompt') await store.consents.countAnswer({ consentId: entry.id, version: input.answer.version, surface: input.answer.surface, choice: input.answer.choice });
    return null;
  }
  const { answer } = await store.consents.recordAnswer({ userId: input.userId, consentId: entry.id, ...input.answer, answeredAt: input.at });
  return consentStatesOf([answer], catalog).find((s) => s.id === entry.id)!;
}

/** Basel 2026-12-03 (ux.md): a count under this is shown as "<5", never as a number. */
export const CONSENT_COUNT_MIN_SHOWN = 5;

export interface OperatorConsentRow {
  consentId: string;
  version: number;
  current: boolean;
  surface: ConsentSurface;
  yes: number | null;
  no: number | null;
  yesRate: number | null;
}

/**
 * The operator's table: one row per consent, answerable version (newest first) and surface, every one present even at
 * zero. A count under CONSENT_COUNT_MIN_SHOWN is null, and the yes rate is null whenever either count is hidden (a
 * rate and one count would give the other away).
 */
export function operatorConsentRows(counts: readonly ConsentCountRecord[], catalog: ConsentCatalog = CONSENT_CATALOG): OperatorConsentRow[] {
  const countOf = (consentId: string, version: number, surface: string, choice: ConsentChoice) =>
    counts.find((c) => c.consentId === consentId && c.version === version && c.surface === surface && c.choice === choice)?.count ?? 0;
  const shown = (n: number) => (n < CONSENT_COUNT_MIN_SHOWN ? null : n);
  return catalog.consents.filter(askedByEngine).flatMap((entry) =>
    [...answerableVersions(entry)]
      .sort((a, b) => b - a)
      .flatMap((version) =>
        entry.surfaces.map((surface) => {
          const yes = countOf(entry.id, version, surface, 'yes');
          const no = countOf(entry.id, version, surface, 'no');
          const hidden = shown(yes) === null || shown(no) === null;
          return { consentId: entry.id, version, current: version === entry.version, surface, yes: shown(yes), no: shown(no), yesRate: hidden ? null : Math.round((yes / (yes + no)) * 1000) / 1000 };
        }),
      ),
  );
}
