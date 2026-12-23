import { addDays, daysBetween, type IsoDate } from '../dates.js';
import type { CustomerReminderLogRecord } from '../repositories/ports.js';
import type { CaseEvidenceKind, CollectionCaseRecord } from './records.js';
import type { CaseRules } from './rules.js';

/**
 * MUT-2323 (epic MUT-2321, plan T4/T5): whether a collection file is ready, and its checklist, pure. Nothing is filled
 * in by the person: each item is met by facts MTB3A already holds (a fee agreement, an accepted quote, an issued tax
 * invoice, the contact log) or by evidence they attached. Ready = days overdue, outstanding and attempts at their
 * minimums, and not dismissed; the checklist is shown, not required (the person may still act). Never legal advice.
 */
export const CASE_ITEMS = ['agreement', 'service_proof', 'attempts', 'prelegal'] as const;
export type CaseItem = (typeof CASE_ITEMS)[number];
export type CaseSource = 'agreement' | 'quote' | 'document' | 'evidence' | 'log';

export interface ChecklistItem {
  item: CaseItem;
  state: 'met' | 'missing';
  /** What met it; null while missing. */
  source: CaseSource | null;
}

export interface CaseThresholds {
  minDaysOverdue: number;
  minAmount: Readonly<Record<string, bigint>>;
  minAttempts: number;
}

export interface CaseFacts {
  currency: string;
  today: IsoDate;
  timezone: string;
  /** The oldest overdue due day in this currency; null: nothing overdue. */
  oldestDueOn: IsoDate | null;
  outstandingMinor: bigint;
  /** Live contact-log rows of this customer in this currency (sends and logged contacts). */
  log: readonly CustomerReminderLogRecord[];
  /** The pre-legal step's pay-by days (the policy's), null when the policy has no pre-legal step. */
  prelegalDeadlineDays: number | null;
  hasFeeAgreement: boolean;
  hasAcceptedQuote: boolean;
  /** An overdue Owed carries an issued document of the pack's `serviceProofDocTypes`. */
  hasServiceDocument: boolean;
  evidenceKinds: ReadonlySet<CaseEvidenceKind>;
  decision: CollectionCaseRecord | null;
}

export interface CaseView {
  available: true;
  ready: boolean;
  daysOverdue: number;
  attempts: number;
  checklist: ChecklistItem[];
  dismissedUntil: IsoDate | null;
  actedAt: Date | null;
  lastExportedAt: Date | null;
  /** The ceiling in force today in this currency (minor units), or null where the pack has none for it. */
  smallClaimsCeilingMinor: bigint | null;
}

/** Ready, and not taken further since this sequence started (an act before a reopen does not count). */
export function caseOpenFor(view: CaseView | null, sequence: { startedAt: Date }): boolean {
  return view !== null && view.ready && (view.actedAt === null || view.actedAt.getTime() < sequence.startedAt.getTime());
}

const met = (item: CaseItem, source: CaseSource): ChecklistItem => ({ item, state: 'met', source });
const missing = (item: CaseItem): ChecklistItem => ({ item, state: 'missing', source: null });

/** The ceiling step in force on `today` for `currency`, or null. */
export function ceilingOn(rules: CaseRules, currency: string, today: IsoDate): bigint | null {
  const steps = rules.smallClaimsCeiling.filter((s) => s.currency === currency && s.from <= today).sort((a, b) => a.from.localeCompare(b.from));
  return steps.at(-1)?.minor ?? null;
}

export function caseOf(rules: CaseRules, thresholds: CaseThresholds, facts: CaseFacts, dayOf: (at: Date) => IsoDate): CaseView {
  const { today, decision } = facts;
  const daysOverdue = facts.oldestDueOn === null ? 0 : Math.max(0, daysBetween(facts.oldestDueOn, today));
  const attempts = facts.log.length;
  const agreement = rules.agreementSources.feeAgreement && facts.hasFeeAgreement ? met('agreement', 'agreement') : rules.agreementSources.acceptedQuote && facts.hasAcceptedQuote ? met('agreement', 'quote') : facts.evidenceKinds.has('AGREEMENT') ? met('agreement', 'evidence') : missing('agreement');
  const service = facts.hasServiceDocument ? met('service_proof', 'document') : facts.evidenceKinds.has('SERVICE_PROOF') ? met('service_proof', 'evidence') : missing('service_proof');
  const attemptsItem = attempts >= thresholds.minAttempts ? met('attempts', 'log') : missing('attempts');
  const checklist = [agreement, service, attemptsItem, prelegalItem(rules, facts, dayOf)];
  const dismissed = decision?.dismissedUntil != null && decision.dismissedUntil > today;
  const minAmount = thresholds.minAmount[facts.currency] ?? 0n;
  const ready = facts.oldestDueOn !== null && facts.outstandingMinor > 0n && daysOverdue >= thresholds.minDaysOverdue && facts.outstandingMinor >= minAmount && attempts >= thresholds.minAttempts && !dismissed;
  return { available: true, ready, daysOverdue, attempts, checklist, dismissedUntil: dismissed ? decision!.dismissedUntil : null, actedAt: decision?.actedAt ?? null, lastExportedAt: decision?.lastExportedAt ?? null, smallClaimsCeilingMinor: ceilingOn(rules, facts.currency, today) };
}

/** Met when the pre-legal step went out and its pay-by days have passed, with proof of posting where the pack wants it. */
function prelegalItem(rules: CaseRules, facts: CaseFacts, dayOf: (at: Date) => IsoDate): ChecklistItem {
  if (facts.prelegalDeadlineDays === null) return missing('prelegal');
  const sent = facts.log.filter((r) => r.stage === 'prelegal').map((r) => dayOf(r.remindedAt)).sort();
  const first = sent[0];
  if (first === undefined || addDays(first, facts.prelegalDeadlineDays) > facts.today) return missing('prelegal');
  if (!rules.prelegalNeedsPostalReceipt) return met('prelegal', 'log');
  if (facts.log.some((r) => r.channel === 'LETTER' && r.registered === true)) return met('prelegal', 'log');
  return facts.evidenceKinds.has('POSTAL_RECEIPT') ? met('prelegal', 'evidence') : missing('prelegal');
}
