import pino from 'pino';
import { describe, expect, it } from 'vitest';
import { createMailer } from '../email/mailer.js';
import { MemoryMailTransport } from '../email/transports/memory.js';
import { inspectPdf, pageText } from '../issuing/pdf/__tests__/pdf-inspection.js';
import { MemoryLedgerStore } from '../repositories/memory.js';
import { ADMIN, businessOf, idem, issuingHarness, json, person, read, shared, T0, type AccountantHarness, type Person } from './helpers/accountants.js';

/**
 * MUT-1599 (epic MUT-1586): internal notes on issued documents over the routes. Everyone who opens the document reads and
 * adds them (an accountant with a read or write grant included); only the author edits, deletes and restores their own
 * (Basel, 2026-12-13, A). Notes never reach the customer: not the PDF (original, copy, view copy, draft), not a send.
 */
const ISSUER = { legalName: 'Barmajiyat Ltd.', vatId: '123456782', dealerType: 'COMPANY', city: 'Nazareth', address: 'Main St 1', phone: '0501234567', email: 'billing@barmajiyat.example.com' };
const CONSENT = { method: 'ELECTRONIC', wordingVersion: 'v1', source: 'portal' };
const SECRET = 'ZQXinternalnote';

const harness = () => issuingHarness();

async function world(h: AccountantHarness) {
  const owner = await person(h, { displayName: 'Samer Haddad' });
  expect((await h.app.request(`/admin/v1/users/${owner.userId}/features/invoicing`, { method: 'PUT', headers: ADMIN })).status).toBe(200);
  const profileId = await businessOf(h, owner, 'Barmajiyat');
  const on = owner.on(profileId);
  expect((await h.app.request('/v1/issuer', json(ISSUER, on, 'PUT'))).status).toBe(200);
  expect((await h.app.request('/v1/issuing/numbering', json({ alreadyIssuing: false }, on, 'PUT'))).status).toBe(200);
  const customer = await read(await h.app.request('/v1/customers', json({ name: 'Acme Digital Ltd.' }, { ...on, ...idem() })));
  const body = { docType: 'TAX_INVOICE', documentDate: '2026-11-05', currency: 'ILS', language: 'en', customerId: customer.id, lines: [{ description: 'Development', kind: 'SERVICE', quantity: '1', unitPrice: '1000.00' }] };
  const doc = await read(await h.app.request('/v1/issued-documents', json(body, { ...on, ...idem() })));
  return { owner, profileId, on, doc, body };
}

const notesPath = (docId: string) => `/v1/issued-documents/${docId}/notes`;
const add = (h: AccountantHarness, headers: Record<string, string>, docId: string, body: string, key = idem()) => h.app.request(notesPath(docId), json({ body }, { ...headers, ...key }));
const list = async (h: AccountantHarness, headers: Record<string, string>, docId: string) => (await read(await h.app.request(notesPath(docId), { headers }))).items as Array<{ id: string; body: string; mine: boolean; author: { id: string; name: string } | null; editedAt: string | null }>;
const edit = (h: AccountantHarness, headers: Record<string, string>, docId: string, noteId: string, body: string) => h.app.request(`${notesPath(docId)}/${noteId}`, json({ body }, headers, 'PATCH'));
const remove = (h: AccountantHarness, headers: Record<string, string>, docId: string, noteId: string) => h.app.request(`${notesPath(docId)}/${noteId}`, { method: 'DELETE', headers });
const restore = (h: AccountantHarness, headers: Record<string, string>, docId: string, noteId: string) => h.app.request(`${notesPath(docId)}/${noteId}/restore`, { method: 'POST', headers });
const code = async (res: Response) => (await read(res)).error?.code;

