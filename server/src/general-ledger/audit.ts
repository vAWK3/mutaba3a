import type { Currency } from '../money.js';
import { fingerprintOf, linesOf, type JournalTx } from './engine.js';
import { refKey, type GlEntry, type Posting, type SourceRef, type SourceRule, type SourceType } from './journal.js';
import { isOwnIncome, type CreditSnapshot, type PaymentSnapshot, type ReceiptInvoiceSnapshot, type ReceivableSnapshot, type RefundSnapshot } from './rules/income.js';
import type { BillPaymentSnapshot, SupplierCreditSnapshot } from './rules/purchases.js';
import type { BillRecord } from '../repositories/ports.js';

/**
 * MUT-1284: what books check reads of the journal. A dry run of the MUT-1282 rules over every record, against the live
 * entries: nothing is written. Books that are not ACTIVE (not open, or still replaying) have nothing to check.
 */
export interface LedgerFacts {
  /** The record's lines are not what its live entry holds: changed since, or never posted. Posting it again fixes it. */
  outOfSync: Array<{ ref: SourceRef; date: string; liveEntryId: string | null; fingerprint: string | null }>;
  /** A live entry whose record is gone. */
  orphans: Array<{ entryId: string; date: string; sourceType: SourceType }>;
  /** Posted at an old rate (`STALE_RATE`), or left out because no rate was ever stored (`NO_RATE`). */
  rates: Array<{ ref: SourceRef; date: string; entryId: string | null; reason: 'STALE_RATE' | 'NO_RATE' }>;
  /** A control account that differs from the records' open balances, per original currency. */
  controls: Array<{ account: ControlAccount; currency: string; differenceMinor: bigint }>;
  /** MUT-1290: partner events waiting for a mapping. */
  partnerEventsHeld: number;
}

export type ControlAccount = 'customers' | 'suppliers';
const CONTROL_OF = { CUSTOMERS_CONTROL: 'customers', SUPPLIERS_CONTROL: 'suppliers' } as const;

type Add = (account: ControlAccount, currency: string, minor: bigint) => void;

/** What a record leaves open on a control account, from the record itself: customers owe, suppliers are owed (both positive). */
const OPEN: Partial<Record<SourceType, (snapshot: never, add: Add) => void>> = {
  receivable: ({ receivable: r }: ReceivableSnapshot, add) => add('customers', r.currency, r.grossMinor),
  receivable_write_off: ({ receivable: r }: ReceivableSnapshot, add) => void (r.writtenOffMinor && r.writtenOffOn && add('customers', r.currency, -r.writtenOffMinor)),
  receivable_credit: ({ credit, receivable }: CreditSnapshot, add) => add('customers', receivable.currency, -credit.amountMinor),
  payment: (snapshot: PaymentSnapshot, add) => {
    const { payment, allocations } = snapshot;
    const allocated = allocations.reduce((sum, a) => sum + a.amountMinor, 0n);
    add('customers', payment.currency, -(isOwnIncome(snapshot) ? allocated : payment.amountMinor));
  },
  receipt_invoice: ({ document, credits, payment, everAllocated }: ReceiptInvoiceSnapshot, add) => void (!everAllocated && !isOwnIncome({ payment, everAllocated }) && add('customers', document.currency, credits ? -document.vatMinor : document.vatMinor)),
  refund: ({ refund }: RefundSnapshot, add) => add('customers', refund.currency, refund.sources.reduce((sum, s) => sum + s.amountMinor, 0n)),
  bill: (bill: BillRecord, add) => add('suppliers', bill.currency, bill.grossMinor),
  bill_payment: ({ payment, allocations }: BillPaymentSnapshot, add) => void (payment.status === 'POSTED' && add('suppliers', payment.currency, -allocations.reduce((sum, a) => sum + a.amountMinor, 0n))),
  supplier_credit: ({ credit, onExpenses }: SupplierCreditSnapshot, add) => add('suppliers', credit.currency, -(credit.amountMinor - onExpenses.reduce((sum, a) => sum + a.amountMinor, 0n))),
};

