import type { BrandLocale, BrandPackRecord, FixLinkTemplates, IssuerDetailsRecord, IssuingSetupRecord } from '../repositories/ports.js';

/**
 * MUT-1740 (epic MUT-713, ADR-513 d5; `.claude/designs/mut-713/malafat-brand-pack.md`): a Malafat firm's documents use
 * the branding Malafat already holds. Malafat pushes its brand pack; MTB3A keeps the copy (issuing must not wait on
 * Malafat) and lays it over the issuer details at issue time, so each document snapshots what it printed (ADR-260).
 *
 * MUT-1883 (ADR-542): the push is retired (410). A pack already kept still lays over the details until the import script
 * moves it into the profile and deletes it (`import-brand-pack.ts`); after that a firm prints its own details, as any
 * profile does.
 */

/** Malafat's letterhead styles, as MTB3A's styles. One that has no match keeps the profile's own style. */
export const LETTERHEAD_STYLES: Readonly<Record<string, string>> = { classic: 'PROFESSIONAL', modern: 'MODERN', prestige: 'PROFESSIONAL' };

export const FOOTER_MAX = 300;

export const BRAND_LOCALES: readonly BrandLocale[] = ['ar', 'he', 'en'];

/** The name and address printed on a document in `language`: the language's own, else the pack's default. */
export function brandIdentityFor(pack: BrandPackRecord, language: string): { firmName: string | null; address: string | null } {
  const own = pack.locales.find((l) => l.locale === language);
  const filled = (v: string | null | undefined) => (v?.trim() ? v.trim() : null);
  return { firmName: filled(own?.firmName) ?? filled(pack.firmName), address: filled(own?.address) ?? filled(pack.address) };
}

/**
 * The issuer details a managed firm's document prints in `language`: the brand pack over what Malafat's Partner set.
 * The name is the registered name when it is filled (Basel 2026-12-11), else the firm's name in that language.
 *
 * MUT-1970 (ADR-557, `oneIdentity` = ONE_BUSINESS_IDENTITY on): the overlay ends for the identity. The legal name, the
 * address and the city print only from the issuer details, which hold the copy of Business details and the profile's
 * address (ADR-554); the pack never replaces or fills them. The brand stays: contacts, footer, letterhead style,
 * signatory, and the images (logo, signature, stamp) the PDF reads from the pack.
 */
export function brandedIssuer(issuer: IssuerDetailsRecord, pack: BrandPackRecord | null, language: string, oneIdentity = false): IssuerDetailsRecord {
  if (!pack) return issuer;
  const identity = brandIdentityFor(pack, language);
  const place = oneIdentity
    ? { legalName: issuer.legalName, address: issuer.address, city: issuer.city }
    : // The pack names no city: Malafat's address line carries it (the managed firm's gaps are `missingItems`).
      { legalName: issuer.legalName.trim() || identity.firmName || '', address: identity.address, city: null };
  return {
    ...issuer,
    ...place,
    phone: pack.phone,
    email: pack.email,
    website: pack.website,
    footerNote: pack.footerNote,
    documentStyle: (pack.documentStyle ?? issuer.documentStyle) as IssuerDetailsRecord['documentStyle'],
    signerName: pack.signatoryName ?? issuer.signerName,
  };
}

export interface MissingItem {
  /**
   * MUT-1853: `taxIdentity` = the profile's tax identity in MTB3A (Business details) lacks what issuing needs.
   * MUT-1883 (D4, MUT-1617's rule for every profile): `contact` = neither a phone nor an email is set.
   */
  item: 'firmName' | 'address' | 'contact' | 'vatId' | 'dealerType' | 'numbering' | 'footer' | 'taxIdentity';
  source: 'brand' | 'invoicing';
  /** False for what does not stop issuing (a footer too long to print). */
  required: boolean;
  /** MUT-1883: where it is fixed: the business profile in MTB3A (branding, Business details), or Malafat (its invoicing items). */
  fixIn: 'MTB3A' | 'MALAFAT';
  /** The page to fix it on: MTB3A's for an MTB3A item (any role that opens the page); Malafat's field for a Partner. */
  fixUrl?: string;
}

/**
 * MUT-1883: where each item is fixed. Branding and Business details are MTB3A's; the invoicing items stay Malafat's,
 * except that with one business identity (ADR-557) the VAT number and dealer type are Business details' too.
 */
const FIX_IN: Record<MissingItem['item'], MissingItem['fixIn']> = { firmName: 'MTB3A', address: 'MTB3A', contact: 'MTB3A', footer: 'MTB3A', taxIdentity: 'MTB3A', vatId: 'MALAFAT', dealerType: 'MALAFAT', numbering: 'MALAFAT' };
const IN_BUSINESS_DETAILS: ReadonlySet<MissingItem['item']> = new Set(['vatId', 'dealerType']);

/** Malafat's tab for each of its items. */
const MALAFAT_TAB: Partial<Record<MissingItem['item'], string>> = { vatId: 'invoicing', dealerType: 'invoicing', numbering: 'invoicing' };

/** MUT-1883: the portal page for each MTB3A item, under `/p/{id}/profiles/{id}`: Business details, or the brand editor's tab. */
const MTB3A_PAGE: Partial<Record<MissingItem['item'], string>> = { firmName: 'business', address: 'business', taxIdentity: 'business', vatId: 'business', dealerType: 'business', contact: 'brand?tab=identity', footer: 'brand?tab=documents' };

