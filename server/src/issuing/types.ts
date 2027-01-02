/**
 * MUT-568 (ADR-260): the issuing core's vocabulary. MUT-741 (ADR-287): the vocabulary is country-neutral; what a type
 * is called by a tax authority (its code), whether it carries VAT and whether it is a tax document are the issuer's
 * jurisdiction pack's rules (`pack.documentTypes`).
 */
export const ISSUED_DOC_TYPES = ['TAX_INVOICE', 'TAX_INVOICE_RECEIPT', 'CREDIT_NOTE', 'RECEIPT', 'PAYMENT_REQUEST', 'QUOTE', 'DELIVERY_NOTE'] as const;
export type IssuedDocType = (typeof ISSUED_DOC_TYPES)[number];

/**
 * MUT-2143 (ADR-639): the types that never stand for money: a quote (an offer) and a delivery note (goods handed over).
 * They post no Owed or Received, freeze no shekel figures, have no settlement, count in no income, VAT, statement or
 * plan cap, and never take a payment step. A delivery note is still statutory (code 200): the uniform file holds it with
 * zero amounts.
 */
export type NoMoneyDocType = 'QUOTE' | 'DELIVERY_NOTE';
export const NO_MONEY_DOC_TYPES: readonly NoMoneyDocType[] = ['QUOTE', 'DELIVERY_NOTE'];
export const isNoMoneyDocType = (t: IssuedDocType): t is NoMoneyDocType => t === 'QUOTE' || t === 'DELIVERY_NOTE';
/** MUT-2143: the types that stand for money (every type but a quote and a delivery note). */
export const MONEY_DOC_TYPES = ISSUED_DOC_TYPES.filter((t): t is Exclude<IssuedDocType, NoMoneyDocType> => !isNoMoneyDocType(t));

/**
 * MUT-1975 (ADR-627): the types a tax authority files (a code in the pack). A quote has no code: it is never in the
 * uniform file, the journal, PCN874, a VAT period or the period pack. Statutory consumers iterate these only.
 * MUT-2143: a delivery note is statutory (code 200, in the uniform file with zero amounts) but carries no money, so the
 * money-reading statutory outputs (the VAT report, the period pack, the journal) also skip `isNoMoneyDocType`.
 */
export type StatutoryDocType = Exclude<IssuedDocType, 'QUOTE'>;
export const STATUTORY_DOC_TYPES = ISSUED_DOC_TYPES.filter((t): t is StatutoryDocType => t !== 'QUOTE');
export const isStatutoryDocType = (t: IssuedDocType): t is StatutoryDocType => t !== 'QUOTE';

/**
 * The order lists and files put document types in: ascending by the Israeli code (300, 305, 320, 330, 400), kept as a
 * core sort so no listing order depends on a country. `jurisdictions/__tests__/il-pack.contract.test.ts` fails if it
 * drifts from the Israel pack's codes. MUT-1975: a quote has no code and sorts last. MUT-2143: a delivery note (200) first.
 */
export const DOC_TYPE_RANK: Readonly<Record<IssuedDocType, number>> = { DELIVERY_NOTE: 0, PAYMENT_REQUEST: 1, TAX_INVOICE: 2, TAX_INVOICE_RECEIPT: 3, CREDIT_NOTE: 4, RECEIPT: 5, QUOTE: 6 };

/** LICENSED = עוסק מורשה, EXEMPT = עוסק פטור (issues receipts only), COMPANY = חברה, NONPROFIT = עמותה. */
export const DEALER_TYPES = ['LICENSED', 'EXEMPT', 'COMPANY', 'NONPROFIT'] as const;
export type DealerType = (typeof DEALER_TYPES)[number];

/** MUT-640: the document styles (layouts in pdf/styles). Kept here so the API schema doesn't load the PDF code. */
export const DOCUMENT_STYLES = ['PROFESSIONAL', 'MODERN', 'MINIMAL'] as const;
/** The style of new invoicing details while nobody has picked one. */
export const DEFAULT_DOCUMENT_STYLE = 'PROFESSIONAL' satisfies (typeof DOCUMENT_STYLES)[number];
export type DocumentStyle = (typeof DOCUMENT_STYLES)[number];

