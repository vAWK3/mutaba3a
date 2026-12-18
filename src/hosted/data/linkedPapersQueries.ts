import { useQuery, type QueryClient } from '@tanstack/react-query';
import { api, type ExpenseReceipt, type IssuedPaper } from '../api/client';
import { trackPortal } from '../analytics/portalAnalytics';
import { useMeOrNull, profileKey } from '../session/me';
import { invalidateBills, billKey } from './billQueries';
import { expenseKey, invalidateExpenses } from './expenseQueries';
import { issuedKey } from './issuedQueries';
import { receiptsKey, useReceipt } from './receiptQueries';
import { putToSignedUrl, uploadLibraryReceipt } from './receiptUpload';
import type { PaperKind, Resolved, TargetType } from './linkedPapers';

/**
 * MUT-2178 (epic MUT-2175, ADR-643): the portal's reads and the one link routine behind the link pane and Link to….
 * Everything answers 404 while LINKED_PAPERS is off, so the callers gate on `useLinkedPapersOn()` first.
 */
export function useLinkedPapersOn(): boolean {
  const me = useMeOrNull();
  return me?.user.features.includes('linked_papers') === true;
}

export interface Target {
  type: TargetType;
  id: string;
}

/** Where the file comes from: bytes picked now, or a receipt already in the library. */
export type LinkSource =
  | { from: 'upload'; file: File; library: Promise<ExpenseReceipt> | null }
  | { from: 'to_review' | 'documents'; receipt: Pick<ExpenseReceipt, 'id' | 'filingStatus' | 'filename' | 'mimeType' | 'documentKind'> };

export interface LinkRequest {
  profileId: string;
  target: Target;
  source: LinkSource;
  kind: PaperKind;
  number: string | null;
  date: string | null;
  resolved: Resolved;
  via: 'page' | 'link_to' | 'drop';
  matchRank: number | null;
  readerKind: PaperKind | null;
}

export interface LinkResult {
  receiptId: string | null;
  attachmentId: string | null;
}

const kindProp = (kind: PaperKind) => kind.toLowerCase();

export function refreshTarget(queryClient: QueryClient, profileId: string, target: Target): void {
  if (target.type === 'bill') invalidateBills(queryClient, profileId, target.id);
  else if (target.type === 'expense') {
    invalidateExpenses(queryClient, profileId);
    void queryClient.invalidateQueries({ queryKey: expenseKey(profileId, target.id) });
  } else void queryClient.invalidateQueries({ queryKey: issuedKey(profileId) });
  void queryClient.invalidateQueries({ queryKey: receiptsKey(profileId) });
}

/** The library receipt a bill or expense link works on: uploaded now, or already there (a filed one goes back to To review first). */
async function libraryReceiptOf(req: LinkRequest): Promise<ExpenseReceipt> {
  const { source, profileId } = req;
  if (source.from === 'upload') return source.library ? source.library : uploadLibraryReceipt(profileId, source.file, crypto.randomUUID());
  if (source.receipt.filingStatus === 'FILED') await api.refileReceipt(profileId, source.receipt.id, null);
  return api.getReceipt(profileId, source.receipt.id);
}

/**
 * One link, start to end. The kind the person chose is set on the file first (the server's `PATCH /v1/receipts/{id}`),
 * then the outcome the primary named runs: the paper link, the receipt filed on the expense or a payment's expense. An
 * Apply outcome only prepares the receipt: the credit pane takes it from there (the caller opens it).
 */
