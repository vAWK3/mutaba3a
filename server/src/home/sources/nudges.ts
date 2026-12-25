import type { HomeContext } from '../context.js';
import type { HomeCandidate } from '../types.js';
import { setupMissingOf } from './issuing.js';

/**
 * MUT-2043 (ADR-630): the get-started nudges, scoped to this profile, read only when no other card is waiting (the
 * payload builder asks). Business details while the invoicing setup lacks them; the first document once it can issue
 * and nothing is issued yet; the first receipt while the profile has none.
 */
export async function nudgeCards(ctx: HomeContext): Promise<HomeCandidate[]> {
  const { store, organization } = ctx;
  const [missing, documents, receipts] = await Promise.all([
    setupMissingOf(ctx),
    ctx.canIssue ? store.issuing.list(organization.id, {}, { limit: 1, cursor: null }) : Promise.resolve(null),
    store.expenseReceipts.countByFilingStatus(organization.id, { unknown: false }),
  ]);
  const out: HomeCandidate[] = [];
  if (missing.length > 0) out.push({ id: 'nudge_business_details', type: 'nudge_business_details', urgency: 'nudge', target: { route: 'profile_invoicing', params: { missing: missing.join(',') } } });
  else if (documents && documents.items.length === 0) out.push({ id: 'nudge_first_document', type: 'nudge_first_document', urgency: 'nudge', target: { route: 'issue', params: { action: 'issue' } } });
  if (receipts.toReview + receipts.filed === 0) out.push({ id: 'nudge_first_receipt', type: 'nudge_first_receipt', urgency: 'nudge', target: { route: 'scan', params: {} } });
  return out;
}
