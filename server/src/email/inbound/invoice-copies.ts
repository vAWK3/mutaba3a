import { createHash } from 'node:crypto';
import type { AttachmentStorage } from '../../attachments/storage.js';
import { featureOnFor } from '../../features.js';
import { copiesLocalPartOf } from '../../income-invoices/copies-address.js';
import type { ArrivalNotice } from '../../income-invoices/arrival-notice.js';
import { fileCopyBody, fileCopyDocuments, type CopyDocument, type EmailIntakeDeps } from '../../income-invoices/email-intake.js';
import { invoiceInboxKindAllowed } from '../../income-invoices/gate.js';
import type { Logger } from '../../logger.js';
import { ownsProfile, profileOwnerOf } from '../../personal-profile.js';
import type { IncomeInvoiceRecord, InvoiceCopyEmailOutcome, InvoiceCopyEmailRecord, LedgerStore, Organization, UsageStamp } from '../../repositories/ports.js';
import { usageEvent } from '../../usage/event.js';
import { usageMonthOf } from '../../usage/month.js';
import { usageStampFor } from '../../usage/plan-of.js';
import { subjectKeyOf, userIdOfSubject } from '../../usage/subject.js';
import type { Mailer } from '../ports.js';
import type { ResolveTxt } from './auth.js';
import { renderBodyPdf } from './body-pdf.js';
import { checkCopiesSender } from './copies-sender.js';
import { messageIdHashOf } from './envelope.js';
import { bodyText, headerText, htmlToText, parseMime, splitMessage, toBinary, type MimePart } from './mime.js';
import { DUPLICATE_WINDOW_DAYS, HOLD_DAYS, inboundQuarantineKey, OUTCOME_ROW_DAYS } from './outcomes.js';
import { readAll, type InboundTask } from './pipeline.js';
import { splitReceipts, type SplitResult } from './split.js';
import { arrivalSubject } from './unwrap.js';

/**
 * MUT-1297 (epic MUT-1294, ADR-458): mail to a profile's copies address (`inv-…@mtb3a.cloud`) into To-review items of
 * its invoice inbox. Runs in the same Cloud Task as receipts@ mail (the job branches on RCPT TO); receipts mail never
 * reaches this code and copies mail never reaches `processInbound`.
 *
 *   header caps → the address (ON, INVOICE_COPIES on) → the door (decision 9) → the flood guard (500 a day)
 *   → the sender rule (copies-sender.ts; refused: an outcome-only NOT_ACCEPTED row, no subject)
 *   → split (PDF/JPEG/PNG) → none: the body as one unread item (NO_ATTACHMENT, unmetered), or nothing
 *   → bytes the profile holds (90 days) dropped; all known: DUPLICATE → the row (one per Message-ID per address) and
 *   the kept original → email-intake.ts under the scan cap → FILED, or held (OVER_CAP, 31 days, one notice a month).
 *
 * Counted in the log line only, never stored: refused (header caps, no Cloudflare verdict), address_off, inbox_closed,
 * flood. The log line is `invoice_copy_received` (codes and counts only), never MUT-1080's `receipt_email_received`.
 */

export interface InvoiceCopiesDeps {
  /** The store beneath the guard: a job, not a person's request. */
  store: LedgerStore;
  storage: AttachmentStorage;
  resolveTxt: ResolveTxt;
  /** INVOICE_COPIES (with INVOICE_INBOX): off, every copies address refuses mail and the job files nothing. */
  on: boolean;
  /** INVOICE_INBOX_FOR_ALL: no `invoice_inbox` grant needed. */
  forAll: boolean;
  /** The invoice reader's ask (made after the inbound routes, so read late); null leaves the read to the sweep. */
  requestRead: () => ((record: IncomeInvoiceRecord) => Promise<void>) | null;
  mailer: Mailer | null;
  /** MUT-2523: tells the owners that copies arrived. Never throws. */
  arrived?: ArrivalNotice;
  /** The portal's plans page, the held notice's button; null (no PORTAL_ORIGIN) sends no notice. */
  plansLink: string | null;
  /** ADR-811 (PAYMENTS_OPEN): absent = closed: the notice carries no way to the plans. */
  paymentsOpen?: boolean;
  logger: Logger;
  reportError: (err: unknown) => void;
  now: () => Date;
  /** Test seam; default renders with pdfmake (body-pdf.ts). */
  renderBody?: (subject: string | null, text: string) => Promise<Uint8Array>;
}