/** MUT-640: the print colours before MUT-1611; kept for older phone builds, which still send `ink`. */
export const INK_COLOURS = ['BLACK', 'BLUE'] as const;

/**
 * MUT-1633 (ADR-495): the accent presets a profile picks from, key → hex (`main`) and its light tint (`tint`, solid, for
 * panels and zebra rows). A key is a string in the database, so a new preset needs no migration. Every `main` reaches
 * at least 4.5:1 against white (a unit test pins it). Blue is the old BLUE ink; graphite replaces BLACK.
 */
export const ACCENTS = {
  blue: { main: '#1B3A8C', tint: '#E8ECF5' },
  graphite: { main: '#2E3138', tint: '#ECEDEF' },
  green: { main: '#0F5C55', tint: '#E4EFED' },
  violet: { main: '#5E439E', tint: '#EFEBF7' },
  wine: { main: '#8A2340', tint: '#F5E8EC' },
  copper: { main: '#8A4A12', tint: '#F5ECE3' },
} as const;
export type AccentKey = keyof typeof ACCENTS;
export const ACCENT_KEYS = Object.keys(ACCENTS) as [AccentKey, ...AccentKey[]];

/** MUT-1633: each style's accent while the profile has picked none. */
export const STYLE_DEFAULT_ACCENT: Readonly<Record<DocumentStyle, AccentKey>> = { PROFESSIONAL: 'blue', MODERN: 'green', MINIMAL: 'graphite' };

export const isAccentKey = (value: unknown): value is AccentKey => typeof value === 'string' && Object.hasOwn(ACCENTS, value);

/**
 * MUT-1633: the accent a document prints in. Its snapshotted `accent` when it has one; else a document from before
 * (no `accent` in its issuer JSON) follows its `ink`: BLUE → blue, BLACK → graphite. `ink` absent too: the style's default.
 */
export function accentOf(snapshotAccent: unknown, ink: string | null | undefined, style: string): AccentKey {
  if (isAccentKey(snapshotAccent)) return snapshotAccent;
  if (ink === 'BLUE') return 'blue';
  if (ink === 'BLACK') return 'graphite';
  return STYLE_DEFAULT_ACCENT[style as DocumentStyle] ?? 'graphite';
}

/**
 * MUT-1633: the accent a new document is issued in (frozen in its issuer JSON): the profile's pick; while it has none,
 * BLUE ink (an older phone's choice) keeps blue, else the style's default.
 */
export function issueAccent(accent: string | null, ink: string, style: string): AccentKey {
  if (isAccentKey(accent)) return accent;
  if (ink === 'BLUE') return 'blue';
  return STYLE_DEFAULT_ACCENT[style as DocumentStyle] ?? 'graphite';
}

/** MUT-1633: the two images a profile signs its documents with, kept in one table by kind. */
export const SIGN_IMAGE_KINDS = ['signature', 'stamp'] as const;
export type SignImageKind = (typeof SIGN_IMAGE_KINDS)[number];
/** MUT-1633: the issuing_setup column holding each kind's current image. */
export const SIGN_IMAGE_SLOT = { signature: 'signatureId', stamp: 'stampId' } as const satisfies Record<SignImageKind, string>;

/** MUT-1633: the longest signer name printed under the signature image. */
export const SIGNER_NAME_MAX_LENGTH = 80;

/** Goods or service, per line: the allocation API's item category starts with it. */
export const LINE_KINDS = ['GOODS', 'SERVICE'] as const;
export type LineKind = (typeof LINE_KINDS)[number];

export const MAX_LINES = 200;
export const MAX_DESCRIPTION_LENGTH = 300;
/** MUT-2143 (ADR-639): a delivery-note line's unit of measure, as typed (the column holds 32). */
export const MAX_UNIT_LENGTH = 20;
/** MUT-2056: the longest customer order (PO) number (the column holds 40). */
export const CUSTOMER_ORDER_REF_MAX = 40;
/** MUT-2056: the types that take the customer's order number from the request; a credit note copies its tax invoice's, a receipt has none. */
export const ORDER_REF_TYPES: ReadonlySet<IssuedDocType> = new Set<IssuedDocType>(['QUOTE', 'TAX_INVOICE', 'PAYMENT_REQUEST', 'TAX_INVOICE_RECEIPT', 'DELIVERY_NOTE']);
