import { randomUUID } from 'node:crypto';
import { MAX_ATTACHMENT_BYTES, storageKey } from '../../attachments/rules.js';
import type { AttachmentStorage } from '../../attachments/storage.js';
import { ApiError } from '../../errors.js';
import { formatMoney, type Currency } from '../../money.js';
import { loadReceiptAiGate, receiptAiGate } from '../../receipts/ai/gate.js';
import { noteAiLimitReached, type AiLimitEvents } from '../../receipts/ai/limit-reached.js';
import type { ReceiptAiModel } from '../../receipts/ai/model.js';
import { OcrReadError, type OcrClient } from '../../receipts/ocr-client.js';
import { scanLimitError } from '../../expenses/receipts-compose.js';
import type { LedgerStore, Organization, UsageStamp } from '../../repositories/ports.js';
import { hardCapOf, weekCapOf } from '../../usage/caps.js';
import { usageEvent } from '../../usage/event.js';
import { classifyDirection, DIRECTION_THRESHOLDS, type DirectionThresholds, type ReadDirection } from './direction.js';
import { extractCheque, missingRequired, type ChequeFieldName, type ChequeFields } from './extract.js';
import { NO_MATCH, suggestMatch, type ChequeMatch } from './suggest.js';

/**
 * MUT-1478 (epic MUT-1401, cheques.md C6, C10): a cheque photo in, its fields out for the person to confirm. Nothing is
 * saved by the read except the photo itself, kept as an attachment so MUT-1443's `cheque.imageFileId` can link it as the
 * payment's proof. The OCR service reads it (the receipts' sidecar, contract v1); when a required field is still empty,
 * the AI fallback reads the photo too (Basel 2026-12-08: always, on every plan that has cheques, metered). The read is
 * metered as a scan of the payer's month (as a receipt's). Never logs a field, an account number or the OCR text.
 */

export const CHEQUE_FILE_TYPES = ['image/jpeg', 'image/png'] as const;
export type ChequeFileType = (typeof CHEQUE_FILE_TYPES)[number];

/** A JPEG or PNG by its own first bytes (never the header's word). */
export function chequeFileType(bytes: Uint8Array): ChequeFileType | null {
  const at = (i: number) => bytes[i] ?? -1;
  if (at(0) === 0xff && at(1) === 0xd8 && at(2) === 0xff) return 'image/jpeg';
  if (at(0) === 0x89 && at(1) === 0x50 && at(2) === 0x4e && at(3) === 0x47) return 'image/png';
  return null;
}

export interface ChequeReadDeps {
  store: LedgerStore;
  /**
   * The photo's attachment row is written on the unguarded store: a person's session reads attachments but never writes
   * them (that domain is the API key's), and this is the person's own photo in their own profile, as the receipts'.
   */
  attachments: LedgerStore['attachments'];
  storage: AttachmentStorage;
  ocr: OcrClient;
  /** The receipt AI model (RECEIPT_AI): absent, or one with no cheque reader, = no fallback. */
  model: ReceiptAiModel | null;
  thresholds?: DirectionThresholds;
  now: () => Date;
  /** MUT-1647: where `ai_read_limit_reached` goes (once per payer per window); absent = not noted. */
  limitEvents?: AiLimitEvents;
}

export interface ChequeReadInput {
  organization: Organization;
  userId: string;
  bytes: Uint8Array;
  mimeType: ChequeFileType;
  requestId: string;
  /** The request's usage stamp (door, payer's plan, caps). */
  usage: () => Promise<UsageStamp>;
  canUpgrade: boolean;
}

export interface ChequeReadResult {
  readId: string;
  imageFileId: string;
  fields: ChequeFields;
  aiRead: boolean;
  /** MUT-1647: the AI fallback was not asked because the payer's AI reads for the week or month are used up; null otherwise (never says "not opted in": the client knows `receiptAi.on`). */
  aiSkipped: 'limit' | null;
  /** MUT-1827: nothing of the cheque's printed line (number, bank, branch, account) was read: the photo is not a cheque (a receipt). */
  notCheque: boolean;
  direction: ReadDirection;
  directionConfidence: number;
  paymentAccountId: string | null;
  match: ChequeMatch;
}

const unavailable = () => new ApiError('CHEQUE_READ_UNAVAILABLE', 'The cheque reader did not answer; try again');

