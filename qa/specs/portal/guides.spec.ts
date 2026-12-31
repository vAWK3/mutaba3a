import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Page } from '@playwright/test';
import { test, expect } from '../../support/qa';
import { attachScreenshot } from '../../support/brand';
import { OFFICE_A, OFFICE_B, office } from '../../support/portal';
import { FakeApi, expense, type StubGrant } from '../../support/portalApi';

/**
 * MUT-674 and MUT-679: the Tax Authority guide opens in a drawer over the page from the button beside Connect on the
 * invoicing setup's step 5 (and from the allocation panel on the issue screen), and closing it leaves the page as it
 * was. Arabic first, then English. MUT-785 and MUT-786 add the invoice guide (the empty Issued list, the setup's ready
 * block) and the accountant guide (the Sharing page), and MUT-679's ended-connection entry.
 */

// MUT-1657: Invoicing and Sharing are sections of the profile's settings page (the old /you/… addresses redirect to them).
const SETUP = `/p/${OFFICE_A}/profiles/${OFFICE_A}/invoicing`;
const region5 = (page: Page) => page.getByTestId('letterhead').getByRole('button', { name: /^(Step 5:|الخطوة 5)/ });

test('The Tax Authority guide opens from Connect, reads in Arabic then English, and closing it leaves the page as it was', { tag: '@portal.guides.guide-open-read-close' }, async ({ page, step }) => {
  const api = new FakeApi({ profiles: [office(OFFICE_A, 'Nour Studio')], invoicing: 'ready', taxAuthority: { plan: 'solo' } });
  const taStep = page.getByTestId('tax-authority-step');

  await step('Open Invoicing in Arabic and choose step 5, the Tax Authority', async () => {
    await api.open(page, SETUP, 'ar');
    await region5(page).click();
    await expect(taStep.getByTestId('tax-authority-connect')).toBeVisible();
  });

  await step('Press the guide button beside Connect', async () => {
    await taStep.getByRole('button', { name: 'كيف أربط؟' }).click();
    await expect(page.getByRole('dialog', { name: 'الربط بسلطة الضرائب' })).toBeVisible();
    expect(new URL(page.url()).searchParams.get('guide')).toBe('tax-authority');
  });

  await step('Read it in Arabic, right to left', async () => {
    const dialog = page.getByRole('dialog', { name: 'الربط بسلطة الضرائب' });
    await expect(dialog.getByRole('listitem')).toHaveCount(4);
    await expect(dialog.getByRole('note')).toBeVisible();
    await expect(dialog.getByText('إن انتهى الربط')).toBeVisible();
    await expect(dialog.getByRole('link', { name: /صفحة سلطة الضرائب/ })).toHaveAttribute('href', /gov\.il/);
    expect(await page.evaluate(() => document.documentElement.dir)).toBe('rtl');
    await expect(dialog.locator('[data-scene="guide-tax-1"]')).toHaveAttribute('data-scene-art', 'guide-tax-1-rtl');
    await attachScreenshot(page, 'ar-portal-guide-tax');
  });

  await step('Close it with the cross: step 5 is as it was', async () => {
    await page.getByRole('dialog', { name: 'الربط بسلطة الضرائب' }).getByRole('button', { name: 'إغلاق' }).click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    expect(new URL(page.url()).searchParams.get('guide')).toBeNull();
    await expect(taStep.getByTestId('tax-authority-connect')).toBeVisible();
  });

  await step('Press the button again and Escape: the guide closes and focus is back on the button', async () => {
    const button = taStep.getByRole('button', { name: 'كيف أربط؟' });
    await button.click();
    await expect(page.getByRole('dialog', { name: 'الربط بسلطة الضرائب' })).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(button).toBeFocused();
  });

  await step('Open it in English from the same button and read it', async () => {
    await api.open(page, SETUP, 'en');
    await region5(page).click();
    await taStep.getByRole('button', { name: 'How to connect' }).click();
    const dialog = page.getByRole('dialog', { name: 'Connect to the Tax Authority' });
    await expect(dialog).toBeVisible();
    await expect(dialog.getByRole('listitem')).toHaveCount(4);
    await expect(dialog.getByText('Approve MTB3A\'s access.')).toBeVisible();
    await expect(dialog.getByText('Reconnect every 90 days.')).toBeVisible();
    await attachScreenshot(page, 'en-portal-guide-tax');
  });

  await step('Press Done: the guide closes and step 5 is as it was', async () => {
    await page.getByRole('dialog').getByRole('button', { name: 'Done' }).click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(taStep.getByTestId('tax-authority-connect')).toBeVisible();
  });
});

