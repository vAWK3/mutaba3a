import { createHash } from 'node:crypto';
import { registrationKey, scoreVendorName, vendorNameKey } from '../../vendors/keys.js';
import { compareNumbers, invoiceAndReceipt, normalizeDocumentNumber, vendorOwnNumbers, type DocumentNumber } from '../../expenses/identifiers.js';
import { VENDOR_EQUAL_SCORE } from '../match.js';
import type { SnapReceipt } from '../types.js';
import { byAge, type DraftFinding } from './draft.js';
import { storedCandidates, type ProbeResult } from './r5-receipt-expense.js';

/** Two or more receipts of one payment (an invoice and its receipt), oldest first. */
export interface PaymentGroup {
  receipts: SnapReceipt[];
  /** Every link in the group is an equal document number with the same vendor: the only EXACT path (plan D4). */
  byDocumentNumber: boolean;
  /** MUT-2764: the number two of them carry, when one decided. */
  sameNumber: DocumentNumber | null;
  /** MUT-2764: an invoice and the receipt that pays it are among them. */
  invoiceAndReceipt: boolean;
}

/** Both receipts name a vendor and it is the same one: registration number, or the name key (a prefix both ways). */
export function sameReceiptVendor(a: SnapReceipt, b: SnapReceipt): boolean {
  const ra = registrationKey(a.registrationNo);
  const rb = registrationKey(b.registrationNo);
  if (ra && rb) return ra === rb;
  const ka = a.vendorName ? vendorNameKey(a.vendorName) : '';
  const kb = b.vendorName ? vendorNameKey(b.vendorName) : '';
  if (!ka || !kb) return false;
  return ka === kb || Math.max(scoreVendorName(ka, kb), scoreVendorName(kb, ka)) >= VENDOR_EQUAL_SCORE;
}

/** MUT-2093: both have a total, in one currency, and it is the same; a receipt with no amount never links by number. */
function sameTotal(a: SnapReceipt, b: SnapReceipt): boolean {
  return a.totalMinor !== null && b.totalMinor !== null && a.currency !== null && a.currency === b.currency && a.totalMinor === b.totalMinor;
}

/** A receipt's numbers; a reading that says nothing of their kinds still has its one document number. */
const numbersOn = (r: SnapReceipt): readonly DocumentNumber[] => r.numbers ?? (r.documentNumber ? [{ kind: 'DOCUMENT', value: r.documentNumber, sure: true }] : []);

/**
 * Each receipt's numbers without its vendor's own (MUT-2093: an address, a phone, an account read as a number), told by
 * every receipt of that vendor that carries it: two documents of one payment never differ in total in one currency.
 */
function ownNumbersOnly(receipts: readonly SnapReceipt[]): (r: SnapReceipt) => readonly DocumentNumber[] {
  const carriers = new Map<string, SnapReceipt[]>();
  for (const r of receipts) {
    for (const key of new Set(numbersOn(r).filter((n) => !n.refersTo).map((n) => normalizeDocumentNumber(n.value)))) if (key) carriers.set(key, [...(carriers.get(key) ?? []), r]);
  }
  const vendorOwn = (key: string, of: SnapReceipt) => {
    const records = (carriers.get(key) ?? []).flatMap((r) =>
      r.totalMinor !== null && r.currency && sameReceiptVendor(r, of) ? [{ vendor: '', currency: r.currency, amountMinor: r.totalMinor, numbers: [{ kind: 'DOCUMENT' as const, value: key, sure: true }] }] : [],
    );
    return vendorOwnNumbers(records).size > 0;
  };
  const kept = new Map(
    receipts.map((r) => [
      r.id,
      numbersOn(r).filter((n) => {
        const key = normalizeDocumentNumber(n.value);
        return !key || !vendorOwn(key, r);
      }),
    ]),
  );
  return (r) => kept.get(r.id) ?? [];
}

const isCreditNote = (r: SnapReceipt) => r.documentKind === 'CREDIT_NOTE';
const hasTotal = (r: SnapReceipt) => r.totalMinor !== null && r.currency !== null;

/**
 * R2's grouping (plan D4): receipts of one payment. Linked by an equal normalised document number, the same vendor and
 * the same total (MUT-2093), by one number of one kind whatever the total (MUT-2764), or by the same vendor, total, currency and date (an invoice and the receipt for it). Copies of one file are R1's and
 * never reach here. Groups are kept only while one of them still waits To review.
 */
