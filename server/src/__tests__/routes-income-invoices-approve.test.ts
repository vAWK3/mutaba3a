import { createHash, randomUUID } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import { markAllClean } from '../attachments/__tests__/scan-support.js';
import { MemoryAttachmentStorage } from '../attachments/storage.js';
import { WALK_IN_CUSTOMER_NAMES } from '../income-invoices/approve.js';
import { effectiveFieldsOf } from '../income-invoices/fields.js';
import { SlidingWindowRateLimiter } from '../rate-limit.js';
import { receipt } from '../receipts/extract/__tests__/fixtures.js';
import type { OcrClient, OcrReadInput, OcrResult } from '../receipts/ocr-client.js';
import { InlineDispatcher } from '../receipts/reading/dispatcher.js';
import type { AppDependencies } from '../app.js';
import { LockConflict } from '../repositories/memory.js';
import type { ExternalEntryKind, IncomeInvoiceRecord, LedgerStore } from '../repositories/ports.js';
import { usageMonthOf } from '../usage/month.js';
import { ADMIN, businessOf, idem, issuingHarness, json, person, read, type Loose, type Person } from './helpers/accountants.js';

/**
 * MUT-507 slice 5 (plan: Approve): inbox items become income, one or many per request, each in its own transaction.
 * One test per QA scenario of the ticket, then the money rules around them.
 */

const REG = '512345679';
const SELLER = ['נגריית אלפא בע"מ', 'ח.פ 514567890'];
const BILLED = ['לכבוד: בית קפה גמא', `ח.פ ${REG}`];
const VAT_LINES = ['סה"כ לפני מע"מ 1,000.00', 'מע"מ 18% 180.00', 'סה"כ לתשלום 1,180.00 ש"ח'];
const taxInvoice = (number: number | string) => [...SELLER, `חשבונית מס ${number}`, 'תאריך: 01/11/2026', ...BILLED, 'לתשלום עד: 30/11/2026', ...VAT_LINES];
const walkIn = (n: number, total: string, day = '03') => [...SELLER, `קבלה ${n}`, `תאריך: ${day}/11/2026`, `סה"כ ${total} ש"ח`];

/** The page a file's tag names. `n<k>`: a tax invoice numbered 4000+k; `dup`: another file with n1's number. */
function pageOf(tag: string): string[] {
  const n = /^n(\d+)$/.exec(tag);
  if (n) return taxInvoice(4000 + Number(n[1]));
  switch (tag) {
    case 'tax':
      return taxInvoice(3381);
    case 'dup':
      return taxInvoice(4001);
    case 'ir':
      return [...SELLER, 'חשבונית מס קבלה 7001', 'תאריך: 02/11/2026', ...BILLED, ...VAT_LINES];
    case 'rc':
      return [...SELLER, 'קבלה 8001', 'תאריך: 05/11/2026', ...BILLED, 'סה"כ 1,180.00 ש"ח'];
    case 'cn':
    case 'cnb':
      return [...SELLER, 'חשבונית מס זיכוי 12', 'תאריך: 04/11/2026', ...BILLED, 'סה"כ 236.00 ש"ח'];
    case 'novat':
      return [...SELLER, 'חשבונית מס 3390', 'תאריך: 01/11/2026', ...BILLED, 'סה"כ לתשלום 1,180.00 ש"ח'];
    case 'z':
      return [...SELLER, 'דוח Z 1006', 'תאריך: 06/11/2026', ...VAT_LINES];
    case 'w1':
      return walkIn(5001, '117.00');
    case 'w2':
      return walkIn(5002, '23.40');
    case 'w3':
      return walkIn(5003, '10.00');
    case 'w4':
      return walkIn(5004, '50.00', '04');
    case 'bill':
      return ['Wood Supplies Ltd', 'Tax Invoice 901', 'Date: 02/11/2026', 'Bill to: Barmajiyat', 'Total 590.00 NIS'];
    default:
      return ['?'];
  }
}

const PDF = (tag: string) => new TextEncoder().encode(`%PDF-1.4\n% invoice ${tag}\n%%EOF`);
const sha = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex');

class FakeOcr implements OcrClient {
  async read(input: OcrReadInput): Promise<OcrResult> {
    const bytes = input.body instanceof Uint8Array ? input.body : new Uint8Array(await new Response(input.body).arrayBuffer());
    const tag = /invoice (\S+)/.exec(new TextDecoder().decode(bytes))?.[1] ?? '';
    return { engine: 'test', lines: receipt(pageOf(tag)), pages: 1 };
  }
}

function harness(options: { receiptsLibrary?: boolean } = {}) {
  const storage = new MemoryAttachmentStorage();
  const dispatcher = new InlineDispatcher();
  const deps: Partial<AppDependencies> = {
    attachments: storage,
    attachmentUrlTtlSeconds: 600,
    attachmentScan: true,
    receiptReading: { ocr: new FakeOcr(), dispatcher: { enqueue: async () => undefined } },
    receiptReadVerifier: { verify: async () => false },
    receiptUploadLimiter: new SlidingWindowRateLimiter(1_000),
    invoiceInbox: { dispatcher, forAll: true },
    // MUT-1135's Needs receipt (and its needs-invoice list) is mounted with bank statements.
    bankStatements: { dispatcher: new InlineDispatcher() },
    ...(options.receiptsLibrary ? { receiptsLibrary: true } : {}),
  };
  return { h: issuingHarness(deps), storage, dispatcher };
}
type Harness = ReturnType<typeof harness>;

interface World {
  t: Harness;
  who: Person;
  profileId: string;
  on: Record<string, string>;
  store: LedgerStore;
}

async function world(options: { receiptsLibrary?: boolean; locale?: 'en' | 'ar' } = {}): Promise<World> {
  const t = harness(options);
  const who = await person(t.h, options.locale ? { locale: options.locale } : {});
  const profileId = await businessOf(t.h, who, 'Barmajiyat');
  return { t, who, profileId, on: who.on(profileId), store: t.h.store };
}

/** Uploads the tagged files, reads them, and (unless `clean: false`) scans them clean. */
async function uploaded(w: World, tags: string[], options: { clean?: boolean } = {}): Promise<string[]> {
  const files = tags.map((tag) => ({ filename: `${tag}.pdf`, mimeType: 'application/pdf', sizeBytes: PDF(tag).length, sha256: sha(PDF(tag)) }));
  const started = await w.t.h.app.request('/v1/income-invoices/uploads', json({ files }, { ...w.on, ...idem() }));
  expect(started.status, await started.clone().text()).toBe(201);
  const ids = ((await read(started)).items as Array<{ invoice: { id: string } }>).map((i) => i.invoice.id);
  for (const [i, id] of ids.entries()) {
    const record = await w.store.incomeInvoices.getById(w.profileId, id);
    w.t.storage.put(record!.storageKey, { sizeBytes: PDF(tags[i]!).length, contentType: 'application/pdf' }, PDF(tags[i]!));
  }
  expect((await w.t.h.app.request('/v1/income-invoices/uploads/complete', json({ ids }, { ...w.on, ...idem() }))).status).toBe(200);
  await w.t.dispatcher.idle();
  if (options.clean !== false) await markAllClean(w.store);
  return ids;
}

