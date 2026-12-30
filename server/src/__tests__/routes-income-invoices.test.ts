import { createHash } from 'node:crypto';
import { isFeature } from '../features.js';
import { describe, expect, it, vi } from 'vitest';
import { markAllClean } from '../attachments/__tests__/scan-support.js';
import { MemoryAttachmentStorage } from '../attachments/storage.js';
import { INVOICE_READ_LEASE_MS } from '../income-invoices/reading/job.js';
import { SlidingWindowRateLimiter } from '../rate-limit.js';
import { receipt } from '../receipts/extract/__tests__/fixtures.js';
import type { OcrClient, OcrReadInput, OcrResult } from '../receipts/ocr-client.js';
import { InlineDispatcher } from '../receipts/reading/dispatcher.js';
import { MemoryLedgerStore } from '../repositories/memory.js';
import type { AppDependencies } from '../app.js';
import { capOf } from '../usage/caps.js';
import { usageMonthOf } from '../usage/month.js';
import { ADMIN, businessOf, DAY, idem, issuingHarness, json, person, read, shared, type AccountantHarness, type Person } from './helpers/accountants.js';
import { reroleMember } from './helpers/roles.js';

/**
 * MUT-507 slice 3 (plan: Routes, Reading, Cleanup): invoices a business issued elsewhere, uploaded to the inbox, read in
 * the background, corrected by a person and discarded. Approve is slice 5.
 */

const CUSTOMER_REG = '512345679';
const TAX_INVOICE = ['נגריית אלפא בע"מ', 'ח.פ 514567890', 'חשבונית מס 3381', 'תאריך: 01/11/2026', 'לכבוד: בית קפה גמא', `ח.פ ${CUSTOMER_REG}`, 'לתשלום עד: 30/11/2026', 'סה"כ לפני מע"מ 1,000.00', 'מע"מ 18% 180.00', 'סה"כ לתשלום 1,180.00 ש"ח'];
const walkIn = (n: number, total: string) => ['נגריית אלפא בע"מ', 'ח.פ 514567890', `קבלה ${n}`, 'תאריך: 03/11/2026', `סה"כ ${total} ש"ח`];

const PAGES: Record<string, string[]> = { tax: TAX_INVOICE, w1: walkIn(5001, '117.00'), w2: walkIn(5002, '23.40'), w3: walkIn(5003, '10.00') };
const PDF = (tag: string) => new TextEncoder().encode(`%PDF-1.4\n% invoice ${tag}\n%%EOF`);
const sha = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex');

/** Reads the page the file's tag names; a test may hold a read until it says so. */
class FakeOcr implements OcrClient {
  readonly hold = new Map<string, Promise<void>>();
  reads = 0;
  async read(input: OcrReadInput): Promise<OcrResult> {
    this.reads += 1;
    const bytes = input.body instanceof Uint8Array ? input.body : new Uint8Array(await new Response(input.body).arrayBuffer());
    const tag = /invoice (\S+)/.exec(new TextDecoder().decode(bytes))?.[1] ?? '';
    await this.hold.get(tag);
    return { engine: 'test', lines: receipt(PAGES[tag.replace(/-.*$/, '')] ?? ['?']), pages: 1 };
  }
}

function harness(options: { store?: MemoryLedgerStore; inbox?: boolean; forAll?: boolean } = {}) {
  const storage = new MemoryAttachmentStorage();
  const dispatcher = new InlineDispatcher();
  const ocr = new FakeOcr();
  const deps: Partial<AppDependencies> = {
    ...(options.store ? { store: options.store } : {}),
    attachments: storage,
    attachmentUrlTtlSeconds: 600,
    attachmentScan: true,
    receiptReading: { ocr, dispatcher: { enqueue: async () => undefined } },
    receiptReadVerifier: { verify: async (authorization) => authorization === 'Bearer google-oidc' },
    receiptUploadLimiter: new SlidingWindowRateLimiter(1_000),
    planCheckout: true,
    paymentsOpen: true,
    ...(options.inbox === false ? {} : { invoiceInbox: { dispatcher, forAll: options.forAll ?? true } }),
  };
  const h = issuingHarness(deps);
  return { h, storage, dispatcher, ocr };
}
type Harness = ReturnType<typeof harness>;

