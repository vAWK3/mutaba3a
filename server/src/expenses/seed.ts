import type { Context } from 'hono';
import { sessionAuth, type AppEnv } from '../auth/middleware.js';
import { profileTypeOf } from '../personal-profile.js';
import type { LedgerStore } from '../repositories/ports.js';
import { presetFor } from './presets.js';

/**
 * The first read or write of a profile with no categories seeds its preset in the person's language, as SYSTEM. MUT-2136:
 * the offers and the review run it too, so a setup review on a brand-new profile adds to the preset, never replaces it.
 * MUT-1516: so do the budget's question sets. An accountant only reads (MUT-559): the owner's first read seeds.
 */
export async function seedCategoriesIfEmpty(c: Context<AppEnv>, store: Pick<LedgerStore, 'expenseCategories' | 'audit'>): Promise<void> {
  const { organization, user, malafatConnected } = sessionAuth(c);
  if ((await store.expenseCategories.list(organization.id, { includeArchived: true })).length > 0) return;
  // profileTypeOf: a MUT-120 profile the old revision wrote unstamped is still PERSONAL (qa-reconcile D1); it seeds once, so it must be right.
  const { preset, categories } = presetFor({ malafatFirm: malafatConnected === true, profileType: profileTypeOf(organization) }, user.locale);
  if (await store.expenseCategories.seed(organization.id, categories, c.get('now')())) {
    await store.audit.append({ organizationId: organization.id, actorType: 'SYSTEM', actorId: null, action: 'expense_category.seeded', entityType: 'expense_category', entityId: null, metadata: { preset, count: categories.length, locale: user.locale }, requestId: c.get('requestId') });
  }
}