/** What the task did: a stored outcome, or one counted in the log line only. */
export type CopyOutcome = Exclude<InvoiceCopyEmailOutcome, 'RECEIVED'> | 'REFUSED' | 'ADDRESS_OFF' | 'INBOX_CLOSED' | 'FLOOD' | 'UNREADABLE';

/** Decision 8: at most this many emails a day per address. */
export const COPIES_PER_ADDRESS_PER_DAY = 500;
/** A task that died between the row and the filing is filed again from its kept original after this long. */
export const COPIES_STUCK_AFTER_MS = 15 * 60_000;

const DAY_MS = 86_400_000;

export const invoiceCopyOriginalKey = (organizationId: string, id: string): string => `org/${organizationId}/invoice-copies/${id}.eml`;

export interface CopyReceivedLine {
  event: 'invoice_copy_received';
  outcome: Lowercase<CopyOutcome>;
  attachments: number;
  items: number;
  reason?: string;
}

export function copyReceivedLine(outcome: CopyOutcome, facts: { attachments?: number; items?: number; reason?: string } = {}): CopyReceivedLine {
  return { event: 'invoice_copy_received', outcome: outcome.toLowerCase() as Lowercase<CopyOutcome>, attachments: facts.attachments ?? 0, items: facts.items ?? 0, ...(facts.reason ? { reason: facts.reason } : {}) };
}

function log(deps: InvoiceCopiesDeps, outcome: CopyOutcome, facts: Parameters<typeof copyReceivedLine>[1] = {}): CopyOutcome {
  deps.logger.info(copyReceivedLine(outcome, facts), 'invoice_copy_received');
  return outcome;
}

/**
 * Decision 5, at the webhook: `not_copies` for any other recipient (receipts@'s path), `refuse` for a copies address
 * that is unknown, off, replaced, whose inbox is closed (decision 9's door, MUT-1342), or while INVOICE_COPIES is off (410, the Worker answers SMTP 550), else `accept`.
 */
export async function copiesRecipient(store: LedgerStore, on: boolean, to: string, forAll = false): Promise<'not_copies' | 'accept' | 'refuse'> {
  const local = copiesLocalPartOf(to);
  if (!local) return 'not_copies';
  if (!on) return 'refuse';
  const address = await store.invoiceCopies.addressByLocalPart(local);
  if (address?.status !== 'ON') return 'refuse';
  // MUT-1342: the door (decision 9) at intake too, so mail to a closed inbox bounces (SMTP 550) instead of being taken.
  const organization = await store.organizations.getById(address.organizationId);
  if (!organization) return 'refuse';
  return (await doorOwner({ store, forAll }, address.ownerUserId, organization)) ? 'accept' : 'refuse';
}

/**
 * Decision 9: the person the profile's items are filed for: the address's owner while they still own or co-own the
 * profile, else the profile's owner; null when the inbox is closed (not a Business profile, nobody, or no grant).
 */
async function doorOwner(deps: Pick<InvoiceCopiesDeps, 'store' | 'forAll'>, addressOwnerUserId: string | null, organization: Organization): Promise<string | null> {
  if (!invoiceInboxKindAllowed(organization)) return null;
  let owner: string | null = null;
  if (addressOwnerUserId) {
    const membership = await deps.store.memberships.find(addressOwnerUserId, organization.id);
    if (ownsProfile(organization, addressOwnerUserId, membership?.role ?? null)) owner = addressOwnerUserId;
  }
  owner ??= profileOwnerOf(organization);
  if (!owner) return null;
  // MUT-1339: a person the operator switched off (`invoice_inbox_off`) has no door, with the inbox for everyone too.
  if (!(await featureOnFor(deps.store, owner, 'invoice_inbox', deps.forAll))) return null;
  return owner;
}

