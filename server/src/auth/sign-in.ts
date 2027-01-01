import type { Context } from 'hono';
import { isAccountGone } from '../accounts/closure.js';
import { ApiError } from '../errors.js';
import { ForeignKeyViolation, StateConflict } from '../repositories/memory.js';
import type { AuditEventInput, LedgerStore, PendingIdentityLink, SessionRecord, UserRecord } from '../repositories/ports.js';
import type { AppEnv } from './middleware.js';
import { emitSignedIn } from '../analytics/sign-in-events.js';
import { generateDeviceSessionToken, generateSessionToken, sessionDigest, SIGN_IN_POLICY, type SessionKind } from './sessions.js';
import type { SignInLockout } from './sign-in-lockout.js';
import { SIGN_IN_CODE_POLICY, signInCodeDigest } from './sign-in-code.js';
import { generateOneTimePassword, normalizeEmail, type PasswordHasher } from './users.js';
import { authEmailKey } from '../observability/auth-log.js';
import { verifyAssertion, type WebauthnConfig } from './webauthn.js';
import { challengeExpired, twoFactorRequired, type PresentedSecondStep, type SecondStepUsed, type TwoFactorFlow } from './two-factor-flow.js';
import type { AuthenticationResponseJSON } from '@simplewebauthn/server';
import { isReviewerEmail, silenceThisCall } from '../reviewers.js';

/**
 * The credential-verification core shared by the portal's cookie sign-in
 * (MUT-38) and the native app's device-session sign-in (MUT-64): one
 * password check, one throttle, one audit trail. Extracted so there is one
 * tested implementation of the highest-risk logic in this ticket, not two
 * near-identical copies in two route files.
 *
 * Sign-in never reveals whether an email has an account: every refusal is the
 * same 401 INVALID_CREDENTIALS, every attempt runs exactly one argon2 verify
 * (against a dummy hash with the same parameters when there is no user), and
 * lockout keys on the normalised email string whether or not it exists.
 */

const USER_AGENT_MAX = 200;

/** One dummy hash per PasswordHasher instance, shared by every caller (both routes reuse the same hasher). */
const dummyHashes = new WeakMap<PasswordHasher, Promise<string>>();

function dummyHashFor(passwordHasher: PasswordHasher): Promise<string> {
  let cached = dummyHashes.get(passwordHasher);
  if (!cached) {
    cached = passwordHasher.hash(generateOneTimePassword());
    dummyHashes.set(passwordHasher, cached);
  }
  return cached;
}

/** Call once per PasswordHasher at startup so the first unknown email isn't slower than the rest. */
export function warmDummyHash(passwordHasher: PasswordHasher): void {
  void dummyHashFor(passwordHasher);
}

export interface SignInDeps {
  store: LedgerStore;
  passwordHasher: PasswordHasher;
  throttle: SignInLockout;
  pepper: string;
  /** MUT-710 (ADR-274 D1): the second step every sign-in passes through when the person has it on. */
  twoFactor: TwoFactorFlow;
}

export interface SignInLifetime {
  idleMs: number;
  absoluteMs: number;
}

export interface SignInResult {
  user: UserRecord;
  token: string;
  session: SessionRecord;
}

/** MUT-595: `malafat` = Sign in with Malafat (ADR-254 D1). MUT-618: `email-code` = a code mailed to the address. */
export type SignInMethod = 'password' | 'passkey' | 'malafat' | 'email-code' | 'identity';

export async function signIn(
  c: Context<AppEnv>,
  deps: SignInDeps,
  credentials: { email: string; password: string },
  sessionKind: SessionKind,
  lifetime: SignInLifetime,
): Promise<SignInResult> {
  const user = await verifyPassword(c, deps, credentials, sessionKind);
  return beginOrIssue(c, deps, user, { sessionKind, method: 'password' }, lifetime);
}

/**
 * The password sign-in's checks, without the session: the account, the throttle and lockout, review and closure.
 * MUT-595: Sign in with Malafat's link step proves the existing account this way (D4) and issues nothing yet (R8).
 * MUT-710 (D3): the email key's throttle is not cleared here: beginOrIssue clears it when it issues a session, and
 * with two-step sign-in on only the finished second step does, so "password, wrong codes, password again" keeps counting.
 */
