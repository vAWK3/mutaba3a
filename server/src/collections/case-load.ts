import { todayIn } from '../dates.js';
import { overdueItemsOf, type OverdueItem } from '../reminders/customer-reminder.js';
import type { CustomerReminderLogRecord, LedgerStore, Organization } from '../repositories/ports.js';
import { caseOf, type CaseFacts, type CaseThresholds, type CaseView } from './case.js';
import { levelOf, type EffectivePolicy } from './policy.js';
import type { CaseEvidenceKind } from './records.js';
import type { CaseRules } from './rules.js';
import { oldestDueOf } from './sequences.js';

/**
 * MUT-2323: the reads a collection file's view needs (each one indexed): the overdue facts, the contact log, an active
 * fee agreement, an accepted quote, evidence that is uploaded and clean, and the decisions row. Null where the
 * profile's country has no collection file, or the customer is on Reminders only (MUT-2338).
 */
export function thresholdsOf(rules: CaseRules, policy: EffectivePolicy): CaseThresholds {
  const own = policy.record;
  return {
    minDaysOverdue: own?.caseMinDaysOverdue ?? rules.minDaysOverdue,
    minAmount: own?.caseMinAmount ? Object.fromEntries(Object.entries(own.caseMinAmount).map(([currency, minor]) => [currency, BigInt(minor)])) : rules.minAmount,
    minAttempts: own?.caseMinAttempts ?? rules.minAttempts,
  };
}

export async function caseViewOf(
  store: LedgerStore,
  organization: Organization,
  policy: EffectivePolicy,
  input: { customerId: string; currency: string; now: Date; overdue?: OverdueItem[]; log?: readonly CustomerReminderLogRecord[] },
): Promise<CaseView | null> {
  const rules = policy.rules.case;
  if (!rules) return null;
  const { customerId, currency, now } = input;
  // MUT-2338: a customer on Reminders only has no collection file (what was attached and logged stays).
  if (levelOf(await store.customers.collectionLevelOf(organization.id, customerId), policy).level === 'REMINDERS') return null;
  const [overdue, log, agreements, evidence, decision] = await Promise.all([
    input.overdue ? Promise.resolve(input.overdue) : overdueItemsOf(store, organization, customerId, currency, now),
    input.log ? Promise.resolve(input.log) : store.customerReminders.logOf(organization.id, customerId, currency),
    rules.agreementSources.feeAgreement ? store.agreements.list(organization.id, { customerId, status: 'ACTIVE' }, { limit: 1, cursor: null }) : Promise.resolve({ items: [] }),
    store.caseEvidence.listOf(organization.id, customerId, currency),
    store.collectionCases.get(organization.id, customerId, currency),
  ]);
  const hasFeeAgreement = agreements.items.length > 0;
  const hasAcceptedQuote = !hasFeeAgreement && rules.agreementSources.acceptedQuote ? await acceptedQuoteOf(store, organization.id, customerId) : false;
  const facts: CaseFacts = {
    currency,
    today: todayIn(organization.timezone, now),
    timezone: organization.timezone,
    oldestDueOn: oldestDueOf(overdue),
    outstandingMinor: overdue.reduce((sum, i) => sum + i.outstandingMinor, 0n),
    log,
    prelegalDeadlineDays: policy.stages.find((s) => s.key === 'prelegal')?.deadlineDays ?? null,
    hasFeeAgreement,
    hasAcceptedQuote,
    hasServiceDocument: overdue.some((i) => i.document !== null && rules.serviceProofDocTypes.includes(i.document.docType)),
    evidenceKinds: new Set<CaseEvidenceKind>(evidence.filter((e) => e.file.status === 'READY' && e.file.scanStatus === 'CLEAN').map((e) => e.evidence.kind)),
    decision,
  };
  return caseOf(rules, thresholdsOf(rules, policy), facts, (at) => todayIn(organization.timezone, at));
}

/** A quote of this customer's that the customer accepted (MUT-2010), or an owner marked accepted. */
async function acceptedQuoteOf(store: LedgerStore, organizationId: string, customerId: string): Promise<boolean> {
  const quotes = await store.issuing.list(organizationId, { docType: 'QUOTE', customerId }, { limit: 100, cursor: null });
  if (quotes.items.length === 0) return false;
  return (await store.quoteLinks.acceptancesOf(organizationId, quotes.items.map((q) => q.id))).size > 0;
}
