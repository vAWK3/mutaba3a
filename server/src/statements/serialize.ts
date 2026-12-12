import { formatMoney, type Currency } from '../money.js';
import type { IsoDate } from '../dates.js';
import type { CreditReasonCode } from '../payments/credit.js';
import { encodeStatementCursor, type StatementLine, type StatementPage, type StatementView } from './build.js';
import { NO_TAGS, type StatementLineTags } from './tags.js';
import type { PeriodTotals } from './period.js';
import type { StatementChequeRef } from './cheque-refs.js';

/** MUT-478: the wire shape of a statement page (`CustomerStatementSchema`); every amount gross, in the statement's currency. */
export function serializeStatement(input: { customerId: string; currency: Currency; view: StatementView; page: StatementPage; tags?: ReadonlyMap<string, StatementLineTags> | undefined; cheques?: ReadonlyMap<string, StatementChequeRef> | undefined }) {
  const { customerId, currency, view, page } = input;
  const tagsOf = (line: StatementLine) => input.tags?.get(line.id) ?? NO_TAGS;
  const money = (minor: bigint) => formatMoney({ minor, currency });
  return {
    customerId,
    currency,
    projectId: view.projectId,
    from: view.from,
    to: view.to,
    asOf: view.asOf,
    openingBalance: money(page.openingMinor),
    totals: { debit: money(page.totals.debitMinor), credit: money(page.totals.creditMinor) },
    closingBalance: money(page.closingMinor),
    lines: page.lines.map((line) => serializeLine(line, money, tagsOf(line), input.cheques?.get(line.id) ?? null)),
    nextCursor: page.nextCursor ? encodeStatementCursor(page.nextCursor) : null,
  };
}

function serializeLine(line: StatementLine, money: (minor: bigint) => string, tags: StatementLineTags, cheque: StatementChequeRef | null) {
  const base = { id: line.id, date: line.date, number: line.number, projectId: line.projectId, debit: money(line.debitMinor), credit: money(line.creditMinor), runningBalance: money(line.runningMinor), documents: tags.documents, due: tags.due };
  switch (line.kind) {
    case 'CHARGE': {
      const r = line.receivable!;
      return {
        ...base,
        kind: 'CHARGE' as const,
        receivableId: r.id,
        origin: line.origin!,
        dueDate: r.dueDate,
        net: money(r.netMinor),
        vat: money(r.vatMinor),
        gross: money(r.grossMinor),
        outstanding: money(line.outstandingMinor!),
        status: line.status!,
        daysOverdue: line.daysOverdue,
      };
    }
    case 'CREDIT':
      return { ...base, kind: 'CREDIT' as const, receivableId: line.receivable!.id, receivableNumber: line.receivable!.number, reason: line.credit!.reason, reasonCode: line.credit!.reasonCode as CreditReasonCode | null };
    case 'PAYMENT': {
      const p = line.payment!;
      return { ...base, kind: 'PAYMENT' as const, paymentId: p.id, method: p.method, reference: p.reference, receiptNumber: p.receiptNumber, unallocated: line.unallocatedMinor === null ? null : money(line.unallocatedMinor), allocated: line.allocatedMinor === null ? null : money(line.allocatedMinor) };
    }
    case 'PAYMENT_REVERSAL':
      return { ...base, kind: 'PAYMENT_REVERSAL' as const, paymentId: line.payment!.id, receiptNumber: line.payment!.receiptNumber, reason: line.payment!.reversalReason, reasonCode: line.payment!.reversalReasonCode as CreditReasonCode | 'CHEQUE_BOUNCED' | null, cheque };
    case 'REFUND': {
      const f = line.refund!;
      return { ...base, kind: 'REFUND' as const, refundId: f.id, creditNoteId: f.issuedDocumentId, method: f.method, reference: f.reference };
    }
  }
}

/** MUT-483: the wire shape of a period's figures (`PeriodSummarySchema`); every amount gross, each block in its own currency. */
export function serializePeriodSummary(input: { from: IsoDate; to: IsoDate; asOf: IsoDate; timezone: string; totals: readonly PeriodTotals[] }) {
  return {
    from: input.from,
    to: input.to,
    asOf: input.asOf,
    timezone: input.timezone,
    currencies: input.totals.map((t) => {
      const money = (minor: bigint) => formatMoney({ minor, currency: t.currency as Currency });
      return {
        currency: t.currency as Currency,
        openingBalance: money(t.openingMinor),
        billed: money(t.billedMinor),
        credited: money(t.creditedMinor),
        received: money(t.paymentsMinor - t.reversalsMinor - t.refundsMinor),
        payments: money(t.paymentsMinor),
        reversals: money(t.reversalsMinor),
        refunds: money(t.refundsMinor),
        change: money(t.closingMinor - t.openingMinor),
        closingBalance: money(t.closingMinor),
      };
    }),
  };
}
