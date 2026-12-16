import type { BrowserContext, Page } from '@playwright/test';
import { test, expect } from '../../support/qa';
import { MODE_KEY, PORTAL_LANGUAGE_KEY } from '../../support/portal';

/**
 * MUT-291: records carried from the old address to the new address, across two real browser origins
 * (qa/support/carry-over.mjs): the portal as the old address and the portal as the new one. Every /v1 request is
 * answered here as the API answers nobody signed in (401), so both portals run signed out on the real local backend;
 * the carry-over itself is real end to end: the pop-up, the messages, the summary, Restore.
 */

const OLD_ADDRESS = 'http://127.0.0.1:5187';
const NEW_ADDRESS = 'http://127.0.0.1:5188';

/**
 * Nobody signed in, everywhere, in English. MUT-513: a 401 alone no longer chooses this device, so the addresses in
 * `chosen` have already chosen it (MODE_KEY, set only if absent); an address left out starts undecided, as a real first
 * visit does, and only saving the carried records there chooses it.
 */
async function signedOutInEnglish(context: BrowserContext, chosen: string[] = [OLD_ADDRESS, NEW_ADDRESS]) {
  await context.route('**/v1/**', (route) => route.fulfill({ status: 401, contentType: 'application/json', body: JSON.stringify({ error: { code: 'UNAUTHENTICATED', message: 'Sign in' } }) }));
  await context.addInitScript(
    ({ languageKey, modeKey, origins }) => {
      localStorage.setItem(languageKey, 'en');
      if (origins.includes(location.origin) && localStorage.getItem(modeKey) === null) localStorage.setItem(modeKey, 'local');
    },
    { languageKey: PORTAL_LANGUAGE_KEY, modeKey: MODE_KEY, origins: chosen },
  );
}

/** Signed out on the old address, money received is added; returns the Paid page's path. */
async function oldAddressWithPayment(page: Page, amount: string): Promise<string> {
  await page.goto(`${OLD_ADDRESS}/`);
  await page.getByRole('navigation', { name: 'Sections' }).getByRole('link', { name: 'Income', exact: true }).click();
  await page.getByRole('tablist', { name: 'Income sections' }).getByRole('tab', { name: 'Received' }).click();
  await page.getByRole('button', { name: '+ Add income' }).first().click();
  const drawer = page.getByRole('dialog', { name: 'New income' });
  await drawer.getByRole('radio', { name: 'Received' }).click();
  await drawer.getByLabel('Amount').fill(amount);
  await drawer.getByRole('button', { name: 'Save income' }).click();
  await expect(drawer).toBeHidden();
  // MUT-1413: Income is one page; Received is its `?view=received`, so the link keeps its query
  const here = new URL(page.url());
  return here.pathname + here.search;
}

