import { randomUUID } from 'node:crypto';
import type { AuditEventInput, IssuedDocumentNoteRecord, IssuedDocumentNoteRepository, NoteActor, NoteChangeResult } from './ports.js';

/** The audit action each note write appends (ids only, never the body). */
export type NoteAuditAction = 'issued_document.note_added' | 'issued_document.note_edited' | 'issued_document.note_deleted' | 'issued_document.note_restored';

/** The audit row a note write appends, the same on both stores. */
export function noteAuditEvent(organizationId: string, documentId: string, noteId: string, action: NoteAuditAction, actor: NoteActor): AuditEventInput {
  return { organizationId, actorType: 'USER', actorId: actor.userId, action, entityType: 'issued_document_note', entityId: noteId, metadata: { documentId }, requestId: actor.requestId };
}

/** MUT-1599: internal notes on issued documents, in memory (tests and the local server). */
export class MemoryDocumentNotes implements IssuedDocumentNoteRepository {
  private readonly rows = new Map<string, IssuedDocumentNoteRecord & { requestKey: string }>();

  constructor(private readonly appendAudit: (event: AuditEventInput) => Promise<unknown>) {}

  private static view(row: IssuedDocumentNoteRecord & { requestKey: string }): IssuedDocumentNoteRecord {
    return { id: row.id, organizationId: row.organizationId, documentId: row.documentId, body: row.body, createdByUserId: row.createdByUserId, createdAt: row.createdAt, editedAt: row.editedAt, deletedAt: row.deletedAt };
  }

  async list(organizationId: string, documentId: string): Promise<IssuedDocumentNoteRecord[]> {
    return [...this.rows.values()]
      .filter((n) => n.organizationId === organizationId && n.documentId === documentId && n.deletedAt === null)
      .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime() || a.id.localeCompare(b.id))
      .map(MemoryDocumentNotes.view);
  }

  async add(organizationId: string, documentId: string, note: { body: string; requestKey: string }, actor: NoteActor, at: Date): Promise<{ note: IssuedDocumentNoteRecord; created: boolean }> {
    const existing = [...this.rows.values()].find((n) => n.documentId === documentId && n.requestKey === note.requestKey);
    if (existing) return { note: MemoryDocumentNotes.view(existing), created: false };
    const row = { id: randomUUID(), organizationId, documentId, body: note.body, createdByUserId: actor.userId, requestKey: note.requestKey, createdAt: at, editedAt: null, deletedAt: null };
    this.rows.set(row.id, row);
    await this.appendAudit(noteAuditEvent(organizationId, documentId, row.id, 'issued_document.note_added', actor));
    return { note: MemoryDocumentNotes.view(row), created: true };
  }

  async edit(organizationId: string, documentId: string, noteId: string, body: string, actor: NoteActor, at: Date): Promise<NoteChangeResult> {
    return this.change(organizationId, documentId, noteId, actor, false, 'issued_document.note_edited', (row) => Object.assign(row, { body, editedAt: at }));
  }

  async remove(organizationId: string, documentId: string, noteId: string, actor: NoteActor, at: Date): Promise<NoteChangeResult> {
    return this.change(organizationId, documentId, noteId, actor, false, 'issued_document.note_deleted', (row) => Object.assign(row, { deletedAt: at }));
  }

  async restore(organizationId: string, documentId: string, noteId: string, actor: NoteActor): Promise<NoteChangeResult> {
    return this.change(organizationId, documentId, noteId, actor, true, 'issued_document.note_restored', (row) => Object.assign(row, { deletedAt: null }));
  }

  private async change(organizationId: string, documentId: string, noteId: string, actor: NoteActor, deleted: boolean, action: NoteAuditAction, apply: (row: IssuedDocumentNoteRecord) => void): Promise<NoteChangeResult> {
    const row = this.rows.get(noteId);
    if (!row || row.organizationId !== organizationId || row.documentId !== documentId || (row.deletedAt !== null) !== deleted) return { kind: 'not_found' };
    if (row.createdByUserId !== actor.userId) return { kind: 'not_author' };
    apply(row);
    await this.appendAudit(noteAuditEvent(organizationId, documentId, noteId, action, actor));
    return { kind: 'changed', note: MemoryDocumentNotes.view(row) };
  }

  /** The retention sweep: a document's notes go with it. Returns the rows removed. */
  dropDocument(documentId: string): number {
    let rows = 0;
    for (const [id, row] of this.rows) if (row.documentId === documentId) { this.rows.delete(id); rows++; }
    return rows;
  }

  /** The account-deletion purge: the notes stay, without their author (as Postgres anonymizes the plain id). */
  forgetPerson(userId: string): void {
    for (const row of this.rows.values()) if (row.createdByUserId === userId) row.createdByUserId = null;
  }
}
