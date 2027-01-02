import { describe, expect, it } from 'vitest';
import { json, read } from './helpers/oauth-agent.js';
import { matrixWorld, type MatrixWorld } from './helpers/malafat-matrix.js';

/** MUT-2786, MUT-2787, MUT-2685: money recorded in MTB3A works Malafat's own charges once MTB3A owns the firm's money. */
const world = (role: 'Partner' | 'Bookkeeper' = 'Bookkeeper', door: 'portal' | 'malafat' = 'portal') => matrixWorld({ door, role, on: true });
const charge = async (w: MatrixWorld, id: string) => w.must(await w.get(`/v1/receivables/${id}`, w.key), 200);
const agreement = async (w: MatrixWorld, id: string) => w.must(await w.get(`/v1/agreements/${id}`, w.key), 200);

describe('paying a charge Malafat posted, from MTB3A (MUT-2786)', () => {
  it('takes a part payment, keeps the matter on the payment, and leaves the agreement as it was', async () => {
    const w = await world();
    const due = await w.installment();
    const before = await agreement(w, due.agreementId);
    const { payment, receivable } = await w.must(await w.send(`/v1/receivables/${due.id}/settle`, { amount: '400.00' }), 201);
    expect(receivable).toMatchObject({ outstanding: '600.00' });
    expect(payment).toMatchObject({ amount: '400.00', customerId: w.customer.id, projectId: due.projectId });
    const after = await agreement(w, due.agreementId);
    expect(after.version).toBe(before.version);
    expect(after.status).toBe(before.status);
  });

  it('refuses more than is left, and writes nothing', async () => {
    const w = await world();
    const due = await w.installment();
    const res = await w.send(`/v1/receivables/${due.id}/settle`, { amount: '1000.01' });
    expect(res.status).toBe(422);
    expect((await read(res)).error.details.reason).toBe('ALLOCATION_EXCEEDS_OUTSTANDING');
    expect(await charge(w, due.id)).toMatchObject({ outstanding: '1000.00' });
  });

  it('reversing the payment reopens the charge, not the agreement', async () => {
    const w = await world();
    const due = await w.installment();
    const { payment } = await w.must(await w.send(`/v1/receivables/${due.id}/settle`, {}), 201);
    const before = await agreement(w, due.agreementId);
    await w.must(await w.send(`/v1/payments/${payment.id}/reverse`, { reason: 'Mistake' }), 200);
    expect(await charge(w, due.id)).toMatchObject({ outstanding: '1000.00' });
    expect((await agreement(w, due.agreementId)).version).toBe(before.version);
  });

  it('one payment pays an installment and an owed together', async () => {
    const w = await world();
    const [due, owed] = [await w.installment(), await w.owed()];
    const { payment } = await w.must(await w.send('/v1/receivables/settle', { customerId: w.customer.id, currency: 'ILS', allocations: [{ receivableId: due.id, amount: '1000.00' }, { receivableId: owed.id, amount: '500.00' }] }), 201);
    expect(payment).toMatchObject({ amount: '1500.00', unallocated: '0.00' });
    expect(await charge(w, due.id)).toMatchObject({ outstanding: '0.00' });
  });

  it('applies a payment recorded in Malafat, and refuses another client’s charge', async () => {
    const w = await world();
    const due = await w.installment();
    const made = await w.must(await w.pay(w.key, [], '400.00'), 201);
    await w.must(await w.send(`/v1/payments/${made.id}/apply`, { allocations: [{ receivableId: due.id, amount: '400.00' }] }), 200);
    expect(await charge(w, due.id)).toMatchObject({ outstanding: '600.00' });

    const other = await w.must(await w.send('/v1/customers', { name: 'Other client' }), 201);
    const theirs = await w.must(await w.send('/v1/income', { kind: 'received', amount: '50.00', currency: 'ILS', occurredOn: w.today, customerId: other.id }), 201);
    expect((await w.send(`/v1/payments/${theirs.id}/apply`, { allocations: [{ receivableId: due.id, amount: '50.00' }] })).status).toBe(404);
  });

  it('names the bank account in the same step on a payment someone else recorded', async () => {
    const w = await world('Bookkeeper');
    const account = await w.must(await w.send('/v1/payment-accounts', { kind: 'BANK', tail: '1234', bankCode: '12', label: 'Main' }, w.partnerHeaders), 201);
    const theirs = await w.capture();
    const due = await w.installment();
    const res = await w.send(`/v1/payments/${theirs.id}/apply`, { allocations: [{ receivableId: due.id, amount: '300.00' }], paymentAccountId: account.id });
    expect(res.status, await res.clone().text()).toBe(200);
    expect((await w.h.store.payments.getById(w.firm.organizationId, theirs.id))?.paymentAccountId).toBe(account.id);
  });

  it('a disconnected firm’s charges stay out of reach', async () => {
    const w = await world('Partner');
    const due = await w.installment();
    const integration = await w.h.store.integrations.findByOrganizationAndProvider(w.firm.organizationId, 'MALAFAT');
    await w.h.store.integrations.disconnect(integration!.id, w.h.now());
    expect((await w.send(`/v1/receivables/${due.id}/settle`, {})).status).toBe(404);
  });
});

