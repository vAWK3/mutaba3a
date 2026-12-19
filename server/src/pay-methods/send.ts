import { grantedOnProfile } from '../feature-grants.js';
import { isBusinessProfile } from '../personal-profile.js';
import type { LedgerStore, Organization, PayMethodKind, PayMethodRecord, PrevLinkState, StatementLinkRecord } from '../repositories/ports.js';
import { ApiError } from '../errors.js';
import { payFactsOf, publicPayMethodOf, resolvePayMethods, type PayFacts } from './resolve.js';
import { payDetailsUntilFrom } from './rules.js';

/**
 * MUT-2275 (epic MUT-2005): a send carries the request's ways to pay. Each customer reminder and each statement-link send
 * runs the resolver (this send's ticks > the customer's choice > the business's defaults), stores the result on the link
 * with the message language (`setPay`), and the message itself only gains one line, "View and pay: {link}" (the
 * client's copy deck); the ways themselves are never in the message, only on the page behind the link.
 */

type PayStore = Pick<LedgerStore, 'features' | 'issuing' | 'paymentAccounts' | 'payMethods' | 'customerPayMethods' | 'statementLinks'>;

/** Whether ways to pay apply to this profile at all: HOW_TO_PAY (env or the owner's grant) and a business profile. */
export async function waysToPayApply(store: Pick<LedgerStore, 'features'>, organization: Organization, flagOn: boolean): Promise<boolean> {
  return isBusinessProfile(organization) && (await grantedOnProfile(store, organization, flagOn, 'how_to_pay'));
}

/** Where the ways of a send came from: this send's ticks, the customer's own choice, the business's defaults, or nothing. */
export type PayMethodsSource = 'request' | 'customer' | 'business' | 'none';

/** One resolved way as the owner reads it: the kind and just enough to recognise it, never the full account number. */
export interface OwnerPayMethod {
  id: string;
  kind: PayMethodKind;
  bankName?: string | null;
  last4?: string | null;
  urlHost?: string | null;
  city?: string | null;
  payee?: string | null;
}

function ownerPayMethodOf(method: PayMethodRecord, facts: PayFacts): OwnerPayMethod {
  switch (method.kind) {
    case 'BANK_TRANSFER': {
      const digits = facts.printedAccount?.accountNumber?.replace(/\D/g, '') ?? '';
      return { id: method.id, kind: method.kind, bankName: facts.printedAccount?.bankName ?? null, last4: digits ? digits.slice(-4) : null };
    }
    case 'PAY_LINK':
      return { id: method.id, kind: method.kind, urlHost: method.url ? new URL(method.url).host : null };
    case 'OFFICE':
      return { id: method.id, kind: method.kind, city: facts.city };
    case 'CHEQUE':
      return { id: method.id, kind: method.kind, payee: method.chequePayee ?? facts.legalName };
    default:
      return { id: method.id, kind: method.kind };
  }
}

/**
 * The ways a send to this customer would show: this send's ticks (null = not chosen) > the customer > the business.
 * Ticked ids the business does not have live are 422 PAY_METHOD_UNKNOWN; a ticked bank transfer whose consent or printed
 * account is gone is 409 BANK_SHARE_NOT_CONFIRMED. Nothing is written.
 */
export async function resolveForSend(store: PayStore, organization: Organization, customerId: string, requested: readonly string[] | null | undefined): Promise<{ ids: string[]; methods: OwnerPayMethod[]; source: PayMethodsSource }> {
  const [set, facts, own] = await Promise.all([store.payMethods.get(organization.id), payFactsOf(store, organization), store.customerPayMethods.get(organization.id, customerId)]);
  const byId = new Map(set.methods.map((m) => [m.id, m]));
  for (const [i, id] of [...new Set(requested ?? [])].entries()) {
    const method = byId.get(id);
    if (!method) throw new ApiError('VALIDATION_FAILED', 'That way to pay is not on', { reason: 'PAY_METHOD_UNKNOWN', field: `payMethodIds[${i}]` });
    if (method.kind === 'BANK_TRANSFER' && publicPayMethodOf(method, facts) === null) throw new ApiError('CONFLICT', 'Turn the bank transfer on again first', { reason: 'BANK_SHARE_NOT_CONFIRMED' });
  }
  const ids = resolvePayMethods({ requested: requested ?? null, customer: own?.payMethodIds ?? null, methods: set.methods, facts });
  const methods = ids.map((id) => ownerPayMethodOf(byId.get(id)!, facts));
  const source: PayMethodsSource = requested != null ? 'request' : own?.payMethodIds != null ? 'customer' : ids.length > 0 ? 'business' : 'none';
  return { ids, methods, source };
}

/** The ids a send to this customer would show (see `resolveForSend`). */
export async function payIdsForSend(store: PayStore, organization: Organization, customerId: string, requested: readonly string[] | null | undefined): Promise<string[]> {
  return (await resolveForSend(store, organization, customerId, requested)).ids;
}

/** What the link says before a send overwrites it, kept on the reminder so Undo can put it back. */
export function prevLinkOf(link: Pick<StatementLinkRecord, 'id' | 'payMethodIds' | 'payDetailsUntil' | 'language'>): PrevLinkState {
  return { linkId: link.id, payMethodIds: link.payMethodIds ?? null, payDetailsUntil: link.payDetailsUntil ?? null, language: link.language };
}

/**
 * At a send (the caller has checked `waysToPayApply`): stores the resolved ids, the end of the bank details' window
 * (`now` + 60 days) and the message language on the link, and returns the ids.
 */
export async function recordPayOnLink(
  store: PayStore,
  organization: Organization,
  link: Pick<StatementLinkRecord, 'id' | 'customerId'>,
  input: { requested?: readonly string[] | null | undefined; language: string; now: Date },
): Promise<string[]> {
  const ids = await payIdsForSend(store, organization, link.customerId, input.requested);
  await store.statementLinks.setPay({ organizationId: organization.id, id: link.id, payMethodIds: ids, payDetailsUntil: payDetailsUntilFrom(input.now), language: input.language });
  return ids;
}
