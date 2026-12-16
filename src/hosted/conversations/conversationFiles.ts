import { checkReceiptFile, type ReceiptFileProblem } from '../data/receiptFileRules';
import type { FileSourceItem, ThreadFile } from './conversationsApi';

/**
 * MUT-1999 (MUT-1427 S4b, layout B): what a conversation message may carry and how the composer treats it. Pure.
 * One message carries one file (server rule); several files picked at once are one message each, at most five, in order,
 * the text on the first. The file rules are the receipts' (`checkReceiptFile`: pdf, jpeg, png, 10 MB, a safe name).
 */
export const MAX_FILES_PER_PICK = 5;

/** Where a file comes from. `document` is MTB3A's own stored files; the Docs add-on joins as one more id (nothing is built for it). */
export const ATTACH_SOURCES = ['upload', 'document'] as const;
export type AttachSource = (typeof ATTACH_SOURCES)[number];

export interface PickProblem {
  name: string;
  problem: ReceiptFileProblem;
}

export interface PickPlan {
  accepted: File[];
  problems: PickProblem[];
  /** Files left out because only five go at once. */
  overCap: number;
}

/** What to keep of a pick: the files that pass the rules, the first five, and the ones that did not (with why). */
export function planPick(files: readonly File[], already = 0): PickPlan {
  const accepted: File[] = [];
  const problems: PickProblem[] = [];
  let overCap = 0;
  for (const file of files) {
    const problem = checkReceiptFile(file);
    if (problem) problems.push({ name: file.name, problem });
    else if (already + accepted.length >= MAX_FILES_PER_PICK) overCap += 1;
    else accepted.push(file);
  }
  return { accepted, problems, overCap };
}

/** `PDF`, `JPEG` or `PNG`: the type as people say it. */
export function typeLabel(mimeType: string): string {
  if (mimeType === 'application/pdf') return 'PDF';
  if (mimeType === 'image/jpeg') return 'JPEG';
  return 'PNG';
}

export function isImage(mimeType: string): boolean {
  return mimeType === 'image/jpeg' || mimeType === 'image/png';
}

const MB = 1024 * 1024;

/** One decimal at most: `1.8` MB, `240` KB. The unit word is the caller's (i18n). */
export function sizeParts(bytes: number): { value: string; unit: 'mb' | 'kb' } {
  if (bytes >= MB) return { value: String(Math.round((bytes / MB) * 10) / 10), unit: 'mb' };
  return { value: String(Math.max(1, Math.round(bytes / 1024))), unit: 'kb' };
}

/** A file waiting to go: one of the person's own (uploaded at Send) or a document already in MTB3A (already a READY file). */
export type Pending =
  | { key: string; source: 'upload'; file: File; name: string; mimeType: string; sizeBytes: number; sent: ThreadFile | null }
  | { key: string; source: 'document'; item: FileSourceItem; ready: ThreadFile; name: string; mimeType: string; sizeBytes: number };

export function pendingUpload(file: File): Pending {
  return { key: crypto.randomUUID(), source: 'upload', file, name: file.name, mimeType: file.type, sizeBytes: file.size, sent: null };
}

export function pendingDocument(item: FileSourceItem, ready: ThreadFile): Pending {
  return { key: crypto.randomUUID(), source: 'document', item, ready, name: ready.filename, mimeType: ready.mimeType, sizeBytes: ready.sizeBytes };
}

/** While the scan runs the open conversation asks again this often, for this long; then it is the shipped minute. */
export const CHECKING_POLL_MS = 5_000;
export const CHECKING_POLL_WINDOW_MS = 60_000;

export function hasChecking(messages: readonly { file: ThreadFile | null }[]): boolean {
  return messages.some((message) => message.file?.state === 'checking');
}
