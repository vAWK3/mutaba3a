import { randomInt } from 'node:crypto';
import { isAccountGone } from '../accounts/closure.js';
import type { UserRecord } from '../repositories/ports.js';
import { sessionDigest } from './sessions.js';
import { BEFORE_COUNTRY_KNOWN } from '../jurisdictions/index.js';

/**
 * MUT-618 (ADR-256): the pure rules of the emailed sign-in code. The routes (routes/self-service.ts asks,
 * routes/sessions.ts and routes/device-sessions.ts sign in) use these; `signInWithCode` in sign-in.ts runs the checks
 * every sign-in shares.
 */
export const SIGN_IN_CODE_POLICY = {
  /** Basel, 2026-11-14: six digits, ten minutes, single use. */
  digits: 6,
  validMinutes: 10,
  /** The fifth wrong try kills the code (AC3). */
  maxAttempts: 5,
  /** Rows are deleted this long after they expire (D3). */
  pruneAfterExpiryHours: 24,
} as const;

const CODE_SPACE = 10 ** SIGN_IN_CODE_POLICY.digits;
const CODE_SHAPE = new RegExp(`^\\d{${SIGN_IN_CODE_POLICY.digits}}$`);

/** A uniformly random code, zero-padded: "004817" is as likely as "917204". */
export function generateSignInCode(): string {
  return String(randomInt(0, CODE_SPACE)).padStart(SIGN_IN_CODE_POLICY.digits, '0');
}

/** Exactly six digits; the clients strip spaces before sending. */
export function isSignInCodeShape(code: string): boolean {
  return CODE_SHAPE.test(code);
}

/**
 * The stored form (D3): an HMAC under the server's pepper, bound to the address, so a leaked row can't be reversed by
 * trying all 10^6 codes and one address's code is worthless for another.
 */
export function signInCodeDigest(pepper: string, email: string, code: string): string {
  return sessionDigest(pepper, `sign-in-code:${email}:${code}`);
}

/**
 * D4: who gets the code by mail. An account that could sign in with the right password: active, or waiting for review
 * (the right code then shows the review notice, AC4); a password set (ADR-159 d9: a session binds to it) that the
 * person chose (MUT-596: an account Sign in with Malafat created holds a random one and signs in through Malafat; a
 * code session there could set its first password with no proof but the mailbox); not closed past its deadline.
 * Everyone else gets a row and no mail.
 */
export function mailsSignInCode(person: Pick<UserRecord, 'status' | 'passwordHash' | 'passwordChosen' | 'signedUpVia' | 'closure'> | null, now: Date): boolean {
  if (!person || person.passwordHash === null || !codeIsOwnWayIn(person)) return false;
  if (person.status !== 'ACTIVE' && person.status !== 'PENDING_REVIEW') return false;
  return !isAccountGone(person.closure, now);
}

/**
 * MUT-1044 (ADR-378): whether the emailed code is one of the person's own ways in. A password they chose (MUT-596), or
 * an account the phone made from an emailed code: its password is a random one nobody holds and the mailbox was its
 * only proof from the start, so a code session setting its first password proves nothing less than the signup did.
 * Not an account Sign in with Malafat made (MUT-596 holds).
 */
export function codeIsOwnWayIn(person: Pick<UserRecord, 'passwordChosen' | 'signedUpVia'>): boolean {
  return person.passwordChosen || person.signedUpVia === 'DEVICE_CODE';
}

/**
 * MUT-1044 (ADR-378): the phone's Create an account. Budgets on top of ADR-256's (10/h per client address, 1/min and
 * 5/day per email address), all in process (TD-017's single instance):
 *   askIpPerDay      create asks (a `partnerCode` on POST /v1/device-sign-in-codes) per client address per day, 429 at
 *                    once, before anything depends on the address.
 *   createIpPerDay   accounts made per client address per day, at the code sign-in.
 *   mailsPerDay      create-code mails to addresses with no account, server-wide per day; past it nothing is mailed (a
 *                    circuit breaker under the mailer's 500/day cap, so spraying made-up addresses can't use up the day's
 *                    mail for everyone else).
 *   mailsPer…DomainPerDay  MUT-2234: the same mails per recipient domain, so one domain cannot use the budget up.
 * And the new account's personal profile when the phone sends no currency or timezone (ILS, Asia/Jerusalem).
 */
export const DEVICE_SIGNUP_POLICY = {
  askIpPerDay: 5,
  createIpPerDay: 3,
  mailsPerDay: 200,
  // MUT-2234: one recipient domain's share of the day's create mails. Webmail (gmail and the like) is where most real
  // sign-ups come from, so it gets half the budget; any other domain a twentieth.
  mailsPerWebmailDomainPerDay: 100,
  mailsPerOtherDomainPerDay: 10,
  defaultCurrency: BEFORE_COUNTRY_KNOWN.currency,
  defaultTimezone: BEFORE_COUNTRY_KNOWN.timezone,
} as const;

/**
 * MUT-1044 (ADR-378): the token of the SIGNUP link a create ask issues, derived from the address and the code under the
 * pepper. Never sent anywhere: only the code sign-in, holding the same address and code, can find the link again
 * (`sessionDigest(pepper, token)` is its stored digest), and nobody without the pepper can present it to /v1/account-setup.
 */
export function deviceSignupToken(pepper: string, email: string, code: string): string {
  return sessionDigest(pepper, `device-signup:${email}:${code}`);
}

/** The stored digest of that link, as every setup link's (`sessionDigest` of its token). */
export function deviceSignupLinkDigest(pepper: string, email: string, code: string): string {
  return sessionDigest(pepper, deviceSignupToken(pepper, email, code));
}