const approve = (w: World, body: unknown, key = randomUUID()) => w.t.h.app.request('/v1/income-invoices/approve', json(body, { ...w.on, 'idempotency-key': key }));
async function approved(w: World, body: unknown) {
  const res = await approve(w, body);
  expect(res.status, await res.clone().text()).toBe(200);
  return (await read(res)) as { results: Array<Record<string, Loose>>; approved: number };
}
const effectiveNumber = (record: IncomeInvoiceRecord) => effectiveFieldsOf(record).number;
const item = async (w: World, id: string) => (await w.store.incomeInvoices.getById(w.profileId, id))!;
const owedList = async (w: World) => (await w.store.receivables.list(w.profileId, {}, { limit: 100, cursor: null })).items;
const links = (w: World, kind: ExternalEntryKind, id: string) => w.store.issuing.liveExternal(w.profileId, kind, [id]);
const auditOf = async (w: World, action: string) => (await w.store.audit.list(w.profileId, { action }, { limit: 100, cursor: null })).items;

async function client(w: World, name: string, taxId?: string): Promise<string> {
  const res = await w.t.h.app.request('/v1/customers', json({ name, ...(taxId ? { taxId } : {}) }, { ...w.on, ...idem() }));
  expect(res.status, await res.clone().text()).toBe(201);
  return (await read(res)).id as string;
}

