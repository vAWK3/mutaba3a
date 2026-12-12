import { normalizeContact } from './consent.js';
import { deriveStates } from './derive-states.js';
import { DEFAULT_COUNTRY } from './jurisdictions.js';
import type { IssuedDocType } from './types.js';
import type { IssuedDocumentRecord, LedgerStore, Organization } from '../repositories/ports.js';

/**
 * MUT-1636: bulk send. Classifies a selection of issued documents (who can go out, who is skipped and why, who was
 * sent before) without writing anything; the route then sends each sendable one through `sendIssuedDocument`, the one
 * send action (ADR-496). The recipient is always the customer's email on record, never an address from the request,
 * and bulk never records consent.
 */
export const SEND_BATCH_MAX = 50;
export const SEND_BATCH_CONCURRENCY = 4;

export type BatchSkipReason = 'NO_EMAIL' | 'NO_CONSENT' | 'CANCELLED' | 'NOT_FOUND' | 'RATE_LIMITED' | 'FAILED';

export interface BatchSkip {
  id: string;
  reason: BatchSkipReason;
}

export interface BatchSendable {
  doc: IssuedDocumentRecord;
  to: string;
}

export interface BatchAlreadySent {
  id: string;
  docType: IssuedDocType;
  number: number;
  to: string;
  at: string;
}

export interface BatchPlan {
  sendable: BatchSendable[];
  skipped: BatchSkip[];
  /** Of the documents that would go out: the ones MTB3A sent before (the latest send's address and time). */
  alreadySent: BatchAlreadySent[];
}

/** The email on record: the customer's current one, else the one the document was issued with. */
async function emailOf(store: LedgerStore, organizationId: string, doc: IssuedDocumentRecord): Promise<string | null> {
  const customer = doc.customerId ? await store.customers.getById(organizationId, doc.customerId) : null;
  const snapshot = (doc.customer as { email?: unknown }).email;
  const raw = customer?.email ?? (typeof snapshot === 'string' ? snapshot : null);
  return raw && raw.trim() ? raw.trim() : null;
}

/** `docs` holds one entry per requested id, null where the profile has no such document. */
export async function classifyBatch(store: LedgerStore, organization: Organization, requested: ReadonlyArray<{ id: string; doc: IssuedDocumentRecord | null }>, today: string): Promise<BatchPlan> {
  const found = requested.flatMap((r) => (r.doc ? [r.doc] : []));
  const derived = new Map((await deriveStates(store, organization.id, found, today)).map((d) => [d.document.id, d]));
  const plan: BatchPlan = { sendable: [], skipped: [], alreadySent: [] };
  const issuer = await store.issuing.getIssuer(organization.id);
  for (const { id, doc } of requested) {
    if (!doc) {
      plan.skipped.push({ id, reason: 'NOT_FOUND' });
      continue;
    }
    const state = derived.get(id)!;
    if (state.state.settlement === 'CANCELLED') {
      plan.skipped.push({ id, reason: 'CANCELLED' });
      continue;
    }
    const email = await emailOf(store, organization.id, doc);
    const contact = email ? normalizeContact({ email }, issuer?.country ?? DEFAULT_COUNTRY) : null;
    if (!contact) {
      plan.skipped.push({ id, reason: 'NO_EMAIL' });
      continue;
    }
    const consent = await store.issuing.latestConsent(organization.id, 'EMAIL', contact.contact);
    if (consent?.state !== 'GIVEN') {
      plan.skipped.push({ id, reason: 'NO_CONSENT' });
      continue;
    }
    plan.sendable.push({ doc, to: contact.contact });
    const { delivery } = state;
    if (delivery.state === 'SENT' && delivery.to && delivery.at) plan.alreadySent.push({ id, docType: doc.docType, number: doc.number, to: delivery.to, at: delivery.at.toISOString() });
  }
  return plan;
}

/** Runs `work` over `items` in order with at most `limit` at once. */
export async function inPool<T>(items: readonly T[], limit: number, work: (item: T) => Promise<void>): Promise<void> {
  let next = 0;
  const lane = async () => {
    while (next < items.length) await work(items[next++]!);
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, lane));
}
