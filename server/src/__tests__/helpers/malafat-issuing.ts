import { randomUUID } from 'node:crypto';
import { SignJWT } from 'jose';
import { expect } from 'vitest';
import { connectDelegated, signingKey, type DelegatedConnection, type DelegatedHarness, type MalafatFirm } from './delegated.js';
import { json, type Person } from './oauth-agent.js';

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

/** The firm's invoicing items and numbering, saved by its Partner from Malafat (MUT-726). Returns the connection and key. */
export async function setUpFromMalafat(h: DelegatedHarness, firm: MalafatFirm, partner: Person, details: Record<string, unknown> = FIRM_ISSUER) {
  const conn = await connectDelegated(h, partner, firm);
  const key = await registerStepUpKey(h, firm);
  const issuer = await h.app.request('/v1/issuer', json(details, await asPartnerFromMalafat(h, firm, partner, conn, key), 'PUT'));
  expect(issuer.status, await issuer.clone().text()).toBe(200);
  const numbering = await h.app.request('/v1/issuing/numbering', json({ alreadyIssuing: false }, await asPartnerFromMalafat(h, firm, partner, conn, key), 'PUT'));
  expect(numbering.status, await numbering.clone().text()).toBe(200);
  await seedBrand(h, firm);
  return { conn, key };
}

/** The firm's address and contacts, as Malafat's brand pack brings them (MUT-1740), written beneath the routes. */
export async function seedBrand(h: DelegatedHarness, firm: MalafatFirm, brand: { address: string; city: string; phone: string } = { address: 'Main St 1', city: 'Nazareth', phone: '0501234567' }) {
  const current = await h.store.issuing.getIssuer(firm.organizationId);
  expect(current).not.toBeNull();
  const saved = await h.store.issuing.putIssuer(firm.organizationId, { ...current!, ...brand }, current!.version, h.now());
  expect(saved.kind).not.toBe('stale');
}