describe('QA scenarios (MUT-507 approve)', () => {
  it('1 a tax invoice becomes an Owed with its due date and its real VAT', async () => {
    const w = await world();
    const customerId = await client(w, 'בית קפה גמא', REG);
    const [id] = await uploaded(w, ['tax']);
    const body = await approved(w, { items: [{ id, action: 'add' }] });
    expect(body).toMatchObject({ approved: 1, results: [{ id, status: 'approved', reason: null, outcome: { action: 'add', customerId }, entry: { kind: 'OWED' } }] });
    const owed = (await w.store.receivables.getById(w.profileId, body.results[0]!.entry.id))!;
    expect(owed).toMatchObject({ customerId, origin: 'ADJUSTMENT', status: 'OPEN', currency: 'ILS', netMinor: 100000n, vatMinor: 18000n, grossMinor: 118000n, vatTreatment: 'STANDARD_RATED', vatRateBasisPoints: 1800, postingDate: '2026-11-01', dueDate: '2026-11-30' });
    expect(await item(w, id!)).toMatchObject({ status: 'APPROVED', outcome: { action: 'add', receivableId: owed.id, customerId } });
    const [link] = await links(w, 'OWED', owed.id);
    expect(link).toMatchObject({ number: '3381', documentDate: '2026-11-01', docType: 'TAX_INVOICE', part: false, attachmentId: (await item(w, id!)).attachmentId });
    // The file is the item's own, already scanned: it opens at once.
    expect(await w.store.attachments.getById(w.profileId, link!.attachmentId)).toMatchObject({ kind: 'INVOICE', scanStatus: 'CLEAN', customerId, invoiceNumber: '3381' });
    const owedAudit = await auditOf(w, 'income.owed');
    expect(owedAudit).toEqual([expect.objectContaining({ entityId: owed.id, metadata: expect.objectContaining({ origin: 'INVOICE_INBOX', incomeInvoiceId: id }) })]);
    expect((await auditOf(w, 'income_invoice.approved'))[0]!.metadata).toMatchObject({ action: 'add', receivableId: owed.id });
    expect(JSON.stringify(await auditOf(w, 'income_invoice.approved'))).not.toContain('3381');
  });

  it('2 an invoice-receipt becomes an Owed paid in full, its one file on both entries', async () => {
    const w = await world();
    await client(w, 'בית קפה גמא', REG);
    const [id] = await uploaded(w, ['ir']);
    expect((await item(w, id!)).docType).toBe('INVOICE_RECEIPT');
    const body = await approved(w, { items: [{ id, action: 'add', method: 'BANK' }] });
    const outcome = body.results[0]!.outcome;
    const owed = (await w.store.receivables.getById(w.profileId, outcome.receivableId))!;
    const paid = (await w.store.payments.getById(w.profileId, outcome.paymentId))!;
    expect(owed).toMatchObject({ status: 'SETTLED', grossMinor: 118000n, paidMinor: 118000n, vatMinor: 18000n, dueDate: '2026-11-02' });
    expect(paid).toMatchObject({ status: 'POSTED', amountMinor: 118000n, allocatedMinor: 118000n, receivedOn: '2026-11-02', method: 'BANK', captureSource: 'invoice', customerId: owed.customerId });
    const [onOwed] = await links(w, 'OWED', owed.id);
    const [onPaid] = await links(w, 'RECEIVED', paid.id);
    expect(onOwed!.attachmentId).toBe(onPaid!.attachmentId);
    expect([onOwed!.docType, onPaid!.docType]).toEqual(['INVOICE_RECEIPT', 'INVOICE_RECEIPT']);
    expect((await w.store.attachments.getById(w.profileId, onOwed!.attachmentId))!.paymentId).toBe(paid.id);
    expect((await auditOf(w, 'income.received'))[0]!.metadata).toMatchObject({ origin: 'INVOICE_INBOX', captureSource: 'invoice', incomeInvoiceId: id });
  });

  it('3 an invoice-receipt for income a statement recorded is attached to it, not added again', async () => {
    const w = await world();
    const { payment } = await w.store.payments.capture(
      { organizationId: w.profileId, customerId: null, projectId: null, currency: 'ILS', amountMinor: 118000n, receivedOn: '2026-11-02', method: 'BANK', notes: null, requestId: null, createdByUserId: w.who.userId, captureSource: 'statement', statementConfirmId: randomUUID() },
      new Date('2026-11-04T09:00:00Z'),
    );
    const needs = async () => ((await read(await w.t.h.app.request('/v1/expenses/needs-receipt', { headers: w.on }))).needsInvoice ?? []).map((x: { id: string }) => x.id);
    expect(await needs()).toEqual([payment.id]);
    const [id] = await uploaded(w, ['ir']);
    expect((await item(w, id!)).suggestion).toMatchObject({ action: 'attach', candidates: [{ entryKind: 'RECEIVED', entryId: payment.id }] });
    const body = await approved(w, { items: [{ id, action: 'attach', entryKind: 'RECEIVED', entryId: payment.id }] });
    expect(body.results[0]).toMatchObject({ status: 'approved', entry: { kind: 'RECEIVED', id: payment.id }, differenceMinor: '0', outstandingMinor: '118000', outcome: { action: 'attach', paymentId: payment.id } });
    expect(await owedList(w)).toEqual([]);
    expect(await needs()).toEqual([]);
    expect((await w.store.attachments.getById(w.profileId, (await item(w, id!)).attachmentId))!.paymentId).toBe(payment.id);
  });

  it('4 a client nobody recorded yet is created from what was read', async () => {
    const w = await world();
    const [id] = await uploaded(w, ['tax']);
    const body = await approved(w, { items: [{ id, action: 'add' }] });
    const customerId = body.results[0]!.outcome.customerId as string;
    expect(await w.store.customers.getById(w.profileId, customerId)).toMatchObject({ name: 'בית קפה גמא', taxId: REG });
    expect((await auditOf(w, 'customer.created'))[0]).toMatchObject({ entityId: customerId, metadata: { origin: 'INVOICE_INBOX', incomeInvoiceId: id } });
    // A second invoice for that client finds it by its registration number: no second client.
    const [again] = await uploaded(w, ['n1']);
    expect((await approved(w, { items: [{ id: again, action: 'add' }] })).results[0]!.outcome.customerId).toBe(customerId);
  });

  it('5 three walk-in sales are one paid Owed of the day under the walk-in client, VAT summed, each original kept', async () => {
    const w = await world({ locale: 'ar' });
    const [w1, w2, w3, w4] = await uploaded(w, ['w1', 'w2', 'w3', 'w4']);
    // Their VAT as corrected (a day mixing VAT and zero-VAT sales is refused: see MIXED_VAT_RATES below).
    const patch = (id: string, fields: object) => w.t.h.app.request(`/v1/income-invoices/${id}`, json(fields, { ...w.on, 'if-match': '1' }, 'PATCH'));
    expect((await patch(w1!, { grossMinor: '11800', netMinor: '10000', vatMinor: '1800' })).status).toBe(200);
    expect((await patch(w2!, { grossMinor: '2360', netMinor: '2000', vatMinor: '360' })).status).toBe(200);
    expect((await patch(w3!, { grossMinor: '1180', netMinor: '1000', vatMinor: '180' })).status).toBe(200);
    const body = await approved(w, { dailyTotals: [{ ids: [w1, w2, w3], day: '2026-11-03', currency: 'ILS' }] });
    expect(body.approved).toBe(3);
    const outcome = body.results[0]!.outcome;
    for (const r of body.results) expect(r).toMatchObject({ status: 'approved', outcome });
    const owed = (await w.store.receivables.getById(w.profileId, outcome.receivableId))!;
    expect(owed).toMatchObject({ status: 'SETTLED', grossMinor: 15340n, netMinor: 13000n, vatMinor: 2340n, vatRateBasisPoints: 1800, vatTreatment: 'STANDARD_RATED', postingDate: '2026-11-03' });
    const walkInId = await w.store.incomeInvoiceApprovals.walkInCustomerOf(w.profileId);
    expect(owed.customerId).toBe(walkInId);
    expect((await w.store.customers.getById(w.profileId, walkInId!))!.name).toBe(WALK_IN_CUSTOMER_NAMES.ar);
    const parts = await links(w, 'OWED', owed.id);
    expect(parts.map((x) => [x.number, x.part, x.docType]).sort()).toEqual([['5001', true, 'RECEIPT'], ['5002', true, 'RECEIPT'], ['5003', true, 'RECEIPT']]);
    expect(await links(w, 'RECEIVED', outcome.paymentId)).toHaveLength(3);
    // The MUT-647 list shows each original, with invoicing off (the inbox on).
    const listed = await read(await w.t.h.app.request(`/v1/issuing/external-invoices?entryKind=OWED&entryIds=${owed.id}`, { headers: w.on }));
    expect(listed.items).toHaveLength(3);
    expect(listed.items[0]).toMatchObject({ part: true, docType: 'RECEIPT' });

    // Another day: the same walk-in client, never a second one.
    const next = await approved(w, { dailyTotals: [{ ids: [w4], day: '2026-11-04', currency: 'ILS' }] });
    expect(next.results[0]!.outcome.customerId).toBe(walkInId);
    expect((await w.store.customers.list(w.profileId, {}, { limit: 50, cursor: null })).items.filter((c) => c.name === WALK_IN_CUSTOMER_NAMES.ar)).toHaveLength(1);
  });

  it('5b a group that is not one day’s walk-in sales is refused whole', async () => {
    const w = await world();
    const [w1, w4, tax] = await uploaded(w, ['w1', 'w4', 'tax']);
    const body = await approved(w, { dailyTotals: [{ ids: [w1, w4], day: '2026-11-03', currency: 'ILS' }, { ids: [tax], day: '2026-11-01', currency: 'ILS' }] });
    expect(body.results.map((r) => [r.status, r.reason])).toEqual([['refused', 'MIXED_DAILY_GROUP'], ['refused', 'MIXED_DAILY_GROUP'], ['refused', 'MIXED_DAILY_GROUP']]);
    expect(await owedList(w)).toEqual([]);
    expect((await item(w, w1!)).status).toBe('TO_REVIEW');
  });

  it('6 ten approved in one request; the one whose number is already on the profile is refused with that entry', async () => {
    const w = await world();
    await client(w, 'בית קפה גמא', REG);
    const tags = Array.from({ length: 10 }, (_, i) => `n${i + 1}`);
    const ids = await uploaded(w, [...tags, 'dup']);
    const body = await approved(w, { items: ids.map((id) => ({ id, action: 'add' })) });
    expect(body.approved).toBe(10);
    const first = body.results[0]!;
    expect(body.results[10]).toMatchObject({ id: ids[10], status: 'refused', reason: 'DOCUMENT_NUMBER_EXISTS', entry: { kind: 'OWED', id: first.entry.id } });
    expect(await owedList(w)).toHaveLength(10);
    expect((await item(w, ids[10]!)).status).toBe('TO_REVIEW');
    // The person may approve it all the same.
    expect((await approved(w, { items: [{ id: ids[10], action: 'add', allowDuplicate: true }] })).results[0]!.status).toBe('approved');
  });

  it('7 a supplier’s bill is flagged and moved to receipts, on a copy of its file, with no second scan', async () => {
    const w = await world({ receiptsLibrary: true });
    const [id] = await uploaded(w, ['bill']);
    expect(await item(w, id!)).toMatchObject({ billToYou: true, suggestion: { action: 'move_to_receipts' } });
    expect((await approved(w, { items: [{ id, action: 'add' }] })).results[0]).toMatchObject({ status: 'refused', reason: 'BILL_TO_YOU' });
    const scans = async () => (await w.store.usage.countersFor(`user:${w.who.userId}`, [usageMonthOf(w.t.h.now())])).find((c) => c.meter === 'SCANS')?.count ?? 0;
    const before = await scans();
    const key = randomUUID();
    const move = () => w.t.h.app.request(`/v1/income-invoices/${id}/move-to-receipts`, { method: 'POST', headers: { ...w.on, 'idempotency-key': key } });
    const res = await move();
    expect(res.status, await res.clone().text()).toBe(200);
    const body = await read(res);
    expect(body.invoice).toMatchObject({ status: 'MOVED', outcome: { action: 'moved', receiptId: body.receiptId } });
    const moved = (await w.store.expenseReceipts.getById(w.profileId, body.receiptId))!;
    expect(moved).toMatchObject({ status: 'READY', filingStatus: 'TO_REVIEW', expenseId: null });
    // A copy is a new object: scanned again (the memory store leaves an unscanned receipt's status unset).
    expect(moved.scanStatus ?? 'PENDING').toBe('PENDING');
    expect(moved.suggested).toMatchObject({ totalMinor: { value: '59000' }, currency: { value: 'ILS' }, date: { value: '2026-11-02' }, documentNumber: { value: '901' } });
    expect(moved.storageKey).not.toBe((await item(w, id!)).storageKey);
    expect(w.t.storage.objects.has(moved.storageKey)).toBe(true);
    expect(await scans()).toBe(before);
    expect(await auditOf(w, 'income_invoice.moved')).toHaveLength(1);
    expect((await move()).status).toBe(200);
    // Only a bill to you moves.
    const [tax] = await uploaded(w, ['tax']);
    const refused = await w.t.h.app.request(`/v1/income-invoices/${tax}/move-to-receipts`, { method: 'POST', headers: { ...w.on, ...idem() } });
    expect(refused.status).toBe(409);
    expect((await read(refused)).error.details).toMatchObject({ reason: 'NOT_BILL_TO_YOU' });
  });

  it('7b move-to-receipts is not there without the receipts library', async () => {
    const w = await world();
    const [id] = await uploaded(w, ['bill']);
    expect((await w.t.h.app.request(`/v1/income-invoices/${id}/move-to-receipts`, { method: 'POST', headers: { ...w.on, ...idem() } })).status).toBe(404);
  });
});