describe('a charge a Partner writes off or credits (MUT-2787, MUT-2684)', () => {
  it('appears in Written off, and its undo makes it owed again', async () => {
    const w = await world('Partner');
    const due = await w.installment();
    await w.must(await w.send(`/v1/receivables/${due.id}/write-off`, {}), 200);
    expect((await read(await w.get('/v1/receivables/written-off'))).items.map((r: { id: string }) => r.id)).toEqual([due.id]);
    await w.must(await w.send(`/v1/receivables/${due.id}/undo-write-off`, {}), 200);
    expect(await charge(w, due.id)).toMatchObject({ outstanding: '1000.00' });
  });
});

describe('who a credit is written down to (MUT-2684)', () => {
  it('MUT-2684: a Partner’s credit through Malafat is audited as that person, not the firm key', async () => {
    const w = await world('Partner', 'malafat');
    const due = await w.installment();
    const { credit } = await w.must(await w.send(`/v1/receivables/${due.id}/credits`, { amount: '50.00', reason: 'Discount' }), 201);
    const rows = (await w.h.store.audit.listByOrganization(w.firm.organizationId, 200)).filter((r) => r.action === 'receivable.credited' && r.entityId === due.id);
    expect(rows).toMatchObject([{ actorType: 'USER', actorId: w.person.userId, metadata: { creditId: credit.id } }]);
  });
});

describe('correcting money recorded in MTB3A, through Malafat (MUT-2787)', () => {
  it('keeps where it was recorded and its matter, and gives the corrected amount', async () => {
    const w = await world('Bookkeeper', 'malafat');
    const due = await w.installment();
    const { payment } = await w.must(await w.send(`/v1/receivables/${due.id}/settle`, { amount: '400.00' }), 201);
    const { reversed, payment: replacement } = await w.must(await w.correct(w.as, payment.id), 200);
    expect(reversed.status).toBe('REVERSED');
    expect(replacement).toMatchObject({ amount: '250.00', replacesPaymentId: payment.id });
    const [was, is] = await Promise.all([payment.id, replacement.id].map((id) => w.h.store.payments.getById(w.firm.organizationId, id)));
    expect(is).toMatchObject({ origin: 'CAPTURE', projectId: due.projectId, captureSource: was!.captureSource });
    expect(await charge(w, due.id)).toMatchObject({ outstanding: '1000.00' });
  });

  it('refuses one with a cheque, which a correction would lose', async () => {
    const w = await matrixWorld({ door: 'malafat', role: 'Partner', on: true, app: { cheques: true } });
    const made = await w.must(await w.send('/v1/income', { kind: 'received', amount: '300.00', currency: 'ILS', occurredOn: w.today, customerId: w.customer.id, method: 'CHEQUE', cheque: { number: '1001', bankCode: '12', branch: '345', account: '123456', maturityOn: w.today } }), 201);
    const res = await w.correct(w.as, made.id);
    expect(res.status).toBe(422);
    expect((await read(res)).error.details.reason).toBe('PAYMENT_NOT_CORRECTABLE');
  });
});

