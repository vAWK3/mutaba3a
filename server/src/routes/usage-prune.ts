import { createRoute, OpenAPIHono } from '@hono/zod-openapi';
import { thumbnailKeyOf } from '../receipts/thumbnails/keys.js';
import type { AppEnv } from '../auth/middleware.js';
import type { Logger } from '../logger.js';
import type { AttachmentStorage } from '../attachments/storage.js';
import type { LedgerStore } from '../repositories/ports.js';
import { ErrorEnvelopeSchema, UsagePruneSummarySchema } from '../schemas.js';
import { pruneCutoffs, USAGE_RETENTION } from '../usage/retention.js';
import { startOfLocalDay } from '../reminders/local-time.js';
import { USAGE_TIMEZONE } from '../usage/month.js';

/**
 * MUT-735 (ADR-281 §12): the daily prune of the usage ledger, by Cloud Scheduler with the job token. Deletes events
 * older than this month and the 12 before it, counters older than 25 months and route statistics older than 90 days.
 * Answers counts only; a second run the same day deletes nothing new.
 */
/** MUT-1094: kept receipt files removed per run (the next day takes the rest). */
export const BOOKS_CHECK_PURGE_BATCH = 500;

/**
 * MUT-1094 (plan D8): receipts the books check deleted keep their file 30 days for Undo; then the file goes and the
 * receipt can no longer be restored. A failed removal is left for the next run. Counts only.
 */
export async function purgeBooksCheckReceiptFiles(store: Pick<LedgerStore, 'booksCheck'>, storage: Pick<AttachmentStorage, 'remove'>, now: Date): Promise<number> {
  let removed = 0;
  for (const { id, storageKey } of await store.booksCheck.receiptsDuePurge(now, BOOKS_CHECK_PURGE_BATCH)) {
    try {
      await storage.remove(storageKey);
      // MUT-1332: its thumbnail, if one was made (the key is the original's plus a suffix).
      await storage.remove(thumbnailKeyOf(storageKey));
      await store.booksCheck.markReceiptPurged(id);
      removed += 1;
    } catch {
      // Left for tomorrow's run.
    }
  }
  return removed;
}

/** MUT-1714: kept unsent conversation files removed per run. */
export const THREAD_FILE_PRUNE_BATCH = 200;
/** MUT-1714 AC6: a file uploaded to a conversation and never sent is removed after this long. */
export const UNSENT_THREAD_FILE_TTL_MS = 24 * 60 * 60 * 1000;

/**
 * MUT-1714: the object goes first, then the row; a failed removal is reported (Sentry) and left for the next run, so a row
 * never outlives its bytes unseen. Counts only; a file's name is never logged.
 */
export async function pruneUnsentThreadFiles(store: Pick<LedgerStore, 'support'>, storage: Pick<AttachmentStorage, 'remove'>, now: Date, report: (err: unknown) => void): Promise<number> {
  let removed = 0;
  for (const file of await store.support.unsentThreadFilesBefore(new Date(now.getTime() - UNSENT_THREAD_FILE_TTL_MS), THREAD_FILE_PRUNE_BATCH)) {
    try {
      await storage.remove(file.storageKey);
      if (await store.support.deleteUnsentThreadFile(file.id)) removed += 1;
    } catch (err) {
      report(err);
    }
  }
  return removed;
}

/** MUT-818: unfinished receipt uploads removed per run (the next day takes the rest). */
export const UNFINISHED_UPLOAD_PRUNE_BATCH = 500;
/** MUT-818: a receipt whose bytes never arrived is removed after this long (its signed PUT URL lives 15 minutes). */
export const UNFINISHED_UPLOAD_TTL_MS = 24 * 60 * 60 * 1000;

/**
 * MUT-818: a receipt still `PENDING_UPLOAD` after 24 hours never got its bytes. The row goes first, by a conditional
 * soft-delete that only changes a row still pending (an upload that completed in the meantime is never touched), and
 * only then its object and thumbnail key; a failed removal is reported with the receipt id alone and not retried (the
 * row is gone from every list, and the bytes of an upload that never completed are harmless). Counts only.
 */
