import { createHash } from 'node:crypto';
import { registrationKey, scoreVendorName, vendorNameKey } from '../../vendors/keys.js';
import { compareNumbers, normalizeDocumentNumber } from '../../expenses/identifiers.js';
import { VENDOR_EQUAL_SCORE } from '../match.js';
import type { SnapReceipt } from '../types.js';
import { byAge, type DraftFinding } from './draft.js';
import { storedCandidates, type ProbeResult } from './r5-receipt-expense.js';

/** Two or more receipts of one payment (an invoice and its receipt), oldest first. */
export interface PaymentGroup {
  receipts: SnapReceipt[];
  /** Every link in the group is an equal document number with the same vendor: the only EXACT path (plan D4). */
  byDocumentNumber: boolean;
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

/**
 * MUT-2093: the number is printed by this vendor on receipts of different totals, so it is the vendor's (an address, a
 * phone, an account), not one document's: two documents of one payment never differ in total.
 */
function vendorConstant(sharing: readonly SnapReceipt[], of: SnapReceipt): boolean {
  const totals = new Set(sharing.filter((r) => r.totalMinor !== null && r.currency && sameReceiptVendor(r, of)).map((r) => `${r.currency}|${r.totalMinor}`));
  return totals.size > 1;
}

/**
 * R2's grouping (plan D4): receipts of one payment. Linked by an equal normalised document number, the same vendor and
 * the same total (MUT-2093), or by the same vendor, total, currency and date (an invoice and the receipt for it). Copies of one file are R1's and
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
          if (sameReceiptVendor(a, b) && also(a, b)) union(a.id, b.id, byDoc);
        }
      }
    }
  };
  const push = (map: Map<string, SnapReceipt[]>, key: string, r: SnapReceipt) => map.set(key, [...(map.get(key) ?? []), r]);
  const byDoc = new Map<string, SnapReceipt[]>();
  const byPayment = new Map<string, SnapReceipt[]>();
  for (const r of sorted) {
    const doc = normalizeDocumentNumber(r.documentNumber);
    if (doc) push(byDoc, doc, r);
    if (r.date && r.totalMinor !== null && r.currency) push(byPayment, `${r.currency}|${r.totalMinor}|${r.date}`, r);
  }
  // MUT-2093: one number links two documents of one payment only when both carry the same total, and never a number the
  // vendor prints on receipts of different totals (Namecheap's street number, 4600, read as the document number).
  linkWithin(byDoc, true, (a, b) => sameTotal(a, b) && !vendorConstant(byDoc.get(normalizeDocumentNumber(a.documentNumber)!)!, a));
  // An invoice and its receipt often carry two different numbers (Stripe's invoice and receipt): the payment path links
  // them anyway, SUGGESTED. Two same-price purchases on one day are then one suggestion to dismiss, never applied.
  // MUT-2764: two numbers of one kind that differ are two purchases, however alike the total and the day.
  linkWithin(byPayment, false, (a, b) => compareNumbers(a.numbers ?? [], b.numbers ?? []).says !== 'different');

  const groups = new Map<string, SnapReceipt[]>();
  for (const r of sorted) {
    const root = find(r.id);
    groups.set(root, [...(groups.get(root) ?? []), r]);
  }
  return [...groups.entries()]
    .filter(([, list]) => list.length > 1 && list.some((r) => r.filingStatus === 'TO_REVIEW'))
    .map(([root, list]) => ({ receipts: [...list].sort(byAge), byDocumentNumber: !viaOther.has(root) }))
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
      actionArgs: { receiptIds: group.receipts.map((r) => r.id), expenseId: target },
    } satisfies DraftFinding;
  });
}
