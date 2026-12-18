import { describe, expect, it } from 'vitest';
import { invoiceFactsOf, MAX_CANDIDATES, matchInvoice, matchKindOf, PAYMENT_WINDOW_DAYS, type InvoiceFacts, type MatchInput, type OwedCandidate, type ReceivedCandidate } from '../match.js';
import type { IncomeInvoiceRecord } from '../../repositories/ports.js';

const shekels = (n: number): bigint => BigInt(Math.round(n * 100));
const TODAY = '2026-12-05';

const facts = (over: Partial<InvoiceFacts> = {}): InvoiceFacts => ({
  docType: 'TAX_INVOICE',
  billToYou: false,
  number: '3381',
  currency: 'ILS',
  grossMinor: shekels(1_170),
  documentDate: '2026-12-01',
  billedTo: { name: 'Acme Ltd', registrationNo: null },
  ...over,
});

const owed = (id: string, over: Partial<OwedCandidate> = {}): OwedCandidate => ({
  id,
  customerId: 'acme',
  origin: 'ADJUSTMENT',
  currency: 'ILS',
  grossMinor: shekels(1_170),
  paidMinor: 0n,
  creditedMinor: 0n,
  status: 'OPEN',
  postingDate: '2026-12-01',
  deletedAt: null,
  ...over,
});

const received = (id: string, over: Partial<ReceivedCandidate> = {}): ReceivedCandidate => ({
  id,
  customerId: 'acme',
  origin: 'CAPTURE',
  currency: 'ILS',
  amountMinor: shekels(1_170),
  status: 'POSTED',
  receivedOn: '2026-12-01',
  captureSource: null,
  ...over,
});

const input = (over: Partial<MatchInput> = {}): MatchInput => ({
  today: TODAY,
  clientByTaxId: null,
  customers: [
    { id: 'acme', name: 'ACME  Ltd.', taxId: null },
    { id: 'galil', name: 'Galil Services', taxId: null },
  ],
  owed: [],
  received: [],
  linked: { owed: new Set(), received: new Set() },
  documented: { owed: new Set(), received: new Set() },
  sameNumber: null,
  ...over,
});

const ids = (s: { candidates: Array<{ entryKind: string; entryId: string }> }) => s.candidates.map((c) => `${c.entryKind}:${c.entryId}`);

describe('MUT-507 matchKindOf: which candidates a document needs', () => {
  it('by document type, with billed-to-you and walk-ins first', () => {
    expect(matchKindOf(facts())).toBe('tax_invoice');
    expect(matchKindOf(facts({ docType: 'INVOICE_RECEIPT' }))).toBe('paid');
    expect(matchKindOf(facts({ docType: 'RECEIPT' }))).toBe('receipt');
    expect(matchKindOf(facts({ docType: 'CREDIT_NOTE' }))).toBe('credit');
    expect(matchKindOf(facts({ docType: 'DAILY_SUMMARY', billedTo: { name: null, registrationNo: null } }))).toBe('daily');
    expect(matchKindOf(facts({ docType: 'DAILY_SUMMARY' }))).toBe('none');
    expect(matchKindOf(facts({ docType: 'UNKNOWN' }))).toBe('none');
    expect(matchKindOf(facts({ docType: null }))).toBe('none');
    expect(matchKindOf(facts({ docType: 'RECEIPT', billedTo: { name: null, registrationNo: null } }))).toBe('daily');
    expect(matchKindOf(facts({ docType: 'INVOICE_RECEIPT', billedTo: { name: null, registrationNo: null } }))).toBe('daily');
    expect(matchKindOf(facts({ docType: 'TAX_INVOICE', billedTo: { name: null, registrationNo: null } }))).toBe('tax_invoice');
    expect(matchKindOf(facts({ billToYou: true }))).toBe('move_to_receipts');
  });
});

