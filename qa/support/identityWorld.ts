import type { Page } from '@playwright/test';
import { identityApp, provisionPerson, SAME_ORIGIN, totpNow, type IdentityApp, type TestPerson } from '../../server/src/__tests__/helpers/identity-app';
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
  /** As on another device: no session. */
  forget: () => void;
}

export async function identityWorld(options: { twoStep?: boolean } = {}): Promise<IdentityWorld & { open: (page: Page, uid: string) => Promise<void> }> {
  const { verifier, tokenFor } = await localIdentity('qa-identity');
  const h = identityApp({ now: () => new Date(), app: { identityVerifier: verifier } });
  const person = await provisionPerson(h, options.twoStep ? 'totp' : null);
  // Answered already: the question opens over Home.
  await h.store.consents.recordAnswer({ userId: person.id, consentId: 'usage_analytics', version: consentEntry('usage_analytics')!.version, choice: 'no', source: 'prompt', surface: 'portal', answeredAt: new Date() });
  let cookie = '';

  async function open(page: Page, uid: string): Promise<void> {
    await page.addInitScript(([key, value]) => localStorage.setItem(key, value), [PORTAL_LANGUAGE_KEY, 'en'] as const);
    await page.context().route('https://id.brmajiyat.com/**', async (route) => {
      const asked = new URL(route.request().url()).searchParams;
      const back = `${asked.get('return')}#${new URLSearchParams({ idToken: await tokenFor(uid), state: asked.get('state') ?? '' })}`;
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
    await page.goto('/sign-in');
  }

  return { h, person, open, code: () => totpNow(h, person), forget: () => void (cookie = '') };
}
