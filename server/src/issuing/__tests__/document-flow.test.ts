import { describe, expect, it } from 'vitest';
import { IL_PACK } from '../../jurisdictions/il/index.js';
import type { DealerRule } from '../../jurisdictions/pack.js';
import { CHAIN_LIMIT, chainOf, chainStateOf, nextStepsOf, preferredOf, relationOf, type ChainNode, type FlowDocument, type NextStepsInput } from '../document-flow.js';
import type { DueItem } from '../documents-due.js';
import type { DealerType } from '../types.js';

/**
 * MUT-2152 (ADR-637): one case per row of the flow map (`.claude/designs/mut-2132/flow-map.md`), with the Israel pack's
 * own table, so a change to the pack shows here.
 */
const rule = (dealer: DealerType): DealerRule => IL_PACK.dealer.types.find((d) => d.value === dealer)!;
const ILS = 'ILS';
const DOC = 'doc-1';

const doc = (over: Partial<FlowDocument>): FlowDocument => ({ id: DOC, docType: 'TAX_INVOICE', currency: ILS, settlement: 'OPEN', outstandingMinor: 10_000n, quote: null, ...over });
const quote = (status: NonNullable<FlowDocument['quote']>['status'], remainingMinor = 50_000n) => doc({ docType: 'QUOTE', settlement: null, outstandingMinor: null, quote: { status, remainingMinor } });
const input = (d: FlowDocument, over: Partial<NextStepsInput> = {}): NextStepsInput => ({ doc: d, rule: rule('LICENSED'), preference: 'ON_PAYMENT', due: [], quotesOn: true, ...over });
const paidElsewhere = (over: Partial<DueItem> = {}): DueItem => ({ kind: 'RECEIPT', entry: { kind: 'payment', id: 'pay-1', number: 'R-1' }, customerId: 'c1', amountMinor: 4_000n, currency: ILS, date: '2026-12-01', issuable: true, linkOnly: true, appliesToDocumentId: DOC, ...over });
const kinds = (s: ReturnType<typeof nextStepsOf>) => ({ main: s.main ? `${s.main.action} ${s.main.docType}` : null, others: s.others.map((o) => `${o.action} ${o.docType}`) });