describe('the money rules of an approval', () => {
  it('a receipt for an earlier tax invoice settles that Owed; no second Owed', async () => {
    const w = await world();
    await client(w, 'בית קפה גמא', REG);
    const [tax] = await uploaded(w, ['tax']);
    const owedId = (await approved(w, { items: [{ id: tax, action: 'add' }] })).results[0]!.entry.id as string;
    const [rc] = await uploaded(w, ['rc']);
    expect((await item(w, rc!)).suggestion).toMatchObject({ action: 'settle', candidates: [{ entryKind: 'OWED', entryId: owedId }] });
    const body = await approved(w, { items: [{ id: rc, action: 'settle', receivableId: owedId }] });
    expect(body.results[0]).toMatchObject({ status: 'approved', entry: { kind: 'RECEIVED' }, outcome: { action: 'settle', receivableId: owedId } });
    expect(await owedList(w)).toHaveLength(1);
    expect(await w.store.receivables.getById(w.profileId, owedId)).toMatchObject({ status: 'SETTLED', paidMinor: 118000n });
    const paymentId = body.results[0]!.outcome.paymentId as string;
    expect(await w.store.payments.getById(w.profileId, paymentId)).toMatchObject({ receivedOn: '2026-11-05', amountMinor: 118000n, allocatedMinor: 118000n, captureSource: 'invoice' });
    expect((await links(w, 'RECEIVED', paymentId)).map((x) => [x.number, x.docType])).toEqual([['8001', 'RECEIPT']]);
  });

  it('a credit note credits the Owed by MUT-453’s rules, its VAT from the Owed’s rate', async () => {
    const w = await world();
    await client(w, 'בית קפה גמא', REG);
    const [tax, cn] = await uploaded(w, ['tax', 'cn']);
    const owedId = (await approved(w, { items: [{ id: tax, action: 'add' }] })).results[0]!.entry.id as string;
    expect((await item(w, cn!)).docType).toBe('CREDIT_NOTE');
    // The reader reads no number off this title: the person types it with the approval.
    const body = await approved(w, { items: [{ id: cn, action: 'credit', receivableId: owedId, fields: { number: 'CN-12' } }] });
    expect(body.results[0]).toMatchObject({ status: 'approved', outcome: { action: 'credit', receivableId: owedId } });
    expect(await w.store.receivables.getById(w.profileId, owedId)).toMatchObject({ creditedMinor: 23600n, status: 'OPEN' });
    const credited = await auditOf(w, 'receivable.credited');
    expect(credited[0]!.metadata).toMatchObject({ reasonCode: 'OTHER', origin: 'INVOICE_INBOX', creditId: body.results[0]!.outcome.creditId });
    // More than is outstanding is refused, nothing written.
    const [cn2] = await uploaded(w, ['n9']);
    const tooMuch = await approved(w, { items: [{ id: cn2, action: 'credit', receivableId: owedId, fields: { docType: 'CREDIT_NOTE', grossMinor: '500000' } }] });
    expect(tooMuch.results[0]).toMatchObject({ status: 'refused', reason: 'CREDIT_EXCEEDS_OUTSTANDING' });
  });

  it('net and VAT that don’t add up to the gross are refused (AMOUNTS_DONT_ADD_UP); corrections are stored with the approval', async () => {
    const w = await world();
    await client(w, 'בית קפה גמא', REG);
    const [id] = await uploaded(w, ['tax']);
    const wrong = await approved(w, { items: [{ id, action: 'add', fields: { vatMinor: '17000' } }] });
    expect(wrong.results[0]).toMatchObject({ status: 'refused', reason: 'AMOUNTS_DONT_ADD_UP' });
    expect((await item(w, id!)).edited).toBeNull();
    const ok = await approved(w, { items: [{ id, action: 'add', fields: { grossMinor: '117000', vatMinor: '17000', number: 'A-3381' } }] });
    expect(ok.results[0]!.status).toBe('approved');
    expect(await item(w, id!)).toMatchObject({ edited: { grossMinor: '117000', vatMinor: '17000', number: 'A-3381' } });
    expect((await links(w, 'OWED', ok.results[0]!.entry.id))[0]!.number).toBe('A-3381');
  });

  it('an unscanned file is not approved (NOT_SCANNED), and nothing is written', async () => {
    const w = await world();
    const [id] = await uploaded(w, ['tax'], { clean: false });
    const body = await approved(w, { items: [{ id, action: 'add' }] });
    expect(body.results[0]).toMatchObject({ status: 'refused', reason: 'NOT_SCANNED' });
    expect(await owedList(w)).toEqual([]);
    expect((await w.store.customers.list(w.profileId, {}, { limit: 10, cursor: null })).items).toEqual([]);
    expect((await item(w, id!)).status).toBe('TO_REVIEW');
  });

  it('attaching to a reversed Received or a voided Owed is refused', async () => {
    const w = await world();
    const customerId = await client(w, 'בית קפה גמא', REG);
    const received = await read(await w.t.h.app.request('/v1/income', json({ kind: 'received', amount: '1180.00', currency: 'ILS', occurredOn: '2026-11-02' }, { ...w.on, ...idem() })));
    expect((await w.t.h.app.request(`/v1/income/${received.id}`, { method: 'DELETE', headers: w.on })).status).toBe(204);
    const owed = await read(await w.t.h.app.request('/v1/income', json({ kind: 'owed', amount: '1180.00', currency: 'ILS', occurredOn: '2026-11-01', customerId }, { ...w.on, ...idem() })));
    expect((await w.t.h.app.request(`/v1/income/${owed.id}`, { method: 'DELETE', headers: w.on })).status).toBe(204);
    const [ir, tax] = await uploaded(w, ['ir', 'tax']);
    const body = await approved(w, { items: [{ id: ir, action: 'attach', entryKind: 'RECEIVED', entryId: received.id }, { id: tax, action: 'attach', entryKind: 'OWED', entryId: owed.id }] });
    expect(body.results.map((r) => r.reason)).toEqual(['ENTRY_NOT_OPEN', 'ENTRY_NOT_OPEN']);
    expect((await item(w, ir!)).status).toBe('TO_REVIEW');
  });

  it('an Owed MTB3A issued the invoice for is refused (ISSUED_HERE); one with an inbox invoice can’t be issued for', async () => {
    const w = await world();
    expect((await w.t.h.app.request(`/admin/v1/users/${w.who.userId}/features/invoicing`, { method: 'PUT', headers: ADMIN })).status).toBe(200);
    expect((await w.t.h.app.request('/v1/issuer', json({ legalName: 'Barmajiyat Ltd.', vatId: '123456782', dealerType: 'COMPANY', city: 'Nazareth', address: 'Main St 1', phone: '0501234567' }, w.on, 'PUT'))).status).toBe(200);
    expect((await w.t.h.app.request('/v1/issuing/numbering', json({ alreadyIssuing: false }, w.on, 'PUT'))).status).toBe(200);
    const customerId = await client(w, 'בית קפה גמא', REG);
    const issue = (owedId: string) =>
      w.t.h.app.request(
        '/v1/issued-documents',
        json({ docType: 'TAX_INVOICE', documentDate: '2026-11-05', currency: 'ILS', language: 'he', customerId, fromEntry: { kind: 'owed', id: owedId }, pricesIncludeVat: true, lines: [{ description: 'עבודה', kind: 'SERVICE', quantity: '1', unitPrice: '1180.00' }] }, { ...w.on, ...idem() }),
      );
    const owed = await read(await w.t.h.app.request('/v1/income', json({ kind: 'owed', amount: '1180.00', currency: 'ILS', occurredOn: '2026-11-01', customerId }, { ...w.on, ...idem() })));
    expect((await issue(owed.id)).status).toBe(201);
    const [tax, other] = await uploaded(w, ['tax', 'n2']);
    expect((await approved(w, { items: [{ id: tax, action: 'attach', entryKind: 'OWED', entryId: owed.id }] })).results[0]!.reason).toBe('ISSUED_HERE');

    const added = (await approved(w, { items: [{ id: other, action: 'add' }] })).results[0]!.entry.id as string;
    const refused = await issue(added);
    expect(refused.status).toBe(409);
    expect((await read(refused)).error.details).toMatchObject({ reason: 'EXTERNAL_INVOICE_ATTACHED', number: '4002' });
  });

  it('a retry after a failure partway answers the items done with their outcome and does the rest; nothing twice', async () => {
    const w = await world();
    await client(w, 'בית קפה גמא', REG);
    const [a, b] = await uploaded(w, ['n1', 'n2']);
    const approvals = w.store.incomeInvoiceApprovals;
    const real = approvals.approve.bind(approvals);
    let fail = true;
    approvals.approve = async (input) => {
      if (fail && input.items[0]!.invoiceId === b) {
        fail = false;
        throw new Error('database went away');
      }
      return real(input);
    };
    const key = randomUUID();
    const body = { items: [{ id: a, action: 'add' }, { id: b, action: 'add' }] };
    expect((await approve(w, body, key)).status).toBe(500);
    expect(await owedList(w)).toHaveLength(1);
    const retry = await approve(w, body, key);
    expect(retry.status).toBe(200);
    const results = (await read(retry)).results as Array<Record<string, Loose>>;
    expect(results.map((r) => r.status)).toEqual(['approved', 'approved']);
    expect(await owedList(w)).toHaveLength(2);
    // The same key again: the same answer, nothing more.
    expect((await read(await approve(w, body, key))).results).toEqual(results);
    expect(await owedList(w)).toHaveLength(2);
  });

  it('two approvals of one item at once make one entry; both answer approved with it', async () => {
    const w = await world();
    await client(w, 'בית קפה גמא', REG);
    const [id] = await uploaded(w, ['ir']);
    const [one, two] = await Promise.all([approved(w, { items: [{ id, action: 'add' }] }), approved(w, { items: [{ id, action: 'add' }] })]);
    expect(one.results[0]!.status).toBe('approved');
    expect(two.results[0]!.status).toBe('approved');
    expect(one.results[0]!.outcome).toEqual(two.results[0]!.outcome);
    expect(await owedList(w)).toHaveLength(1);
    expect(await auditOf(w, 'income_invoice.approved')).toHaveLength(1);
  });

  it('skip leaves the item To review; a request names each item once and at most 50', async () => {
    const w = await world();
    const [id] = await uploaded(w, ['tax']);
    expect((await approved(w, { items: [{ id, action: 'skip' }] })).results[0]).toMatchObject({ status: 'skipped' });
    expect((await item(w, id!)).status).toBe('TO_REVIEW');
    expect((await approve(w, { items: [{ id, action: 'add' }, { id, action: 'skip' }] })).status).toBe(422);
    expect((await approve(w, { items: [{ id, action: 'attach' }] })).status).toBe(422);
    expect((await approve(w, { items: Array.from({ length: 51 }, () => ({ id: randomUUID(), action: 'skip' })) })).status).toBe(422);
  });
});