export async function verifyPassword(c: Context<AppEnv>, deps: SignInDeps, credentials: { email: string; password: string }, sessionKind: SessionKind): Promise<UserRecord> {
  const { store, passwordHasher, throttle } = deps;
  const now = c.get('now')();
  const key = normalizeEmail(credentials.email);
  const user = await store.users.findByEmail(key);
  const locked = await isLocked(throttle, key, user, now);
  const matches = await passwordHasher.verify(user?.passwordHash ?? (await dummyHashFor(passwordHasher)), credentials.password);

  // MUT-367 (ADR-159 §7a, D10): only the right password learns that a self-service account waits for the operator.
  // No failure is recorded and no session is issued; every other refusal below is the usual 401.
  if (user && !locked && matches && user.status === 'PENDING_REVIEW') throw underReview();
  // MUT-333 (D5): a closed account past its deadline is gone to its person: the usual refusal, and no failure counted.
  if (user && matches && isAccountGone(user.closure, now)) throw invalidCredentials();
  if (!user || locked || !matches || user.status !== 'ACTIVE') {
    if (!locked) await recordSignInFailure(c, deps, key, user, { sessionKind, method: 'password' });
    throw invalidCredentials();
  }
  return user;
}

export interface PasskeySignInDeps extends SignInDeps {
  webauthn: WebauthnConfig;
}

/**
 * MUT-115 (ADR-190): sign in with a passkey, cookie or device. The same core as the password: one 401
 * INVALID_CREDENTIALS for every refusal, the same throttle and lockout (A3: a failed assertion counts on the person's
 * email key, shared with wrong passwords), the same PENDING_REVIEW 403 and closed-account rule, and a session bound
 * to the person's current password hash (D6), so an operator --lock, a disable or a racing password change wins.
 *
 * An unknown credential or a used/expired challenge has no person to count against: only the IP limiter applies.
 */
export async function signInWithPasskey(
  c: Context<AppEnv>,
  deps: PasskeySignInDeps,
  presented: { challengeId: string; response: AuthenticationResponseJSON },
  sessionKind: SessionKind,
  lifetime: SignInLifetime,
): Promise<SignInResult> {
  const { user, audit } = await verifyPasskey(c, deps, presented, sessionKind);
  // MUT-710 (D7): a passkey is a first step like the password; it isn't relied on as the second.
  return beginOrIssue(c, deps, user, audit, lifetime);
}

/** The passkey sign-in's checks, without the session (MUT-595's link step, as `verifyPassword`). */
export async function verifyPasskey(
  c: Context<AppEnv>,
  deps: PasskeySignInDeps,
  presented: { challengeId: string; response: AuthenticationResponseJSON },
  sessionKind: SessionKind,
): Promise<{ user: UserRecord; audit: SignInAudit }> {
  const { store, throttle, webauthn } = deps;
  const now = c.get('now')();
  const challenge = await store.passkeys.consumeChallenge(presented.challengeId, 'authentication', null, now);
  if (!challenge) throw invalidCredentials();
  const passkey = await store.passkeys.findByCredentialId(presented.response.id);
  const user = passkey ? await store.users.getById(passkey.userId) : null;
  if (!passkey || !user) throw invalidCredentials();

  const key = normalizeEmail(user.email);
  const locked = await isLocked(throttle, key, user, now);
  const outcome = await verifyAssertion(webauthn, presented.response, challenge.challenge, passkey);
  const verified = outcome.kind === 'verified';
  const audit: SignInAudit = { sessionKind, method: 'passkey', passkeyId: passkey.id };

  if (verified && !locked && user.status === 'PENDING_REVIEW') throw underReview();
  if (verified && isAccountGone(user.closure, now)) throw invalidCredentials();
  if (outcome.kind === 'counter-regressed') await auditToMembers(c, store, user, 'user.passkey_counter_regressed', audit);
  if (!verified || locked || user.status !== 'ACTIVE' || user.passwordHash === null) {
    if (!locked) await recordSignInFailure(c, deps, key, user, audit);
    throw invalidCredentials();
  }

  await store.passkeys.recordUse(passkey.id, outcome.signCount, now);
  return { user, audit };
}

/**
 * MUT-618 (ADR-256): sign in with a code mailed to the address, cookie or device. The same core as the password: the
 * email key's throttle and lockout (a wrong code counts as a failed sign-in, like a wrong passkey, MUT-115 A3), the
 * PENDING_REVIEW 403, the closed-account rule, and a session bound to the person's current password hash. No passkey,
 * so the session starts without the operator's step-up stamp (MUT-459, D7).
 *
 * Every address asked for has a code row, real or not (D3), so wrong / expired / too many tries read the same for an
 * address with no account. A locked key answers 429 without spending a try.
 */
