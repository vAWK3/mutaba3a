import { identityBlockOf } from '../business-identity/read.js';
import { nativePageLayout } from '../doc-layout/native.js';
import type { Contacts } from '../issuing/held-contacts.js';
import { brandedIssuer, hasContact } from '../issuing/malafat-brand.js';
import type { AccentKey, DocumentStyle, INK_COLOURS } from '../issuing/types.js';
import type { BrandPackRecord, BusinessBrandRecord, IssuerDetailsRecord, IssuingSetupRecord, LedgerStore, Organization } from '../repositories/ports.js';
import type { TaxIdentityRecord } from '../tax-identity/records.js';
import { defaultBusinessBrand } from './defaults.js';
import { PAGE_LAYOUT_BOUNDS } from './page-layout.js';
import { rulesOf, type CountryRules } from '../jurisdictions/index.js';

/**
 * MUT-1883 (ADR-542): one business profile, read as one record. What already lives elsewhere is read from there and never
 * copied: the identity from Business details (ADR-554, the issuer copy where they hold nothing), the contacts and the
 * letterhead from the issuer details (before those exist, the contacts held on the profile, MUT-2791), the images from the invoicing setup; the rest from `business_brand`. While a brand
 * pack from the retired push is kept, the contacts and letterhead read as the next document prints them (the pack over
 * the details), so the editor shows what prints.
 */

/** Tier 1 (the brief's order): required before a document is issued. */
export const ESSENTIAL_ITEMS = ['legalName', 'businessType', 'number', 'address', 'contact'] as const;
/** Tier 2, in the order the "next" suggestion walks it. Never blocks. */
export const RECOMMENDED_ITEMS = ['logo', 'brandColor', 'languages', 'signature', 'stamp', 'letterhead'] as const;

export type EssentialItem = (typeof ESSENTIAL_ITEMS)[number];
export type RecommendedItem = (typeof RECOMMENDED_ITEMS)[number];

export interface BrandTierInput {
  identity: { legalName: string | null; businessType: string | null; hasNumber: boolean; hasAddress: boolean };
  contacts: Pick<IssuerDetailsRecord, 'phone' | 'email' | 'website'>;
  images: { logo: boolean; signature: boolean; stamp: boolean };
  signerName: string | null;
  letterheadChosen: boolean;
  brand: Pick<BusinessBrandRecord, 'brandColor' | 'documentLanguages' | 'locales'>;
}

const filled = (v: string | null | undefined) => !!v?.trim();

/** What each tier still lacks, in order, and the one recommended item to suggest next (null when none is missing). */
export function brandTiers(input: BrandTierInput): { essential: EssentialItem[]; recommended: RecommendedItem[]; next: RecommendedItem | null } {
  const essentialMissing: Record<EssentialItem, boolean> = {
    legalName: !filled(input.identity.legalName),
    businessType: !filled(input.identity.businessType),
    number: !input.identity.hasNumber,
    address: !input.identity.hasAddress,
    contact: !hasContact(input.contacts),
  };
  const languageFilled = (locale: string) => {
    const own = input.brand.locales.find((l) => l.locale === locale);
    return filled(own?.firmName) && filled(own?.address);
  };
  const recommendedMissing: Record<RecommendedItem, boolean> = {
    logo: !input.images.logo,
    brandColor: !input.brand.brandColor,
    languages: !input.brand.documentLanguages.every(languageFilled),
    signature: !input.images.signature || !filled(input.signerName),
    stamp: !input.images.stamp,
    letterhead: !input.letterheadChosen,
  };
  const essential = ESSENTIAL_ITEMS.filter((i) => essentialMissing[i]);
  const recommended = RECOMMENDED_ITEMS.filter((i) => recommendedMissing[i]);
  return { essential, recommended, next: recommended[0] ?? null };
}

