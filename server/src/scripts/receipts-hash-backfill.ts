import { createHash } from 'node:crypto';
import type { AttachmentStorage } from '../attachments/storage.js';
import type { LedgerStore } from '../repositories/ports.js';

/**
 * MUT-1092 (epic MUT-1055, D12): the content hash of every live READY receipt that has none yet (the ones uploaded
 * before the read job hashed). Needed once, after the migration and the deploy; the books check's "copies" rule reads it.
 *
 *   DATABASE_URL=… ATTACHMENTS_BUCKET=… npm run receipts:hash-backfill -- --dry-run          # counts only, reads nothing
 *   DATABASE_URL=… ATTACHMENTS_BUCKET=… npm run receipts:hash-backfill -- --limit 500        # hashes up to 500
 *   DATABASE_URL=… ATTACHMENTS_BUCKET=… npm run receipts:hash-backfill                       # hashes all
 *
 * Pages of 200 by id, reading each file from storage and storing its SHA-256 once (`setContentHash` writes only a null
 * hash, so a re-run or a race with the read job changes nothing). Idempotent. The log carries counts, never an id, a
 * file name or a hash.
 */
export const BACKFILL_PAGE = 200;

export interface HashBackfillResult {
  /** Receipts looked at. */
  seen: number;
  hashed: number;
  /** The file was not in storage (a receipt whose upload never landed, or a purged one). */
  missing: number;
  /** Another writer stored a hash between the listing and the write. */
  raced: number;
}

export async function backfillContentHashes(
  store: Pick<LedgerStore, 'expenseReceipts'>,
  storage: Pick<AttachmentStorage, 'read'>,
  options: { dryRun?: boolean; limit?: number } = {},
): Promise<HashBackfillResult> {
  const result: HashBackfillResult = { seen: 0, hashed: 0, missing: 0, raced: 0 };
  const limit = options.limit ?? Number.POSITIVE_INFINITY;
  let after: string | undefined;
  for (;;) {
    const room = limit - result.seen;
    if (room <= 0) break;
    const page = await store.expenseReceipts.listUnhashed(Math.min(BACKFILL_PAGE, room), after);
    if (page.length === 0) break;
    for (const receipt of page) {
      after = receipt.id;
      result.seen += 1;
      if (options.dryRun) continue;
      const body = await storage.read(receipt.storageKey);
      if (!body) {
        result.missing += 1;
        continue;
      }
      const sha = createHash('sha256').update(new Uint8Array(await new Response(body).arrayBuffer())).digest('hex');
      if (await store.expenseReceipts.setContentHash(receipt.id, sha)) result.hashed += 1;
      else result.raced += 1;
    }
  }
  return result;
}

const isMain = process.argv[1]?.endsWith('receipts-hash-backfill.ts') || process.argv[1]?.endsWith('receipts-hash-backfill.js');
if (isMain) {
  const url = process.env.DATABASE_URL;
  const argv = process.argv.slice(2);
  const limitAt = argv.indexOf('--limit');
  const limit = limitAt >= 0 ? Number(argv[limitAt + 1]) : undefined;
  const bucket = process.env.ATTACHMENTS_BUCKET;
  const dryRun = argv.includes('--dry-run');
  if (!url || (!dryRun && !bucket) || (limit !== undefined && !(Number.isInteger(limit) && limit > 0))) {
    console.error('usage: DATABASE_URL=… ATTACHMENTS_BUCKET=… npm run receipts:hash-backfill -- [--dry-run] [--limit <n>]');
    process.exit(2);
  }
  const { PrismaLedgerStore } = await import('../repositories/prisma.js');
  const { GcsAttachmentStorage } = await import('../attachments/storage.js');
  const store = PrismaLedgerStore.connect(url);
  try {
    const storage = bucket ? new GcsAttachmentStorage(bucket) : { read: async () => null };
    const r = await backfillContentHashes(store, storage, { dryRun, ...(limit !== undefined ? { limit } : {}) });
    console.log(`receipts-hash-backfill${dryRun ? ' (dry run)' : ''}: seen ${r.seen}, hashed ${r.hashed}, missing ${r.missing}, raced ${r.raced}`);
  } finally {
    await store.disconnect();
  }
}
