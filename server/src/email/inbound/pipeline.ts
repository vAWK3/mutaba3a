import { createHash } from 'node:crypto';
import { todayFor } from '../../agreements/compose.js';
import type { AttachmentStorage } from '../../attachments/storage.js';
import { featureOnFor } from '../../features.js';
import type { Logger } from '../../logger.js';
import { profileOwnerOf } from '../../personal-profile.js';
import { liveSenderFor } from '../../receipt-email/access.js';
import { accountEmailSenderFor, senderProfileOf } from '../../receipt-email/account-sender.js';
import { GMAIL_CONFIRMATION_TTL_MS, type GmailConfirmationBox } from '../../receipt-email/gmail-confirmations.js';
import { senderEmailKey } from '../../receipt-email/senders.js';
import { readSchemaOrder } from '../../receipts/extract/schema-order.js';
import { readShopOrder } from '../../receipts/extract/shops/index.js';
import { layoutHashOfHtml, senderDomainOf } from '../../receipts/fingerprint.js';
import { intakeDocuments, type IntakeDocument } from '../../receipts/intake.js';
import type { ReceiptReadTrigger } from '../../receipts/reading/reader.js';
import type { InboundEmailMode, InboundEmailRecord, LedgerStore, Organization, ReceiptEmailSenderRecord, ReceiptSuggestion, SuggestedField, UsageStamp } from '../../repositories/ports.js';
import { EMAIL_RECEIPT_PLANS, type EmailReceiptsConfig } from '../../routes/receipt-email.js';
import { usageEvent } from '../../usage/event.js';
import { usageMonthOf } from '../../usage/month.js';
import { payerPlanOf, usageStampFor } from '../../usage/plan-of.js';
import { subjectKeyOf, userIdOfSubject } from '../../usage/subject.js';
import type { Mailer } from '../ports.js';
import { attribute, gmailForwarder, parseGmailConfirmation, type Envelope } from './attribute.js';
import { fromAddress, type ResolveTxt } from './auth.js';
import { renderBodyPdf } from './body-pdf.js';
import { messageIdHashOf } from './envelope.js';
import { bodyText, firstHeader, htmlToText, parseMime, splitMessage, toBinary, unfold, type Message, type MimePart } from './mime.js';
import {
  DUPLICATE_WINDOW_DAYS,
  HOLD_DAYS,
  inboundEnvelopeKey,
  inboundOriginalKey,
  inboundQuarantineKey,
  OUTCOME_ROW_DAYS,
  receivedLine,
  type InboundOutcome,
} from './outcomes.js';
import { classify, isNotAPurchase, type Classification } from './classify.js';
import { splitReceipts, type SplitResult } from './split.js';
import { arrivalSubject, unwrapOriginal, type Original } from './unwrap.js';

/**
 * MUT-1073 (epic MUT-1067, ADR-390): an inbound email into To-review receipts, once, safely. Runs in the Cloud Task
 * (POST /jobs/v1/email/inbound) on the raw bytes the webhook stored first; the release and the clean-up reuse its
 * file stage.
 *
 *   attribute (D3) → liveSenderFor (MUT-1072: VERIFIED, owner can still write) → the person's door (EMAIL_RECEIPTS,
 *   their grant or ALL_PAID) → the person's switch (MUT-1141, off: TURNED_OFF, nothing stored) → the payer's plan (Solo, Business, Firm; else NO_PLAN, nothing stored, one notice a month)
 *   → split (PDF/JPEG/PNG; body-only → the body as a PDF until MUT-1074) → same bytes within 90 days = DUPLICATE
 *   → the row (one per Message-ID per profile) and the kept .eml → intakeDocuments under the cap → FILED, or HELD
 *   (OVER_CAP, 31 days, one notice a month), filed oldest first by releaseHeldEmails on the 1st or after an upgrade.
 *
 * Nothing is stored for mail no live sender sent (ticket AC10): no row, no .eml, a count in the log line only.
 */