test('The guide opens over the issue drawer from the allocation panel, and closing it returns to the invoice as it was', { tag: '@portal.guides.guide-over-issue-drawer' }, async ({ page, step }) => {
  // MUT-1642: the guide is offered only where a connection exists on the server (here: on, this profile not connected).
  const api = new FakeApi({ profiles: [office(OFFICE_A, 'Nour Studio')], clients: 1, invoicing: 'ready', taxAuthority: { plan: 'solo' } });
  const issue = page.getByRole('dialog', { name: 'Issue a document' });
  const panel = issue.getByTestId('issue-allocation');

  await step('Open Issue a document, choose Client 1 and a line of 6,000, and type the allocation number', async () => {
    await api.open(page, `/p/${OFFICE_A}/documents/issued`);
    await page.getByTestId('issue-open').click();
    await issue.getByLabel('Client').fill('Client 1');
    await page.getByRole('listbox').getByRole('option', { name: /Client 1/ }).click();
    await issue.getByLabel('Description').fill('Annual retainer');
    await issue.getByRole('textbox', { name: 'Price', exact: true }).fill('6000');
    await expect(panel).toBeVisible();
    await issue.getByLabel('Allocation number (9 digits)').fill('123456789');
  });

  await step('Press How to connect in the panel: the guide opens over the invoice', async () => {
    await panel.getByRole('button', { name: 'How to connect' }).click();
    await expect(page.getByRole('dialog', { name: 'Connect to the Tax Authority' })).toBeVisible();
    await expect(issue).toBeVisible();
    await attachScreenshot(page, 'en-portal-guide-over-issue');
  });

  await step('Close the guide: the invoice is as it was, with the number still typed', async () => {
    await page.getByRole('dialog', { name: 'Connect to the Tax Authority' }).getByRole('button', { name: 'Close' }).click();
    await expect(page.getByRole('dialog', { name: 'Connect to the Tax Authority' })).toHaveCount(0);
    await expect(issue).toBeVisible();
    await expect(issue.getByLabel('Allocation number (9 digits)')).toHaveValue('123456789');
    await expect(issue.getByLabel('Description')).toHaveValue('Annual retainer');
  });
});

// MUT-2595 (Basel, 2026-12-27): the empty Income list has no How to issue; the ready setup keeps the guide.
test('The invoice guide opens from the ready invoicing setup, in Arabic then English', { tag: '@portal.guides.invoice-from-issued-and-setup' }, async ({ page, step }) => {
  const api = new FakeApi({ profiles: [office(OFFICE_A, 'Nour Studio')], invoicing: 'ready' });

  await step('Open the ready invoicing setup in Arabic', async () => {
    await api.open(page, SETUP, 'ar');
    await expect(page.getByTestId('setup-ready')).toBeVisible();
  });

  await step('Press the guide button and read it in Arabic, right to left', async () => {
    await page.getByTestId('setup-ready').getByRole('button', { name: 'كيف أصدر؟' }).click();
    const dialog = page.getByRole('dialog', { name: 'إصدار أول فاتورة' });
    await expect(dialog).toBeVisible();
    await expect(dialog.getByRole('listitem')).toHaveCount(4);
    await expect(dialog.getByRole('note')).toBeVisible();
    await expect(dialog.locator('[data-scene="guide-invoice-1"]')).toHaveAttribute('data-scene-art', 'guide-invoice-1-rtl');
    await expect(dialog.locator('[data-scene="guide-invoice-2"]')).toHaveAttribute('data-scene-art', 'guide-invoice-2');
    expect(await page.evaluate(() => document.documentElement.dir)).toBe('rtl');
    await attachScreenshot(page, 'ar-portal-guide-invoice');
  });

  await step('Close it with the cross: the setup is as it was', async () => {
    await page.getByRole('dialog', { name: 'إصدار أول فاتورة' }).getByRole('button', { name: 'إغلاق' }).click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(page.getByTestId('setup-ready')).toBeVisible();
  });

  await step('Open the ready invoicing setup in English and press the guide button there', async () => {
    await api.open(page, SETUP, 'en');
    await page.getByTestId('setup-ready').getByRole('button', { name: 'How to issue' }).click();
    const dialog = page.getByRole('dialog', { name: 'Issue your first invoice' });
    await expect(dialog).toBeVisible();
    await expect(dialog.getByText('Issue your first document from MTB3A.')).toBeVisible();
    await expect(dialog.getByText('Press Issue a document.')).toBeVisible();
    await attachScreenshot(page, 'en-portal-guide-invoice');
  });

  await step('Press Done: the setup is as it was', async () => {
    await page.getByRole('dialog').getByRole('button', { name: 'Done' }).click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(page.getByTestId('setup-ready')).toBeVisible();
  });
});