export async function pruneUnfinishedReceiptUploads(store: Pick<LedgerStore, 'expenseReceipts'>, storage: Pick<AttachmentStorage, 'remove'>, now: Date, report: (err: unknown) => void): Promise<number> {
  let removed = 0;
  for (const { id, organizationId, storageKey } of await store.expenseReceipts.unfinishedUploadsBefore(new Date(now.getTime() - UNFINISHED_UPLOAD_TTL_MS), UNFINISHED_UPLOAD_PRUNE_BATCH)) {
    if (!(await store.expenseReceipts.dropUnfinishedUpload(organizationId, id, now))) continue;
    removed += 1;
    if (storageKey === '') continue;
    try {
      await storage.remove(storageKey);
      await storage.remove(thumbnailKeyOf(storageKey));
    } catch {
      report(new Error(`Unfinished receipt upload not removed: ${id}`));
    }
  }
  return removed;
}

export function usagePruneRoutes(options: { store: LedgerStore; logger: Pick<Logger, 'info'>; storage?: AttachmentStorage | null }): OpenAPIHono<AppEnv> {
  const app = new OpenAPIHono<AppEnv>();
  app.openapi(
    createRoute({
      method: 'post',
      path: '/jobs/v1/usage/prune',
      tags: ['Operator'],
      summary: 'Daily usage retention: events 13 months, counters 25 months, route statistics 90 days (Cloud Scheduler)',
      security: [{ jobToken: [] }],
      responses: {
        200: { description: 'What was deleted, and the cut-offs (MUT-981: also accountant message sends and deliveries older than 13 months; MUT-1224: moments ledger rows older than 13 months)', content: { 'application/json': { schema: UsagePruneSummarySchema } } },
        401: { description: 'JOB_UNAUTHORIZED', content: { 'application/json': { schema: ErrorEnvelopeSchema } } },
        503: { description: 'JOBS_NOT_CONFIGURED', content: { 'application/json': { schema: ErrorEnvelopeSchema } } },
      },
    }),
    async (c) => {
      const { today, ...before } = pruneCutoffs(c.get('now')());
      const deleted = await options.store.usage.prune(before);
      // MUT-981: accountant message sends and deliveries, kept as long as the usage events (13 months).
      const accountantMessages = await options.store.accountantMessages.prune(startOfLocalDay(USAGE_TIMEZONE, `${before.eventsMonth}-01`));
      // MUT-1094: the books check's deleted receipts whose 30-day undo window has passed lose their file.
      const booksCheckReceiptFiles = options.storage ? await purgeBooksCheckReceiptFiles(options.store, options.storage, c.get('now')()) : 0;
      // MUT-1224 (ADR-441): moments ledger rows, kept as long as the usage events (13 months).
      const momentEvents = await options.store.moments.prune(startOfLocalDay(USAGE_TIMEZONE, `${before.eventsMonth}-01`));
      // MUT-1714: conversation files uploaded and never sent, after 24 hours.
      const threadFiles = options.storage ? await pruneUnsentThreadFiles(options.store, options.storage, c.get('now')(), c.get('reportError')) : 0;
      // MUT-818: receipts whose upload never finished, after 24 hours.
      const unfinishedReceiptUploads = options.storage ? await pruneUnfinishedReceiptUploads(options.store, options.storage, c.get('now')(), c.get('reportError')) : 0;
      options.logger.info({ job: 'usage-prune', today, ...before, ...deleted, accountantMessageSends: accountantMessages.sends, accountantMessageDeliveries: accountantMessages.deliveries, booksCheckReceiptFiles, momentEvents, threadFiles, unfinishedReceiptUploads }, 'usage pruned');
      return c.json({ deleted, before, retention: USAGE_RETENTION, accountantMessages, booksCheckReceiptFiles, momentEvents, threadFiles, unfinishedReceiptUploads }, 200);
    },
  );
  return app;
}