describe('next steps: a registered business (licensed dealer, company, nonprofit)', () => {
  it.each([
    ['TAX_INVOICE_FIRST', 'ISSUE_FROM_QUOTE TAX_INVOICE', ['ISSUE_FROM_QUOTE PAYMENT_REQUEST', 'ISSUE_FROM_QUOTE TAX_INVOICE_RECEIPT']],
    ['PAYMENT_REQUEST_FIRST', 'ISSUE_FROM_QUOTE PAYMENT_REQUEST', ['ISSUE_FROM_QUOTE TAX_INVOICE', 'ISSUE_FROM_QUOTE TAX_INVOICE_RECEIPT']],
    ['ON_PAYMENT', 'ISSUE_FROM_QUOTE TAX_INVOICE_RECEIPT', ['ISSUE_FROM_QUOTE TAX_INVOICE', 'ISSUE_FROM_QUOTE PAYMENT_REQUEST']],
    ['NO_DOCUMENT', 'ISSUE_FROM_QUOTE TAX_INVOICE_RECEIPT', ['ISSUE_FROM_QUOTE TAX_INVOICE', 'ISSUE_FROM_QUOTE PAYMENT_REQUEST']],
  ] as const)('an open quote, preference %s: the preferred target is the main step, the others follow in the map\'s order', (preference, main, others) => {
    const steps = nextStepsOf(input(quote('OPEN'), { preference }));
    expect(kinds(steps)).toEqual({ main, others });
    expect(steps.main).toMatchObject({ quoteId: DOC, appliesToDocumentId: null, fromEntry: null, amountMinor: 50_000n, currency: ILS });
  });

  it('a partly issued quote offers the remainder', () => {
    const steps = nextStepsOf(input(quote('PARTLY_CONVERTED', 12_345n)));
    expect(steps.main).toMatchObject({ action: 'ISSUE_FROM_QUOTE', amountMinor: 12_345n });
    expect(steps.others.every((s) => s.amountMinor === 12_345n)).toBe(true);
  });

  it('an expired quote may still be issued from, but has no main step', () => {
    expect(kinds(nextStepsOf(input(quote('EXPIRED'))))).toEqual({ main: null, others: ['ISSUE_FROM_QUOTE TAX_INVOICE', 'ISSUE_FROM_QUOTE PAYMENT_REQUEST', 'ISSUE_FROM_QUOTE TAX_INVOICE_RECEIPT'] });
  });

  it.each(['CONVERTED', 'CANCELLED'] as const)('a quote %s has no step', (status) => {
    expect(nextStepsOf(input(quote(status, 0n)))).toEqual({ main: null, others: [] });
  });

  it('a cancelled quote with something left still has no step', () => {
    expect(nextStepsOf(input(quote('CANCELLED', 50_000n)))).toEqual({ main: null, others: [] });
  });

  it('quotes off: no Issue from quote', () => {
    expect(nextStepsOf(input(quote('OPEN'), { quotesOn: false }))).toEqual({ main: null, others: [] });
  });

  it('an open transaction invoice: Record payment → tax invoice/receipt for what is open; MUT-2168: a tax invoice for it, other', () => {
    const steps = nextStepsOf(input(doc({ docType: 'PAYMENT_REQUEST', outstandingMinor: 29_000n })));
    expect(kinds(steps)).toEqual({ main: 'RECORD_PAYMENT TAX_INVOICE_RECEIPT', others: ['ISSUE TAX_INVOICE'] });
    expect(steps.main).toMatchObject({ appliesToDocumentId: DOC, quoteId: null, fromEntry: null, amountMinor: 29_000n });
  });

  it('a partly paid transaction invoice offers what is still to collect', () => {
    expect(nextStepsOf(input(doc({ docType: 'PAYMENT_REQUEST', settlement: 'PARTLY_PAID', outstandingMinor: 9_000n }))).main).toMatchObject({ action: 'RECORD_PAYMENT', amountMinor: 9_000n });
  });

  it.each(['PAID', 'CANCELLED'] as const)('a transaction invoice %s has no step', (settlement) => {
    expect(nextStepsOf(input(doc({ docType: 'PAYMENT_REQUEST', settlement, outstandingMinor: 0n })))).toEqual({ main: null, others: [] });
  });

  it('an open tax invoice: Record payment → receipt for what is still owed; a credit note behind it', () => {
    const steps = nextStepsOf(input(doc({ settlement: 'PARTLY_PAID', outstandingMinor: 6_000n })));
    expect(kinds(steps)).toEqual({ main: 'RECORD_PAYMENT RECEIPT', others: ['ISSUE CREDIT_NOTE'] });
    expect(steps.main).toMatchObject({ appliesToDocumentId: DOC, amountMinor: 6_000n });
    expect(steps.others[0]).toMatchObject({ appliesToDocumentId: DOC, amountMinor: 6_000n });
  });

  it.each(['PAID', 'CANCELLED'] as const)('a tax invoice %s has no step (the credit note stays in the menu)', (settlement) => {
    expect(nextStepsOf(input(doc({ settlement, outstandingMinor: 0n })))).toEqual({ main: null, others: [] });
  });

  it.each(['TAX_INVOICE_RECEIPT', 'RECEIPT', 'CREDIT_NOTE'] as const)('a %s ends its chain: no step', (docType) => {
    expect(nextStepsOf(input(doc({ docType, settlement: docType === 'CREDIT_NOTE' ? null : 'PAID', outstandingMinor: null })))).toEqual({ main: null, others: [] });
  });

  it('MUT-2167 (flow map question 1, Basel yes): a receipt no tax document stands behind: Issue tax invoice for its amount, main', () => {
    const steps = nextStepsOf(input(doc({ docType: 'RECEIPT', settlement: 'PAID', outstandingMinor: null, withoutTaxDocumentMinor: 59_000n })));
    expect(kinds(steps)).toEqual({ main: 'ISSUE TAX_INVOICE', others: [] });
    expect(steps.main).toMatchObject({ appliesToDocumentId: DOC, quoteId: null, fromEntry: null, amountMinor: 59_000n, currency: ILS });
  });

  it('MUT-2168: an open transaction invoice offers a tax invoice for its open amount (other); not while a payment on it waits for its document', () => {
    expect(kinds(nextStepsOf(input(doc({ docType: 'PAYMENT_REQUEST', outstandingMinor: 59_000n }))))).toEqual({ main: 'RECORD_PAYMENT TAX_INVOICE_RECEIPT', others: ['ISSUE TAX_INVOICE'] });
    const waiting = nextStepsOf(input(doc({ docType: 'PAYMENT_REQUEST', outstandingMinor: 59_000n }), { due: [paidElsewhere({ kind: 'TAX_INVOICE_RECEIPT' })] }));
    expect([waiting.main, ...waiting.others].some((s) => s?.docType === 'TAX_INVOICE')).toBe(false);
  });

  it('MUT-2194: a tax invoice with no Owed of its own offers a credit note for what may be credited, whatever its money state', () => {
    const share = nextStepsOf(input(doc({ creditableMinor: 10_000n })));
    expect(kinds(share)).toEqual({ main: 'RECORD_PAYMENT RECEIPT', others: ['ISSUE CREDIT_NOTE'] });
    // Part paid: nothing may be credited, so only the payment.
    expect(kinds(nextStepsOf(input(doc({ settlement: 'PARTLY_PAID', outstandingMinor: 4_000n, creditableMinor: 0n }))))).toEqual({ main: 'RECORD_PAYMENT RECEIPT', others: [] });
    const receipts = nextStepsOf(input(doc({ settlement: 'PAID', outstandingMinor: 0n, creditableMinor: 59_000n })));
    expect(kinds(receipts)).toEqual({ main: null, others: ['ISSUE CREDIT_NOTE'] });
    expect(receipts.others[0]).toMatchObject({ appliesToDocumentId: DOC, amountMinor: 59_000n });
    expect(nextStepsOf(input(doc({ settlement: 'CANCELLED', outstandingMinor: 0n, creditableMinor: 0n })))).toEqual({ main: null, others: [] });
  });

  it('MUT-2167: a receipt a tax invoice documents, or that pays an invoice (no `withoutTaxDocumentMinor`), has no step', () => {
    expect(nextStepsOf(input(doc({ docType: 'RECEIPT', settlement: 'PAID', outstandingMinor: null })))).toEqual({ main: null, others: [] });
    expect(nextStepsOf(input(doc({ docType: 'RECEIPT', settlement: 'PAID', outstandingMinor: null, withoutTaxDocumentMinor: null })))).toEqual({ main: null, others: [] });
  });
});

