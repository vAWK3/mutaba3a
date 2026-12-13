import { createRoute, OpenAPIHono } from '@hono/zod-openapi';
import type { Context } from 'hono';
import { validationError } from '../agreements/compose.js';
import { requireScope, sessionAuth, type AppEnv } from '../auth/middleware.js';
import { ApiError } from '../errors.js';
import { actorNamesOf } from '../issuing/actor-names.js';
import type { IssuedDocumentNoteRecord, LedgerStore, NoteActor, NoteChangeResult } from '../repositories/ports.js';
import { IssuedDocumentIdParamSchema, IssuedDocumentNoteBodySchema, IssuedDocumentNoteParamSchema, IssuedDocumentNoteSchema, IssuedDocumentNotesSchema, NOTE_BODY_MAX } from '../schemas.js';
import { issuingProfileOf } from './issuing.js';
import { PERSON } from './security.js';
import { errorResponses, IdempotencyHeaderSchema, notFoundResponse, validationResponse } from './shared.js';

/**
 * MUT-1599 (epic MUT-1586): internal notes on an issued document. Everyone who opens the document (owner, members who
 * see documents, accountants with a read or write grant) reads and adds them; only the author edits, deletes or restores
 * their own (Basel, 2026-12-13, A). A person's session only: never an API key, a Malafat delegated token, a share link
 * or an agent. Notes are read here and nowhere else: no PDF, send, SMS, share, zip or file reads them (a source-scan
 * test holds it). Kept out of issuing.ts so that file never names the notes port.
 */
const jsonBody = <T>(schema: T) => ({ required: true as const, content: { 'application/json': { schema } } });
const json = <T>(description: string, schema: T) => ({ description, content: { 'application/json': { schema } } });
const notAuthorResponse = { 403: { description: 'NOT_NOTE_AUTHOR: only the note’s author changes it (also the other 403s every route can answer)', content: errorResponses[403].content } } as const;
const AUTHOR_ONLY = 'Only the author; anyone else answers 403 NOT_NOTE_AUTHOR. 404 for a note not on this document (or, for edit and delete, already deleted).';

/** 1-2000 characters after trimming; newlines inside are kept. */
export function checkedNoteBody(raw: string): string {
  const body = raw.trim();
  if (body.length === 0 || body.length > NOTE_BODY_MAX) throw validationError('NOTE_BODY_LENGTH', `A note is 1 to ${NOTE_BODY_MAX} characters`, { field: 'body', max: NOTE_BODY_MAX });
  return body;
}