async function owned(h: AccountantHarness) {
  const owner = await person(h);
  const profileId = await businessOf(h, owner, 'Barmajiyat');
  return { owner, profileId, on: owner.on(profileId) };
}

/** Starts uploads of the tagged files and puts each file's bytes where its signed URL points. */
async function start(t: Harness, on: Record<string, string>, profileId: string, tags: string[]) {
  const res = await t.h.app.request('/v1/income-invoices/uploads', json({ files: tags.map((tag) => ({ filename: `${tag}.pdf`, mimeType: 'application/pdf', sizeBytes: PDF(tag).length, sha256: sha(PDF(tag)) })) }, { ...on, ...idem() }));
  expect(res.status, await res.clone().text()).toBe(201);
  const { items } = await read(res);
  for (const [i, item] of (items as Array<{ invoice: { id: string } }>).entries()) {
    const record = await t.h.store.incomeInvoices.getById(profileId, item.invoice.id);
    t.storage.put(record!.storageKey, { sizeBytes: PDF(tags[i]!).length, contentType: 'application/pdf' }, PDF(tags[i]!));
  }
  return (items as Array<{ invoice: { id: string } }>).map((item) => item.invoice.id);
}

const complete = (t: Harness, on: Record<string, string>, ids: string[]) => t.h.app.request('/v1/income-invoices/uploads/complete', json({ ids }, { ...on, ...idem() }));

async function uploaded(t: Harness, on: Record<string, string>, profileId: string, tags: string[]): Promise<string[]> {
  const ids = await start(t, on, profileId, tags);
  const res = await complete(t, on, ids);
  expect(res.status, await res.clone().text()).toBe(200);
  await t.dispatcher.idle();
  return ids;
}

const get = (t: Harness, on: Record<string, string>, path: string) => t.h.app.request(path, { headers: on });
const scans = async (t: Harness, who: Person) => (await t.h.store.usage.countersFor(`user:${who.userId}`, [usageMonthOf(t.h.now())])).find((c) => c.meter === 'SCANS')?.count ?? 0;

async function seedScans(h: AccountantHarness, userId: string, n: number, plan: string) {
  for (let i = 0; i < n; i++) {
    await (h.store as MemoryLedgerStore).usage.record(
      { subjectKey: `user:${userId}`, plan: plan as 'solo', door: 'PORTAL', actorUserId: userId, occurredAt: h.now(), month: usageMonthOf(h.now()), organizationId: null, kind: 'SCAN', detail: 'LIBRARY', entityKey: `seed-${i}-${Math.random()}` },
      null,
    );
  }
}