interface Parsed {
  documents: CopyDocument[];
  /** No attachment at all and a body: the body as one PDF. */
  body: CopyDocument | null;
  split: SplitResult;
  subject: string | null;
}

async function parsedOf(deps: Pick<InvoiceCopiesDeps, 'renderBody'>, raw: Uint8Array): Promise<Parsed> {
  const msg = splitMessage(toBinary(raw));
  const root: MimePart = parseMime(msg);
  const subject = arrivalSubject(headerText(msg, 'subject'));
  const split = splitReceipts(root);
  const documents = split.receipts.map((r) => ({ filename: r.filename, mimeType: r.mimeType, bytes: r.bytes, sha256: r.sha256 }));
  // Decision 11: attachments too large or of another kind file nothing (shown as No attachment, with the count not added).
  if (documents.length > 0 || split.tooLarge + split.ignored > 0) return { documents, body: null, split, subject };
  const text = (bodyText(root, 'plain') ?? htmlToText(bodyText(root, 'html') ?? '')).trim();
  if (text === '') return { documents, body: null, split, subject };
  const bytes = await (deps.renderBody ?? renderBodyPdf)(headerText(msg, 'subject'), text);
  return { documents, body: { filename: 'email.pdf', mimeType: 'application/pdf', bytes, sha256: createHash('sha256').update(bytes).digest('hex') }, split, subject };
}

/** Drops documents whose bytes the profile already holds in the inbox (90 days). */
async function withoutKnown(deps: InvoiceCopiesDeps, organizationId: string, documents: CopyDocument[], now: Date): Promise<CopyDocument[]> {
  if (documents.length === 0) return documents;
  const known = await deps.store.incomeInvoices.existingContentHashes(organizationId, documents.map((d) => d.sha256), new Date(now.getTime() - DUPLICATE_WINDOW_DAYS * DAY_MS));
  return documents.filter((d) => !known.has(d.sha256));
}

const intakeDeps = (deps: InvoiceCopiesDeps): EmailIntakeDeps => ({ store: deps.store, storage: deps.storage, requestRead: deps.requestRead(), reportError: deps.reportError });

const stampFor = (deps: InvoiceCopiesDeps, organization: Organization, ownerUserId: string): Promise<UsageStamp> =>
  usageStampFor(deps.store, { organization, principal: { kind: 'job' }, actorUserId: ownerUserId }, deps.now());

/** One notice a month per payer (a MAIL_SENT usage event keyed by payer and month is the marker). Best effort. */
async function heldNoticeOnce(deps: InvoiceCopiesDeps, organization: Organization, stamp: UsageStamp, ownerUserId: string): Promise<void> {
  if (!deps.mailer || !deps.plansLink) return;
  const now = deps.now();
  const month = usageMonthOf(now);
  try {
    const payerId = userIdOfSubject(subjectKeyOf(organization)) ?? profileOwnerOf(organization) ?? ownerUserId;
    const recorded = await deps.store.usage.record(usageEvent(stamp, { kind: 'MAIL_SENT', detail: null, entityKey: `invoice-copies-held:${payerId}:${month}`, organizationId: organization.id }, now), null);
    if (recorded.kind !== 'recorded') return;
    const payer = await deps.store.users.getById(payerId);
    if (!payer) return;
    const held = (await deps.store.invoiceCopies.listHeld({ subjectKey: subjectKeyOf(organization) }, now, 500)).length;
    const [y, m] = month.split('-').map(Number) as [number, number];
    const until = m === 12 ? { year: y + 1, month: 1, day: 1 } : { year: y, month: m + 1, day: 1 };
    await deps.mailer.send({ to: payer.email, template: 'invoice-copies-held', locale: payer.locale, vars: { held: Math.max(held, 1), until, plansLink: deps.paymentsOpen ? deps.plansLink : null }, idempotencyKey: `invoice-copies-held:${payerId}:${month}` });
  } catch (err) {
    deps.reportError(err);
  }
}

type FileStage = { outcome: 'FILED' | 'NO_ATTACHMENT'; items: number } | { outcome: 'OVER_CAP' | 'DUPLICATE' } | { outcome: 'NOT_OPEN'; current: InvoiceCopyEmailRecord | null };