describe('MUT-507 matchInvoice: a tax invoice', () => {
  it('attaches to the open Owed of the same currency and gross, the client first, then the nearest date', () => {
    const s = matchInvoice(
      facts(),
      input({
        owed: [owed('far', { postingDate: '2026-11-01' }), owed('near', { postingDate: '2026-12-02' }), owed('other-client', { customerId: 'galil', postingDate: '2026-12-01' })],
      }),
    );
    expect(s.action).toBe('attach');
    expect(ids(s)).toEqual(['OWED:near', 'OWED:far', 'OWED:other-client']);
  });

  it('never offers another currency, another gross, a settled, deleted or document-made Owed', () => {
    const s = matchInvoice(
      facts(),
      input({
        owed: [
          owed('usd', { currency: 'USD' }),
          owed('more', { grossMinor: shekels(1_172) }),
          owed('settled', { status: 'SETTLED' }),
          owed('deleted', { deletedAt: new Date() }),
          owed('issued', { origin: 'ISSUED_DOCUMENT' }),
          owed('installment', { origin: 'INSTALLMENT' }),
        ],
      }),
    );
    expect(s).toEqual({ action: 'add', candidates: [] });
  });

  it('never offers an Owed that already has an invoice issued elsewhere or one MTB3A issued', () => {
    const s = matchInvoice(facts(), input({ owed: [owed('linked'), owed('documented'), owed('free')], linked: { owed: new Set(['linked']), received: new Set() }, documented: { owed: new Set(['documented']), received: new Set() } }));
    expect(s.action).toBe('attach');
    expect(ids(s)).toEqual(['OWED:free']);
  });

  it("the registration number's client wins over a name; another client's Owed alone is listed, not suggested", () => {
    const byNumber = matchInvoice(facts({ billedTo: { name: 'Acme Ltd', registrationNo: '514141414' } }), input({ clientByTaxId: 'galil', owed: [owed('acme-owed'), owed('galil-owed', { customerId: 'galil' })] }));
    expect(ids(byNumber)).toEqual(['OWED:galil-owed', 'OWED:acme-owed']);
    expect(byNumber.action).toBe('attach');
    const onlyOther = matchInvoice(facts(), input({ owed: [owed('galil-owed', { customerId: 'galil' })] }));
    expect(onlyOther.action).toBe('add');
    expect(ids(onlyOther)).toEqual(['OWED:galil-owed']);
  });

  it('a name matches when folded (case, spaces, punctuation, Arabic alef forms), and only when exactly one client has it', () => {
    const arabic = matchInvoice(
      facts({ billedTo: { name: 'شركة الأمل', registrationNo: null } }),
      input({ customers: [{ id: 'amal', name: 'شركة الامل', taxId: null }, { id: 'galil', name: 'Galil', taxId: null }], owed: [owed('galil-owed', { customerId: 'galil', postingDate: '2026-12-01' }), owed('amal-owed', { customerId: 'amal', postingDate: '2026-10-01' })] }),
    );
    expect(ids(arabic)).toEqual(['OWED:amal-owed', 'OWED:galil-owed']);
    const twins = matchInvoice(
      facts(),
      input({ customers: [{ id: 'acme', name: 'Acme Ltd', taxId: null }, { id: 'acme2', name: 'acme ltd', taxId: null }], owed: [owed('a', { customerId: 'acme', postingDate: '2026-10-01' }), owed('b', { customerId: 'acme2', postingDate: '2026-12-01' })] }),
    );
    expect(twins.action).toBe('attach');
    expect(ids(twins)).toEqual(['OWED:b', 'OWED:a']);
  });

  it('a same-named client with another registration number is not the client', () => {
    const s = matchInvoice(facts({ billedTo: { name: 'Acme Ltd', registrationNo: '514141414' } }), input({ customers: [{ id: 'acme', name: 'Acme Ltd', taxId: '999999998' }], owed: [owed('x', { customerId: 'acme' })] }));
    expect(s.action).toBe('attach');
    expect(ids(s)).toEqual(['OWED:x']);
  });

  it('keeps at most five candidates', () => {
    const many = Array.from({ length: 8 }, (_, i) => owed(`o${i}`, { postingDate: `2026-11-${String(10 + i).padStart(2, '0')}` }));
    const s = matchInvoice(facts(), input({ owed: many }));
    expect(s.candidates).toHaveLength(MAX_CANDIDATES);
    expect(ids(s)[0]).toBe('OWED:o7');
  });

  it('with no currency or gross read, adds with nothing to attach', () => {
    expect(matchInvoice(facts({ currency: null }), input({ owed: [owed('x')] }))).toEqual({ action: 'add', candidates: [] });
    expect(matchInvoice(facts({ grossMinor: null }), input({ owed: [owed('x')] }))).toEqual({ action: 'add', candidates: [] });
  });
});

