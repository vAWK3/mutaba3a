import { test, expect } from '../../support/qa';
import { customerOnClock, finishSignupInPage, liveState, provisionPerson, requestSignup, subscribeByApi } from '../../support/livePortal';

/**
 * MUT-581 (ADR-375): Stripe's sandbox pays a referred person's first invoice; the webhook's invoice.paid writes the
 * paid-invoice mirror and moves the referral to PAYING. API-level (the operator's page is MUT-1020).
 */
const PASSWORD = 'qa-live-correct-horse-battery';

test('A person referred through a partner’s link pays with a test card; the referral becomes Paying', { tag: '@portal-live.partners.paid-invoice-mirror' }, async ({ page, step }) => {
  const { apiOrigin, portalOrigin, adminToken } = liveState();
  const partner = await provisionPerson('en', 'partner');
  let cookie = '';
  let code = '';
  const counts = async () => ((await (await fetch(`${apiOrigin}/v1/partner`, { headers: { cookie } })).json()) as { counts: Record<string, number> }).counts;

  await step('The operator makes an accountant a partner; he reads his link', async () => {
    expect((await fetch(`${apiOrigin}/admin/v1/users/${partner.userId}/features/partner_program`, { method: 'PUT', headers: { 'x-admin-token': adminToken } })).status).toBe(200);
    const signIn = await fetch(`${apiOrigin}/v1/sessions`, { method: 'POST', headers: { 'content-type': 'application/json', origin: portalOrigin }, body: JSON.stringify({ email: partner.email, password: PASSWORD }) });
    cookie = /mut_session=[^;]+/.exec(signIn.headers.get('set-cookie') ?? '')![0];
    // MUT-585, MUT-1065: the link shows only after the partner accepts the current terms, which the operator has made final.
    expect((await fetch(`${apiOrigin}/admin/v1/partner-terms/status`, { method: 'PUT', headers: { 'x-admin-token': adminToken, 'content-type': 'application/json' }, body: JSON.stringify({ state: 'FINAL' }) })).status).toBe(200);
    // Accepting is a write, so the partner needs covered profiles (the lapse gate), as a paying accountant has.
    const grant = await fetch(`${apiOrigin}/admin/v1/billing/grants`, { method: 'POST', headers: { 'x-admin-token': adminToken, 'content-type': 'application/json' }, body: JSON.stringify({ userId: partner.userId, tier: 'FREELANCER', reason: 'release-QA pilot comp' }) });
    expect(grant.status, `grant coverage ${await grant.clone().text()}`).toBe(201);
    const { termsVersion } = (await (await fetch(`${apiOrigin}/v1/partner`, { headers: { cookie } })).json()) as { termsVersion: string };
    const accepted = await fetch(`${apiOrigin}/v1/partner/terms`, { method: 'POST', headers: { 'content-type': 'application/json', origin: portalOrigin, cookie }, body: JSON.stringify({ termsVersion, locale: 'en' }) });
    expect(accepted.status, `accept terms ${await accepted.clone().text()}`).toBe(200);
    code = ((await (await fetch(`${apiOrigin}/v1/partner`, { headers: { cookie } })).json()) as { link: { code: string } }).link.code;
    expect(await (await fetch(`${apiOrigin}/v1/join/${code}`)).json()).toEqual({ valid: true });
    expect(await counts()).toEqual({ signedUp: 0, inTrial: 0, payingNow: 0, everPaid: 0, stopped: 0 });
  });

  let person = { userId: '', email: '', personalId: '' };
  await step('A new person signs up through it and finishes the account', async () => {
    const signup = await requestSignup('en', 'referred', code);
    person = await finishSignupInPage(page, signup, 'en');
    expect((await counts()).signedUp).toBe(1);
  });

  await step('The person subscribes and pays with a test card', async () => {
    const { customerId } = await customerOnClock({ ...person, personalId: person.personalId });
    await subscribeByApi(customerId);
  });

  await step('The partner reads his counts', async () => {
    await expect.poll(counts, { timeout: 60_000, intervals: [1_000, 2_000, 5_000] }).toMatchObject({ signedUp: 1, payingNow: 1, everPaid: 1, stopped: 0 });
  });
});
