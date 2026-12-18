import { describe, expect, it } from 'vitest';
import { markAllClean } from '../attachments/__tests__/scan-support.js';
import { MemoryAttachmentStorage } from '../attachments/storage.js';
import { dueReminder, paperState } from '../business-papers/papers.js';
import { MemoryLedgerStore } from '../repositories/memory.js';
import { ADMIN, businessOf, issuingHarness, JOB, json, person, read, SAME_ORIGIN, shared, type AccountantHarness } from './helpers/accountants.js';

/**
 * MUT-2012 (ADR-656): business papers over the routes, on the memory store, behind BUSINESS_PAPERS: upload, save,
 * replace with history, dates and states, remove and undo, share by an expiring link that keeps the version shared,
 * the cap, revoke, the reminders sweep, roles and the flag.
 */
const FILE = { filename: 'nihul-sfarim.pdf', mimeType: 'application/pdf', sizeBytes: 2048 };
const keyOf = (url: string) => new URL(url).pathname.replace(/^\/+/, '').replace(/^upload\//, '');

function harness(on = true) {
  const storage = new MemoryAttachmentStorage();
  const h = issuingHarness({ store: new MemoryLedgerStore(), businessPapers: on, attachments: storage, attachmentUrlTtlSeconds: 600 });
  return { h, storage };
}

async function world(h: AccountantHarness, storage: MemoryAttachmentStorage) {
  const owner = await person(h);
  expect((await h.app.request(`/admin/v1/users/${owner.userId}/features/invoicing`, { method: 'PUT', headers: ADMIN })).status).toBe(200);
  const profileId = await businessOf(h, owner, 'Barmajiyat');
  const on = owner.on(profileId);
  /** Upload, complete, scan clean; answers the file id. */
  const upload = async (kind = 'books_approval', clean = true) => {
    const started = await read(await h.app.request(`/v1/business-papers/${kind}/upload`, json(FILE, on)));
    storage.put(keyOf(started.upload.url), { sizeBytes: FILE.sizeBytes, contentType: FILE.mimeType }, new Uint8Array([1, 2, 3]));
    expect((await h.app.request(`/v1/business-papers/files/${started.fileId}/complete`, { method: 'POST', headers: on })).status).toBe(200);
    if (clean) await markAllClean(h.store);
    return started.fileId as string;
  };
  const put = async (kind: string, body: Record<string, unknown>) => h.app.request(`/v1/business-papers/${kind}`, json(body, on, 'PUT'));
  const list = async () => (await read(await h.app.request('/v1/business-papers', { headers: on }))).items as Array<{ kind: string; state: string; paper: { id: string; expiresOn: string | null; file: { ready: boolean } | null } | null }>;
  const share = async (kind: string, body: Record<string, unknown> = {}) => h.app.request(`/v1/business-papers/${kind}/links`, json(body, on));
  return { owner, profileId, on, upload, put, list, share };
}

const view = (h: AccountantHarness, url: string) => h.app.request('/v1/business-paper-links/view', json({ token: url.split('#')[1] }, SAME_ORIGIN));

describe('business papers (MUT-2012)', () => {
  it('lists every kind of the pack, saves a file with an expiry, and states it in the profile\'s day', async () => {
    const { h, storage } = harness();
    const w = await world(h, storage);
    expect((await w.list()).map((r) => [r.kind, r.state])).toEqual([
      ['books_approval', 'missing'],
      ['withholding_certificate', 'missing'],
      ['incorporation_certificate', 'missing'],
      ['owner_id', 'missing'],
      ['bank_account_approval', 'missing'],
      ['business_licence', 'missing'],
    ]);
    const fileId = await w.upload();
    const saved = await w.put('books_approval', { attachmentId: fileId, issuedOn: '2026-04-01', expiresOn: '2026-11-30' });
    expect(saved.status).toBe(201);
    const row = (await w.list())[0]!;
    expect(row).toMatchObject({ state: 'expiring', paper: { expiresOn: '2026-11-30', file: { ready: true } } });
    expect((await read(await w.put('owner_id', { attachmentId: fileId }))).error.details.reason).toBe('FILE_NOT_FOUND');
    expect((await read(await w.put('owner_id', { attachmentId: await w.upload('owner_id'), issuedOn: '2026-05-01', expiresOn: '2026-04-01' }))).error.details.reason).toBe('EXPIRES_BEFORE_ISSUED');
  });

  it('replacing keeps the old one as history; remove and undo', async () => {
    const { h, storage } = harness();
    const w = await world(h, storage);
    expect((await w.put('books_approval', { attachmentId: await w.upload() })).status).toBe(201);
    expect((await w.put('books_approval', { attachmentId: await w.upload() })).status).toBe(200);
    const history = await read(await h.app.request('/v1/business-papers/books_approval/history', { headers: w.on }));
    expect(history.items).toHaveLength(1);
    expect((await h.app.request('/v1/business-papers/books_approval', { method: 'DELETE', headers: w.on })).status).toBe(200);
    expect((await w.list())[0]!.state).toBe('missing');
    expect((await h.app.request('/v1/business-papers/books_approval/restore', { method: 'POST', headers: w.on })).status).toBe(200);
    expect((await w.list())[0]!.state).toBe('ok');
  });

  it('shares by a link that keeps the version shared after a replacement; 7 days by default; revocable; at most 10', async () => {
    const { h, storage } = harness();
    const w = await world(h, storage);
    await w.put('withholding_certificate', { attachmentId: await w.upload('withholding_certificate'), expiresOn: '2027-03-31' });
    const made = await w.share('withholding_certificate');
    expect(made.status).toBe(201);
    const link = await read(made);
    expect(link.url).toMatch(/^http:\/\/localhost\/bp#[A-Za-z0-9_-]{22}$/);
    expect(new Date(link.expiresAt).getTime() - h.now().getTime()).toBe(7 * 86_400_000);
    const shown = await read(await view(h, link.url));
    expect(shown).toMatchObject({ kind: 'withholding_certificate', labels: { he: 'אישור ניכוי מס במקור' }, fileName: FILE.filename });
    expect(shown.download.url).toBeTruthy();
    const firstVersion = (await w.list())[1]!.paper!.id;
    await w.put('withholding_certificate', { attachmentId: await w.upload('withholding_certificate') });
    expect((await w.list())[1]!.paper!.id).not.toBe(firstVersion);
    expect((await view(h, link.url)).status).toBe(200);
    expect((await h.app.request(`/v1/business-paper-links/${link.id}`, { method: 'DELETE', headers: w.on })).status).toBe(200);
    expect((await view(h, link.url)).status).toBe(404);
    for (let i = 0; i < 10; i++) expect((await w.share('withholding_certificate', { expiresInDays: 1 })).status).toBe(201);
    expect((await read(await w.share('withholding_certificate'))).error.details.reason).toBe('LINK_CAP');
    expect((await read(await h.app.request('/v1/business-papers/links', { headers: w.on }))).items).toHaveLength(10);
    h.setNow(new Date(h.now().getTime() + 2 * 86_400_000));
    expect((await read(await h.app.request('/v1/business-papers/links', { headers: w.on }))).items).toHaveLength(0);
  });

  it('refuses to share a file not yet scanned clean, and another origin', async () => {
    const { h, storage } = harness();
    const w = await world(h, storage);
    await w.put('owner_id', { attachmentId: await w.upload('owner_id', false) });
    expect((await read(await w.share('owner_id'))).error.details.reason).toBe('FILE_NOT_READY');
    await markAllClean(h.store);
    const link = await read(await w.share('owner_id'));
    expect((await h.app.request('/v1/business-paper-links/view', json({ token: link.url.split('#')[1] }, { origin: 'https://evil.example' }))).status).toBe(403);
  });

  it('the sweep reminds each owner once per threshold, then removes versions older than 30 days', async () => {
    const { h, storage } = harness();
    const w = await world(h, storage);
    await w.put('business_licence', { attachmentId: await w.upload('business_licence'), expiresOn: '2026-12-01' });
    const sweep = async () => read(await h.app.request('/jobs/v1/business-papers/sweep', { method: 'POST', headers: JOB }));
    expect((await sweep()).reminded).toBe(1);
    expect((await sweep()).reminded).toBe(0);
    h.setNow(new Date('2026-11-25T09:00:00Z'));
    expect((await sweep()).reminded).toBe(1);
    h.setNow(new Date('2026-12-02T09:00:00Z'));
    expect((await sweep()).reminded).toBe(1);
    const bell = (await h.store.notifications.recentOf(w.owner.userId, new Date(0), 50)).filter((r) => r.kind === 'business_paper_expiring');
    expect(bell).toHaveLength(3);
    await w.put('business_licence', { attachmentId: await w.upload('business_licence') });
    h.setNow(new Date('2027-01-05T09:00:00Z'));
    expect((await sweep()).purgedFiles).toBe(1);
    expect((await read(await h.app.request('/v1/business-papers/business_licence/history', { headers: w.on }))).items).toHaveLength(0);
  });

  it('an accountant reads and opens the file but never shares or removes', async () => {
    const { h, storage } = harness();
    const w = await world(h, storage);
    await w.put('books_approval', { attachmentId: await w.upload() });
    const accountant = await shared(h, w.owner, w.profileId);
    const as = accountant.on(w.profileId);
    expect((await h.app.request('/v1/business-papers', { headers: as })).status).toBe(200);
    expect((await h.app.request('/v1/business-papers/books_approval/file', { headers: as })).status).toBe(200);
    expect((await h.app.request('/v1/business-papers/books_approval/links', json({}, as))).status).toBe(403);
    expect((await h.app.request('/v1/business-papers/books_approval', { method: 'DELETE', headers: as })).status).toBe(403);
  });

  it('is 404 while BUSINESS_PAPERS is off, and /v1/me names business_papers only when on', async () => {
    const off = harness(false);
    const w = await world(off.h, off.storage);
    expect((await off.h.app.request('/v1/business-papers', { headers: w.on })).status).toBe(404);
    // Epic MUT-2005: the sweep runs with the flag off (a grant may hold papers) and reminds nobody without one.
    expect(await read(await off.h.app.request('/jobs/v1/business-papers/sweep', { method: 'POST', headers: JOB }))).toMatchObject({ reminded: 0 });
    expect((await read(await off.h.app.request('/v1/me', { headers: w.owner.auth }))).user.features).not.toContain('business_papers');
    const on = harness(true);
    const w2 = await world(on.h, on.storage);
    expect((await read(await on.h.app.request('/v1/me', { headers: w2.owner.auth }))).user.features).toContain('business_papers');
  });
});

describe('the rules (pure)', () => {
  it('states and reminders by day', () => {
    expect(paperState(null, '2026-11-06')).toBe('missing');
    expect(paperState({ expiresOn: null }, '2026-11-06')).toBe('ok');
    expect(paperState({ expiresOn: '2026-12-06' }, '2026-11-06')).toBe('expiring');
    expect(paperState({ expiresOn: '2026-11-05' }, '2026-11-06')).toBe('expired');
    expect(dueReminder('2026-12-31', null, '2026-11-06')).toBeNull();
    expect(dueReminder('2026-12-06', null, '2026-11-06')).toBe(30);
    expect(dueReminder('2026-12-06', 30, '2026-11-06')).toBeNull();
    expect(dueReminder('2026-11-10', 30, '2026-11-06')).toBe(7);
    expect(dueReminder('2026-11-10', null, '2026-11-11')).toBe(0);
    expect(dueReminder('2026-11-10', 0, '2026-11-12')).toBeNull();
  });
});