export function issuedDocumentNoteRoutes(store: LedgerStore): OpenAPIHono<AppEnv> {
  const app = new OpenAPIHono<AppEnv>();

  /** The profile (issuing read access) and the document on it; 404 when the document isn't this profile's. */
  async function documentOf(c: Context<AppEnv>, documentId: string): Promise<string> {
    const organization = await issuingProfileOf(store, c, 'read');
    if (!(await store.issuing.getById(organization.id, documentId))) throw new ApiError('NOT_FOUND', 'No such document');
    return organization.id;
  }

  const actorOf = (c: Context<AppEnv>): NoteActor => ({ userId: sessionAuth(c).user.id, requestId: c.get('requestId') ?? null });

  async function serialize(c: Context<AppEnv>, notes: IssuedDocumentNoteRecord[]) {
    const me = sessionAuth(c).user.id;
    const names = await actorNamesOf(store, notes.map((n) => n.createdByUserId));
    return notes.map((n) => {
      const name = n.createdByUserId ? names.get(n.createdByUserId) : undefined;
      return { id: n.id, body: n.body, author: n.createdByUserId && name !== undefined ? { id: n.createdByUserId, name } : null, createdAt: n.createdAt.toISOString(), editedAt: n.editedAt?.toISOString() ?? null, mine: n.createdByUserId === me };
    });
  }

  async function changed(c: Context<AppEnv>, result: NoteChangeResult) {
    if (result.kind === 'not_found') throw new ApiError('NOT_FOUND', 'No such note');
    if (result.kind === 'not_author') throw new ApiError('NOT_NOTE_AUTHOR', 'Only the note’s author can change it');
    return (await serialize(c, [result.note]))[0]!;
  }

  app.openapi(
    createRoute({
      method: 'get',
      path: '/v1/issued-documents/{documentId}/notes',
      tags: ['Issuing'],
      summary: "A document's internal notes",
      description: 'MUT-1599: the live internal notes, oldest first, each with its author, `mine` and `editedAt`. Whoever opens the document reads them, an accountant with a grant included. Never printed, sent or shared. Since 1.424.0-mut1599.',
      security: PERSON,
      middleware: [requireScope('issuing:read')] as const,
      request: { params: IssuedDocumentIdParamSchema },
      responses: { 200: json('The notes', IssuedDocumentNotesSchema), ...notFoundResponse, ...validationResponse, ...errorResponses },
    }),
    async (c) => {
      const { documentId } = c.req.valid('param');
      const organizationId = await documentOf(c, documentId);
      return c.json({ items: await serialize(c, await store.documentNotes.list(organizationId, documentId)) }, 200);
    },
  );

  app.openapi(
    createRoute({
      method: 'post',
      path: '/v1/issued-documents/{documentId}/notes',
      tags: ['Issuing'],
      summary: 'Add an internal note',
      description: `MUT-1599: whoever opens the document adds a note (an accountant with a read or write grant included). 1-${NOTE_BODY_MAX} characters after trimming (422 NOTE_BODY_LENGTH). The same Idempotency-Key returns the same note. Since 1.424.0-mut1599.`,
      security: PERSON,
      middleware: [requireScope('issuing:read')] as const,
      request: { headers: IdempotencyHeaderSchema, params: IssuedDocumentIdParamSchema, body: jsonBody(IssuedDocumentNoteBodySchema) },
      responses: { 201: json('Added', IssuedDocumentNoteSchema), ...notFoundResponse, ...validationResponse, ...errorResponses },
    }),
    async (c) => {
      const { documentId } = c.req.valid('param');
      const body = checkedNoteBody(c.req.valid('json').body);
      const organizationId = await documentOf(c, documentId);
      const { note } = await store.documentNotes.add(organizationId, documentId, { body, requestKey: c.req.valid('header')['idempotency-key'] }, actorOf(c), c.get('now')());
      return c.json((await serialize(c, [note]))[0]!, 201);
    },
  );

  app.openapi(
    createRoute({
      method: 'patch',
      path: '/v1/issued-documents/{documentId}/notes/{noteId}',
      tags: ['Issuing'],
      summary: 'Edit an internal note',
      description: `MUT-1599: a new body; sets editedAt. ${AUTHOR_ONLY} Since 1.424.0-mut1599.`,
      security: PERSON,
      middleware: [requireScope('issuing:read')] as const,
      request: { params: IssuedDocumentNoteParamSchema, body: jsonBody(IssuedDocumentNoteBodySchema) },
      responses: { 200: json('Edited', IssuedDocumentNoteSchema), ...notFoundResponse, ...validationResponse, ...errorResponses, ...notAuthorResponse },
    }),
    async (c) => {
      const { documentId, noteId } = c.req.valid('param');
      const body = checkedNoteBody(c.req.valid('json').body);
      const organizationId = await documentOf(c, documentId);
      return c.json(await changed(c, await store.documentNotes.edit(organizationId, documentId, noteId, body, actorOf(c), c.get('now')())), 200);
    },
  );

  app.openapi(
    createRoute({
      method: 'delete',
      path: '/v1/issued-documents/{documentId}/notes/{noteId}',
      tags: ['Issuing'],
      summary: 'Delete an internal note',
      description: `MUT-1599: the note leaves the list; POST …/restore brings it back (Undo). ${AUTHOR_ONLY} Since 1.424.0-mut1599.`,
      security: PERSON,
      middleware: [requireScope('issuing:read')] as const,
      request: { params: IssuedDocumentNoteParamSchema },
      responses: { 204: { description: 'Deleted' }, ...notFoundResponse, ...validationResponse, ...errorResponses, ...notAuthorResponse },
    }),
    async (c) => {
      const { documentId, noteId } = c.req.valid('param');
      const organizationId = await documentOf(c, documentId);
      await changed(c, await store.documentNotes.remove(organizationId, documentId, noteId, actorOf(c), c.get('now')()));
      return c.body(null, 204);
    },
  );

  app.openapi(
    createRoute({
      method: 'post',
      path: '/v1/issued-documents/{documentId}/notes/{noteId}/restore',
      tags: ['Issuing'],
      summary: 'Restore a deleted internal note',
      description: 'MUT-1599: Undo of a delete; the note returns as it was. Only the author (403 NOT_NOTE_AUTHOR); 404 for a note that isn\'t deleted. Since 1.424.0-mut1599.',
      security: PERSON,
      middleware: [requireScope('issuing:read')] as const,
      request: { params: IssuedDocumentNoteParamSchema },
      responses: { 200: json('Restored', IssuedDocumentNoteSchema), ...notFoundResponse, ...validationResponse, ...errorResponses, ...notAuthorResponse },
    }),
    async (c) => {
      const { documentId, noteId } = c.req.valid('param');
      const organizationId = await documentOf(c, documentId);
      return c.json(await changed(c, await store.documentNotes.restore(organizationId, documentId, noteId, actorOf(c), c.get('now')())), 200);
    },
  );

  return app;
}
