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

/** An order or a payment can cover more than one document, so its number speaks after the document's own. */
const namesDocument = (n: DocumentNumber) => n.kind !== 'ORDER' && n.kind !== 'PAYMENT';

/**
 * What the numbers of two documents of one vendor say; the caller has checked the vendor. The documents' own numbers
 * (invoice, receipt, credit note) decide first, and a shared one beats a differing one: an invoice sent again under a new
 * order number is still that invoice. Only when they say nothing do order and payment numbers decide, and there a
 * differing one wins: a subscription prints one order number every month. Kinds never mix, so an invoice and its
 * receipt, numbered apart, fall to the order or payment they name, else to the amount and date.
 */
export function compareNumbers(a: readonly DocumentNumber[], b: readonly DocumentNumber[]): NumbersVerdict {
  const [mine, theirs] = [keyed(a), keyed(b)];
  for (const x of mine) {
    // The other side's own number may be of an unread kind (DOCUMENT).
    const invoice = theirs.find((y) => y.key === x.key && Boolean(x.refersTo) !== Boolean(y.refersTo) && (x.refersTo ? y : x).kind !== 'ORDER' && (x.refersTo ? y : x).kind !== 'PAYMENT');
    if (invoice) return { says: 'linked', on: printed(x) };
  }
  const own = (list: typeof mine) => list.filter((n) => !n.refersTo);
  const pairs = own(mine).flatMap((x) =>
    own(theirs).flatMap((y) => {
      const equal = x.key === y.key;
      const unkinded = x.kind === 'DOCUMENT' || y.kind === 'DOCUMENT';
      return (unkinded ? equal : x.kind === y.kind) ? [{ x, equal, ofDocument: namesDocument(x) && namesDocument(y) }] : [];
    }),
  );
  const documents = pairs.filter((p) => p.ofDocument);
  if (documents.length > 0) {
    const shared = documents.find((p) => p.equal);
    return shared ? { says: 'same', on: printed(shared.x) } : { says: 'different', on: printed(documents[0]!.x) };
  }
  const differing = pairs.find((p) => !p.equal);
  if (differing) return { says: 'different', on: printed(differing.x) };
  // Own numbers of an unread kind that differ may be two of one kind: an order they share cannot make them one.
  const [myOwn, theirOwn] = [own(mine).filter(namesDocument), own(theirs).filter(namesDocument)];
  if (myOwn.length > 0 && theirOwn.length > 0 && [...myOwn, ...theirOwn].some((n) => n.kind === 'DOCUMENT')) return UNKNOWN;
  return pairs[0] ? { says: 'same', on: printed(pairs[0].x) } : UNKNOWN;
}

/** MUT-2764: one side is an invoice and the other the receipt that pays it: one purchase, never a second one. */
export function invoiceAndReceipt(a: readonly DocumentNumber[], b: readonly DocumentNumber[]): boolean {
  const kindOf = (list: readonly DocumentNumber[]) => list.find((n) => !n.refersTo && (n.kind === 'INVOICE' || n.kind === 'RECEIPT'))?.kind;
  const [x, y] = [kindOf(a), kindOf(b)];
  return x !== undefined && y !== undefined && x !== y;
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

/** The sure numbers as compared, those with a digit: a store looks them up by their digits. */
export function numberKeys(numbers: readonly DocumentNumber[]): string[] {
  return [...new Set(keyed(numbers).flatMap((n) => (/\d/.test(n.key) ? [n.key] : [])))];
}

/** Whether a stored reading holds one of `keys`, as any of its numbers; `compareNumbers` then says what that means. */
export function carriesNumber(read: NumberFields | null | undefined, keys: ReadonlySet<string>): boolean {
  return [read?.documentNumber, read?.referencedNumber, read?.orderNumber, read?.paymentNumber].some((field) => keys.has(normalizeDocumentNumber(field?.value) ?? ''));
}

/**
 * MUT-2093's trap, for every caller: a number one vendor prints on bills of different totals (in one currency) is the
 * vendor's own, not a document's. Returns `vendor|number` keys; two currencies for one number are one bill said twice.
 */
export function vendorOwnNumbers(records: ReadonlyArray<{ vendor: string; currency: string; amountMinor: bigint; numbers: readonly DocumentNumber[] }>): Set<string> {
  const totals = new Map<string, Map<string, Set<bigint>>>();
  for (const r of records) {
    // A number a credit note refers to is another document's: its own total says nothing about it.
    for (const n of keyed(r.numbers).filter((k) => !k.refersTo)) {
      const key = `${r.vendor}|${n.key}`;
      const byCurrency = totals.get(key) ?? new Map<string, Set<bigint>>();
      byCurrency.set(r.currency, (byCurrency.get(r.currency) ?? new Set<bigint>()).add(r.amountMinor));
      totals.set(key, byCurrency);
    }
  }
  return new Set([...totals].filter(([, byCurrency]) => [...byCurrency.values()].some((amounts) => amounts.size > 1)).map(([key]) => key));
}
