import type { BrandLocale, BusinessNames, LedgerStore } from '../repositories/ports.js';

/**
 * MUT-2861: a business's name as a person reads it: the one in their language, else the English one, else the main name.
 * Documents keep their own document languages and don't come here.
 */
export const pickName = (names: BusinessNames | undefined, locale: BrandLocale, main: string): string => names?.[locale] ?? names?.en ?? main;

/** `pickName` for one business, for a mail or a notice. */
export async function businessName(store: Pick<LedgerStore, 'businessBrand'>, organization: { id: string; name: string }, locale: BrandLocale): Promise<string> {
  return pickName((await store.businessBrand.names([organization.id])).get(organization.id), locale, organization.name);
}

/** The same beside a claim's `businessName`. */
export async function namesBesideClaim(store: Pick<LedgerStore, 'businessBrand'>, organizationId: string): Promise<{ businessNames?: BusinessNames }> {
  const businessNames = (await store.businessBrand.names([organizationId])).get(organizationId);
  return businessNames ? { businessNames } : {};
}

/** MUT-2861: spread into an answer that names a business with `profileName`; nothing when it has no name per language. */
export async function profileNamesOf(store: Pick<LedgerStore, 'businessBrand'>, organizationId: string): Promise<{ profileNames?: BusinessNames }> {
  const profileNames = (await store.businessBrand.names([organizationId])).get(organizationId);
  return profileNames ? { profileNames } : {};
}

/** The same beside a `firmName`. */
export async function firmNamesOf(store: Pick<LedgerStore, 'businessBrand'>, organizationId: string): Promise<{ firmNames?: BusinessNames }> {
  const firmNames = (await store.businessBrand.names([organizationId])).get(organizationId);
  return firmNames ? { firmNames } : {};
}