const itemOf = (oneIdentity: boolean) => (name: MissingItem['item'], source: MissingItem['source'], required = true): MissingItem => ({ item: name, source, required, fixIn: oneIdentity && IN_BUSINESS_DETAILS.has(name) ? 'MTB3A' : FIX_IN[name] });

const filled = (v: string | null | undefined) => !!v?.trim();

/** MUT-1883 (D4): a phone or an email, as the next document prints them: MUT-1617's rule, for every profile (a website alone does not count). */
export function hasContact(contacts: Pick<IssuerDetailsRecord, 'phone' | 'email'> | null): boolean {
  return !!contacts && (filled(contacts.phone) || filled(contacts.email));
}

/** What a managed firm still lacks to issue in `language` (required items first), from the pack and the invoicing items. */
export function missingItems(issuer: IssuerDetailsRecord | null, setup: Pick<IssuingSetupRecord, 'numberingAnsweredAt'> | null, pack: BrandPackRecord | null, language: string, taxIdentityGaps: readonly string[] = [], oneIdentity = false): MissingItem[] {
  // MUT-1970 (ADR-557): with one business identity the name and address are Business details' (the issuer copy), never the pack's.
  const identity = oneIdentity ? { firmName: null, address: issuer?.address?.trim() ? issuer.address : null } : pack ? brandIdentityFor(pack, language) : { firmName: null, address: issuer?.address?.trim() ? issuer.address : null };
  const item = itemOf(oneIdentity);
  const out: MissingItem[] = [];
  if (!identity.firmName && !issuer?.legalName.trim()) out.push(item('firmName', 'brand'));
  if (!identity.address) out.push(item('address', 'brand'));
  // MUT-1883 (D4): the contacts the next document prints: the pack's while it is kept, else the profile's own.
  if (!hasContact(pack ?? issuer)) out.push(item('contact', 'brand'));
  if (!issuer?.vatId) out.push(item('vatId', 'invoicing'));
  if (!issuer?.dealerType) out.push(item('dealerType', 'invoicing'));
  if (!setup?.numberingAnsweredAt) out.push(item('numbering', 'invoicing'));
  // MUT-1853 (ADR-541): the firm's tax identity lives in MTB3A; only TAX_DETAILS_REQUIRED passes gaps here.
  if (taxIdentityGaps.length > 0) out.push(item('taxIdentity', 'invoicing'));
  if (pack?.footerTooLong) out.push(item('footer', 'brand', false));
  return out;
}

export interface FixLinkContext {
  /** Malafat's link templates: the kept pack's, else those the connection keeps (`integrations.malafatFixLinks`); null when none was sent. */
  malafat: FixLinkTemplates | null;
  /** Malafat links are only for a Partner (Malafat refuses the others on those pages). */
  partner: boolean;
  /** A checked page of this portal, for Malafat to send the person back to. */
  returnTo: string | null;
  /** PORTAL_ORIGIN; null = MTB3A items keep `fixIn` without a `fixUrl`. */
  portalOrigin: string | null;
  profileId: string;
}

/** The items that are the firm's printed details: for someone who can't change them, they are fixed in Malafat. */
const PRINTED_ITEMS: ReadonlySet<MissingItem['item']> = new Set(['firmName', 'taxIdentity', 'vatId', 'dealerType']);

/**
 * MUT-2913: no link to fields Business details shows read-only to this person. Applied to the linked items: an item
 * that was MTB3A's gets no Malafat link in its place, since Malafat shows these details read-only too.
 */
export function lockedItems(items: readonly MissingItem[]): MissingItem[] {
  return items.map((i) => (PRINTED_ITEMS.has(i.item) && i.fixIn === 'MTB3A' ? { item: i.item, source: i.source, required: i.required, fixIn: 'MALAFAT' as const } : i));
}

/**
 * Each item with its link: an MTB3A item to its portal page for every role that opens it (MUT-1883); a Malafat item to
 * its Malafat field for a Partner, `returnTo` added so Malafat can send the person back (MUT-1740).
 */
export function withFixUrls(items: readonly MissingItem[], context: FixLinkContext): MissingItem[] {
  return items.map((i) => {
    const bare: MissingItem = { item: i.item, source: i.source, required: i.required, fixIn: i.fixIn };
    if (i.fixIn === 'MTB3A') {
      const page = MTB3A_PAGE[i.item];
      const url = page && context.portalOrigin ? portalUrl(context.portalOrigin, context.profileId, page) : null;
      return url ? { ...bare, fixUrl: url } : bare;
    }
    const tab = MALAFAT_TAB[i.item];
    if (!context.partner || !context.malafat || !tab) return bare;
    const url = fillTemplate(context.malafat.invoicing, tab, i.item);
    if (!url) return bare;
    if (context.returnTo) url.searchParams.set('returnTo', context.returnTo);
    return { ...bare, fixUrl: url.toString() };
  });
}

function portalUrl(origin: string, profileId: string, page: string): string | null {
  try {
    const id = encodeURIComponent(profileId);
    return new URL(`/p/${id}/profiles/${id}/${page}`, origin).toString();
  } catch {
    return null;
  }
}

function fillTemplate(template: string, tab: string, field: string): URL | null {
  try {
    const url = new URL(template.replaceAll('{tab}', encodeURIComponent(tab)).replaceAll('{field}', encodeURIComponent(field)));
    return url.protocol === 'https:' ? url : null;
  } catch {
    return null;
  }
}
