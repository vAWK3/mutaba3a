import { randomBytes } from 'node:crypto';
import { isAccountGone } from '../accounts/closure.js';
import { generateSetupToken } from '../auth/account-setup.js';
import { defaultDisplayName, signupAccountOutcome } from '../auth/self-service.js';
import { sessionDigest } from '../auth/sessions.js';
import type { PasswordHasher } from '../auth/users.js';
import { businessTrialStarted, type TrialEvents } from '../billing/trial-events.js';
import type { DomainScreen } from '../email/domains/screen.js';
import type { Mailer } from '../email/ports.js';
import type { ReviewDigest } from '../email/review-digest.js';
import { ApiError } from '../errors.js';
import type { Logger } from '../logger.js';
import { draftForSignupLink, linkForCode, PARTNER_PROGRAM_OFF, type PartnerProgramConfig } from '../partners/program.js';
import { personalProfileFor } from '../personal-profile.js';
import { StateConflict } from '../repositories/memory.js';
import type { EmailDomainClass, JsonObject, LedgerStore, TermsAcceptanceInput, UserLocale, UserRecord } from '../repositories/ports.js';
import { signupRiskOf } from '../routes/account-setup.js';
import { termsAcceptedEvent } from '../terms-acceptance.js';
import { IdentityUnavailable, isSignInWithin, type IdentityClaims, type IdentityVerifier } from './token.js';

/**
 * MUT-1753 (ADR-782), shared since MUT-2554 (ADR-799): checking a Barmajiyat token, and the MTB3A account that starts
 * from one. Used by Sign in with Barmajiyat and by the partner door, so both go by the same rules.
 */

/** The SIGNUP link behind an account that starts here is made and spent in one request. */
const SIGNUP_LINK_MS = 5 * 60_000;

/** MUT-1753: what POST /v1/signups goes by, so starting from a Barmajiyat account goes by it too. */
export interface AccountStartSettings {
  /** SELF_SIGNUP_ENABLED. */
  enabled: boolean;
  /** OPEN_SIGNUP. */
  openSignup: boolean;
  domainScreen: () => DomainScreen;
  mailer: Mailer;
  logger: Logger;
  reviewDigest: ReviewDigest;
  trialEvents: TrialEvents;
}

export const tokenStale = () => new ApiError('UNAUTHENTICATED', 'The Barmajiyat sign-in is too old; sign in there again', { reason: 'TOKEN_STALE' });

/** The checked token, from a Barmajiyat sign-in at most `within` old. */
export async function checkedClaims(verifier: IdentityVerifier, idToken: string, now: Date, within: number): Promise<IdentityClaims> {
  let claims: IdentityClaims | null;
  try {
    claims = await verifier.verify(idToken);
  } catch (e) {
    if (e instanceof IdentityUnavailable) throw new ApiError('SERVICE_UNAVAILABLE', 'The Barmajiyat sign-in could not be checked; try again shortly');
    throw e;
  }
  if (!claims) throw new ApiError('UNAUTHENTICATED', 'The Barmajiyat sign-in is not valid or has expired', { reason: 'TOKEN_INVALID' });
  if (!isSignInWithin(claims, now, within)) throw tokenStale();
  return claims;
}

/** Why this account can't be used through Barmajiyat, or null. Waiting for review isn't one: it has its own answer. */
export function unusableAccount(user: UserRecord, now: Date): string | null {
  if (isAccountGone(user.closure, now)) return 'account_closed';
  if (user.status === 'DISABLED') return 'account_disabled';
  if (user.passwordHash === null) return 'account_locked';
  return null;
}

/** The address a new account may start with: one Barmajiyat verified. */
export function verifiedEmailOf(claims: IdentityClaims): string {
  if (!claims.emailVerified || claims.email === null) throw new ApiError('UNAUTHENTICATED', 'Barmajiyat has not verified this address', { reason: 'EMAIL_NOT_VERIFIED' });
  return claims.email;
}

const accountExists = () => new ApiError('CONFLICT', 'An MTB3A account already has this address; connect it instead', { reason: 'ACCOUNT_EXISTS' });

