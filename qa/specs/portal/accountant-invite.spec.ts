import type { Page } from '@playwright/test';
import { test, expect } from '../../support/qa';
import { expectNoHorizontalOverflow } from '../../support/brand';
import { stubTurnstile } from '../../support/turnstile';
import { OFFICE_A, QA_TERMS_VERSION, office } from '../../support/portal';
import { ClientBooksApi, INVITE_TOKEN, STUDIO } from '../../support/clientBooksApi';
import { FakeApi, expense } from '../../support/portalApi';
import { identityWorld } from '../../support/identityWorld';
import { businessOf, signedIn, type AccountantHarness } from '../../../server/src/__tests__/helpers/accountants';
import { PASSWORD as SERVER_PASSWORD, provisionPerson } from '../../../server/src/__tests__/helpers/identity-app';
import en from '../../../src/hosted/i18n/en.json' with { type: 'json' };
import ar from '../../../src/hosted/i18n/ar.json' with { type: 'json' };
import he from '../../../src/hosted/i18n/he.json' with { type: 'json' };

/**
 * MUT-562 (layout B): the page an accountant invite's email opens, over MUT-559's routes in an in-memory API. Signed
 * out (sign in, or create an account then sign in), signed in (accept), and every refusal. Each lands on the client.
 */

const PHONE = { width: 375, height: 812 };
const PASSWORD = 'a long enough passphrase';

async function openInvite(page: Page, api: ClientBooksApi, language: 'en' | 'ar' = 'en') {
  await page.goto('about:blank');
  await api.open(page, `/accountant-invite#${INVITE_TOKEN}`, language);
}