export async function auditLedger(tx: JournalTx, posting: Posting, organizationId: string): Promise<LedgerFacts | null> {
  const books = await tx.books(organizationId);
  if (books?.status !== 'ACTIVE' || !posting.reader.refs) return null;
  const home = books.homeCurrency as Currency;
  const chart = await tx.chart(organizationId);
  const live = new Map<string, GlEntry>((await tx.liveEntries(organizationId)).map((e) => [refKey({ type: e.sourceType as SourceType, id: e.sourceId! }), e]));
  if (books.openingDate) for (const e of await tx.openingRecords(organizationId)) live.set(refKey({ type: e.sourceType as SourceType, id: e.sourceId! }), e);
  const refs = new Map<string, SourceRef>((await posting.reader.refs(organizationId)).map((ref) => [refKey(ref), ref]));
  for (const [key, e] of live) refs.set(key, { type: e.sourceType as SourceType, id: e.sourceId! });

  const facts: LedgerFacts = { outOfSync: [], orphans: [], rates: [], controls: [], partnerEventsHeld: await tx.heldEvents(organizationId) };
  const open = new Map<string, bigint>();
  const add: Add = (account, currency, minor) => void open.set(`${account}|${currency}`, (open.get(`${account}|${currency}`) ?? 0n) + minor);

  for (const [key, ref] of [...refs].sort(([a], [b]) => a.localeCompare(b))) {
    const rule = posting.rules[ref.type] as SourceRule<unknown> | undefined;
    if (!rule) continue;
    const entry = live.get(key) ?? null;
    const snapshot = await posting.reader.load(organizationId, ref);
    if (snapshot === null) {
      if (entry) facts.orphans.push({ entryId: entry.id, date: entry.entryDate, sourceType: ref.type });
      continue;
    }
    OPEN[ref.type]?.(snapshot as never, add);
    if (entry?.lines.some((l) => l.rateSource === 'stale')) facts.rates.push({ ref, date: entry.entryDate, entryId: entry.id, reason: 'STALE_RATE' });
    const proposal = rule.propose(snapshot, { homeCurrency: home, template: books.template, live: entry, entryOf: (r) => live.get(refKey(r)) ?? null });
    const fingerprint = proposal ? fingerprintOf(proposal) : null;
    if ((entry?.fingerprint ?? null) === fingerprint) continue;
    if (!entry) {
      const lines = proposal && (await linesOf(tx, chart, home, proposal));
      if (lines === null && proposal) facts.rates.push({ ref, date: proposal.entryDate, entryId: null, reason: 'NO_RATE' });
      // Under two lines it posts nothing: not a gap.
      if (!lines || lines.length < 2) continue;
    }
    facts.outOfSync.push({ ref, date: proposal?.entryDate ?? entry!.entryDate, liveEntryId: entry?.id ?? null, fingerprint });
  }

  const controls = chart.accounts.flatMap((a) => (a.systemRole === 'CUSTOMERS_CONTROL' || a.systemRole === 'SUPPLIERS_CONTROL' ? [{ id: a.id, account: CONTROL_OF[a.systemRole] }] : []));
  for (const { accountId, currency, debitMinorOriginal, creditMinorOriginal } of await tx.originalTotals(organizationId, controls.map((c) => c.id))) {
    const { account } = controls.find((c) => c.id === accountId)!;
    add(account, currency, account === 'customers' ? creditMinorOriginal - debitMinorOriginal : debitMinorOriginal - creditMinorOriginal);
  }
  for (const [key, differenceMinor] of [...open].sort(([a], [b]) => a.localeCompare(b))) {
    const [account, currency] = key.split('|') as [ControlAccount, string];
    if (differenceMinor !== 0n) facts.controls.push({ account, currency, differenceMinor });
  }
  return facts;
}
