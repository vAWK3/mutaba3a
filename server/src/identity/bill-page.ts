import type { LedgerStore, Organization } from '../repositories/ports.js';

/**
 * MUT-2706: the businesses whose bill on business.brmajiyat.com `userId` can open. The page lets in the Barmajiyat
 * team's owner, who is `ownerUserId`, else the firm's named owner (ADR-795 d8), so the person needs a linked Barmajiyat
 * account and the business needs a team. A personal profile has neither a team nor a bill of its own.
 */
export async function billPagesOf(store: Pick<LedgerStore, 'barmajiyatIdentities' | 'businessTeams'>, userId: string, organizations: readonly Organization[]): Promise<Set<string>> {
  const owned = organizations.filter((o) => o.personalOwnerUserId === null && o.profileType !== 'PERSONAL' && (o.ownerUserId ?? o.firmOwnerUserId) === userId);
  if (owned.length === 0 || !(await store.barmajiyatIdentities.findByUser(userId))) return new Set();
  const teams = await Promise.all(owned.map((o) => store.businessTeams.get(o.id)));
  return new Set(owned.filter((_, i) => teams[i] !== null).map((o) => o.id));
}