const SAMI: StubGrant = { id: 'a1000001-0000-4000-8000-000000000000', email: 'sami@khoury-cpa.com', name: 'Sami Khoury', status: 'active', invitedAt: new Date(Date.now() - 26 * 86_400_000).toISOString(), expiresAt: new Date(Date.now() - 12 * 86_400_000).toISOString(), acceptedAt: new Date(Date.now() - 25 * 86_400_000).toISOString(), lastViewedAt: new Date(Date.now() - 2 * 86_400_000).toISOString() };
const SHARING = `/p/${OFFICE_B}/profiles/${OFFICE_B}/accountant`;

test('The accountant guide opens from the Sharing page, in Arabic then English', { tag: '@portal.guides.accountant-from-sharing' }, async ({ page, step }) => {
  const nobody = new FakeApi({ profiles: [office(OFFICE_A, 'Nour Personal'), office(OFFICE_B, 'Studio')], accountants: { [OFFICE_B]: [] } });

  await step('Open Sharing in Arabic on a profile shared with nobody', async () => {
    await nobody.open(page, SHARING, 'ar');
    await expect(page.getByRole('heading', { level: 2, name: 'لم تشارك هذا الملف بعد' })).toBeVisible();
  });

  await step('Press the guide button and read it in Arabic, in the page\'s own words about what an accountant sees', async () => {
    await page.getByRole('main').getByRole('button', { name: 'كيف أدعو؟' }).click();
    const dialog = page.getByRole('dialog', { name: 'دعوة المحاسب' });
    await expect(dialog).toBeVisible();
    await expect(dialog.getByRole('listitem')).toHaveCount(3);
    await expect(dialog.getByText('يرى المصاريف والدخل والإيصالات في هذا الملف.')).toBeVisible();
    await expect(dialog.locator('[data-scene="guide-accountant-1"]')).toHaveAttribute('data-scene-art', 'guide-accountant-1-rtl');
    expect(await page.evaluate(() => document.documentElement.dir)).toBe('rtl');
    await attachScreenshot(page, 'ar-portal-guide-accountant');
  });

  await step('Close it with the cross: the empty Sharing page is as it was', async () => {
    await page.getByRole('dialog', { name: 'دعوة المحاسب' }).getByRole('button', { name: 'إغلاق' }).click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(page.getByRole('heading', { level: 2, name: 'لم تشارك هذا الملف بعد' })).toBeVisible();
  });

  await step('Open Sharing in English with an accountant and press the guide button in the Accountants column', async () => {
    const shared = new FakeApi({ profiles: [office(OFFICE_A, 'Nour Personal'), office(OFFICE_B, 'Studio')], accountants: { [OFFICE_B]: [SAMI] } });
    await shared.open(page, SHARING, 'en');
    await page.getByRole('main').getByRole('button', { name: 'How to invite' }).click();
    const dialog = page.getByRole('dialog', { name: 'Invite your accountant' });
    await expect(dialog).toBeVisible();
    await expect(dialog.getByText("They see this profile's expenses, income and receipts.")).toBeVisible();
    await expect(dialog.getByText('The invite lasts 14 days. If it expires, invite again.')).toBeVisible();
    await attachScreenshot(page, 'en-portal-guide-accountant');
  });

  await step('Press Done: the Sharing page is as it was', async () => {
    await page.getByRole('dialog').getByRole('button', { name: 'Done' }).click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(page.getByText('Sami Khoury')).toBeVisible();
  });
});

test('The Tax Authority guide opens beside Connect again when the connection has ended', { tag: '@portal.guides.tax-guide-ended-state' }, async ({ page, step }) => {
  const api = new FakeApi({ profiles: [office(OFFICE_A, 'Nour Studio')], invoicing: 'ready', taxAuthority: { plan: 'solo', ended: true } });
  const taStep = page.getByTestId('tax-authority-step');

  await step('Open Invoicing and choose step 5 with a connection that has ended', async () => {
    await api.open(page, SETUP, 'en');
    await region5(page).click();
    await expect(taStep.getByText('The connection to the Tax Authority has ended.')).toBeVisible();
    await expect(taStep.getByTestId('tax-authority-connect')).toBeVisible();
  });

  await step('Press How to connect beside Connect: the guide opens, and closing it leaves step 5 as it was', async () => {
    await taStep.getByRole('button', { name: 'How to connect' }).click();
    const dialog = page.getByRole('dialog', { name: 'Connect to the Tax Authority' });
    await expect(dialog).toBeVisible();
    await expect(dialog.getByText('Reconnect every 90 days.')).toBeVisible();
    await dialog.getByRole('button', { name: 'Close' }).click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(taStep.getByText('The connection to the Tax Authority has ended.')).toBeVisible();
  });
});