describe('uploading and reading (MUT-507)', () => {
  it('start + complete puts the item To review, the read fills what it says, and one scan is counted once', async () => {
    const t = harness();
    const { owner, profileId, on } = await owned(t.h);
    const [id] = await start(t, on, profileId, ['tax']);
    const before = await read(await get(t, on, '/v1/income-invoices/counts'));
    expect(before).toEqual({ toReview: 0, reading: 0 });

    const done = await read(await complete(t, on, [id!]));
    expect(done.results).toEqual([expect.objectContaining({ id, status: 'ready', reason: null, duplicateOf: null })]);
    expect(done.results[0].invoice).toMatchObject({ status: 'TO_REVIEW', reading: 'pending' });
    await t.dispatcher.idle();

    const item = await read(await get(t, on, `/v1/income-invoices/${id}`));
    expect(item).toMatchObject({ status: 'TO_REVIEW', reading: 'done', billToYou: false, editedFields: [], dailyGroup: null });
    expect(item.fields).toMatchObject({ docType: 'TAX_INVOICE', number: '3381', documentDate: '2026-11-01', dueDate: '2026-11-30', currency: 'ILS', grossMinor: '118000', vatMinor: '18000', netMinor: '100000', billedToName: 'בית קפה גמא', billedToRegistrationNo: CUSTOMER_REG });
    const stored = await t.h.store.incomeInvoices.getById(profileId, id!);
    expect(stored).toMatchObject({ readStatus: 'DONE', docType: 'TAX_INVOICE', billToYou: false, edited: null });
    expect(stored!.readerVersion).toBe('income-invoice-test-1');
    expect(await scans(t, owner)).toBe(1);

    // A retried complete answers ready again and counts nothing more.
    const again = await read(await complete(t, on, [id!]));
    expect(again.results[0]).toMatchObject({ id, status: 'ready' });
    expect(await scans(t, owner)).toBe(1);
    expect(t.ocr.reads).toBe(1);
    const audit = (await t.h.store.audit.list(profileId, {}, { limit: 100, cursor: null })).items.filter((e) => e.action.startsWith('income_invoice.'));
    expect(audit.map((e) => e.action)).toEqual(['income_invoice.uploaded']);
    expect(JSON.stringify(audit)).not.toContain('3381');
  });

  it('the same file again is kept and flagged as a duplicate', async () => {
    const t = harness();
    const { profileId, on } = await owned(t.h);
    const [first] = await uploaded(t, on, profileId, ['tax']);
    const ids = await start(t, on, profileId, ['tax']);
    const done = await read(await complete(t, on, ids));
    expect(done.results[0]).toMatchObject({ status: 'ready', duplicateOf: first });
  });

  it('a complete with no uploaded object refuses that id only', async () => {
    const t = harness();
    const { profileId, on } = await owned(t.h);
    const ids = await start(t, on, profileId, ['tax', 'w1']);
    const record = await t.h.store.incomeInvoices.getById(profileId, ids[1]!);
    await t.storage.remove(record!.storageKey);
    const done = await read(await complete(t, on, [...ids, '00000000-0000-4000-8000-0000000000aa']));
    expect(done.results.map((r: { status: string; reason: string | null }) => [r.status, r.reason])).toEqual([
      ['ready', null],
      ['refused', 'UPLOAD_INCOMPLETE'],
      ['refused', 'NOT_FOUND'],
    ]);
  });

  it('refuses a file that is not a PDF or a photo', async () => {
    const t = harness();
    const { on } = await owned(t.h);
    const res = await t.h.app.request('/v1/income-invoices/uploads', json({ files: [{ filename: 'x.csv', mimeType: 'text/csv', sizeBytes: 10, sha256: 'a'.repeat(64) }] }, { ...on, ...idem() }));
    expect(res.status).toBe(422);
  });
});

describe('the month’s scans (MUT-731, MUT-733)', () => {
  async function solo(t: Harness) {
    const who = await person(t.h);
    expect((await t.h.app.request('/admin/v1/billing/grants', json({ userId: who.userId, tier: 'SOLO', reason: 'MUT-507 test' }, ADMIN))).status).toBe(201);
    const profileId = await businessOf(t.h, who, 'Barmajiyat');
    return { who, profileId, on: who.on(profileId) };
  }

  it('a start that the month can’t hold is 409 PLAN_LIMIT with the gift, and nothing starts', async () => {
    const t = harness({ store: new MemoryLedgerStore({ starterPlan: true, paidHardCaps: true }) });
    const { who, profileId, on } = await solo(t);
    const cap = capOf('solo', 'SCANS')!;
    await seedScans(t.h, who.userId, cap - 1, 'solo');
    const res = await t.h.app.request('/v1/income-invoices/uploads', json({ files: ['a', 'b'].map((tag) => ({ filename: `${tag}.pdf`, mimeType: 'application/pdf', sizeBytes: 40, sha256: sha(PDF(tag)) })) }, { ...on, ...idem() }));
    expect(res.status).toBe(409);
    expect((await read(res)).error).toMatchObject({ code: 'PLAN_LIMIT', details: { limit: 'scans', plan: 'solo', used: cap - 1, cap, gift: 'available' } });
    expect((await t.h.store.incomeInvoices.list(profileId, { status: 'PENDING_UPLOAD' }, { cursor: null, limit: 10 })).items).toEqual([]);
  });

  it('when the scans run out partway through complete, the rest are refused per id with the limit', async () => {
    const t = harness({ store: new MemoryLedgerStore({ starterPlan: true, paidHardCaps: true }) });
    const { who, profileId, on } = await solo(t);
    const cap = capOf('solo', 'SCANS')!;
    await seedScans(t.h, who.userId, cap - 2, 'solo');
    const ids = await start(t, on, profileId, ['tax', 'w1']);
    await seedScans(t.h, who.userId, 1, 'solo');
    const done = await read(await complete(t, on, ids));
    expect(done.results.map((r: { status: string; reason: string | null }) => [r.status, r.reason])).toEqual([
      ['ready', null],
      ['refused', 'PLAN_LIMIT'],
    ]);
    expect(done.limit).toMatchObject({ limit: 'scans', used: cap, cap, gift: 'available' });
    expect((await t.h.store.incomeInvoices.getById(profileId, ids[1]!))!.status).toBe('PENDING_UPLOAD');
    expect(await scans(t, who)).toBe(cap);
  });
});

