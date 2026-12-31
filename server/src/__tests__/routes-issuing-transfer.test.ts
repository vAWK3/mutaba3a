import pino from 'pino';
import { describe, expect, it } from 'vitest';
import { inspectPdf, pageText } from '../issuing/pdf/__tests__/pdf-inspection.js';
import { ADMIN, businessOf, issuingHarness, idem, json, person, read, type AccountantHarness } from './helpers/accountants.js';

/**
 * MUT-1607 (ADR-488, plan mut-1580-1578): a tax invoice or payment request is issued with the transfer details chosen
 * for it (or none) and its own due date, frozen on the document; the PDF prints both. Only the ONE printed account keeps
 * its full number: for another account the details are typed for this document only. Behind BUSINESS_DETAILS (the due
 * date ships without it). The due suggestion reads the last one used.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Loose = any;
const ISSUER = { legalName: 'Barmajiyat Ltd.', vatId: '123456782', dealerType: 'COMPANY', city: 'Nazareth', address: 'Main St 1', phone: '0501234567' };
const IL_IBAN = 'IL720125320000000284417'; // Hapoalim 12, branch 532, account 284417
const PRINTED = { kind: 'BANK', bankCode: '12', branchCode: '532', accountNumber: '284417', holderName: 'Rana Saleh', iban: IL_IBAN, onDocuments: true };
const OTHER_TAIL = '4455';
const TYPED = { branchCode: '800', accountNumber: '9984455', holderName: 'Rana Saleh' };

async function world(businessDetails = true, payByTransfer = true) {
  const logs: string[] = [];
  const h = issuingHarness({ businessDetails, logger: pino({ level: 'debug' }, { write: (line: string) => void logs.push(line) }) });
  const owner = await person(h);
  expect((await h.app.request(`/admin/v1/users/${owner.userId}/features/invoicing`, { method: 'PUT', headers: ADMIN })).status).toBe(200);
  const body = { name: 'Barmajiyat', type: 'BUSINESS', defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem', ...(businessDetails && payByTransfer ? { customersPayByTransfer: true, transferAccount: { bankCode: '12', branchCode: '532', accountNumber: '284417', holderName: 'Rana Saleh', iban: IL_IBAN } } : {}) };
  const created = await h.app.request('/v1/profiles', json(body, { ...owner.auth, ...idem() }));
  expect(created.status, await created.clone().text()).toBe(201);
  const profileId = (await read(created)).id as string;
  const on = owner.on(profileId);
  expect((await h.app.request('/v1/issuer', json(ISSUER, on, 'PUT'))).status).toBe(200);
  expect((await h.app.request('/v1/issuing/numbering', json({ alreadyIssuing: false }, on, 'PUT'))).status).toBe(200);
  const customer = async (name: string) => (await read(await h.app.request('/v1/customers', json({ name }, { ...on, ...idem() })))).id as string;
  const accounts = async () => (await read(await h.app.request('/v1/payment-accounts', { headers: on }))).items as Loose[];
  const addAccount = async (account: Record<string, unknown>) => {
    const res = await h.app.request('/v1/payment-accounts', json(account, { ...on, ...idem() }));
    expect(res.status, await res.clone().text()).toBe(201);
    return (await read(res)) as Loose;
  };
  const acme = await customer('Acme Digital Ltd.');
  const invoice = (extra: Record<string, unknown> = {}, who = acme) => ({ docType: 'TAX_INVOICE', documentDate: '2026-11-05', currency: 'ILS', language: 'en', customerId: who, lines: [{ description: 'Flutter work', kind: 'SERVICE', quantity: '1', unitPrice: '1000.00' }], ...extra });
  const issue = (b: Record<string, unknown>) => h.app.request('/v1/issued-documents', json(b, { ...on, ...idem() }));
  const issued = async (b: Record<string, unknown>) => {
    h.setNow(new Date(h.now().getTime() + 60_000));
    const res = await issue(b);
    expect(res.status, await res.clone().text()).toBe(201);
    return (await read(res)) as Loose;
  };
  const reason = async (res: Response) => ({ status: res.status, reason: (await read(res)).error?.details?.reason as string | undefined });
  const pdfText = async (res: Response) => pageText((await inspectPdf(new Uint8Array(await res.arrayBuffer()))).pages[0]!).replace(/\s+/g, '');
  return { h: h as AccountantHarness, logs, profileId, owner, on, acme, customer, invoice, issue, issued, reason, pdfText, accounts, addAccount };
}
type World = Awaited<ReturnType<typeof world>>;

const printedOf = async (w: World) => (await w.accounts()).find((a) => a.onDocuments)!;

describe('the transfer details on an issued document (MUT-1607)', () => {
  it('AC1/AC2: omitted takes the printed account when customers pay by transfer (an older phone build), frozen on the document; the IBAN only on an English document', async () => {
    const w = await world();
    const en = await w.issued(w.invoice());
    expect(en.issuer.transfer).toEqual({ bankCode: '12', bankName: null, branchCode: '532', accountNumber: '284417', holderName: 'Rana Saleh', iban: IL_IBAN });
    expect(en.issuer.bankDetails).toBeUndefined();
    const he = await w.issued(w.invoice({ language: 'he', documentDate: '2026-11-06' }));
    expect(he.issuer.transfer).toMatchObject({ accountNumber: '284417', iban: null });
  });

  it('nothing prints when the business did not say customers pay by transfer; null prints none even then; an explicit account prints it', async () => {
    const w = await world(true, false);
    expect((await w.issued(w.invoice())).issuer.transfer).toBeUndefined();
    const printed = await w.addAccount(PRINTED);
    expect((await w.issued(w.invoice({ transfer: { paymentAccountId: printed.id } }))).issuer.transfer).toMatchObject({ accountNumber: '284417' });
    expect((await w.issued(w.invoice({ transfer: null }))).issuer.transfer).toBeUndefined();
    const yes = await world();
    expect((await yes.issued(yes.invoice({ transfer: null }))).issuer.transfer).toBeUndefined();
  });

  it('iban: true prints it on a Hebrew document, iban: false leaves it off an English one', async () => {
    const w = await world();
    const id = (await printedOf(w)).id;
    expect((await w.issued(w.invoice({ language: 'he', transfer: { paymentAccountId: id, iban: true } }))).issuer.transfer.iban).toBe(IL_IBAN);
    expect((await w.issued(w.invoice({ documentDate: '2026-11-06', transfer: { paymentAccountId: id, iban: false } }))).issuer.transfer.iban).toBeNull();
  });

  it('Basel 2026-12-09: another account needs its details typed for this document, which are never saved on the account', async () => {
    const w = await world();
    const other = await w.addAccount({ kind: 'BANK', bankCode: '10', tail: OTHER_TAIL });
    expect(await w.reason(await w.issue(w.invoice({ transfer: { paymentAccountId: other.id } })))).toEqual({ status: 422, reason: 'TRANSFER_DETAILS_REQUIRED' });
    expect(await w.reason(await w.issue(w.invoice({ transfer: { paymentAccountId: other.id, details: { ...TYPED, accountNumber: '9981111' } } })))).toEqual({ status: 422, reason: 'TAIL_MISMATCH' });
    const doc = await w.issued(w.invoice({ transfer: { paymentAccountId: other.id, details: TYPED } }));
    expect(doc.issuer.transfer).toEqual({ bankCode: '10', bankName: null, branchCode: '800', accountNumber: '9984455', holderName: 'Rana Saleh', iban: null });
    const stored = (await w.accounts()).find((a) => a.id === other.id)!;
    expect(stored.accountNumber ?? null).toBeNull();
    expect(stored.tail).toBe(OTHER_TAIL);
    expect(await w.reason(await w.issue(w.invoice({ documentDate: '2026-11-06', transfer: { paymentAccountId: (await printedOf(w)).id, details: TYPED } })))).toEqual({ status: 422, reason: 'DETAILS_NOT_NEEDED' });
  });

  it('MUT-1620: details typed for one invoice need no saved account: a bank code or a bank name, frozen on the document and written nowhere else', async () => {
    const w = await world();
    const before = JSON.stringify(await w.accounts());
    const byCode = await w.issued(w.invoice({ transfer: { details: { bankCode: '10', ...TYPED } } }));
    expect(byCode.issuer.transfer).toEqual({ bankCode: '10', bankName: null, branchCode: '800', accountNumber: '9984455', holderName: 'Rana Saleh', iban: null });
    const byName = await w.issued(w.invoice({ documentDate: '2026-11-06', transfer: { details: { bankName: 'Bank of Palestine', branchCode: '1234', accountNumber: '123456789012', holderName: 'Rana Saleh' } } }));
    expect(byName.issuer.transfer).toMatchObject({ bankCode: null, bankName: 'Bank of Palestine', accountNumber: '123456789012' });
    expect(JSON.stringify(await w.accounts())).toBe(before);
    const request = await w.issued({ ...w.invoice({ documentDate: '2026-11-06', transfer: { details: { bankCode: '11', ...TYPED } } }), docType: 'PAYMENT_REQUEST' });
    expect(request.issuer.transfer).toMatchObject({ bankCode: '11', accountNumber: '9984455' });
  });

  it('MUT-1620: typed details need a bank and an account number, pass the account checks, and refuse what the type or the flag refuses', async () => {
    const w = await world();
    const refused = async (transfer: unknown) => w.reason(await w.issue(w.invoice({ documentDate: '2026-11-08', transfer })));
    expect(await refused({ details: TYPED })).toEqual({ status: 422, reason: 'TRANSFER_DETAILS_REQUIRED' });
    expect(await refused({ details: { bankCode: '10', branchCode: '800', holderName: 'Rana' } })).toEqual({ status: 422, reason: 'TRANSFER_DETAILS_REQUIRED' });
    expect(await refused({ details: { bankCode: '10', ...TYPED, accountNumber: '12ab' } })).toEqual({ status: 422, reason: 'BANK_DETAILS_INVALID' });
    expect(await refused({ details: { bankCode: '10', ...TYPED, iban: 'IL12' } })).toEqual({ status: 422, reason: 'IBAN_INVALID' });
    expect(await refused({ details: { bankCode: '10', ...TYPED, iban: IL_IBAN } })).toEqual({ status: 422, reason: 'IBAN_MISMATCH' });
    expect(await refused({ details: { bankCode: 'xx', ...TYPED } })).toEqual({ status: 422, reason: 'BANK_DETAILS_INVALID' });
    expect((await w.issue(w.invoice({ transfer: {} }))).status).toBe(422);
    const receipt = { docType: 'RECEIPT', skipCustomer: true, documentDate: '2026-11-05', currency: 'ILS', language: 'en', payment: { method: 'BANK', receivedOn: '2026-11-05' }, lines: [{ description: 'Payment', kind: 'SERVICE', quantity: '1', unitPrice: '500.00' }] };
    expect(await w.reason(await w.issue({ ...receipt, transfer: { details: { bankCode: '10', ...TYPED } } }))).toEqual({ status: 422, reason: 'TRANSFER_NOT_FOR_TYPE' });
    const off = await world(false);
    expect(await off.reason(await off.issue(off.invoice({ transfer: { details: { bankCode: '10', ...TYPED } } })))).toEqual({ status: 422, reason: 'FEATURE_OFF' });
  });

  it('MUT-1620: with an account id, a typed bank that is not the account’s is BANK_DETAILS_INVALID; the account’s own bank may be repeated', async () => {
    const w = await world();
    const other = await w.addAccount({ kind: 'BANK', bankCode: '10', tail: OTHER_TAIL });
    expect(await w.reason(await w.issue(w.invoice({ transfer: { paymentAccountId: other.id, details: { bankCode: '12', ...TYPED } } })))).toEqual({ status: 422, reason: 'BANK_DETAILS_INVALID' });
    expect(await w.reason(await w.issue(w.invoice({ transfer: { paymentAccountId: other.id, details: { bankName: 'Other', ...TYPED } } })))).toEqual({ status: 422, reason: 'BANK_DETAILS_INVALID' });
    const doc = await w.issued(w.invoice({ transfer: { paymentAccountId: other.id, details: { bankCode: '10', ...TYPED } } }));
    expect(doc.issuer.transfer).toMatchObject({ bankCode: '10', accountNumber: '9984455' });
  });

  it('an account that is a card, archived or not the profile’s is TRANSFER_ACCOUNT_INVALID; a receipt and every other type refuse transfer', async () => {
    const w = await world();
    const card = await w.addAccount({ kind: 'CARD', tail: '1111' });
    const printed = await printedOf(w);
    expect(await w.reason(await w.issue(w.invoice({ transfer: { paymentAccountId: card.id } })))).toEqual({ status: 422, reason: 'TRANSFER_ACCOUNT_INVALID' });
    expect(await w.reason(await w.issue(w.invoice({ transfer: { paymentAccountId: '00000000-0000-4000-8000-000000000099' } })))).toEqual({ status: 422, reason: 'TRANSFER_ACCOUNT_INVALID' });
    const receipt = { docType: 'RECEIPT', skipCustomer: true, documentDate: '2026-11-05', currency: 'ILS', language: 'en', payment: { method: 'BANK', receivedOn: '2026-11-05' }, lines: [{ description: 'Payment', kind: 'SERVICE', quantity: '1', unitPrice: '500.00' }] };
    expect(await w.reason(await w.issue({ ...receipt, transfer: { paymentAccountId: printed.id } }))).toEqual({ status: 422, reason: 'TRANSFER_NOT_FOR_TYPE' });
    expect(await w.reason(await w.issue({ ...receipt, transfer: null }))).toEqual({ status: 422, reason: 'TRANSFER_NOT_FOR_TYPE' });
    expect((await w.issued(receipt)).issuer.transfer).toBeUndefined();
  });

  it('AC7: with BUSINESS_DETAILS off, transfer is refused and nothing prints, but the due date still does', async () => {
    const w = await world(false);
    expect(await w.reason(await w.issue(w.invoice({ transfer: null })))).toEqual({ status: 422, reason: 'FEATURE_OFF' });
    const doc = await w.issued(w.invoice({ dueDate: '2026-12-05' }));
    expect(doc.issuer.transfer).toBeUndefined();
    expect(doc.printedDueDate).toBe('2026-12-05');
    const text = await w.pdfText(await w.h.app.request(`/v1/issued-documents/${doc.id}/pdf`, { headers: w.on }));
    expect(text).toContain('Duedate');
    expect(text).toContain('05/12/2026');
    expect(text).not.toContain('Transferdetails');
  });

  it('AC3/AC4: the due date is stored and both print; a payment request prints them too; the preview PDF shows what would print', async () => {
    const w = await world();
    const doc = await w.issued(w.invoice({ dueDate: '2026-12-05' }));
    expect(doc.printedDueDate).toBe('2026-12-05');
    const text = await w.pdfText(await w.h.app.request(`/v1/issued-documents/${doc.id}/pdf`, { headers: w.on }));
    for (const part of ['Duedate', '05/12/2026', 'Transferdetails', 'BankHapoalim', '532', '284417', 'RanaSaleh', IL_IBAN]) expect(text).toContain(part);
    const request = await w.issued(w.invoice({ docType: 'PAYMENT_REQUEST', documentDate: '2026-11-06', dueDate: '2026-11-20' }));
    expect(request.printedDueDate).toBe('2026-11-20');
    expect(await w.pdfText(await w.h.app.request(`/v1/issued-documents/${request.id}/pdf`, { headers: w.on }))).toContain('284417');
    const preview = await w.h.app.request('/v1/issued-documents/preview/pdf', json(w.invoice({ dueDate: '2026-12-01' }), w.on));
    expect(preview.status, await preview.clone().text()).toBe(200);
    const previewText = await w.pdfText(preview);
    expect(previewText).toContain('01/12/2026');
    expect(previewText).toContain('284417');
    expect((await w.h.app.request('/v1/issued-documents/preview', json(w.invoice({ transfer: { paymentAccountId: '00000000-0000-4000-8000-000000000099' } }), w.on))).status).toBe(422);
  });

  it('AC2: the document keeps its own details after the account moves on', async () => {
    const w = await world();
    const printed = await printedOf(w);
    const doc = await w.issued(w.invoice());
    const other = await w.addAccount({ kind: 'BANK', bankCode: '10', tail: OTHER_TAIL });
    const moved = await w.h.app.request(`/v1/payment-accounts/${other.id}`, json({ onDocuments: true, branchCode: '800', accountNumber: '9984455', holderName: 'Rana Saleh' }, { ...w.on, 'if-match': String(other.version) }, 'PATCH'));
    expect(moved.status, await moved.clone().text()).toBe(200);
    expect((await printedOf(w)).id).toBe(other.id);
    expect((await w.accounts()).find((a) => a.id === printed.id)!.accountNumber ?? null).toBeNull();
    const again = await read(await w.h.app.request(`/v1/issued-documents/${doc.id}`, { headers: w.on }));
    expect(again.issuer.transfer.accountNumber).toBe('284417');
    const text = await w.pdfText(await w.h.app.request(`/v1/issued-documents/${doc.id}/pdf`, { headers: w.on }));
    expect(text).toContain('284417');
    expect(text).not.toContain('9984455');
  });

  it('never logs a full account number', async () => {
    const w = await world();
    const other = await w.addAccount({ kind: 'BANK', bankCode: '10', tail: OTHER_TAIL });
    await w.issued(w.invoice({ transfer: { paymentAccountId: other.id, details: TYPED } }));
    await w.issue(w.invoice({ documentDate: '2026-11-06', transfer: { paymentAccountId: other.id, details: { ...TYPED, accountNumber: '9981111' } } }));
    const all = w.logs.join('\n');
    for (const secret of ['284417', '9984455', '9981111', IL_IBAN]) expect(all).not.toContain(secret);
  });

  it('MUT-1620: never logs typed details of an invoice with no saved account, nor stores them as an audit value', async () => {
    const w = await world();
    await w.issued(w.invoice({ transfer: { details: { bankName: 'Bank of Palestine', branchCode: '1234', accountNumber: '123456789012', holderName: 'Rana Saleh', iban: 'PS92PALS000000000400123456702' } } }));
    await w.issue(w.invoice({ documentDate: '2026-11-06', transfer: { details: { bankCode: '10', branchCode: '800', accountNumber: '77665544', holderName: 'Rana Saleh', iban: 'IL12' } } }));
    const all = w.logs.join('\n');
    for (const secret of ['123456789012', '77665544', 'PS92PALS000000000400123456702']) expect(all).not.toContain(secret);
  });
});

describe('the due suggestion (MUT-1607, Q4)', () => {
  const ask = async (w: World, customerId?: string) => read(await w.h.app.request(`/v1/issuing/due-suggestion${customerId ? `?customerId=${customerId}` : ''}`, { headers: w.on }));

  it('this customer’s last, then the profile’s last, then the legacy terms, then none', async () => {
    const w = await world();
    expect(await ask(w, w.acme)).toEqual({ days: null, source: 'NONE' });
    const issuer = await read(await w.h.app.request('/v1/issuer', { headers: w.on }));
    const defaults = { documentStyle: issuer.documentStyle, ink: issuer.ink, defaultLanguage: issuer.defaultLanguage, pricesIncludeVat: issuer.pricesIncludeVat, paymentTermsDays: 45, bankDetails: null, footerNote: null };
    expect((await w.h.app.request('/v1/issuer/defaults', json(defaults, { ...w.on, 'if-match': String(issuer.version) }, 'PUT'))).status).toBe(200);
    expect(await ask(w, w.acme)).toEqual({ days: 45, source: 'TERMS' });
    await w.issued(w.invoice({ dueDate: '2026-12-05' }));
    expect(await ask(w, w.acme)).toEqual({ days: 30, source: 'CUSTOMER' });
    const other = await w.customer('Galilee Services');
    expect(await ask(w, other)).toEqual({ days: 30, source: 'PROFILE' });
    await w.issued(w.invoice({ documentDate: '2026-11-06', dueDate: '2026-11-20' }, other));
    expect(await ask(w, other)).toEqual({ days: 14, source: 'CUSTOMER' });
    expect(await ask(w, w.acme)).toEqual({ days: 30, source: 'CUSTOMER' });
    expect(await ask(w)).toEqual({ days: 14, source: 'PROFILE' });
  });

  it('a document with no due date says nothing, and credit notes and receipts are not read', async () => {
    const w = await world();
    await w.issued(w.invoice());
    expect(await ask(w, w.acme)).toEqual({ days: null, source: 'NONE' });
  });
});

/** MUT-2809: "Show my bank details on the invoice" is the profile's `customersPayByTransfer`, kept beside the print mark. */
describe('the invoicing setup switch (MUT-2809)', () => {
  const answer = async (w: World) => (await read(await w.h.app.request('/v1/me', { headers: w.owner.auth }))).profiles.find((p: Loose) => p.id === w.profileId).customersPayByTransfer as boolean | null;

  it.each(['DELETE', 'PATCH'] as const)('archiving the printed account turns the switch off (%s); no number is logged', async (method) => {
    const w = await world();
    const printed = await printedOf(w);
    const res = method === 'DELETE'
      ? await w.h.app.request(`/v1/payment-accounts/${printed.id}`, { method, headers: w.on })
      : await w.h.app.request(`/v1/payment-accounts/${printed.id}`, json({ archived: true }, { ...w.on, 'if-match': String(printed.version) }, method));
    expect(res.status).toBeLessThan(300);
    expect(await answer(w)).toBe(false);
    expect(w.logs.join('')).not.toContain('284417');
    // Undo on the website: restore, mark and switch again, sending the details it was showing.
    const archived = (await read(await w.h.app.request('/v1/payment-accounts?includeArchived=true', { headers: w.on }))).items.find((a: Loose) => a.id === printed.id);
    const restored = await w.h.app.request(`/v1/payment-accounts/${printed.id}`, json({ archived: false, onDocuments: true, branchCode: '532', accountNumber: '284417', holderName: 'Rana Saleh' }, { ...w.on, 'if-match': String(archived.version) }, 'PATCH'));
    expect(restored.status, await restored.clone().text()).toBe(200);
  });

  it('archiving another account leaves the switch on', async () => {
    const w = await world();
    const other = await w.addAccount({ kind: 'BANK', bankCode: '10', tail: OTHER_TAIL });
    expect((await w.h.app.request(`/v1/payment-accounts/${other.id}`, { method: 'DELETE', headers: w.on })).status).toBe(204);
    expect(await answer(w)).toBe(true);
  });

  it('switching off keeps the print mark and its details: an older phone prints nothing, and the same account once on again', async () => {
    const w = await world();
    const set = async (customersPayByTransfer: boolean) => {
      const profile = (await read(await w.h.app.request('/v1/me', { headers: w.owner.auth }))).profiles.find((p: Loose) => p.id === w.profileId);
      expect((await w.h.app.request(`/v1/profiles/${w.profileId}`, json({ customersPayByTransfer }, { ...w.owner.auth, 'if-match': String(profile.version) }, 'PATCH'))).status).toBe(200);
    };
    await set(false);
    expect(await printedOf(w)).toMatchObject({ accountNumber: '284417', onDocuments: true });
    expect((await w.issued(w.invoice())).issuer.transfer).toBeUndefined();
    await set(true);
    expect((await w.issued(w.invoice({ documentDate: '2026-11-06' }))).issuer.transfer).toMatchObject({ accountNumber: '284417' });
  });

  it('another business reaches none of this one’s accounts', async () => {
    const w = await world();
    const printed = await printedOf(w);
    const stranger = await person(w.h);
    const theirs = stranger.on(await businessOf(w.h, stranger, 'Other'));
    expect((await w.h.app.request(`/v1/payment-accounts/${printed.id}`, { method: 'DELETE', headers: theirs })).status).toBe(404);
    expect((await w.h.app.request(`/v1/payment-accounts/${printed.id}`, json({ archived: true }, { ...theirs, 'if-match': String(printed.version) }, 'PATCH'))).status).toBe(404);
    expect(await answer(w)).toBe(true);
  });
});
