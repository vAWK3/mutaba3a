/**
 * MUT-2152 (ADR-637, epic MUT-2132): each document's legal next steps and its chain of linked documents, derived here
 * and nowhere else, so the portal and the phone render the same answer and never decide it. Pure: the loader
 * (`document-flow-load.ts`) hands in the document's derived state, the business type's flow map (the jurisdiction pack's
 * `DealerRule.nextSteps`), the client's documents preference and the To issue items that apply to the document.
 *
 *  - A document with nothing left to do has no step.
 *  - A payment recorded elsewhere (Income, the client page, a cheque) without its document makes the main step "issue
 *    that payment's document" from `documentsDue`, the same item To issue shows, so the two never disagree and the money
 *    is never counted twice.
 *  - Amounts are minor units in the document's own currency (ADR-004): what is still to collect, or what remains of a
 *    quote.
 */
import type { DealerRule, NextStepAction } from '../jurisdictions/pack.js';
import type { DocumentsPreference, DueItem } from './documents-due.js';
import type { QuoteStatus } from './quote.js';
import type { Settlement } from './settlement.js';
import type { IssuedDocType } from './types.js';

export interface FlowStep {
  action: NextStepAction;
  /** The document the step issues. */
  docType: IssuedDocType;
  /** The document it pays, settles or credits (a credit note's original); null for Issue from quote. */
  appliesToDocumentId: string | null;
  /** Issue from quote: the quote. */
  quoteId: string | null;
  /** A payment already recorded without its document: the Received (and a lump sum's share) the document is issued for. */
  fromEntry: { received: string; shareOf: string | null } | null;
  amountMinor: bigint;
  currency: string;
}

export interface NextSteps {
  main: FlowStep | null;
  others: FlowStep[];
}

export const NO_NEXT_STEPS: NextSteps = Object.freeze({ main: null, others: [] }) as NextSteps;

/** What `nextStepsOf` reads of the document and its derived state (`deriveStates`). */
export interface FlowDocument {
  id: string;
  docType: IssuedDocType;
  currency: string;
  settlement: Settlement | null;
  /** Gross − settled on a tax invoice or transaction invoice; null on other types. */
  outstandingMinor: bigint | null;
  /** A quote's facts; null on other types. */
  quote: { status: QuoteStatus; remainingMinor: bigint } | null;
  /**
   * MUT-2167 (ADR-642): a receipt with a client whose money stands on its own (it pays no invoice or Owed, its Received is
   * posted) and that no tax invoice documents yet: its gross. Absent (or null) otherwise and on other types.
   */
  withoutTaxDocumentMinor?: bigint | null;
  /**
   * MUT-2194: on a tax invoice with no Owed of its own (for a receipt, or for a transaction invoice's open amount), what a
   * credit note may credit now (`creditableMinorOf`), whatever its money state: a receipt's reads paid from the start.
   * Absent (or null) on every other document: its credit note step is for what is still open.
   */
  creditableMinor?: bigint | null;
}

export interface NextStepsInput {
  doc: FlowDocument;
  /** The business type's rule from the issuer's pack; null when the profile does not issue here (no step at all). */
  rule: Pick<DealerRule, 'issues' | 'nextSteps'> | null;
  /** The document's client's documents preference (`preferenceOf`). */
  preference: DocumentsPreference;
  /** The To issue items (`documentsDue`); only those for a payment that apply to this document are read. */
  due: readonly DueItem[];
  /** The QUOTES flag: off, no Issue from quote. */
  quotesOn: boolean;
}

/** The types a documents preference points a quote at, best first; the first the business may issue from its quote wins. */
const PREFERRED: Readonly<Record<DocumentsPreference, readonly IssuedDocType[]>> = {
  TAX_INVOICE_FIRST: ['TAX_INVOICE', 'PAYMENT_REQUEST'],
  PAYMENT_REQUEST_FIRST: ['PAYMENT_REQUEST', 'TAX_INVOICE'],
  ON_PAYMENT: ['TAX_INVOICE_RECEIPT', 'RECEIPT'],
  NO_DOCUMENT: ['TAX_INVOICE_RECEIPT', 'RECEIPT'],
};

/** Of the candidate types (in the flow map's order), the one the preference names; else the first. */
export function preferredOf(preference: DocumentsPreference, candidates: readonly IssuedDocType[]): IssuedDocType | null {
  return PREFERRED[preference].find((t) => candidates.includes(t)) ?? candidates[0] ?? null;
}

const QUOTE_WITH_STEPS: readonly QuoteStatus[] = ['OPEN', 'PARTLY_CONVERTED', 'EXPIRED'];

