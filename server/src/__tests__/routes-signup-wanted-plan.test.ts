import { describe, expect, it } from 'vitest';
import { harness, json, SAME_ORIGIN, read, type Harness } from './helpers/operator-harness.js';
import { setupTokenOf } from './helpers/provision.js';

/**
 * MUT-365: the plan a person chose on the website (or the /signup picker) rides the sign-up request, is kept on the
 * SIGNUP link, and comes back on the link's check, so the portal opens Billing › Subscribe on it once setup is done.
 * It is a wish, never a price: Checkout still reads the catalog. Starter, or nothing, is no wish.
 */
let seq = 0;
const address = () => `chooser${++seq}@studio.example`;

async function ask(h: Harness, email: string, extra: Record<string, unknown> = {}) {
  return h.app.request('/v1/signups', json({ email, locale: 'en', turnstileToken: 'ok', ...extra }, SAME_ORIGIN));
}

async function checkOf(h: Harness, email: string) {
  const link = h.outbox.list({ to: email }).at(-1)?.text.match(/http:\/\/localhost\/setup#[A-Za-z0-9_-]{43}/)?.[0];
  return read(await h.app.request('/v1/account-setup/check', json({ token: setupTokenOf(link!) }, SAME_ORIGIN)));
}

describe('MUT-365 sign-up keeps the chosen plan', () => {
  it('a chosen plan and period come back on the link’s check', async () => {
    const h = harness({ openSignup: true });
    const email = address();
    expect((await ask(h, email, { wantedPlan: { plan: 'business', period: 'year' } })).status).toBe(202);
    expect(await checkOf(h, email)).toMatchObject({ state: 'valid', purpose: 'SIGNUP', wantedPlan: { plan: 'business', period: 'year' } });
  });

  it('no choice is null', async () => {
    const h = harness({ openSignup: true });
    const email = address();
    await ask(h, email);
    expect((await checkOf(h, email)).wantedPlan).toBeNull();
  });

  it('the newest ask wins: a second link without a plan carries none', async () => {
    const h = harness({ openSignup: true });
    const email = address();
    await ask(h, email, { wantedPlan: { plan: 'firm', period: 'month' } });
    await ask(h, email);
    expect((await checkOf(h, email)).wantedPlan).toBeNull();
  });

  it('refuses Starter, an unknown plan or period, and extra keys (422)', async () => {
    const h = harness({ openSignup: true });
    for (const wantedPlan of [{ plan: 'starter', period: 'year' }, { plan: 'gold', period: 'year' }, { plan: 'solo', period: 'week' }, { plan: 'solo', period: 'year', price: 1 }]) {
      expect((await ask(h, address(), { wantedPlan })).status).toBe(422);
    }
  });
});