export async function performLink(req: LinkRequest): Promise<LinkResult> {
  const { profileId, target, source, kind, resolved } = req;
  let result: LinkResult;
  if (target.type === 'issued') {
    if (source.from === 'upload') {
      const { file } = source;
      const started = await api.startIssuedPaper(profileId, target.id, { filename: file.name, mimeType: file.type as 'application/pdf', sizeBytes: file.size, kind, number: req.number, date: req.date });
      await putToSignedUrl(started.upload.url, started.upload.headers, file);
      const done: IssuedPaper = await api.completeIssuedPaper(profileId, target.id, started.paper.id);
      result = { receiptId: null, attachmentId: done.id };
    } else {
      const paper = await api.issuedPaperFromReceipt(profileId, target.id, { receiptId: source.receipt.id, kind, number: req.number, date: req.date });
      result = { receiptId: null, attachmentId: paper.id };
    }
  } else {
    const receipt = await libraryReceiptOf(req);
    const fresh = receipt.documentKind === kind ? receipt : await api.setReceiptDocumentKind(profileId, receipt.id, receipt.version, kind);
    if (resolved.outcome === 'apply_credit') result = { receiptId: fresh.id, attachmentId: null };
    else if (target.type === 'bill' && resolved.outcome === 'linked') {
      await api.linkBillPaper(profileId, target.id, fresh.id);
      result = { receiptId: fresh.id, attachmentId: null };
    } else {
      const expenseId = resolved.outcome === 'attached_payment' && resolved.payment ? resolved.payment.expenseId : target.id;
      await api.fileReceipt(profileId, fresh.id, expenseId, crypto.randomUUID());
      result = { receiptId: fresh.id, attachmentId: null };
    }
  }
  const matched = source.from === 'to_review' || source.from === 'documents';
  void trackPortal('paper_linked', {
    target: target.type,
    kind: kindProp(kind),
    via: req.via,
    source: source.from,
    outcome: resolved.outcome,
    reader_kind_kept: req.readerKind === null ? 'unread' : req.readerKind === kind ? 'yes' : 'no',
    ...(matched && req.matchRank ? { match_rank: req.matchRank } : {}),
  });
  return result;
}

/** Unlink: the file stays and returns to where it came from. Undo is `relink`. */
export async function unlinkPaper(profileId: string, target: Target, fileId: string): Promise<void> {
  if (target.type === 'bill') await api.unlinkBillPaper(profileId, target.id, fileId);
  else if (target.type === 'expense') await api.refileReceipt(profileId, fileId, null);
  else await api.unlinkIssuedPaper(profileId, target.id, fileId);
}

export async function relinkPaper(profileId: string, target: Target, fileId: string): Promise<void> {
  if (target.type === 'bill') await api.linkBillPaper(profileId, target.id, fileId);
  else if (target.type === 'expense') await api.fileReceipt(profileId, fileId, target.id, crypto.randomUUID());
  else await api.relinkIssuedPaper(profileId, target.id, fileId);
}

/** The Matches group of a target: To-review files that probably belong to it (ranking only). */
export function useLinkMatches(profileId: string, target: Target, enabled: boolean) {
  return useQuery({
    queryKey: profileKey(profileId, 'link-matches', target.type, target.id),
    queryFn: ({ signal }) => (target.type === 'bill' ? api.billLinkMatches(profileId, target.id, signal) : target.type === 'expense' ? api.expenseLinkMatches(profileId, target.id, signal) : api.issuedLinkMatches(profileId, target.id, signal)),
    enabled,
    staleTime: 30_000,
    retry: false,
  });
}

export function useLinkTargets(profileId: string, receiptId: string, q: string) {
  return useQuery({
    queryKey: profileKey(profileId, 'link-targets', receiptId, q),
    queryFn: ({ signal }) => api.receiptLinkTargets(profileId, receiptId, q, signal),
    staleTime: 15_000,
    retry: false,
    placeholderData: (previous) => previous,
  });
}

/** The reading of an uploaded receipt, polled until the reader answers (the kind it finds is only a preselection). */
export function useReadKind(profileId: string, receiptId: string | null): { kind: PaperKind | null; number: string | null; date: string | null; reading: boolean } {
  const query = useReceipt(profileId, receiptId ?? '');
  if (!receiptId || !query.data) return { kind: null, number: null, date: null, reading: !!receiptId };
  const r = query.data;
  const kind = r.documentKind && ['DELIVERY_NOTE', 'ORDER', 'TAX_INVOICE', 'RECEIPT', 'CREDIT_NOTE', 'OTHER'].includes(r.documentKind) ? (r.documentKind as PaperKind) : null;
  return { kind, number: r.suggested?.documentNumber?.value ?? null, date: r.suggested?.date?.value ?? null, reading: query.readingShown };
}

export { billKey };