/** The payments recorded elsewhere that are due a document applying to this one, as steps. */
function dueStepsOf(input: NextStepsInput): { steps: FlowStep[]; receivedMinor: bigint; unappliedMinor: bigint } {
  const mine = input.due.filter((i) => i.entry.kind === 'payment' && i.appliesToDocumentId === input.doc.id && i.currency === input.doc.currency);
  const receivedMinor = mine.reduce((sum, i) => sum + i.amountMinor, 0n);
  const steps = mine
    .filter((i) => i.issuable && input.rule!.issues.includes(i.kind))
    .map((i): FlowStep => ({ action: 'ISSUE', docType: i.kind, appliesToDocumentId: input.doc.id, quoteId: null, fromEntry: { received: i.entry.id, shareOf: i.shareOf ?? null }, amountMinor: i.amountMinor, currency: i.currency }));
  return { steps, receivedMinor, unappliedMinor: mine.reduce((sum, i) => sum + (i.unapplied ? i.amountMinor : 0n), 0n) };
}

/**
 * What is left for the flow map's rows: a quote's remainder, or the money still to collect on a bill. A transaction
 * invoice's own state counts only the documents issued against it, so a payment recorded elsewhere (still due its
 * document) is taken off here. A tax invoice's Owed already counts it, unless it paid nothing yet (MUT-2828).
 */
function openMinorOf(doc: FlowDocument, receivedElsewhereMinor: bigint, unappliedMinor: bigint): bigint {
  // MUT-2167: a receipt's step is its tax invoice, for the receipt's amount, while none documents it.
  if (doc.docType === 'RECEIPT') return doc.withoutTaxDocumentMinor ?? 0n;
  if (doc.docType === 'QUOTE') return doc.quote && QUOTE_WITH_STEPS.includes(doc.quote.status) ? doc.quote.remainingMinor : 0n;
  if (doc.docType !== 'TAX_INVOICE' && doc.docType !== 'PAYMENT_REQUEST') return 0n;
  if (doc.settlement !== 'OPEN' && doc.settlement !== 'PARTLY_PAID') return 0n;
  const open = (doc.outstandingMinor ?? 0n) - (doc.docType === 'PAYMENT_REQUEST' ? receivedElsewhereMinor : unappliedMinor);
  return open > 0n ? open : 0n;
}

/**
 * MUT-2168 (ADR-642): rows the issue would refuse now. A 300's tax invoice waits while a payment on it still waits for
 * its own document (that comes first).
 */
function withheld(doc: FlowDocument, to: string, receivedElsewhereMinor: bigint): boolean {
  return doc.docType === 'PAYMENT_REQUEST' && to === 'TAX_INVOICE' && receivedElsewhereMinor > 0n;
}

/** The flow map's rows for this document, main first by the rule (or the preference), the rest in the map's order. */
function packStepsOf(input: NextStepsInput, openMinor: bigint, receivedElsewhereMinor = 0n): NextSteps {
  const { doc, rule } = input;
  const amountOf = (to: IssuedDocType) => (to === 'CREDIT_NOTE' ? (doc.creditableMinor ?? openMinor) : openMinor);
  const when = doc.docType === 'RECEIPT' ? 'WITHOUT_TAX_DOCUMENT' : 'OPEN';
  const rows = rule!.nextSteps.filter((r) => r.from === doc.docType && r.when === when && rule!.issues.includes(r.to) && amountOf(r.to) > 0n && (input.quotesOn || r.action !== 'ISSUE_FROM_QUOTE') && !withheld(doc, r.to, receivedElsewhereMinor));
  const preferred = preferredOf(input.preference, rows.filter((r) => r.main === 'BY_PREFERENCE').map((r) => r.to));
  // MUT-1975 D-B4: an expired quote may still be issued from, but nothing is pressed on the person: no main step.
  const expired = doc.docType === 'QUOTE' && doc.quote?.status === 'EXPIRED';
  const steps = rows.map((r) => ({
    main: !expired && (r.main === true || (r.main === 'BY_PREFERENCE' && r.to === preferred)),
    step: {
      action: r.action,
      docType: r.to,
      appliesToDocumentId: r.action === 'ISSUE_FROM_QUOTE' ? null : doc.id,
      quoteId: r.action === 'ISSUE_FROM_QUOTE' ? doc.id : null,
      fromEntry: null,
      amountMinor: amountOf(r.to),
      currency: doc.currency,
    } satisfies FlowStep,
  }));
  return { main: steps.find((s) => s.main)?.step ?? null, others: steps.filter((s) => !s.main).map((s) => s.step) };
}

export function nextStepsOf(input: NextStepsInput): NextSteps {
  if (!input.rule) return NO_NEXT_STEPS;
  const due = dueStepsOf(input);
  const pack = packStepsOf(input, openMinorOf(input.doc, due.receivedMinor, due.unappliedMinor), due.receivedMinor);
  // Money already in hand comes first: its document is owed now, whatever else is left to collect.
  const ordered = [...due.steps, ...(pack.main ? [pack.main] : [])];
  return { main: ordered[0] ?? null, others: [...ordered.slice(1), ...pack.others] };
}

// ---- The chain ---------------------------------------------------------------------------------------------------