describe('next steps: an exempt dealer issues receipts only (never a tax document)', () => {
  const exempt = (d: FlowDocument, over: Partial<NextStepsInput> = {}) => nextStepsOf(input(d, { rule: rule('EXEMPT'), ...over }));

  it.each([
    ['TAX_INVOICE_FIRST', 'ISSUE_FROM_QUOTE PAYMENT_REQUEST', ['ISSUE_FROM_QUOTE RECEIPT']],
    ['PAYMENT_REQUEST_FIRST', 'ISSUE_FROM_QUOTE PAYMENT_REQUEST', ['ISSUE_FROM_QUOTE RECEIPT']],
    ['ON_PAYMENT', 'ISSUE_FROM_QUOTE RECEIPT', ['ISSUE_FROM_QUOTE PAYMENT_REQUEST']],
  ] as const)('an open quote, preference %s', (preference, main, others) => {
    expect(kinds(exempt(quote('OPEN'), { preference }))).toEqual({ main, others });
  });

  it('an open transaction invoice: Record payment → receipt', () => {
    expect(kinds(exempt(doc({ docType: 'PAYMENT_REQUEST' })))).toEqual({ main: 'RECORD_PAYMENT RECEIPT', others: [] });
  });

  it('never a tax invoice, tax invoice/receipt or credit note, whatever the document', () => {
    const docs = [quote('OPEN'), quote('EXPIRED'), doc({ docType: 'PAYMENT_REQUEST' }), doc({ docType: 'TAX_INVOICE' }), doc({ docType: 'RECEIPT', settlement: 'PAID', outstandingMinor: null, withoutTaxDocumentMinor: 59_000n })];
    const due = [paidElsewhere({ kind: 'TAX_INVOICE_RECEIPT' })];
    for (const d of docs) for (const preference of ['TAX_INVOICE_FIRST', 'PAYMENT_REQUEST_FIRST', 'ON_PAYMENT', 'NO_DOCUMENT'] as const) {
      const steps = exempt(d, { preference, due });
      for (const s of [steps.main, ...steps.others]) if (s) expect(['TAX_INVOICE', 'TAX_INVOICE_RECEIPT', 'CREDIT_NOTE']).not.toContain(s.docType);
    }
  });
});