describe('internal notes over the routes (MUT-1599)', () => {
  it('the owner adds, reads, edits, deletes and restores a note, oldest first, with author and mine', async () => {
    const h = harness();
    const w = await world(h);
    const first = await add(h, w.on, w.doc.id, '  Called the client;\nhe pays Sunday.  ');
    expect(first.status).toBe(201);
    const note = await read(first);
    expect(note).toMatchObject({ body: 'Called the client;\nhe pays Sunday.', author: { id: w.owner.userId, name: 'Samer Haddad' }, mine: true, editedAt: null });
    h.setNow(new Date(T0.getTime() + 60_000));
    const second = await read(await add(h, w.on, w.doc.id, 'Second'));
    expect((await list(h, w.on, w.doc.id)).map((n) => n.id)).toEqual([note.id, second.id]);

    const edited = await edit(h, w.on, w.doc.id, note.id, 'Paid by cheque');
    expect(edited.status).toBe(200);
    expect(await read(edited)).toMatchObject({ body: 'Paid by cheque', editedAt: expect.any(String) });

    expect((await remove(h, w.on, w.doc.id, note.id)).status).toBe(204);
    expect((await list(h, w.on, w.doc.id)).map((n) => n.id)).toEqual([second.id]);
    expect((await edit(h, w.on, w.doc.id, note.id, 'x')).status).toBe(404);
    expect((await remove(h, w.on, w.doc.id, note.id)).status).toBe(404);
    const back = await restore(h, w.on, w.doc.id, note.id);
    expect(back.status).toBe(200);
    expect(await read(back)).toMatchObject({ id: note.id, body: 'Paid by cheque' });
    expect((await list(h, w.on, w.doc.id)).map((n) => n.id)).toEqual([note.id, second.id]);
    // Restoring a live note is a 404: nothing to undo.
    expect((await restore(h, w.on, w.doc.id, note.id)).status).toBe(404);
  });

  it('the same Idempotency-Key returns the same note; the body is 1-2000 characters after trimming', async () => {
    const h = harness();
    const w = await world(h);
    const key = idem();
    const a = await read(await add(h, w.on, w.doc.id, 'Once', key));
    const b = await add(h, w.on, w.doc.id, 'Once', key);
    expect(b.status).toBe(201);
    expect((await read(b)).id).toBe(a.id);
    expect(await list(h, w.on, w.doc.id)).toHaveLength(1);
    for (const body of ['   ', 'x'.repeat(2001)]) {
      const res = await add(h, w.on, w.doc.id, body);
      expect(res.status).toBe(422);
      expect((await read(res)).error.details).toMatchObject({ reason: 'NOTE_BODY_LENGTH', field: 'body' });
    }
    expect((await add(h, w.on, w.doc.id, 'x'.repeat(2000))).status).toBe(201);
    expect((await h.app.request(notesPath(w.doc.id), json({ body: 'no key' }, w.on))).status).toBe(422);
  });

  it('a document not on the profile is 404, and a note of another document is 404 on this one', async () => {
    const h = harness();
    const w = await world(h);
    const other = await read(await h.app.request('/v1/issued-documents', json(w.body, { ...w.on, ...idem() })));
    const note = await read(await add(h, w.on, other.id, 'On the other one'));
    const missing = '00000000-0000-4000-8000-000000000000';
    expect((await h.app.request(notesPath(missing), { headers: w.on })).status).toBe(404);
    expect((await add(h, w.on, missing, 'x')).status).toBe(404);
    expect((await edit(h, w.on, w.doc.id, note.id, 'x')).status).toBe(404);
    expect((await remove(h, w.on, w.doc.id, note.id)).status).toBe(404);
  });

  it('writes audit rows with ids only, never the note', async () => {
    const h = harness();
    const w = await world(h);
    const note = await read(await add(h, w.on, w.doc.id, SECRET));
    await edit(h, w.on, w.doc.id, note.id, `${SECRET} 2`);
    await remove(h, w.on, w.doc.id, note.id);
    await restore(h, w.on, w.doc.id, note.id);
    const rows = (await h.store.audit.listByOrganization(w.profileId, 500)).filter((e) => e.entityType === 'issued_document_note');
    expect(rows.map((e) => e.action).reverse()).toEqual(['issued_document.note_added', 'issued_document.note_edited', 'issued_document.note_deleted', 'issued_document.note_restored']);
    for (const row of rows) expect(row).toMatchObject({ entityId: note.id, actorId: w.owner.userId, metadata: { documentId: w.doc.id } });
    expect(JSON.stringify(rows)).not.toContain(SECRET);
  });
});