async function dropOriginal(deps: InvoiceCopiesDeps, row: InvoiceCopyEmailRecord, outcome: InvoiceCopyEmailOutcome): Promise<void> {
  if (!row.rawStorageKey) return;
  await deps.store.invoiceCopies.settle(row.id, { outcome, from: [outcome], rawStorageKey: null }, deps.now());
  await deps.storage.remove(row.rawStorageKey).catch(deps.reportError);
}

/** The file stage shared by the task (from RECEIVED), the release (from OVER_CAP) and the stuck-row retry (RECEIVED). */
async function fileRow(deps: InvoiceCopiesDeps, row: InvoiceCopyEmailRecord, organization: Organization, ownerUserId: string, parsed: Parsed, from: 'RECEIVED' | 'OVER_CAP'): Promise<FileStage> {
  const now = deps.now();
  if (parsed.documents.length === 0) {
    if (parsed.body) {
      const done = await fileCopyBody(intakeDeps(deps), { emailId: row.id, organizationId: organization.id, uploadedByUserId: ownerUserId, document: parsed.body, from: [from], at: now });
      if (done.kind !== 'filed') return { outcome: 'NOT_OPEN', current: done.kind === 'not_open' ? done.email : null };
      await dropOriginal(deps, row, 'NO_ATTACHMENT');
      await deps.arrived?.(organization.id, now);
      return { outcome: 'NO_ATTACHMENT', items: done.items.length };
    }
    await deps.store.invoiceCopies.settle(row.id, { outcome: 'NO_ATTACHMENT', from: [from], rawStorageKey: null }, now);
    if (row.rawStorageKey) await deps.storage.remove(row.rawStorageKey).catch(deps.reportError);
    return { outcome: 'NO_ATTACHMENT', items: 0 };
  }
  const fresh = await withoutKnown(deps, organization.id, parsed.documents, now);
  if (fresh.length === 0) {
    await deps.store.invoiceCopies.settle(row.id, { outcome: 'DUPLICATE', from: [from], rawStorageKey: null }, now);
    if (row.rawStorageKey) await deps.storage.remove(row.rawStorageKey).catch(deps.reportError);
    return { outcome: 'DUPLICATE' };
  }
  const usage = await stampFor(deps, organization, ownerUserId);
  const done = await fileCopyDocuments(intakeDeps(deps), { emailId: row.id, organizationId: organization.id, uploadedByUserId: ownerUserId, documents: fresh, usage, from: [from], at: now });
  if (done.kind === 'filed') {
    await dropOriginal(deps, row, 'FILED');
    await deps.arrived?.(organization.id, now);
    return { outcome: 'FILED', items: done.items.length };
  }
  if (done.kind === 'not_open') return { outcome: 'NOT_OPEN', current: done.email };
  if (from === 'RECEIVED') {
    await deps.store.invoiceCopies.settle(row.id, { outcome: 'OVER_CAP', from: ['RECEIVED'], heldUntil: new Date(now.getTime() + HOLD_DAYS * DAY_MS) }, now);
    await heldNoticeOnce(deps, organization, usage, ownerUserId);
  }
  return { outcome: 'OVER_CAP' };
}

/** The Cloud Task's work for one stored copy. Throws only for a failure worth retrying (storage, database). */
export async function processInvoiceCopy(deps: InvoiceCopiesDeps, task: InboundTask): Promise<CopyOutcome> {
  const outcome = await processInner(deps, task);
  await deps.storage.remove(inboundQuarantineKey(task.id)).catch(deps.reportError);
  return outcome;
}