describe('who may use the inbox (ADR-448 decision 2)', () => {
  it('a Personal profile is refused 403 PROFILE_KIND_NOT_ALLOWED', async () => {
    const t = harness();
    const owner = await person(t.h);
    const on = owner.on(owner.personalId);
    for (const res of [await get(t, on, '/v1/income-invoices'), await t.h.app.request('/v1/income-invoices/uploads', json({ files: [{ filename: 'a.pdf', mimeType: 'application/pdf', sizeBytes: 40, sha256: 'a'.repeat(64) }] }, { ...on, ...idem() }))]) {
      expect(res.status).toBe(403);
      expect((await read(res)).error).toMatchObject({ code: 'PROFILE_KIND_NOT_ALLOWED', details: { profileKind: 'PERSONAL' } });
    }
  });

  it('a member who does not own the profile is refused 403 READ_ONLY_PROFILE', async () => {
    const t = harness();
    const { profileId } = await owned(t.h);
    const member = await person(t.h);
    await t.h.store.memberships.grant(member.userId, profileId, t.h.now());
    await reroleMember(t.h.store as MemoryLedgerStore, member.userId, profileId, 'BOOKKEEPER');
    const res = await get(t, member.on(profileId), '/v1/income-invoices');
    expect(res.status).toBe(403);
    expect((await read(res)).error).toMatchObject({ code: 'READ_ONLY_PROFILE', details: { reason: 'NOT_OWNER' } });
  });

  it('an accountant the profile is shared with is refused, reads and writes', async () => {
    const t = harness();
    const { owner, profileId, on } = await owned(t.h);
    const [id] = await uploaded(t, on, profileId, ['tax']);
    const accountant = await shared(t.h, owner, profileId);
    const as = accountant.on(profileId);
    for (const path of ['/v1/income-invoices', '/v1/income-invoices/counts', `/v1/income-invoices/${id}`, `/v1/income-invoices/${id}/file`]) {
      const res = await get(t, as, path);
      expect(res.status, path).toBe(403);
      expect((await read(res)).error.details, path).toMatchObject({ reason: 'ACCOUNTANT_READ_ONLY' });
    }
    expect((await t.h.app.request(`/v1/income-invoices/${id}/discard`, json({}, { ...as, ...idem() }))).status).toBe(403);
  });

  it('is another profile’s to see only on that profile', async () => {
    const t = harness();
    const a = await owned(t.h);
    const [id] = await uploaded(t, a.on, a.profileId, ['tax']);
    const b = await owned(t.h);
    expect((await get(t, b.on, `/v1/income-invoices/${id}`)).status).toBe(404);
    expect((await read(await get(t, b.on, '/v1/income-invoices'))).items).toEqual([]);
  });

  it('with INVOICE_INBOX off the routes are not there', async () => {
    const t = harness({ inbox: false });
    const { on } = await owned(t.h);
    expect((await get(t, on, '/v1/income-invoices')).status).toBe(404);
  });
});