describe('MUT-507 matchInvoice: an invoice-receipt', () => {
  it(`attaches to a posted payment of the same currency and amount within ±${PAYMENT_WINDOW_DAYS} days`, () => {
    const s = matchInvoice(
      facts({ docType: 'INVOICE_RECEIPT' }),
      input({
        received: [
          received('edge', { receivedOn: '2026-12-15' }),
          received('near', { receivedOn: '2026-12-02' }),
          received('outside', { receivedOn: '2026-12-16' }),
          received('before-outside', { receivedOn: '2026-11-16' }),
          received('usd', { currency: 'USD' }),
          received('amount', { amountMinor: shekels(1_168) }),
          received('reversed', { status: 'REVERSED' }),
          received('issued', { origin: 'ISSUED_DOCUMENT' }),
        ],
      }),
    );
    expect(s.action).toBe('attach');
    expect(ids(s)).toEqual(['RECEIVED:near', 'RECEIVED:edge']);
  });

  it('offers a payment a bank statement recorded (MUT-790), one with no client too', () => {
    const s = matchInvoice(facts({ docType: 'INVOICE_RECEIPT' }), input({ received: [received('statement', { customerId: null, captureSource: 'statement' })] }));
    expect(s).toEqual({ action: 'attach', candidates: [{ entryKind: 'RECEIVED', entryId: 'statement' }] });
  });

  it('never offers a payment already linked to an invoice issued elsewhere or documented by MTB3A', () => {
    const s = matchInvoice(
      facts({ docType: 'INVOICE_RECEIPT' }),
      input({ received: [received('linked'), received('documented')], linked: { owed: new Set(), received: new Set(['linked']) }, documented: { owed: new Set(), received: new Set(['documented']) } }),
    );
    expect(s).toEqual({ action: 'add', candidates: [] });
  });

  it('ranks the client first, an unknown payer next, another client last; with no date the window is around today', () => {
    const s = matchInvoice(
      facts({ docType: 'INVOICE_RECEIPT', documentDate: null }),
      input({ received: [received('galil', { customerId: 'galil', receivedOn: TODAY }), received('nobody', { customerId: null, receivedOn: TODAY }), received('acme', { receivedOn: '2026-11-25' }), received('old', { receivedOn: '2026-11-20' })] }),
    );
    expect(ids(s)).toEqual(['RECEIVED:acme', 'RECEIVED:nobody', 'RECEIVED:galil']);
  });
});

