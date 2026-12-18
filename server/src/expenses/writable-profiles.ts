import { malafatBlocksMoney, ownsProfile } from '../personal-profile.js';
import { visibleOnly, type VisibilityUser } from '../profile-visibility.js';
import type { LedgerStore, Organization } from '../repositories/ports.js';

/**
 * MUT-1390: the profiles where a person writes expenses: the ones they own or co-own, and the ones they keep books
 * for as a BOOKKEEPER. Never an accountant's read-only book, never a firm they only submit to (SUBMITTER), never a
 * Malafat firm whose money is still Malafat's (that one is Malafat's connector's to reach; MUT-1899: unless MTB3A owns its money). One list for MUT-1358's targets and the MCP suggestion.
 */
export async function writableExpenseProfiles(store: Pick<LedgerStore, 'memberships' | 'organizations'>, user: VisibilityUser): Promise<Organization[]> {
  const userId = user.id;
  const memberships = await store.memberships.listByUser(userId);
  const organizations = await Promise.all(memberships.map((m) => store.organizations.getById(m.organizationId)));
  const writable = organizations.flatMap((organization, i) => {
    const role = memberships[i]!.role;
    if (!organization || malafatBlocksMoney(organization)) return [];
    return ownsProfile(organization, userId, role) || role === 'BOOKKEEPER' ? [organization] : [];
  });
  // MUT-2122: a target list is a pick, so a hidden Personal is not offered.
  return visibleOnly(user, writable, (o) => o);
}