export function samePaymentGroups(receipts: readonly SnapReceipt[]): PaymentGroup[] {
  const parent = new Map<string, string>();
  const viaOther = new Set<string>();
  const find = (id: string): string => {
    let root = id;
    while (parent.get(root) !== root) root = parent.get(root)!;
    parent.set(id, root);
    return root;
  };
  const union = (a: string, b: string, byDoc: boolean) => {
    const ra = find(a);
    const rb = find(b);
    // Already one group (an invoice and receipt with one number also share total and day): nothing new joins.
    if (ra === rb) return;
    const root = ra < rb ? ra : rb;
    parent.set(ra, root);
    parent.set(rb, root);
    if (!byDoc || viaOther.has(ra) || viaOther.has(rb)) {
      viaOther.add(root);
    }
  };
  const sorted = [...receipts].sort((a, b) => a.id.localeCompare(b.id));
  for (const r of sorted) parent.set(r.id, r.id);

  const linkWithin = (buckets: Map<string, SnapReceipt[]>, byDoc: boolean, also: (a: SnapReceipt, b: SnapReceipt) => boolean) => {
    for (const list of buckets.values()) {
      for (let i = 0; i < list.length; i += 1) {
        for (let j = i + 1; j < list.length; j += 1) {
          const [a, b] = [list[i]!, list[j]!];
          // MUT-2764: a credit note cancels a purchase; it is never another paper of it.
          if (isCreditNote(a) === isCreditNote(b) && sameReceiptVendor(a, b) && also(a, b)) union(a.id, b.id, byDoc);
        }
      }
    }
  };
  const push = (map: Map<string, SnapReceipt[]>, key: string, r: SnapReceipt) => map.set(key, [...(map.get(key) ?? []), r]);
  const numbers = ownNumbersOnly(sorted);
  const byDoc = new Map<string, SnapReceipt[]>();
  const byNumber = new Map<string, SnapReceipt[]>();
  const byPayment = new Map<string, SnapReceipt[]>();
  for (const r of sorted) {
    // The document number links alone only when it was read surely (MUT-2764) and is not the vendor's own.
    const doc = normalizeDocumentNumber(r.documentNumber);
    if (doc && numbers(r).some((n) => n.sure && normalizeDocumentNumber(n.value) === doc)) push(byDoc, doc, r);
    for (const key of new Set(numbers(r).map((n) => normalizeDocumentNumber(n.value)))) if (key) push(byNumber, key, r);
    if (r.date && r.totalMinor !== null && r.currency) push(byPayment, `${r.currency}|${r.totalMinor}|${r.date}`, r);
  }
  const says = (a: SnapReceipt, b: SnapReceipt) => compareNumbers(numbers(a), numbers(b)).says;
  // MUT-2093: one number links two documents of one payment only when both carry the same total.
  linkWithin(byDoc, true, sameTotal);
  // MUT-2764: one number of one kind is one document, whatever the total, currency or date; only ever SUGGESTED when the
  // totals differ.
  linkWithin(byNumber, false, (a, b) => hasTotal(a) && hasTotal(b) && says(a, b) === 'same');
  // An invoice and its receipt often carry two different numbers (Stripe's invoice and receipt): the payment path links
  // them anyway, SUGGESTED. Two same-price purchases on one day are then one suggestion to dismiss, never applied.
  // MUT-2764: two numbers of one kind that differ are two purchases, however alike the total and the day.
  linkWithin(byPayment, false, (a, b) => says(a, b) !== 'different' && says(a, b) !== 'linked');

  const groups = new Map<string, SnapReceipt[]>();
  for (const r of sorted) {
    const root = find(r.id);
    groups.set(root, [...(groups.get(root) ?? []), r]);
  }
  return [...groups.entries()]
    .filter(([, list]) => list.length > 1 && list.some((r) => r.filingStatus === 'TO_REVIEW'))
    .map(([root, list]) => {
      const pairs = list.flatMap((a, i) => list.slice(i + 1).map((b) => [a, b] as const));
      const decided = pairs.map(([a, b]) => compareNumbers(numbers(a), numbers(b))).find((v) => v.says === 'same');
      return { receipts: [...list].sort(byAge), byDocumentNumber: !viaOther.has(root), sameNumber: decided?.on ?? null, invoiceAndReceipt: pairs.some(([a, b]) => invoiceAndReceipt(numbers(a), numbers(b))) };
    })
    .sort((a, b) => a.receipts[0]!.id.localeCompare(b.receipts[0]!.id));
}

/** A group's stable key: its receipt ids when short, else their hash (the column holds 200 characters). */
export function groupSubjectKey(group: PaymentGroup): string {
  const ids = group.receipts.map((r) => r.id).sort();
  return ids.length <= 3 ? `R2:${ids.join(',')}` : `R2:h:${createHash('sha256').update(ids.join(',')).digest('hex')}`;
}

/**
 * R2's findings: file the group onto one expense. The target is the expense a filed member already sits on (when they
 * all agree), else the group's R5 match. EXACT only on the document-number path with a sure target; without a target
 * the finding says "file both when one is approved" (`expenseId` null), SUGGESTED.
 */
export function r2Findings(groups: readonly PaymentGroup[], matches: ReadonlyMap<PaymentGroup, ProbeResult>): DraftFinding[] {
  return groups.map((group) => {
    const filedOn = [...new Set(group.receipts.filter((r) => r.filingStatus === 'FILED' && r.expenseId).map((r) => r.expenseId!))];
    const match = matches.get(group);
    const target = filedOn.length === 1 ? filedOn[0]! : filedOn.length === 0 ? (match?.candidates[0]?.expenseId ?? null) : null;
    const sure = filedOn.length === 1 || (filedOn.length === 0 && match?.exact === true);
    const first = group.receipts[0]!;
    return {
      rule: 'R2',
      confidence: group.byDocumentNumber && target !== null && sure ? 'EXACT' : 'SUGGESTED',
      subjectKey: groupSubjectKey(group),
      subjectOn: first.date ?? first.receivedOn,
      refs: { receiptIds: group.receipts.map((r) => r.id), expenseIds: target ? [target] : [], candidates: filedOn.length === 0 && match ? storedCandidates(match.candidates) : [] },
      action: 'FILE_TOGETHER',
      actionArgs: {
        receiptIds: group.receipts.map((r) => r.id),
        expenseId: target,
        ...(group.sameNumber ? { sameNumber: group.sameNumber.value, sameNumberKind: group.sameNumber.kind } : {}),
        ...(group.invoiceAndReceipt ? { relation: 'invoice_receipt' } : {}),
      },
    } satisfies DraftFinding;
  });
}
