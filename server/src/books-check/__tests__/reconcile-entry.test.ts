import { randomUUID } from 'node:crypto';
import pino from 'pino';
import { describe, expect, it } from 'vitest';
import { MemoryLedgerStore } from '../../repositories/memory.js';
import type { BooksCheckFindingRecord } from '../../repositories/ports.js';
import type { ReadDispatcher } from '../../receipts/reading/dispatcher.js';
import { afterReceiptSettled, runBatchJob, type BooksCheckBatchDeps } from '../batch.js';
import { reviewFindingsByReceipt } from '../review-findings.js';

/** MUT-1804 entry point 1 (AC9–AC11): a receipt filed to To review alone starts one ON_FILING run; its item carries the reconciliation findings. */

const USER = '00000000-0000-4000-8000-0000000000b1';

async function harness(on: boolean) {
  const store = new MemoryLedgerStore();
  const org = (await store.organizations.create({ name: 'Firm', slug: `entry-${randomUUID().slice(0, 8)}`, defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' })).id;
  const asked: string[] = [];
  const dispatcher = { enqueue: async (runId: string) => void asked.push(runId) } as ReadDispatcher;
  const now = () => new Date('2026-11-10T08:00:00Z');
  const batch: BooksCheckBatchDeps = { store, dispatcher, fx: null, logger: pino({ level: 'silent' }), now, reconcile: { store, on } };
  const upload = async (batchId: string | null) => {
    const created = await store.expenseReceipts.create({ organizationId: org, expenseId: null, filename: 'r.pdf', mimeType: 'application/pdf', sizeBytes: 10, receivedOn: '2026-11-10', uploadedByUserId: USER, requestId: null, ...(batchId ? { uploadBatchId: batchId } : {}) } as never, now());
    await store.expenseReceipts.complete(org, created.id, now(), 'DONE' as never);
    return created.id;
  };
  return { store, org, asked, batch, upload };
}

describe('entry point 1: the run on filing', () => {
  it('on: a lone receipt settling starts one ON_FILING run; a second one while it runs starts none', async () => {
    const h = await harness(true);
    await afterReceiptSettled(h.batch, await h.upload(null));
    await afterReceiptSettled(h.batch, await h.upload(null));
    expect(h.asked).toHaveLength(1);
    const run = await h.store.booksCheck.getRun(h.asked[0]!);
    expect(run).toMatchObject({ trigger: 'ON_FILING', status: 'RUNNING' });
    expect(await runBatchJob(h.batch, run!.id)).toBe('done');
    expect((await h.store.booksCheck.getRun(run!.id))!.status).toBe('DONE');
  });

  it('off: nothing starts', async () => {
    const h = await harness(false);
    await afterReceiptSettled(h.batch, await h.upload(null));
    expect(h.asked).toEqual([]);
  });
});

describe('findings on a To review item', () => {
  const finding = (over: Partial<BooksCheckFindingRecord>): BooksCheckFindingRecord => ({ id: randomUUID(), runId: 'run', organizationId: 'org', rule: 'R5', confidence: 'SUGGESTED', subjectKey: randomUUID(), dataFingerprint: 'x', subjectOn: null, refs: { receiptIds: [], expenseIds: [], candidates: [] }, action: 'FILE_ONTO', actionArgs: {}, status: 'OPEN', appliedAt: null, appliedByUserId: null, fixAllId: null, ...over });

  it('a receipt\'s item carries the R18–R21 findings about the expense its R5 points at, and nothing else', () => {
    const r5 = finding({ rule: 'R5', refs: { receiptIds: ['rcpt'], expenseIds: [], candidates: [{ expenseId: 'exp', score: 1, amountMatch: 'exact' }] } });
    const r19 = finding({ rule: 'R19', action: 'REVIEW_EXPENSE_STATEMENT', actionArgs: { expenseId: 'exp' }, refs: { receiptIds: [], expenseIds: ['exp'], candidates: [] } });
    const elsewhere = finding({ rule: 'R19', refs: { receiptIds: [], expenseIds: ['other'], candidates: [] } });
    const map = reviewFindingsByReceipt(['rcpt', 'lonely'], [r5, r19, elsewhere]);
    expect(map.get('rcpt')).toEqual([{ id: r19.id, rule: 'R19', action: 'REVIEW_EXPENSE_STATEMENT', actionArgs: { expenseId: 'exp' } }]);
    expect(map.get('lonely')).toEqual([]);
  });
});
