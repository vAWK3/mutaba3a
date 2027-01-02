import type { AppDependencies } from '../../app.js';
import type { MalafatRole } from '../../repositories/ports.js';
import { addExpense, connectDelegated, delegatedHarness, lawyer, malafatFirm, type DelegatedHarness } from './delegated.js';
import { json, read } from './oauth-agent.js';

/**
 * MUT-1894: one world of the connected-firm matrix: a Malafat firm with the "MTB3A owns the money" switch off or on, a
 * person of one role reaching it through one door (their own portal or phone session, Malafat acting as them, or
 * Malafat's firm key), and a Partner beside them who makes the records a test needs. Every record is new, so the
 * operations of one world never touch each other's.
 */

let n = 0;
const unique = () => `${++n}-${Math.random().toString(36).slice(2, 10)}`;
export const idem = () => ({ 'idempotency-key': `matrix-${unique()}` });
const reference = () => ({ provider: 'MALAFAT', externalId: `m-${unique()}` });

export type Door = 'portal' | 'malafat' | 'key';
export const ROLES = { Partner: 'PARTNER', Bookkeeper: 'BOOKKEEPER', Submitter: 'OFFICE_ADMIN' } as const satisfies Record<string, MalafatRole>;
export type RoleName = keyof typeof ROLES;
type Headers = Record<string, string>;
// eslint-disable-next-line @typescript-eslint/no-explicit-any -- response bodies, as in the other route tests
type Body = any;