export async function signInWithCode(
  c: Context<AppEnv>,
  deps: SignInDeps,
  presented: { email: string; code: string },
  sessionKind: SessionKind,
  lifetime: SignInLifetime,
  createAccount?: CreateFromCode,
): Promise<SignInResult> {
  const user = await verifySignInCode(c, deps, presented, sessionKind, createAccount);
  return beginOrIssue(c, deps, user, { sessionKind, method: 'email-code' }, lifetime);
}

/**
 * MUT-1044 (ADR-378): asked when the right code matched a row issued to no account and the address still has none: the
 * phone's create path makes the account (or answers null: no create link, a lost race), or throws its own refusal.
 */
export type CreateFromCode = (email: string) => Promise<UserRecord | null>;

export async function verifySignInCode(c: Context<AppEnv>, deps: SignInDeps, presented: { email: string; code: string }, sessionKind: SessionKind, createAccount?: CreateFromCode): Promise<UserRecord> {
  const { store, throttle, pepper } = deps;
  const now = c.get('now')();
  const key = normalizeEmail(presented.email);
  const user = await store.users.findByEmail(key);
  if (await isLocked(throttle, key, user, now)) {
    const refusal = lockedOut(user, now);
    c.header('Retry-After', String((refusal.details as { retryAfterSeconds: number }).retryAfterSeconds));
    throw refusal;
  }

  const audit: SignInAudit = { sessionKind, method: 'email-code' };
  const attempt = await store.signInCodes.attempt({ email: key, codeDigest: signInCodeDigest(pepper, key, presented.code), at: now, maxAttempts: SIGN_IN_CODE_POLICY.maxAttempts });
  switch (attempt.kind) {
    case 'none':
      throw new ApiError('SIGN_IN_CODE_EXPIRED', 'That code has expired or was already used; send a new one');
    case 'wrong':
      await recordSignInFailure(c, deps, key, user, audit);
      throw new ApiError('SIGN_IN_CODE_WRONG', 'That code isn’t right', { triesLeft: attempt.triesLeft });
    case 'exhausted':
      await recordSignInFailure(c, deps, key, user, audit);
      throw new ApiError('SIGN_IN_CODE_TOO_MANY_TRIES', 'Too many wrong tries; send a new code');
    case 'matched':
      break;
  }
  // MUT-1044: a code issued to no account, for an address that still has none, may be the phone's create ask.
  const person = !user && attempt.userId === null && createAccount ? await createAccount(key) : user;
  // The code was mailed to this account (D4), or just created it; anything that changed since is the usual refusal.
  if (!person || (user !== null && attempt.userId !== user.id)) throw invalidCredentials();
  if (person.status === 'PENDING_REVIEW') throw underReview();
  if (isAccountGone(person.closure, now) || person.status !== 'ACTIVE') throw invalidCredentials();
  return person;
}

/** 429 while the email key is locked: the stored lockout's end when there is one, else the throttle's lock length. */
function lockedOut(user: UserRecord | null, now: Date): ApiError {
  const until = user?.lockedUntil?.getTime() ?? 0;
  const retryAfterSeconds = Math.max(1, Math.ceil((until > now.getTime() ? until - now.getTime() : SIGN_IN_POLICY.lockMs) / 1000));
  return new ApiError('RATE_LIMITED', 'Too many tries; try again later', { retryAfterSeconds });
}

/** The one refusal every sign-in answers, whatever went wrong (ADR-037 decision 4). */
export function invalidCredentials(): ApiError {
  return new ApiError('INVALID_CREDENTIALS', 'That email and password do not match');
}

export function underReview(): ApiError {
  return new ApiError('ACCOUNT_UNDER_REVIEW', 'Your account is waiting for our review; we’ll email you when it’s ready');
}

/** A refusal's short reason for the authentication log: its published reason, else its code. */
export function linkOutcomeOf(err: ApiError): string {
  const reason = (err.details as { reason?: unknown } | undefined)?.reason;
  return (typeof reason === 'string' ? reason : err.code).toLowerCase();
}

/** Locked by the counter every instance shares (MUT-1898) or by the person's stored lockout. */
export async function isLocked(throttle: SignInLockout, key: string, user: UserRecord | null, now: Date): Promise<boolean> {
  return (await throttle.isLocked(key, now)) || (user?.lockedUntil ? user.lockedUntil.getTime() > now.getTime() : false);
}