describe('MUT-507 review fixes', () => {
  const patch = (w: World, id: string, fields: object, version = 1) => w.t.h.app.request(`/v1/income-invoices/${id}`, json(fields, { ...w.on, 'if-match': String(version) }, 'PATCH'));

  it('a credit note number approved before is refused in a later request (DOCUMENT_NUMBER_EXISTS), unless allowed', async () => {
    const w = await world();
    await client(w, 'בית קפה גמא', REG);
    const [tax, cn, again] = await uploaded(w, ['tax', 'cn', 'cnb']);
    const owedId = (await approved(w, { items: [{ id: tax, action: 'add' }] })).results[0]!.entry.id as string;
    const credit = (id: string, extra: object = {}) => approved(w, { items: [{ id, action: 'credit', receivableId: owedId, fields: { number: 'CN-12' }, ...extra }] });
    expect((await credit(cn!)).results[0]!.status).toBe('approved');
    expect((await credit(again!)).results[0]).toMatchObject({ status: 'refused', reason: 'DOCUMENT_NUMBER_EXISTS', entry: { kind: 'OWED', id: owedId } });
    expect(await w.store.receivables.getById(w.profileId, owedId)).toMatchObject({ creditedMinor: 23600n });
    expect((await credit(again!, { allowDuplicate: true })).results[0]!.status).toBe('approved');
    expect(await w.store.receivables.getById(w.profileId, owedId)).toMatchObject({ creditedMinor: 47200n });
  });

  it('a tax invoice whose VAT was not read is refused until the person sets it; a 0 they set is zero-rated; a receipt keeps its rule', async () => {
    const w = await world();
    await client(w, 'בית קפה גמא', REG);
    const [id, rc] = await uploaded(w, ['novat', 'rc']);
    expect(await item(w, id!)).toMatchObject({ docType: 'TAX_INVOICE' });
    expect((await approved(w, { items: [{ id, action: 'add' }] })).results[0]).toMatchObject({ status: 'refused', reason: 'FIELD_MISSING', details: { field: 'vatMinor' } });
    expect(await owedList(w)).toEqual([]);
    const body = await approved(w, { items: [{ id, action: 'add', fields: { vatMinor: '0' } }] });
    expect(await w.store.receivables.getById(w.profileId, body.results[0]!.entry.id)).toMatchObject({ grossMinor: 118000n, netMinor: 118000n, vatMinor: 0n, vatRateBasisPoints: 0, vatTreatment: 'ZERO_RATED' });
    const paid = await approved(w, { items: [{ id: rc, action: 'add' }] });
    expect(await w.store.receivables.getById(w.profileId, paid.results[0]!.entry.id)).toMatchObject({ vatMinor: 0n, vatTreatment: 'OUT_OF_SCOPE' });
  });

  it('an exempt dealer’s tax invoice with VAT 0 is EXEMPT', async () => {
    const w = await world();
    expect((await w.t.h.app.request(`/admin/v1/users/${w.who.userId}/features/invoicing`, { method: 'PUT', headers: ADMIN })).status).toBe(200);
    const issuer = await w.t.h.app.request('/v1/issuer', json({ legalName: 'Barmajiyat', vatId: '123456782', dealerType: 'EXEMPT', city: 'Nazareth', address: 'Main St 1', phone: '0501234567' }, w.on, 'PUT'));
    expect(issuer.status, await issuer.clone().text()).toBe(200);
    await client(w, 'בית קפה גמא', REG);
    const [id] = await uploaded(w, ['novat']);
    const body = await approved(w, { items: [{ id, action: 'add', fields: { vatMinor: '0' } }] });
    expect(await w.store.receivables.getById(w.profileId, body.results[0]!.entry.id)).toMatchObject({ vatMinor: 0n, vatTreatment: 'EXEMPT' });
  });

  it('a lock conflict is tried once more; still busy, that item is refused BUSY and the rest go on', async () => {
    const w = await world();
    await client(w, 'בית קפה גמא', REG);
    const [a, b, c] = await uploaded(w, ['n1', 'n2', 'n3']);
    const approvals = w.store.incomeInvoiceApprovals;
    const real = approvals.approve.bind(approvals);
    const tries = new Map<string, number>();
    approvals.approve = async (input) => {
      const id = input.items[0]!.invoiceId;
      tries.set(id, (tries.get(id) ?? 0) + 1);
      if (id === b || (id === a && tries.get(id) === 1)) throw new LockConflict();
      return real(input);
    };
    const body = await approved(w, { items: [a, b, c].map((id) => ({ id, action: 'add' })) });
    expect(body.results.map((r) => [r.status, r.reason])).toEqual([['approved', null], ['refused', 'BUSY'], ['approved', null]]);
    expect([tries.get(a!), tries.get(b!), tries.get(c!)]).toEqual([2, 2, 1]);
    expect((await item(w, b!)).status).toBe('TO_REVIEW');
    expect(await owedList(w)).toHaveLength(2);
  });

  it('an item changed after the approval read it is refused STALE, and nothing is written', async () => {
    const w = await world();
    await client(w, 'בית קפה גמא', REG);
    const [id] = await uploaded(w, ['tax']);
    const approvals = w.store.incomeInvoiceApprovals;
    const real = approvals.approve.bind(approvals);
    approvals.approve = async (input) => {
      // Another tab corrects it between the approval's read and its claim.
      expect((await patch(w, id!, { number: 'X-1' })).status).toBe(200);
      return real(input);
    };
    expect((await approved(w, { items: [{ id, action: 'add' }] })).results[0]).toMatchObject({ status: 'refused', reason: 'STALE' });
    expect(await owedList(w)).toEqual([]);
    expect(await item(w, id!)).toMatchObject({ status: 'TO_REVIEW', edited: { number: 'X-1' } });
  });

  it('a day mixing VAT and zero-VAT sales is refused (MIXED_VAT_RATES); each rate approves as its own daily total', async () => {
    const w = await world();
    const [w1, w2, w3] = await uploaded(w, ['w1', 'w2', 'w3']);
    expect((await patch(w, w1!, { grossMinor: '11800', netMinor: '10000', vatMinor: '1800' })).status).toBe(200);
    expect((await patch(w, w2!, { grossMinor: '2360', netMinor: '2000', vatMinor: '360' })).status).toBe(200);
    const day = { day: '2026-11-03', currency: 'ILS' };
    const mixed = await approved(w, { dailyTotals: [{ ids: [w1, w2, w3], ...day }] });
    expect(mixed.results.map((r) => r.reason)).toEqual(['MIXED_VAT_RATES', 'MIXED_VAT_RATES', 'MIXED_VAT_RATES']);
    expect(await owedList(w)).toEqual([]);
    const split = await approved(w, { dailyTotals: [{ ids: [w1, w2], ...day }, { ids: [w3], ...day }] });
    expect(split.approved).toBe(3);
    const owedOf = async (i: number) => (await w.store.receivables.getById(w.profileId, split.results[i]!.outcome.receivableId))!;
    expect(await owedOf(0)).toMatchObject({ grossMinor: 14160n, netMinor: 12000n, vatMinor: 2160n, vatRateBasisPoints: 1800, vatTreatment: 'STANDARD_RATED' });
    expect(await owedOf(2)).toMatchObject({ grossMinor: 1000n, netMinor: 1000n, vatMinor: 0n, vatRateBasisPoints: 0, vatTreatment: 'OUT_OF_SCOPE' });
  });

  it('a Z report approved as a daily total is one paid Owed under the walk-in client, with its VAT and one link on each entry', async () => {
    const w = await world({ locale: 'en' });
    const [z] = await uploaded(w, ['z']);
    expect(await item(w, z!)).toMatchObject({ docType: 'DAILY_SUMMARY' });
    if (!effectiveNumber(await item(w, z!))) expect((await patch(w, z!, { number: 'Z-1006' })).status).toBe(200);
    const body = await approved(w, { dailyTotals: [{ ids: [z], day: '2026-11-06', currency: 'ILS' }] });
    expect(body.results[0]).toMatchObject({ status: 'approved', outcome: { action: 'daily' } });
    const outcome = body.results[0]!.outcome;
    const walkIn = await w.store.incomeInvoiceApprovals.walkInCustomerOf(w.profileId);
    expect(await w.store.receivables.getById(w.profileId, outcome.receivableId)).toMatchObject({ customerId: walkIn, status: 'SETTLED', grossMinor: 118000n, netMinor: 100000n, vatMinor: 18000n, vatRateBasisPoints: 1800, vatTreatment: 'STANDARD_RATED', postingDate: '2026-11-06' });
    expect(await w.store.payments.getById(w.profileId, outcome.paymentId)).toMatchObject({ amountMinor: 118000n, allocatedMinor: 118000n, receivedOn: '2026-11-06', customerId: walkIn });
    expect((await links(w, 'OWED', outcome.receivableId)).map((x) => [x.part, x.docType])).toEqual([[true, 'DAILY_SUMMARY']]);
    expect(await links(w, 'RECEIVED', outcome.paymentId)).toHaveLength(1);
    expect((await w.store.customers.getById(w.profileId, walkIn!))!.name).toBe(WALK_IN_CUSTOMER_NAMES.en);
  });
});