describe('a person’s corrections (ADR-448 decision 9)', () => {
  it('reading never overwrites what the person corrected', async () => {
    const t = harness();
    const { profileId, on } = await owned(t.h);
    let release: () => void = () => undefined;
    t.ocr.hold.set('tax', new Promise<void>((resolve) => (release = resolve)));
    const ids = await start(t, on, profileId, ['tax']);
    await complete(t, on, ids);
    const id = ids[0]!;

    const patched = await t.h.app.request(`/v1/income-invoices/${id}`, json({ number: 'INV-77', billedToName: null }, { ...on, 'if-match': '1' }, 'PATCH'));
    expect(patched.status, await patched.clone().text()).toBe(200);
    expect(await read(patched)).toMatchObject({ version: 2, reading: 'pending', editedFields: ['number', 'billedToName'], fields: { number: 'INV-77', billedToName: null } });
    release();
    await t.dispatcher.idle();

    const item = await read(await get(t, on, `/v1/income-invoices/${id}`));
    expect(item).toMatchObject({ version: 2, reading: 'done', editedFields: ['number', 'billedToName'] });
    expect(item.fields).toMatchObject({ number: 'INV-77', billedToName: null, grossMinor: '118000', docType: 'TAX_INVOICE' });

    // A second correction is laid over the first; a stale version is refused.
    const second = await read(await t.h.app.request(`/v1/income-invoices/${id}`, json({ grossMinor: '118100' }, { ...on, 'if-match': '2' }, 'PATCH')));
    expect(second.fields).toMatchObject({ number: 'INV-77', grossMinor: '118100' });
    const stale = await t.h.app.request(`/v1/income-invoices/${id}`, json({ number: 'X' }, { ...on, 'if-match': '2' }, 'PATCH'));
    expect(stale.status).toBe(409);
    const audit = (await t.h.store.audit.list(profileId, { action: 'income_invoice.edited' }, { limit: 10, cursor: null })).items;
    expect(audit.map((e) => e.metadata)).toEqual([{ fields: ['billedToName', 'number'] }, { fields: ['grossMinor'] }]);
  });

  it('refuses a field it does not know', async () => {
    const t = harness();
    const { profileId, on } = await owned(t.h);
    const [id] = await uploaded(t, on, profileId, ['tax']);
    expect((await t.h.app.request(`/v1/income-invoices/${id}`, json({ amount: '5' }, { ...on, 'if-match': '1' }, 'PATCH'))).status).toBe(422);
  });
});

describe('the list, the counts and the day’s walk-in sales', () => {
  it('pages newest first, counts To review, and totals each day group over all its items', async () => {
    const t = harness();
    const { profileId, on } = await owned(t.h);
    const [taxId] = await uploaded(t, on, profileId, ['tax']);
    t.h.setNow(new Date(t.h.now().getTime() + 1_000));
    const walkIns = await uploaded(t, on, profileId, ['w1', 'w2', 'w3']);

    expect(await read(await get(t, on, '/v1/income-invoices/counts'))).toEqual({ toReview: 4, reading: 0 });
    const first = await read(await get(t, on, '/v1/income-invoices?limit=2'));
    expect(first.items).toHaveLength(2);
    expect(first.nextCursor).toEqual(expect.any(String));
    const second = await read(await get(t, on, `/v1/income-invoices?limit=2&cursor=${first.nextCursor}`));
    expect(second.nextCursor).toBeNull();
    const all = [...first.items, ...second.items];
    expect(all.map((x: { id: string }) => x.id).sort()).toEqual([taxId, ...walkIns].sort());
    expect(all.find((x: { id: string }) => x.id === taxId).dailyGroup).toBeNull();
    for (const x of all.filter((x: { id: string }) => x.id !== taxId)) expect(x.dailyGroup).toBe('daily:2026-11-03:ILS');
    // The group's total covers all three, though the first page shows two of them.
    expect(first.dailyGroups).toEqual([{ key: 'daily:2026-11-03:ILS', date: '2026-11-03', currency: 'ILS', count: 3, totalMinor: '15040', complete: true }]);
  });

  it('a walk-in given a client by the person leaves the group', async () => {
    const t = harness();
    const { profileId, on } = await owned(t.h);
    const [w1, w2] = await uploaded(t, on, profileId, ['w1', 'w2']);
    await t.h.app.request(`/v1/income-invoices/${w2}`, json({ billedToName: 'Haddad Studio' }, { ...on, 'if-match': '1' }, 'PATCH'));
    const list = await read(await get(t, on, '/v1/income-invoices'));
    expect(list.items.find((x: { id: string }) => x.id === w2).dailyGroup).toBeNull();
    expect(list.items.find((x: { id: string }) => x.id === w1).dailyGroup).toBe('daily:2026-11-03:ILS');
    expect(list.dailyGroups).toEqual([expect.objectContaining({ count: 1, totalMinor: '11700' })]);
  });
});

