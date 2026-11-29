import type { Page } from '@playwright/test';
import { test, expect } from '../../support/qa';
import { OFFICE_A } from '../../support/portal';
import { openYou } from '../../support/you';
import { ClientBooksApi, INVITE_TOKEN, LINA, RANA } from '../../support/clientBooksApi';

/**
 * MUT-787 (ADR-363): the account's roles on /v1/me. A client-book grant is a relationship; the accountant role is the
 * operator's flag. Without it the portal shows no Client books corner and no Accountant plan offer, with it both show,
 * and clearing it takes both away. The in-memory API (qa/support/clientBooksApi.ts) sends `user.roles` as the server does.
 * The server half (the operator's approval writes the role) is portal-selfservice's operator.accountant-role.
 */

const HOME = `/p/${OFFICE_A}`;
const PLAN_PRICE = /₪99\.00 \/ \$29\.00 a month/;

async function openInvite(page: Page, api: ClientBooksApi) {
  await page.goto('about:blank');
  await api.open(page, `/accountant-invite#${INVITE_TOKEN}`);
  await expect(page.getByRole('heading', { name: 'Your free client books are used' })).toBeVisible();
}

const corner = (page: Page) => page.getByRole('link', { name: 'Client books' });
const offer = async (page: Page, shown: boolean) => {
  await expect(page.getByRole('button', { name: 'Subscribe' })).toHaveCount(shown ? 1 : 0);
  await expect(page.getByText(PLAN_PRICE)).toHaveCount(shown ? 1 : 0);
};

test('A client-book grant without the accountant role sees no Client books corner and no Accountant plan offer', { tag: '@portal.account-roles.grant-without-role' }, async ({ page, step }) => {
  // a business owner who was once given a client book: a grant, never the operator's flag
  const api = new ClientBooksApi({ roles: { business: true, accountant: false }, freeBooksUsed: true, clients: [RANA, LINA] });

  await step('Open Home: the sections are there and the Client books corner is not', async () => {
    await api.open(page, HOME);
    await expect(page.getByRole('navigation', { name: 'Sections' })).toBeVisible();
    await expect(corner(page)).toHaveCount(0);
  });

  await step('Open an accountant invite with the free client books used: no price, no Subscribe, no country to pick', async () => {
    await openInvite(page, new ClientBooksApi({ roles: { business: true, accountant: false }, freeBooksUsed: true, clients: [] }));
    await offer(page, false);
    await expect(page.getByLabel('Country')).toHaveCount(0);
    await expect(page.getByRole('link', { name: 'Not now' })).toBeVisible();
  });
});

test('An operator-approved accountant sees the Client books corner and the Accountant plan offer', { tag: '@portal.account-roles.accountant-sees-both' }, async ({ page, step }) => {
  const api = new ClientBooksApi({ roles: { business: false, accountant: true }, freeBooksUsed: true, clients: [RANA, LINA] });

  await step('Open Home: the Client books corner is there and opens the desk', async () => {
    await api.open(page, HOME);
    await expect(corner(page)).toBeVisible();
    await corner(page).click();
    await expect(page).toHaveURL(/\/client-books$/);
    await expect(page.getByRole('table', { name: 'Client books' })).toBeVisible();
  });

  await step('Open an accountant invite with the free client books used: the plan, its price and Subscribe are offered', async () => {
    await openInvite(page, new ClientBooksApi({ roles: { business: false, accountant: true }, freeBooksUsed: true, clients: [] }));
    await offer(page, true);
    await expect(page.getByLabel('Country')).toBeVisible();
  });
});

test('Clearing the approval removes the corner and the plan offer, and leaves the client books themselves', { tag: '@portal.account-roles.approval-cleared' }, async ({ page, step }) => {
  const api = new ClientBooksApi({ freeBooksUsed: true, clients: [LINA] });

  await step('With the approval: the corner is on Home and the invite offers the plan', async () => {
    await api.open(page, HOME);
    await expect(corner(page)).toBeVisible();
    await openInvite(page, api);
    await offer(page, true);
  });

  await step('The operator clears the approval (the grants stay): the invite, opened again, has no offer', async () => {
    api.roles.accountant = false;
    // the invite's token leaves the address on arrival, so a reload would lose it: open the link again
    await openInvite(page, api);
    await offer(page, false);
  });

  await step('Home has no Client books corner any more, though the person still holds the client book', async () => {
    await page.goto(HOME);
    await expect(page.getByRole('navigation', { name: 'Sections' })).toBeVisible();
    await expect(corner(page)).toHaveCount(0);
    expect(api.clients.some((c) => c.profileId === LINA.profileId)).toBe(true);
  });
});

test('The person turns their business role on and off under You › Account; the accountant role is untouched', { tag: '@portal.account-roles.business-switch' }, async ({ page, step }) => {
  const api = new ClientBooksApi({ roles: { business: false, accountant: true }, clients: [LINA] });
  const businessSwitch = () => page.getByRole('switch', { name: 'A business' });

  await step('Open You › Account: the business switch is off', async () => {
    await api.open(page, HOME);
    await openYou(page, 'account');
    await expect(businessSwitch()).toHaveAttribute('aria-checked', 'false');
  });

  await step('Turn it on: the switch is on and the server now says business, still an accountant', async () => {
    await businessSwitch().click();
    await expect(businessSwitch()).toHaveAttribute('aria-checked', 'true');
    expect(api.roles).toEqual({ business: true, accountant: true });
  });

  await step('Turn it off again: off, and the accountant role and the Client books corner are still there', async () => {
    await businessSwitch().click();
    await expect(businessSwitch()).toHaveAttribute('aria-checked', 'false');
    expect(api.roles).toEqual({ business: false, accountant: true });
    await page.goto(HOME);
    await expect(corner(page)).toBeVisible();
  });
});
