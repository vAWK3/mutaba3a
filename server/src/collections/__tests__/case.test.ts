import { describe, expect, it } from 'vitest';
import { IL_COLLECTIONS } from '../../jurisdictions/il/collections.js';
import type { CustomerReminderLogRecord, ReminderChannel } from '../../repositories/ports.js';
import { caseOf, caseOpenFor, ceilingOn, type CaseFacts } from '../case.js';
import type { CaseEvidenceKind, CollectionStage } from '../records.js';

/**
 * MUT-2323 (plan T4/T5): a collection file's readiness and checklist, pure, on Israel's rules (60 days overdue, 500 ILS,
 * 3 contacts, the pre-legal notice needs proof of posting, the small-claims ceiling 39,900 ILS from 2026-01-01).
 */
const rules = IL_COLLECTIONS.case!;
const thresholds = { minDaysOverdue: rules.minDaysOverdue, minAmount: rules.minAmount, minAttempts: rules.minAttempts };
const dayOf = (at: Date) => at.toISOString().slice(0, 10);
let n = 0;
const row = (on: string, over: { channel?: ReminderChannel; stage?: CollectionStage; registered?: boolean } = {}): CustomerReminderLogRecord => ({
  id: `r${++n}`,
  organizationId: 'o',
  customerId: 'c',
  currency: 'ILS',
  receivableIds: [],
  channel: over.channel ?? 'WHATSAPP',
  messageLanguage: 'ar',
  remindedAt: new Date(`${on}T10:00:00Z`),
  remindedByUserId: 'u',
  sequenceId: over.stage ? 's' : null,
  stage: over.stage ?? null,
  registered: over.registered ?? null,
});
const facts = (over: Partial<CaseFacts> = {}): CaseFacts => ({
  currency: 'ILS',
  today: '2026-11-06',
  timezone: 'UTC',
  oldestDueOn: '2026-08-01',
  outstandingMinor: 118_000n,
  log: [row('2026-08-10'), row('2026-09-01'), row('2026-10-01')],
  prelegalDeadlineDays: 30,
  hasFeeAgreement: false,
  hasAcceptedQuote: false,
  hasServiceDocument: true,
  evidenceKinds: new Set<CaseEvidenceKind>(),
  decision: null,
  ...over,
});
const item = (view: ReturnType<typeof caseOf>, name: string) => view.checklist.find((c) => c.item === name);

