import type { Page } from '@playwright/test';
import { CURRENT_TERMS } from '../../../server/src/legal';
import { test, expect } from '../../support/qa';
import { address, grantFeature, grantOperator, liveSession, liveState, mailTo, operatorAccount, requestSignupLink, setupLinkIn, signInThroughForm } from '../../support/selfService';
import { addVirtualAuthenticator } from '../../support/passkeys';
import { openYou, youRow } from '../../support/you';

/**
 * MUT-580 (epic MUT-579, ADR-374): attribution on the live dev API (support/selfservice-live.mjs, PARTNER_PROGRAM on).
 * API-level: the /join page (MUT-1019), the Partner page (MUT-583) and the operator's Partners page (MUT-1020) bring
 * the screens. An operator needs a passkey (MUT-459 D7) to be made one; a GET needs no step-up.
 */
const PASSWORD = 'the partner long passphrase';

async function operatorSession(page: Page): Promise<void> {
  const email = address('partners-operator');
  const { id } = await operatorAccount(email, 'en', PASSWORD);
  await addVirtualAuthenticator(page);
  await signInThroughForm(page, email, PASSWORD, 'en');
  await openYou(page, 'account');
  await youRow(page, 'Passkeys').click();
  await page.getByRole('button', { name: 'Add a passkey' }).click();
  await expect(page.getByRole('dialog').getByRole('listitem')).toHaveCount(1);
  await page.keyboard.press('Escape');
  await grantOperator(id);
}

test('The operator makes an accountant a partner; a new person signs up through his /join link; the operator sees the referral and its source', { tag: '@portal-selfservice.partners.partner-attribution' }, async ({ page, step }) => {
  const { origin } = liveState();
  const accountantEmail = address('partner', 'saleh-cpa.example');
  const accountant = await operatorAccount(accountantEmail, 'en', PASSWORD);
  let code = '';
  let personId = '';

  await step('The operator turns the partner program on for an accountant', async () => {
    await grantFeature(accountant.id, 'partner_program');
  });

  await step('The accountant reads his partner link', async () => {
    const cookie = await liveSession(accountantEmail, PASSWORD);
    const view = (await (await fetch(`${origin}/v1/partner`, { headers: { cookie } })).json()) as { link: { code: string; url: string }; counts: Record<string, number> };
    code = view.link.code;
    expect(view.link.url).toBe(`${origin}/join/${code}`);
    expect(view.counts).toEqual({ signedUp: 0, paying: 0, expired: 0, void: 0 });
    expect(await (await fetch(`${origin}/v1/join/${code}`)).json()).toEqual({ valid: true });
  });

  await step('A new person signs up through /join/<code> and finishes the setup link', async () => {
    const email = address('referred');
    await requestSignupLink(email, 'en', code);
    const token = new URL(setupLinkIn(await mailTo(email, 'finish-signup'))).hash.slice(1);
    const res = await fetch(`${origin}/v1/account-setup`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', origin },
      body: JSON.stringify({ token, password: PASSWORD, acceptedTermsVersion: CURRENT_TERMS.version, defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' }),
    });
    expect(res.status).toBe(200);
    const admin = await fetch(`${origin}/admin/v1/users?email=${encodeURIComponent(email)}`, { headers: { 'x-admin-token': liveState().adminToken } });
    personId = ((await admin.json()) as { users: Array<{ id: string }> }).users[0]!.id;
  });

  await step('The operator opens the new account’s partner facts', async () => {
    await operatorSession(page);
    const facts = (await (await page.request.get(`/v1/operator/accounts/${personId}/partner`)).json()) as { referral: Record<string, unknown> };
    expect(facts.referral).toMatchObject({ source: 'PARTNER_LINK', status: 'SIGNED_UP', partnerUserId: accountant.id, partnerEmail: accountantEmail });
    const partner = (await (await page.request.get(`/v1/operator/accounts/${accountant.id}/partner`)).json()) as { partner: { counts: Record<string, number> } };
    expect(partner.partner.counts.signedUp).toBe(1);
  });
});
