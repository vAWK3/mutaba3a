import { describe, expect, it } from 'vitest';
import { markAllClean } from '../attachments/__tests__/scan-support.js';
import { MemoryAttachmentStorage } from '../attachments/storage.js';
import { MemoryLedgerStore } from '../repositories/memory.js';
import { ADMIN, businessOf, issuingHarness, json, person, read, type Loose } from './helpers/accountants.js';

/**
 * MUT-2400: phone apps already installed must keep reading the business papers replies they read today. This is the
 * golden copy of the list and links replies of a profile with no custom document types, written to match the code from
 * before custom types existed: the same keys, the same order, nothing added. Only ids, times and the link's token are
 * masked. (routes-business-paper-types.test.ts holds custom ones apart from `items`.)
 */
const FILE = { filename: 'nihul-sfarim.pdf', mimeType: 'application/pdf', sizeBytes: 2048 };

const masked = (body: unknown): string =>
  JSON.stringify(body)
    .replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/g, '<id>')
    .replace(/\/bp#[A-Za-z0-9_-]+/g, '/bp#<token>')
    .replace(/\d{4}-\d{2}-\d{2}T[0-9:.]+Z/g, '<time>');

const missing = (kind: string, expires: 'typical' | 'never', he: string, ar: string, en: string) => ({ kind, labels: { he, ar, en }, expires, state: 'missing', paper: null });

const ITEMS = [
  { kind: 'books_approval', labels: { he: 'אישור ניהול ספרים', ar: 'شهادة إدارة الدفاتر', en: 'Books management approval' }, expires: 'typical', state: 'ok', paper: { id: '<id>', issuedOn: null, expiresOn: '2027-03-31', savedAt: '<time>', endedAt: null, file: { name: 'nihul-sfarim.pdf', mimeType: 'application/pdf', sizeBytes: 2048, ready: true } } },
  missing('withholding_certificate', 'typical', 'אישור ניכוי מס במקור', 'شهادة اقتطاع الضريبة من المصدر', 'Withholding tax certificate'),
  missing('incorporation_certificate', 'never', 'תעודת התאגדות', 'شهادة تسجيل الشركة', 'Certificate of incorporation'),
  missing('owner_id', 'typical', 'תעודת זהות של הבעלים', 'هوية صاحب المصلحة', "Owner's ID"),
  missing('bank_account_approval', 'never', 'אישור ניהול חשבון בנק', 'تأكيد الحساب البنكي', 'Bank account confirmation'),
  missing('business_licence', 'typical', 'רישיון עסק', 'رخصة المصلحة', 'Business licence'),
];

describe('business papers replies an installed app reads (MUT-2400)', () => {
  it('are unchanged, byte for byte, for a profile with no custom document types', async () => {
    const storage = new MemoryAttachmentStorage();
    const h = issuingHarness({ store: new MemoryLedgerStore(), businessPapers: true, attachments: storage, attachmentUrlTtlSeconds: 600 });
    const owner = await person(h);
    expect((await h.app.request(`/admin/v1/users/${owner.userId}/features/invoicing`, { method: 'PUT', headers: ADMIN })).status).toBe(200);
    const on = owner.on(await businessOf(h, owner, 'Barmajiyat'));

    const started: Loose = await read(await h.app.request('/v1/business-papers/books_approval/upload', json(FILE, on)));
    storage.put(new URL(started.upload.url).pathname.replace(/^\/+/, '').replace(/^upload\//, ''), { sizeBytes: FILE.sizeBytes, contentType: FILE.mimeType }, new Uint8Array([1, 2, 3]));
    await h.app.request(`/v1/business-papers/files/${started.fileId}/complete`, { method: 'POST', headers: on });
    await markAllClean(h.store);
    expect((await h.app.request('/v1/business-papers/books_approval', json({ attachmentId: started.fileId, expiresOn: '2027-03-31' }, on, 'PUT'))).status).toBe(201);
    expect((await h.app.request('/v1/business-papers/books_approval/links', json({}, on))).status).toBe(201);

    const list = await read(await h.app.request('/v1/business-papers', { headers: on }));
    expect(masked(list)).toBe(JSON.stringify({ items: ITEMS }));
    const links = await read(await h.app.request('/v1/business-papers/links', { headers: on }));
    expect(masked(links)).toBe(JSON.stringify({ items: [{ id: '<id>', kind: 'books_approval', url: 'http://localhost/bp#<token>', expiresAt: '<time>', createdAt: '<time>', openCount: 0, lastOpenedAt: null }] }));
  });
});