export interface SignInAudit {
  sessionKind: SessionKind;
  method: SignInMethod;
  /** MUT-115: the passkey that signed in, on a passkey sign-in. */
  passkeyId?: string;
  /** MUT-710 (D2): the second step this sign-in passed, when the person has it on. */
  twoFactor?: SecondStepUsed;
  /** BAR-77: a Barmajiyat sign-in whose token came from a passkey (`auth_method: passkey`); only for analytics. */
  identityPasskey?: boolean;
}

/**
 * A failed sign-in attempt, password or passkey (MUT-115 A3: one counter for both). Counts toward the email key's
 * lockout; a known person also gets the stored count and, on a real lockout, the SYSTEM-actor audit (R1).
 */
export async function recordSignInFailure(c: Context<AppEnv>, deps: SignInDeps, key: string, user: UserRecord | null, audit: SignInAudit): Promise<void> {
  const now = c.get('now')();
  const lockUntil = await deps.throttle.recordFailure(key, now);
  // MUT-710 (D12): every failure goes to the authentication log; an address with no account only as its keyed digest.
  const logged = { method: audit.method, sessionKind: audit.sessionKind, emailKey: authEmailKey(deps.pepper, key) };
  deps.twoFactor.log(c, 'sign_in.failed', user?.id ?? null, logged);
  if (lockUntil) deps.twoFactor.log(c, 'sign_in.locked_out', user?.id ?? null, logged);
  // MUT-1151 (ADR-420): bursts per IP and site-wide, and a lockout told to the person.
  await deps.twoFactor.alerts?.signInFailed(c, { user, lockedUntil: lockUntil ?? null, method: audit.method });
  if (!user) return;
  await deps.store.users.recordFailedSignIn(user.id, now, lockUntil);
  if (lockUntil) await auditToMembers(c, deps.store, user, 'user.locked_out', audit);
}

/** MUT-835: a second step the same attempt passed earlier (the Malafat link's proof), with when. */
export interface PassedSecondStep {
  used: SecondStepUsed;
  at: Date;
}

/**
 * MUT-710 (ADR-274 D1, D14): the one way a verified first step becomes a session. Without two-step sign-in the session
 * is issued as before (and the email key's throttle cleared). With it on, a challenge is created instead and the
 * caller gets 403 TWO_FACTOR_REQUIRED { challengeToken, method, expiresAt, emailHint? }; finishTwoFactor issues the
 * session. D6: with the email method an emailed sign-in code is one factor twice, so it is refused (said only to the
 * person who just proved the mailbox).
 * MUT-1753 (ADR-782): `link` is a Barmajiyat account this attempt proved and connects. It is written with the session,
 * so with two-step on it waits in the challenge and is saved only once the second step passes.
 */
export async function beginOrIssue(c: Context<AppEnv>, deps: SignInDeps, user: UserRecord, audit: SignInAudit, lifetime: SignInLifetime, passed?: PassedSecondStep, link?: PendingIdentityLink): Promise<SignInResult> {
  if (user.passwordHash === null) throw invalidCredentials();
  const state = await deps.twoFactor.stateOf(deps.store, user.id);
  if (!state) {
    await deps.throttle.clear(normalizeEmail(user.email));
    return issueSession(c, deps, user, audit, lifetime, undefined, link);
  }
  // MUT-835 (ADR-421): this same attempt already passed the person's second step (Malafat's link proof), so the
  // session carries it instead of asking again.
  if (passed) {
    await deps.throttle.clear(normalizeEmail(user.email));
    return issueSession(c, deps, user, { ...audit, twoFactor: passed.used }, lifetime, passed.at, link);
  }
  if (audit.method === 'email-code' && state.method === 'email') {
    throw new ApiError('TWO_FACTOR_USE_PASSWORD', 'Sign in with your password; your second step is a code by email');
  }
  const issued = await deps.twoFactor.challenge(c, deps.store, user, state, {
    purpose: 'sign_in',
    sessionKind: audit.sessionKind,
    firstStep: {
      method: audit.method,
      ...(audit.passkeyId === undefined ? {} : { passkeyId: audit.passkeyId }),
      ...(audit.identityPasskey ? { identityPasskey: true as const } : {}),
      ...(link ? { identityLink: { uid: link.uid, proof: link.proof } } : {}),
    },
  });
  throw twoFactorRequired(issued);
}

