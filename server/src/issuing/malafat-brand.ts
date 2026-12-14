import type { BrandLocale, BrandPackRecord, IssuerDetailsRecord, IssuingSetupRecord } from '../repositories/ports.js';

/**
 * MUT-1740 (epic MUT-713, ADR-513 d5; `.claude/designs/mut-713/malafat-brand-pack.md`): a Malafat firm's documents use
 * the branding Malafat already holds. Malafat pushes its brand pack; MTB3A keeps the copy (issuing must not wait on
 * Malafat) and lays it over the issuer details at issue time, so each document snapshots what it printed (ADR-260).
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
  /** MUT-1853: `taxIdentity` = the profile's tax identity in MTB3A (Business details) lacks what issuing needs; no Malafat link. */
  item: 'firmName' | 'address' | 'vatId' | 'dealerType' | 'numbering' | 'footer' | 'taxIdentity';
  source: 'brand' | 'invoicing';
  /** False for what does not stop issuing (a footer too long to print). */
  required: boolean;
  /** Malafat's page for it; only for a Partner, and only when Malafat sent its link templates. */
  fixUrl?: string;
}

/** Malafat's tab for each item; `taxIdentity` has none (it is fixed in MTB3A), so it never gets a `fixUrl`. */
const TAB: Record<MissingItem['item'], string | null> = { firmName: 'identity', address: 'identity', footer: 'documents', vatId: 'invoicing', dealerType: 'invoicing', numbering: 'invoicing', taxIdentity: null };

/** What a managed firm still lacks to issue in `language` (required items first), from the pack and the invoicing items. */
export function missingItems(issuer: IssuerDetailsRecord | null, setup: Pick<IssuingSetupRecord, 'numberingAnsweredAt'> | null, pack: BrandPackRecord | null, language: string, taxIdentityGaps: readonly string[] = [], oneIdentity = false): MissingItem[] {
  // MUT-1970 (ADR-557): with one business identity the name and address are Business details' (the issuer copy), never the pack's.
  const identity = oneIdentity ? { firmName: null, address: issuer?.address?.trim() ? issuer.address : null } : pack ? brandIdentityFor(pack, language) : { firmName: null, address: null };
  const out: MissingItem[] = [];
  if (!identity.firmName && !issuer?.legalName.trim()) out.push({ item: 'firmName', source: 'brand', required: true });
  if (!identity.address) out.push({ item: 'address', source: 'brand', required: true });
  if (!issuer?.vatId) out.push({ item: 'vatId', source: 'invoicing', required: true });
  if (!issuer?.dealerType) out.push({ item: 'dealerType', source: 'invoicing', required: true });
  if (!setup?.numberingAnsweredAt) out.push({ item: 'numbering', source: 'invoicing', required: true });
  // MUT-1853 (ADR-541): the firm's tax identity lives in MTB3A; only TAX_DETAILS_REQUIRED passes gaps here.
  if (taxIdentityGaps.length > 0) out.push({ item: 'taxIdentity', source: 'invoicing', required: true });
  if (pack?.footerTooLong) out.push({ item: 'footer', source: 'brand', required: false });
  return out;
}

/** Each item with Malafat's link to its field, `returnTo` (a checked MTB3A page) added so Malafat can send the person back. */
export function withFixUrls(items: readonly MissingItem[], links: BrandPackRecord['links'] | null, returnTo: string | null): MissingItem[] {
  if (!links) return [...items];
  return items.map((i) => {
    const template = i.source === 'brand' ? links.brand : links.invoicing;
    const tab = TAB[i.item];
    if (tab === null) return i;
    const url = fillTemplate(template, tab, i.item);
    if (!url) return i;
    if (returnTo) url.searchParams.set('returnTo', returnTo);
    return { ...i, fixUrl: url.toString() };
  });
}

function fillTemplate(template: string, tab: string, field: string): URL | null {
  try {
    const url = new URL(template.replaceAll('{tab}', encodeURIComponent(tab)).replaceAll('{field}', encodeURIComponent(field)));
    return url.protocol === 'https:' ? url : null;
  } catch {
    return null;
  }
}

/** What a push changed, for the audit row and the event: the pack's own fields, the locales and the image slots. */
export function brandPackChanges(before: BrandPackRecord | null, after: Omit<BrandPackRecord, 'updatedAt'>, imagesChanged: readonly ('logo' | 'signature' | 'stamp')[]): string[] {
  const fields: string[] = [];
  const keys = ['firmName', 'address', 'phone', 'email', 'website', 'footerNote', 'documentStyle', 'signatoryName', 'links'] as const;
  for (const k of keys) if (JSON.stringify(before?.[k] ?? null) !== JSON.stringify(after[k] ?? null)) fields.push(k);
  const norm = (l: BrandPackRecord['locales']) => JSON.stringify([...l].sort((a, b) => a.locale.localeCompare(b.locale)));
  if (norm(before?.locales ?? []) !== norm(after.locales)) fields.push('locales');
  return [...fields, ...imagesChanged];
}