test('Carrying into a device that already has records warns, offers a download first, and replaces only on a second confirm', { tag: '@carry-over.carry.replace-existing' }, async ({ page, step }) => {
  await signedOutInEnglish(page.context());

  await step('Have records on the new address already', async () => {
    await page.goto(`${NEW_ADDRESS}/`);
    await page.getByRole('navigation', { name: 'Sections' }).getByRole('link', { name: 'Income', exact: true }).click();
    await page.getByRole('tablist', { name: 'Income sections' }).getByRole('tab', { name: 'Received' }).click();
    await page.getByRole('button', { name: '+ Add income' }).first().click();
    const drawer = page.getByRole('dialog', { name: 'New income' });
    await drawer.getByRole('radio', { name: 'Received' }).click();
    await drawer.getByLabel('Amount').fill('99.00');
    await drawer.getByRole('button', { name: 'Save income' }).click();
    await expect(drawer).toBeHidden();
  });

  await step('Have records on the old address, and open its carry-over page', async () => {
    await oldAddressWithPayment(page, '321.00');
    await page.goto(`${OLD_ADDRESS}/carry-over`);
    await expect(page.getByRole('heading', { name: 'Your records are moving' })).toBeVisible();
  });

  let receiver!: Page;
  await step('Choose Carry my records over', async () => {
    const popup = page.waitForEvent('popup');
    await page.getByRole('button', { name: 'Carry my records over' }).click();
    receiver = await popup;
    await expect(receiver.getByRole('heading', { name: 'Your records from the old address' })).toBeVisible();
  });

  await step('The summary warns how many records this device already has', async () => {
    await expect(receiver.getByTestId('carry-over-existing')).toContainText('This device already has 1 record.');
  });

  await step('Download what\'s here first', async () => {
    const download = receiver.waitForEvent('download');
    await receiver.getByRole('button', { name: "Download what's here first" }).click();
    expect((await download).suggestedFilename()).toMatch(/^mtb3a-records-\d{4}-\d{2}-\d{2}\.zip$/);
  });

  await step('Replace: it asks once more, then replaces', async () => {
    await receiver.getByRole('button', { name: 'Replace with the carried records' }).click();
    await expect(receiver.getByTestId('carry-over-replace-confirm')).toBeVisible();
    // A person reads the question first; a click this soon after the first is a double-click and doesn't count (D3).
    await receiver.waitForTimeout(700);
    await receiver.getByRole('button', { name: 'Yes, replace everything' }).click();
    await expect(receiver.getByRole('heading', { name: 'Your records are here.' })).toBeVisible();
  });

  await step('The device now holds the carried records, not the earlier payment', async () => {
    await receiver.getByRole('button', { name: 'Open MTB3A' }).click();
    await expect(receiver.getByRole('navigation', { name: 'Sections' })).toBeVisible();
    await receiver.getByRole('navigation', { name: 'Sections' }).getByRole('link', { name: 'Income', exact: true }).click();
    await receiver.getByRole('tablist', { name: 'Income sections' }).getByRole('tab', { name: 'Received' }).click();
    await expect(receiver.getByRole('table', { name: 'Money in' })).toContainText('321.00');
    await expect(receiver.getByText('99.00')).toHaveCount(0);
  });
});

test('The old address\'s signed-out records go to the new address, and the old link\'s page opens there', { tag: '@carry-over.carry.portal-host' }, async ({ page, step }) => {
  // The new address has never been opened in this browser: undecided until the save chooses this device (MUT-513)
  await signedOutInEnglish(page.context(), [OLD_ADDRESS]);

  let paymentsPath = '';
  await step('Signed out on the old address, add money received', async () => {
    paymentsPath = await oldAddressWithPayment(page, '321.00');
  });

  await step('Open an old link that goes through the carry-over page: it offers the move', async () => {
    await page.goto(`${OLD_ADDRESS}/carry-over?next=${encodeURIComponent(paymentsPath)}`);
    await expect(page.getByRole('heading', { name: 'Your records are moving' })).toBeVisible();
  });

  let receiver!: Page;
  await step('Choose Carry my records over', async () => {
    const popup = page.waitForEvent('popup');
    await page.getByRole('button', { name: 'Carry my records over' }).click();
    receiver = await popup;
    await expect(receiver.getByRole('heading', { name: 'Your records from the old address' })).toBeVisible();
    await expect(receiver.getByTestId('carry-over-totals').locator('tr[data-currency="ILS"] td[data-field="paid"]')).toContainText('321.00');
  });

  await step('Save on the new address: the old link\'s page opens there, with the money received', async () => {
    await receiver.getByRole('button', { name: 'Save on this device' }).click();
    await expect(receiver.getByRole('heading', { name: 'Your records are here.' })).toBeVisible();
    expect(await receiver.evaluate((key) => localStorage.getItem(key), MODE_KEY)).toBe('local');
    await page.bringToFront();
    await page.waitForURL(`${NEW_ADDRESS}${paymentsPath}`);
    await expect(page.getByRole('table', { name: 'Money in' })).toContainText('321.00');
  });
});
