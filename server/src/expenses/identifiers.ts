/**
 * MUT-2764: the numbers a document prints as its own, by kind, and what two documents' numbers say about them. Only
 * numbers that name one document are here: a customer, account, registration, phone, card or terminal number repeats on
 * every bill, so it is never read as one of these. Pure.
 */
export type DocumentNumberKind = 'INVOICE' | 'RECEIPT' | 'CREDIT_NOTE' | 'ORDER' | 'PAYMENT';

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
  let s = raw.normalize('NFKC').toUpperCase().trim();
  s = s.replace(/^(?:TAX\s*INVOICE|INVOICE|RECEIPT|INV|RCPT|NO\.?|#)[\s.#:-]*/u, '');
  s = s.replace(/[^\p{L}\p{N}]/gu, '');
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
  const pairs = own(mine).flatMap((x) => own(theirs).flatMap((y) => (x.kind === y.kind ? [{ x, equal: x.key === y.key }] : [])));
  const shared = pairs.find((p) => p.equal);
  if (shared) return { says: 'same', on: printed(shared.x) };
  return pairs.length > 0 ? { says: 'different', on: printed(pairs[0]!.x) } : UNKNOWN;
}

function printed({ kind, value, sure, refersTo }: DocumentNumber): DocumentNumber {
  return { kind, value, sure, ...(refersTo ? { refersTo } : {}) };
}
