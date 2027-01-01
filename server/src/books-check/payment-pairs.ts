import { addDays, type IsoDate } from '../dates.js';
import { moneyInMtb3a } from '../malafat/two-way.js';
import { isLookalike, LOOKALIKE_DAYS, recordedBetween, recordedIn, type Recorded } from '../payments/lookalike.js';
import { entriesPaidBy } from '../payments/document-guard.js';
import type { LedgerStore, Organization } from '../repositories/ports.js';
import { dataFingerprint } from './fingerprint.js';
import { pairKey, paymentParts } from './rules/r27-same-payment.js';
import type { JoinBlock, SnapPairSide, SnapPaymentPair } from './types.js';

/** MUT-2560 (R27): where the pairs of payments are read. */
export type PaymentPairStore = Pick<LedgerStore, 'payments' | 'receivables' | 'cheques' | 'customers' | 'projects' | 'issuing'>;

/** `documented`: a receipt was issued for it, or it paid an entry an invoice was issued for, which keeps the payment it has. */
type Side = Recorded & { documented: boolean };

/**
 * Of two entries of the same money, the one with an issued document stays; otherwise the one recorded in MTB3A, not the
 * one that came through Malafat (Basel, 2026-12-31); otherwise the earlier one.
 */
export function stays(a: Side, b: Side): [keep: Side, drop: Side] {
  if (a.documented !== b.documented) return a.documented ? [a, b] : [b, a];
  const here = (s: Side) => recordedIn(s.payment) === 'MTB3A';
  if (here(a) !== here(b)) return here(a) ? [a, b] : [b, a];
  const order = a.payment.createdAt.getTime() - b.payment.createdAt.getTime() || (a.payment.id < b.payment.id ? -1 : 1);
  return order < 0 ? [a, b] : [b, a];
}

export function joinBlock(keep: Side, drop: Side): JoinBlock | null {
  if (keep.documented && drop.documented) return 'BOTH_DOCUMENTS';
  if (drop.money.chequeNumber) return 'CHEQUE';
  if (keep.money.amountMinor !== drop.money.amountMinor || keep.money.withheldMinor !== drop.money.withheldMinor) return 'AMOUNTS_DIFFER';
  return null;
}

/** The pairs of a firm's payments since a day, without the ones a person ignored. Each payment is in one pair at most: three alike come one after the other. */
export async function loadPaymentPairs(store: PaymentPairStore | null, organization: Organization, from: IsoDate, today: IsoDate, dismissals: ReadonlyMap<string, string> = new Map()): Promise<SnapPaymentPair[]> {
  if (!store || !moneyInMtb3a(organization)) return [];
  const recorded = await recordedBetween(store, organization.id, { from: addDays(from, -LOOKALIKE_DAYS), to: today });
  const pairs: SnapPaymentPair[] = [];
  for (const [a, b] of pairUp(recorded, (a, b) => isIgnored(dismissals, a.payment, b.payment))) {
    const [keep, drop] = stays(await sideOf(store, a), await sideOf(store, b));
    pairs.push({ keep: await drawn(store, keep), drop: await drawn(store, drop), currency: keep.payment.currency, blocked: joinBlock(keep, drop) });
  }
  return pairs;
}

export async function sideOf(store: PaymentPairStore, recorded: Recorded): Promise<Side> {
  const { organizationId, id } = recorded.payment;
  const documented = (await store.issuing.moneyDocumentOn(organizationId, id)) !== null || (await entriesPaidBy(store, organizationId, id)).some((r) => r.origin === 'ISSUED_DOCUMENT');
  return { ...recorded, documented };
}

const isIgnored = (dismissals: ReadonlyMap<string, string>, a: Recorded['payment'], b: Recorded['payment']) =>
  dismissals.get(pairKey(a.id, b.id)) === dataFingerprint(paymentParts([a, b]).map((id) => ({ id, version: 0 })));

/** Oldest first; each takes the nearest later one that may be the same and was not ignored, so an ignored pair hides no third entry. */
export function pairUp(recorded: readonly Recorded[], ignored: (a: Recorded, b: Recorded) => boolean = () => false): Array<[Recorded, Recorded]> {
  const rows = [...recorded].sort((a, b) => a.money.receivedOn.localeCompare(b.money.receivedOn) || a.payment.id.localeCompare(b.payment.id));
  const taken = new Set<string>();
  const pairs: Array<[Recorded, Recorded]> = [];
  rows.forEach((a, i) => {
    if (taken.has(a.payment.id)) return;
    const b = rows.slice(i + 1).find((r) => !taken.has(r.payment.id) && isLookalike(a.money, r.money) && !ignored(a, r));
    if (!b) return;
    taken.add(a.payment.id).add(b.payment.id);
    pairs.push([a, b]);
  });
  return pairs;
}

async function drawn(store: PaymentPairStore, { payment }: Side): Promise<SnapPairSide> {
  const [customer, project] = await Promise.all([
    payment.customerId ? store.customers.getById(payment.organizationId, payment.customerId) : null,
    payment.projectId ? store.projects.getById(payment.organizationId, payment.projectId) : null,
  ]);
  return { id: payment.id, version: payment.version, number: payment.number, receivedOn: payment.receivedOn, amountMinor: payment.amountMinor, customerName: customer?.name ?? null, projectName: project?.name ?? null, recordedIn: recordedIn(payment) };
}