export const CHAIN_STATES = ['OPEN', 'PARTLY_COLLECTED', 'COLLECTED', 'CANCELLED', 'CREDITED', 'PARTLY_ISSUED', 'ISSUED', 'EXPIRED'] as const;
export type ChainState = (typeof CHAIN_STATES)[number];
/** MUT-2167 (ADR-642): DOCUMENTS_RECEIPT, a tax invoice for a receipt's amount; MUT-2168: INVOICES_REQUEST, one for a 300's open amount. */
export const CHAIN_RELATIONS = ['ROOT', 'ISSUED_FROM_QUOTE', 'PAYS', 'CREDITS', 'SETTLES_REQUEST', 'DOCUMENTS_RECEIPT', 'INVOICES_REQUEST'] as const;
export type ChainRelation = (typeof CHAIN_RELATIONS)[number];
/** The most documents a chain lists. */
export const CHAIN_LIMIT = 50;

/** How a document came to be linked to its parent. */
export type LinkVia = 'ORIGINAL' | 'QUOTE' | 'PAID_BY';

export interface ChainNode {
  id: string;
  docType: IssuedDocType;
  number: number;
  issuedAt: Date;
  state: ChainState;
  /** The document it was issued against; null on a root. */
  parent: { id: string; docType: IssuedDocType; via: LinkVia } | null;
}

export interface ChainItem {
  id: string;
  docType: IssuedDocType;
  number: number;
  issuedAt: Date;
  state: ChainState;
  relation: ChainRelation;
  current: boolean;
}

const QUOTE_STATE: Readonly<Record<QuoteStatus, ChainState>> = { OPEN: 'OPEN', PARTLY_CONVERTED: 'PARTLY_ISSUED', CONVERTED: 'ISSUED', EXPIRED: 'EXPIRED', CANCELLED: 'CANCELLED' };

/**
 * A document's state in its chain. A credit note is issued and done (ISSUED). A tax invoice or tax invoice/receipt that
 * credit notes cover in full reads CREDITED; a transaction invoice cancelled by its record, CANCELLED.
 */
export function chainStateOf(docType: IssuedDocType, settlement: Settlement | null, quoteStatus: QuoteStatus | null): ChainState {
  if (docType === 'QUOTE') return QUOTE_STATE[quoteStatus ?? 'OPEN'];
  if (docType === 'CREDIT_NOTE') return 'ISSUED';
  if (docType === 'RECEIPT') return 'COLLECTED';
  if (settlement === 'CANCELLED') return docType === 'PAYMENT_REQUEST' ? 'CANCELLED' : 'CREDITED';
  return settlement === 'PAID' ? 'COLLECTED' : settlement === 'PARTLY_PAID' ? 'PARTLY_COLLECTED' : 'OPEN';
}

export function relationOf(node: Pick<ChainNode, 'docType' | 'parent'>): ChainRelation {
  if (!node.parent) return 'ROOT';
  if (node.parent.via === 'QUOTE') return 'ISSUED_FROM_QUOTE';
  if (node.docType === 'CREDIT_NOTE') return 'CREDITS';
  if (node.parent.docType === 'RECEIPT') return 'DOCUMENTS_RECEIPT';
  if (node.parent.docType === 'PAYMENT_REQUEST' && node.docType === 'TAX_INVOICE') return 'INVOICES_REQUEST';
  return node.parent.docType === 'PAYMENT_REQUEST' ? 'SETTLES_REQUEST' : 'PAYS';
}

/** The root a node hangs from and how many links up it is (a broken or cyclic link stops at the last node it reached). */
function rootOf(nodes: ReadonlyMap<string, ChainNode>, id: string): { root: string; depth: number } {
  const seen = new Set<string>();
  let at = id;
  for (;;) {
    seen.add(at);
    const parent = nodes.get(at)?.parent?.id;
    if (!parent || seen.has(parent) || !nodes.has(parent)) return { root: at, depth: seen.size - 1 };
    at = parent;
  }
}

/** Issue order; documents issued in the same instant (one request) keep their link order, then the id. */
const byIssue = (depth: ReadonlyMap<string, number>) => (a: ChainNode, b: ChainNode) => a.issuedAt.getTime() - b.issuedAt.getTime() || depth.get(a.id)! - depth.get(b.id)! || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

/**
 * Every document linked to `currentId` (all that hang from its root), root first, then in issue order, at most
 * CHAIN_LIMIT (the current one always among them). Cancelled and credited documents are listed with their state.
 */
export function chainOf(nodes: ReadonlyMap<string, ChainNode>, currentId: string): ChainItem[] {
  if (!nodes.has(currentId)) return [];
  const { root } = rootOf(nodes, currentId);
  const depth = new Map<string, number>();
  for (const n of nodes.values()) {
    const at = rootOf(nodes, n.id);
    if (at.root === root) depth.set(n.id, at.depth);
  }
  const members = [...nodes.values()].filter((n) => depth.has(n.id) && n.id !== root);
  const ordered = [nodes.get(root)!, ...members.sort(byIssue(depth))];
  let kept = ordered.slice(0, CHAIN_LIMIT);
  if (!kept.some((n) => n.id === currentId)) kept = [...kept.slice(0, CHAIN_LIMIT - 1), nodes.get(currentId)!];
  return kept.map((n) => ({ id: n.id, docType: n.docType, number: n.number, issuedAt: n.issuedAt, state: n.state, relation: relationOf(n), current: n.id === currentId }));
}