/**
 * MUT-611 (ADR-384): Home's one feature prompt. The server decides (5 expenses without a receipt this period, the Tips
 * switch, the 14-day gap); the stub offers it while 5 seeded expenses stand without a receipt. No scan guide exists yet,
 * so the banner shows without Show me how.
 */
test('Home offers the scan tip once: one line, Not now and Fewer like this, gone for good after it', { tag: '@portal.guides.prompt-scan-banner' }, async ({ page, step }) => {
  const expenses = [1, 2, 3, 4, 5].map((n) => expense(n, { amount: `${n * 10}.00`, occurredOn: '2026-11-01' }));
  const api = new FakeApi({ profiles: [office(OFFICE_A, 'Nour Studio')], expenses, featurePrompt: { guideId: null }, moments: true });
  const banner = (name: string) => page.getByRole('region', { name });

  await step('Open Home in Arabic with five expenses that have no receipt', async () => {
    await api.open(page, `/p/${OFFICE_A}`, 'ar');
    await expect(banner('احفظ الإيصال مع المصروف')).toBeVisible();
  });

  await step('Read the banner: one line, Not now, Fewer like this, and no Show me how without a guide', async () => {
    const region = banner('احفظ الإيصال مع المصروف');
    await expect(region.getByRole('button', { name: 'ليس الآن' })).toBeVisible();
    await expect(region.getByRole('button')).toHaveCount(2);
    await expect(region.locator('.hp-tip-fewer')).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.dir)).toBe('rtl');
    await attachScreenshot(page, 'ar-portal-prompt-scan-banner');
  });

  await step('Press Not now: the banner goes', async () => {
    await banner('احفظ الإيصال مع المصروف').getByRole('button', { name: 'ليس الآن' }).click();
    await expect(banner('احفظ الإيصال مع المصروف')).toHaveCount(0);
  });

  await step('Open Home again in English: it does not come back', async () => {
    await api.open(page, `/p/${OFFICE_A}`, 'en');
    await expect(page.getByRole('heading', { level: 1, name: 'Home' })).toBeVisible();
    await expect(banner('Keep the receipt with the expense')).toHaveCount(0);
  });
});

/**
 * MUT-672: the ten guides promoted from the drafts that have `portal` among their surfaces open by `?guide=<id>` over
 * Home, like the first three. One check for all of them, read from their files, so a guide added later joins it.
 */
const GUIDES = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../src/content/guides');
const guideFile = (id: string) => JSON.parse(fs.readFileSync(path.join(GUIDES, `${id}.json`), 'utf8'));
const LIVE_BEFORE = ['tax-authority', 'issue-first-invoice', 'accountant-access'];
const NEUTRAL = ['guide-signup-hero', 'guide-signup-1', 'guide-owed-2', 'guide-elsewhere-2', 'guide-reports-2'];

test('Every promoted guide opens in its drawer by its link, reads in Arabic then English, and Done closes it', { tag: '@portal.guides.promoted-guides-open' }, async ({ page, step }) => {
  const ids = fs
    .readdirSync(GUIDES)
    .filter((name) => name.endsWith('.json'))
    .map((name) => name.replace(/\.json$/, ''))
    .filter((id) => !LIVE_BEFORE.includes(id) && guideFile(id).surfaces.includes('portal'));
  // MUT-1523, MUT-1524, MUT-1455 promoted three more
  expect(ids).toHaveLength(13);
  const api = new FakeApi({ profiles: [office(OFFICE_A, 'Nour Studio')] });

  for (const id of ids) {
    const guide = guideFile(id);
    await step(`Open ${id} in Arabic, then in English, and press Done`, async () => {
      await api.open(page, `/p/${OFFICE_A}?guide=${id}`, 'ar');
      const ar = page.getByRole('dialog', { name: guide.title.ar });
      await expect(ar).toBeVisible();
      await expect(ar.getByRole('listitem')).toHaveCount(guide.steps.length);
      const first = guide.steps[0].scene as string;
      await expect(ar.locator(`[data-scene="${first}"]`)).toHaveAttribute('data-scene-art', NEUTRAL.includes(first) ? first : `${first}-rtl`);
      await attachScreenshot(page, `ar-portal-guide-${id}`);
      await api.open(page, `/p/${OFFICE_A}?guide=${id}`, 'en');
      const en = page.getByRole('dialog', { name: guide.title.en });
      await expect(en).toBeVisible();
      await expect(en.getByRole('listitem')).toHaveCount(guide.steps.length);
      await en.getByRole('button', { name: 'Done' }).click();
      await expect(page.getByRole('dialog')).toHaveCount(0);
      expect(new URL(page.url()).searchParams.get('guide')).toBeNull();
    });
  }
});
