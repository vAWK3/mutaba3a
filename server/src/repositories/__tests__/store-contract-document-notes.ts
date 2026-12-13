import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import type { LedgerStore } from '../ports.js';

/** MUT-1599 AC7: the notes port's contract, on the memory store and on Postgres (test:db). */
export function describeLedgerStoreDocumentNotesContract(name: string, makeStore: () => Promise<LedgerStore>): void {
  const at = (minute: number) => new Date(Date.UTC(2026, 11, 13, 9, minute));
  const ME = { userId: randomUUID(), requestId: null };
  const THEM = { userId: randomUUID(), requestId: null };

  async function world() {
    const store = await makeStore();
    const org = await store.organizations.create({ name: 'Notes', slug: `notes-${randomUUID().slice(0, 8)}`, defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' });
    return { notes: store.documentNotes, audit: store.audit, org: org.id, doc: randomUUID() };
  }

  describe(`${name} LedgerStore: documentNotes (MUT-1599)`, () => {
    it('adds once per request key and lists live notes oldest first', async () => {
      const { notes, org, doc } = await world();
      const b = await notes.add(org, doc, { body: 'second', requestKey: 'key-b-0001' }, ME, at(2));
      const a = await notes.add(org, doc, { body: 'first\nline two', requestKey: 'key-a-0001' }, THEM, at(1));
      expect(a.created).toBe(true);
      expect(await notes.add(org, doc, { body: 'again', requestKey: 'key-a-0001' }, THEM, at(3))).toEqual({ note: a.note, created: false });
      expect((await notes.list(org, doc)).map((n) => n.body)).toEqual(['first\nline two', 'second']);
      expect(b.note).toMatchObject({ organizationId: org, documentId: doc, createdByUserId: ME.userId, editedAt: null, deletedAt: null });
      expect(await notes.list(org, randomUUID())).toEqual([]);
    });

    it('keeps edit, delete and restore to the author, and each change to a live (or, for restore, a deleted) note', async () => {
      const { notes, org, doc } = await world();
      const a = await notes.add(org, doc, { body: 'theirs', requestKey: 'key-a-0002' }, THEM, at(1));
      const b = await notes.add(org, doc, { body: 'mine', requestKey: 'key-b-0002' }, ME, at(2));
      expect(await notes.edit(org, doc, a.note.id, 'x', ME, at(4))).toEqual({ kind: 'not_author' });
      expect(await notes.remove(org, doc, a.note.id, ME, at(4))).toEqual({ kind: 'not_author' });
      expect(await notes.edit(org, doc, b.note.id, 'mine, edited', ME, at(5))).toMatchObject({ kind: 'changed', note: { body: 'mine, edited', editedAt: at(5) } });
      expect(await notes.restore(org, doc, b.note.id, ME, at(6))).toEqual({ kind: 'not_found' });
      expect(await notes.remove(org, doc, b.note.id, ME, at(6))).toMatchObject({ kind: 'changed', note: { deletedAt: at(6) } });
      expect((await notes.list(org, doc)).map((n) => n.id)).toEqual([a.note.id]);
      expect(await notes.edit(org, doc, b.note.id, 'y', ME, at(7))).toEqual({ kind: 'not_found' });
      expect(await notes.restore(org, doc, b.note.id, THEM, at(7))).toEqual({ kind: 'not_author' });
      expect(await notes.restore(org, doc, b.note.id, ME, at(7))).toMatchObject({ kind: 'changed', note: { deletedAt: null, body: 'mine, edited' } });
      expect(await notes.edit(org, randomUUID(), b.note.id, 'z', ME, at(8))).toEqual({ kind: 'not_found' });
    });

    it('writes an audit row per change, ids only', async () => {
      const { notes, audit, org, doc } = await world();
      const n = await notes.add(org, doc, { body: 'SECRETBODY', requestKey: 'key-c-0003' }, ME, at(1));
      await notes.add(org, doc, { body: 'SECRETBODY', requestKey: 'key-c-0003' }, ME, at(2));
      await notes.remove(org, doc, n.note.id, ME, at(3));
      const rows = (await audit.listByOrganization(org, 50)).filter((e) => e.entityType === 'issued_document_note');
      expect(rows.map((e) => e.action).sort()).toEqual(['issued_document.note_added', 'issued_document.note_deleted']);
      for (const row of rows) expect(row).toMatchObject({ entityId: n.note.id, actorId: ME.userId, metadata: { documentId: doc } });
      expect(JSON.stringify(rows)).not.toContain('SECRETBODY');
    });
  });
}
