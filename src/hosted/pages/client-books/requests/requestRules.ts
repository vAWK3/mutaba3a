import { ApiError, apiErrorReason, type DocumentRequest, type DocumentRequestOptions, type DocumentRequestSummary, type DocumentRequestUsage, type NewDocumentRequest, type RequestedDocument } from '../../../api/client';
import type { BadgeVariant } from '../../../../components/ui/Badge';

/** MUT-1850 (server MUT-2398): the rules of asking a client for documents, with no React. */

export const NAME_MAX = 60;
export const REASON_MAX = 300;
export const DOCUMENTS_MAX = 20;

export type Language = DocumentRequestOptions['language'];
export type BuiltInType = DocumentRequestOptions['documents'][number]['documentType'];

/** One row of the tick list. `name` is one the person typed now; it is saved with the request. */
export type Choice = { key: string; label: string } & ({ documentType: BuiltInType } | { typeId: string } | { name: string });

const same = (name: string) => name.normalize('NFC').trim().replace(/\s+/g, ' ').toLocaleLowerCase();

export function choicesOf(options: Pick<DocumentRequestOptions, 'documents' | 'types'>, typed: readonly string[], language: Language): Choice[] {
  return [
    ...options.documents.map((d) => ({ key: `b:${d.documentType}`, label: d.labels[language], documentType: d.documentType })),
    ...(options.types ?? []).map((t) => ({ key: `t:${t.id}`, label: t.name, typeId: t.id })),
    ...typed.map((name) => ({ key: `n:${same(name)}`, label: name, name })),
  ];
}

/** The row a typed name already has, under any of its languages; null: it is new. */
export function choiceNamed(options: Pick<DocumentRequestOptions, 'documents' | 'types'>, typed: readonly string[], name: string): string | null {
  const wanted = same(name);
  const builtIn = options.documents.find((d) => Object.values(d.labels).some((label) => same(label) === wanted));
  if (builtIn) return `b:${builtIn.documentType}`;
  const type = options.types?.find((t) => same(t.name) === wanted);
  if (type) return `t:${type.id}`;
  return typed.some((t) => same(t) === wanted) ? `n:${wanted}` : null;
}

export const typedKey = (name: string) => `n:${same(name)}`;

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
export const emailValid = (email: string) => EMAIL.test(email.trim());

export interface AskForm {
  ticked: readonly Choice[];
  name: string;
  byEmail: boolean;
  email: string;
  dueOn: string;
  language: Language;
}

export const askValid = (form: AskForm) => form.ticked.length > 0 && form.ticked.length <= DOCUMENTS_MAX && form.name.trim() !== '' && (!form.byEmail || emailValid(form.email));

export function askBody(form: AskForm): NewDocumentRequest {
  return {
    documents: form.ticked.map((c) => ('documentType' in c ? { documentType: c.documentType } : 'typeId' in c ? { typeId: c.typeId } : { name: c.name })),
    recipient: { name: form.name.trim(), ...(form.byEmail ? { email: form.email.trim() } : {}) },
    language: form.language,
    ...(form.dueOn ? { dueOn: form.dueOn } : {}),
  };
}

export const isOpenRequest = (status: DocumentRequest['status']) => status === 'PENDING' || status === 'IN_PROGRESS';

export interface Tag {
  key: string;
  tone: BadgeVariant;
}

/** A document's one word. Null: a document still awaited on a request that was closed says nothing. */
export function documentTag(doc: RequestedDocument, status: DocumentRequest['status']): Tag | null {
  if (doc.paper?.added) return { key: 'filed', tone: 'accent' };
  if (doc.status === 'PENDING' || doc.status === 'REJECTED') {
    if (!isOpenRequest(status) && status !== 'COMPLETED') return null;
    return doc.status === 'REJECTED' ? { key: 'sentBack', tone: 'warning' } : { key: 'asked', tone: 'warning' };
  }
  if (doc.file?.state === 'REFUSED') return { key: 'refused', tone: 'error' };
  if (doc.file && doc.file.state !== 'READY') return { key: 'checking', tone: 'neutral' };
  return { key: 'received', tone: 'success' };
}

/** Our copy opens. */
export const fileOpens = (doc: RequestedDocument) => doc.file?.state === 'READY';
/** It came, it opens, it has a place in business papers and isn't the paper there already. */
export const canAdd = (doc: RequestedDocument) => fileOpens(doc) && doc.paper !== null && !doc.paper.added;
/** What "Add all" takes: only an empty place. */
export const forEmptyPlaces = (documents: readonly RequestedDocument[]) => documents.filter((d) => canAdd(d) && d.paper!.current === null);
export const stillChecking = (request: Pick<DocumentRequest, 'documents'> | undefined) => request?.documents.some((d) => d.file?.state === 'WAITING' || d.file?.state === 'CHECKING') === true;