test('Signed out, the invite says who invited you to read what, and nothing of the token stays in the address', { tag: '@portal.accountant-invite.signed-out' }, async ({ page, step }) => {
  const api = new ClientBooksApi({ signedIn: false, clients: [] });

  await step('Open the invite link', async () => {
    await openInvite(page, api);
    await expect(page.getByRole('heading', { name: 'Rana Haddad invited you to read Studio' })).toBeVisible();
    await expect(page.getByText(/For s\*\*\*@khoury-cpa.com · ends/)).toBeVisible();
    await expect(page).toHaveURL(/\/accountant-invite$/);
    expect(api.calls('POST', '/v1/accountant-invites/check')[0]!.body).toEqual({ token: INVITE_TOKEN });
    await expect(page.getByRole('link', { name: 'Sign in to accept' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Create an account' })).toBeVisible();
  });

  await step('Open it in Arabic at 375 px', async () => {
    await page.setViewportSize(PHONE);
    await openInvite(page, new ClientBooksApi({ signedIn: false, clients: [] }), 'ar');
    await expect(page.getByRole('heading', { name: /دعاك/ })).toBeVisible();
    await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
    await expectNoHorizontalOverflow(page, 'Accept invite, Arabic, 375');
  });
});

test('Create an account from the invite: the address is fixed, then sign-in and the client book', { tag: '@portal.accountant-invite.signup' }, async ({ page, step }) => {
  const api = new ClientBooksApi({ signedIn: false, clients: [] });
  await stubTurnstile(page);

  await step('Create an account', async () => {
    await openInvite(page, api);
    await page.getByRole('button', { name: 'Create an account' }).click();
    await expect(page.getByLabel('Email')).toHaveValue('s***@khoury-cpa.com');
    await expect(page.getByText(/Reading up to 3 client books is free/)).toBeVisible();
  });

  await step('Fill in a name and password, agree and submit', async () => {
    await page.getByLabel('Name').fill('Sami Khoury');
    await page.getByLabel('Password').fill(PASSWORD);
    await page.getByRole('checkbox', { name: /terms/i }).check();
    await page.getByRole('button', { name: 'Create account and accept' }).click();
    await expect(page).toHaveURL(new RegExp(`/client-books/${STUDIO}`));
    await expect(page.getByRole('heading', { level: 1, name: 'Rana Haddad · Studio' })).toBeVisible();
    expect(api.calls('POST', '/v1/accountant-invites/signup')[0]!.body).toMatchObject({ token: INVITE_TOKEN, displayName: 'Sami Khoury', password: PASSWORD, acceptedTermsVersion: QA_TERMS_VERSION });
    expect(api.calls('POST', '/v1/sessions')[0]!.body).toEqual({ email: 'sami@khoury-cpa.com', password: PASSWORD });
  });
});

test('Sign in to accept comes back to the invite; Accept opens the client', { tag: '@portal.accountant-invite.accept' }, async ({ page, step }) => {
  const api = new ClientBooksApi({ signedIn: false, clients: [] });

  await step('Sign in to accept', async () => {
    await openInvite(page, api);
    await page.getByRole('link', { name: 'Sign in to accept' }).click();
    await expect(page).toHaveURL(/\/sign-in\?next=%2Faccountant-invite/);
    await page.getByLabel('Email').fill('sami@khoury-cpa.com');
    await page.getByLabel('Password').fill(PASSWORD);
    await page.getByRole('button', { name: 'Sign in', exact: true }).click();
    await expect(page).toHaveURL(/\/accountant-invite$/);
    await expect(page.getByRole('heading', { name: "Accept Rana Haddad's invite?" })).toBeVisible();
  });

  await step('Accept', async () => {
    await page.getByRole('button', { name: 'Accept' }).click();
    await expect(page).toHaveURL(new RegExp(`/client-books/${STUDIO}`));
    await expect(page.getByRole('heading', { level: 1, name: 'Rana Haddad · Studio' })).toBeVisible();
    expect(api.calls('POST', '/v1/accountant-invites/accept')[0]!.body).toEqual({ token: INVITE_TOKEN });
  });
});

test('An invite refuses another address, an existing account, one already read, and one that is gone', { tag: '@portal.accountant-invite.refusals' }, async ({ page, step }) => {
  await step('Accept while signed in as another address', async () => {
    await openInvite(page, new ClientBooksApi({ invite: 'mismatch', clients: [] }));
    await page.getByRole('button', { name: 'Accept' }).click();
    await expect(page.getByRole('heading', { name: 'This invite was sent to another address' })).toBeVisible();
    await expect(page.getByText(/h\*\*\*@firm.com/)).toBeVisible();
    await expect(page.getByRole('button', { name: 'Sign out and use another account' })).toBeVisible();
  });

  await step('Create an account for an address that already has one', async () => {
    await stubTurnstile(page);
    await openInvite(page, new ClientBooksApi({ signedIn: false, accountExists: true, clients: [] }));
    await page.getByRole('button', { name: 'Create an account' }).click();
    await page.getByLabel('Password').fill(PASSWORD);
    await page.getByRole('checkbox', { name: /terms/i }).check();
    await page.getByRole('button', { name: 'Create account and accept' }).click();
    await expect(page.getByRole('heading', { name: 'You already have an account' })).toBeVisible();
    await expect(page.getByRole('link', { name: 'Sign in to accept' })).toBeVisible();
  });

  await step('Accept an invite to a profile you already read', async () => {
    await openInvite(page, new ClientBooksApi({ invite: 'already' }));
    await page.getByRole('button', { name: 'Accept' }).click();
    await expect(page.getByRole('heading', { name: 'You can already read this profile' })).toBeVisible();
    await expect(page.getByRole('link', { name: 'Open' })).toHaveAttribute('href', '/client-books');
  });

  await step('Accept an invite that was used, withdrawn or ended', async () => {
    await openInvite(page, new ClientBooksApi({ invite: 'gone', clients: [] }));
    await page.getByRole('button', { name: 'Accept' }).click();
    await expect(page.getByRole('heading', { name: 'This invite is no longer available' })).toBeVisible();
  });
});

test('With the free client books used, the Accountant plan takes Accept’s place; back from Checkout the invite is accepted', { tag: '@portal.accountant-invite.plan' }, async ({ page, step }) => {
  // ADR-811: this flow exists only with payments open; it is not part of a release that keeps them closed.
  const api = new ClientBooksApi({ paymentsClosed: false, freeBooksUsed: true, clients: [] });

  await step('Open the invite with three client books already', async () => {
    await openInvite(page, api);
    await expect(page.getByRole('heading', { name: 'Your free client books are used' })).toBeVisible();
    await expect(page.getByText('Reading up to 3 client books is free. To read Studio as well, subscribe to the Accountant plan.')).toBeVisible();
    await expect(page.getByText(/₪99\.00 \/ \$29\.00 a month/)).toBeVisible();
    await expect(page.getByRole('button', { name: 'Accept' })).toHaveCount(0);
    await expect(page.getByRole('link', { name: 'Not now' })).toBeVisible();
  });

  await step('Pick a country and Subscribe', async () => {
    await page.route('https://checkout.stripe.com/**', (route) => route.fulfill({ status: 200, contentType: 'text/html', body: '<!doctype html><title>Stripe Checkout (QA)</title>' }));
    await page.getByLabel('Country').selectOption('IL');
    await page.getByRole('button', { name: 'Subscribe' }).click();
    await expect(page).toHaveURL(/checkout\.stripe\.com/);
    expect(api.calls('POST', '/v1/billing/checkout-session')[0]!.body).toMatchObject({ plan: 'accountant', interval: 'month', country: 'IL', buyer: 'person', returnPath: '/accountant-invite' });
  });

  await step('Come back from Checkout', async () => {
    await page.goto('/accountant-invite?billing=true&checkout=success');
    await expect(page).toHaveURL(new RegExp(`/client-books/${STUDIO}`), { timeout: 20_000 });
    expect(api.calls('POST', '/v1/accountant-invites/accept')).toHaveLength(1);
  });
});


/**
 * MUT-609 (epic MUT-1222, "Inside the pause"): the invite-your-accountant offer on Home, over the FakeApi's arbiter in miniature.
 * When the offer is due (owned Business profile, 20 entries, a period end, no accountant, not in the first 7 days) is the
 * server's rule and route-tested; the FakeApi seeds a profile where it is due.
 */
const OFFER_HOME = `/p/${OFFICE_A}`;
const OFFER_ENDED = {
  key: '2026-B5', kind: 'BIMONTHLY', year: 2026, firstMonth: 9, lastMonth: 10, start: '2026-09-01', end: '2026-10-31', dueDate: '2026-11-15',
  state: 'OPEN', note: null, askedCount: 0, missingCount: null, counts: { expenses: 20, withReceipt: 20, toFile: 0 },
};
const OFFER_TITLE = 'Let your accountant see Sep – Oct 2026';
/** Past the idle wait (1.5 s) and the second a moment must be on screen (1 s). */
const OFFER_SETTLE = { timeout: 10_000 };

function offerWorld() {
  const expenses = Array.from({ length: 20 }, (_, i) => expense(i + 1, { amount: '12.00', occurredOn: '2026-10-20' }));
  return new FakeApi({
    profiles: [office(OFFICE_A, 'Nour Studio')],
    expenses,
    moments: true,
    inviteOffer: {},
    accountants: { [OFFICE_A]: [] },
    reminders: { rhythm: { kind: 'BIMONTHLY', recordsDueDay: 15, setBy: 'OWNER' }, previous: OFFER_ENDED, accountant: 'none' },
  });
}

test('At a period end the invite offer shows on Home: Not now hides it; I don\'t have an accountant ends it and leaves one quiet row in Sharing', { tag: '@portal.accountant-invite.invite-offer' }, async ({ page, step }) => {
  const api = offerWorld();

  await step('Open Home on a Business profile with 20 entries at the end of a period', async () => {
    await api.open(page, OFFER_HOME);
    const offer = page.getByRole('region', { name: OFFER_TITLE });
    await expect(offer).toBeVisible(OFFER_SETTLE);
    await expect(offer.getByRole('button', { name: 'Invite' })).toBeVisible();
    await expect(offer.getByRole('button', { name: 'Not now' })).toBeVisible();
    await expect(offer.getByRole('button', { name: 'I don\u2019t have an accountant' })).toBeVisible();
    await expect(offer.getByRole('button', { name: 'Fewer like this' })).toHaveCount(0);
    await expect(offer.locator('[data-scene="tip-invite-accountant"]')).toHaveCount(1);
    await expect.poll(() => api.momentEvents.filter((e) => e.momentId === 'ask.invite_accountant' && e.kind === 'shown').length).toBe(1);
    expect(api.momentEvents.find((e) => e.kind === 'shown')).toMatchObject({ profileId: OFFICE_A, channel: 'portal' });
  });

  await step('Press Not now', async () => {
    await page.getByRole('region', { name: OFFER_TITLE }).getByRole('button', { name: 'Not now' }).click();
    await expect(page.getByRole('region', { name: OFFER_TITLE })).toHaveCount(0);
    await expect.poll(() => api.momentEvents.filter((e) => e.momentId === 'ask.invite_accountant' && e.kind === 'answered').length).toBe(1);
    expect(api.momentEvents.find((e) => e.kind === 'answered')).toMatchObject({ answer: 'later', profileId: OFFICE_A });
  });

  const second = offerWorld();
  const other = await page.context().newPage();
  await step("Open Home on a second such profile and press I don't have an accountant", async () => {
    await second.open(other, OFFER_HOME);
    const offer = other.getByRole('region', { name: OFFER_TITLE });
    await expect(offer).toBeVisible(OFFER_SETTLE);
    await offer.getByRole('button', { name: 'I don\u2019t have an accountant' }).click();
    await expect(other.getByRole('region', { name: OFFER_TITLE })).toHaveCount(0);
    await expect.poll(() => second.momentEvents.filter((e) => e.kind === 'answered').length).toBe(1);
    expect(second.momentEvents.find((e) => e.kind === 'answered')).toMatchObject({ answer: 'stop', profileId: OFFICE_A });
  });

  await step('Open the Accountant section', async () => {
    await other.goto(`${OFFER_HOME}/profiles/${OFFICE_A}/accountant`);
    const row = other.getByTestId('have-accountant-row');
    await expect(row).toBeVisible();
    await expect(row.getByText('Have an accountant now?')).toBeVisible();
    await expect(other.getByTestId('have-accountant-row')).toHaveCount(1);
  });
  await other.close();

  await step('Open Home in Arabic', async () => {
    const arabic = offerWorld();
    const ar = await page.context().newPage();
    await arabic.open(ar, OFFER_HOME, 'ar');
    const offer = ar.getByRole('region', { name: /^دع محاسبك يرى/ });
    await expect(offer).toBeVisible(OFFER_SETTLE);
    expect(await ar.evaluate(() => document.documentElement.dir)).toBe('rtl');
    await expect(offer.locator('[data-scene-art="tip-invite-accountant-rtl"]')).toHaveCount(1);
    await ar.close();
  });
});

/**
 * MUT-2892: an accountant invited from the business's setup page on Barmajiyat, on a phone's browser. Over the server's own
 * app; only the Barmajiyat page and the Team service are stood in for.
 */
const WORDS = { en: en.hosted, ar: ar.hosted, he: he.hosted };
const INVITED = { email: 'sami@khoury-cpa.com', email_verified: true };
async function invitedWorld() {
  const invites: Array<{ id: string; orgId: string; access: { mtb3a: 'READ' }; invitedBy: string; expiresAt: string }> = [];
  const w = await identityWorld({ emailFirst: true, app: { accountantAccess: true, teamAccountantInvites: { accountantInvitesOf: async () => invites } } });
  const h = w.h as unknown as AccountantHarness;
  // Made over the portal's own origin, which this app answers to: "Rana Saleh".
  const made = await provisionPerson(w.h);
  const owner = await signedIn(h, made.email, SERVER_PASSWORD, made.id, '');
  const client = await businessOf(h, owner, 'Studio');
  await w.h.store.businessTeams.record({ organizationId: client, source: 'TEAM', mirroredMemberIds: [], at: new Date() });
  const id = '5b1f0c1e-0000-4000-8000-000000000001';
  invites.push({ id, orgId: client, access: { mtb3a: 'READ' }, invitedBy: 'qa-owner', expiresAt: new Date(Date.now() + 14 * 86_400_000).toISOString() });
  return { ...w, client, link: `/waiting-invite?invite=${id}` };
}

for (const language of ['ar', 'he', 'en'] as const) {
  test(`On a phone, the setup page's invitation ends in the client's books: ${language}`, { tag: '@portal.accountant-invite.from-setup-page-phone' }, async ({ page, step }) => {
    const w = await invitedWorld();
    const words = WORDS[language].accountantInvite;
    await page.setViewportSize(PHONE);
    await stubTurnstile(page);
    await step('Open the link of the invitation: Barmajiyat, then the new account for it', async () => {
      await w.open(page, `qa-new-${language}`, INVITED, w.link, language);
      await expect(page).toHaveURL(/\/accountant-invite$/);
      await expect(page.locator('html')).toHaveAttribute('dir', language === 'en' ? 'ltr' : 'rtl');
      await expect(page.getByText(/Studio/).first()).toBeVisible();
      await expectNoHorizontalOverflow(page, `The invitation, ${language}, 375`);
    });
    await step('Create the account: a name and the terms, no password', async () => {
      await page.getByLabel(words.signup.name).fill('Sami Khoury');
      await expect(page.locator('input[type="password"]')).toHaveCount(0);
      await page.getByRole('checkbox').first().check();
      await expectNoHorizontalOverflow(page, `The new account, ${language}, 375`);
      await page.getByRole('button', { name: words.signup.submit }).click();
    });
    await step("The client's book opens, and nothing of their own was asked", async () => {
      await expect(page).toHaveURL(new RegExp(`/client-books/${w.client}`));
      await expect(page.getByRole('heading', { level: 1 })).toContainText('Studio');
      await expectNoHorizontalOverflow(page, `The client's book, ${language}, 375`);
    });
  });
}

test('On a phone, someone with an account accepts the setup page’s invitation once signed in with Barmajiyat', { tag: '@portal.accountant-invite.from-setup-page-existing' }, async ({ page, step }) => {
  const w = await invitedWorld();
  await w.h.store.barmajiyatIdentities.link({ uid: 'qa-sami', userId: w.person.id, proof: 'EMAIL', at: new Date(), audit: [] });
  await page.setViewportSize(PHONE);
  await step('Open the link of the invitation', async () => {
    await w.open(page, 'qa-sami', INVITED, w.link);
    await expect(page.getByRole('heading', { name: "Accept Rana Saleh's invite?" })).toBeVisible();
    await expectNoHorizontalOverflow(page, 'Accept, 375');
  });
  await step('Accept', async () => {
    await page.getByRole('button', { name: 'Accept' }).click();
    await expect(page).toHaveURL(new RegExp(`/client-books/${w.client}`));
    await expect(page.getByRole('heading', { level: 1 })).toContainText('Studio');
  });
  await step('Leave, and come back through Client books', async () => {
    await page.goto(new URL('/', page.url()).toString());
    await page.getByRole('link', { name: 'Client books' }).click();
    await expect(page).toHaveURL(/\/client-books$/);
    await expect(page.getByRole('link', { name: /Studio/ }).first()).toBeVisible();
    await expect(page.getByRole('button', { name: 'Add client' })).toHaveCount(0);
  });
});
