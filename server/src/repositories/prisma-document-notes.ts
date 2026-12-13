import { Prisma, type IssuedDocumentNote, type PrismaClient } from '@prisma/client';
import { noteAuditEvent, type NoteAuditAction } from './memory-document-notes.js';
import type { IssuedDocumentNoteRecord, IssuedDocumentNoteRepository, NoteActor, NoteChangeResult } from './ports.js';

/** MUT-1599: internal notes on issued documents on Postgres (`issued_document_notes`). */
function toNote(row: IssuedDocumentNote): IssuedDocumentNoteRecord {
  return { id: row.id, organizationId: row.organizationId, documentId: row.documentId, body: row.body, createdByUserId: row.createdByUserId, createdAt: row.createdAt, editedAt: row.editedAt, deletedAt: row.deletedAt };
}

type Tx = Prisma.TransactionClient;

async function appendAudit(tx: Tx, organizationId: string, documentId: string, noteId: string, action: NoteAuditAction, actor: NoteActor): Promise<void> {
  const event = noteAuditEvent(organizationId, documentId, noteId, action, actor);
  await tx.auditEvent.create({ data: { ...event, metadata: event.metadata as Prisma.InputJsonValue } });
}

const isUniqueViolation = (err: unknown) => err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002';

export function prismaDocumentNotes(prisma: () => PrismaClient): IssuedDocumentNoteRepository {
  async function change(organizationId: string, documentId: string, noteId: string, actor: NoteActor, deleted: boolean, action: NoteAuditAction, data: Prisma.IssuedDocumentNoteUpdateInput): Promise<NoteChangeResult> {
    return prisma().$transaction(async (tx) => {
      const row = await tx.issuedDocumentNote.findFirst({ where: { id: noteId, organizationId, documentId, deletedAt: deleted ? { not: null } : null } });
      if (!row) return { kind: 'not_found' as const };
      if (row.createdByUserId !== actor.userId) return { kind: 'not_author' as const };
      const updated = await tx.issuedDocumentNote.update({ where: { id: noteId }, data });
      await appendAudit(tx, organizationId, documentId, noteId, action, actor);
      return { kind: 'changed' as const, note: toNote(updated) };
    });
  }

  return {
    async list(organizationId, documentId) {
      const rows = await prisma().issuedDocumentNote.findMany({ where: { organizationId, documentId, deletedAt: null }, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }] });
      return rows.map(toNote);
    },
    async add(organizationId, documentId, note, actor, at) {
      const existing = async () => {
        const row = await prisma().issuedDocumentNote.findUnique({ where: { documentId_requestKey: { documentId, requestKey: note.requestKey } } });
        return row ? { note: toNote(row), created: false } : null;
      };
      const before = await existing();
      if (before) return before;
      try {
        return await prisma().$transaction(async (tx) => {
          const row = await tx.issuedDocumentNote.create({ data: { organizationId, documentId, body: note.body, createdByUserId: actor.userId, requestKey: note.requestKey, createdAt: at } });
          await appendAudit(tx, organizationId, documentId, row.id, 'issued_document.note_added', actor);
          return { note: toNote(row), created: true };
        });
      } catch (err) {
        // A retry raced the first add: the first one's note is the answer.
        const raced = isUniqueViolation(err) ? await existing() : null;
        if (raced) return raced;
        throw err;
      }
    },
    edit: (organizationId, documentId, noteId, body, actor, at) => change(organizationId, documentId, noteId, actor, false, 'issued_document.note_edited', { body, editedAt: at }),
    remove: (organizationId, documentId, noteId, actor, at) => change(organizationId, documentId, noteId, actor, false, 'issued_document.note_deleted', { deletedAt: at }),
    restore: (organizationId, documentId, noteId, actor) => change(organizationId, documentId, noteId, actor, true, 'issued_document.note_restored', { deletedAt: null }),
  };
}