describe('looking up a save through Malafat (MUT-2685)', () => {
  it('finds only what the person saved on this firm', async () => {
    const w = await world('Partner', 'malafat');
    const personal = (await read(await w.h.app.request('/v1/me', { headers: w.person.cookie }))).profiles.find((p: { id: string }) => p.id !== w.firm.organizationId);
    const expense = { occurredOn: w.today, amount: '10.00', currency: 'ILS', vendor: 'Kiosk' };
    await w.must(await w.h.app.request('/v1/expenses', json(expense, { ...w.person.cookie, 'x-mutaba3a-profile': personal.id, 'idempotency-key': 'mine-only-0001' })), 201);
    expect((await w.get('/v1/operations/mine-only-0001')).status).toBe(404);
    expect((await w.get('/v1/operations/mine-only-0001', { ...w.as, 'x-mutaba3a-profile': personal.id })).status).toBe(404);

    await w.must(await w.h.app.request('/v1/expenses', json(expense, { ...w.partnerHeaders, 'idempotency-key': 'partners-own-01' })), 201);
    const stranger = await matrixWorld({ door: 'malafat', role: 'Bookkeeper', on: true });
    expect((await stranger.get('/v1/operations/partners-own-01')).status).toBe(404);
  });

  it('MUT-2685: on the same firm, Malafat acting as one member finds neither another member’s save nor the firm key’s', async () => {
    const w = await world('Bookkeeper', 'malafat');
    const body = { kind: 'received', amount: '30.00', currency: 'ILS', occurredOn: w.today, customerId: w.customer.id };
    await w.must(await w.h.app.request('/v1/income', json(body, { ...w.partnerHeaders, 'idempotency-key': 'same-firm-partner-01' })), 201);
    await w.must(await w.h.app.request('/v1/customers', json({ name: 'By the key', externalReference: { provider: 'MALAFAT', externalId: 'key-made-01' } }, { ...w.key, 'idempotency-key': 'same-firm-apikey-01' })), 201);
    // Both keys exist on this firm: whoever saved them finds them.
    expect((await w.get('/v1/operations/same-firm-partner-01', w.partnerHeaders)).status).toBe(200);
    expect((await w.get('/v1/operations/same-firm-apikey-01', w.key)).status).toBe(200);
    expect((await w.get('/v1/operations/same-firm-partner-01')).status).toBe(404);
    expect((await w.get('/v1/operations/same-firm-apikey-01')).status).toBe(404);
  });

  it('lets the lost save be found and never recorded twice', async () => {
    const w = await world('Bookkeeper', 'malafat');
    const body = { kind: 'received', amount: '90.00', currency: 'ILS', occurredOn: w.today, customerId: w.customer.id };
    const made = await w.must(await w.h.app.request('/v1/income', json(body, { ...w.as, 'idempotency-key': 'lost-answer-001' })), 201);
    const found = await w.must(await w.get('/v1/operations/lost-answer-001'), 200);
    expect(JSON.stringify(found)).toContain(made.id);
  });
});