async function processInner(deps: InvoiceCopiesDeps, task: InboundTask): Promise<CopyOutcome> {
  const now = deps.now();
  const msg = splitMessage(toBinary(task.raw));
  // MUT-1140: a header block past the caps is refused before anything is read from it.
  if (msg.refused) return log(deps, 'REFUSED', { reason: msg.refused.toLowerCase() });
  // The address again: it may have been switched off since the webhook answered.
  const local = copiesLocalPartOf(task.envelope.to);
  const address = deps.on && local ? await deps.store.invoiceCopies.addressByLocalPart(local) : null;
  if (!address || address.status !== 'ON') return log(deps, 'ADDRESS_OFF');
  const organization = await deps.store.organizations.getById(address.organizationId);
  const owner = organization ? await doorOwner(deps, address.ownerUserId, organization) : null;
  if (!organization || !owner) return log(deps, 'INBOX_CLOSED');
  if ((await deps.store.invoiceCopies.countSince(address.id, new Date(now.getTime() - DAY_MS))) >= COPIES_PER_ADDRESS_PER_DAY) return log(deps, 'FLOOD');

  const messageId = headerText(msg, 'message-id');
  const base = {
    id: task.id,
    organizationId: organization.id,
    addressId: address.id,
    // The Worker's signed hash when there is one, else ours. No Message-ID: no dedupe (every such mail is its own).
    messageIdHash: task.messageIdHash ?? messageIdHashOf(messageId),
    dedupe: messageId !== null,
    subjectKey: subjectKeyOf(organization),
    receivedAt: now,
  };

  if (!task.trustFrom) {
    const verdict = await checkCopiesSender(msg, deps.resolveTxt);
    if (verdict.kind === 'refuse') {
      // Not a Cloudflare delivery: counted only (ADR-390). Otherwise a row with the time and no subject (decision 8).
      if (verdict.reason === 'no_cloudflare_verdict') return log(deps, 'REFUSED', { reason: verdict.reason });
      await deps.store.invoiceCopies.startEmail({ ...base, dedupe: false, outcome: 'NOT_ACCEPTED', subject: null, ignoredCount: 0, rawStorageKey: null }, now);
      return log(deps, 'NOT_ACCEPTED', { reason: verdict.reason });
    }
  }

  const parsed = await parsedOf(deps, task.raw);
  const facts = { attachments: parsed.split.attachments };
  const row = { ...base, subject: parsed.subject, ignoredCount: parsed.split.ignored + parsed.split.tooLarge };

  /** A second Message-ID to this address (a provider retry under a new quarantine id): one DUPLICATE row, nothing filed. */
  const repeated = async () => {
    await deps.store.invoiceCopies.startEmail({ ...row, dedupe: false, outcome: 'DUPLICATE', rawStorageKey: null }, now);
    return log(deps, 'DUPLICATE', { ...facts, reason: 'message_id' });
  };

  if (parsed.documents.length === 0 && !parsed.body) {
    const started = await deps.store.invoiceCopies.startEmail({ ...row, outcome: 'NO_ATTACHMENT', rawStorageKey: null }, now);
    if (started.kind === 'exists' && started.email.id !== task.id) return repeated();
    return log(deps, 'NO_ATTACHMENT', facts);
  }
  if (parsed.documents.length > 0 && (await withoutKnown(deps, organization.id, parsed.documents, now)).length === 0) {
    const started = await deps.store.invoiceCopies.startEmail({ ...row, outcome: 'DUPLICATE', rawStorageKey: null }, now);
    if (started.kind === 'exists' && started.email.id !== task.id) return repeated();
    return log(deps, 'DUPLICATE', { ...facts, reason: 'bytes' });
  }

  // The original is kept under the profile before the row names it (copied inside the bucket, never through us).
  const rawStorageKey = invoiceCopyOriginalKey(organization.id, task.id);
  await deps.storage.copy(inboundQuarantineKey(task.id), rawStorageKey);
  const started = await deps.store.invoiceCopies.startEmail({ ...row, outcome: 'RECEIVED', rawStorageKey }, now);
  if (started.kind === 'exists' && started.email.id !== task.id) {
    await deps.storage.remove(rawStorageKey).catch(deps.reportError);
    return repeated();
  }
  if (started.email.outcome !== 'RECEIVED') return log(deps, started.email.outcome as CopyOutcome, { ...facts, reason: 'retry' });

  const filed = await fileRow(deps, started.email, organization, owner, parsed, 'RECEIVED');
  if (filed.outcome === 'NOT_OPEN') return log(deps, (filed.current?.outcome ?? 'UNREADABLE') as CopyOutcome, { ...facts, reason: 'raced' });
  return log(deps, filed.outcome, { ...facts, ...('items' in filed ? { items: filed.items } : {}) });
}

