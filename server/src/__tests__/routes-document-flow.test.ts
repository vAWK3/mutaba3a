import { describe, expect, it } from 'vitest';
import { MemoryLedgerStore } from '../repositories/memory.js';
import { ADMIN, businessOf, idem, issuingHarness, json, person, read, shared, type AccountantHarness } from './helpers/accountants.js';

/**
 * MUT-2152 (ADR-637, epic MUT-2132): each document's `nextSteps` and `chain` over the routes, on the memory store, behind
 * DOCUMENT_FLOW. The steps come from the Israel pack's flow map; a payment recorded elsewhere comes from To issue.
 */
const ISSUER = { legalName: 'Barmajiyat Ltd.', vatId: '123456782', dealerType: 'COMPANY', city: 'Nazareth', address: 'Main St 1', phone: '0501234567' };
const EXEMPT = { ...ISSUER, dealerType: 'EXEMPT', vatId: '039337423' };
const line = (amount: string) => [{ description: 'Development', kind: 'SERVICE', quantity: '1', unitPrice: amount }];
const paid = { method: 'BANK', receivedOn: '2026-11-05' };

const harness = (options: { flow?: boolean } = {}) => issuingHarness({ store: new MemoryLedgerStore(), quotes: true, documentFlow: options.flow ?? true });

async function world(h: AccountantHarness, issuer: Record<string, unknown> = ISSUER) {
  const owner = await person(h);
  expect((await h.app.request(`/admin/v1/users/${owner.userId}/features/invoicing`, { method: 'PUT', headers: ADMIN })).status).toBe(200);
  const profileId = await businessOf(h, owner, 'Barmajiyat');
  const on = owner.on(profileId);
  expect((await h.app.request('/v1/issuer', json(issuer, on, 'PUT'))).status).toBe(200);
  expect((await h.app.request('/v1/issuing/numbering', json({ alreadyIssuing: false }, on, 'PUT'))).status).toBe(200);
  const customer = (await read(await h.app.request('/v1/customers', json({ name: 'Acme Digital Ltd.' }, { ...on, ...idem() })))) as { id: string };
  const issue = async (over: Record<string, unknown> = {}) => {
    const res = await h.app.request('/v1/issued-documents', json({ docType: 'TAX_INVOICE', documentDate: '2026-11-05', currency: 'ILS', language: 'en', customerId: customer.id, lines: line('1000.00'), ...over }, { ...on, ...idem() }));
    expect(res.status, await res.clone().text()).toBe(201);
    return (await read(res)) as { id: string; docType: string; number: number; receivableId: string | null };
  };
  const get = async (id: string, headers: Record<string, string> = on) => read(await h.app.request(`/v1/issued-documents/${id}`, { headers }));
  return { owner, profileId, on, customer, issue, get };
}
const kinds = (steps: { main: { action: string; docType: string } | null; others: Array<{ action: string; docType: string }> }) => ({ main: steps.main ? `${steps.main.action} ${steps.main.docType}` : null, others: steps.others.map((o) => `${o.action} ${o.docType}`) });
const chainOf = (doc: { chain: Array<{ id: string; relation: string; state: string; current: boolean }> }) => doc.chain.map((i) => [i.id, i.relation, i.state, i.current]);

describe('DOCUMENT_FLOW off (MUT-2152)', () => {
  it('no nextSteps or chain on a document or the list (even with include=flow), no flow map in the rules, no `document_flow` in /v1/me', async () => {
    const h = harness({ flow: false });
    const w = await world(h);
    const invoice = await w.issue();
    const doc = await w.get(invoice.id);
    expect(doc).not.toHaveProperty('nextSteps');
    expect(doc).not.toHaveProperty('chain');
    for (const item of (await read(await h.app.request('/v1/issued-documents?include=flow', { headers: w.on }))).items) {
      expect(item).not.toHaveProperty('nextSteps');
      expect(item).not.toHaveProperty('chain');
    }
    const rules = await read(await h.app.request('/v1/issuing/rules', { headers: w.on }));
    expect(rules.rules.dealerTypes[0]).not.toHaveProperty('nextSteps');
    expect((await read(await h.app.request('/v1/me', { headers: w.owner.auth }))).user.features).not.toContain('document_flow');
  });
});