describe('asking whether the money is recorded already (MUT-2560)', () => {
  const ask = (w: MatrixWorld, over: Record<string, string> = {}) => w.get(`/v1/payments/lookalikes?${new URLSearchParams({ amount: '400.00', currency: 'ILS', receivedOn: w.today, ...over })}`);

  it('finds a payment made in Malafat for income with no client, and names where it was recorded', async () => {
    const w = await world();
    const made = await w.must(await w.pay(w.key, [{ receivableId: (await w.installment()).id, amount: '400.00' }]), 201);
    const { items } = await w.must(await ask(w), 200);
    expect(items).toEqual([expect.objectContaining({ id: made.id, amount: '400.00', recordedIn: 'MALAFAT', customer: { id: w.customer.id, name: w.customer.name }, onStatement: false, document: null })]);
  });

  it('answers Malafat too, and leaves out reversed payments and other clients’', async () => {
    const w = await world('Bookkeeper', 'malafat');
    const mine = await w.must(await w.send('/v1/income', { kind: 'received', amount: '400.00', currency: 'ILS', occurredOn: w.today }, w.partnerHeaders), 201);
    expect((await w.must(await ask(w, { customerId: w.customer.id }), 200)).items).toMatchObject([{ id: mine.id, recordedIn: 'MTB3A', customer: null }]);
    await w.must(await w.send(`/v1/payments/${mine.id}/reverse`, { reason: 'Mistake' }), 200);
    expect((await w.must(await ask(w), 200)).items).toEqual([]);
  });

  it('MAL-1935: for a client MTB3A does not have, only the ones with no client, however many others fit; the list filters the same', async () => {
    const w = await world('Bookkeeper', 'malafat');
    const open = await w.must(await w.send('/v1/income', { kind: 'received', amount: '400.00', currency: 'ILS', occurredOn: w.today }, w.partnerHeaders), 201);
    for (let n = 0; n < 6; n += 1) await w.must(await w.pay(w.key, [], '400.00'), 201);
    expect((await w.must(await ask(w, { noClient: 'true' }), 200)).items).toMatchObject([{ id: open.id, customer: null }]);
    expect((await w.must(await w.get('/v1/payments?noClient=true&status=POSTED', w.key), 200)).items).toMatchObject([{ id: open.id, customerId: null }]);
  });

  it('MAL-1935: a matter named with the client is theirs and in the payment’s currency, when MTB3A owns the money too', async () => {
    const w = await world('Bookkeeper', 'malafat');
    const other = await w.must(await w.h.app.request('/v1/customers', json({ name: 'Other', externalReference: { provider: 'MALAFAT', externalId: 'client-other' } }, { ...w.key, 'idempotency-key': 'other-client-01' })), 201);
    const matter = async (customerId: string, currency: string, n: number) =>
      w.must(await w.h.app.request('/v1/projects', json({ customerId, name: `Case ${n}`, currency, externalReference: { provider: 'MALAFAT', externalId: `matter-mal1935-${n}` } }, { ...w.key, 'idempotency-key': `matter-mal1935-${n}` })), 201);
    const saved = await w.must(await w.send('/v1/income', { kind: 'received', amount: '55.00', currency: 'ILS', occurredOn: w.today }, w.partnerHeaders), 201);
    const give = (projectId: string) => w.h.app.request(`/v1/payments/${saved.id}/client`, json({ customerId: w.customer.id, projectId }, { ...w.as, 'if-match': String(saved.version) }, 'PUT'));
    for (const [project, reason] of [[await matter(other.id, 'ILS', 1), 'PROJECT_CUSTOMER_MISMATCH'], [await matter(w.customer.id, 'USD', 2), 'CURRENCY_MISMATCH']] as const) {
      const res = await give(project.id);
      expect(res.status).toBe(422);
      expect((await read(res)).error.details).toMatchObject({ reason });
    }
    const mine = await matter(w.customer.id, 'ILS', 3);
    expect(await w.must(await give(mine.id), 200)).toMatchObject({ customerId: w.customer.id, projectId: mine.id });
  });

  it('asks nothing while the switch is off', async () => {
    const w = await matrixWorld({ door: 'portal', role: 'Partner', on: false });
    await w.must(await w.pay(w.key, [], '400.00'), 201);
    expect((await w.must(await ask(w), 200)).items).toEqual([]);
  });
});