export interface InboundPipelineDeps {
  /** The store beneath the guard: a job, not a person's request. */
  store: LedgerStore;
  storage: AttachmentStorage;
  resolveTxt: ResolveTxt;
  config: EmailReceiptsConfig;
  accountantAccess: boolean;
  /** MUT-2856 (MALAFAT_MONEY_RIGHTS): somebody who only sees a business's money files nothing into it. */
  moneyRights?: boolean;
  /** MUT-1088: Gmail automatic forwards (EMAIL_RECEIPTS_AUTO_FORWARD, default on). */
  autoForward: boolean;
  /** MUT-1088: seals Gmail's confirmation link; null (no key) keeps none and sends no notice. */
  gmailConfirmations: GmailConfirmationBox | null;
  /** MUT-1088: the portal's receipts page, the Gmail notice's button; null (no PORTAL_ORIGIN) sends no notice. */
  receiptsLink: string | null;
  reading?: ReceiptReadTrigger | null;
  mailer: Mailer | null;
  /** The portal's plans page, for the two notices; null (no PORTAL_ORIGIN) sends none. */
  plansLink: string | null;
  /** ADR-811 (PAYMENTS_OPEN): absent = closed: the notices carry no way to the plans. */
  paymentsOpen?: boolean;
  logger: Logger;
  reportError: (err: unknown) => void;
  now: () => Date;
  /** Test seam; default renders with pdfmake (body-pdf.ts). */
  renderBody?: (subject: string | null, text: string) => Promise<Uint8Array>;
}

export interface InboundTask {
  /** The quarantine id the webhook gave the mail: the row's id too. */
  id: string;
  envelope: { from: string; to: string };
  /** The Worker's signed SHA-256 of the Message-ID. */
  messageIdHash?: string;
  raw: Uint8Array;
  /**
   * Dev-inbound only (refused in production): trust the From as if DMARC and the signed-To rule passed, so QA can feed
   * fixture mail without DNS. The sender must still be live.
   */
  trustFrom?: boolean;
}

const DAY_MS = 86_400_000;

function log(deps: InboundPipelineDeps, outcome: InboundOutcome, facts: Parameters<typeof receivedLine>[1] = {}): InboundOutcome {
  deps.logger.info(receivedLine(outcome, facts), 'receipt_email_received');
  return outcome;
}

export async function readAll(stream: ReadableStream<Uint8Array> | null): Promise<Buffer | null> {
  if (!stream) return null;
  const chunks: Uint8Array[] = [];
  const reader = stream.getReader();
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    if (value) chunks.push(value);
  }
  return Buffer.concat(chunks);
}

/** The documents an email files: its receipts (an attached HTML page drawn as a PDF, ADR-783, MUT-2593), or (no attachment at all) its body as one PDF. */
export async function documentsOf(deps: Pick<InboundPipelineDeps, 'renderBody'>, root: MimePart, original: Original): Promise<{ documents: IntakeDocument[]; split: SplitResult; body?: { text: string; html: string | null } }> {
  const split = splitReceipts(root, { html: true });
  const render = deps.renderBody ?? renderBodyPdf;
  const documents: IntakeDocument[] = split.receipts.map((r) => ({ filename: r.filename, mimeType: r.mimeType, bytes: r.bytes, sha256: r.sha256 }));
  for (const page of split.pages) {
    documents.push({ filename: page.filename, mimeType: 'application/pdf', bytes: await render(page.filename.replace(/\.pdf$/, ''), page.text), sha256: page.sha256 });
  }
  if (documents.length > 0) return { documents, split };
  // MUT-1074 takes body-only mail over; until then (AC12) the body itself, rendered, with empty fields. A message whose
  // attachments were all over 10 MB has no body receipt: the person sees "too large", not a page of quoted text.
  if (split.tooLarge > 0) return { documents: [], split };
  const text = (bodyText(root, 'plain') ?? htmlToText(bodyText(root, 'html') ?? '')).trim();
  if (text === '') return { documents: [], split };
  const bytes = await render(original.subject, text);
  const html = bodyText(root, 'html');
  return { documents: [{ filename: 'email.pdf', mimeType: 'application/pdf', bytes, sha256: createHash('sha256').update(bytes).digest('hex'), layoutHash: html ? layoutHashOfHtml(html) : null }], split, body: { text, html } };
}

