/**
 * MUT-2764: the numbers a document prints as its own, by kind, and what two documents' numbers say about them. Only
 * numbers that name one document are here: a customer, account, registration, phone, card or terminal number repeats on
 * every bill, so it is never read as one of these. Pure.
 */
/** `DOCUMENT`: the document's own number where its kind was not read: it can say `same`, never `different`. */
export type DocumentNumberKind = 'INVOICE' | 'RECEIPT' | 'CREDIT_NOTE' | 'ORDER' | 'PAYMENT' | 'DOCUMENT';

export interface DocumentNumber {
  kind: DocumentNumberKind;
  /** As printed. */
  value: string;
  /** Read surely enough to decide on its own; any other is kept to show, never to compare. */
  sure: boolean;
  /** On a credit note: the invoice it corrects, not a number of its own. */
  refersTo?: boolean;
}

/** `same`: one document. `different`: two documents of one kind. `linked`: a credit note and its invoice. `unknown`: nothing said. */
export interface NumbersVerdict {
  says: 'same' | 'different' | 'linked' | 'unknown';
  /** The number that decided it, as printed on the first document. */
  on: DocumentNumber | null;
}

/** Document numbers compare on letters and digits, upper case, without a leading `INV-`, `Receipt-`, `Invoice-`… */
export function normalizeDocumentNumber(raw: string | null | undefined): string | null {
  if (!raw) return null;
  let s = raw.normalize('NFKC').replace(/[\u0660-\u0669\u06F0-\u06F9]/g, (d) => String(d.charCodeAt(0) & 0xf)).toUpperCase().trim();
  s = s.replace(/^(?:TAX\s*INVOICE|INVOICE|RECEIPT|INV|RCPT|NO\.?|#)[\s.#:-]*/u, '');
  s = s.replace(/[^\p{L}\p{N}]/gu, '');
  // Leading zeros are padding, while three characters stay.
  if (/^\d+$/.test(s)) s = s.replace(/^0+(?=\d{3})/, '');
  return s.length >= 3 ? s : null;
}

const UNKNOWN: NumbersVerdict = { says: 'unknown', on: null };

const keyed = (numbers: readonly DocumentNumber[]) =>
  numbers.flatMap((n) => {
    const key = n.sure ? normalizeDocumentNumber(n.value) : null;
    return key ? [{ ...n, key }] : [];
  });

/**
 * What the numbers of two documents of one vendor say; the caller has checked the vendor. A shared number beats a
 * differing one: an invoice sent again under a new order number is still that invoice. Kinds never mix, so an invoice
 * and its receipt, numbered apart, stay unknown and fall to the amount and date.
 */
export function compareNumbers(a: readonly DocumentNumber[], b: readonly DocumentNumber[]): NumbersVerdict {
  const [mine, theirs] = [keyed(a), keyed(b)];
  for (const x of mine) {
    const invoice = theirs.find((y) => y.key === x.key && x.kind === 'INVOICE' && y.kind === 'INVOICE' && Boolean(x.refersTo) !== Boolean(y.refersTo));
    if (invoice) return { says: 'linked', on: printed(x) };
  }
  const own = (list: typeof mine) => list.filter((n) => !n.refersTo);
  const pairs = own(mine).flatMap((x) =>
    own(theirs).flatMap((y) => {
      const equal = x.key === y.key;
      const unkinded = x.kind === 'DOCUMENT' || y.kind === 'DOCUMENT';
      return (unkinded ? equal : x.kind === y.kind) ? [{ x, equal }] : [];
    }),
  );
  const shared = pairs.find((p) => p.equal);
  if (shared) return { says: 'same', on: printed(shared.x) };
  return pairs.length > 0 ? { says: 'different', on: printed(pairs[0]!.x) } : UNKNOWN;
}

function printed({ kind, value, sure, refersTo }: DocumentNumber): DocumentNumber {
  return { kind, value, sure, ...(refersTo ? { refersTo } : {}) };
}

/** Below this a number is kept to show and never decides (a bare token beside a word is read at 0.7). */
export const SURE_NUMBER_CONFIDENCE = 0.75;

interface Field {
  value: string;
  confidence: number;
}
export interface NumberFields {
  documentNumber?: Field | undefined;
  referencedNumber?: Field | undefined;
  orderNumber?: Field | undefined;
  paymentNumber?: Field | undefined;
}

const OWN_KIND: Readonly<Record<string, DocumentNumberKind>> = { RECEIPT: 'RECEIPT', BILL: 'INVOICE', TAX_INVOICE: 'INVOICE', TAX_INVOICE_RECEIPT: 'INVOICE', CREDIT_NOTE: 'CREDIT_NOTE', ORDER: 'ORDER' };

/** The numbers a stored reading holds, by kind. A reading made before MUT-2764 has its one `documentNumber`. */
export function numbersOf(read: NumberFields | null | undefined, documentKind: string | null | undefined): DocumentNumber[] {
  const of = (field: Field | undefined, kind: DocumentNumberKind, refersTo = false): DocumentNumber[] =>
    field?.value.trim() ? [{ kind, value: field.value.trim(), sure: field.confidence >= SURE_NUMBER_CONFIDENCE, ...(refersTo ? { refersTo } : {}) }] : [];
  return [
    ...of(read?.documentNumber, (documentKind ? OWN_KIND[documentKind] : undefined) ?? 'DOCUMENT'),
    ...of(read?.referencedNumber, 'INVOICE', true),
    ...of(read?.orderNumber, 'ORDER'),
    ...of(read?.paymentNumber, 'PAYMENT'),
  ];
}

/**
 * MUT-2093's trap, for every caller: a number one vendor prints on bills of different totals (in one currency) is the
 * vendor's own, not a document's. Returns `vendor|number` keys; two currencies for one number are one bill said twice.
 */
export function vendorOwnNumbers(records: ReadonlyArray<{ vendor: string; currency: string; amountMinor: bigint; numbers: readonly DocumentNumber[] }>): Set<string> {
  const totals = new Map<string, Map<string, Set<bigint>>>();
  for (const r of records) {
    for (const n of keyed(r.numbers)) {
      const key = `${r.vendor}|${n.key}`;
      const byCurrency = totals.get(key) ?? new Map<string, Set<bigint>>();
      byCurrency.set(r.currency, (byCurrency.get(r.currency) ?? new Set<bigint>()).add(r.amountMinor));
      totals.set(key, byCurrency);
    }
  }
  return new Set([...totals].filter(([, byCurrency]) => [...byCurrency.values()].some((amounts) => amounts.size > 1)).map(([key]) => key));
}
