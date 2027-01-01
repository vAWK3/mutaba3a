import { createHash, randomUUID } from 'node:crypto';
import type { OpenAPIHono } from '@hono/zod-openapi';
import type { Context } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { validationError } from '../../agreements/compose.js';
import type { AppEnv } from '../../auth/middleware.js';
import type { AttachmentStorage } from '../../attachments/storage.js';
import { verifyUploadedObject } from '../../attachments/verify.js';
import { businessPaperStorageKey, checkPaperFile, PAPER_MAX_FILE_BYTES } from '../../business-papers/papers.js';
import { assertPaperDates, assertPaperFillable, paperRows, paperTypeOf, paperVersionView, signedFile } from '../../business-papers/shelf.js';
import type { DocumentTypeLibrary } from '../../business-papers/type-library.js';
import { ApiError } from '../../errors.js';
import { grantedOnProfile } from '../../feature-grants.js';
import { UniqueViolation } from '../../repositories/memory.js';
import type { BusinessPaperRecord } from '../../repositories/ports.js';
import * as R from './declare.js';
import { assertMay, assertWritable, setupCaller, setupService, type SetupCaller, type SetupDoorOptions } from './door.js';
import { assertVersion, setupVersion, setupWrite } from './writes.js';

export interface SetupPaperOptions extends SetupDoorOptions {
  pepper: string;
  /** Null: no bucket on this server; papers are listed and none is saved or opened (503). */
  paperFiles: AttachmentStorage | null;
  /** Makhzan's custom types; null = none are offered. */
  paperLibrary: DocumentTypeLibrary | null;
}

/** The multipart envelope on top of the file: boundaries and the two dates. */
const MULTIPART_SLACK = 64 * 1024;
const tooLarge = () => new ApiError('PAYLOAD_TOO_LARGE', `A paper is at most ${PAPER_MAX_FILE_BYTES / (1024 * 1024)} MB`);

/**
 * MUT-2790: the business's papers on the setup page, the owners' alone. The kinds, checks, scan and 30-day history are
 * MTB3A's own (business-papers/), reached through `store.businessPapers`; here are the rights, the version and the once
 * per key. The file comes with its dates in one call, as the bucket takes uploads from MTB3A's own pages only.
 */