/**
 * MUT-710 (D2, D3): POST /v1/sessions/two-factor and /v1/device-sessions/two-factor. Checks the second step (single
 * use, counted, locked out by the store's conditional updates), then rechecks the person before the session: still
 * ACTIVE, not closed, and the same password as at the first step (a change in between voids the challenge). The
 * session and its `user.signed_in` audit are what the first step would have made, plus `twoFactor` and twoFactorAt.
 */
export async function finishTwoFactor(c: Context<AppEnv>, deps: SignInDeps, presented: PresentedSecondStep, sessionKind: SessionKind, lifetime: SignInLifetime): Promise<SignInResult> {
  const verified = await deps.twoFactor.verify(c, deps.store, presented, { purpose: 'sign_in', sessionKind });
  const { challenge } = verified;
  const now = c.get('now')();
  const user = await deps.store.users.getById(challenge.userId);
  const link = challenge.firstStep?.identityLink;
  const refuseLink = (outcome: string) => link && logLinkRefused(c, deps, challenge.userId, sessionKind, outcome);
  if (!user || user.status !== 'ACTIVE' || isAccountGone(user.closure, now) || user.passwordHash === null) {
    refuseLink('account_changed');
    throw invalidCredentials();
  }
  // MUT-1753: made an operator between the two steps: only the operator script connects them.
  if (link && user.operatorAt !== null) {
    refuseLink('operator');
    throw invalidCredentials();
  }
  if ((user.passwordChangedAt?.getTime() ?? null) !== (challenge.passwordChangedAt?.getTime() ?? null)) {
    refuseLink('password_changed');
    throw challengeExpired();
  }
  if (verified.used === 'recovery_code') await auditToMembers(c, deps.store, user, 'user.two_factor_recovery_code_used', { sessionKind, method: challenge.firstStep?.method ?? 'password', codesLeft: verified.recoveryCodesLeft ?? 0 });
  await deps.throttle.clear(normalizeEmail(user.email));
  const first = challenge.firstStep ?? { method: 'password' as const };
  const audit: SignInAudit = { sessionKind, method: first.method, ...(first.passkeyId === undefined ? {} : { passkeyId: first.passkeyId }), ...(first.identityPasskey ? { identityPasskey: true } : {}), twoFactor: verified.used };
  return issueSession(c, deps, user, audit, lifetime, now, link);
}

/** MUT-1753 (AC12): a connection refused, with the person where known and a short reason; never the address or the Barmajiyat id. */
export function logLinkRefused(c: Context<AppEnv>, deps: Pick<SignInDeps, 'twoFactor'>, userId: string | null, sessionKind: SessionKind, outcome: string): void {
  deps.twoFactor.log(c, 'identity.link_refused', userId, { method: 'identity', sessionKind, outcome });
}

const loggedRefusals = new WeakSet<ApiError>();
/** A conflict met while writing is logged here, for the first step and the second alike; the route doesn't log it again. */
export const isLinkRefusalLogged = (err: ApiError): boolean => loggedRefusals.has(err);

/** MUT-1753: the uid or the account was connected elsewhere, before or during this attempt. */
export function identityLinkConflict(reason: string): ApiError {
  return reason === 'UID_TAKEN'
    ? new ApiError('CONFLICT', 'This Barmajiyat account is already connected to another MTB3A account', { reason: 'IDENTITY_UID_TAKEN' })
    : new ApiError('CONFLICT', 'This MTB3A account is already connected to another Barmajiyat account', { reason: 'ACCOUNT_ALREADY_LINKED' });
}

/** The connection's audit row, on the person's own profile. */
export async function identityLinkedAudit(c: Context<AppEnv>, store: LedgerStore, userId: string, proof: PendingIdentityLink['proof']): Promise<AuditEventInput[]> {
  const personal = (await store.memberships.listByUser(userId))[0];
  if (!personal) return [];
  return [{ organizationId: personal.organizationId, actorType: 'USER', actorId: userId, action: 'user.identity_linked', entityType: 'user', entityId: userId, metadata: { proof }, requestId: c.get('requestId') }];
}

/**
 * The session a verified credential earns, cookie or device. Bound to the hash the person has right now (MUT-235
 * review): an operator --lock, a setup-link redeem or a disable that commits meanwhile wins, and the sign-in gets the
 * usual 401. A passkey sign-in binds to the same hash (MUT-115 D6), so a person with no password can't sign in at all.
 */