describe('MUT-647’s routes with invoicing off and the inbox on', () => {
  it('removing one of a paid Owed’s two links keeps the shared file; removing both lets it go', async () => {
    const w = await world();
    await client(w, 'בית קפה גמא', REG);
    const [id] = await uploaded(w, ['ir']);
    const outcome = (await approved(w, { items: [{ id, action: 'add' }] })).results[0]!.outcome;
    const [onOwed] = await links(w, 'OWED', outcome.receivableId);
    const [onPaid] = await links(w, 'RECEIVED', outcome.paymentId);
    const file = (linkId: string) => w.t.h.app.request(`/v1/issuing/external-invoices/${linkId}/file`, { headers: w.on });
    expect((await file(onPaid!.id)).status).toBe(200);
    expect((await w.t.h.app.request(`/v1/issuing/external-invoices/${onOwed!.id}`, { method: 'DELETE', headers: w.on })).status).toBe(204);
    expect((await file(onPaid!.id)).status).toBe(200);
    expect(await w.store.attachments.getById(w.profileId, onPaid!.attachmentId)).not.toBeNull();
    expect((await w.t.h.app.request(`/v1/issuing/external-invoices/${onPaid!.id}`, { method: 'DELETE', headers: w.on })).status).toBe(204);
    expect(await w.store.attachments.getById(w.profileId, onPaid!.attachmentId)).toBeNull();
  });

  it('without the inbox they stay invoicing-only (404)', async () => {
    const t = harness();
    const who = await person(t.h);
    const profileId = await businessOf(t.h, who, 'Barmajiyat');
    // A server without the inbox: the same harness, inbox off.
    const off = issuingHarness({ attachments: new MemoryAttachmentStorage(), attachmentUrlTtlSeconds: 600 });
    const someone = await person(off);
    const theirs = await businessOf(off, someone, 'Barmajiyat');
    expect((await off.app.request(`/v1/issuing/external-invoices?entryKind=OWED&entryIds=${randomUUID()}`, { headers: someone.on(theirs) })).status).toBe(404);
    expect((await t.h.app.request(`/v1/issuing/external-invoices?entryKind=OWED&entryIds=${randomUUID()}`, { headers: who.on(profileId) })).status).toBe(200);
  });
});

