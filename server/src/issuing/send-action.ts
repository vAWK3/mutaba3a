import { createHash } from 'node:crypto';
import type { z } from '@hono/zod-openapi';
import { nextPlanFor, planLimitError } from '../billing/plan-limit.js';
import { isPlainAddress } from '../email/ports.js';
import { ApiError } from '../errors.js';
import type { IssuedDocumentRecord, LedgerStore, Organization, SendCopyInput, SendCopyResult, UsageStamp } from '../repositories/ports.js';
import type { DocumentSendDeps } from '../routes/issuing.js';
import { consentInputOf, contactOf } from '../routes/document-consents.js';
import type { SendIssuedDocumentRequestSchema } from '../schemas.js';
import { SmsSendError } from '../sms/ports.js';
import { hardCapOf } from '../usage/caps.js';
import { usageEvent } from '../usage/event.js';
import { resetsOn, usageMonthOf } from '../usage/month.js';
import { isMobilePhone, normalizeContact } from './consent.js';
import { documentNumberLabel } from './labels.js';
import { documentLinkUrl, DOCUMENT_LINK_TTL_DAYS, DOCUMENT_SEND_POLICY, linkExpiryOf } from './send.js';
import { smsDocumentText, shortLinkToken } from './sms-text.js';
import { issuedUnderCore, rulesOf } from '../jurisdictions/index.js';

/**
 * MUT-1641 (M4): the one action that sends an issued document, and the only writer of a SEND copy. The single send
 * (EMAIL, SMS), bulk send (MUT-1636), the send-after-issuing offer and, later, pay online all call it. It checks the
 * profile's hourly allowance (60), the contact's digital-document consent (MUT-1184), hands the link to the mail or
 * SMS provider, writes the delivery row, meters it and writes the audit event `issued_document.sent`. A replay of the
 * same key after it went out sends nothing new and answers the first result.
 */

export type SendRequest = z.infer<typeof SendIssuedDocumentRequestSchema>;

export interface SentDocument {
  copyIndex: number;
  to: string;
  deliveryState: 'PENDING' | 'SENT' | 'DELIVERED' | 'BOUNCED';
  sentAt: string;
  linkExpiresAt: string;
}

export interface SendActionContext {
  store: LedgerStore;
  send: DocumentSendDeps;
  /** Signs and keeps the original before any link points at it (the copy route's PDF). */
  producePdf(doc: IssuedDocumentRecord, copyIndex: number): Promise<unknown>;
  audit(action: 'issued_document.sent', documentId: string, metadata: Record<string, string | number>): Promise<void>;
  /** The payer's usage stamp; null when metering is off. */
  usageStamp(): Promise<UsageStamp | null>;
}

export interface SendActionInput {
  organization: Organization;
  userId: string;
  doc: IssuedDocumentRecord;
  body: SendRequest;
  idempotencyKey: string;
  now: Date;
}

/**
 * MUT-1184: records a SEND copy covered by the contact's consent (or one written with it). Every SEND copy is written
 * here: by `sendIssuedDocument`, and by the copy route for a partner app's own send (`channel: SEND` on …/pdf).
 */
export function recordSendCopy(store: LedgerStore, organizationId: string, documentId: string, send: SendCopyInput, at: Date): Promise<SendCopyResult | null> {
  return store.issuing.recordSend(organizationId, documentId, send, at);
}

/** The consent request key a send writes inline consent under (one per send key). */
export function sendConsentKey(idempotencyKey: string): string {
  return `send:${createHash('sha256').update(idempotencyKey).digest('hex').slice(0, 40)}`;
}

export async function sendIssuedDocument(ctx: SendActionContext, input: SendActionInput): Promise<SentDocument> {
  const { send } = ctx;
  if (!send.linkOrigin) throw new ApiError('MAILER_NOT_CONFIGURED', 'Sending documents is not configured on this server');
  const budget = await send.limiter.check(`document-send:${input.organization.id}`, input.now);
  if (!budget.allowed) {
    const retryAt = new Date(input.now.getTime() + budget.retryAfterSeconds * 1000).toISOString();
    throw new ApiError('RATE_LIMITED', 'Too many documents sent; try again later', { retryAfterSeconds: budget.retryAfterSeconds, retryAt });
  }
  await checkDailyCaps(ctx, input);
  return input.body.channel === 'SMS' ? sendBySms(ctx, input, input.body) : sendByEmail(ctx, input, input.body);
}