/** The OCR read, once more on a timeout (as the receipts' job retries it). */
async function ocrRead(ocr: OcrClient, bytes: Uint8Array, mimeType: string) {
  for (let attempt = 0; ; attempt++) {
    try {
      return await ocr.read({ body: bytes, contentType: mimeType, hint: 'photo' });
    } catch (err) {
      if (err instanceof OcrReadError && err.code === 'timeout' && attempt === 0) continue;
      if (err instanceof OcrReadError && err.code === 'unreadable') throw new ApiError('VALIDATION_FAILED', 'The cheque could not be read from this photo', { reason: 'CHEQUE_UNREADABLE' });
      if (err instanceof OcrReadError && err.code === 'too_large') throw new ApiError('PAYLOAD_TOO_LARGE', 'The photo is over the reader’s limits');
      throw unavailable();
    }
  }
}

/** The fields the AI read, merged under the OCR's: what OCR read stays, the AI fills only what is empty. */
function filled(ocr: ChequeFields, ai: ChequeFields): ChequeFields {
  return { ...ai, ...ocr };
}

/** What the AI fallback did for a cheque: its fields, or none, and whether the limit (not consent or an error) is why. */
interface AiFillResult {
  fields: ChequeFields | null;
  skipped: 'limit' | null;
}

async function aiFill(deps: ChequeReadDeps, input: ChequeReadInput, stamp: UsageStamp, readId: string): Promise<AiFillResult> {
  const { model, ocr, store } = deps;
  const none: AiFillResult = { fields: null, skipped: null };
  if (!model?.readCheque) return none;
  const at = deps.now();
  const limited = async (window: 'week' | 'month'): Promise<AiFillResult> => {
    await noteAiLimitReached({ store, events: deps.limitEvents }, { organization: input.organization, window, now: at });
    return { fields: null, skipped: 'limit' };
  };
  // MUT-1647: the AI reads the photo only for an uploader who turned AI reading on (the receipts' consent, the same
  // gate); not opted in = nothing sent, nothing counted. The model is present only while RECEIPT_AI is on.
  const verdict = receiptAiGate(await loadReceiptAiGate(store, { organization: input.organization, uploaderUserId: input.userId }, at, true));
  if (!verdict.ok) return verdict.reason === 'cap' ? limited(verdict.window) : none;
  // The AI read counts against both of the payer's windows first (the month and the calendar week, one transaction);
  // at the cap nothing is sent (the fields stay empty).
  const cap = hardCapOf(stamp.plan, 'AI_READS', stamp.caps, stamp.limits) ?? 0;
  const counted = await store.usage.record(usageEvent(stamp, { kind: 'AI_READ', detail: 'FILL', entityKey: readId, organizationId: input.organization.id }, at), cap, weekCapOf(stamp.plan, 'AI_READS', stamp.limits));
  if (counted.kind === 'cap_reached') return limited(counted.window);
  try {
    const image = (await ocr.read({ body: input.bytes, contentType: input.mimeType, hint: 'photo', aiImage: 'only' })).aiImage;
    if (!image) return none;
    return { fields: await model.readCheque({ image }), skipped: null };
  } catch (err) {
    // A failed AI read, whatever threw it, leaves the OCR read as it is: the person types the rest (never an error to them).
    void err;
    return none;
  }
}

/**
 * The document of a cheque, kept as an attachment of the profile (the cheque's `imageFileId`): the file first, then its
 * row; a failure removes both. Shared by the photo read and the email intake (MUT-1483).
 */
export async function saveChequeFile(
  deps: Pick<ChequeReadDeps, 'attachments' | 'storage' | 'now'>,
  file: { organizationId: string; bytes: Uint8Array; mimeType: string; filename: string; requestId: string | null },
): Promise<string> {
  const { storage, now } = deps;
  const created = await deps.attachments.create(
    { organizationId: file.organizationId, kind: 'OTHER', filename: file.filename, mimeType: file.mimeType, sizeBytes: file.bytes.length, customerId: null, projectId: null, paymentId: null, invoiceNumber: null, invoiceDate: null, uploadedByKeyId: null, requestId: file.requestId },
    now(),
  );
  const key = storageKey(file.organizationId, created.id);
  try {
    await storage.write(key, file.bytes, file.mimeType);
    await deps.attachments.setKey(file.organizationId, created.id, key);
    await deps.attachments.complete(file.organizationId, created.id, now(), (await storage.head(key))?.generation ?? null);
  } catch {
    await storage.remove(key).catch(() => undefined);
    await deps.attachments.softDelete(file.organizationId, created.id, now()).catch(() => undefined);
    throw unavailable();
  }
  return created.id;
}

