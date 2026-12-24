import type { Context } from 'hono';
import { todayFor } from '../agreements/compose.js';
import { sessionAuth, type AppEnv } from '../auth/middleware.js';
import { featureOn } from '../feature-grants.js';
import { deriveStates } from '../issuing/derive-states.js';
import { documentFlowsOf } from '../issuing/document-flow-load.js';
import { documentNumberLabel } from '../issuing/labels.js';
import { serializeAcceptance } from '../issuing/quote-accept.js';
import { positionOf } from '../issuing/quote-rounds.js';
import type { IssuedDocumentRecord, LedgerStore, Organization } from '../repositories/ports.js';
import { serializeDocumentFlow, serializeIssuedDocumentWithState } from '../serializers.js';

/**
 * MUT-664 (D22), MUT-662, MUT-1605, MUT-1641: every document read carries its state (`deriveStates`, the one
 * definition). M6: an accountant never sees the address or number a document was sent to.
 */
export async function documentsWithState(store: LedgerStore, c: Context<AppEnv>, organization: Organization, docs: readonly IssuedDocumentRecord[], customerId?: string, flow = false) {
  const hideRecipients = sessionAuth(c).access === 'accountant';
  const today = todayFor(organization, c.get('now')());
  const derived = await deriveStates(store, organization.id, docs, today, customerId);
  // MUT-2152 (ADR-637): next steps and chains, for the whole page at once, only while DOCUMENT_FLOW is on.
  const flows = flow && c.get('documentFlow') ? await documentFlowsOf(store, organization, derived, { today, quotesOn: c.get('quotes') }) : null;
  // MUT-2010 (ADR-655): each quote's acceptance, for the whole page at once, only while QUOTE_ACCEPT is on.
  const quoteIds = (await featureOn(c, store, 'quote_accept')) ? docs.filter((d) => d.docType === 'QUOTE').map((d) => d.id) : [];
  const acceptances = quoteIds.length > 0 ? await store.quoteLinks.acceptancesOf(organization.id, quoteIds) : null;
  // MUT-2545 (ADR-764): each quote's place in its negotiation, for the whole page at once.
  const chains = await store.issuing.quoteRoundsOf(organization.id, docs.filter((d) => d.docType === 'QUOTE').map((d) => d.id));
  // MUT-2568: which of the page's delivery notes are marked not for invoice (no read without one).
  const noteIds = docs.filter((d) => d.docType === 'DELIVERY_NOTE').map((d) => d.id);
  const marked = noteIds.length > 0 ? await store.issuing.noteMarksOf(organization.id, noteIds) : null;
  return derived.map(({ document, request, quote, fromQuote, cancellation, state, delivery, sendCount }) => {
    const base = serializeIssuedDocumentWithState(document, request, state, hideRecipients ? { ...delivery, to: null } : delivery, sendCount, quote, fromQuote, cancellation);
    const accepted = acceptances?.get(document.id);
    const chain = chains.get(document.id);
    const quoteRound = chain ? positionOf(document.id, chain) : null;
    const read = { ...base, ...(acceptances && document.docType === 'QUOTE' ? { acceptance: accepted ? serializeAcceptance(accepted) : null } : {}), ...(quoteRound ? { quoteRound } : {}), ...(marked && base.deliveryNote ? { deliveryNote: { ...base.deliveryNote, notForInvoice: marked.has(document.id) } } : {}) };
    const own = flows?.get(document.id);
    if (!own) return read;
    const flowOf = serializeDocumentFlow(own);
    // MUT-2545: nothing more is made from a round a newer one replaced.
    return { ...read, ...flowOf, ...(quoteRound?.replacedById ? { nextSteps: { main: null, others: [] } } : {}) };
  });
}

/**
 * The items of the documents list (`GET /v1/issued-documents`), shared with MUT-2386's income amounts. MUT-2069: with
 * `billing`, each row names the receipts that paid it (one read for the page).
 */
export async function issuedListItems(store: LedgerStore, c: Context<AppEnv>, organization: Organization, docs: readonly IssuedDocumentRecord[], options: { customerId?: string | undefined; flow: boolean; billing: boolean }) {
  const [stated, paidBy] = await Promise.all([
    documentsWithState(store, c, organization, docs, options.customerId, options.flow),
    options.billing ? store.issuing.paidByOf(organization.id, docs) : null,
  ]);
  return paidBy ? stated.map((item) => ({ ...item, paidBy: (paidBy.get(item.id) ?? []).map((p) => ({ ...p, displayNumber: documentNumberLabel(p.docType, p.number) })) })) : stated;
}
