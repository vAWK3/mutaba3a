import { useState } from 'react';
import { markQuickEntrySaved } from '../analytics/quickEntryAnalytics';
import { useQueryClient } from '@tanstack/react-query';
import { useLanguage } from '../../lib/i18n/core';
import { useToast } from '../components/Toast';
import { api, type IncomeInvoice, type StartIncomeInvoiceUploadsResponse } from '../api/client';
import { BILLING_KEY } from './billingQueries';
import { sha256Of } from './fileHash';
import { invalidateIncomeInvoices } from './incomeInvoiceQueries';
import { planLimitFromDetails, planLimitOf, type PlanLimit } from './planUsage';
import { checkReceiptFile, type ReceiptMimeType } from './receiptFileRules';
import { uploadErrorOf } from './receiptQueries';
import { putWithProgress } from './receiptUpload';
import { useScanAllowance } from './useScanAllowance';

/**
 * MUT-509 (AC2, AC10): files dropped or chosen on Income › Invoices. The receipts' rules before any request (type,
 * 10 MB, a usable name; Starter at its cap; the gift), then per drop: hash each file, start in chunks of 50 under one
 * batch id, PUT three at a time with progress, and finish each chunk in one call. Every file has its own row: Waiting,
 * Uploading %, Checking or Reading… (then Read, from the list), or Failed with the reason and, where it helps, Try again.
 */

export type UploadRowState = 'waiting' | 'uploading' | 'checking' | 'reading' | 'failed' | 'held';

export interface UploadRow {
  key: string;
  name: string;
  state: UploadRowState;
  percent: number;
  /** The inbox item, once the start answered. */
  id: string | null;
  error: string | null;
  retry: boolean;
  duplicate: boolean;
}

/** What the gift holds: a file not started yet, or a finished upload the plan refused (completed again, never re-sent). */
export interface HeldUpload {
  key: string;
  file: File;
  id: string | null;
}

interface Sent extends HeldUpload {
  upload: { url: string; headers: Record<string, string> } | null;
}

export const START_CHUNK = 50;
export const PUT_CONCURRENCY = 3;

const chunksOf = <T,>(items: T[], size: number): T[][] => Array.from({ length: Math.ceil(items.length / size) }, (_, i) => items.slice(i * size, (i + 1) * size));

async function inPool<T>(items: T[], size: number, run: (item: T) => Promise<void>): Promise<void> {
  const queue = [...items];
  const worker = async () => {
    for (let next = queue.shift(); next; next = queue.shift()) await run(next);
  };
  await Promise.all(Array.from({ length: Math.min(size, items.length) }, worker));
}

const STOPPED_PLAN: PlanLimit = { limit: 'scans', nextPlan: 'solo', canUpgrade: false };

