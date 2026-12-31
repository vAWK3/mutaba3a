import type { LedgerStore, Organization } from '../repositories/ports.js';
import { SIGN_IMAGE_SLOT, type SignImageKind } from '../issuing/types.js';
import { businessBrandView } from './read.js';
import { rulesOf } from '../jurisdictions/index.js';

/** MUT-1883: the images a partner app reads, each by its route. */
export const BRAND_IMAGE_SLOTS = ['logo', 'signature', 'stamp'] as const;
export type BrandImageSlot = (typeof BRAND_IMAGE_SLOTS)[number];

type ImageStore = Pick<LedgerStore, 'issuing'>;

/** The image now in `slot` (what the next document prints), or null. */
export async function brandImageOf(store: ImageStore, organizationId: string, slot: BrandImageSlot) {
  const setup = await store.issuing.getSetup(organizationId);
  if (slot === 'logo') return setup?.logoId ? store.issuing.getLogo(organizationId, setup.logoId) : null;
  const kind: SignImageKind = slot;
  const id = setup?.[SIGN_IMAGE_SLOT[kind]];
  return id ? store.issuing.getSignImage(organizationId, kind, id) : null;
}

/**
 * MUT-1883 (ADR-542, ADR-557 door): the business-identity read's `brand` block. The same sources as GET
 * /v1/business-brand (a kept brand pack over the contacts and letterhead until it is imported); each image as its hash,
 * type and the route that serves it (`imageUrl`), so an app re-fetches only what changed.
 */
export async function partnerBrandOf(store: Pick<LedgerStore, 'issuing' | 'taxIdentities' | 'businessBrand' | 'brandPacks'>, organization: Organization, oneIdentity: boolean, imageUrl: (slot: BrandImageSlot) => string) {
  const [issuer, held, setup, identity, brand, pack, rules] = await Promise.all([
    store.issuing.getIssuer(organization.id),
    store.issuing.getHeldContacts(organization.id),
    store.issuing.getSetup(organization.id),
    store.taxIdentities.get(organization.id),
    store.businessBrand.get(organization.id),
    store.brandPacks.get(organization.id),
    rulesOf(store, organization.id),
  ]);
  const view = businessBrandView({ rules, organization, issuer, held, setup, identity, brand, pack, oneIdentity });
  const images = await Promise.all(
    BRAND_IMAGE_SLOTS.map(async (slot) => {
      const image = await brandImageOf(store, organization.id, slot);
      return [slot, image ? { sha256: image.sha256, contentType: image.contentType, url: imageUrl(slot) } : null] as const;
    }),
  );
  return {
    contacts: view.contacts,
    letterhead: view.letterhead,
    brandColor: view.brandColor,
    documentLanguages: view.documentLanguages,
    locales: view.locales,
    socialLinks: view.socialLinks,
    replyToEmail: view.replyToEmail,
    disclaimer: view.disclaimer,
    pageLayout: view.pageLayout,
    pageLayoutCustomised: view.pageLayoutCustomised,
    images: Object.fromEntries(images) as Record<BrandImageSlot, { sha256: string; contentType: 'image/png' | 'image/jpeg'; url: string } | null>,
  };
}