describe('DOCUMENT_FLOW on (MUT-2152)', () => {
  it('/v1/me names `document_flow`; the rules carry each business type\'s flow map', async () => {
    const h = harness();
    const w = await world(h);
    expect((await read(await h.app.request('/v1/me', { headers: w.owner.auth }))).user.features).toContain('document_flow');
    const rules = await read(await h.app.request('/v1/issuing/rules', { headers: w.on }));
    const exempt = rules.rules.dealerTypes.find((d: { value: string }) => d.value === 'EXEMPT');
    expect(exempt.nextSteps).toEqual([
      { from: 'QUOTE', when: 'OPEN', action: 'ISSUE_FROM_QUOTE', to: 'PAYMENT_REQUEST', main: 'BY_PREFERENCE' },
      { from: 'QUOTE', when: 'OPEN', action: 'ISSUE_FROM_QUOTE', to: 'RECEIPT', main: 'BY_PREFERENCE' },
      { from: 'PAYMENT_REQUEST', when: 'OPEN', action: 'RECORD_PAYMENT', to: 'RECEIPT', main: true },
    ]);
    const company = rules.rules.dealerTypes.find((d: { value: string }) => d.value === 'COMPANY');
    expect(company.nextSteps.find((s: { from: string; to: string }) => s.from === 'TAX_INVOICE' && s.to === 'CREDIT_NOTE')).toEqual({ from: 'TAX_INVOICE', when: 'OPEN', action: 'ISSUE', to: 'CREDIT_NOTE', main: null });
  });

  it('quote → Issue from quote (transaction invoice) → tax invoice/receipt: each step, then the chain of three from any of them', async () => {
    const h = harness();
    const w = await world(h);
    const quote = await w.issue({ docType: 'QUOTE', lines: line('2000.00') });
    const open = await w.get(quote.id);
    // No preference on the client: ON_PAYMENT, so the tax invoice/receipt leads.
    expect(kinds(open.nextSteps)).toEqual({ main: 'ISSUE_FROM_QUOTE TAX_INVOICE_RECEIPT', others: ['ISSUE_FROM_QUOTE TAX_INVOICE', 'ISSUE_FROM_QUOTE PAYMENT_REQUEST'] });
    expect(open.nextSteps.main).toEqual({ action: 'ISSUE_FROM_QUOTE', docType: 'TAX_INVOICE_RECEIPT', appliesToDocumentId: null, quoteId: quote.id, fromEntry: null, amount: '2360.00', currency: 'ILS' });
    expect(chainOf(open)).toEqual([[quote.id, 'ROOT', 'OPEN', true]]);

    const request = await w.issue({ docType: 'PAYMENT_REQUEST', lines: line('2000.00'), fromQuote: { id: quote.id, share: { mode: 'FULL' } } });
    expect((await w.get(quote.id)).nextSteps).toEqual({ main: null, others: [] });
    const requestRead = await w.get(request.id);
    expect(requestRead.nextSteps.main).toEqual({ action: 'RECORD_PAYMENT', docType: 'TAX_INVOICE_RECEIPT', appliesToDocumentId: request.id, quoteId: null, fromEntry: null, amount: '2360.00', currency: 'ILS' });
    // MUT-2168: a tax invoice for the open amount, as an other step.
    expect(requestRead.nextSteps.others).toEqual([{ action: 'ISSUE', docType: 'TAX_INVOICE', appliesToDocumentId: request.id, quoteId: null, fromEntry: null, amount: '2360.00', currency: 'ILS' }]);

    const settles = await w.issue({ docType: 'TAX_INVOICE_RECEIPT', appliesToDocumentId: request.id, payment: paid, lines: line('2000.00') });
    for (const id of [quote.id, request.id, settles.id]) {
      const doc = await w.get(id);
      expect(doc.nextSteps).toEqual({ main: null, others: [] });
      expect(chainOf(doc)).toEqual([
        [quote.id, 'ROOT', 'ISSUED', id === quote.id],
        [request.id, 'ISSUED_FROM_QUOTE', 'COLLECTED', id === request.id],
        [settles.id, 'SETTLES_REQUEST', 'COLLECTED', id === settles.id],
      ]);
    }
    expect((await w.get(settles.id)).chain[1]).toMatchObject({ docType: 'PAYMENT_REQUEST', number: request.number, displayNumber: `PR-${String(request.number).padStart(4, '0')}` });
  });

  it('a tax invoice paid in part: Record payment for the rest, a credit note behind it; a full credit reads CREDITED in the chain', async () => {
    const h = harness();
    const w = await world(h);
    const invoice = await w.issue();
    const receipt = await w.issue({ docType: 'RECEIPT', appliesToDocumentId: invoice.id, payment: paid, lines: line('400.00') });
    const doc = await w.get(invoice.id);
    expect(kinds(doc.nextSteps)).toEqual({ main: 'RECORD_PAYMENT RECEIPT', others: ['ISSUE CREDIT_NOTE'] });
    expect(doc.nextSteps.main).toMatchObject({ appliesToDocumentId: invoice.id, amount: '780.00' });
    expect(chainOf(doc)).toEqual([[invoice.id, 'ROOT', 'PARTLY_COLLECTED', true], [receipt.id, 'PAYS', 'COLLECTED', false]]);

    const other = await w.issue();
    const credit = await w.issue({ docType: 'CREDIT_NOTE', originalId: other.id });
    const credited = await w.get(credit.id);
    expect(credited.nextSteps).toEqual({ main: null, others: [] });
    expect(chainOf(credited)).toEqual([[other.id, 'ROOT', 'CREDITED', false], [credit.id, 'CREDITS', 'ISSUED', true]]);
  });

  it('the list carries both only with include=flow, read for the page at once', async () => {
    const h = harness();
    const w = await world(h);
    const invoice = await w.issue();
    await w.issue({ docType: 'RECEIPT', appliesToDocumentId: invoice.id, payment: paid, lines: line('1180.00') });
    const plain = (await read(await h.app.request('/v1/issued-documents', { headers: w.on }))).items;
    for (const item of plain) expect(item).not.toHaveProperty('nextSteps');
    const items = (await read(await h.app.request('/v1/issued-documents?include=flow', { headers: w.on }))).items as Array<{ id: string; nextSteps: unknown; chain: Array<{ id: string; current: boolean }> }>;
    expect(items).toHaveLength(2);
    for (const item of items) {
      expect(item.nextSteps).toEqual({ main: null, others: [] });
      expect(item.chain.map((i) => i.id)).toEqual([invoice.id, items.find((i) => i.id !== invoice.id)!.id]);
      expect(item.chain.find((i) => i.current)!.id).toBe(item.id);
    }
  });

  it('a payment recorded elsewhere on a transaction invoice: its tax invoice/receipt from that entry leads, then it is gone', async () => {
    const h = harness();
    const w = await world(h);
    const request = await w.issue({ docType: 'PAYMENT_REQUEST' });
    const settled = await h.app.request('/v1/receivables/settle', json({ customerId: w.customer.id, currency: 'ILS', issue: false, allocations: [{ receivableId: request.receivableId, amount: '500.00' }] }, { ...w.on, ...idem() }));
    expect(settled.status, await settled.clone().text()).toBe(201);
    const doc = await w.get(request.id);
    expect(kinds(doc.nextSteps)).toEqual({ main: 'ISSUE TAX_INVOICE_RECEIPT', others: ['RECORD_PAYMENT TAX_INVOICE_RECEIPT'] });
    expect(doc.nextSteps.main).toMatchObject({ appliesToDocumentId: request.id, amount: '500.00', fromEntry: { received: expect.any(String), shareOf: null } });
    // What is left to collect is what the recorded payment did not cover.
    expect(doc.nextSteps.others[0]).toMatchObject({ amount: '680.00' });
    // The same item To issue shows.
    const due = await read(await h.app.request('/v1/documents-due', { headers: w.on }));
    const dueEntries = (due.groups as Array<{ items: Array<{ entry: { id: string }; appliesToDocumentId?: string }> }>).flatMap((g) => g.items);
    expect(dueEntries).toContainEqual(expect.objectContaining({ entry: expect.objectContaining({ id: doc.nextSteps.main.fromEntry.received }), appliesToDocumentId: request.id }));

    const res = await h.app.request('/v1/issued-documents', json({ docType: 'TAX_INVOICE_RECEIPT', documentDate: '2026-11-05', currency: 'ILS', language: 'en', customerId: w.customer.id, lines: line('423.73'), appliesToDocumentId: request.id, fromEntry: { kind: 'received', id: doc.nextSteps.main.fromEntry.received } }, { ...w.on, ...idem() }));
    expect(res.status, await res.clone().text()).toBe(201);
    // MUT-2168: once the payment has its document, the tax invoice for what is open is offered too.
    expect(kinds((await w.get(request.id)).nextSteps)).toEqual({ main: 'RECORD_PAYMENT TAX_INVOICE_RECEIPT', others: ['ISSUE TAX_INVOICE'] });
  });

  it('an exempt dealer: a transaction invoice is settled by a receipt; never a tax document step', async () => {
    const h = harness();
    const w = await world(h, EXEMPT);
    const quote = await w.issue({ docType: 'QUOTE' });
    expect(kinds((await w.get(quote.id)).nextSteps)).toEqual({ main: 'ISSUE_FROM_QUOTE RECEIPT', others: ['ISSUE_FROM_QUOTE PAYMENT_REQUEST'] });
    const request = await w.issue({ docType: 'PAYMENT_REQUEST' });
    expect(kinds((await w.get(request.id)).nextSteps)).toEqual({ main: 'RECORD_PAYMENT RECEIPT', others: [] });
  });

  it('an accountant with read access reads the steps and the chain; another profile\'s document is 404', async () => {
    const h = harness();
    const w = await world(h);
    const invoice = await w.issue();
    const acc = await shared(h, w.owner, w.profileId);
    const seen = await w.get(invoice.id, acc.on(w.profileId));
    expect(kinds(seen.nextSteps)).toEqual({ main: 'RECORD_PAYMENT RECEIPT', others: ['ISSUE CREDIT_NOTE'] });
    expect(seen.chain).toHaveLength(1);
    const stranger = await world(h);
    expect((await h.app.request(`/v1/issued-documents/${invoice.id}`, { headers: stranger.on })).status).toBe(404);
  });
});