describe('the file', () => {
  it('is served only once scanned clean, pinned to the scanned version', async () => {
    const t = harness();
    const { profileId, on } = await owned(t.h);
    const [id] = await uploaded(t, on, profileId, ['tax']);
    const early = await get(t, on, `/v1/income-invoices/${id}/file`);
    expect(early.status).toBe(422);
    expect((await read(early)).error.details).toMatchObject({ reason: 'ATTACHMENT_NOT_READY', scanStatus: 'PENDING' });
    await markAllClean(t.h.store);
    const ok = await read(await get(t, on, `/v1/income-invoices/${id}/file?disposition=inline`));
    expect(ok).toMatchObject({ filename: 'tax.pdf', mimeType: 'application/pdf' });
    expect(ok.url).toContain('disposition=inline');
    expect(ok.url).toContain('generation=');
  });
});

describe('discard and cleanup', () => {
  it('discard takes the item out of To review once, and refuses corrections after', async () => {
    const t = harness();
    const { profileId, on } = await owned(t.h);
    const [id] = await uploaded(t, on, profileId, ['tax']);
    for (let i = 0; i < 2; i++) {
      const res = await t.h.app.request(`/v1/income-invoices/${id}/discard`, json({}, { ...on, ...idem() }));
      expect(res.status).toBe(200);
      expect(await read(res)).toMatchObject({ status: 'DISCARDED', discardedAt: expect.any(String) });
    }
    expect((await read(await get(t, on, '/v1/income-invoices'))).items).toEqual([]);
    expect((await read(await get(t, on, '/v1/income-invoices?status=DISCARDED'))).items.map((x: { id: string }) => x.id)).toEqual([id]);
    expect((await t.h.app.request(`/v1/income-invoices/${id}`, json({ number: 'X' }, { ...on, 'if-match': '2' }, 'PATCH'))).status).toBe(409);
    const discarded = (await t.h.store.audit.list(profileId, { action: 'income_invoice.discarded' }, { limit: 10, cursor: null })).items;
    expect(discarded).toHaveLength(1);
  });

  it('the sweep removes a discarded file after 30 days and an upload never finished after a day', async () => {
    const t = harness();
    const { profileId, on } = await owned(t.h);
    const [kept, gone] = await uploaded(t, on, profileId, ['tax', 'w1']);
    await t.h.app.request(`/v1/income-invoices/${gone}/discard`, json({}, { ...on, ...idem() }));
    const [stale] = await start(t, on, profileId, ['w2']);
    const keyOf = async (id: string) => (await t.h.store.incomeInvoices.getById(profileId, id))!.storageKey;
    const [keptKey, goneKey, staleKey] = [await keyOf(kept!), await keyOf(gone!), await keyOf(stale!)];
    const sweep = () => t.h.app.request('/jobs/v1/income-invoices/read', { method: 'POST', headers: { authorization: 'Bearer google-oidc' } });

    t.h.setNow(new Date(t.h.now().getTime() + 2 * DAY));
    expect(await read(await sweep())).toMatchObject({ status: 'swept', cleaned: 1 });
    expect(await t.h.store.incomeInvoices.getById(profileId, stale!)).toBeNull();
    expect(t.storage.objects.has(staleKey)).toBe(false);
    expect(t.storage.objects.has(goneKey)).toBe(true);

    t.h.setNow(new Date(t.h.now().getTime() + 29 * DAY));
    expect(await read(await sweep())).toMatchObject({ status: 'swept', cleaned: 1 });
    expect(t.storage.objects.has(goneKey)).toBe(false);
    expect(t.storage.objects.has(keptKey)).toBe(true);
    expect((await t.h.store.incomeInvoices.getById(profileId, gone!))).toMatchObject({ status: 'DISCARDED', storageKey: '' });
    expect((await get(t, on, `/v1/income-invoices/${gone}/file`)).status).toBe(404);
  });

  it('the job route takes only Google’s token, and reads one item by id', async () => {
    const t = harness();
    const { profileId, on } = await owned(t.h);
    const [id] = await uploaded(t, on, profileId, ['tax']);
    expect((await t.h.app.request('/jobs/v1/income-invoices/read', { method: 'POST' })).status).toBe(401);
    const res = await t.h.app.request('/jobs/v1/income-invoices/read', json({ invoiceId: id }, { authorization: 'Bearer google-oidc' }));
    expect(await read(res)).toEqual({ status: 'none' });
    expect(INVOICE_READ_LEASE_MS).toBe(90_000);
  });

  it('the job’s phase "ai" runs the AI read, not the OCR read; a bad phase is refused', async () => {
    const t = harness();
    const { profileId, on } = await owned(t.h);
    const auth = { authorization: 'Bearer google-oidc' };
    const [id] = await start(t, on, profileId, ['tax-held']);
    let release!: () => void;
    t.ocr.hold.set('tax-held', new Promise<void>((resolve) => (release = resolve)));
    await complete(t, on, [id!]);
    await vi.waitFor(() => expect(t.ocr.reads).toBe(1));
    // The OCR read holds its claim: a plain task is told it is busy, an AI task never touches the OCR claim.
    expect(await read(await t.h.app.request('/jobs/v1/income-invoices/read', json({ invoiceId: id }, auth)))).toEqual({ status: 'busy' });
    expect(await read(await t.h.app.request('/jobs/v1/income-invoices/read', json({ invoiceId: id, phase: 'ai' }, auth)))).toEqual({ status: 'none' });
    expect(t.ocr.reads).toBe(1);
    expect((await t.h.app.request('/jobs/v1/income-invoices/read', json({ invoiceId: id, phase: 'other' }, auth))).status).toBe(422);
    release();
    await t.dispatcher.idle();
  });
});

