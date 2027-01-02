import type { Page } from '@playwright/test';
import { identityApp, provisionPerson, SAME_ORIGIN, totpNow, type IdentityApp, type TestPerson } from '../../server/src/__tests__/helpers/identity-app';
import { SlidingWindowRateLimiter } from '../../server/src/rate-limit';
import { consentEntry } from '../../server/src/consent/catalog';
import { localIdentity } from '../../server/src/__tests__/helpers/identity-keys';
import { PORTAL_LANGUAGE_KEY } from './portal';

/**
 * MUT-1753, MUT-2584: Sign in with Barmajiyat against the server's own app, in this process, with its real token check
 * over a key set made here. Only the Barmajiyat page is stood in for (`id.brmajiyat.com` answers with a redirect back, as
 * the hosted-page contract says); the real page stays a manual check. The browser's session cookie is kept here.
 */
export interface IdentityWorld {
  h: IdentityApp;
  person: TestPerson;
  code: () => string;
  /** BARMAJIYAT_REQUIRED, off until a spec sets it: read on every call, so it can be switched on under an open portal. */
  door: { required: boolean };
  /** Who the Barmajiyat page answers with from now on. */
  as: (uid: string, claims?: { email: string; email_verified: boolean }) => void;
  /** As on another device: no session. */
  forget: () => void;
}

export async function identityWorld(options: { twoStep?: boolean; barmajiyatOnly?: boolean; emailFirst?: boolean; app?: NonNullable<Parameters<typeof identityApp>[0]>['app'] } = {}): Promise<IdentityWorld & { open: (page: Page, uid: string, claims?: { email: string; email_verified: boolean }, path?: string, language?: 'ar' | 'en' | 'he') => Promise<void> }> {
  const { verifier, tokenFor } = await localIdentity('qa-identity');
  // MUT-2598: `barmajiyatOnly` is SIGNUP_BARMAJIYAT_ONLY over the same open sign-up.
  // MUT-2319: `emailFirst` is production's sign-in card.
  const only = options.barmajiyatOnly || options.emailFirst
    ? { selfService: { signupEnabled: true, openSignup: true, mailsLinks: true, barmajiyatSignIn: true, barmajiyatOnly: options.barmajiyatOnly === true, emailFirstSignIn: options.emailFirst === true, turnstile: { mode: 'test' as const, verify: async () => true }, ipLimiter: new SlidingWindowRateLimiter(1000), addressMinuteLimiter: new SlidingWindowRateLimiter(1000), addressDayLimiter: new SlidingWindowRateLimiter(1000), floors: { signupMs: 0, recoveryMs: 0 } } }
    : {};
  const door = { required: false };
  const h = identityApp({ now: () => new Date(), app: { identityVerifier: verifier, barmajiyatDoor: door, ...only, ...options.app } });
  // With the switch on no password account can be made, and that flow makes its own people.
  const person = options.barmajiyatOnly ? { id: '', email: '', secret: '' } : await provisionPerson(h, options.twoStep ? 'totp' : null);
  // Answered already: the question opens over Home.
  if (person.id) await h.store.consents.recordAnswer({ userId: person.id, consentId: 'usage_analytics', version: consentEntry('usage_analytics')!.version, choice: 'no', source: 'prompt', surface: 'portal', answeredAt: new Date() });
  let cookie = '';
  let who: { uid: string; claims?: { email: string; email_verified: boolean } | undefined } = { uid: '' };
  const as: IdentityWorld['as'] = (uid, claims) => void (who = { uid, claims });

  /** `claims`: the address Barmajiyat vouches for. `path`: where the browser starts. */
  async function open(page: Page, uid: string, claims?: { email: string; email_verified: boolean }, path = '/sign-in', language: 'ar' | 'en' | 'he' = 'en'): Promise<void> {
    as(uid, claims);
    await page.addInitScript(([key, value]) => localStorage.setItem(key, value), [PORTAL_LANGUAGE_KEY, language] as const);
    await page.context().route('https://id.brmajiyat.com/**', async (route) => {
      const asked = new URL(route.request().url()).searchParams;
      const back = `${asked.get('return')}#${new URLSearchParams({ idToken: await tokenFor(who.uid, who.claims), state: asked.get('state') ?? '' })}`;
      await route.fulfill({ contentType: 'text/html', body: `<script>location.replace(${JSON.stringify(back)})</script>` });
    });
    await page.context().route(/\/v1\//, async (route) => {
      const request = route.request();
      const url = new URL(request.url());
      const sent = await request.allHeaders();
      const headers: Record<string, string> = { ...SAME_ORIGIN, ...(cookie ? { cookie } : {}) };
      for (const name of ['content-type', 'accept-language', 'idempotency-key', 'if-match', 'x-mutaba3a-profile']) if (sent[name]) headers[name] = sent[name]!;
      const body = request.postDataBuffer();
      const res = await h.app.request(`${url.pathname}${url.search}`, { method: request.method(), headers, ...(body && request.method() !== 'GET' ? { body: new Uint8Array(body) } : {}) });
      const set = res.headers.get('set-cookie');
      if (set) cookie = set.split(';')[0]!;
      await route.fulfill({ status: res.status, headers: { 'content-type': res.headers.get('content-type') ?? 'application/json' }, body: res.status === 204 ? '' : Buffer.from(await res.arrayBuffer()) });
    });
    await page.goto(path);
  }

  return { h, person, door, as, open, code: () => totpNow(h, person), forget: () => void (cookie = '') };
}

/** A persona of a live app with its Barmajiyat account already linked: what BARMAJIYAT_REQUIRED asks of everybody. A stubbed portal needs nothing (`/v1/me` without `barmajiyatRequired`). */
export async function linkPersona(h: Pick<IdentityApp, 'store'>, userId: string, uid = `qa-linked-${userId}`): Promise<void> {
  await h.store.barmajiyatIdentities.link({ uid, userId, proof: 'OPERATOR', at: new Date(), audit: [] });
}