/** Drops documents whose bytes the profile already holds (90 days); the same file forwarded twice files once. */
async function withoutKnown(deps: InboundPipelineDeps, organizationId: string, documents: IntakeDocument[], now: Date): Promise<IntakeDocument[]> {
  if (documents.length === 0) return documents;
  const known = await deps.store.expenseReceipts.existingContentHashes(organizationId, documents.map((d) => d.sha256), new Date(now.getTime() - DUPLICATE_WINDOW_DAYS * DAY_MS));
  return documents.filter((d) => !known.has(d.sha256));
}

/** The person's door: the deploy flag, then their `email_receipts` grant unless ALL_PAID. */
async function doorOpen(deps: InboundPipelineDeps, userId: string): Promise<boolean> {
  if (!deps.config.on) return false;
  return featureOnFor(deps.store, userId, 'email_receipts', deps.config.allPaid);
}

function payerOf(organization: Organization, fallbackUserId: string): string {
  return userIdOfSubject(subjectKeyOf(organization)) ?? profileOwnerOf(organization) ?? fallbackUserId;
}

/**
 * One notice a month per payer and kind (ticket AC6/AC7): a MAIL_SENT usage event keyed by kind, payer and month is the
 * marker (the ledger's (kind, entityKey) uniqueness), so a burst of forwards sends one mail. Best effort.
 */
async function noticeOnce(deps: InboundPipelineDeps, kind: 'cap' | 'no_plan', organization: Organization, stamp: UsageStamp, fallbackUserId: string, vars: { used: number; cap: number } | null): Promise<void> {
  if (!deps.mailer || !deps.plansLink) return;
  const plansLink = deps.paymentsOpen ? deps.plansLink : null;
  const now = deps.now();
  const month = usageMonthOf(now);
  try {
    const payerId = payerOf(organization, fallbackUserId);
    const recorded = await deps.store.usage.record(usageEvent(stamp, { kind: 'MAIL_SENT', detail: null, entityKey: `receipt-email-${kind}:${payerId}:${month}`, organizationId: organization.id }, now), null);
    if (recorded.kind !== 'recorded') return;
    const payer = await deps.store.users.getById(payerId);
    if (!payer) return;
    const [y, m] = month.split('-').map(Number) as [number, number];
    const next = m === 12 ? { year: y + 1, month: 1, day: 1 } : { year: y, month: m + 1, day: 1 };
    if (kind === 'cap' && vars) {
      await deps.mailer.send({
        to: payer.email,
        template: 'receipt-email-cap-reached',
        locale: payer.locale,
        vars: { used: vars.used, cap: vars.cap, month: { year: y, month: m }, until: next, plansLink },
        idempotencyKey: `receipt-email-cap:${payerId}:${month}`,
      });
    } else if (kind === 'no_plan') {
      await deps.mailer.send({ to: payer.email, template: 'receipt-email-no-plan', locale: payer.locale, vars: { plansLink }, idempotencyKey: `receipt-email-no-plan:${payerId}:${month}` });
    }
  } catch (err) {
    deps.reportError(err);
  }
}

async function removeQuarantine(deps: InboundPipelineDeps, id: string): Promise<void> {
  await deps.storage.remove(inboundQuarantineKey(id)).catch(deps.reportError);
  await deps.storage.remove(inboundEnvelopeKey(id)).catch(deps.reportError);
}

async function stampFor(deps: InboundPipelineDeps, organization: Organization, userId: string): Promise<UsageStamp> {
  return usageStampFor(deps.store, { organization, principal: { kind: 'job' }, actorUserId: userId }, deps.now());
}

type FileStage = { outcome: 'FILED'; receipts: number } | { outcome: 'OVER_CAP'; used: number; cap: number } | { outcome: 'DUPLICATE' } | { outcome: 'NOT_OPEN'; current: InboundEmailRecord | null };