describe('MUT-507 matchInvoice: a receipt', () => {
  it('attaches to the payment it records when there is one, and lists the Owed it could settle after it', () => {
    const s = matchInvoice(facts({ docType: 'RECEIPT' }), input({ received: [received('pay')], owed: [owed('open', { grossMinor: shekels(2_000) })] }));
    expect(s.action).toBe('attach');
    expect(ids(s)).toEqual(['RECEIVED:pay', 'OWED:open']);
  });

  it("settles the client's open Owed when no payment records it", () => {
    const s = matchInvoice(
      facts({ docType: 'RECEIPT' }),
      input({
        owed: [
          owed('big', { grossMinor: shekels(5_000), postingDate: '2026-10-01' }),
          owed('exact', { grossMinor: shekels(1_500), paidMinor: shekels(330) }),
          owed('too-small', { grossMinor: shekels(1_500), paidMinor: shekels(331) }),
          owed('credited', { grossMinor: shekels(1_170), creditedMinor: shekels(1) }),
          owed('other-client', { customerId: 'galil', grossMinor: shekels(5_000) }),
          owed('installment', { origin: 'INSTALLMENT', grossMinor: shekels(5_000) }),
          owed('usd', { currency: 'USD', grossMinor: shekels(5_000) }),
        ],
        linked: { owed: new Set(['big']), received: new Set() },
      }),
    );
    expect(s.action).toBe('settle');
    expect(ids(s)).toEqual(['OWED:exact', 'OWED:big']);
  });

  it('settles nothing without a known client', () => {
    const s = matchInvoice(facts({ docType: 'RECEIPT', billedTo: { name: 'Someone New', registrationNo: null } }), input({ owed: [owed('open', { grossMinor: shekels(5_000) })] }));
    expect(s).toEqual({ action: 'add', candidates: [] });
  });

  it('a walk-in receipt with nobody billed goes to the daily total', () => {
    const s = matchInvoice(facts({ docType: 'RECEIPT', billedTo: { name: null, registrationNo: null } }), input({ received: [received('pay')] }));
    expect(s).toEqual({ action: 'daily', candidates: [] });
    expect(matchInvoice(facts({ docType: 'DAILY_SUMMARY', billedTo: { name: null, registrationNo: null } }), input()).action).toBe('daily');
  });
});

describe('MUT-507 matchInvoice: a credit note', () => {
  it("credits an open Owed of the client with enough outstanding, even one with its invoice attached, never one MTB3A invoiced", () => {
    const s = matchInvoice(
      facts({ docType: 'CREDIT_NOTE', grossMinor: shekels(200) }),
      input({
        owed: [
          owed('attached', { postingDate: '2026-11-30' }),
          owed('small', { grossMinor: shekels(199) }),
          owed('documented'),
          owed('installment', { origin: 'INSTALLMENT', postingDate: '2026-10-01' }),
          owed('other-client', { customerId: 'galil' }),
        ],
        linked: { owed: new Set(['attached']), received: new Set() },
        documented: { owed: new Set(['documented']), received: new Set() },
      }),
    );
    expect(s.action).toBe('credit');
    expect(ids(s)).toEqual(['OWED:attached', 'OWED:installment']);
  });

  it('stays a credit with nothing to pick when no Owed fits', () => {
    expect(matchInvoice(facts({ docType: 'CREDIT_NOTE' }), input())).toEqual({ action: 'credit', candidates: [] });
  });
});

describe('MUT-507 matchInvoice: before the rules', () => {
  it('a bill to this business is moved to receipts, whatever it matches', () => {
    expect(matchInvoice(facts({ billToYou: true }), input({ owed: [owed('x')], sameNumber: { entryKind: 'OWED', entryId: 'x' } }))).toEqual({ action: 'move_to_receipts', candidates: [] });
  });

  it('the same document number on a live link of the profile is a duplicate, naming that entry', () => {
    expect(matchInvoice(facts(), input({ owed: [owed('x')], sameNumber: { entryKind: 'OWED', entryId: 'earlier' } }))).toEqual({ action: 'duplicate', candidates: [{ entryKind: 'OWED', entryId: 'earlier' }] });
    expect(matchInvoice(facts({ docType: 'DAILY_SUMMARY', billedTo: { name: null, registrationNo: null } }), input({ sameNumber: { entryKind: 'RECEIVED', entryId: 'day' } })).action).toBe('duplicate');
  });

  it('an unknown document type is added', () => {
    expect(matchInvoice(facts({ docType: 'UNKNOWN' }), input({ owed: [owed('x')] }))).toEqual({ action: 'add', candidates: [] });
  });
});