describe('what the portal’s and the phone’s lists read (MUT-509)', () => {
  type Listed = { id: string; status: string; matchedCustomer: { id: string; name: string } | null; duplicateOf: string | null };
  const list = async (w: World, query = '') => (await read(await w.t.h.app.request(`/v1/income-invoices${query}`, { headers: w.on }))) as { items: Listed[]; nextCursor: string | null };
  const one = async (w: World, id: string) => (await read(await w.t.h.app.request(`/v1/income-invoices/${id}`, { headers: w.on }))) as Listed;

  it('status=ALL lists To review, Approved and Moved together, newest first and paged; never Discarded', async () => {
    const w = await world({ receiptsLibrary: true });
    const [review, toApprove, toDiscard, bill] = await uploaded(w, ['tax', 'n1', 'n2', 'bill']);
    expect((await approved(w, { items: [{ id: toApprove, action: 'add' }] })).approved).toBe(1);
    expect((await w.t.h.app.request(`/v1/income-invoices/${toDiscard}/discard`, json({}, { ...w.on, ...idem() }))).status).toBe(200);
    expect((await w.t.h.app.request(`/v1/income-invoices/${bill}/move-to-receipts`, { method: 'POST', headers: { ...w.on, ...idem() } })).status).toBe(200);

    const first = await list(w, '?status=ALL&limit=2');
    expect(first.items).toHaveLength(2);
    const rest = await list(w, `?status=ALL&limit=2&cursor=${first.nextCursor}`);
    expect(rest.nextCursor).toBeNull();
    const all = [...first.items, ...rest.items];
    expect(all.map((x) => x.id).sort()).toEqual([review, toApprove, bill].sort());
    expect(new Set(all.map((x) => x.status))).toEqual(new Set(['TO_REVIEW', 'APPROVED', 'MOVED']));
    // Each status alone is as before.
    expect((await list(w)).items.map((x) => x.id)).toEqual([review]);
    expect((await list(w, '?status=DISCARDED')).items.map((x) => x.id)).toEqual([toDiscard]);
    expect((await w.t.h.app.request('/v1/income-invoices?status=PENDING_UPLOAD', { headers: w.on })).status).toBe(422);
  });

  it('matchedCustomer: the client approve would use, by registration number first, then by name; null when approve would create one', async () => {
    const w = await world();
    const [tax] = await uploaded(w, ['tax']);
    // No client yet: approve would create one.
    expect((await one(w, tax!)).matchedCustomer).toBeNull();
    expect((await list(w)).items[0]!.matchedCustomer).toBeNull();

    // By name (no registration number on file).
    const byName = await client(w, 'בית קפה גמא');
    expect((await one(w, tax!)).matchedCustomer).toEqual({ id: byName, name: 'בית קפה גמא' });
    // The registration number wins over the name.
    const byNumber = await client(w, 'Gamma Café Ltd', REG);
    expect((await one(w, tax!)).matchedCustomer).toEqual({ id: byNumber, name: 'Gamma Café Ltd' });
    expect((await list(w)).items[0]!.matchedCustomer).toEqual({ id: byNumber, name: 'Gamma Café Ltd' });
    // And approve uses that very client.
    expect((await approved(w, { items: [{ id: tax, action: 'add' }] })).results[0]!.outcome.customerId).toBe(byNumber);
    // Approved: approve no longer applies.
    expect((await one(w, tax!)).matchedCustomer).toBeNull();
  });

  it('matchedCustomer is null for two clients of the same name, a walk-in sale, and a supplier’s bill; a correction moves it', async () => {
    const w = await world();
    await client(w, 'Haddad Studio');
    await client(w, 'Haddad Studio');
    const galil = await client(w, 'Galil Bakery');
    const [walkIn, bill] = await uploaded(w, ['w1', 'bill']);
    expect((await one(w, walkIn!)).matchedCustomer).toBeNull();
    expect((await one(w, bill!)).matchedCustomer).toBeNull();
    const named = async (name: string, version: number) => (await read(await w.t.h.app.request(`/v1/income-invoices/${walkIn}`, json({ billedToName: name }, { ...w.on, 'if-match': String(version) }, 'PATCH')))) as Listed;
    // Two clients share the name: approve would create a third, so no match.
    expect((await named('Haddad Studio', 1)).matchedCustomer).toBeNull();
    // Case, spacing and punctuation are folded as approve folds them.
    expect((await named('  galil   bakery. ', 2)).matchedCustomer).toEqual({ id: galil, name: 'Galil Bakery' });
  });

  it('the list works out every item’s client in one store read, never one per item', async () => {
    const w = await world();
    await client(w, 'בית קפה גמא', REG);
    await uploaded(w, ['tax', 'n1', 'n2', 'w1']);
    const clients = vi.spyOn(w.store.incomeInvoices, 'approvalClients');
    const byTaxId = vi.spyOn(w.store.customers, 'findByTaxId');
    const page = await list(w);
    expect(page.items).toHaveLength(4);
    expect(page.items.filter((x) => x.matchedCustomer !== null)).toHaveLength(3);
    expect(clients).toHaveBeenCalledTimes(1);
    expect(byTaxId).not.toHaveBeenCalled();
  });

  it('duplicateOf: the earlier item with the same file, on the item itself after a reload', async () => {
    const w = await world();
    const [first] = await uploaded(w, ['tax']);
    const [second] = await uploaded(w, ['tax']);
    expect((await one(w, first!)).duplicateOf).toBeNull();
    expect((await one(w, second!)).duplicateOf).toBe(first);
    expect((await list(w)).items.find((x) => x.id === second)!.duplicateOf).toBe(first);
    expect((await list(w)).items.find((x) => x.id === first)!.duplicateOf).toBeNull();
  });
});

describe('MUT-1899 import on a Malafat-synced profile whose money MTB3A owns', () => {
  const synced = (w: World) => {
    const org = (w.store as unknown as { orgs: Map<string, { memberSyncAt: Date | null; moneyOwnerMtb3aAt: Date | null }> }).orgs.get(w.profileId)!;
    org.memberSyncAt = new Date('2026-11-12T10:00:00Z');
    org.moneyOwnerMtb3aAt = new Date('2026-12-18T10:00:00Z');
  };

  it('links an invoice to the client with its registration number', async () => {
    const w = await world();
    const customerId = await client(w, 'בית קפה גמא', REG);
    synced(w);
    const [id] = await uploaded(w, ['tax']);
    const body = await approved(w, { items: [{ id, action: 'add' }] });
    expect(body.results[0]).toMatchObject({ status: 'approved', outcome: { customerId } });
  });

  it('creates the client when none matches (ADR-662 d8 lifted: Malafat learns it from the partner feed)', async () => {
    const w = await world();
    synced(w);
    const before = (await w.store.customers.list(w.profileId, {}, { limit: 100, cursor: null })).items.length;
    const [id] = await uploaded(w, ['tax']);
    const body = await approved(w, { items: [{ id, action: 'add' }] });
    expect(body.results[0]).toMatchObject({ status: 'approved' });
    expect((await w.store.customers.list(w.profileId, {}, { limit: 100, cursor: null })).items.length).toBe(before + 1);
  });

  it('creates a client typed in, and accepts one picked by id', async () => {
    const w = await world();
    const picked = await client(w, 'Someone', '123456782');
    synced(w);
    const [a, b] = await uploaded(w, ['tax', 'ir']);
    const created = await read(await approve(w, { items: [{ id: a, action: 'add', customer: { name: 'New Co', taxId: REG } }] }));
    expect(created.results[0]).toMatchObject({ status: 'approved' });
    const body = await approved(w, { items: [{ id: b, action: 'add', method: 'BANK', customer: { id: picked } }] });
    expect(body.results[0]).toMatchObject({ status: 'approved', outcome: { customerId: picked } });
  });

  it('a profile Malafat does not sync still creates the client, as before', async () => {
    const w = await world();
    const [id] = await uploaded(w, ['tax']);
    const body = await approved(w, { items: [{ id, action: 'add' }] });
    expect(body.results[0]).toMatchObject({ status: 'approved' });
  });
});

