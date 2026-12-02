import { createHmac } from 'node:crypto';
import { hasFeature } from '../features.js';
import { UniqueViolation } from '../repositories/memory.js';
import type { AuditEventInput, LedgerStore, PartnerLinkRecord, ReferralDraft, ReferralSource, SignupLinkRecord, UserRecord } from '../repositories/ports.js';
import { attributeAtCreation } from './attribution.js';
import { generatePartnerCode, normalizePartnerCode } from './codes.js';

/**
 * MUT-580 (epic MUT-579, ADR-374): the partner program's switches and the rules every attribution path shares.
 *
 *   on                    PARTNER_PROGRAM (default off): off = partner routes 404, /v1/join answers {valid:false},
 *                         nothing is attributed.
 *   attributeProvisioned  PARTNER_ATTRIBUTE_PROVISIONED (default on, Basel D-1 = A, 2026-12-02): a customer a partner
 *                         creates himself (MUT-762) is his referral, source PROVISIONED.
 *   attributePilot        PARTNER_ATTRIBUTE_PILOT (default on, D-1 = A): a pilot tester whose grant names a partner
 *                         (MUT-751) is his referral, source PILOT, when the tester has none yet.
 */
export interface PartnerProgramConfig {
  on: boolean;
  attributeProvisioned: boolean;
  attributePilot: boolean;
}

export const PARTNER_PROGRAM_OFF: PartnerProgramConfig = { on: false, attributeProvisioned: true, attributePilot: true };

type PartnerStore = Pick<LedgerStore, 'features' | 'users' | 'partners'>;

/** Keeps a partner's referrals counted together after his account is deleted, naming no one (an HMAC under the pepper). */
export function partnerKeyOf(pepper: string, partnerUserId: string): string {
  return createHmac('sha256', pepper).update(`partner:${partnerUserId}`).digest('hex');
}

/** The person, when the program is on and they are an active partner (the per-user `partner_program` feature). */
export async function activePartner(store: PartnerStore, config: PartnerProgramConfig, userId: string): Promise<UserRecord | null> {
  if (!config.on) return null;
  const user = await store.users.getById(userId);
  if (!user || user.status !== 'ACTIVE') return null;
  return (await hasFeature(store, userId, 'partner_program')) ? user : null;
}

/** The active link a code (as typed or carried) opens: an active partner's, not rotated. Null for anything else. */
export async function linkForCode(store: PartnerStore, config: PartnerProgramConfig, raw: string | null | undefined): Promise<PartnerLinkRecord | null> {
  if (!config.on || !raw) return null;
  const code = normalizePartnerCode(raw);
  const link = code ? await store.partners.findActiveByCode(code) : null;
  return link && (await activePartner(store, config, link.partnerUserId)) ? link : null;
}

/**
 * The referral a new account gets from this partner, or null when he isn't an active partner now. The rule itself is
 * attributeAtCreation (self and colleague → VOID).
 */
export async function draftFor(
  store: PartnerStore,
  config: PartnerProgramConfig,
  pepper: string,
  input: { partnerUserId: string; partnerLinkId: string | null; source: ReferralSource; newEmail: string; at: Date },
): Promise<ReferralDraft | null> {
  const partner = await activePartner(store, config, input.partnerUserId);
  if (!partner) return null;
  const attribution = attributeAtCreation({ partnerEmail: partner.email, newEmail: input.newEmail, at: input.at });
  return { partnerUserId: partner.id, partnerKey: partnerKeyOf(pepper, partner.id), partnerLinkId: input.partnerLinkId, source: input.source, ...attribution };
}

/** A SIGNUP link's referral at redeem: its partner link must still be active (a rotation since attributes nothing). */
export async function draftForSignupLink(store: PartnerStore, config: PartnerProgramConfig, pepper: string, link: SignupLinkRecord, at: Date): Promise<ReferralDraft | null> {
  if (!config.on || !link.partnerLinkId) return null;
  const partnerLink = await store.partners.getLink(link.partnerLinkId);
  if (!partnerLink || partnerLink.rotatedAt !== null) return null;
  return draftFor(store, config, pepper, { partnerUserId: partnerLink.partnerUserId, partnerLinkId: partnerLink.id, source: 'PARTNER_LINK', newEmail: link.email, at });
}

/** A code carried into an account-creating request (Sign in with Malafat's consent): its referral, or null. */
export async function draftForCode(store: PartnerStore, config: PartnerProgramConfig, pepper: string, raw: string | null | undefined, newEmail: string, at: Date): Promise<ReferralDraft | null> {
  const link = await linkForCode(store, config, raw);
  return link ? draftFor(store, config, pepper, { partnerUserId: link.partnerUserId, partnerLinkId: link.id, source: 'PARTNER_LINK', newEmail, at }) : null;
}

const CODE_ATTEMPTS = 3;

/** Draws codes until one is free (a collision in 32^10 is a test's doing, not chance). */
async function withFreshCode<T>(write: (code: string) => Promise<T>): Promise<T> {
  for (let attempt = 1; ; attempt++) {
    try {
      return await write(generatePartnerCode());
    } catch (err) {
      if (!(err instanceof UniqueViolation) || attempt >= CODE_ATTEMPTS) throw err;
    }
  }
}

/** The partner's one active link, made on first use. */
export function ensureLink(store: Pick<LedgerStore, 'partners'>, partnerUserId: string, at: Date): Promise<PartnerLinkRecord> {
  return withFreshCode((code) => store.partners.activeLink({ partnerUserId, code, at }));
}

/** A new code for the partner; the old one opens nothing from now on. */
export function rotateLink(store: Pick<LedgerStore, 'partners'>, partnerUserId: string, at: Date, audit: AuditEventInput[]) {
  return withFreshCode((code) => store.partners.rotate({ partnerUserId, code, at, audit }));
}

/** The address a partner shares: the portal's /join page. */
export function joinUrl(origin: string, code: string): string {
  return `${origin.replace(/\/+$/, '')}/join/${code}`;
}