/** The file stage shared by the task, the release (from OVER_CAP) and the stuck-row retry (from RECEIVED). */
async function fileRow(deps: InboundPipelineDeps, row: InboundEmailRecord, organization: Organization, documents: IntakeDocument[], from: readonly ('RECEIVED' | 'OVER_CAP')[], senderDomain: string | null): Promise<FileStage> {
  const now = deps.now();
  const fresh = await withoutKnown(deps, organization.id, documents, now);
  if (fresh.length === 0) {
    await deps.store.inboundEmails.settle(row.id, { outcome: 'DUPLICATE', from, rawStorageKey: null }, now);
    if (row.rawStorageKey) await deps.storage.remove(row.rawStorageKey).catch(deps.reportError);
    return { outcome: 'DUPLICATE' };
  }
  const usage = await stampFor(deps, organization, row.userId);
  const receivedOn = todayFor(organization, row.originalDate ?? row.receivedAt);
  const result = await intakeDocuments(
    { store: deps.store, storage: deps.storage, reading: deps.reading ?? null, reportError: deps.reportError },
    { organization, inboundEmailId: row.id, uploadedByUserId: row.userId, receivedOn, documents: fresh, usage, mode: row.mode, from, requestId: null, at: now, senderDomain },
  );
  if (result.kind === 'filed') return { outcome: 'FILED', receipts: result.receipts.length };
  if (result.kind === 'not_open') return { outcome: 'NOT_OPEN', current: result.email };
  if (row.outcome !== 'OVER_CAP') {
    await deps.store.inboundEmails.settle(row.id, { outcome: 'OVER_CAP', from: ['RECEIVED'], heldUntil: new Date(now.getTime() + HOLD_DAYS * DAY_MS) }, now);
    await noticeOnce(deps, 'cap', organization, usage, row.userId, { used: result.used, cap: result.cap });
  }
  return { outcome: 'OVER_CAP', used: result.used, cap: result.cap };
}

/** The Cloud Task's work for one stored email. Throws only for a failure worth retrying (storage, database). */
export async function processInbound(deps: InboundPipelineDeps, task: InboundTask): Promise<InboundOutcome> {
  const outcome = await processInner(deps, task);
  await removeQuarantine(deps, task.id);
  return outcome;
}