export async function matrixWorld({ door, role, on, app }: { door: Door; role: RoleName; on: boolean; app?: Partial<AppDependencies> }) {
  const h: DelegatedHarness = await delegatedHarness(app ? { app } : {});
  const firm = await malafatFirm(h);
  const key: Headers = { authorization: `Bearer ${firm.orgKey}` };
  const partner = await lawyer(h, firm, 'PARTNER');
  const partnerHeaders: Headers = { ...partner.cookie, 'x-mutaba3a-profile': firm.organizationId };
  const person = role === 'Partner' ? partner : await lawyer(h, firm, ROLES[role]);
  const session: Headers = { ...person.cookie, 'x-mutaba3a-profile': firm.organizationId };
  const as: Headers = door === 'key' ? key : door === 'portal' ? session : (await connectDelegated(h, person, firm)).headers();
  if (on) await h.store.organizations.setMoneyOwnerMtb3a({ id: firm.organizationId, enabled: true, at: h.now(), audit: [] });

  const today = h.now().toISOString().slice(0, 10);
  const yesterday = new Date(h.now().getTime() - 86_400_000).toISOString().slice(0, 10);
  /** An edit of a record nobody touched since it was made. */
  const edit = (path: string, body: unknown, method = 'PATCH') => h.app.request(path, json(body, { ...as, 'if-match': '1' }, method));
  const send = (path: string, body: unknown, headers: Headers = as, method = 'POST') => h.app.request(path, json(body, { ...headers, ...idem() }, method));
  const get = (path: string, headers: Headers = as) => h.app.request(path, { headers });
  const must = async (res: Response, status: number): Promise<Body> => {
    if (res.status !== status) throw new Error(`setup answered ${res.status}, not ${status}: ${await res.text()}`);
    return status === 204 ? null : read(res);
  };

  await h.app.request('/v1/settings/vat', json({ rateBasisPoints: 1800, effectiveFrom: '2025-01-01' }, key, 'PUT'));
  const customer = await must(await send('/v1/customers', { name: `Haddad ${unique()}`, externalReference: reference() }, key), 201);
  const project = async (): Promise<Body> => must(await send('/v1/projects', { customerId: customer.id, name: `Case ${unique()}`, currency: 'ILS', externalReference: reference() }, key), 201);
  const agreementBody = (projectId: string) => ({ projectId, amount: '1000.00', pricingBasis: 'VAT_EXCLUSIVE', vatTreatment: 'EXEMPT', agreementDate: today, paymentTerms: 'EOM', installments: [{ label: 'I1', amount: '1000.00', trigger: { type: 'IMMEDIATE' } }] });

  /** Creates an agreement as `headers`; the first refusal (of the preview or of the write) is the answer. */
  const createAgreement = async (headers: Headers, projectId: string): Promise<Response> => {
    const body = agreementBody(projectId);
    const preview = await h.app.request('/v1/agreements/preview', json(body, headers));
    if (preview.status !== 200) return preview;
    return send('/v1/agreements', { ...body, previewToken: (await read(preview)).previewToken }, headers);
  };
  /** An open installment Malafat posted (1000.00 ILS). */
  const installment = async (): Promise<Body> => {
    const { id: projectId } = await project();
    const { agreement } = await must(await createAgreement(key, projectId), 201);
    const page = await must(await get(`/v1/receivables?projectId=${projectId}`, key), 200);
    return { ...page.items.find((r: Body) => r.agreementId === agreement.id), agreementId: agreement.id, projectId };
  };
  /** An Owed a Partner typed in MTB3A (500.00 ILS). */
  const owed = async (): Promise<Body> => must(await send('/v1/income', { kind: 'owed', amount: '500.00', currency: 'ILS', occurredOn: today, projectId: (await project()).id, title: 'Opinion' }, partnerHeaders), 201);
  /** Money received, recorded in MTB3A, with its client and unapplied (300.00 ILS). */
  const capture = async (headers: Headers = partnerHeaders): Promise<Body> => must(await send('/v1/income', { kind: 'received', amount: '300.00', currency: 'ILS', occurredOn: today, customerId: customer.id, method: 'BANK' }, headers), 201);
  const pay = async (headers: Headers, allocations: Array<{ receivableId: string; amount: string }>, amount = '400.00'): Promise<Response> => {
    const body = { customerId: customer.id, currency: 'ILS', amount, allocations };
    const preview = await h.app.request('/v1/allocations/preview', json(body, headers));
    if (preview.status !== 200) return preview;
    return send('/v1/payments', { ...body, receivedOn: today, method: 'BANK', previewToken: (await read(preview)).previewToken }, headers);
  };
  const allocate = async (headers: Headers, paymentId: string, allocations: Array<{ receivableId: string; amount: string }>): Promise<Response> => {
    const preview = await h.app.request('/v1/allocations/preview', json({ paymentId, allocations }, headers));
    if (preview.status !== 200) return preview;
    return send(`/v1/payments/${paymentId}/allocations`, { allocations, previewToken: (await read(preview)).previewToken }, headers);
  };
  const retainerBody = (projectId: string) => ({ projectId, monthlyAmount: '200.00', pricingBasis: 'VAT_EXCLUSIVE', startMonth: today.slice(0, 7), billingDay: 1, paymentTerms: 'EOM' });
  const createRetainer = async (headers: Headers, projectId: string): Promise<Response> => {
    const body = retainerBody(projectId);
    const preview = await h.app.request('/v1/retainers/preview', json(body, headers));
    if (preview.status !== 200) return preview;
    return send('/v1/retainers', { ...body, previewToken: (await read(preview)).previewToken }, headers);
  };
  /** A running retainer Malafat made (200.00 ILS a month). */
  const retainer = async (): Promise<string> => (await must(await createRetainer(key, (await project()).id), 201)).agreement.id;
  /** A change that has a preview: the first refusal (of the preview or of the write) is the answer. */
  const previewed = async (headers: Headers, path: string, body: Record<string, unknown>): Promise<Response> => {
    const preview = await h.app.request(`${path}/preview`, json(body, headers));
    if (preview.status !== 200) return preview;
    return send(path, { ...body, previewToken: (await read(preview)).previewToken }, headers);
  };
  const correct = async (headers: Headers, paymentId: string): Promise<Response> => {
    const body = { amount: '250.00', receivedOn: today, method: 'BANK', allocations: [] };
    const preview = await h.app.request(`/v1/payments/${paymentId}/correct/preview`, json(body, headers));
    if (preview.status !== 200) return preview;
    return send(`/v1/payments/${paymentId}/correct`, { ...body, previewToken: (await read(preview)).previewToken, reasonCode: 'ENTERED_BY_MISTAKE' }, headers);
  };
  return { h, firm, key, partner, partnerHeaders, person, session, as, today, yesterday, edit, customer, project, installment, owed, capture, pay, allocate, correct, createAgreement, createRetainer, retainer, previewed, send, get, must, expense: (headers: Headers = as) => addExpense(h, headers) };
}
export type MatrixWorld = Awaited<ReturnType<typeof matrixWorld>>;

