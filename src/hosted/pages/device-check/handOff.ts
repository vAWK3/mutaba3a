/**
 * MUT-1045 (ADR-378 §9): where /device-check hands the Turnstile token back to the phone. The phone opens the page in
 * its auth session (flutter_web_auth_2: ASWebAuthenticationSession on iOS, a Custom Tab on Android) with the callback
 * scheme it already uses for Sign in with Malafat (MUT-597, `mutaba3a://auth/...`), so the session itself catches this
 * URL and nothing else in the app routes it. Fixed here: the page takes no return address, so it can never be pointed
 * at another site.
 */
export const DEVICE_CHECK_RETURN = 'mutaba3a://auth/captcha';

export function deviceCheckReturnUrl(token: string): string {
  return `${DEVICE_CHECK_RETURN}?token=${encodeURIComponent(token)}`;
}

/** Its own module so tests can stand in for the navigation (jsdom can't open a custom scheme). */
export function handOffToApp(url: string): void {
  window.location.replace(url);
}