export interface BusinessBrandSources {
  organization: Organization;
  issuer: IssuerDetailsRecord | null;
  setup: IssuingSetupRecord | null;
  identity: TaxIdentityRecord | null;
  brand: BusinessBrandRecord | null;
  pack: BrandPackRecord | null;
  /** MUT-2791: the contacts held while there are no issuer details. */
  held: Contacts;
  oneIdentity: boolean;
  rules: Pick<CountryRules, 'taxIdentity'>;
}

/** The union record GET /v1/business-brand answers. */
export function businessBrandView(sources: BusinessBrandSources) {
  const { organization, issuer, setup, identity, pack } = sources;
  const brand = sources.brand ?? defaultBusinessBrand(organization.id, issuer?.defaultLanguage ?? null);
  const printed = issuer && pack ? brandedIssuer(issuer, pack, issuer.defaultLanguage, sources.oneIdentity) : issuer;
  const block = identityBlockOf(identity, organization, sources.rules);
  const address = block.address ?? (filled(issuer?.address) && filled(issuer?.city) ? { line1: issuer!.address!, city: issuer!.city! } : null);
  const contacts = printed ? { phone: printed.phone, email: printed.email, website: printed.website } : { ...sources.held };
  const images = { logo: !!setup?.logoId, signature: !!setup?.signatureId, stamp: !!setup?.stampId };
  const legalName = block.legalName ?? (filled(issuer?.legalName) ? issuer!.legalName : null);
  const tiers = brandTiers({
    identity: { legalName, businessType: block.businessType ?? issuer?.dealerType ?? null, hasNumber: block.number !== null || filled(issuer?.vatId), hasAddress: address !== null },
    contacts,
    images,
    signerName: printed?.signerName ?? null,
    letterheadChosen: !!setup?.defaultsSavedAt || !!pack?.documentStyle,
    brand,
  });
  return {
    profileId: organization.id,
    version: brand.version,
    identity: { legalName, tradeName: identity?.tradeName ?? null, businessType: block.businessType, number: block.number ? { kind: block.number.kind, last4: block.number.last4 } : null, address },
    contacts,
    images,
    letterhead: printed
      ? { documentStyle: printed.documentStyle as DocumentStyle, ink: printed.ink as (typeof INK_COLOURS)[number], accent: printed.accent as AccentKey | null, signerName: printed.signerName, signLine: printed.signLine, footerNote: printed.footerNote }
      : null,
    brandColor: brand.brandColor,
    documentLanguages: brand.documentLanguages,
    locales: brand.locales,
    socialLinks: brand.socialLinks,
    replyToEmail: brand.replyToEmail,
    disclaimer: brand.disclaimer,
    pageLayout: brand.pageLayout,
    pageLayoutCustomised: brand.pageLayoutCustomised,
    // MUT-2298 (ADR-700 d1): what the next document prints: the saved layout, else the style's own.
    effectivePageLayout: brand.pageLayoutCustomised ? brand.pageLayout : nativePageLayout(printed?.documentStyle),
    pageLayoutBounds: PAGE_LAYOUT_BOUNDS,
    issuerVersion: issuer?.version ?? null,
    importPending: pack !== null,
    tiers,
  };
}

/**
 * Reads every source of the view for one profile. `withIdentity` false (an accountant's read-only door, which reaches
 * Business details only through its own client route) reads the identity from the issuer copy.
 */
export async function readBusinessBrand(store: Pick<LedgerStore, 'issuing' | 'taxIdentities' | 'businessBrand' | 'brandPacks'>, organization: Organization, oneIdentity: boolean, withIdentity = true) {
  const [issuer, held, setup, identity, brand, pack, rules] = await Promise.all([
    store.issuing.getIssuer(organization.id),
    store.issuing.getHeldContacts(organization.id),
    store.issuing.getSetup(organization.id),
    withIdentity ? store.taxIdentities.get(organization.id) : null,
    store.businessBrand.get(organization.id),
    store.brandPacks.get(organization.id),
    rulesOf(store, organization.id),
  ]);
  return businessBrandView({ rules, organization, issuer, held, setup, identity, brand, pack, oneIdentity });
}