describe('an entry an invoice took keeps the payment it has (MUT-2763)', () => {
  it('a payment Malafat recorded on it is refused at the preview and at the correction, and stays', async () => {
    const w = await world('Partner', 'malafat');
    const due = await w.installment();
    const made = await w.must(await w.pay(w.as, [{ receivableId: due.id, amount: '400.00' }]), 201);
    (w.h.store as unknown as { recs: Map<string, { origin: string }> }).recs.get(due.id)!.origin = 'ISSUED_DOCUMENT';
    for (const allocations of [[], [{ receivableId: due.id, amount: '400.00' }]]) {
      const body = { amount: '400.00', receivedOn: w.today, method: 'CASH', allocations };
      const preview = await w.h.app.request(`/v1/payments/${made.id}/correct/preview`, json(body, w.as));
      expect(preview.status).toBe(409);
      expect((await read(preview)).error.details).toMatchObject({ reason: 'HAS_DOCUMENT', receivableId: due.id });
      const corrected = await w.send(`/v1/payments/${made.id}/correct`, { ...body, previewToken: 'x'.repeat(64), reasonCode: 'ENTERED_BY_MISTAKE' });
      expect(corrected.status).toBe(409);
      expect((await read(corrected)).error.details).toMatchObject({ reason: 'HAS_DOCUMENT', receivableId: due.id });
    }
    expect(await w.must(await w.get(`/v1/payments/${made.id}`, w.key), 200)).toMatchObject({ status: 'POSTED', unallocated: '0.00' });
  });

  it('is never offered for another payment, and naming it is refused', async () => {
    const w = await world('Partner', 'malafat');
    const due = await w.installment();
    (w.h.store as unknown as { recs: Map<string, { origin: string }> }).recs.get(due.id)!.origin = 'ISSUED_DOCUMENT';
    const ask = (body: Record<string, unknown>) => w.h.app.request('/v1/allocations/preview', json({ customerId: w.customer.id, currency: 'ILS', amount: '400.00', ...body }, w.as));
    expect(await w.must(await ask({ strategy: 'OLDEST_FIRST' }), 200)).toMatchObject({ eligible: [], allocations: [], unallocated: '400.00' });
    const named = await ask({ allocations: [{ receivableId: due.id, amount: '400.00' }] });
    expect(named.status).toBe(409);
    expect((await read(named)).error.details).toMatchObject({ reason: 'HAS_DOCUMENT', receivableId: due.id });
  });

  it('taken while the correction was being saved, it keeps its payment', async () => {
    const w = await world('Partner', 'malafat');
    const due = await w.installment();
    const made = await w.must(await w.pay(w.as, [{ receivableId: due.id, amount: '400.00' }]), 201);
    const body = { amount: '400.00', receivedOn: w.today, method: 'CASH', allocations: [] };
    const preview = await w.must(await w.h.app.request(`/v1/payments/${made.id}/correct/preview`, json(body, w.as)), 200);
    const store = w.h.store;
    const correct = store.payments.correct;
    store.payments.correct = async (...args) => {
      (store as unknown as { recs: Map<string, { origin: string }> }).recs.get(due.id)!.origin = 'ISSUED_DOCUMENT';
      return correct(...args);
    };
    const res = await w.send(`/v1/payments/${made.id}/correct`, { ...body, previewToken: preview.previewToken, reasonCode: 'ENTERED_BY_MISTAKE' });
    expect(res.status).toBe(409);
    expect((await read(res)).error.details).toMatchObject({ reason: 'HAS_DOCUMENT', receivableId: due.id });
    expect(await w.must(await w.get(`/v1/payments/${made.id}`, w.key), 200)).toMatchObject({ status: 'POSTED', unallocated: '0.00' });
  });
});

describe('a client with an entry that has no matter (MUT-2824)', () => {
  it('Malafat records a payment for them, and it is not offered that entry', async () => {
    const w = await world('Partner', 'malafat');
    await w.must(await w.send('/v1/income', { kind: 'owed', amount: '70.00', currency: 'ILS', occurredOn: w.today, customerId: w.customer.id }, w.partnerHeaders), 201);
    const due = await w.installment();
    await w.must(await w.pay(w.as, [{ receivableId: due.id, amount: '400.00' }]), 201);
    expect(await charge(w, due.id)).toMatchObject({ outstanding: '600.00' });
  });
});