/** MUT-2242: the day's caps. The profile's hour passed first; one refusal answers the same RATE_LIMITED, with Retry-After. */
async function checkDailyCaps(ctx: SendActionContext, input: SendActionInput): Promise<void> {
  const { send } = ctx;
  const refuse = (scope: 'person' | 'account', retryAfterSeconds: number): never => {
    send.onDailyCap?.(scope, { organizationId: input.organization.id, userId: input.userId });
    const retryAt = new Date(input.now.getTime() + retryAfterSeconds * 1000).toISOString();
    throw new ApiError('RATE_LIMITED', 'Too many documents sent today; try again later', { retryAfterSeconds, retryAt });
  };
  if (send.dailyPersonLimiter) {
    const weight = input.body.consent ? DOCUMENT_SEND_POLICY.inlineConsentWeight : 1;
    for (let i = 0; i < weight; i += 1) {
      const decision = await send.dailyPersonLimiter.check(`document-send-day:person:${input.userId}`, input.now);
      if (!decision.allowed) refuse('person', decision.retryAfterSeconds);
    }
  }
  if (send.dailyAccountLimiter) {
    const stamp = await ctx.usageStamp();
    const decision = await send.dailyAccountLimiter.check(`document-send-day:account:${stamp?.subjectKey ?? input.organization.id}`, input.now);
    if (!decision.allowed) refuse('account', decision.retryAfterSeconds);
  }
}

function sentAnswer(copyIndex: number, to: string, expiresAt: number) {
  return (state: SentDocument['deliveryState'], at: Date): SentDocument => ({ copyIndex, to, deliveryState: state, sentAt: at.toISOString(), linkExpiresAt: new Date(expiresAt * 1000).toISOString() });
}

// MUT-1436: the SMS channel: a mobile, the same consent and the same copy, a short signed link, one metered text.
async function sendBySms(ctx: SendActionContext, input: SendActionInput, body: Extract<SendRequest, { channel: 'SMS' }>): Promise<SentDocument> {
  const { store, send } = ctx;
  const { organization, userId, doc, idempotencyKey: key, now } = input;
  const documentId = doc.id;
  const sms = send.sms;
  if (!sms) throw new ApiError('NOT_FOUND', 'Not found');
  const rules = await rulesOf(store, organization.id);
  const phone = normalizeContact({ phone: body.to.phone }, rules.country);
  if (!phone) throw new ApiError('VALIDATION_FAILED', 'That is not a valid phone number', { field: 'to', reason: 'PHONE_INVALID' });
  if (!isMobilePhone(phone.contact)) throw new ApiError('VALIDATION_FAILED', 'Texts go to a mobile number', { field: 'to', reason: 'PHONE_NOT_MOBILE' });
  // The monthly allowance of the payer's plan: checked before anything is recorded or sent (the count moves on a send that went out).
  const stamp = await ctx.usageStamp();
  const cap = stamp ? hardCapOf(stamp.plan, 'DOC_SMS', stamp.caps, stamp.limits) : null;
  if (stamp && cap !== null) {
    const used = (await store.usage.countersFor(stamp.subjectKey, [usageMonthOf(now)])).find((row) => row.meter === 'DOC_SMS')?.count ?? 0;
    if (used >= cap) throw planLimitError({ limit: 'documentSms', plan: stamp.plan, nextPlan: nextPlanFor(stamp.plan), canUpgrade: false, used, cap, resetsOn: resetsOn(usageMonthOf(now)) });
  }
  const consent = body.consent ? consentInputOf(body.consent, phone, { state: 'GIVEN', customerId: doc.customerId ?? null, userId, requestKey: sendConsentKey(key) }, now) : null;
  const sent = await recordSendCopy(store, organization.id, documentId, { producedByUserId: userId, requestKey: key, contactKind: 'PHONE', recipient: phone.contact, consent }, now);
  if (!sent) throw new ApiError('NOT_FOUND', 'No such document');
  if (sent.kind === 'consent_required') throw new ApiError('DIGITAL_CONSENT_REQUIRED', 'This number has not agreed to receive documents digitally', { contactKind: 'PHONE' });
  const expiresAt = linkExpiryOf(now);
  const answer = sentAnswer(sent.copyIndex, phone.contact, expiresAt);
  const before = await store.issuing.deliveryOf(organization.id, documentId, sent.copyIndex);
  if (sent.replayed && before && before.state !== 'FAILED') return answer(before.state, before.updatedAt);
  await ctx.producePdf(doc, sent.copyIndex);
  const token = shortLinkToken(send.pepper, { organizationId: organization.id, documentId, copyIndex: sent.copyIndex, expiresAt });
  const language = doc.language === 'ar' || doc.language === 'en' ? doc.language : 'he';
  const text = smsDocumentText({ language, businessName: String(doc.issuer.legalName ?? ''), docType: doc.docType, number: doc.number, rulesVersion: doc.jurisdictionPackVersion, link: `${send.linkOrigin!.replace(/\/+$/, '')}/d/${token}` });
  let providerId: string;
  try {
    providerId = (await sms.transport.send({ to: phone.contact, text, senderId: sms.senderId })).providerId;
  } catch (err) {
    await store.issuing.saveDelivery(organization.id, documentId, sent.copyIndex, { state: 'FAILED', retry: Boolean(before) }, now);
    throw new ApiError('SEND_FAILED', 'The text could not be sent', { reason: err instanceof SmsSendError && !err.retryable ? 'refused' : 'unavailable' });
  }
  await store.issuing.saveDelivery(organization.id, documentId, sent.copyIndex, { state: 'SENT', providerMessageId: providerId, retry: Boolean(before) }, now);
  if (body.saveToCustomer && doc.customerId) {
    const customer = await store.customers.getById(organization.id, doc.customerId);
    if (customer && !customer.phone) await store.customers.update(organization.id, customer.id, customer.version, { phone: phone.contact }, now);
  }
  if (stamp) await store.usage.record(usageEvent(stamp, { kind: 'DOCUMENT_SENT_SMS', detail: null, entityKey: `document-sent-sms:${documentId}:${sent.copyIndex}`, organizationId: organization.id }, now), null);
  // The number is never in the audit trail: its last three digits only.
  await ctx.audit('issued_document.sent', documentId, { channel: 'SMS', contactKind: 'PHONE', toEnding: phone.contact.slice(-3), copyIndex: sent.copyIndex });
  return answer('SENT', now);
}