export const arrivedOf = (request: Pick<DocumentRequestSummary, 'documents'>) => request.documents.filter((d) => d.status === 'SUBMITTED' || d.status === 'SIGNED').length;

/** The request's state, and whether it is a problem (only a problem is coloured). */
export function requestState(r: Pick<DocumentRequestSummary, 'status' | 'overdue' | 'notDelivered'>): { key: string; tone: BadgeVariant | null } {
  if (r.status === 'DECLINED') return { key: 'declined', tone: 'error' };
  if (r.notDelivered) return { key: 'notDelivered', tone: 'error' };
  if (r.overdue) return { key: 'overdue', tone: 'overdue' };
  if (r.status === 'COMPLETED') return { key: 'completed', tone: null };
  if (r.status === 'CANCELLED') return { key: 'cancelled', tone: null };
  return { key: 'open', tone: null };
}

/** The message WhatsApp opens with, in the client's language. It never carries the code. */
const INVITE: Record<Language, string> = {
  ar: 'مرحبًا، يمكن إرسال المستندات المطلوبة عبر هذا الرابط:',
  en: 'Hello, please send the requested documents through this link:',
  he: 'שלום, אפשר לשלוח את המסמכים המבוקשים בקישור הזה:',
};

/** wa.me to the number when it is international (the server's `whatsappDigits` rule); a local one opens the chat list. */
export function whatsappInvite(phone: string, language: Language, url: string): string {
  const digits = /^(?:\+|00)(\d{8,15})$/.exec(phone.replace(/[\s().-]/g, ''))?.[1] ?? '';
  return `https://wa.me/${digits}?text=${encodeURIComponent(`${INVITE[language]}\n${url}`)}`;
}

/** 482913 → "482 913". */
export const spacedCode = (code: string) => code.replace(/^(\d{3})(\d{3})$/, '$1 $2');

const PROBLEMS: Record<string, string> = {
  REQUESTS_OFF: 'off',
  TYPE_NOT_OFFERED: 'typeGone',
  TYPE_LIST_FULL: 'listFull',
  TYPE_NAME_INVALID: 'typeName',
  DOCUMENT_TWICE: 'twice',
  DUE_DATE_PAST: 'datePast',
  FILE_NOT_READY: 'notReady',
  REMINDED: 'reminded',
  NO_EMAIL: 'noEmail',
  NOT_SENT: 'notSent',
  REQUEST_CLOSED: 'closed',
  SIGNED: 'signed',
  DOCUMENT_CHANGED: 'documentChanged',
  PAPER_CHANGED: 'paperChanged',
  TYPE_CAP: 'typeCap',
  MAKHZAN_UNAVAILABLE: 'unavailable',
  MAKHZAN_BUSY: 'unavailable',
  ACCOUNTANT_READ_ONLY: 'readOnly',
};

/** MUT-2591: null while there is nothing to say about the month. */
export type Month = DocumentRequestUsage | null | undefined;
export const usedUp = (month: Month): month is DocumentRequestUsage => month != null && month.used >= month.limit;
export const leftThisMonth = (month: DocumentRequestUsage) => Math.max(0, month.limit - month.used);
/** The way to a bigger plan: only for who may change it, and only when Makhzan named a page. */
export const biggerPlanUrl = (month: Month) => (usedUp(month) && month.mayChange ? month.planUrl : null);

export interface MonthRefusal {
  used: number | null;
  limit: number | null;
  nextMonthStartsOn: string | null;
}

/** What Makhzan said when it refused a request because the month's are used up; null for any other failure. */
export function monthRefusal(error: unknown): MonthRefusal | null {
  if (!(error instanceof ApiError) || apiErrorReason(error) !== 'MONTHLY_LIMIT') return null;
  const { used, limit, nextMonthStartsOn } = error.details as Record<string, unknown>;
  const count = (value: unknown) => (typeof value === 'number' ? value : null);
  return { used: count(used), limit: count(limit), nextMonthStartsOn: typeof nextMonthStartsOn === 'string' ? nextMonthStartsOn : null };
}

/** The message key for a refused or failed call, under `hosted.docRequests.problem`. */
export function requestProblem(error: unknown): string {
  if (!(error instanceof ApiError)) return 'failed';
  if (error.code === 'RATE_LIMITED') return 'rate';
  if (error.code === 'NETWORK') return 'offline';
  return PROBLEMS[apiErrorReason(error) ?? ''] ?? 'failed';
}