async function processInner(deps: InboundPipelineDeps, task: InboundTask): Promise<InboundOutcome> {
  const now = deps.now();
  const msg = splitMessage(toBinary(task.raw));
  // MUT-1140: a header block past the caps is refused before anything is read from it (counted, never stored).
  if (msg.refused) return log(deps, 'REFUSED', { reason: msg.refused.toLowerCase() });
  // MUT-1297: the intake may be on for invoice copies alone; receipts@ mail then files nothing (counted).
  if (!deps.config.on) return log(deps, 'REFUSED', { reason: 'off' });
  const access = { accountantAccess: deps.accountantAccess, moneyRights: deps.moneyRights ?? false };
  // MUT-1304: no sender row holds the address: it may be an account's own verified sign-in email (made on the spot).
  const liveSender = async (key: string, address?: string) =>
    (await liveSenderFor(deps.store, key, now, access)) ?? (address ? accountEmailSenderFor(deps.store, address, now, access, (userId) => doorOpen(deps, userId)) : null);

  let sender: ReceiptEmailSenderRecord;
  let mode: InboundEmailMode;
  let note: { reason?: string; signed?: string[] | undefined } = {};
  if (task.trustFrom) {
    const trusted = await trustedSender(msg, task.envelope, liveSender);
    if (trusted.kind === 'none') return log(deps, 'UNKNOWN_SENDER', { reason: 'dev_inbound' });
    if (trusted.kind === 'gmail_confirmation') return keepGmailConfirmation(deps, task, msg, trusted.sender, trusted.confirmation);
    sender = trusted.sender;
    mode = trusted.mode;
  } else {
    const who = await attribute(msg, task.envelope, { resolveTxt: deps.resolveTxt, liveSender, autoForward: deps.autoForward, now });
    if (who.outcome === 'GMAIL_CONFIRMATION') return keepGmailConfirmation(deps, task, msg, who.sender, who);
    if (who.outcome === 'NOT_ADDRESSED') return log(deps, 'NOT_ADDRESSED', { reason: who.reason, signed: who.signed });
    if (who.outcome !== 'FILE') return log(deps, who.outcome, { reason: who.reason });
    sender = who.sender;
    mode = who.mode;
    if (who.toUnsigned) note = { reason: 'to_unsigned', signed: who.signed };
  }

  if (!(await doorOpen(deps, sender.userId))) return log(deps, 'UNKNOWN_SENDER', { mode, reason: 'door_closed' });
  // MUT-1141: the person switched receipts by email off: nothing stored, no notice, nothing filed.
  if (!(await deps.store.receiptEmailSenders.enabledOf(sender.userId))) return log(deps, 'TURNED_OFF', { mode });
  const organization = await senderProfileOf(deps.store, sender, access);
  if (!organization) return log(deps, 'UNKNOWN_SENDER', { mode, reason: 'profile_gone' });

  const plan = await payerPlanOf(deps.store, organization, now);
  if (!EMAIL_RECEIPT_PLANS.has(plan)) {
    await noticeOnce(deps, 'no_plan', organization, await stampFor(deps, organization, sender.userId), sender.userId, null);
    return log(deps, 'NO_PLAN', { mode });
  }

  const root = parseMime(msg);
  const original = unwrapOriginal(msg, root);
  const { documents, split, body } = await documentsOf(deps, root, original);
  const ignoredCount = split.ignored + split.tooLarge;
  const facts = { mode, attachments: split.attachments, ...note };
  const base = {
    id: task.id,
    userId: sender.userId,
    organizationId: organization.id,
    senderId: sender.id,
    // The Worker's signed hash when there is one (the same header, hashed before any parsing), else ours.
    messageIdHash: task.messageIdHash ?? messageIdHashOf(firstHeader(msg, 'message-id') ? unfold(firstHeader(msg, 'message-id')!.value) : null),
    subjectKey: subjectKeyOf(organization),
    mode,
    subject: arrivalSubject(original.subject),
    originalDate: original.date,
    ignoredCount,
    shop: null as string | null,
    orderRefHash: null as string | null,
    receivedAt: now,
  };

  if (documents.length === 0) {
    await deps.store.inboundEmails.start({ ...base, dedupe: true, outcome: 'NO_RECEIPT', rawStorageKey: null }, now);
    return log(deps, 'NO_RECEIPT', facts);
  }

  // MUT-1074: a body-only email is sorted by shop and kind first. A known shop's shipping, delivery or cancellation
  // email files nothing; the same order's confirmation and payment emails file once.
  if (body) {
    const read = readBody(original, body, todayFor(organization, original.date ?? now));
    if (isNotAPurchase(read.classification)) {
      await deps.store.inboundEmails.start({ ...base, dedupe: true, outcome: 'NOT_A_PURCHASE', rawStorageKey: null, shop: read.classification.shop }, now);
      return log(deps, 'NOT_A_PURCHASE', { ...facts, reason: read.classification.kind });
    }
    if (read.suggested) documents[0]!.suggested = read.suggested;
    base.shop = read.shop;
    base.orderRefHash = read.orderRefHash;
    if (read.shop && read.orderRefHash && (await deps.store.inboundEmails.orderSeen(organization.id, read.shop, read.orderRefHash, task.id))) {
      await deps.store.inboundEmails.start({ ...base, dedupe: false, outcome: 'DUPLICATE', rawStorageKey: null }, now);
      return log(deps, 'DUPLICATE', { ...facts, reason: 'order' });
    }
  }
  if ((await withoutKnown(deps, organization.id, documents, now)).length === 0) {
    await deps.store.inboundEmails.start({ ...base, dedupe: false, outcome: 'DUPLICATE', rawStorageKey: null }, now);
    return log(deps, 'DUPLICATE', facts);
  }

  // The original is kept under the profile before the row names it (copied inside the bucket, never through us).
  const rawStorageKey = inboundOriginalKey(organization.id, task.id);
  await deps.storage.copy(inboundQuarantineKey(task.id), rawStorageKey);
  const started = await deps.store.inboundEmails.start({ ...base, dedupe: true, outcome: 'RECEIVED', rawStorageKey }, now);
  if (started.kind === 'exists' && started.email.id !== task.id) {
    // The same Message-ID again in this profile (a provider retry with a new quarantine id): it filed once already.
    await deps.storage.remove(rawStorageKey).catch(deps.reportError);
    return log(deps, 'DUPLICATE', { ...facts, reason: 'message_id' });
  }
  const row = started.email;
  if (row.outcome !== 'RECEIVED') return log(deps, row.outcome as InboundOutcome, { ...facts, reason: 'retry' });

  const filed = await fileRow(deps, row, organization, documents, ['RECEIVED'], senderDomainOf(original.from));
  if (filed.outcome === 'FILED') return log(deps, 'FILED', { ...facts, receipts: filed.receipts });
  if (filed.outcome === 'NOT_OPEN') return log(deps, (filed.current?.outcome ?? 'UNREADABLE') as InboundOutcome, { ...facts, reason: 'raced' });
  return log(deps, filed.outcome, facts);
}

