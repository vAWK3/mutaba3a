import type { AssignTo, Batch, FileResult, Unassigned, UnassignedFile } from '../../data/unassignedQueries';
import { todayInZone } from '../../format/dates';

/** MUT-2547: Unassigned's address, its filters and what each press means. Pure, so every rule is a unit test. */

export const FILE_SOURCES = ['EMAIL', 'SCAN', 'UPLOAD'] as const satisfies readonly UnassignedFile['source'][];
export type FileSource = (typeof FILE_SOURCES)[number];
export interface UnassignedSearch {
  q?: string;
  source?: FileSource;
  from?: string;
  to?: string;
  /** The file open over the list. */
  file?: string;
}

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const FILE_ID = /^(receipt|invoice|file):[0-9a-f-]{36}$/;
export function parseUnassigned(raw: Record<string, unknown>): UnassignedSearch {
  const q = typeof raw.q === 'string' && raw.q !== '' ? raw.q : typeof raw.q === 'number' ? String(raw.q) : undefined;
  const source = FILE_SOURCES.find((s) => s === raw.source);
  const day = (v: unknown) => (typeof v === 'string' && DAY.test(v) ? v : undefined);
  const from = day(raw.from);
  const to = day(raw.to);
  const file = typeof raw.file === 'string' && FILE_ID.test(raw.file) ? raw.file : undefined;
  return { ...(q ? { q } : {}), ...(source ? { source } : {}), ...(from ? { from } : {}), ...(to ? { to } : {}), ...(file ? { file } : {}) };
}
export const isFiltered = ({ q, source, from, to }: UnassignedSearch): boolean => Boolean(q || source || from || to);

/** The day the file arrived, on the business's own calendar. */
export const arrivedOn = (file: UnassignedFile, timezone: string): string => todayInZone(timezone, new Date(file.arrivedAt));

export function filterFiles(files: readonly UnassignedFile[], { q, source, from, to }: UnassignedSearch, timezone: string): UnassignedFile[] {
  const words = q?.trim().toLowerCase();
  return files.filter((file) => {
    if (source && file.source !== source) return false;
    const day = from || to ? arrivedOn(file, timezone) : '';
    if ((from && day < from) || (to && day > to)) return false;
    if (!words) return true;
    return [file.filename, file.read.party, file.read.number, file.read.taxNumber, file.read.phone, file.suggestion?.name].some((text) => text?.toLowerCase().includes(words));
  });
}

type Suggestion = NonNullable<UnassignedFile['suggestion']>;
/** The suggestion, where this person can act on it with this file. */
export function usableSuggestion(file: UnassignedFile): Suggestion | null {
  const s = file.suggestion;
  if (!s || file.readState === 'READING') return null;
  return (s.kind === 'CUSTOMER' ? file.can.customer : s.kind === 'SUPPLIER' ? file.can.supplier : file.can.move) ? s : null;
}

/** What accepting each file's suggestion does: to a customer or supplier, or over to another business. */
export function acceptBatch(files: readonly UnassignedFile[]): Batch {
  const taken = files.flatMap((file) => {
    const s = usableSuggestion(file);
    return s ? [{ file, s }] : [];
  });
  return {
    assign: taken.flatMap(({ file, s }) => (s.kind === 'BUSINESS' ? [] : [{ file, to: { kind: s.kind, id: s.id } as AssignTo }])),
    move: taken.flatMap(({ file, s }) => (s.kind === 'BUSINESS' ? [{ file, profileId: s.id }] : [])),
  };
}

/** What can be done with every one of these files at once. */
export function sharedAbilities(files: readonly UnassignedFile[]): UnassignedFile['can'] {
  const all = (key: keyof UnassignedFile['can']) => files.length > 0 && files.every((f) => f.can[key] && (key === 'move' || f.readState !== 'READING'));
  return { customer: all('customer'), supplier: all('supplier'), addNew: all('addNew'), move: all('move') };
}

/** Where these files can go, the suggested business first. An invoice copy only goes where invoices are taken. */
export function moveTargets(list: Pick<Unassigned, 'profiles'>, files: readonly UnassignedFile[]): Unassigned['profiles'] {
  const invoices = files.some((f) => f.opens.kind === 'INVOICE_COPY');
  const suggested = new Set(files.flatMap((f) => (f.suggestion?.kind === 'BUSINESS' ? [f.suggestion.id] : [])));
  const open = list.profiles.filter((p) => !invoices || p.takesInvoices);
  return [...open.filter((p) => suggested.has(p.id)), ...open.filter((p) => !suggested.has(p.id))];
}

/** The read values a new customer or supplier starts from: what every chosen file agrees on. */
export function readParty(files: readonly UnassignedFile[]): { name: string; taxNumber: string; phone: string } {
  const same = (key: 'party' | 'taxNumber' | 'phone') => {
    const [first, ...rest] = files.map((f) => f.read[key]);
    return first && rest.every((v) => v === first) ? first : '';
  };
  return { name: same('party'), taxNumber: same('taxNumber'), phone: same('phone') };
}

/** The approval's refusals a person can act on; their words are the invoice review's. */
const APPROVAL_REFUSALS = new Set(['TAX_ID_INVALID', 'AMOUNTS_DONT_ADD_UP', 'RATE_UNCONFIRMED', 'DATE_INVALID', 'NOT_SCANNED', 'FILE_INFECTED']);

/** Why a file stayed, in words that already exist. */
export function refusalKey({ reason, code }: Pick<FileResult, 'reason' | 'code'>): string {
  if (code === 'PERIOD_CLOSED') return 'hosted.cheques.errors.periodClosed';
  if (code === 'RECEIPT_FILE_MISSING') return 'hosted.receipts.move.errors.fileMissing';
  if (code === 'ATTACHMENT_NOT_READY') return 'hosted.receipts.move.errors.notReady';
  if (code && APPROVAL_REFUSALS.has(code)) return `hosted.invoices.refusal.${code}`;
  if (reason === 'STILL_READING') return 'hosted.review.chip.reading';
  if (reason === 'CHANGED' || reason === 'NOT_FOUND') return 'hosted.receipts.move.errors.gone';
  return 'hosted.review.failed';
}