async function issueSession(c: Context<AppEnv>, deps: SignInDeps, user: UserRecord, audit: SignInAudit, lifetime: SignInLifetime, twoFactorAt?: Date, link?: PendingIdentityLink): Promise<SignInResult> {
  const { store, pepper } = deps;
  const now = c.get('now')();
  if (user.passwordHash === null) throw invalidCredentials();
  const token = audit.sessionKind === 'device' ? generateDeviceSessionToken() : generateSessionToken();
  const absoluteExpiresAt = new Date(now.getTime() + lifetime.absoluteMs);
  let session: SessionRecord & { identityLinked?: true };
  try {
    session = await store.sessions.create({
      userId: user.id,
      tokenDigest: sessionDigest(pepper, token),
      kind: audit.sessionKind,
      at: now,
      idleExpiresAt: new Date(Math.min(now.getTime() + lifetime.idleMs, absoluteExpiresAt.getTime())),
      absoluteExpiresAt,
      userAgent: c.req.header('user-agent')?.slice(0, USER_AGENT_MAX) ?? null,
      verifiedPasswordHash: user.passwordHash,
      ...(audit.passkeyId === undefined ? {} : { passkeyId: audit.passkeyId }),
      ...(twoFactorAt ? { twoFactorAt } : {}),
      ...(link ? { identityLink: { ...link, audit: await identityLinkedAudit(c, store, user.id, link.proof) } } : {}),
    });
  } catch (err) {
    // MUT-1753: the session and the connection are one write: connected elsewhere meanwhile, there is neither.
    if (link && err instanceof StateConflict && err.entity === 'barmajiyat_identity') {
      const conflict = identityLinkConflict(err.reason);
      logLinkRefused(c, deps, user.id, audit.sessionKind, linkOutcomeOf(conflict));
      loggedRefusals.add(conflict);
      throw conflict;
    }
    // MUT-710: a passkey removed between the first and second step is the usual refusal too.
    if (err instanceof StateConflict || err instanceof ForeignKeyViolation) throw invalidCredentials();
    throw err;
  }
  const signedIn = (await store.users.recordSignIn(user.id, now)) ?? user;
  await auditToMembers(c, store, signedIn, 'user.signed_in', audit);
  deps.twoFactor.log(c, 'sign_in.succeeded', user.id, { method: audit.method, sessionKind: audit.sessionKind, ...(audit.twoFactor ? { outcome: `two_factor:${audit.twoFactor}` } : {}) });
  // MUT-2584: only a new connection; signing in again with the same account is no news.
  if (link && session.identityLinked) {
    deps.twoFactor.log(c, 'identity.linked', user.id, { method: link.proof.toLowerCase(), sessionKind: audit.sessionKind });
    await deps.twoFactor.alerts?.identityLinked(c, user);
    await c.get('moveOwnedTeams')?.({ userId: user.id, uid: link.uid });
  }
  // MUT-1151 (ADR-420): a device this account hasn't used before is told to the person.
  await deps.twoFactor.alerts?.signedIn(c, user, audit.sessionKind);
  if (isReviewerEmail(user.email)) silenceThisCall();
  emitSignedIn(c, audit);
  return { user: signedIn, token, session };
}

/**
 * Stamps `metadata.sessionKind` so an operator can tell a device sign-in from a portal one in the audit log (MUT-64),
 * and `method` (+ `passkeyId`) so they can tell a passkey from a password (MUT-115). Actors are pinned (R1): a
 * sign-in is the USER's act, a lockout the SYSTEM's.
 */
export async function auditToMembers(
  c: Context<AppEnv>,
  store: LedgerStore,
  user: UserRecord,
  action: 'user.signed_in' | 'user.locked_out' | 'user.passkey_counter_regressed' | 'user.malafat_linked' | 'user.two_factor_recovery_code_used',
  audit: SignInAudit | (Omit<SignInAudit, 'twoFactor'> & { codesLeft: number }),
): Promise<void> {
  for (const m of await store.memberships.listByUser(user.id)) {
    await store.audit.append({
      organizationId: m.organizationId,
      actorType: action === 'user.locked_out' || action === 'user.passkey_counter_regressed' ? 'SYSTEM' : 'USER',
      actorId: action === 'user.locked_out' || action === 'user.passkey_counter_regressed' ? null : user.id,
      action,
      entityType: 'user',
      entityId: user.id,
      requestId: c.get('requestId'),
      metadata: { ...audit },
    });
  }
}