export function setupPaperRoutes(app: OpenAPIHono<AppEnv>, options: SetupPaperOptions): void {
  const { store, pepper } = options;
  const shelf = { store, baseStore: store, library: options.paperLibrary };
  type Params = { provider: Parameters<typeof setupCaller>[2]; profileId: string };

  const files = (): AttachmentStorage => {
    if (!options.paperFiles) throw new ApiError('ATTACHMENTS_NOT_CONFIGURED', 'Attachments are not configured on this deployment (ATTACHMENTS_BUCKET)');
    return options.paperFiles;
  };
  const currentOf = async (organizationId: string, kind: string) => (await store.businessPapers.current(organizationId)).find((p) => p.kind === kind) ?? null;
  // The dates count too: MTB3A's own screens change them without a new file.
  const versionOf = (kind: string, paper: Pick<BusinessPaperRecord, 'id' | 'issuedOn' | 'expiresOn'> | null) =>
    setupVersion(pepper, { kind, paper: paper && { id: paper.id, issuedOn: paper.issuedOn, expiresOn: paper.expiresOn } });

  /** Rights first, so nobody else learns whether papers are on. */
  async function callerOf(c: Context<AppEnv>, { provider, profileId }: Params, change: boolean): Promise<SetupCaller> {
    const caller = await setupCaller(c, options, provider, profileId);
    assertMay(caller, 'business', 'papers');
    if (change) assertMay(caller, 'business', 'edit');
    if (!(await grantedOnProfile(store, caller.organization, c.get('businessPapers') === true, 'business_papers'))) throw new ApiError('NOT_FOUND', 'Not found');
    return caller;
  }

  app.openapi(R.papersRoute, async (c) => {
    const caller = await callerOf(c, c.req.valid('param'), false);
    const { items, custom } = await paperRows(shelf, caller.organization, options.now());
    const row = ({ kind, labels, expires, state, paper }: (typeof items)[number] | (typeof custom)[number]) => ({
      kind, labels, expires, state,
      paper: paper && { id: paper.id, issuedOn: paper.issuedOn, expiresOn: paper.expiresOn, savedAt: paper.savedAt, file: paper.file },
      version: versionOf(kind, paper),
    });
    c.header('Cache-Control', 'no-store');
    return c.json({ items: [...items, ...custom].map(row), edit: caller.rights.business.edit }, 200);
  });

  /** One change of one kind: once per key, under the lease, on the version read. `write` answers the paper it saved or removed. */
  async function change(
    c: Context<AppEnv>,
    input: Params & { kind: string; headers: { 'idempotency-key': string; 'if-match': string }; action: 'saved' | 'removed'; request: object },
    write: (caller: SetupCaller, now: Date) => Promise<BusinessPaperRecord>,
  ) {
    const { profileId, kind, headers, action } = input;
    const caller = await callerOf(c, input, true);
    const now = options.now();
    await assertWritable(c, store, caller.organization, now);
    return setupWrite(
      c,
      { store, pepper, organizationId: profileId, uid: caller.person.claims.uid, operation: `setup.papers.${action}`, key: headers['idempotency-key'], request: { ...input.request, kind, version: headers['if-match'] }, now },
      async () => {
        const before = await currentOf(profileId, kind);
        assertVersion(headers['if-match'], versionOf(kind, before), { paper: before && (await paperVersionView(store, before)) });
        const paper = await write(caller, now);
        await store.audit.append({ organizationId: profileId, actorType: 'USER', actorId: caller.person.userId, action: `business_paper.${action}`, entityType: 'business_paper', entityId: paper.id, metadata: { kind, section: 'business', via: caller.provider, uid: caller.person.claims.uid }, requestId: c.get('requestId') ?? null });
        return { status: 200 as const, body: { version: versionOf(kind, await currentOf(profileId, kind)), changed: ['paper'] } };
      },
    );
  }

  // The app's own token before the body: 15 MB is kept in memory for nobody else.
  app.use(R.savePaperRoute.getRoutingPath(), (c, next) => {
    setupService(c, options, c.req.param('provider') as Params['provider']);
    return next();
  });
  app.use(R.savePaperRoute.getRoutingPath(), bodyLimit({ maxSize: PAPER_MAX_FILE_BYTES + MULTIPART_SLACK, onError: (c) => c.json(tooLarge().toEnvelope(c.get('requestId')), tooLarge().status) }));
  app.openapi(R.savePaperRoute, async (c) => {
    const { provider, profileId, kind } = c.req.valid('param');
    const { file, issuedOn = null, expiresOn = null } = c.req.valid('form');
    if (!(file instanceof File)) throw validationError('FILE_REQUIRED', 'Send the paper as `file`', { field: 'file' });
    const bytes = new Uint8Array(await file.arrayBuffer());
    const declared = { filename: file.name, mimeType: file.type, sizeBytes: bytes.length };
    const request = { ...declared, sha256: createHash('sha256').update(bytes).digest('hex'), issuedOn, expiresOn };
    const { status, body } = await change(c, { provider, profileId, kind, headers: c.req.valid('header'), action: 'saved', request }, async (caller, now) => {
      assertPaperDates(issuedOn, expiresOn);
      await assertPaperFillable(shelf, profileId, kind, now);
      const checked = checkPaperFile(declared);
      if (!checked.ok) throw validationError(checked.reason, `Upload refused: ${checked.reason}`);
      const fileId = await keep(c, profileId, declared, bytes, now);
      const result = await store.businessPapers
        .put({ id: randomUUID(), organizationId: profileId, kind, attachmentId: fileId, issuedOn, expiresOn, userId: caller.person.userId, at: now })
        .catch(async (err: unknown) => {
          if (!(err instanceof UniqueViolation)) throw err;
          // MTB3A's own screen filled the same empty kind in between: nothing points at this file, so it isn't kept.
          await files().remove(businessPaperStorageKey(profileId, fileId));
          const theirs = await currentOf(profileId, kind);
          assertVersion(c.req.valid('header')['if-match'], versionOf(kind, theirs), { paper: theirs && (await paperVersionView(store, theirs)) });
          throw err;
        });
      if (result.kind === 'file_not_found') throw validationError('FILE_NOT_FOUND', 'The file could not be saved', { field: 'file' });
      return result.paper;
    });
    return c.json(body, status as 200);
  });

  /** The file through MTB3A's own steps: a row, the object, the check of its bytes, then READY, which queues its scan. */
  async function keep(c: Context<AppEnv>, organizationId: string, declared: { filename: string; mimeType: string; sizeBytes: number }, bytes: Uint8Array, at: Date): Promise<string> {
    const storage = files();
    const id = randomUUID();
    const row = await store.businessPapers.startFile({ id, organizationId, ...declared, storageKey: businessPaperStorageKey(organizationId, id), requestId: c.get('requestId') ?? null, at });
    await storage.write(row.storageKey, bytes, declared.mimeType);
    const { generation } = await verifyUploadedObject(storage, row);
    if (!(await store.businessPapers.completeFile(organizationId, id, at, generation))) throw new ApiError('NOT_FOUND', 'No such file');
    return id;
  }

  app.openapi(R.removePaperRoute, async (c) => {
    const { provider, profileId, kind } = c.req.valid('param');
    const { status, body } = await change(c, { provider, profileId, kind, headers: c.req.valid('header'), action: 'removed', request: {} }, async (_caller, now) => {
      const removed = await store.businessPapers.remove({ organizationId: profileId, kind, at: now });
      if (!removed) throw new ApiError('NOT_FOUND', 'No paper of this kind');
      return removed;
    });
    return c.json(body, status as 200);
  });

  app.openapi(R.openPaperRoute, async (c) => {
    const params = c.req.valid('param');
    await callerOf(c, params, false);
    await paperTypeOf(store, params.profileId, params.kind);
    const paper = await currentOf(params.profileId, params.kind);
    if (!paper) throw new ApiError('NOT_FOUND', 'No paper of this kind');
    c.header('Cache-Control', 'no-store');
    return c.json(await signedFile(files(), await store.businessPapers.fileOf(params.profileId, paper.attachmentId), options.now()), 200);
  });
}