describe('next steps: a payment recorded elsewhere without its document (MUT-660, To issue)', () => {
  it('on a tax invoice paid in full elsewhere: the main step issues that payment\'s receipt from the entry', () => {
    const steps = nextStepsOf(input(doc({ settlement: 'PAID', outstandingMinor: 0n }), { due: [paidElsewhere({ amountMinor: 10_000n })] }));
    expect(kinds(steps)).toEqual({ main: 'ISSUE RECEIPT', others: [] });
    expect(steps.main).toMatchObject({ appliesToDocumentId: DOC, fromEntry: { received: 'pay-1', shareOf: null }, amountMinor: 10_000n });
  });

  it('on a tax invoice partly paid elsewhere: that receipt first, then Record payment for the rest', () => {
    const steps = nextStepsOf(input(doc({ settlement: 'PARTLY_PAID', outstandingMinor: 6_000n }), { due: [paidElsewhere()] }));
    expect(kinds(steps)).toEqual({ main: 'ISSUE RECEIPT', others: ['RECORD_PAYMENT RECEIPT', 'ISSUE CREDIT_NOTE'] });
    expect(steps.others[0]).toMatchObject({ amountMinor: 6_000n });
  });

  it('MUT-2828: a payment that paid nothing yet is not asked for again: what is left to record is without it', () => {
    const steps = (amountMinor: bigint) => nextStepsOf(input(doc({}), { due: [paidElsewhere({ amountMinor, unapplied: true })] }));
    expect(kinds(steps(10_000n)).main).toBe('ISSUE RECEIPT');
    expect(steps(10_000n).others.filter((s) => s.action === 'RECORD_PAYMENT')).toEqual([]);
    expect(steps(4_000n).others.find((s) => s.action === 'RECORD_PAYMENT')).toMatchObject({ amountMinor: 6_000n });
  });

  it('on a transaction invoice: its tax invoice/receipt from the entry, and the rest to collect is what the payment did not cover', () => {
    const steps = nextStepsOf(input(doc({ docType: 'PAYMENT_REQUEST', outstandingMinor: 10_000n }), { due: [paidElsewhere({ kind: 'TAX_INVOICE_RECEIPT' })] }));
    expect(kinds(steps)).toEqual({ main: 'ISSUE TAX_INVOICE_RECEIPT', others: ['RECORD_PAYMENT TAX_INVOICE_RECEIPT'] });
    expect(steps.others[0]).toMatchObject({ amountMinor: 6_000n });
  });

  it('on a transaction invoice paid in full elsewhere: only the entry\'s document, never a second payment', () => {
    const steps = nextStepsOf(input(doc({ docType: 'PAYMENT_REQUEST', outstandingMinor: 10_000n }), { due: [paidElsewhere({ kind: 'TAX_INVOICE_RECEIPT', amountMinor: 10_000n })] }));
    expect(kinds(steps)).toEqual({ main: 'ISSUE TAX_INVOICE_RECEIPT', others: [] });
  });

  it('a lump sum\'s share names its share', () => {
    expect(nextStepsOf(input(doc({ settlement: 'PAID', outstandingMinor: 0n }), { due: [paidElsewhere({ shareOf: 'owed-9' })] })).main?.fromEntry).toEqual({ received: 'pay-1', shareOf: 'owed-9' });
  });

  it('only items for this document count; one To issue cannot issue (another currency) is not offered', () => {
    const due = [paidElsewhere({ appliesToDocumentId: 'other' }), paidElsewhere({ entry: { kind: 'receivable', id: 'o', number: '1' } }), paidElsewhere({ issuable: false, reason: 'CURRENCY_NOT_ILS' })];
    expect(kinds(nextStepsOf(input(doc({ settlement: 'PAID', outstandingMinor: 0n }), { due })))).toEqual({ main: null, others: [] });
  });
});

