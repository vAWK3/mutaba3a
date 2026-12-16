import { randomUUID } from 'node:crypto';
import { SignJWT } from 'jose';
import { expect } from 'vitest';
import { connectDelegated, signingKey, type DelegatedConnection, type DelegatedHarness, type MalafatFirm } from './delegated.js';
import type { BrandPackRecord } from '../../repositories/ports.js';
import { json, read, type Person } from './oauth-agent.js';

/** MUT-725..1740: a Malafat firm's issuing, set up the way Malafat does it (MALAFAT_FIRM_ISSUING on). */
export const FIRM_ISSUER = { legalName: 'Sader Law Office', vatId: '123456782', dealerType: 'COMPANY' };

export type StepUpKey = Awaited<ReturnType<typeof signingKey>>;

/** Registers a step-up key for the firm's integration with its org key (MUT-1738). */
export async function registerStepUpKey(h: DelegatedHarness, firm: MalafatFirm, kid = 'step-1'): Promise<StepUpKey> {
  const key = await signingKey(kid);
  const res = await h.app.request('/v1/integration/step-up-key', json({ jwk: key.jwk }, { authorization: `Bearer ${firm.orgKey}` }, 'PUT'));
  expect(res.status).toBe(200);
  return key;
}

/** A fresh X-Malafat-Step-Up for `person` on `firm`. */
export async function stepUpFor(h: DelegatedHarness, firm: MalafatFirm, person: Pick<Person, 'userId'>, key: StepUpKey, over: Record<string, unknown> = {}): Promise<string> {
  const now = Math.floor(h.now().getTime() / 1000);
  return new SignJWT({ iss: h.clientId, aud: 'mtb3a-issuing', sub: person.userId, tid: firm.tenant, amr: ['otp'], auth_time: now - 60, iat: now, exp: now + 120, jti: randomUUID(), ...over })
    .setProtectedHeader({ alg: 'ES256', kid: key.jwk.kid! })
    .sign(key.privateKey);
}

/** A delegated Partner's headers for one setup or issuing write. */
export async function asPartnerFromMalafat(h: DelegatedHarness, firm: MalafatFirm, partner: Person, conn: DelegatedConnection, key: StepUpKey): Promise<Record<string, string>> {
  return { ...conn.headers(), 'x-malafat-step-up': await stepUpFor(h, firm, partner, key) };
}

/**
 * The firm's invoicing items and numbering, saved by its Partner from Malafat (MUT-726), then its branding (address and
 * contacts) by the same Partner in the portal (MUT-1883). Returns the connection and key.
 */
export async function setUpFromMalafat(h: DelegatedHarness, firm: MalafatFirm, partner: Person, details: Record<string, unknown> = FIRM_ISSUER, brand: Record<string, unknown> | null = FIRM_BRAND) {
  const conn = await connectDelegated(h, partner, firm);
  const key = await registerStepUpKey(h, firm);
  const issuer = await h.app.request('/v1/issuer', json(details, await asPartnerFromMalafat(h, firm, partner, conn, key), 'PUT'));
  expect(issuer.status, await issuer.clone().text()).toBe(200);
  const numbering = await h.app.request('/v1/issuing/numbering', json({ alreadyIssuing: false }, await asPartnerFromMalafat(h, firm, partner, conn, key), 'PUT'));
  expect(numbering.status, await numbering.clone().text()).toBe(200);
  if (brand) await brandFromPortal(h, firm, partner, brand);
  return { conn, key };
}

/** MUT-1883: the firm's address and contacts, as its Partner sets them in the portal. */
export const FIRM_BRAND = { address: 'Main St 1', city: 'Nazareth', phone: '0501234567', email: 'office@sader.law', website: 'https://sader.law' };

/** MUT-1883 (ADR-542): a Partner's portal session sets the firm's branding on PUT /v1/issuer, the invoicing items as they stand. */
export async function brandFromPortal(h: DelegatedHarness, firm: MalafatFirm, partner: Person, brand: Record<string, unknown> = FIRM_BRAND) {
  const session = { ...partner.cookie, 'x-mutaba3a-profile': firm.organizationId };
  const current = await read(await h.app.request('/v1/issuer', { headers: session }));
  const res = await h.app.request('/v1/issuer', json({ vatId: current.vatId, dealerType: current.dealerType, ...(current.legalName ? { legalName: current.legalName } : {}), ...brand }, { ...session, 'if-match': String(current.version) }, 'PUT'));
  expect(res.status, await res.clone().text()).toBe(200);
  return read(res);
}

export const MALAFAT_LINKS = { brand: 'https://sader.malafat.app/admin/settings/firm-branding?tab={tab}&focus={field}', invoicing: 'https://sader.malafat.app/admin/settings/invoicing?focus={field}' };

/**
 * MUT-1883: a brand pack as the retired push (MUT-1740) left it, kept until the import script moves it into the profile;
 * `over` replaces any part.
 */
export function brandPack(organizationId: string, over: Partial<BrandPackRecord> = {}): BrandPackRecord {
  return {
    organizationId,
    version: new Date('2026-10-25T08:00:00.000Z'),
    firmName: 'Sader Law Office',
    address: 'Main St 1, Nazareth',
    phone: '0501234567',
    email: 'office@sader.law',
    website: 'https://sader.law',
    footerNote: 'Thank you.',
    footerTooLong: false,
    documentStyle: 'MODERN',
    signatoryName: 'Basel Sader',
    links: MALAFAT_LINKS,
    locales: [
      { locale: 'ar', firmName: 'مكتب صادر للمحاماة', address: 'الشارع الرئيسي 1، الناصرة' },
      { locale: 'he', firmName: 'משרד עורכי דין סאדר', address: 'הרחוב הראשי 1, נצרת' },
    ],
    updatedAt: new Date('2026-10-25T08:00:00.000Z'),
    ...over,
  };
}

/** MUT-1883: keeps a pack for the firm, as one left from before the push was retired. */
export function seedBrandPack(h: DelegatedHarness, firm: MalafatFirm, over: Partial<BrandPackRecord> = {}): BrandPackRecord {
  const pack = brandPack(firm.organizationId, over);
  h.store.seedBrandPack(pack);
  return pack;
}

/** MUT-1883: the retired push, as Malafat's outbox still sends it. */
export function pushBrand(h: DelegatedHarness, firm: MalafatFirm, key = firm.orgKey) {
  return h.app.request('/v1/integration/brand-pack', json({ version: '2026-10-25T08:00:00.000Z', firmName: 'Sader Law Office', links: MALAFAT_LINKS }, { authorization: `Bearer ${key}` }, 'PUT'));
}
