import type { Page } from '@playwright/test';
import { test, expect } from '../../support/qa';
import { OFFICE_A } from '../../support/portal';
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

/** MUT-2540: the accountant's desk is a row of the profile switcher, not a corner of the page. */
const deskRow = (page: Page) => page.getByRole('dialog', { name: 'Switch' }).locator('[data-profile-row]').filter({ hasText: 'Accounting office' }).or(page.getByRole('dialog', { name: 'Switch' }).getByRole('button', { name: /Client books/ }));
const openSwitcher = async (page: Page) => {
  await page.locator('#hp-profile-chip').click();
  await expect(page.getByRole('dialog', { name: 'Switch' }).locator('[data-profile-row]').first()).toBeVisible();
};
const offer = async (page: Page, shown: boolean) => {
  await expect(page.getByRole('button', { name: 'Subscribe' })).toHaveCount(shown ? 1 : 0);
  await expect(page.getByText(PLAN_PRICE)).toHaveCount(shown ? 1 : 0);
};

test('A client-book grant without the accountant role sees no Client books corner', { tag: '@portal.account-roles.grant-without-role' }, async ({ page, step }) => {
  // a business owner who was once given a client book: a grant, never the operator's flag
  const api = new ClientBooksApi({ roles: { business: true, accountant: false }, freeBooksUsed: true, clients: [RANA, LINA] });

  await step('Open Home: the sections are there and the switcher has no Client books', async () => {
    await api.open(page, HOME);
    await expect(page.getByRole('navigation', { name: 'Sections' })).toBeVisible();
    await openSwitcher(page);
    await expect(deskRow(page)).toHaveCount(0);
  });
});

test('An operator-approved accountant sees the Client books corner and the Accountant plan offer', { tag: '@portal.account-roles.accountant-sees-both' }, async ({ page, step }) => {
  // ADR-811: this flow exists only with payments open; it is not part of a release that keeps them closed.
  const api = new ClientBooksApi({ paymentsClosed: false, roles: { business: false, accountant: true }, freeBooksUsed: true, clients: [RANA, LINA] });

  await step('Open Home: the switcher has Client books, and it opens the desk', async () => {
    await api.open(page, HOME);
    await openSwitcher(page);
    await deskRow(page).click();
    await expect(page).toHaveURL(/\/client-books$/);
    await expect(page.getByRole('table', { name: 'Client books' })).toBeVisible();
  });

  await step('Open an accountant invite with the free client books used: the plan, its price and Subscribe are offered', async () => {
    await openInvite(page, new ClientBooksApi({ paymentsClosed: false, roles: { business: false, accountant: true }, freeBooksUsed: true, clients: [] }));
    await offer(page, true);
    await expect(page.getByLabel('Country')).toBeVisible();
  });
});

test('Clearing the approval removes the Client books corner, and leaves the client books themselves', { tag: '@portal.account-roles.approval-cleared' }, async ({ page, step }) => {
  const api = new ClientBooksApi({ freeBooksUsed: true, clients: [LINA] });

  await step('With the approval: the switcher has Client books', async () => {
    await api.open(page, HOME);
    await openSwitcher(page);
    await expect(deskRow(page)).toBeVisible();
  });

  await step('The operator clears the approval (the grants stay)', async () => {
    api.roles.accountant = false;
  });

  await step('The switcher has no Client books any more, though the person still holds the client book', async () => {
    await page.goto(HOME);
    await expect(page.getByRole('navigation', { name: 'Sections' })).toBeVisible();
    await openSwitcher(page);
    await expect(deskRow(page)).toHaveCount(0);
    expect(api.clients.some((c) => c.profileId === LINA.profileId)).toBe(true);
  });
});