describe('MUT-507 invoiceFactsOf: the effective fields (edited ?? read)', () => {
  const item = (over: Partial<IncomeInvoiceRecord>): IncomeInvoiceRecord => ({ readStatus: 'DONE', docType: 'TAX_INVOICE', billToYou: false, read: null, edited: null, ...over }) as IncomeInvoiceRecord;
  const f = <T>(value: T) => ({ value, source: 'ocr', confidence: 0.9 });
  const read = {
    readerVersion: 'invoice-1',
    number: f('3381'),
    documentDate: f('2026-12-01'),
    currency: f('ILS'),
    grossMinor: f('117000'),
    docType: f('TAX_INVOICE'),
    billedTo: { name: f('Acme Ltd'), registrationNo: f('514141414') },
  };

  it('is null until read, and for a read that found nothing nobody filled in', () => {
    expect(invoiceFactsOf(item({ readStatus: 'PENDING', read }))).toBeNull();
    expect(invoiceFactsOf(item({ readStatus: 'NONE' }))).toBeNull();
    expect(invoiceFactsOf(item({ readStatus: 'FAILED', read: null, edited: null }))).toBeNull();
  });

  it('takes the read values, and a person’s correction over each (a null they sent clears it)', () => {
    expect(invoiceFactsOf(item({ read }))).toEqual({ docType: 'TAX_INVOICE', billToYou: false, draft: false, copy: false, number: '3381', currency: 'ILS', grossMinor: 117000n, documentDate: '2026-12-01', billedTo: { name: 'Acme Ltd', registrationNo: '514141414' } });
    const edited = { grossMinor: '120000', docType: 'RECEIPT', billedToName: 'Acme Trading', number: null };
    expect(invoiceFactsOf(item({ read, edited, billToYou: true }))).toEqual({ docType: 'RECEIPT', billToYou: true, draft: false, copy: false, number: null, currency: 'ILS', grossMinor: 120000n, documentDate: '2026-12-01', billedTo: { name: 'Acme Trading', registrationNo: '514141414' } });
    expect(invoiceFactsOf(item({ readStatus: 'FAILED', read: null, docType: 'UNKNOWN', edited: { currency: 'USD', grossMinor: '5000' } }))).toMatchObject({ docType: null, currency: 'USD', grossMinor: 5000n, number: null });
  });

  it('ignores an amount that is not a whole number of minor units', () => {
    expect(invoiceFactsOf(item({ read: { ...read, grossMinor: f('12.5') } }))?.grossMinor).toBeNull();
  });
});

describe('MUT-2210: draft, copy true to original, amount tolerance', () => {
  it('a draft is flagged and carries no candidates, whatever else matches', () => {
    const s = matchInvoice(facts({ draft: true }), input({ owed: [owed('o1')] }));
    expect(s).toEqual({ action: 'draft', candidates: [] });
  });

  it('a copy true to original of an entry that already holds an invoice is a duplicate of it', () => {
    const s = matchInvoice(facts({ copy: true }), input({ owed: [owed('o1')], linked: { owed: new Set(['o1']), received: new Set() } }));
    expect(s.action).toBe('duplicate');
    expect(ids(s)).toEqual(['OWED:o1']);
  });

  it('a copy of nothing already imported is matched as usual', () => {
    const s = matchInvoice(facts({ copy: true }), input({ owed: [owed('o1')] }));
    expect(s.action).toBe('attach');
  });

  it('an Owed a shekel off is still suggested, an exact one ranks first', () => {
    const near = owed('near', { grossMinor: shekels(1_170) + 100n });
    const exact = owed('exact');
    expect(ids(matchInvoice(facts(), input({ owed: [near, exact] })))).toEqual(['OWED:exact', 'OWED:near']);
    expect(matchInvoice(facts(), input({ owed: [near] })).action).toBe('attach');
  });

  it('beyond the tolerance it is not a match', () => {
    const far = owed('far', { grossMinor: shekels(1_170) + 101n });
    expect(matchInvoice(facts(), input({ owed: [far] }))).toEqual({ action: 'add', candidates: [] });
  });

  it('a payment a shekel off matches an invoice-receipt in the window', () => {
    const near = received('p1', { amountMinor: shekels(1_170) - 100n });
    expect(matchInvoice(facts({ docType: 'INVOICE_RECEIPT' }), input({ received: [near] })).action).toBe('attach');
  });
});