export async function ownIdentity(store: LedgerStore, organization: Organization) {
  const [accounts, issuer] = await Promise.all([store.paymentAccounts.list(organization.id, { includeArchived: false }), store.issuing.getIssuer(organization.id)]);
  return {
    bankAccounts: accounts.filter((a) => a.kind === 'BANK').map((a) => ({ id: a.id, bankCode: a.bankCode, tail: a.tail })),
    names: [issuer?.legalName, organization.name].filter((n): n is string => Boolean(n)),
  };
}

/** MUT-1827: a photo with none of the cheque's printed line read, by OCR or the AI fallback, is not a cheque. */
export function readsAsNotCheque(fields: ChequeFields): boolean {
  return !fields.number && !fields.bankCode && !fields.branch && !fields.account;
}

export async function readChequePhoto(deps: ChequeReadDeps, input: ChequeReadInput): Promise<ChequeReadResult> {
  if (input.bytes.length === 0 || input.bytes.length > MAX_ATTACHMENT_BYTES) throw new ApiError('PAYLOAD_TOO_LARGE', 'The photo is too large');
  const { store, now } = deps;
  const readId = randomUUID();
  const stamp = await input.usage();

  // Metered like a receipt scan: the conditional upsert at the payer's hard cap, the same 409 PLAN_LIMIT.
  const scanCap = hardCapOf(stamp.plan, 'SCANS', stamp.caps, stamp.limits);
  const scan = await store.usage.record(usageEvent(stamp, { kind: 'SCAN', detail: 'CHEQUE', entityKey: readId, organizationId: input.organization.id }, now()), scanCap);
  if (scan.kind === 'cap_reached') throw scanLimitError(stamp, { now: now(), canUpgrade: input.canUpgrade }, scan.used, scan.cap);

  const result = await ocrRead(deps.ocr, input.bytes, input.mimeType);
  let fields = extractCheque({ lines: result.lines });

  // The photo, kept as the payment's proof: the file first, then its row.
  const imageFileId = await saveChequeFile(deps, { organizationId: input.organization.id, bytes: input.bytes, mimeType: input.mimeType, filename: input.mimeType === 'image/png' ? 'cheque.png' : 'cheque.jpg', requestId: input.requestId });

  const missing: ChequeFieldName[] = missingRequired(fields);
  let aiRead = false;
  let aiSkipped: 'limit' | null = null;
  if (missing.length > 0) {
    const ai = await aiFill(deps, input, stamp, readId);
    aiSkipped = ai.skipped;
    if (ai.fields) {
      fields = filled(fields, ai.fields);
      aiRead = true;
    }
  }

  const own = await ownIdentity(store, input.organization);
  const verdict = classifyDirection(fields, own, deps.thresholds ?? DIRECTION_THRESHOLDS);
  // A cheque of the profile's own is paid out, not owed in: no customer to suggest for it.
  const match = verdict.direction === 'ISSUED' ? NO_MATCH : await suggestMatch(store, input.organization.id, fields);
  return { readId, imageFileId, fields, aiRead, aiSkipped, notCheque: readsAsNotCheque(fields), direction: verdict.direction, directionConfidence: Math.round(verdict.score * 100) / 100, paymentAccountId: verdict.paymentAccountId, match };
}

/** The wire's `fields` and `confidence`: strings or null, per field. */
export function wireOf(fields: ChequeFields) {
  const currency = (fields.currency?.value ?? 'ILS') as Currency;
  const values = {
    number: fields.number?.value ?? null,
    bankCode: fields.bankCode?.value ?? null,
    branch: fields.branch?.value ?? null,
    account: fields.account?.value ?? null,
    amount: fields.amountMinor ? formatMoney({ minor: BigInt(fields.amountMinor.value), currency }) : null,
    currency: (fields.currency?.value ?? null) as Currency | null,
    date: fields.date?.value ?? null,
    payeeName: fields.payeeName?.value ?? null,
    drawerName: fields.drawerName?.value ?? null,
  };
  const confidence = {
    number: fields.number?.confidence,
    bankCode: fields.bankCode?.confidence,
    branch: fields.branch?.confidence,
    account: fields.account?.confidence,
    amount: fields.amountMinor?.confidence,
    currency: fields.currency?.confidence,
    date: fields.date?.confidence,
    payeeName: fields.payeeName?.confidence,
    drawerName: fields.drawerName?.confidence,
  };
  return { values, confidence: Object.fromEntries(Object.entries(confidence).filter(([, v]) => v !== undefined)) as Record<string, number> };
}