export function useInvoiceFiles(profileId: string) {
  const { t } = useLanguage();
  const showToast = useToast();
  const queryClient = useQueryClient();
  const allowance = useScanAllowance<HeldUpload>(profileId);
  const [rows, setRows] = useState<UploadRow[]>([]);
  const [uploads, setUploads] = useState<Map<string, Sent>>(new Map());
  const [busy, setBusy] = useState(false);

  const patch = (key: string, change: Partial<UploadRow>) => setRows((current) => current.map((row) => (row.key === key ? { ...row, ...change } : row)));
  const remember = (sent: Sent) => setUploads((current) => new Map(current).set(sent.key, sent));
  const failRow = (key: string, retry: boolean, error = t('hosted.invoices.upload.failed')) => patch(key, { state: 'failed', error, retry });

  const afterwards = () => {
    invalidateIncomeInvoices(queryClient, profileId);
    void queryClient.invalidateQueries({ queryKey: BILLING_KEY });
  };

  const complete = async (entries: Sent[]) => {
    if (entries.length === 0) return;
    let answer;
    try {
      answer = await api.completeIncomeInvoiceUploads(
        profileId,
        entries.map((e) => e.id!),
        crypto.randomUUID(),
      );
    } catch {
      for (const entry of entries) failRow(entry.key, true);
      return;
    }
    const byId = new Map(entries.map((e) => [e.id, e]));
    const refused: HeldUpload[] = [];
    for (const result of answer.results) {
      const entry = byId.get(result.id);
      if (!entry) continue;
      if (result.status === 'ready') {
        markQuickEntrySaved();
        const invoice = result.invoice as IncomeInvoice;
        patch(entry.key, { state: invoice.scanStatus === 'PENDING' ? 'checking' : 'reading', percent: 100, duplicate: result.duplicateOf !== null, error: null, retry: false });
      } else if (result.reason === 'PLAN_LIMIT') {
        patch(entry.key, { state: 'held', error: t('hosted.invoices.upload.planLimit'), retry: false });
        refused.push({ key: entry.key, file: entry.file, id: entry.id });
      } else failRow(entry.key, result.reason !== 'NOT_FOUND');
    }
    if (refused.length > 0) allowance.refuse(planLimitFromDetails(answer.limit) ?? STOPPED_PLAN, refused);
  };

  const put = async (entry: Sent): Promise<boolean> => {
    if (!entry.upload) return false;
    patch(entry.key, { state: 'uploading', percent: 0, error: null, retry: false });
    try {
      await putWithProgress(entry.upload.url, entry.upload.headers, entry.file, (percent) => patch(entry.key, { percent }));
      return true;
    } catch {
      failRow(entry.key, true);
      return false;
    }
  };

  const start = async (chunk: HeldUpload[], batchId: string): Promise<{ sent: Sent[] } | { plan: PlanLimit } | { refused: string }> => {
    let started: StartIncomeInvoiceUploadsResponse;
    try {
      const files = await Promise.all(
        chunk.map(async (e) => ({ filename: e.file.name, mimeType: e.file.type as ReceiptMimeType, sizeBytes: e.file.size, sha256: await sha256Of(e.file) })),
      );
      started = await api.startIncomeInvoiceUploads(profileId, { files, uploadBatchId: batchId }, crypto.randomUUID());
    } catch (error) {
      const limit = planLimitOf(error);
      if (limit) return { plan: limit };
      // A 429 or 503 refuses the rest too (the receipts rule): they are reported, not sent.
      const { key, seconds } = uploadErrorOf(error);
      const words = t(`hosted.invoices.errors.${key}`, { name: chunk[0]?.file.name ?? '', seconds: seconds ?? 0 });
      showToast(words);
      return { refused: words };
    }
    const sent = chunk.map((entry, i) => {
      const item = started.items[i];
      return { ...entry, id: item?.invoice.id ?? null, upload: item ? { url: item.upload.url, headers: item.upload.headers } : null };
    });
    for (const entry of sent) {
      remember(entry);
      patch(entry.key, { id: entry.id });
    }
    return { sent };
  };

  /** Sends what passed the rules and the allowance: start, PUT, complete; held uploads are only completed again. */
  const send = async (entries: HeldUpload[]) => {
    const checked = entries.map((entry) => ({ entry, problem: entry.id ? null : checkReceiptFile(entry.file) }));
    setRows((current) => [
      ...current.filter((row) => !entries.some((e) => e.key === row.key)),
      ...checked.map(({ entry, problem }) => ({
        key: entry.key,
        name: entry.file.name,
        state: problem ? ('failed' as const) : ('waiting' as const),
        percent: 0,
        id: entry.id,
        error: problem ? t(`hosted.invoices.errors.${problem}`, { name: entry.file.name }) : null,
        retry: false,
        duplicate: false,
      })),
    ]);
    const accepted = checked.filter((c) => !c.problem).map((c) => c.entry);
    const toComplete = accepted.filter((e) => e.id !== null).map((e) => ({ ...e, upload: uploads.get(e.key)?.upload ?? null }));
    const toStart = accepted.filter((e) => e.id === null);
    setBusy(true);
    const batchId = crypto.randomUUID();
    const chunks = chunksOf(toStart, START_CHUNK);
    for (let i = 0; i < chunks.length; i += 1) {
      const outcome = await start(chunks[i]!, batchId);
      if (!('sent' in outcome)) {
        const rest = chunks.slice(i).flat();
        if ('plan' in outcome) {
          for (const entry of rest) patch(entry.key, { state: 'held', error: t('hosted.invoices.upload.planLimit') });
          allowance.refuse(outcome.plan, rest);
        } else for (const entry of rest) failRow(entry.key, false, outcome.refused);
        break;
      }
      const landed: Sent[] = [];
      await inPool(outcome.sent, PUT_CONCURRENCY, async (entry) => {
        if (await put(entry)) landed.push(entry);
      });
      await complete(landed);
    }
    await complete(toComplete);
    setBusy(false);
    afterwards();
  };

  const onFiles = async (files: File[], giftTaken = false) => {
    const fresh: HeldUpload[] = files.map((file) => ({ key: crypto.randomUUID(), file, id: null }));
    // A new drop starts a new list: what finished before folds away.
    setRows((current) => current.filter((row) => row.state === 'waiting' || row.state === 'uploading'));
    if (!allowance.admit(fresh, giftTaken)) return;
    await send(fresh);
  };

  /** Try again on a failed row: PUT the same bytes again, then finish only that one. */
  const retry = async (key: string) => {
    const entry = uploads.get(key);
    if (!entry) return;
    if (await put(entry)) await complete([entry]);
    afterwards();
  };

  const continueWithGift = () => allowance.continueWithGift((held) => void send(held));

  return { onFiles, rows, retry, uploading: busy, planLimit: allowance.planLimit, byHand: allowance.byHand, dismissLimit: allowance.dismiss, continueWithGift, acceptingGift: allowance.acceptingGift };
}
