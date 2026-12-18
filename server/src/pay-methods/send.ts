import { grantedOnProfile } from '../feature-grants.js';
import { isBusinessProfile } from '../personal-profile.js';
import type { LedgerStore, Organization, StatementLinkRecord } from '../repositories/ports.js';
import { payFactsOf, resolvePayMethods } from './resolve.js';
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

/** The ids a send to this customer would show: this send's ticks (null = not chosen) > the customer > the business. */
export async function payIdsForSend(store: PayStore, organization: Organization, customerId: string, requested: readonly string[] | null | undefined): Promise<string[]> {
  const [set, facts, own] = await Promise.all([store.payMethods.get(organization.id), payFactsOf(store, organization), store.customerPayMethods.get(organization.id, customerId)]);
  return resolvePayMethods({ requested: requested ?? null, customer: own?.payMethodIds ?? null, methods: set.methods, facts });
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