export async function assertNewAccount(store: LedgerStore, uid: string, email: string): Promise<void> {
  if (await store.barmajiyatIdentities.findByUid(uid)) throw new ApiError('CONFLICT', 'This Barmajiyat account is already connected to an MTB3A account', { reason: 'ALREADY_LINKED' });
  if (await store.users.findByEmail(email)) throw accountExists();
}

export interface StartAccountDeps {
  store: LedgerStore;
  passwordHasher: PasswordHasher;
  pepper: string;
  partnerProgram?: PartnerProgramConfig | undefined;
  signup: AccountStartSettings;
}

export interface StartAccountInput {
  uid: string;
  /** Verified by Barmajiyat, normalized. */
  email: string;
  domain: { domainClass: EmailDomainClass; domainReasons: string[] };
  locale: UserLocale;
  defaultCurrency: string;
  timezone: string;
  partnerCode?: string | undefined;
  /** Null = asked on the first sign-in to MTB3A. */
  acceptance: TermsAcceptanceInput | null;
  /** MUT-2554: false = straight onto the free plan (someone who came for another app). */
  trial: boolean;
  /** `user.signed_up` metadata: which door. */
  via: string;
  requestId: string;
  now: Date;
}

/**
 * MUT-1753 (AC5, AC6): the account a sign-up link would open for this address (`signupAccountOutcome`: at once, or
 * waiting for review), made through that same link and transaction, with its connection. Two at once: the link lock on
 * the address and the unique Barmajiyat id let one through, and the other is a 409.
 */
export async function startAccount(deps: StartAccountDeps, input: StartAccountInput): Promise<UserRecord> {
  const { store, signup, pepper } = deps;
  const { uid, email, locale, now, requestId, acceptance } = input;
  const program = deps.partnerProgram ?? PARTNER_PROGRAM_OFF;
  // As Sign in with Malafat's new account (MUT-596): the password is random and held by nobody.
  const passwordHash = await deps.passwordHasher.hash(randomBytes(32).toString('base64url'));
  const partnerLink = await linkForCode(store, program, input.partnerCode);
  const link = await store.accountSetup.issueSignup({
    email,
    locale,
    tokenDigest: sessionDigest(pepper, generateSetupToken()),
    at: now,
    expiresAt: new Date(now.getTime() + SIGNUP_LINK_MS),
    ...input.domain,
    ...(partnerLink ? { partnerLinkId: partnerLink.id } : {}),
  });
  const outcome = signupAccountOutcome(link, now, { openSignup: signup.openSignup, starterPlan: store.billing.starterPlan });
  const trialStartsAt = input.trial ? outcome.trialStartsAt : null;
  const referral = await draftForSignupLink(store, program, pepper, link, now);
  let made;
  try {
    made = await store.accountSetup.redeemSignup({
      tokenDigest: link.tokenDigest,
      passwordHash,
      passwordChosen: false,
      at: now,
      displayName: defaultDisplayName(email),
      personal: personalProfileFor(locale, { defaultCurrency: input.defaultCurrency, timezone: input.timezone }),
      status: outcome.status,
      review: outcome.review,
      trialStartsAt,
      referral,
      ...(acceptance ? { terms: acceptance } : {}),
      identityLink: { uid, proof: 'EMAIL' },
      auditFor: ({ userId, personalOrganizationId }) => {
        const row = (action: string, metadata: JsonObject) => ({ organizationId: personalOrganizationId, actorType: 'USER' as const, actorId: userId, action, entityType: 'user', entityId: userId, metadata, requestId });
        return [
          { ...row('organization.created', { personal: true, ownerUserId: userId }), entityType: 'organization', entityId: personalOrganizationId },
          row('user.signed_up', { linkId: link.id, locale, status: outcome.status, via: input.via, ...signupRiskOf(link) }),
          row('user.identity_linked', { proof: 'EMAIL', created: true }),
          ...(acceptance ? [termsAcceptedEvent(personalOrganizationId, userId, acceptance, requestId)] : []),
        ];
      },
    });
  } catch (e) {
    if (e instanceof StateConflict && e.entity === 'barmajiyat_identity') await assertNewAccount(store, uid, email);
    throw e;
  }
  if (!made) {
    await assertNewAccount(store, uid, email);
    throw accountExists();
  }
  if (trialStartsAt) signup.trialEvents.trialStarted(businessTrialStarted());
  return made.user;
}