// MUT-1435: by email, as a link to its PDF (no attachment).
async function sendByEmail(ctx: SendActionContext, input: SendActionInput, body: Extract<SendRequest, { channel: 'EMAIL' }>): Promise<SentDocument> {
  const { store, send } = ctx;
  const { organization, userId, doc, idempotencyKey: key, now } = input;
  const documentId = doc.id;
  const contact = await contactOf(store, organization.id, { email: body.to });
  const consent = body.consent ? consentInputOf(body.consent, contact, { state: 'GIVEN', customerId: doc.customerId ?? null, userId, requestKey: sendConsentKey(key) }, now) : null;
  const sent = await recordSendCopy(store, organization.id, documentId, { producedByUserId: userId, requestKey: key, contactKind: 'EMAIL', recipient: contact.contact, consent }, now);
  if (!sent) throw new ApiError('NOT_FOUND', 'No such document');
  if (sent.kind === 'consent_required') throw new ApiError('DIGITAL_CONSENT_REQUIRED', 'This address has not agreed to receive documents digitally', { contactKind: 'EMAIL' });
  const expiresAt = linkExpiryOf(now);
  const answer = sentAnswer(sent.copyIndex, contact.contact, expiresAt);
  const before = await store.issuing.deliveryOf(organization.id, documentId, sent.copyIndex);
  // The same key again, and it already went out: nothing is sent twice.
  if (sent.replayed && before && before.state !== 'FAILED') return answer(before.state, before.updatedAt);
  // The original is signed and kept before any link points at it.
  await ctx.producePdf(doc, sent.copyIndex);
  const attempt = (before?.attempts ?? 0) + 1;
  const issuerEmail = typeof doc.issuer.email === 'string' && isPlainAddress(doc.issuer.email) ? doc.issuer.email : null;
  const link = documentLinkUrl(send.linkOrigin!, send.pepper, { organizationId: organization.id, documentId, copyIndex: sent.copyIndex, expiresAt });
  const result = await send.mailer.send({
    to: contact.contact,
    template: 'issued-document',
    locale: doc.language === 'ar' || doc.language === 'en' ? doc.language : 'he',
    vars: { businessName: String(doc.issuer.legalName ?? ''), docType: doc.docType, documentNumber: documentNumberLabel(doc.docType, doc.number), link, validDays: DOCUMENT_LINK_TTL_DAYS, ...(issuedUnderCore(doc.jurisdictionPackVersion) ? { rulesVersion: doc.jurisdictionPackVersion } : {}) },
    idempotencyKey: `issued-document:${documentId}:${sent.copyIndex}:${attempt}`,
    ...(issuerEmail ? { replyTo: issuerEmail } : {}),
  });
  if (result.status !== 'sent' && result.status !== 'duplicate') {
    await store.issuing.saveDelivery(organization.id, documentId, sent.copyIndex, { state: 'FAILED', retry: Boolean(before) }, now);
    throw new ApiError('SEND_FAILED', 'The email could not be sent', { reason: result.status === 'failed' ? result.reason : result.status });
  }
  await store.issuing.saveDelivery(organization.id, documentId, sent.copyIndex, { state: 'SENT', ...(result.status === 'sent' ? { providerMessageId: result.id } : {}), retry: Boolean(before) }, now);
  if (body.saveToCustomer && doc.customerId) {
    const customer = await store.customers.getById(organization.id, doc.customerId);
    if (customer && !customer.email) await store.customers.update(organization.id, customer.id, customer.version, { email: contact.contact }, now);
  }
  const stamp = await ctx.usageStamp();
  if (stamp) await store.usage.record(usageEvent(stamp, { kind: 'DOCUMENT_SENT_EMAIL', detail: null, entityKey: `document-sent:${documentId}:${sent.copyIndex}`, organizationId: organization.id }, now), null);
  await ctx.audit('issued_document.sent', documentId, { channel: 'EMAIL', contactKind: 'EMAIL', copyIndex: sent.copyIndex });
  return answer('SENT', now);
}