describe('tax withheld at source, through Malafat (MUT-2763)', () => {
  const at = (w: MatrixWorld) => ({ customerId: w.customer.id, currency: 'ILS' });
  const record = async (w: MatrixWorld, body: Record<string, unknown> & { amount: string; allocations: unknown[] }) => {
    const { amount, allocations } = body;
    const preview = await w.must(await w.h.app.request('/v1/allocations/preview', json({ ...at(w), amount, allocations }, w.as)), 200);
    return w.send('/v1/payments', { ...at(w), receivedOn: w.today, method: 'BANK', ...body, previewToken: preview.previewToken });
  };
  const correct = async (w: MatrixWorld, id: string, body: Record<string, unknown>) => {
    const preview = await w.must(await w.h.app.request(`/v1/payments/${id}/correct/preview`, json(body, w.as)), 200);
    return w.must(await w.send(`/v1/payments/${id}/correct`, { ...body, previewToken: preview.previewToken, reasonCode: 'ENTERED_BY_MISTAKE' }), 200);
  };

  it('a payment settles the whole charge; correcting the notes keeps what was withheld, null removes it', async () => {
    const w = await matrixWorld({ door: 'malafat', role: 'Partner', on: false, app: { withholdingTax: true } });
    const due = await w.installment();
    const allocations = [{ receivableId: due.id, amount: '1000.00' }];
    const made = await w.must(await record(w, { amount: '1000.00', allocations, withholding: { percent: '5' } }), 201);
    expect(made).toMatchObject({ amount: '1000.00', withheld: '50.00', withholdingPercent: '5' });
    expect(await charge(w, due.id)).toMatchObject({ outstanding: '0.00' });

    const terms = { amount: '1000.00', receivedOn: w.today, method: 'BANK', allocations };
    const noted = (await correct(w, made.id, { ...terms, notes: 'Certificate received' })).payment;
    expect(noted).toMatchObject({ notes: 'Certificate received', withheld: '50.00', withholdingPercent: '5' });
    const removed = (await correct(w, noted.id, { ...terms, withholding: null })).payment;
    expect(removed).toMatchObject({ amount: '1000.00', withheld: '0.00' });
    expect(await charge(w, due.id)).toMatchObject({ outstanding: '0.00' });
  });

  it('a reversed payment recorded again keeps it when left out', async () => {
    const w = await matrixWorld({ door: 'malafat', role: 'Partner', on: false, app: { withholdingTax: true } });
    const made = await w.must(await record(w, { amount: '400.00', allocations: [], withholding: { amount: '20.00' } }), 201);
    await w.must(await w.send(`/v1/payments/${made.id}/reverse`, { reason: 'Mistake' }), 200);
    const again = await w.must(await record(w, { amount: '400.00', allocations: [], replacesPaymentId: made.id }), 201);
    expect(again).toMatchObject({ withheld: '20.00' });
  });

  it('is counted once when two payments replace the reversed one, and never in another currency', async () => {
    const w = await matrixWorld({ door: 'malafat', role: 'Partner', on: false, app: { withholdingTax: true } });
    const reversed = async () => {
      const made = await w.must(await record(w, { amount: '400.00', allocations: [], withholding: { amount: '20.00' } }), 201);
      await w.must(await w.send(`/v1/payments/${made.id}/reverse`, { reason: 'Mistake' }), 200);
      return made.id as string;
    };
    const split = await reversed();
    const first = await w.must(await record(w, { amount: '250.00', allocations: [], replacesPaymentId: split }), 201);
    const second = await w.must(await record(w, { amount: '150.00', allocations: [], replacesPaymentId: split }), 201);
    expect([first.withheld, second.withheld]).toEqual(['20.00', '0.00']);

    // Corrected since: what stands for it is a later payment, and it still carries the tax once.
    const chain = await reversed();
    const once = await w.must(await record(w, { amount: '250.00', allocations: [], replacesPaymentId: chain }), 201);
    const corrected = (await correct(w, once.id, { amount: '250.00', receivedOn: w.today, method: 'BANK', allocations: [], notes: 'Certificate received' })).payment;
    const rest = { amount: '150.00', allocations: [], replacesPaymentId: chain };
    expect([corrected.withheld, (await w.must(await record(w, rest), 201)).withheld]).toEqual(['20.00', '0.00']);

    // Reversed with nothing in its place: no payment carries it, so the next one does.
    const undone = await reversed();
    const gone = await w.must(await record(w, { amount: '250.00', allocations: [], replacesPaymentId: undone }), 201);
    await w.must(await w.send(`/v1/payments/${gone.id}/reverse`, { reason: 'Mistake' }), 200);
    expect((await w.must(await record(w, { ...rest, replacesPaymentId: undone }), 201)).withheld).toBe('20.00');

    // Two branches of one chain: a replacement of the first, and a replacement of its replacement.
    const root = await reversed();
    const branch = await w.must(await record(w, { amount: '250.00', allocations: [], replacesPaymentId: root }), 201);
    await w.must(await w.send(`/v1/payments/${branch.id}/reverse`, { reason: 'Mistake' }), 200);
    const one = await w.must(await record(w, { ...rest, replacesPaymentId: root }), 201);
    const two = await w.must(await record(w, { ...rest, replacesPaymentId: branch.id }), 201);
    expect([one.withheld, two.withheld]).toEqual(['20.00', '0.00']);

    const abroad = { ...at(w), currency: 'USD', amount: '400.00', allocations: [] };
    const preview = await w.must(await w.h.app.request('/v1/allocations/preview', json(abroad, w.as)), 200);
    const usd = await w.must(await w.send('/v1/payments', { ...abroad, receivedOn: w.today, method: 'BANK', replacesPaymentId: await reversed(), previewToken: preview.previewToken }), 201);
    expect(usd).toMatchObject({ currency: 'USD', withheld: '0.00' });
  });

  it('is refused while the feature is off', async () => {
    const w = await world('Partner', 'malafat');
    const res = await record(w, { amount: '400.00', allocations: [], withholding: { percent: '5' } });
    expect((await read(res)).error.details.reason).toBe('WITHHOLDING_UNAVAILABLE');
  });
});