export const BODY_READER_VERSION = 'email-body-rules-1';

/**
 * What a body-only email tells before any file is made: its shop and kind, its order reference (hashed per shop, for
 * dedupe) and the fields its schema.org markup states, as a suggestion with source `rules`. A refund keeps its amount
 * empty; an email with more than one order is read for nothing (never guessed). Shop rules come after this (they need
 * the real emails MUT-1068 collects); the AI reader for the rest is the MUT-1006 phase.
 */
export function readBody(original: Original, body: { text: string; html: string | null }, dateOn?: string): { classification: Classification; shop: string | null; orderRefHash: string | null; suggested: ReceiptSuggestion | null } {
  const classification = classify({ from: original.from, subject: original.subject, body: body.text });
  const shop = classification.shop === 'other' ? null : classification.shop;
  // Markup first (cheap, exact); a known shop's rules when the page has none. `dateOn` is the email's own date in the profile's day: shop mail states none.
  const order = (body.html ? readSchemaOrder(body.html) : null) ?? readShopOrder(shop, body.text);
  const orderRefHash = shop && order?.orderRef && !order.multiOrder ? createHash('sha256').update(`${shop}:${order.orderRef.toLowerCase()}`).digest('hex') : null;
  if (!order || order.multiOrder) return { classification, shop, orderRefHash, suggested: null };
  const field = <T>(value: T): SuggestedField<T> => ({ value, source: 'rules', confidence: 0.9 });
  const refund = classification.kind === 'refund';
  const suggested: ReceiptSuggestion = { readerVersion: BODY_READER_VERSION };
  const date = order.date ?? (order.vendor && dateOn ? dateOn : undefined);
  if (date) suggested.date = field(date);
  if (order.vendor) suggested.vendorName = field(order.vendor);
  if (order.currency) suggested.currency = field(order.currency);
  if (order.unsupportedCurrency) suggested.unsupportedCurrency = field(order.unsupportedCurrency);
  if (order.totalMinor && !refund) suggested.totalMinor = field(order.totalMinor);
  if (order.orderRef) suggested.documentNumber = field(order.orderRef);
  return { classification, shop, orderRefHash, suggested: Object.keys(suggested).length > 1 ? suggested : null };
}

type Trusted =
  | { kind: 'none' }
  | { kind: 'file'; sender: ReceiptEmailSenderRecord; mode: InboundEmailMode }
  | { kind: 'gmail_confirmation'; sender: ReceiptEmailSenderRecord; confirmation: { code: string; url: string } };

/**
 * Dev-inbound only (never production): who a fixture is from without DNS. Gmail's confirmation names its requester;
 * a `+caf_` envelope is a Gmail automatic forward from that user (AUTO); anything else is its From (MANUAL).
 */
async function trustedSender(msg: Message, envelope: Envelope, liveSender: (key: string) => Promise<ReceiptEmailSenderRecord | null>): Promise<Trusted> {
  const from = fromAddress(msg);
  if (from.error !== undefined) return { kind: 'none' };
  if (from.address === 'forwarding-noreply@google.com') {
    const conf = parseGmailConfirmation(msg);
    const live = conf ? await liveSender(senderEmailKey(conf.requester)) : null;
    return conf && live ? { kind: 'gmail_confirmation', sender: live, confirmation: conf } : { kind: 'none' };
  }
  const fwd = gmailForwarder(envelope.from);
  const live = await liveSender(senderEmailKey(fwd ? fwd.user : from.address));
  return live ? { kind: 'file', sender: live, mode: fwd ? 'AUTO' : 'MANUAL' } : { kind: 'none' };
}