describe('the operator’s invoice_inbox grant (MUT-1294)', () => {
  const features = async (t: Harness, who: Person): Promise<string[]> => (await read(await t.h.app.request('/v1/me', { headers: who.auth }))).user.features;
  const grant = (t: Harness, who: Person) => t.h.store.features.grant({ userId: who.userId, feature: 'invoice_inbox', grantedBy: 'test', at: t.h.now(), audit: [] });
  const revoke = (t: Harness, who: Person) => t.h.store.features.revoke({ userId: who.userId, feature: 'invoice_inbox', at: t.h.now(), audit: [] });

  it('is a feature the operator can grant', () => {
    expect(isFeature('invoice_inbox')).toBe(true);
  });

  it('without INVOICE_INBOX_FOR_ALL, only a person holding the grant has the routes; a revoke closes them on the next request', async () => {
    const t = harness({ forAll: false });
    const { owner, on } = await owned(t.h);
    expect((await get(t, on, '/v1/income-invoices')).status).toBe(404);
    expect((await get(t, on, '/v1/income-invoices/counts')).status).toBe(404);
    await grant(t, owner);
    expect((await get(t, on, '/v1/income-invoices')).status).toBe(200);
    expect((await get(t, on, '/v1/income-invoices/counts')).status).toBe(200);
    await revoke(t, owner);
    expect((await get(t, on, '/v1/income-invoices')).status).toBe(404);
  });

  it('without INVOICE_INBOX_FOR_ALL, /v1/me names invoice_inbox only for a granted owner of a Business profile', async () => {
    const t = harness({ forAll: false });
    const { owner } = await owned(t.h);
    expect(await features(t, owner)).not.toContain('invoice_inbox');
    await grant(t, owner);
    expect(await features(t, owner)).toContain('invoice_inbox');
    const personalOnly = await person(t.h);
    await grant(t, personalOnly);
    expect(await features(t, personalOnly)).not.toContain('invoice_inbox');
  });

  it('with INVOICE_INBOX_FOR_ALL, every owner of a Business profile has it without a grant', async () => {
    const t = harness({ forAll: true });
    const { owner, on } = await owned(t.h);
    expect(await features(t, owner)).toContain('invoice_inbox');
    expect((await get(t, on, '/v1/income-invoices')).status).toBe(200);
  });

  describe('the operator’s invoice_inbox_off deny (MUT-1339)', () => {
    const deny = (t: Harness, who: Person) => t.h.store.features.grant({ userId: who.userId, feature: 'invoice_inbox_off', grantedBy: 'test', at: t.h.now(), audit: [] });
    const allow = (t: Harness, who: Person) => t.h.store.features.revoke({ userId: who.userId, feature: 'invoice_inbox_off', at: t.h.now(), audit: [] });

    it('is a feature the operator can set', () => {
      expect(isFeature('invoice_inbox_off')).toBe(true);
    });

    it('with INVOICE_INBOX_FOR_ALL, a denied person gets 404 and no invoice_inbox in /v1/me; removing the deny restores both; others are unaffected', async () => {
      const t = harness({ forAll: true });
      const { owner, on } = await owned(t.h);
      const other = await owned(t.h);
      await deny(t, owner);
      expect((await get(t, on, '/v1/income-invoices')).status).toBe(404);
      expect((await get(t, on, '/v1/income-invoices/counts')).status).toBe(404);
      const named = await features(t, owner);
      expect(named).not.toContain('invoice_inbox');
      expect(named).not.toContain('invoice_copies');
      expect(named).not.toContain('invoice_inbox_off');
      expect((await get(t, other.on, '/v1/income-invoices')).status).toBe(200);
      expect(await features(t, other.owner)).toContain('invoice_inbox');
      await allow(t, owner);
      expect((await get(t, on, '/v1/income-invoices')).status).toBe(200);
      expect(await features(t, owner)).toContain('invoice_inbox');
    });

    it('wins over the invoice_inbox grant too', async () => {
      const t = harness({ forAll: false });
      const { owner, on } = await owned(t.h);
      await grant(t, owner);
      await deny(t, owner);
      expect((await get(t, on, '/v1/income-invoices')).status).toBe(404);
      expect(await features(t, owner)).not.toContain('invoice_inbox');
    });

    it('keeps stored items: they are there again when the deny is removed', async () => {
      const t = harness({ forAll: true });
      const { owner, on } = await owned(t.h);
      const before = await read(await get(t, on, '/v1/income-invoices'));
      await deny(t, owner);
      await allow(t, owner);
      expect(await read(await get(t, on, '/v1/income-invoices'))).toEqual(before);
    });
  });

  it('a grant does nothing while INVOICE_INBOX is off', async () => {
    const t = harness({ inbox: false });
    const { owner, on } = await owned(t.h);
    await grant(t, owner);
    expect(await features(t, owner)).not.toContain('invoice_inbox');
    expect((await get(t, on, '/v1/income-invoices')).status).toBe(404);
  });
});

