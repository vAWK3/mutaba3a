import type { IssuerDetailsRecord, LedgerStore, Organization, PaymentAccountRecord, PayMethodKind, PayMethodRecord, StatementLinkRecord } from '../repositories/ports.js';
import { maskedNumber, OLD_LINKS_SHOW_NONE, PAY_LINK_ALLOWED, payDetailsOpen } from './rules.js';

/**
 * MUT-2274 (epic MUT-2005): which ways to pay a customer sees, and what each one shows. One resolver for the send (and
 * the draft, so the owner sees what the link will show) and one reader for the public page:
 *  - at a send, `resolvePayMethods`: this send's ticks > the customer's choice > the business's on-by-default ways,
 *    kept to the live, complete ways, in the business's order; the result is stored on the link (`setPay`);
 *  - on the page, `servedPayMethods`: the link's snapshot ∩ the ways live and complete now, bank details and the payment
 *    link only inside the link's window. Turning a way off hides it on every link at once; turning one on reaches a
 *    customer with the next send.
 * Phone and office are read live from Business details (one business identity, ADR-557), never copied.
 */

/** What the ways read from the rest of the profile, gathered once per request (`payFactsOf`). */
export interface PayFacts {
  /** The legal name (Business details), else the profile's name: the cheque payee by default. */
  legalName: string;
  phone: string | null;
  /** Business details' address and city, else the profile's own address. */
  address: string | null;
  city: string | null;
  /** The live BANK account printed on invoices, with its full details (ADR-488), or null. */
  printedAccount: PaymentAccountRecord | null;
}

/** The facts the ways read, from Business details, the profile and its printed account. */
export async function payFactsOf(store: Pick<LedgerStore, 'issuing' | 'paymentAccounts'>, organization: Organization): Promise<PayFacts> {
  const [issuer, accounts] = await Promise.all([store.issuing.getIssuer(organization.id), store.paymentAccounts.list(organization.id, { includeArchived: false })]);
  return factsFrom(organization, issuer, accounts);
}

export function factsFrom(organization: Pick<Organization, 'name' | 'addressLine1' | 'city'>, issuer: Pick<IssuerDetailsRecord, 'legalName' | 'phone' | 'address' | 'city'> | null, accounts: readonly PaymentAccountRecord[]): PayFacts {
  const blank = (v: string | null | undefined) => (v && v.trim().length > 0 ? v.trim() : null);
  const issuerAddress = blank(issuer?.address);
  return {
    legalName: blank(issuer?.legalName) ?? organization.name,
    phone: blank(issuer?.phone),
    address: issuerAddress ?? blank(organization.addressLine1),
    city: issuerAddress ? blank(issuer?.city) : (blank(organization.city) ?? blank(issuer?.city)),
    printedAccount: printedBankAccountOf(accounts),
  };
}

/** The one account printed on invoices, when it is a live BANK account that holds its account number. */
export function printedBankAccountOf(accounts: readonly PaymentAccountRecord[]): PaymentAccountRecord | null {
  return accounts.find((a) => a.kind === 'BANK' && a.onDocuments && a.archivedAt === null && a.accountNumber !== null) ?? null;
}

/** Whether a way has everything it shows, now. Incomplete ways are never served (nor chosen at a send). */
export function isComplete(method: PayMethodRecord, facts: PayFacts): boolean {
  switch (method.kind) {
    case 'BANK_TRANSFER':
      // The owner turned on this account; a different printed account needs turning on again.
      return facts.printedAccount !== null && method.paymentAccountId === facts.printedAccount.id && method.bankSharedConfirmedAt !== null;
    case 'PAY_LINK':
      return PAY_LINK_ALLOWED && method.url !== null;
    case 'PHONE':
      return facts.phone !== null;
    case 'OFFICE':
      return facts.address !== null;
    case 'CHEQUE':
    case 'CASH':
      return true;
  }
}

/**
 * At a send: the ids the link will show. `requested` (this send's ticks) wins over `customer` (the customer's own
 * choice), which wins over the business's on-by-default ways; null means "not chosen at that level". Unknown, archived
 * and incomplete ids drop out; the order is always the business's.
 */