/** Parses a kept original and files it again (a release from OVER_CAP, or a stuck RECEIVED row). */
async function refile(deps: InvoiceCopiesDeps, row: InvoiceCopyEmailRecord, from: 'RECEIVED' | 'OVER_CAP'): Promise<FileStage | 'gone' | 'closed'> {
  const organization = await deps.store.organizations.getById(row.organizationId);
  const raw = row.rawStorageKey ? await readAll(await deps.storage.read(row.rawStorageKey)) : null;
  if (!organization || !raw) {
    await deps.store.invoiceCopies.settle(row.id, { outcome: 'EXPIRED', from: [from], rawStorageKey: null }, deps.now());
    return 'gone';
  }
  // The mail was accepted while the address was on; whoever owns the profile's address now files it. A closed door
  // (grant revoked, owner gone, INVOICE_COPIES off) keeps it held until it expires.
  const live = await deps.store.invoiceCopies.liveAddress(organization.id);
  const owner = deps.on ? await doorOwner(deps, live?.ownerUserId ?? null, organization) : null;
  if (!owner) return 'closed';
  return fileRow(deps, row, organization, owner, await parsedOf(deps, new Uint8Array(raw)), from);
}

export interface CopiesUpkeepSummary {
  retried: number;
  filed: number;
  stillHeld: number;
  expired: number;
  rowsDeleted: number;
}

/**
 * Decision 10 and 12, in the invoice sweep (every 5 minutes): file stuck RECEIVED rows from their kept original, file
 * held mail oldest first while the payer has room (a payer at the cap is skipped for the rest of the run), expire holds
 * past 31 days (their .eml deleted), and drop rows past 30 days. Never throws.
 */
export async function invoiceCopiesUpkeep(deps: InvoiceCopiesDeps, limit = 200): Promise<CopiesUpkeepSummary> {
  const summary: CopiesUpkeepSummary = { retried: 0, filed: 0, stillHeld: 0, expired: 0, rowsDeleted: 0 };
  const guarded = async <T>(work: () => Promise<T>): Promise<T | null> => work().catch((err: unknown) => (deps.reportError(err), null));

  for (const row of (await guarded(() => deps.store.invoiceCopies.listStuck(new Date(deps.now().getTime() - COPIES_STUCK_AFTER_MS), limit))) ?? []) {
    if (await guarded(() => refile(deps, row, 'RECEIVED'))) summary.retried += 1;
  }
  const full = new Set<string>();
  for (const row of (await guarded(() => deps.store.invoiceCopies.listHeld({}, deps.now(), limit))) ?? []) {
    if (full.has(row.subjectKey)) {
      summary.stillHeld += 1;
      continue;
    }
    const r = await guarded(() => refile(deps, row, 'OVER_CAP'));
    if (r === 'gone') summary.expired += 1;
    else if (r === null || r === 'closed') summary.stillHeld += 1;
    else if (r.outcome === 'FILED' || r.outcome === 'NO_ATTACHMENT') {
      summary.filed += 1;
      deps.logger.info(copyReceivedLine(r.outcome, { items: r.items, reason: 'released' }), 'invoice_copy_received');
    } else if (r.outcome === 'OVER_CAP') {
      full.add(row.subjectKey);
      summary.stillHeld += 1;
    }
  }
  for (const row of (await guarded(() => deps.store.invoiceCopies.listHeldExpired(deps.now(), limit))) ?? []) {
    const done = await guarded(() => deps.store.invoiceCopies.settle(row.id, { outcome: 'EXPIRED', from: ['OVER_CAP'], rawStorageKey: null }, deps.now()));
    if (!done) continue;
    if (row.rawStorageKey) await deps.storage.remove(row.rawStorageKey).catch(deps.reportError);
    deps.logger.info(copyReceivedLine('EXPIRED'), 'invoice_copy_received');
    summary.expired += 1;
  }
  summary.rowsDeleted = (await guarded(() => deps.store.invoiceCopies.deleteRowsBefore(new Date(deps.now().getTime() - OUTCOME_ROW_DAYS * DAY_MS)))) ?? 0;
  return summary;
}
