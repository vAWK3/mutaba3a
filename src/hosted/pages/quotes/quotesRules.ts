import type { IssuedDocument, Schemas } from '../../api/client';
import type { IssueStart } from '../../components/IssueDocumentDrawer';
import { carriedRate } from '../../data/ownTax';

/** MUT-2545 (ADR-764): the Quotes page's address, filters and starts. Pure; every state and count is the server's. */
export const QUOTE_STATES = ['all', 'draft', 'with_customer', 'changes_asked', 'confirmed', 'closed'] as const;
export type QuoteState = (typeof QUOTE_STATES)[number];
export type QuoteItem = Schemas['QuotePlaceItem'];
export type QuoteDraftBody = Schemas['QuoteDraftBody'];

export interface QuoteFilters {
  state?: Exclude<QuoteState, 'all'>;
  q?: string;
  customerId?: string;
  from?: string;
  to?: string;
  validTo?: string;
}
export interface QuotesSearch extends QuoteFilters {
  /** The open quote. */
  doc?: string;
}

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const compact = <T extends object>(o: T): T => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined)) as T;

export function parseQuotes(raw: Record<string, unknown>): QuotesSearch {
  const text = (v: unknown) => (typeof v === 'string' && v !== '' ? v : typeof v === 'number' ? String(v) : undefined);
  const day = (v: unknown) => (typeof v === 'string' && DAY.test(v) ? v : undefined);
  const id = (v: unknown) => (typeof v === 'string' && UUID.test(v) ? v : undefined);
  const state = QUOTE_STATES.find((s) => s !== 'all' && s === raw.state) as QuoteFilters['state'];
  return compact({ state, q: text(raw.q), customerId: id(raw.customerId), from: day(raw.from), to: day(raw.to), validTo: day(raw.validTo), doc: id(raw.doc) }) as QuotesSearch;
}

export const quoteFiltersOf = ({ doc: _doc, ...filters }: QuotesSearch): QuoteFilters => filters; // eslint-disable-line @typescript-eslint/no-unused-vars
export const quotesNarrowed = ({ state: _state, ...rest }: QuoteFilters): boolean => Object.values(rest).some((v) => v !== undefined); // eslint-disable-line @typescript-eslint/no-unused-vars

/** The chip of a row: only where something is asked of the person or settled; with the customer says nothing. */
export function quoteChipOf(item: Pick<QuoteItem, 'state' | 'expired'>): { key: 'changes_asked' | 'confirmed' | 'expired' | 'closed'; tone: 'warning' | 'paid' | 'overdue' | 'neutral' } | null {
  if (item.state === 'changes_asked') return { key: 'changes_asked', tone: 'warning' };
  if (item.state === 'confirmed') return { key: 'confirmed', tone: 'paid' };
  if (item.state === 'closed') return item.expired ? { key: 'expired', tone: 'overdue' } : { key: 'closed', tone: 'neutral' };
  return null;
}

const nonZero = (amount: string) => /[1-9]/.test(amount);
const daysBetween = (from: string, to: string) => Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);

/** Send a new round: everything the last one said, ready to change. The customer and the currency stay. */
export function newRoundStart(doc: IssuedDocument): IssueStart {
  return {
    docType: 'QUOTE',
    customerId: doc.customerId ?? undefined,
    currency: doc.currency,
    replaces: { id: doc.id, displayNumber: doc.displayNumber, round: (doc.quoteRound?.round ?? 1) + 1 },
    lines: doc.lines.map((l) => ({
      description: l.description,
      kind: l.kind === 'GOODS' ? ('GOODS' as const) : ('SERVICE' as const),
      quantity: l.quantity,
      unitPrice: l.unitPrice,
      discount: nonZero(l.discount) ? l.discount : '',
      pricesIncludeVat: l.pricesIncludeVat,
      ...(l.vatRateBasisPoints === 0 ? { vatExempt: true } : {}),
      ...carriedRate(l.vatRateBasisPoints),
    })),
    pricesIncludeVat: doc.pricesIncludeVat,
    ...(nonZero(doc.discount) ? { discount: doc.discount } : {}),
    ...(doc.notes ? { notes: doc.notes } : {}),
    ...(doc.customerOrderRef ? { customerOrderRef: doc.customerOrderRef } : {}),
    ...(doc.validUntil ? { validDays: daysBetween(doc.documentDate, doc.validUntil) } : {}),
  };
}

/** Deliver first: a delivery note with the quote's lines, no prices. */
export function deliverFirstStart(doc: IssuedDocument): IssueStart {
  return { docType: 'DELIVERY_NOTE', customerId: doc.customerId ?? undefined, note: { pricesShown: false, lines: doc.lines.map((l) => ({ description: l.description, quantity: l.quantity, unit: l.unit ?? '', unitPrice: '' })) } };
}

/** A saved draft, opened as it was left; a valid-until already past starts over. */
export function draftStart(draft: Schemas['QuoteDraft'], today: string): IssueStart {
  const { body } = draft;
  return {
    docType: 'QUOTE',
    draft: { id: draft.id, version: draft.version },
    ...(body.customerId ? { customerId: body.customerId } : {}),
    ...(body.replacesQuoteId ? { replaces: { id: body.replacesQuoteId, round: draft.round } } : {}),
    currency: body.currency,
    pricesIncludeVat: body.pricesIncludeVat,
    lines: body.lines.map(({ taxRateBasisPoints, ...l }) => ({ ...l, discount: l.discount ?? '', ...carriedRate(taxRateBasisPoints) })),
    ...(body.discount ? { discount: body.discount } : {}),
    ...(body.notes ? { notes: body.notes } : {}),
    ...(body.customerOrderRef ? { customerOrderRef: body.customerOrderRef } : {}),
    ...(body.validUntil && body.validUntil >= today ? { validUntil: body.validUntil } : {}),
  };
}
