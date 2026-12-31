import fs from 'node:fs';
import { test, expect } from '../../support/qa';
import { address, chooseLanguage, grantCoverage, liveSession, liveState, qaBillingDetails, operatorAccount, signInThroughForm } from '../../support/selfService';

/**
 * MUT-9 (ADR-355) on a live API: the client statement CSV is built on the device from the real server's statement pages
 * (cursor, asked range, opening balance, totals), not the in-memory stub's. A business owner with a client who has an old
 * charge (before the period), two charges and a payment in it; the statement for "Last 3 months" must open at the old
 * charge's 800.00 and close at the balance the ledger card shows. (The route's own range and opening-balance rules are
 * also read at the API in malafat-money-api.spec.ts.)
 */

const PASSWORD = 'the statement owner passphrase';
const DAY = 86_400_000;
const daysAgo = (days: number) => new Date(Date.now() - days * DAY).toISOString().slice(0, 10);

test('On a live API a client’s statement for Last 3 months opens at the earlier balance and closes at the ledger card’s balance', { tag: '@portal-selfservice.statement.live-csv' }, async ({ page, step }) => {
  await page.setViewportSize({ width: 1280, height: 720 });
  const email = address('statement');
  const { id: userId } = await operatorAccount(email, 'en', PASSWORD);
  // Owned profiles write through the lapse gate (ADR-181): comp the person first, as a pilot would be.
  await grantCoverage(userId);
  const { origin } = liveState();
  const cookie = await liveSession(email, PASSWORD);
  const write = async (path: string, body: Record<string, unknown>, profileId?: string) => {
    const res = await fetch(`${origin}${path}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', origin, cookie, 'idempotency-key': `qa-statement-${Math.random().toString(36).slice(2, 12)}`, ...(profileId ? { 'x-mutaba3a-profile': profileId } : {}) },
      body: JSON.stringify(body),
    });
    expect(res.status, `${path} ${await res.clone().text()}`).toBe(201);
    return (await res.json()) as { id: string };
  };

  let profileId = '';
  let customerId = '';
  const old = daysAgo(400);
  const first = daysAgo(20);
  const paid = daysAgo(10);
  const last = daysAgo(5);

  await step('A business owner has a client with an old 800.00 charge, then 1,200.00 and 300.00 owed and 500.00 received in the last month', async () => {
    const business = `QA Statement ${Date.now().toString(36)}`;
    profileId = (await write('/v1/profiles', { name: business, type: 'BUSINESS', defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem', billingDetails: qaBillingDetails(business) })).id;
    customerId = (await write('/v1/customers', { name: 'Ramallah Bakery' }, profileId)).id;
    await write('/v1/income', { kind: 'owed', amount: '800.00', currency: 'ILS', occurredOn: old, customerId, title: 'Old order' }, profileId);
    await write('/v1/income', { kind: 'owed', amount: '1200.00', currency: 'ILS', occurredOn: first, customerId, title: 'Menu design' }, profileId);
    await write('/v1/income', { kind: 'received', amount: '500.00', currency: 'ILS', occurredOn: paid, customerId, method: 'BANK' }, profileId);
    await write('/v1/income', { kind: 'owed', amount: '300.00', currency: 'ILS', occurredOn: last, customerId, title: 'Business cards' }, profileId);
  });

  await step('Sign in and open the client; choose Last 3 months: the card shows the closing balance 1,800.00', async () => {
    await chooseLanguage(page, 'en');
    await signInThroughForm(page, email, PASSWORD, 'en');
    // Leaving before the session is set lands back on Sign in.
    await expect(page).not.toHaveURL(/sign-in/);
    await page.goto(`/p/${profileId}/clients/${customerId}`);
    await expect(page.getByTestId('ledger-card')).toBeVisible();
    await page.getByTestId('ledger-period').selectOption('quarter');
    await expect(page).toHaveURL(/period=quarter/);
    await expect(page.getByTestId('ledger-closing')).toContainText('1,800.00');
  });

  await step('Press Statement, then Download: the drawer names the client and the currency', async () => {
    await page.getByRole('button', { name: 'Statement', exact: true }).click();
    const drawer = page.getByRole('dialog', { name: 'Statement' });
    await expect(drawer).toContainText('Ramallah Bakery');
    await expect(drawer).toContainText('ILS');
  });

  await step('The file opens at the earlier 800.00, lists the three movements, and closes at 1,800.00 as the card does', async () => {
    // The statement drawer opens on the client's PDF (MUT-633); this flow reads the spreadsheet.
    // A forced check on a drawer still sliding in lands outside the viewport.
    await expect(page.getByRole('dialog', { name: 'Statement' })).toBeInViewport({ ratio: 0.99 });
    await page.getByRole('dialog', { name: 'Statement' }).getByRole('radio', { name: /^Spreadsheet/ }).check({ force: true });
    const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('dialog', { name: 'Statement' }).getByRole('button', { name: 'Download' }).click()]);
    expect(download.suggestedFilename()).toMatch(/^statement-Ramallah-Bakery-\d{4}-\d{2}-01_\d{4}-\d{2}-\d{2}\.csv$/);
    const bytes = fs.readFileSync((await download.path())!);
    expect([bytes[0], bytes[1], bytes[2]]).toEqual([0xef, 0xbb, 0xbf]);
    const text = new TextDecoder('utf-8', { ignoreBOM: true }).decode(bytes);
    expect(text).toContain('Statement,Ramallah Bakery\r\n');
    expect(text).toContain('Currency,ILS\r\n');
    expect(text).toContain('Opening balance,,,,,,,800.00\r\n');
    // oldest first, each line carrying the running balance the server computed; MUT-1206: accounting words
    expect(text).toMatch(new RegExp(`^${first},Accounts receivable,[^\\r\\n]*,1200\\.00,,2000\\.00\\r$`, 'm'));
    expect(text).toMatch(new RegExp(`^${paid},Cash receipts,[^\\r\\n]*,,500\\.00,1500\\.00\\r$`, 'm'));
    expect(text).toMatch(new RegExp(`^${last},Accounts receivable,[^\\r\\n]*,300\\.00,,1800\\.00\\r$`, 'm'));
    expect(text).not.toContain(`${old},`);
    expect(text).toContain('Total,,,,,1500.00,500.00,1800.00\r\n');
    await expect(page.getByText('Statement downloaded.')).toBeVisible();
  });
});
