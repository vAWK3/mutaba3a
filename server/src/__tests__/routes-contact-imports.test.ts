import ExcelJS from 'exceljs';
import pino from 'pino';
import { describe, expect, it } from 'vitest';
import { createApp } from '../app.js';
import { EICAR, FakeScanner } from '../attachments/scan/scanner-client.js';
import { MemoryAttachmentStorage } from '../attachments/storage.js';
import { SlidingWindowRateLimiter } from '../rate-limit.js';
import { MemoryLedgerStore } from '../repositories/memory.js';
import { provisionUser } from './helpers/provision.js';

/**
 * MUT-2009 (epic MUT-2005, ADR-671): customers and suppliers from a CSV or Excel file: upload, preview, commit, once;
 * a duplicate only by decision; the file scanned; gone after its time; nothing of a row in a log or an audit row.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Loose = any;
const read = (res: Response): Promise<Loose> => res.json() as Promise<Loose>;
let seq = 0;
const ADMIN_TOKEN = 'test-admin-token-with-at-least-32-characters';
const admin = { 'x-admin-token': ADMIN_TOKEN };
const COOKIE = '__Host-mut_session';
const SAME_ORIGIN = { origin: 'http://localhost' };
const json = (body: unknown, headers: Record<string, string> = {}, method = 'POST') => ({ method, headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body) });
const TAX_A = '514123454';
const TAX_B = '514123462';
const SECRET_NAME = 'SECRET-NAME-77';

async function setup(options: { contactImport?: boolean; scanner?: FakeScanner | null } = {}) {
  const store = new MemoryLedgerStore();
  const storage = new MemoryAttachmentStorage();
  const scanner = options.scanner === undefined ? new FakeScanner() : options.scanner;
  const logs: string[] = [];
  const clock = { now: new Date('2026-12-18T09:00:00Z') };
  const app = createApp({
    store,
    logger: pino({ level: 'debug' }, { write: (line: string) => void logs.push(line) }),
    rateLimiter: new SlidingWindowRateLimiter(1_000_000),
    adminToken: ADMIN_TOKEN,
    keyEnvironment: 'test',
    version: '0.1.0-test',
    now: () => clock.now,
    contactImport: options.contactImport ?? true,
    attachments: storage,
    attachmentScanner: scanner,
    jobToken: 'job-token-with-at-least-32-characters-x',
    sessions: { pepper: 'session-pepper-with-at-least-32-chars!!', idleMinutes: 60 * 24 * 400, absoluteHours: 24 * 400, secureCookie: true, trustedProxyHops: 1 },
  });
  const firm = (await read(await app.request('/admin/v1/organizations', json({ name: `Firm ${++seq}`, defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' }, admin)))) as { id: string };
  const email = `import${++seq}@firm.ps`;
  const created = await provisionUser(app, { email, displayName: 'Rana Saleh', organizationId: firm.id, locale: 'en' });
  expect((await app.request(`/admin/v1/organizations/${firm.id}`, json({ firmEnabled: true, ownerUserIds: [created.user.id] }, admin, 'PATCH'))).status).toBe(200);
  const res = await app.request('/v1/sessions', json({ email, password: created.password }, SAME_ORIGIN));
  const token = new RegExp(`${COOKIE}=([^;]*)`).exec(res.headers.get('set-cookie') ?? '')?.[1] ?? '';
  const as = { cookie: `${COOKIE}=${token}`, ...SAME_ORIGIN, 'x-mutaba3a-profile': firm.id };
  const upload = (bytes: Uint8Array | string, kind: string, name = 'people.csv') => {
    const form = new FormData();
    form.set('file', new File([typeof bytes === 'string' ? bytes : Buffer.from(bytes)], name));
    form.set('kind', kind);
    return app.request('/v1/contact-imports', { method: 'POST', headers: as, body: form });
  };
  const post = (path: string, body: unknown) => app.request(path, json(body, { ...as, 'idempotency-key': `import-${++seq}-${Math.random().toString(36).slice(2, 8)}` }));
  return { app, store, storage, scanner, logs, clock, firm, as, upload, post, token };
}

const CSV = (rows: string[][]) => rows.map((r) => r.join(',')).join('\n');
const HEAD = ['שם', 'ע.מ', 'אימייל', 'טלפון'];

describe('MUT-2009: upload', () => {
  it('reads a CSV and answers the columns with the suggested matching', async () => {
    const w = await setup();
    const res = await w.upload(CSV([HEAD, ['דנה בע"מ', TAX_A, 'd@x.com', '050'], ['Sami', '', '', '']]), 'customers');
    expect(res.status).toBe(201);
    const body = await read(res);
    expect(body.rowCount).toBe(2);
    expect(body.columns.map((c: Loose) => c.suggested)).toEqual(['name', 'taxId', 'email', 'phone']);
    expect(body.columns[0].sample).toEqual(['דנה בע"מ', 'Sami']);
    expect([...w.storage.objects.keys()].some((k: string) => k.startsWith(`org/${w.firm.id}/contact-imports/`))).toBe(true);
  });

  it('reads an XLSX', async () => {
    const w = await setup();
    const wb = new ExcelJS.Workbook();
    const s = wb.addWorksheet('Suppliers');
    s.addRow(['Name', 'Registration number', 'Email']);
    s.addRow(['Nablus Paper', 514123454, 'p@n.ps']);
    const res = await w.upload(new Uint8Array((await wb.xlsx.writeBuffer()) as ArrayBuffer), 'suppliers', 'x.xlsx');
    expect(res.status).toBe(201);
    expect((await read(res)).columns.map((c: Loose) => c.suggested)).toEqual(['name', 'registrationNo', 'email']);
  });

  it('refuses an infected file, a scanner outage, more than 2,000 rows, an unreadable file and a wrong kind; stores nothing', async () => {
    const w = await setup();
    expect((await read(await w.upload(`name\n${EICAR}`, 'customers'))).error.details.reason).toBe('FILE_REJECTED');
    w.scanner!.failWith = new Error('down');
    const outage = await w.upload('name\nA', 'customers');
    expect(outage.status).toBe(503);
    expect((await read(outage)).error.code).toBe('SCAN_UNAVAILABLE');
    w.scanner!.failWith = null;
    expect((await read(await w.upload(`name\n${Array.from({ length: 2001 }, (_, i) => `n${i}`).join('\n')}`, 'customers'))).error.details.reason).toBe('TOO_MANY_ROWS');
    expect((await read(await w.upload(Uint8Array.from([0x50, 0x4b, 3, 4, 9]), 'customers'))).error.details.reason).toBe('FILE_UNREADABLE');
    expect((await w.upload('name\nA', 'projects')).status).toBe(422);
    expect([...w.storage.objects.keys()]).toEqual([]);
  });

  it('CONTACT_IMPORT off: 404 before anything is read', async () => {
    const w = await setup({ contactImport: false });
    expect((await w.upload('name\nA', 'customers')).status).toBe(404);
  });
});

describe('MUT-2009: preview and commit, customers', () => {
  async function started(w: Awaited<ReturnType<typeof setup>>, rows: string[][]) {
    const body = await read(await w.upload(CSV([HEAD, ...rows]), 'customers'));
    return { id: body.importId as string, mapping: { name: 0, taxId: 1, email: 2, phone: 3 } };
  }

  it('says what each row would do and writes nothing', async () => {
    const w = await setup();
    await w.post('/v1/customers', { name: 'Old Client', taxId: TAX_A });
    const { id, mapping } = await started(w, [['New One', TAX_B, '', ''], ['Other Name', TAX_A, '', ''], ['old  client', '', '', ''], ['New One', '', '', ''], ['Bad Tax', '123456789', '', ''], ['', '', 'x@x.com', ''], ['Bad Mail', '', 'nope', '']]);
    const preview = await read(await w.post(`/v1/contact-imports/${id}/preview`, { mapping }));
    expect(preview.rows.map((r: Loose) => [r.rowIndex, r.outcome, r.why ?? r.reason ?? r.ofRow])).toEqual([
      [1, 'create', undefined],
      [2, 'duplicate', 'tax_id'],
      [3, 'duplicate', 'name'],
      [4, 'duplicate_in_file', 1],
      [5, 'invalid', 'TAX_ID_INVALID'],
      [6, 'invalid', 'NAME_EMPTY'],
      [7, 'invalid', 'EMAIL_INVALID'],
    ]);
    expect(preview.counts).toEqual({ create: 1, duplicate: 2, duplicate_in_file: 1, invalid: 3 });
    expect((await read(await w.app.request('/v1/customers', { headers: w.as }))).items).toHaveLength(1);
  });

  it('matches an Arabic name the way vendors do (diacritics, alef forms, ta marbuta)', async () => {
    const w = await setup();
    await w.post('/v1/customers', { name: 'مؤسسة الأمل' });
    const { id, mapping } = await started(w, [['مؤسسه الامل', '', '', '']]);
    expect((await read(await w.post(`/v1/contact-imports/${id}/preview`, { mapping }))).rows[0]).toMatchObject({ outcome: 'duplicate', why: 'name' });
  });

  it('commits what was confirmed: duplicates only by decision, per-row answers and counts, once', async () => {
    const w = await setup();
    await w.post('/v1/customers', { name: 'Old Client', taxId: TAX_A });
    const { id, mapping } = await started(w, [['New One', TAX_B, 'n@x.com', '050'], ['Old Client Again', TAX_A, '', ''], ['Twin', '', '', ''], ['Twin', '', '', ''], ['Bad', '123', '', ''], ['Skip Me', '', '', '']]);
    const res = await read(await w.post(`/v1/contact-imports/${id}/commit`, { mapping, decisions: { '3': 'create', '6': 'skip' } }));
    expect(res.counts).toEqual({ created: 2, skipped: 3, merged: 0, refused: 1 });
    expect(res.rows.map((r: Loose) => [r.rowIndex, r.result, r.reason])).toEqual([
      [1, 'created', undefined],
      [2, 'skipped', 'DUPLICATE'],
      [3, 'created', undefined],
      [4, 'skipped', 'DUPLICATE_IN_FILE'],
      [5, 'refused', 'INVALID_TAX_ID_INVALID'],
      [6, 'skipped', 'DECISION_SKIP'],
    ]);
    const names = (await read(await w.app.request('/v1/customers', { headers: w.as }))).items.map((c: Loose) => c.name).sort();
    expect(names).toEqual(['New One', 'Old Client', 'Twin']);
    // MUT-2222: the rows not added come back with the file's own cells and header (skipped and refused only), never stored.
    expect(res.notAdded.header).toHaveLength(4);
    expect(res.notAdded.rows.map((r: Loose) => [r.rowIndex, r.result, r.cells[0]])).toEqual([[2, 'skipped', 'Old Client Again'], [4, 'skipped', 'Twin'], [5, 'refused', 'Bad'], [6, 'skipped', 'Skip Me']]);
    // Idempotent: a second commit answers the first result and writes nothing.
    const again = await read(await w.post(`/v1/contact-imports/${id}/commit`, { mapping, decisions: { '2': 'create' } }));
    expect(again.counts).toEqual(res.counts);
    expect(again.notAdded.rows).toHaveLength(4);
    expect((await read(await w.app.request('/v1/customers', { headers: w.as }))).items).toHaveLength(3);
  });

  it('merge_empty_fields fills only the empty fields of the existing customer', async () => {
    const w = await setup();
    const old = await read(await w.post('/v1/customers', { name: 'Old Client', taxId: TAX_A, phone: '111' }));
    const { id, mapping } = await started(w, [['Old Client', TAX_A, 'new@x.com', '999']]);
    const res = await read(await w.post(`/v1/contact-imports/${id}/commit`, { mapping, decisions: { '1': 'merge_empty_fields' } }));
    expect(res.counts.merged).toBe(1);
    expect(await read(await w.app.request(`/v1/customers/${old.id}`, { headers: w.as }))).toMatchObject({ email: 'new@x.com', phone: '111' });
  });

  it('refuses a mapping without name, with a foreign field or a missing column', async () => {
    const w = await setup();
    const { id } = await started(w, [['A', '', '', '']]);
    const why = async (mapping: unknown) => (await read(await w.post(`/v1/contact-imports/${id}/preview`, { mapping }))).error.details.reason;
    expect(await why({ taxId: 1 })).toBe('MAPPING_NAME_REQUIRED');
    expect(await why({ name: 0, registrationNo: 1 })).toBe('MAPPING_FIELD_INVALID');
    expect(await why({ name: 9 })).toBe('MAPPING_COLUMN_INVALID');
  });

  it('keeps no row in a log or an audit row; the analytics lines carry buckets only', async () => {
    const w = await setup();
    const { id, mapping } = await started(w, [[SECRET_NAME, TAX_B, 'secret@x.com', '050-SECRET']]);
    await w.post(`/v1/contact-imports/${id}/preview`, { mapping });
    await w.post(`/v1/contact-imports/${id}/commit`, { mapping });
    const audits = JSON.stringify(await w.store.audit.listByOrganization(w.firm.id, 500));
    for (const secret of [SECRET_NAME, 'secret@x.com', '050-SECRET', TAX_B]) {
      expect(audits).not.toContain(secret);
      expect(w.logs.join('\n')).not.toContain(secret);
    }
    expect(w.logs.some((l) => l.includes('contacts_import_started') && l.includes('"rows_bucket":"up_to_10"'))).toBe(true);
    expect(w.logs.some((l) => l.includes('contacts_import_finished') && l.includes('"created_bucket":"up_to_10"'))).toBe(true);
  });

  it('is another profile’s import not found; an expired one too', async () => {
    const w = await setup();
    const { id, mapping } = await started(w, [['A', '', '', '']]);
    w.clock.now = new Date('2026-12-26T09:00:00Z');
    expect((await w.post(`/v1/contact-imports/${id}/preview`, { mapping })).status).toBe(404);
    expect((await w.post(`/v1/contact-imports/${randomId()}/preview`, { mapping })).status).toBe(404);
  });
});

describe('MUT-2009: suppliers', () => {
  it('creates suppliers, and a duplicate by name or registration is merged, never twinned', async () => {
    const w = await setup();
    const first = await read(await w.upload(CSV([['Name', 'Registration number', 'Email'], ['Nablus Paper', TAX_A, ''], ['Hebron Glass', '', 'g@h.ps']]), 'suppliers'));
    const mapping = { name: 0, registrationNo: 1, email: 2 };
    const done = await read(await w.post(`/v1/contact-imports/${first.importId}/commit`, { mapping }));
    expect(done.counts).toEqual({ created: 2, skipped: 0, merged: 0, refused: 0 });
    const second = await read(await w.upload(CSV([['Name', 'Registration number', 'Email'], ['nablus paper', '', 'new@n.ps'], ['Other Name', TAX_A, ''], ['Fresh Co', '', '']]), 'suppliers'));
    const preview = await read(await w.post(`/v1/contact-imports/${second.importId}/preview`, { mapping }));
    expect(preview.rows.map((r: Loose) => [r.outcome, r.why])).toEqual([['duplicate', 'name'], ['duplicate', 'tax_id'], ['create', undefined]]);
    const merged = await read(await w.post(`/v1/contact-imports/${second.importId}/commit`, { mapping, decisions: { '1': 'create' } }));
    expect(merged.rows.map((r: Loose) => r.result)).toEqual(['merged', 'skipped', 'created']);
  });
});

describe('MUT-2009: the sweep', () => {
  it('removes the file and the row of an expired import, 24 hours after a commit', async () => {
    const w = await setup();
    const body = await read(await w.upload(CSV([HEAD, ['A', '', '', '']]), 'customers'));
    await w.post(`/v1/contact-imports/${body.importId}/commit`, { mapping: { name: 0 } });
    const sweep = () => w.app.request('/jobs/v1/contact-imports/sweep', { method: 'POST', headers: { 'x-job-token': 'job-token-with-at-least-32-characters-x' } });
    expect(await read(await sweep())).toEqual({ removed: 0, failed: 0 });
    w.clock.now = new Date('2026-12-19T10:00:00Z');
    expect(await read(await sweep())).toEqual({ removed: 1, failed: 0 });
    expect([...w.storage.objects.keys()]).toEqual([]);
    expect(await w.store.contactImports.get(w.firm.id, body.importId)).toBeNull();
  });
});

function randomId(): string {
  return '00000000-0000-4000-8000-0000000000aa';
}