/**
 * MUT-1088 (ticket AC4): Gmail's confirmation for a verified sender, kept sealed for 7 days under the sender's owner,
 * and one notice to their account email (no link and no code: the link travels by mail once). Their door must be open,
 * as for a forward. Nothing else is stored: no .eml, no receipt, no arrival row.
 */
async function keepGmailConfirmation(
  deps: InboundPipelineDeps,
  task: InboundTask,
  msg: Message,
  sender: ReceiptEmailSenderRecord,
  confirmation: { code: string; url: string },
): Promise<InboundOutcome> {
  if (!deps.gmailConfirmations) return log(deps, 'UNKNOWN_SENDER', { reason: 'gmail_confirmation_no_key' });
  if (!(await doorOpen(deps, sender.userId))) return log(deps, 'UNKNOWN_SENDER', { reason: 'door_closed' });
  const organization = await deps.store.organizations.getById(sender.organizationId);
  if (!organization) return log(deps, 'UNKNOWN_SENDER', { reason: 'profile_gone' });
  const now = deps.now();
  const saved = await deps.store.inboundEmails.saveGmailConfirmation(
    {
      id: task.id,
      userId: sender.userId,
      organizationId: organization.id,
      senderId: sender.id,
      messageIdHash: task.messageIdHash ?? messageIdHashOf(firstHeader(msg, 'message-id') ? unfold(firstHeader(msg, 'message-id')!.value) : null),
      subjectKey: subjectKeyOf(organization),
      sealed: deps.gmailConfirmations.seal(confirmation),
      expiresAt: new Date(now.getTime() + GMAIL_CONFIRMATION_TTL_MS),
      receivedAt: now,
    },
    now,
  );
  if (saved === 'exists') return log(deps, 'DUPLICATE', { reason: 'gmail_confirmation' });
  await gmailNotice(deps, sender, task.id);
  return log(deps, 'GMAIL_CONFIRMATION');
}

/** One notice per confirmation (keyed by its id), to the sender's owner's account email. Best effort. */
async function gmailNotice(deps: InboundPipelineDeps, sender: ReceiptEmailSenderRecord, confirmationId: string): Promise<void> {
  if (!deps.mailer || !deps.receiptsLink) return;
  try {
    const owner = await deps.store.users.getById(sender.userId);
    if (!owner) return;
    await deps.mailer.send({
      to: owner.email,
      template: 'receipt-email-gmail-confirm',
      locale: owner.locale,
      vars: { email: sender.email, link: deps.receiptsLink },
      idempotencyKey: `receipt-email-gmail-confirm:${confirmationId}`,
    });
  } catch (err) {
    deps.reportError(err);
  }
}

/** Parses a stored original and files it again (a release from OVER_CAP, or a stuck RECEIVED row). */
async function refile(deps: InboundPipelineDeps, row: InboundEmailRecord, from: 'RECEIVED' | 'OVER_CAP'): Promise<FileStage | 'gone' | 'no_plan'> {
  const organization = await deps.store.organizations.getById(row.organizationId);
  const raw = row.rawStorageKey ? await readAll(await deps.storage.read(row.rawStorageKey)) : null;
  if (!organization || !raw) {
    await deps.store.inboundEmails.settle(row.id, { outcome: from === 'OVER_CAP' ? 'EXPIRED' : 'NO_RECEIPT', from: [from], rawStorageKey: null }, deps.now());
    return 'gone';
  }
  // MUT-1141: switched off, held mail waits (and expires at 31 days) like a lapsed plan's; switched back on, it files.
  if (!(await deps.store.receiptEmailSenders.enabledOf(row.userId))) return 'no_plan';
  // A plan that lapsed keeps the mail held until it expires; a stuck row of a lapsed plan waits the same way.
  if (!EMAIL_RECEIPT_PLANS.has(await payerPlanOf(deps.store, organization, deps.now()))) return 'no_plan';
  const msg = splitMessage(toBinary(raw));
  const root = parseMime(msg);
  const original = unwrapOriginal(msg, root);
  const { documents, body } = await documentsOf(deps, root, original);
  const refiled = body ? readBody(original, body, todayFor(organization, row.originalDate ?? row.receivedAt)).suggested : null;
  if (refiled && documents[0]) documents[0].suggested = refiled;
  return fileRow(deps, row, organization, documents, [from], senderDomainOf(original.from));
}

