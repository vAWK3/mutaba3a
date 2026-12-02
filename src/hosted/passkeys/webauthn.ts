import {
  browserSupportsWebAuthn,
  browserSupportsWebAuthnAutofill,
  startAuthentication,
  startRegistration,
  WebAuthnAbortService,
  type AuthenticationResponseJSON,
  type PublicKeyCredentialCreationOptionsJSON,
  type PublicKeyCredentialRequestOptionsJSON,
  type RegistrationResponseJSON,
} from '@simplewebauthn/browser';

/**
 * MUT-115 (ADR-190): the portal's side of passkeys, a thin wrapper over @simplewebauthn/browser. The relying party is
 * the apex domain, fixed at build time (`__PASSKEY_RP_ID__`, from config/hosts.json); passkeys are offered only on a
 * host under it, so the legacy run.app portal never makes one that would be useless after the move.
 *
 * Cancelling the system sheet, or having no passkey for this site, is not an error to show: `cancelled`.
 */
export type CeremonyOutcome<T> = { kind: 'ok'; response: T } | { kind: 'cancelled' } | { kind: 'failed'; error: string };

/** The build's RP ID; "" (or absent, in Vitest) = no passkeys. */
export function buildRpId(): string {
  return typeof __PASSKEY_RP_ID__ !== 'undefined' ? __PASSKEY_RP_ID__ : '';
}

/** Whether `hostname` is the RP ID or a subdomain of it. */
export function hostUnderRpId(hostname: string, rpId: string): boolean {
  if (!rpId) return false;
  const host = hostname.toLowerCase();
  return host === rpId || host.endsWith(`.${rpId}`);
}

/** Passkeys on this page: a WebAuthn browser, on a host under the build's RP ID. */
export function passkeySupport(rpId: string = buildRpId(), hostname: string = window.location.hostname): boolean {
  return hostUnderRpId(hostname, rpId) && browserSupportsWebAuthn();
}

/** Conditional mediation (passkeys offered in the email field's autofill), where the browser has it. */
export function passkeyAutofillSupport(): Promise<boolean> {
  // MUT-1066: iPadOS Safari reports a Macintosh UA; it has touch points, a real Mac does not. There a modal
  // credentials.get started while the autofill one is outstanding can stay unsettled with no sheet, so the autofill
  // wait is not armed at all: the button (the modal ceremony) is the way in on an iPad.
  if (isIpadOs()) return Promise.resolve(false);
  return browserSupportsWebAuthnAutofill().catch(() => false);
}

function isIpadOs(): boolean {
  return typeof navigator !== 'undefined' && /Macintosh/.test(navigator.userAgent) && (navigator.maxTouchPoints ?? 0) > 1;
}

/**
 * NotAllowedError is the platform's answer to a cancel, a timeout and "no passkey for this site" alike. Anything else
 * keeps the browser's error name, so the page can say what went wrong instead of "not accepted" (a refusal the
 * server never saw).
 */
function outcomeOf(error: unknown): { kind: 'cancelled' } | { kind: 'failed'; error: string } {
  const name = error instanceof Error ? error.name : '';
  if (name === 'NotAllowedError' || name === 'AbortError') return { kind: 'cancelled' };
  return { kind: 'failed', error: name || 'Error' };
}

export async function createPasskey(optionsJSON: PublicKeyCredentialCreationOptionsJSON): Promise<CeremonyOutcome<RegistrationResponseJSON>> {
  try {
    return { kind: 'ok', response: await startRegistration({ optionsJSON }) };
  } catch (error) {
    // An authenticator that already holds one of this person's passkeys (excludeCredentials) refuses with InvalidStateError.
    return outcomeOf(error);
  }
}

/** MUT-1066: how long the modal call waits for a cancelled autofill ceremony to settle before it starts anyway. */
const AUTOFILL_SETTLE_MS = 1_500;
/** MUT-1066: the client gives up this long after the options' own timeout (the server asks for 2 minutes). */
export const CEREMONY_TIMEOUT_GRACE_MS = 10_000;
const DEFAULT_CEREMONY_TIMEOUT_MS = 2 * 60_000;

/** The autofill ceremony that is outstanding, until it settles. */
let autofillInFlight: Promise<unknown> | null = null;

/**
 * Sign-in. `autofill` waits on the email field's suggestions (conditional mediation) until the person picks a
 * passkey there; a later call (the button) or `cancelPasskeyCeremony()` aborts it.
 *
 * The modal call (the button) first cancels the autofill ceremony and waits for it to settle, then races the ceremony
 * against a client timeout a little above the options' own: a ceremony that never settles (MUT-1066, iPadOS Safari)
 * ends as `failed: Timeout`, never as a spinner with no end.
 */
export async function assertPasskey(optionsJSON: PublicKeyCredentialRequestOptionsJSON, autofill = false): Promise<CeremonyOutcome<AuthenticationResponseJSON>> {
  if (autofill) {
    const run = startAuthentication({ optionsJSON, useBrowserAutofill: true });
    const settled = run.then(
      () => undefined,
      () => undefined,
    );
    autofillInFlight = settled;
    void settled.then(() => {
      if (autofillInFlight === settled) autofillInFlight = null;
    });
    try {
      return { kind: 'ok', response: await run };
    } catch (error) {
      return outcomeOf(error);
    }
  }
  cancelPasskeyCeremony();
  if (autofillInFlight) {
    let settleTimer: ReturnType<typeof setTimeout> | undefined;
    await Promise.race([autofillInFlight, new Promise((resolve) => (settleTimer = setTimeout(resolve, AUTOFILL_SETTLE_MS)))]);
    clearTimeout(settleTimer);
  }
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timedOut = new Promise<'timeout'>((resolve) => {
    timer = setTimeout(() => resolve('timeout'), Math.max(1, (optionsJSON.timeout ?? DEFAULT_CEREMONY_TIMEOUT_MS) + CEREMONY_TIMEOUT_GRACE_MS));
  });
  try {
    const result = await Promise.race([startAuthentication({ optionsJSON }), timedOut]);
    if (result === 'timeout') {
      cancelPasskeyCeremony();
      return { kind: 'failed', error: 'Timeout' };
    }
    return { kind: 'ok', response: result };
  } catch (error) {
    return outcomeOf(error);
  } finally {
    clearTimeout(timer);
  }
}

/** Ends a waiting ceremony (the password form was submitted, or the page left). */
export function cancelPasskeyCeremony(): void {
  WebAuthnAbortService.cancelCeremony();
}