describe('caseOf (MUT-2323)', () => {
  it('ready at the thresholds, each one short keeps it not ready', () => {
    expect(caseOf(rules, thresholds, facts(), dayOf)).toMatchObject({ available: true, ready: true, daysOverdue: 97, attempts: 3 });
    expect(caseOf(rules, thresholds, facts({ oldestDueOn: '2026-09-08' }), dayOf).ready).toBe(false); // 59 days
    expect(caseOf(rules, thresholds, facts({ oldestDueOn: '2026-09-07' }), dayOf).ready).toBe(true); // 60 days
    expect(caseOf(rules, thresholds, facts({ outstandingMinor: 49_999n }), dayOf).ready).toBe(false);
    expect(caseOf(rules, thresholds, facts({ log: [row('2026-08-10'), row('2026-09-01')] }), dayOf).ready).toBe(false);
    expect(caseOf(rules, thresholds, facts({ oldestDueOn: null, outstandingMinor: 0n }), dayOf).ready).toBe(false);
    // A currency with no minimum has none; a profile's own thresholds win.
    expect(caseOf(rules, thresholds, facts({ currency: 'USD', outstandingMinor: 100n }), dayOf).ready).toBe(true);
    expect(caseOf(rules, { ...thresholds, minAttempts: 5 }, facts(), dayOf).ready).toBe(false);
  });

  it('dismissed until a day: not ready before it, back on it', () => {
    const decision = { id: 'k', organizationId: 'o', customerId: 'c', currency: 'ILS', dismissedAt: new Date(), dismissedUntil: '2026-11-10', dismissedByUserId: 'u', actedAt: null, actedByUserId: null, lastExportedAt: null, readyNotedAt: null, createdAt: new Date(), updatedAt: new Date() };
    expect(caseOf(rules, thresholds, facts({ decision }), dayOf)).toMatchObject({ ready: false, dismissedUntil: '2026-11-10' });
    expect(caseOf(rules, thresholds, facts({ decision, today: '2026-11-10' }), dayOf)).toMatchObject({ ready: true, dismissedUntil: null });
  });

  it('agreement: a fee agreement, else an accepted quote, else AGREEMENT evidence; missing otherwise', () => {
    expect(item(caseOf(rules, thresholds, facts(), dayOf), 'agreement')).toEqual({ item: 'agreement', state: 'missing', source: null });
    expect(item(caseOf(rules, thresholds, facts({ hasFeeAgreement: true, hasAcceptedQuote: true }), dayOf), 'agreement')).toMatchObject({ state: 'met', source: 'agreement' });
    expect(item(caseOf(rules, thresholds, facts({ hasAcceptedQuote: true }), dayOf), 'agreement')).toMatchObject({ state: 'met', source: 'quote' });
    expect(item(caseOf(rules, thresholds, facts({ evidenceKinds: new Set(['AGREEMENT']) }), dayOf), 'agreement')).toMatchObject({ state: 'met', source: 'evidence' });
    // The pack's switch (Basel's inbox -4 answered B) turns the quote off as a source.
    const noQuote = { ...rules, agreementSources: { feeAgreement: true, acceptedQuote: false } };
    expect(item(caseOf(noQuote, thresholds, facts({ hasAcceptedQuote: true }), dayOf), 'agreement')?.state).toBe('missing');
  });

  it('proof of service: an issued document on an overdue Owed, else SERVICE_PROOF evidence', () => {
    expect(item(caseOf(rules, thresholds, facts(), dayOf), 'service_proof')).toMatchObject({ state: 'met', source: 'document' });
    expect(item(caseOf(rules, thresholds, facts({ hasServiceDocument: false }), dayOf), 'service_proof')?.state).toBe('missing');
    expect(item(caseOf(rules, thresholds, facts({ hasServiceDocument: false, evidenceKinds: new Set(['SERVICE_PROOF']) }), dayOf), 'service_proof')).toMatchObject({ state: 'met', source: 'evidence' });
  });

  it('pre-legal notice: sent, its days passed, and posted by registered mail (a registered letter or a postal receipt)', () => {
    const prelegal = row('2026-10-01', { stage: 'prelegal' });
    expect(item(caseOf(rules, thresholds, facts({ log: [prelegal] }), dayOf), 'prelegal')?.state).toBe('missing');
    expect(item(caseOf(rules, thresholds, facts({ log: [prelegal, row('2026-10-02', { channel: 'LETTER', registered: true })] }), dayOf), 'prelegal')).toMatchObject({ state: 'met', source: 'log' });
    expect(item(caseOf(rules, thresholds, facts({ log: [prelegal], evidenceKinds: new Set(['POSTAL_RECEIPT']) }), dayOf), 'prelegal')).toMatchObject({ state: 'met', source: 'evidence' });
    // Its 30 days not passed yet.
    expect(item(caseOf(rules, thresholds, facts({ log: [row('2026-10-20', { stage: 'prelegal' }), row('2026-10-21', { channel: 'LETTER', registered: true })] }), dayOf), 'prelegal')?.state).toBe('missing');
    // Where the lawyer says WhatsApp or mail is enough (the data switch), the send alone meets it.
    const noPost = { ...rules, prelegalNeedsPostalReceipt: false };
    expect(item(caseOf(noPost, thresholds, facts({ log: [prelegal] }), dayOf), 'prelegal')).toMatchObject({ state: 'met', source: 'log' });
    // A policy without a pre-legal step never meets it.
    expect(item(caseOf(rules, thresholds, facts({ log: [prelegal], prelegalDeadlineDays: null }), dayOf), 'prelegal')?.state).toBe('missing');
  });

  it('the small-claims ceiling is dated data, per currency', () => {
    expect(ceilingOn(rules, 'ILS', '2026-11-06')).toBe(3_990_000n);
    expect(ceilingOn(rules, 'ILS', '2025-12-31')).toBeNull();
    expect(ceilingOn(rules, 'USD', '2026-11-06')).toBeNull();
    expect(caseOf(rules, thresholds, facts(), dayOf).smallClaimsCeilingMinor).toBe(3_990_000n);
  });

  it('a file taken further stays closed until a new sequence starts', () => {
    const acted = caseOf(rules, thresholds, facts({ decision: { id: 'k', organizationId: 'o', customerId: 'c', currency: 'ILS', dismissedAt: null, dismissedUntil: null, dismissedByUserId: null, actedAt: new Date('2026-11-01T00:00:00Z'), actedByUserId: 'u', lastExportedAt: null, readyNotedAt: null, createdAt: new Date(), updatedAt: new Date() } }), dayOf);
    expect(caseOpenFor(acted, { startedAt: new Date('2026-10-01T00:00:00Z') })).toBe(false);
    expect(caseOpenFor(acted, { startedAt: new Date('2026-11-02T00:00:00Z') })).toBe(true);
  });
});