export function resolvePayMethods(input: { requested?: readonly string[] | null; customer: readonly string[] | null; methods: readonly PayMethodRecord[]; facts: PayFacts }): string[] {
  const live = input.methods.filter((m) => m.archivedAt === null && isComplete(m, input.facts));
  const chosen = new Set(input.requested ?? input.customer ?? live.filter((m) => m.onByDefault).map((m) => m.id));
  return [...live].sort((a, b) => a.position - b.position).filter((m) => chosen.has(m.id)).map((m) => m.id);
}

/**
 * A link's snapshot: what its last send stored. A link never sent with ways to pay (made before MUT-2274) shows none
 * while OLD_LINKS_SHOW_NONE holds; otherwise it follows the customer's or the business's ways now. The one branch
 * Basel's answer (inbox mut-2274-1218165119-2) changes.
 */
export function snapshotOf(link: Pick<StatementLinkRecord, 'payMethodIds'>, fallback: () => string[]): string[] {
  if (link.payMethodIds != null) return link.payMethodIds;
  return OLD_LINKS_SHOW_NONE ? [] : fallback();
}

/** What the customer sees of one way (the public shape; `PayMethodPublic` in OpenAPI). */
export type PublicPayMethod =
  | { kind: 'BANK_TRANSFER'; bankCode: string | null; bankName: string | null; branchCode: string | null; accountNumber: string | null; holderName: string | null; iban: string | null }
  | { kind: 'PAY_LINK'; url: string }
  | { kind: 'PHONE'; phone: string }
  | { kind: 'OFFICE'; address: string; city: string | null; hours: string | null }
  | { kind: 'CHEQUE'; payee: string }
  | { kind: 'CASH' };

/** One way's public fields, or null when it is incomplete. `masked` hides the account number and IBAN but their last 4. */
export function publicPayMethodOf(method: PayMethodRecord, facts: PayFacts, masked = false): PublicPayMethod | null {
  if (!isComplete(method, facts)) return null;
  switch (method.kind) {
    case 'BANK_TRANSFER': {
      const a = facts.printedAccount!;
      return { kind: 'BANK_TRANSFER', bankCode: a.bankCode, bankName: a.bankName, branchCode: a.branchCode, accountNumber: masked ? maskedNumber(a.accountNumber) : a.accountNumber, holderName: a.holderName, iban: masked ? maskedNumber(a.iban) : a.iban };
    }
    case 'PAY_LINK':
      return { kind: 'PAY_LINK', url: method.url! };
    case 'PHONE':
      return { kind: 'PHONE', phone: facts.phone! };
    case 'OFFICE':
      return { kind: 'OFFICE', address: facts.address!, city: facts.city, hours: method.officeHours };
    case 'CHEQUE':
      return { kind: 'CHEQUE', payee: method.chequePayee ?? facts.legalName };
    case 'CASH':
      return { kind: 'CASH' };
  }
}

/** The kinds that carry details a stale forward should not keep showing: only inside the link's window. */
const WINDOWED: ReadonlySet<PayMethodKind> = new Set(['BANK_TRANSFER', 'PAY_LINK']);

/** On the public page: the snapshot's ways that are live and complete now, in the business's order, windowed. */
export function servedPayMethods(input: { link: Pick<StatementLinkRecord, 'payMethodIds' | 'payDetailsUntil'>; methods: readonly PayMethodRecord[]; facts: PayFacts; now: Date; fallback: () => string[] }): PublicPayMethod[] {
  const shown = new Set(snapshotOf(input.link, input.fallback));
  const open = payDetailsOpen(input.link.payDetailsUntil, input.now);
  const out: PublicPayMethod[] = [];
  for (const m of [...input.methods].sort((a, b) => a.position - b.position)) {
    if (m.archivedAt !== null || !shown.has(m.id) || (WINDOWED.has(m.kind) && !open)) continue;
    const view = publicPayMethodOf(m, input.facts);
    if (view) out.push(view);
  }
  return out;
}

/** The ways a send to this customer would show now (customer > business; a send's own ticks come with MUT-2275). */
export async function resolvedForCustomer(store: Pick<LedgerStore, 'issuing' | 'paymentAccounts' | 'payMethods' | 'customerPayMethods'>, organization: Organization, customerId: string): Promise<string[]> {
  const [set, facts, own] = await Promise.all([store.payMethods.get(organization.id), payFactsOf(store, organization), store.customerPayMethods.get(organization.id, customerId)]);
  return resolvePayMethods({ customer: own?.payMethodIds ?? null, methods: set.methods, facts });
}
