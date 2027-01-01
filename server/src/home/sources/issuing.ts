import { isWalkInSalesCustomer } from '../../customers/walk-in.js';
import { confirmedCountryOf, rulesOf } from '../../jurisdictions/index.js';
import { isMalafatFirm } from '../../personal-profile.js';
import { setupMissing, type SetupMissing } from '../../routes/issuing.js';
import { taxIdentityGaps } from '../../tax-identity/required.js';
import type { HomeContext } from '../context.js';
import type { HomeCandidate } from '../types.js';

/**
 * MUT-2043 (ADR-630): the cards issuing drives, only where the caller may issue (`canIssue`). A Malafat firm's setup is
 * Malafat's (MUT-726), so it never asks for business details here.
 */

/** What the invoicing setup still lacks (`setupMissing`, the issue route's own gate). */
export async function setupMissingOf(ctx: HomeContext): Promise<SetupMissing[]> {
  if (!ctx.canIssue || isMalafatFirm(ctx.organization)) return [];
  const { store, organization } = ctx;
  const [issuer, setup] = await Promise.all([store.issuing.getIssuer(organization.id), store.issuing.getSetup(organization.id)]);
  const gaps = ctx.flags.taxIdentity ? taxIdentityGaps(await store.taxIdentities.issuingFactsOf(organization.id), (await rulesOf(store, organization.id)).taxIdentity.requiredForIssuing) : [];
  return setupMissing(issuer, setup, await confirmedCountryOf(store, organization.id), gaps);
}

/** One card per customer with something To issue (or To attach); the oldest item's number names a single one. */
export async function toIssueCards(ctx: HomeContext): Promise<HomeCandidate[]> {
  // MUT-2008 (ADR-657): a repeat schedule's dates count like the other origins (no card of their own). Read alongside
  // the list (MUT-2844): there are none where the profile issues elsewhere.
  const [{ items: due, action }, repeats] = await Promise.all([ctx.shared.toIssue(), ctx.shared.repeatDue()]);
  const items: Array<{ customerId: string | null; date: string; entry: { id: string; number: string; kind: string } }> = [...due, ...repeats.map((r) => ({ customerId: r.customerId, date: r.date, entry: { id: r.scheduleId, number: '', kind: 'repeat' } }))];
  if (items.length === 0) return [];
  const byCustomer = new Map<string | null, typeof items>();
  for (const item of items) byCustomer.set(item.customerId, [...(byCustomer.get(item.customerId) ?? []), item]);
  const names = await customerNames(ctx, [...byCustomer.keys()].filter((id): id is string => id !== null));
  return [...byCustomer].map(([customerId, list]) => {
    const oldest = [...list].sort((a, b) => a.date.localeCompare(b.date) || a.entry.id.localeCompare(b.entry.id))[0]!;
    const name = customerId ? names.get(customerId) : undefined;
    return {
      id: `to_issue:${customerId ?? 'none'}`,
      type: 'to_issue' as const,
      urgency: 'open' as const,
      subject: customerId ? { kind: 'customer' as const, id: customerId, ...(name ? { name } : {}), ...(list.length === 1 && oldest.entry.number ? { number: oldest.entry.number } : {}) } : { kind: 'entry' as const, id: oldest.entry.id, number: oldest.entry.number },
      count: list.length,
      target: { route: 'issue' as const, params: { action: action === 'ATTACH' ? 'attach' : 'issue', ...(customerId ? { customerId } : { entryId: oldest.entry.id, entryKind: oldest.entry.kind }) } },
    };
  });
}

/** Business details block an issue only once something waits to be issued; before that it is a get-started nudge. */
export async function businessDetailsCards(ctx: HomeContext): Promise<HomeCandidate[]> {
  const missing = await setupMissingOf(ctx);
  if (missing.length === 0) return [];
  const { items, action } = await ctx.shared.toIssue();
  if (action !== 'ISSUE' || items.length === 0) return [];
  return [{ id: 'business_details_missing', type: 'business_details_missing', urgency: 'open', target: { route: 'profile_invoicing', params: { missing: missing.join(',') } } }];
}

/**
 * Customer names for these ids (archived ones too: their history still names them), in one read (MUT-2844: a read per
 * customer queued on the pool and could run a source out of time). The walk-in sales account is no customer to name.
 */
export async function customerNames(ctx: HomeContext, ids: readonly string[]): Promise<Map<string, string>> {
  return ctx.store.customers.namesOf(ctx.organization.id, ids.filter((id) => !isWalkInSalesCustomer(ctx.organization.id, id)));
}