describe('/v1/me names the inbox (MUT-509)', () => {
  const features = async (t: Harness, who: Person): Promise<string[]> => (await read(await t.h.app.request('/v1/me', { headers: who.auth }))).user.features;

  it('names invoice_inbox for the owner or co-owner of a Business profile, while INVOICE_INBOX is on', async () => {
    const t = harness();
    const { owner, profileId } = await owned(t.h);
    expect(await features(t, owner)).toContain('invoice_inbox');
    const coOwner = await person(t.h);
    await t.h.store.memberships.grant(coOwner.userId, profileId, t.h.now());
    expect(await features(t, coOwner)).toContain('invoice_inbox');
  });

  it('not for a Personal profile alone, a member who is not an owner, or an accountant’s client books', async () => {
    const t = harness();
    const { owner, profileId } = await owned(t.h);
    expect(await features(t, await person(t.h))).not.toContain('invoice_inbox');
    const bookkeeper = await person(t.h);
    await t.h.store.memberships.grant(bookkeeper.userId, profileId, t.h.now());
    await reroleMember(t.h.store as MemoryLedgerStore, bookkeeper.userId, profileId, 'BOOKKEEPER');
    expect(await features(t, bookkeeper)).not.toContain('invoice_inbox');
    const accountant = await shared(t.h, owner, profileId);
    expect(await features(t, accountant)).not.toContain('invoice_inbox');
  });

  it('not while INVOICE_INBOX is off', async () => {
    const t = harness({ inbox: false });
    const { owner } = await owned(t.h);
    expect(await features(t, owner)).not.toContain('invoice_inbox');
  });
});