describe('Undo of a daily total (MUT-2793)', () => {
  const day = { day: '2026-11-03', currency: 'ILS' };
  async function total(w: World) {
    const ids = await uploaded(w, ['w1', 'w2', 'w3']);
    const body = await approved(w, { dailyTotals: [{ ids, ...day }] });
    return { ids, outcome: body.results[0]!.outcome as { receivableId: string; paymentId: string } };
  }
  const undo = (w: World, receivableId: string, key = randomUUID()) => w.t.h.app.request(`/v1/income-invoices/daily-totals/${receivableId}/undo`, json({}, { ...w.on, 'idempotency-key': key }));
  const refusal = async (res: Response) => ({ status: res.status, reason: ((await read(res)).error as Loose).details?.reason, code: undefined });

  it('takes it all back: payment reversed, Owed deleted, no link left, every receipt To review; a repeat writes nothing', async () => {
    const w = await world();
    const { ids, outcome } = await total(w);
    const res = await undo(w, outcome.receivableId);
    expect(res.status, await res.clone().text()).toBe(200);
    expect(((await read(res)).invoices as Loose[]).map((i) => i.status)).toEqual(['TO_REVIEW', 'TO_REVIEW', 'TO_REVIEW']);
    expect(await w.store.payments.getById(w.profileId, outcome.paymentId)).toMatchObject({ status: 'REVERSED', allocatedMinor: 0n });
    expect((await w.store.receivables.getById(w.profileId, outcome.receivableId))?.deletedAt ?? 'gone').toBeTruthy();
    expect(await links(w, 'OWED', outcome.receivableId)).toEqual([]);
    expect(await links(w, 'RECEIVED', outcome.paymentId)).toEqual([]);
    for (const id of ids) expect(await item(w, id)).toMatchObject({ status: 'TO_REVIEW', outcome: null, approvedAt: null, approvedNumber: null });
    expect(await auditOf(w, 'income_invoice.approval_undone')).toHaveLength(3);

    const again = await undo(w, outcome.receivableId);
    expect(again.status, await again.clone().text()).toBe(200);
    expect(await auditOf(w, 'income_invoice.approval_undone')).toHaveLength(3);
  });

  it('the same receipts approve again as a new total, and an Undo of the old one leaves it alone', async () => {
    const w = await world();
    const { ids, outcome } = await total(w);
    expect((await undo(w, outcome.receivableId)).status).toBe(200);
    const next = await approved(w, { dailyTotals: [{ ids, ...day }] });
    expect(next.approved).toBe(3);
    const made = next.results[0]!.outcome as { receivableId: string };
    expect(made.receivableId).not.toBe(outcome.receivableId);
    expect((await undo(w, outcome.receivableId)).status).toBe(200);
    expect(await links(w, 'OWED', made.receivableId)).toHaveLength(3);
    for (const id of ids) expect((await item(w, id)).status).toBe('APPROVED');
  });

  it('is refused once the payment was changed, and nothing moves', async () => {
    const w = await world();
    const { ids, outcome } = await total(w);
    await w.store.payments.redateCapture(w.profileId, outcome.paymentId, w.who.userId, 2, '2026-11-04', new Date(), true);
    expect(await refusal(await undo(w, outcome.receivableId))).toMatchObject({ status: 409, reason: 'ENTRY_CHANGED' });
    expect((await w.store.payments.getById(w.profileId, outcome.paymentId))!.status).toBe('POSTED');
    for (const id of ids) expect((await item(w, id)).status).toBe('APPROVED');
  });

  it('is refused in a closed month (PERIOD_CLOSED)', async () => {
    const w = await world();
    const { outcome } = await total(w);
    const org = (await w.store.organizations.getById(w.profileId))!;
    Object.assign((w.store as unknown as { orgs: Map<string, object> }).orgs.get(org.id)!, { closedThroughMonth: '2026-11' });
    const res = await undo(w, outcome.receivableId);
    expect(res.status, await res.clone().text()).toBe(409);
    expect((await read(res)).error).toMatchObject({ code: 'PERIOD_CLOSED' });
  });

  it('the Income list says how many papers the entry has (only when more than one)', async () => {
    const w = await world();
    await total(w);
    const [one] = await uploaded(w, ['w4']);
    await approved(w, { dailyTotals: [{ ids: [one], day: '2026-11-04', currency: 'ILS' }] });
    expect((await w.t.h.app.request(`/admin/v1/users/${w.who.userId}/features/invoicing`, { method: 'PUT', headers: ADMIN })).status).toBe(200);
    const res = await w.t.h.app.request('/v1/income/amounts?list=full', { headers: w.on });
    expect(res.status, await res.clone().text()).toBe(200);
    const externals = ((await read(res)).items as Loose[]).map((i) => i.external).filter(Boolean);
    expect(externals.map((e: Loose) => e.papers).sort()).toEqual([3, undefined]);
  });

  it('is 404 for an entry that is no daily total', async () => {
    const w = await world();
    const [id] = await uploaded(w, ['tax']);
    const body = await approved(w, { items: [{ id, action: 'add' }] });
    expect((await undo(w, body.results[0]!.outcome.receivableId as string)).status).toBe(404);
    expect((await undo(w, randomUUID())).status).toBe(404);
  });
});

describe('To review: type, number and the day row (MUT-2793)', () => {
  it('each copy says its type and number; walk-in receipts carry their day and rate total, a named one and a Z report do not', async () => {
    const t = harness();
    const h = issuingHarness({ attachments: t.storage, attachmentUrlTtlSeconds: 600, attachmentScan: true, receiptReading: { ocr: new FakeOcr(), dispatcher: { enqueue: async () => undefined } }, receiptReadVerifier: { verify: async () => false }, receiptUploadLimiter: new SlidingWindowRateLimiter(1_000), invoiceInbox: { dispatcher: t.dispatcher, forAll: true }, reviewInbox: true });
    const who = await person(h);
    const profileId = await businessOf(h, who, 'Barmajiyat');
    const w: World = { t: { ...t, h }, who, profileId, on: who.on(profileId), store: h.store };
    const [w1, w2, w4, tax, z] = await uploaded(w, ['w1', 'w2', 'w4', 'tax', 'z']);
    const res = await h.app.request('/v1/review?limit=50', { headers: w.on });
    expect(res.status, await res.clone().text()).toBe(200);
    const rows = new Map(((await read(res)).items as Loose[]).map((i) => [i.opens.id as string, i]));
    expect(rows.get(w1!)!.paper).toEqual({ docType: 'RECEIPT', number: '5001' });
    expect(rows.get(w1!)!.dayTotal).toEqual({ date: '2026-11-03', currency: 'ILS', vatRateBasisPoints: 0, count: 2, totalMinor: '14040', complete: true, ids: expect.arrayContaining([w1, w2]) });
    expect(rows.get(w4!)!.dayTotal).toMatchObject({ date: '2026-11-04', count: 1, totalMinor: '5000' });
    expect(rows.get(tax!)!.paper).toEqual({ docType: 'TAX_INVOICE', number: '3381' });
    expect(rows.get(tax!)!.dayTotal).toBeUndefined();
    expect(rows.get(z!)!.dayTotal).toBeUndefined();
  });
});