describe('accountants and notes (MUT-1599 AC5, Basel 2026-12-13 A)', () => {
  it('an accountant with a read grant reads the owner’s notes, adds and changes their own, and is refused the owner’s', async () => {
    const h = harness();
    const w = await world(h);
    const ownerNote = await read(await add(h, w.on, w.doc.id, 'Owner’s note'));
    const acc = await shared(h, w.owner, w.profileId);
    const as = acc.on(w.profileId);
    const seen = await list(h, as, w.doc.id);
    expect(seen).toEqual([expect.objectContaining({ id: ownerNote.id, mine: false, author: { id: w.owner.userId, name: 'Samer Haddad' } })]);

    const added = await add(h, as, w.doc.id, 'VAT number missing on the paper');
    expect(added.status).toBe(201);
    const theirs = await read(added);
    expect(theirs).toMatchObject({ mine: true, author: { id: acc.userId, name: 'Hadi Accountant' } });
    expect((await edit(h, as, w.doc.id, theirs.id, 'VAT number added')).status).toBe(200);
    expect((await remove(h, as, w.doc.id, theirs.id)).status).toBe(204);
    expect((await restore(h, as, w.doc.id, theirs.id)).status).toBe(200);

    for (const res of [await edit(h, as, w.doc.id, ownerNote.id, 'x'), await remove(h, as, w.doc.id, ownerNote.id)]) {
      expect(res.status).toBe(403);
      expect(await code(res)).toBe('NOT_NOTE_AUTHOR');
    }
    // And the other way: the owner never changes the accountant's note.
    const refused = await edit(h, w.on, w.doc.id, theirs.id, 'x');
    expect(refused.status).toBe(403);
    expect(await code(refused)).toBe('NOT_NOTE_AUTHOR');
    // The owner sees the accountant's note by name.
    expect((await list(h, w.on, w.doc.id)).find((n) => n.id === theirs.id)).toMatchObject({ mine: false, author: { name: 'Hadi Accountant' } });
    // Everything else on the document stays read-only for them.
    const cancel = await h.app.request(`/v1/issued-documents/${w.doc.id}/cancel`, json({}, { ...as, ...idem() }));
    expect(cancel.status).toBe(403);
  });

  it('an office with a writing grant adds notes too, and still issues nothing', async () => {
    const h = issuingHarness({ accountantWrite: true, accountantOffice: true });
    const w = await world(h);
    const acc = await shared(h, w.owner, w.profileId);
    expect((await h.app.request('/v1/accountant-office', json({ name: 'Dar Accounting', defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' }, acc.auth, 'PUT'))).status).toBe(200);
    const grant = ((await read(await h.app.request(`/v1/profiles/${w.profileId}/accountants`, { headers: w.owner.auth }))).items as Array<{ id: string }>)[0]!;
    expect((await h.app.request(`/v1/profiles/${w.profileId}/accountants/${grant.id}/write`, json({ canWrite: true }, w.owner.auth, 'PUT'))).status).toBe(200);
    const as = acc.on(w.profileId);
    const note = await add(h, as, w.doc.id, 'From the office');
    expect(note.status).toBe(201);
    expect((await edit(h, as, w.doc.id, (await read(note)).id, 'Edited by the office')).status).toBe(200);
    expect((await h.app.request('/v1/issued-documents', json(w.body, { ...as, ...idem() }))).status).toBe(403);
  });

  it('an accountant whose access ended reads and writes nothing', async () => {
    const h = harness();
    const w = await world(h);
    const acc: Person = await shared(h, w.owner, w.profileId);
    const grant = ((await read(await h.app.request(`/v1/profiles/${w.profileId}/accountants`, { headers: w.owner.auth }))).items as Array<{ id: string }>)[0]!;
    expect((await h.app.request(`/v1/profiles/${w.profileId}/accountants/${grant.id}`, { method: 'DELETE', headers: w.owner.auth })).status).toBeLessThan(300);
    const as = acc.on(w.profileId);
    expect((await h.app.request(notesPath(w.doc.id), { headers: as })).status).toBeGreaterThanOrEqual(403);
    expect((await add(h, as, w.doc.id, 'x')).status).toBeGreaterThanOrEqual(403);
  });
});

describe('notes never reach the customer (MUT-1599 AC4)', () => {
  const pdfText = async (res: Response) => {
    expect(res.status).toBe(200);
    const pdf = await inspectPdf(new Uint8Array(await res.arrayBuffer()));
    return pdf.pages.map(pageText).join('').replace(/\s+/g, '');
  };

  it('the original, a copy, the view copy, the draft preview and the document itself carry no note', async () => {
    const h = harness();
    const w = await world(h);
    expect((await add(h, w.on, w.doc.id, SECRET)).status).toBe(201);
    const produce = (channel: string) => h.app.request(`/v1/issued-documents/${w.doc.id}/pdf`, json({ channel }, { ...w.on, ...idem() }));
    const texts = [
      await pdfText(await produce('DOWNLOAD')),
      await pdfText(await produce('SHARE')),
      await pdfText(await h.app.request(`/v1/issued-documents/${w.doc.id}/pdf`, { headers: w.on })),
      await pdfText(await h.app.request('/v1/issued-documents/preview/pdf', json(w.body, w.on))),
    ];
    expect(texts[0]).toContain('Development');
    for (const text of texts) expect(text).not.toContain(SECRET);
    expect(JSON.stringify(await read(await h.app.request(`/v1/issued-documents/${w.doc.id}`, { headers: w.on })))).not.toContain(SECRET);
    expect(JSON.stringify(await read(await h.app.request('/v1/issued-documents', { headers: w.on })))).not.toContain(SECRET);
    expect(JSON.stringify(await read(await h.app.request(`/v1/issued-documents/${w.doc.id}/events`, { headers: w.on })))).not.toContain(SECRET);
  });

  it('an emailed document carries no note', async () => {
    const store = new MemoryLedgerStore();
    const transport = new MemoryMailTransport(() => T0);
    const mailer = createMailer({ transport, store, logger: pino({ level: 'silent' }), now: () => T0, fromAddress: 'no-reply@mail.example.test', replyTo: 'help@example.test', limits: { daily: 500, securityReserve: 50, perRecipient: 50 } });
    const h = issuingHarness({ store, mailer, documentSend: true });
    const w = await world(h);
    expect((await add(h, w.on, w.doc.id, SECRET)).status).toBe(201);
    const sent = await h.app.request(`/v1/issued-documents/${w.doc.id}/send`, json({ channel: 'EMAIL', to: 'dana@example.com', consent: CONSENT }, { ...w.on, ...idem() }));
    expect(sent.status).toBe(200);
    const outbox = transport.list({ to: 'dana@example.com' });
    expect(outbox.length).toBeGreaterThan(0);
    // The mail carries a link to the PDF (covered above), never the note.
    for (const mail of outbox) expect(JSON.stringify({ subject: mail.subject, text: mail.text, html: mail.html })).not.toContain(SECRET);
  });
});