describe('next steps: no rule', () => {
  it('a profile that does not issue here (or has no business type) gets no step', () => {
    expect(nextStepsOf(input(quote('OPEN'), { rule: null }))).toEqual({ main: null, others: [] });
  });

  it('a row the business may not issue is never offered (belt and braces over the pack contract)', () => {
    const narrowed = { ...rule('LICENSED'), issues: rule('LICENSED').issues.filter((t) => t !== 'CREDIT_NOTE') };
    expect(kinds(nextStepsOf(input(doc({}), { rule: narrowed })))).toEqual({ main: 'RECORD_PAYMENT RECEIPT', others: [] });
  });
});

describe('preferredOf', () => {
  it('falls back to the first candidate when the preference names none of them', () => {
    expect(preferredOf('ON_PAYMENT', ['TAX_INVOICE', 'PAYMENT_REQUEST'])).toBe('TAX_INVOICE');
    expect(preferredOf('ON_PAYMENT', [])).toBeNull();
  });
});

describe('the chain', () => {
  const at = (minute: number) => new Date(Date.UTC(2026, 11, 1, 10, minute));
  const node = (id: string, docType: ChainNode['docType'], minute: number, parent: ChainNode['parent'] = null, state: ChainNode['state'] = 'OPEN'): ChainNode => ({ id, docType, number: minute, issuedAt: at(minute), state, parent });
  const graph = (...nodes: ChainNode[]) => new Map(nodes.map((n) => [n.id, n]));

  it('quote → transaction invoice → tax invoice/receipt: root first, in issue order, from any member', () => {
    const g = graph(
      node('q', 'QUOTE', 1, null, 'ISSUED'),
      node('pr', 'PAYMENT_REQUEST', 2, { id: 'q', docType: 'QUOTE', via: 'QUOTE' }, 'COLLECTED'),
      node('ir', 'TAX_INVOICE_RECEIPT', 3, { id: 'pr', docType: 'PAYMENT_REQUEST', via: 'ORIGINAL' }, 'COLLECTED'),
    );
    for (const current of ['q', 'pr', 'ir']) {
      const chain = chainOf(g, current);
      expect(chain.map((i) => [i.id, i.relation, i.current])).toEqual([
        ['q', 'ROOT', current === 'q'],
        ['pr', 'ISSUED_FROM_QUOTE', current === 'pr'],
        ['ir', 'SETTLES_REQUEST', current === 'ir'],
      ]);
    }
  });

  it('a tax invoice with its receipts and a credit note; another chain is left out', () => {
    const g = graph(
      node('ti', 'TAX_INVOICE', 1),
      node('cn', 'CREDIT_NOTE', 5, { id: 'ti', docType: 'TAX_INVOICE', via: 'ORIGINAL' }, 'ISSUED'),
      node('r1', 'RECEIPT', 3, { id: 'ti', docType: 'TAX_INVOICE', via: 'ORIGINAL' }, 'COLLECTED'),
      node('r2', 'RECEIPT', 4, { id: 'ti', docType: 'TAX_INVOICE', via: 'PAID_BY' }, 'COLLECTED'),
      node('other', 'TAX_INVOICE', 2),
    );
    expect(chainOf(g, 'r2').map((i) => [i.id, i.relation])).toEqual([['ti', 'ROOT'], ['r1', 'PAYS'], ['r2', 'PAYS'], ['cn', 'CREDITS']]);
  });

  it('a document alone is a chain of one', () => {
    expect(chainOf(graph(node('ti', 'TAX_INVOICE', 1)), 'ti')).toEqual([{ id: 'ti', docType: 'TAX_INVOICE', number: 1, issuedAt: at(1), state: 'OPEN', relation: 'ROOT', current: true }]);
  });

  it('a parent outside the graph, or a cycle, stops the walk', () => {
    expect(chainOf(graph(node('r', 'RECEIPT', 1, { id: 'gone', docType: 'TAX_INVOICE', via: 'ORIGINAL' })), 'r').map((i) => i.id)).toEqual(['r']);
    const loop = graph(node('a', 'TAX_INVOICE', 1, { id: 'b', docType: 'RECEIPT', via: 'ORIGINAL' }), node('b', 'RECEIPT', 2, { id: 'a', docType: 'TAX_INVOICE', via: 'ORIGINAL' }));
    expect(chainOf(loop, 'a').map((i) => i.id).sort()).toEqual(['a', 'b']);
  });

  it(`at most ${CHAIN_LIMIT} documents, the current one always among them`, () => {
    const receipts = Array.from({ length: CHAIN_LIMIT + 10 }, (_, i) => node(`r${i}`, 'RECEIPT', i + 2, { id: 'ti', docType: 'TAX_INVOICE', via: 'ORIGINAL' }));
    const g = graph(node('ti', 'TAX_INVOICE', 1), ...receipts);
    const chain = chainOf(g, `r${CHAIN_LIMIT + 5}`);
    expect(chain).toHaveLength(CHAIN_LIMIT);
    expect(chain[0]!.id).toBe('ti');
    expect(chain.at(-1)).toMatchObject({ id: `r${CHAIN_LIMIT + 5}`, current: true });
  });

  it('an unknown document has no chain', () => {
    expect(chainOf(graph(), 'x')).toEqual([]);
  });

  it.each([
    ['QUOTE', null, 'OPEN', 'OPEN'],
    ['QUOTE', null, 'PARTLY_CONVERTED', 'PARTLY_ISSUED'],
    ['QUOTE', null, 'CONVERTED', 'ISSUED'],
    ['QUOTE', null, 'EXPIRED', 'EXPIRED'],
    ['QUOTE', null, 'CANCELLED', 'CANCELLED'],
    ['PAYMENT_REQUEST', 'OPEN', null, 'OPEN'],
    ['PAYMENT_REQUEST', 'PARTLY_PAID', null, 'PARTLY_COLLECTED'],
    ['PAYMENT_REQUEST', 'PAID', null, 'COLLECTED'],
    ['PAYMENT_REQUEST', 'CANCELLED', null, 'CANCELLED'],
    ['TAX_INVOICE', 'CANCELLED', null, 'CREDITED'],
    ['TAX_INVOICE_RECEIPT', 'CANCELLED', null, 'CREDITED'],
    ['TAX_INVOICE_RECEIPT', 'PAID', null, 'COLLECTED'],
    ['RECEIPT', 'PAID', null, 'COLLECTED'],
    ['CREDIT_NOTE', null, null, 'ISSUED'],
  ] as const)('%s settled %s (quote %s) reads %s', (docType, settlement, quoteStatus, want) => {
    expect(chainStateOf(docType, settlement, quoteStatus)).toBe(want);
  });

  it('relations', () => {
    expect(relationOf({ docType: 'TAX_INVOICE_RECEIPT', parent: { id: 'q', docType: 'QUOTE', via: 'QUOTE' } })).toBe('ISSUED_FROM_QUOTE');
    expect(relationOf({ docType: 'CREDIT_NOTE', parent: { id: 'x', docType: 'TAX_INVOICE_RECEIPT', via: 'ORIGINAL' } })).toBe('CREDITS');
    expect(relationOf({ docType: 'RECEIPT', parent: { id: 'x', docType: 'PAYMENT_REQUEST', via: 'ORIGINAL' } })).toBe('SETTLES_REQUEST');
    expect(relationOf({ docType: 'RECEIPT', parent: { id: 'x', docType: 'TAX_INVOICE', via: 'PAID_BY' } })).toBe('PAYS');
    expect(relationOf({ docType: 'TAX_INVOICE', parent: { id: 'x', docType: 'RECEIPT', via: 'ORIGINAL' } })).toBe('DOCUMENTS_RECEIPT');
    expect(relationOf({ docType: 'TAX_INVOICE', parent: { id: 'x', docType: 'PAYMENT_REQUEST', via: 'ORIGINAL' } })).toBe('INVOICES_REQUEST');
  });
});