export interface ReleaseSummary {
  filed: number;
  stillHeld: number;
  expired: number;
  duplicates: number;
}

/**
 * Basel (2026-12-02): held mail files itself, oldest first, until the new cap is reached: on the 1st (the daily
 * maintenance run finds room once the month turns) and right after an upgrade (the plan-change hook, one payer).
 * Idempotent per email (OVER_CAP → FILED under the row lock); a payer whose cap is reached is skipped for the rest of
 * the run, so a release never overshoots.
 */
export async function releaseHeldEmails(deps: InboundPipelineDeps, scope: { subjectKey?: string } = {}, limit = 500): Promise<ReleaseSummary> {
  const summary: ReleaseSummary = { filed: 0, stillHeld: 0, expired: 0, duplicates: 0 };
  const full = new Set<string>();
  for (const row of await deps.store.inboundEmails.listHeld(scope, deps.now(), limit)) {
    if (full.has(row.subjectKey)) {
      summary.stillHeld += 1;
      continue;
    }
    const r = await refile(deps, row, 'OVER_CAP');
    if (r === 'gone') summary.expired += 1;
    else if (r === 'no_plan') summary.stillHeld += 1;
    else if (r.outcome === 'FILED') {
      summary.filed += 1;
      deps.logger.info(receivedLine('FILED', { mode: row.mode, receipts: r.receipts, reason: 'released' }), 'receipt_email_received');
    } else if (r.outcome === 'DUPLICATE') summary.duplicates += 1;
    else if (r.outcome === 'OVER_CAP') {
      full.add(row.subjectKey);
      summary.stillHeld += 1;
    }
  }
  return summary;
}

/** Held past 31 days: EXPIRED, the .eml deleted. */
export async function expireHeldEmails(deps: InboundPipelineDeps, limit = 500): Promise<number> {
  let n = 0;
  for (const row of await deps.store.inboundEmails.listHeldExpired(deps.now(), limit)) {
    const done = await deps.store.inboundEmails.settle(row.id, { outcome: 'EXPIRED', from: ['OVER_CAP'], rawStorageKey: null }, deps.now());
    if (!done) continue;
    if (row.rawStorageKey) await deps.storage.remove(row.rawStorageKey).catch(deps.reportError);
    deps.logger.info(receivedLine('EXPIRED', { mode: row.mode }), 'receipt_email_received');
    n += 1;
  }
  return n;
}

/** A task that died between the row and the filing (RECEIVED for over 15 minutes) is filed from its kept original. */
export const STUCK_AFTER_MS = 15 * 60_000;

export interface MaintenanceSummary extends ReleaseSummary {
  retried: number;
  rowsDeleted: number;
}

/** The daily job: retry stuck rows, release held mail, expire old holds, drop outcome rows past 30 days and Gmail confirmations past 7. */
export async function inboundMaintenance(deps: InboundPipelineDeps): Promise<MaintenanceSummary> {
  let retried = 0;
  for (const row of await deps.store.inboundEmails.listStuck(new Date(deps.now().getTime() - STUCK_AFTER_MS), 200)) {
    const r = await refile(deps, row, 'RECEIVED').catch((err: unknown) => {
      deps.reportError(err);
      return null;
    });
    if (r) retried += 1;
  }
  const released = await releaseHeldEmails(deps);
  const expired = await expireHeldEmails(deps);
  const rowsDeleted = await deps.store.inboundEmails.deleteOutcomeRowsBefore(new Date(deps.now().getTime() - OUTCOME_ROW_DAYS * DAY_MS));
  // MUT-1088: a Gmail confirmation's sealed link is gone once its 7 days end.
  const confirmationsDeleted = await deps.store.inboundEmails.deleteExpiredGmailConfirmations(deps.now());
  return { ...released, expired: released.expired + expired, retried, rowsDeleted: rowsDeleted + confirmationsDeleted };
}