/** Every operation of the matrix, by what a person would call it. Each makes its own records and answers a response. */
export const OPERATIONS: Record<string, (w: MatrixWorld) => Response | Promise<Response>> = {
  'add a client': (w) => w.send('/v1/customers', { name: `Levi ${unique()}` }),
  'edit a client Malafat made': async (w) => w.h.app.request(`/v1/customers/${w.customer.id}`, json({ phone: '0501234567' }, { ...w.as, 'if-match': String((await w.must(await w.get(`/v1/customers/${w.customer.id}`, w.key), 200)).version) }, 'PATCH')),
  'add a matter': (w) => w.send('/v1/projects', { customerId: w.customer.id, name: `Matter ${unique()}`, currency: 'ILS' }),
  'create an agreement': async (w) => w.createAgreement(w.as, (await w.project()).id),
  'cancel an agreement': async (w) => w.send(`/v1/agreements/${(await w.installment()).agreementId}/cancel`, {}),
  'create a retainer': async (w) => w.createRetainer(w.as, (await w.project()).id),
  'add to an agreement': async (w) => w.send(`/v1/agreements/${(await w.installment()).agreementId}/supplements`, { amount: '100.00', effectiveDate: w.today, distribution: 'NEW_INSTALLMENT', newInstallment: { label: 'I2', trigger: { type: 'IMMEDIATE' } } }),
  'lower an agreement': async (w) => w.previewed(w.as, `/v1/agreements/${(await w.installment()).agreementId}/reduce`, { by: '100.00', reasonCode: 'DISCOUNT' }),
  'change a retainer': async (w) => {
    const [year, month] = w.today.split('-').map(Number) as [number, number];
    const effectiveMonth = new Date(Date.UTC(year, month, 1)).toISOString().slice(0, 7);
    return w.previewed(w.as, `/v1/retainers/${await w.retainer()}/changes`, { effectiveMonth, monthlyAmount: '250.00', reason: 'New terms' });
  },
  'end a retainer': async (w) => w.send(`/v1/retainers/${await w.retainer()}/cancel`, { effectiveDate: w.today, finalMonth: 'FULL' }),
  'record income received': (w) => w.send('/v1/income', { kind: 'received', amount: '80.00', currency: 'ILS', occurredOn: w.today, customerId: w.customer.id }),
  'record income owed': async (w) => w.send('/v1/income', { kind: 'owed', amount: '80.00', currency: 'ILS', occurredOn: w.today, projectId: (await w.project()).id, title: 'Opinion' }),
  'record a payment on an installment (Malafat’s form)': async (w) => w.pay(w.as, [{ receivableId: (await w.installment()).id, amount: '400.00' }]),
  'apply a capture to an installment (Malafat’s form)': async (w) => w.allocate(w.as, (await w.capture()).id, [{ receivableId: (await w.installment()).id, amount: '300.00' }]),
  'settle an owed': async (w) => w.send(`/v1/receivables/${(await w.owed()).id}/settle`, {}),
  'settle an installment': async (w) => w.send(`/v1/receivables/${(await w.installment()).id}/settle`, {}),
  'settle several installments': async (w) => w.send('/v1/receivables/settle', { customerId: w.customer.id, currency: 'ILS', allocations: [{ receivableId: (await w.installment()).id, amount: '100.00' }, { receivableId: (await w.installment()).id, amount: '200.00' }] }),
  'apply an own capture to an installment': async (w) => {
    const made = await w.send('/v1/income', { kind: 'received', amount: '300.00', currency: 'ILS', occurredOn: w.today, customerId: w.customer.id });
    if (made.status !== 201) return made;
    return w.send(`/v1/payments/${(await read(made)).id}/apply`, { allocations: [{ receivableId: (await w.installment()).id, amount: '300.00' }] });
  },
  'credit an owed': async (w) => w.send(`/v1/receivables/${(await w.owed()).id}/credits`, { amount: '50.00', reason: 'Discount' }),
  'credit an installment': async (w) => w.send(`/v1/receivables/${(await w.installment()).id}/credits`, { amount: '50.00', reason: 'Discount' }),
  'write off an owed': async (w) => w.send(`/v1/receivables/${(await w.owed()).id}/write-off`, {}),
  'write off an installment': async (w) => w.send(`/v1/receivables/${(await w.installment()).id}/write-off`, {}),
  'reverse a capture': async (w) => w.send(`/v1/payments/${(await w.capture()).id}/reverse`, { reason: 'Mistake' }),
  'reverse a payment made in Malafat': async (w) => w.send(`/v1/payments/${(await w.must(await w.pay(w.key, [{ receivableId: (await w.installment()).id, amount: '400.00' }]), 201)).id}/reverse`, { reason: 'Mistake' }),
  'reverse a capture applied to an installment': async (w) => {
    const capture = await w.capture();
    await w.must(await w.allocate(w.key, capture.id, [{ receivableId: (await w.installment()).id, amount: '300.00' }]), 200);
    return w.send(`/v1/payments/${capture.id}/reverse`, { reason: 'Mistake' });
  },
  'correct a payment made in Malafat': async (w) => w.correct(w.as, (await w.must(await w.pay(w.key, [], '400.00'), 201)).id),
  'correct a capture': async (w) => w.correct(w.as, (await w.capture()).id),
  'set what was withheld on a capture': async (w) => {
    const capture = await w.capture();
    return w.h.app.request(`/v1/payments/${capture.id}/withholding`, json({ amount: '310.00', withholding: null }, { ...w.as, ...idem(), 'if-match': String(capture.version) }, 'PUT'));
  },
  'read the firm’s expenses': (w) => w.get('/v1/expenses'),
  'add an expense': (w) => w.expense(),
  'look up a save': async (w) => {
    const own = idem();
    const key = w.as === w.key;
    const body = key ? { name: `Lookup ${unique()}`, externalReference: reference() } : { occurredOn: w.today, amount: '10.00', currency: 'ILS', vendor: 'Court' };
    await w.must(await w.h.app.request(key ? '/v1/customers' : '/v1/expenses', json(body, { ...w.as, ...own })), 201);
    return w.get(`/v1/operations/${own['idempotency-key']}`);
  },
  'change the date of a capture': async (w) => w.edit(`/v1/payments/${(await w.capture()).id}`, { receivedOn: w.yesterday }),
  'change the date of a payment made in Malafat': async (w) => w.edit(`/v1/payments/${(await w.must(await w.pay(w.key, [], '400.00'), 201)).id}`, { receivedOn: w.yesterday }),
  'change the date of an owed': async (w) => w.edit(`/v1/income/${(await w.owed()).id}`, { occurredOn: w.yesterday }),
  'change the date of an owed they recorded': async (w) => {
    const made = await w.send('/v1/income', { kind: 'owed', amount: '80.00', currency: 'ILS', occurredOn: w.today, projectId: (await w.project()).id, title: 'Opinion' });
    if (made.status !== 201) return made;
    return w.edit(`/v1/income/${(await read(made)).id}`, { occurredOn: w.yesterday });
  },
  'change the date of received income': async (w) => w.edit(`/v1/income/${(await w.capture()).id}`, { occurredOn: w.yesterday }),
  'undo income they recorded': async (w) => {
    const made = await w.send('/v1/income', { kind: 'received', amount: '60.00', currency: 'ILS', occurredOn: w.today, customerId: w.customer.id });
    if (made.status !== 201) return made;
    return w.h.app.request(`/v1/income/${(await read(made)).id}`, { method: 'DELETE', headers: w.as });
  },
  'link income saved with no client': async (w) => {
    const loose = await w.must(await w.send('/v1/income', { kind: 'received', amount: '70.00', currency: 'ILS', occurredOn: w.today }, w.partnerHeaders), 201);
    return w.edit(`/v1/payments/${loose.id}/client`, { customerId: w.customer.id }, 'PUT');
  },
  // A duplicate saved with no client and undone: a real case on a live firm (31 December 2026).
  'undo income they recorded with no client': async (w) => {
    const made = await w.send('/v1/income', { kind: 'received', amount: '65.00', currency: 'ILS', occurredOn: w.today });
    if (made.status !== 201) return made;
    return w.h.app.request(`/v1/income/${(await read(made)).id}`, { method: 'DELETE', headers: w.as });
  },
  'link a client to income that was undone': async (w) => {
    const loose = await w.must(await w.send('/v1/income', { kind: 'received', amount: '75.00', currency: 'ILS', occurredOn: w.today }, w.partnerHeaders), 201);
    await w.must(await w.h.app.request(`/v1/income/${loose.id}`, { method: 'DELETE', headers: w.partnerHeaders }), 204);
    return w.edit(`/v1/payments/${loose.id}/client`, { customerId: w.customer.id }, 'PUT');
  },
  'apply an own capture to an owed': async (w) => {
    const made = await w.send('/v1/income', { kind: 'received', amount: '300.00', currency: 'ILS', occurredOn: w.today, customerId: w.customer.id });
    if (made.status !== 201) return made;
    return w.send(`/v1/payments/${(await read(made)).id}/apply`, { allocations: [{ receivableId: (await w.owed()).id, amount: '300.00' }] });
  },
};
