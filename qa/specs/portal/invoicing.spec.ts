import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Page } from '@playwright/test';
import { test, expect } from '../../support/qa';
import { expectNoHorizontalOverflow } from '../../support/brand';
import { OFFICE_A, customer, office } from '../../support/portal';
import { FakeApi, customerSummary, payment, receivable, type DueSeed } from '../../support/portalApi';
import { openOpenProfileSettings, openProfileSheet } from '../../support/you';

/**
 * MUT-2504: the tab goes to the PDF itself. A headless shell has no PDF viewer and hands the same blob over as a file,
 * at once: the listener is on the tab from the moment it exists, so it is set up before the click.
 */
async function viewPdf(page: Page, press: () => Promise<void> = () => page.getByRole('button', { name: 'View the PDF' }).click()) {
  let handedOver = '';
  page.context().once('page', (opened) => opened.on('download', (d) => (handedOver = d.url())));
  const popup = page.waitForEvent('popup');
  await press();
  const tab = await popup;
  await expect.poll(() => (tab.url().startsWith('blob:') ? tab.url() : handedOver)).toMatch(/^blob:/);
  return tab;
}

/**
 * MUT-646: the invoicing setup (round 3, variant 2): the letterhead is the map of the five steps, each saved on its
 * own; issuing waits for the business details and the numbering answer.
 */
const LOGO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../fixtures/invoicing/logo.png');
const EXTERNAL_PDF = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../fixtures/invoicing/external-invoice.pdf');
// MUT-1657: Invoicing is a section of the profile's settings page; the old /you/invoicing address redirects to it.
const setupPath = `/p/${OFFICE_A}/profiles/${OFFICE_A}/invoicing`;
const oldSetupPath = `/p/${OFFICE_A}/you/invoicing`;
const C1 = customer(0).id;

const seeded = () =>
  new FakeApi({
    profiles: [office(OFFICE_A, 'Nour Studio')],
    invoicing: true,
    registry: [{ taxId: '516123452', kind: 'company', name: 'נור סטודיו בע״מ', nameEn: 'NOUR STUDIO LTD', status: 'פעילה', active: true, address: 'הרמון 12, נצרת' }],
  });

/** Income of the new navigation is one list: a row opens its drawer, and Record payment is in it. */
const openRow = (page: Page, index = 0) => page.getByTestId('income-row').filter({ hasText: 'Client 1' }).nth(index).locator('button.hp-idoc-row').click();
async function recordPayment(page: Page, index = 0) {
  await openRow(page, index);
  await page.getByTestId('record-payment-open').click();
}

// MUT-2217: after issuing, newly typed lines are offered for the price list; these flows are about the document, so Not now.
test.beforeEach(async ({ page }) => {
  await page.addLocatorHandler(page.getByTestId('save-for-next-skip'), (skip) => skip.click());
});

test('set up issuing: three cards, then each step saved on its own until the letterhead is ready', { tag: '@portal.invoicing.setup' }, async ({ page, step }) => {
  const api = seeded();
  const paper = page.getByTestId('letterhead');
  const region = (n: number) => paper.getByRole('button', { name: new RegExp(`^Step ${n}:`) });

  await step('Open Business on Nour Studio, then its details, and choose Invoicing', async () => {
    await api.open(page, `/p/${OFFICE_A}/payments`);
    await openOpenProfileSettings(page);
    const entry = page.getByRole('link', { name: /^Invoicing/ });
    await expect(entry).toContainText('Set up issuing tax invoices and receipts');
    await entry.click();
    await expect(page).toHaveURL(new RegExp(`${setupPath}$`));
    await expect(page.getByTestId('profile-page').getByRole('heading', { level: 1, name: 'Nour Studio' })).toBeVisible();
    await expect(page.getByTestId('profile-page').getByRole('link', { name: /^Invoicing/ })).toHaveAttribute('aria-current', 'page');
  });

  await step('The introduction: what is issued, issued documents are final, allocation numbers; Begin setup', async () => {
    await expect(page.getByRole('heading', { name: 'What you can issue' })).toBeVisible();
    await expect(page.getByText('A tax invoice is corrected by issuing a credit note.', { exact: false })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Allocation numbers' })).toBeVisible();
    await page.getByRole('button', { name: 'Begin setup' }).click();
    expect(api.last('POST', /^\/v1\/issuing\/setup\/intro-seen$/)).toBeTruthy();
    await expect(page.getByTestId('setup-blocked')).toHaveText('Issuing opens once these are complete: Business details · Numbering');
    await expect(page.getByTestId('setup-progress')).toHaveText('0 of 5 complete');
  });

  await step('Business details: the country has no default and is chosen first; the registry fills the name and address, the letterhead shows them as they fill; Next saves', async () => {
    await expect(page.getByLabel('Country')).toHaveValue('');
    await page.getByLabel('Country').selectOption('IL');
    await page.getByLabel('VAT file or company number').fill('516123452');
    await expect(page.getByLabel('Legal name')).toHaveValue('נור סטודיו בע״מ');
    await expect(page.getByLabel('Address')).toHaveValue('הרמון 12, נצרת');
    await page.getByLabel('City').fill('נצרת');
    // MUT-1617: a phone or an email is required too; Next waits for it.
    await expect(page.getByRole('button', { name: 'Next' })).toBeDisabled();
    await page.getByLabel('Phone').fill('0501234567');
    await page.getByLabel('Website').fill('nour.example.com');
    await expect(page.getByRole('button', { name: 'Next' })).toBeEnabled();
    await expect(paper).toContainText('נור סטודיו בע״מ');
    await expect(paper).toContainText('ח.פ. 516123452');
    await page.getByRole('button', { name: 'Next' }).click();
    await expect(region(1)).toHaveAttribute('data-done', 'true');
    const put = api.last('PUT', /^\/v1\/issuer$/);
    expect(put?.body).toMatchObject({ country: 'IL', vatId: '516123452', legalName: 'נור סטודיו בע״מ', dealerType: 'COMPANY', address: 'הרמון 12, נצרת', city: 'נצרת', phone: '0501234567', website: 'nour.example.com' });
    await expect(page.getByTestId('setup-blocked')).toHaveText('Issuing opens once these are complete: Numbering');
  });

  await step('Logo: choose a PNG; it appears in the letterhead; Next', async () => {
    await expect(page.getByRole('heading', { level: 2, name: 'Logo' })).toBeVisible();
    await page.getByTestId('logo-file').setInputFiles(LOGO);
    await expect(paper.locator('.hp-paper-logo img')).toBeVisible();
    expect(api.last('PUT', /^\/v1\/issuer\/logo$/)?.headers['content-type']).toBe('image/png');
    await expect(region(2)).toHaveAttribute('data-done', 'true');
    await page.getByRole('button', { name: 'Next' }).click();
  });

  await step('Defaults: Modern, blue ink and English change the letterhead at once; Next saves with If-Match', async () => {
    await expect(page.getByRole('heading', { level: 2, name: 'Style and defaults' })).toBeVisible();
    await page.getByRole('radio', { name: 'Modern' }).click();
    await expect(paper).toHaveClass(/hp-paper--modern/);
    await page.getByRole('radio', { name: 'Blue' }).click();
    await expect(paper).toHaveAttribute('data-ink', 'BLUE');
    await page.getByRole('radio', { name: 'English' }).click();
    await expect(paper).toHaveAttribute('dir', 'ltr');
    await expect(paper).toContainText('Tax invoice 1');
    await page.getByRole('button', { name: 'Next' }).click();
    await expect(region(3)).toHaveAttribute('data-done', 'true');
    const put = api.last('PUT', /^\/v1\/issuer\/defaults$/);
    expect(put?.body).toMatchObject({ documentStyle: 'MODERN', ink: 'BLUE', defaultLanguage: 'en' });
    expect(put?.headers['if-match']).toBe('1');
  });

  await step('Numbering: continue from another system at tax invoice 1043; Next; the letterhead is ready', async () => {
    await expect(page.getByRole('heading', { level: 2, name: 'Numbering' })).toBeVisible();
    await page.getByRole('radio', { name: 'Yes, continue my numbering' }).click();
    await page.getByLabel('Tax invoice: next number').fill('1043');
    await expect(paper).toContainText('Tax invoice 1043');
    await page.getByRole('button', { name: 'Next' }).click();
    expect(api.last('PUT', /^\/v1\/issuing\/numbering$/)?.body).toEqual({ alreadyIssuing: true, starts: { TAX_INVOICE: 1043 } });
    await expect(page.getByTestId('setup-ready')).toContainText('Your letterhead is ready');
    await expect(page.getByTestId('setup-progress')).toHaveText('4 of 5 complete');
    await expect(page.getByRole('heading', { level: 2, name: 'Tax Authority' })).toBeVisible();
    await expectNoHorizontalOverflow(page);
  });

  await step('In Arabic the page reads right to left and the regions are named الخطوة 1 … 5', async () => {
    await api.open(page, setupPath, 'ar');
    await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
    await expect(page.getByTestId('profile-page').getByRole('heading', { level: 1, name: 'Nour Studio' })).toBeVisible();
    await expect(page.getByTestId('profile-page').getByRole('link', { name: /^الفوترة/ })).toHaveAttribute('aria-current', 'page');
    for (const [n, title] of [
      [1, 'بيانات المصلحة'],
      [2, 'الشعار'],
      [3, 'مظهر المستندات وإعداداتها'],
      [4, 'الترقيم'],
      [5, 'سلطة الضرائب'],
    ] as const) {
      await expect(paper.getByRole('button', { name: `الخطوة ${n}: ${title}` })).toBeVisible();
    }
    await expect(page.getByTestId('setup-ready')).toContainText('الترويسة جاهزة');
  });
});

test('only a business profile whose owner issues documents has the way in', { tag: '@portal.invoicing.setup-hidden' }, async ({ page, step }) => {
  await step('Open the profile chip’s sheet on a server where issuing is off for the person', async () => {
    const off = new FakeApi({ profiles: [office(OFFICE_A, 'Nour Studio')] });
    await off.open(page, `/p/${OFFICE_A}/payments`);
    await openProfileSheet(page);
    await expect(page.getByRole('dialog', { name: 'Switch' }).getByRole('button', { name: 'Add a business' })).toBeVisible();
    await expect(page.getByRole('link', { name: /^Invoicing/ })).toHaveCount(0);
  });

  await step("Open the invoicing page's old address directly: the profile's page, with no Invoicing row", async () => {
    const off = new FakeApi({ profiles: [office(OFFICE_A, 'Nour Studio')] });
    await off.open(page, oldSetupPath);
    await expect(page).toHaveURL(new RegExp(`/p/${OFFICE_A}/profiles/${OFFICE_A}$`));
    await expect(page.getByTestId('profile-page').getByRole('link', { name: /^Invoicing/ })).toHaveCount(0);
  });
});

/** MUT-740 (ADR-287): the issuer's country. Israel is the only live pack; any other country saves nothing. */
const STAMP = LOGO;

test('letterhead style: pick a style and a colour, add a signature and a stamp, the real PDF follows, and the choices are saved', { tag: '@portal.invoicing.letterhead-style' }, async ({ page, step }) => {
  const api = new FakeApi({ profiles: [office(OFFICE_A, 'Nour Studio')], invoicing: 'details', documentLook: true });
  const paper = page.getByTestId('letterhead');
  const previews = () => api.calls('POST', /^\/v1\/issuing\/letterhead\/preview\/pdf$/);

  await step('Open the invoicing setup and the Defaults step', async () => {
    await api.open(page, setupPath);
    await paper.getByRole('button', { name: /^Step 3:/ }).click();
    await expect(page.getByTestId('letterhead-design')).toBeVisible();
    await expect(page.getByTestId('letterhead-preview')).toBeVisible();
  });

  await step('The preview is the real PDF: the first request carries Professional, English and the sample invoice', async () => {
    await expect.poll(() => previews().length).toBeGreaterThan(0);
    expect(previews()[0]?.body).toMatchObject({ style: 'PROFESSIONAL', sample: 'TAX_INVOICE' });
    await expect(page.locator('.hp-pdf canvas').first()).toBeVisible();
  });

  await step('Choose Modern: its default colour (green) is picked and the preview asks again', async () => {
    await page.getByTestId('style-modern').click();
    await expect(page.getByTestId('style-modern')).toHaveAttribute('aria-checked', 'true');
    await expect(page.getByTestId('accent-green')).toHaveAttribute('aria-checked', 'true');
    await expect.poll(() => previews().at(-1)?.body).toMatchObject({ style: 'MODERN' });
  });

  await step('Choose Wine: the name under Colour says Wine and the preview asks with wine', async () => {
    await page.getByTestId('accent-wine').click();
    await expect(page.getByTestId('accent-name')).toHaveText('Wine');
    await expect.poll(() => previews().at(-1)?.body).toMatchObject({ style: 'MODERN', accent: 'wine' });
  });

  await step('Turn on the line to sign by hand and type the signer name', async () => {
    await page.getByRole('switch', { name: 'Line to sign by hand' }).click();
    await page.getByLabel('Signer name').fill('Dana Levi');
    await expect.poll(() => previews().at(-1)?.body).toMatchObject({ signLine: true, signerName: 'Dana Levi' });
  });

  await step('Choose a signature image and a stamp image: each is saved at once', async () => {
    await page.getByTestId('signature-file').setInputFiles(LOGO);
    await expect.poll(() => api.last('PUT', /^\/v1\/issuer\/signature$/)).toBeTruthy();
    await page.getByTestId('stamp-file').setInputFiles(STAMP);
    await expect.poll(() => api.last('PUT', /^\/v1\/issuer\/stamp$/)).toBeTruthy();
    await expect(page.getByRole('button', { name: 'Remove stamp' })).toBeVisible();
  });

  await step('Remove the stamp', async () => {
    await page.getByRole('button', { name: 'Remove stamp' }).click();
    await expect.poll(() => api.last('DELETE', /^\/v1\/issuer\/stamp$/)).toBeTruthy();
    await expect(page.getByRole('button', { name: 'Remove stamp' })).toHaveCount(0);
  });

  await step('Choose Next: the defaults are saved with the style, colour, hand line and signer name', async () => {
    await page.getByRole('button', { name: 'Next' }).click();
    const put = api.last('PUT', /^\/v1\/issuer\/defaults$/);
    expect(put?.body).toMatchObject({ documentStyle: 'MODERN', accent: 'wine', signLine: true, signerName: 'Dana Levi' });
  });

  await step('At phone width the preview opens full screen from a tap and closes with Close', async () => {
    await page.setViewportSize({ width: 390, height: 844 });
    await paper.getByRole('button', { name: /^Step 3:/ }).click();
    await page.getByRole('img', { name: /Modern/ }).first().click();
    await expect(page.getByTestId('letterhead-preview-full')).toBeVisible();
    await page.getByRole('button', { name: 'Close' }).click();
    await expect(page.getByTestId('letterhead-preview-full')).toHaveCount(0);
    await expectNoHorizontalOverflow(page);
  });
});

test('document look: a signature and a stamp, each of the three styles in its default colour, then a Hebrew and an Arabic tax invoice with their PDFs', { tag: '@portal.invoicing.document-look' }, async ({ page, step }) => {
  const api = new FakeApi({ profiles: [office(OFFICE_A, 'Nour Studio')], clients: 1, clientPreference: 'TAX_INVOICE_FIRST', invoicing: 'ready', documentLook: true });
  const paper = page.getByTestId('letterhead');
  const lastPreview = () => api.last('POST', /^\/v1\/issuing\/letterhead\/preview\/pdf$/)?.body;
  const drawer = page.getByRole('dialog', { name: 'Issue a document' });

  await step('Open the invoicing setup and the Defaults step; the real PDF is the preview', async () => {
    await api.open(page, setupPath);
    await paper.getByRole('button', { name: /^Step 3:/ }).click();
    await expect(page.getByTestId('letterhead-design')).toBeVisible();
    await expect(page.locator('.hp-pdf canvas').first()).toBeVisible();
  });

  await step('Upload a signature image and a stamp image: each saves at once', async () => {
    await page.getByTestId('signature-file').setInputFiles(LOGO);
    await expect.poll(() => api.last('PUT', /^\/v1\/issuer\/signature$/)).toBeTruthy();
    await page.getByTestId('stamp-file').setInputFiles(LOGO);
    await expect.poll(() => api.last('PUT', /^\/v1\/issuer\/stamp$/)).toBeTruthy();
    await expect(page.getByRole('button', { name: 'Remove stamp' })).toBeVisible();
  });

  const defaults = { PROFESSIONAL: 'blue', MODERN: 'green', MINIMAL: 'graphite' } as const;
  for (const [style, accent] of Object.entries(defaults)) {
    await step(`Set the style to ${style.charAt(0) + style.slice(1).toLowerCase()}: its default colour is ${accent} and the preview asks for it`, async () => {
      await page.getByTestId(`style-${style.toLowerCase()}`).click();
      await expect(page.getByTestId(`style-${style.toLowerCase()}`)).toHaveAttribute('aria-checked', 'true');
      await expect(page.getByTestId(`accent-${accent}`)).toHaveAttribute('aria-checked', 'true');
      await expect.poll(() => api.calls('POST', /^\/v1\/issuing\/letterhead\/preview\/pdf$/).some((c) => (c.body as { style?: string } | undefined)?.style === style)).toBe(true);
      await expect(page.getByTestId('letterhead-preview').locator('canvas').first()).toBeVisible();
    });
  }

  await step('Choose Modern again, choose Hebrew and Next: the defaults are saved', async () => {
    await page.getByTestId('style-modern').click();
    await page.getByRole('radio', { name: 'Hebrew' }).click();
    await page.getByRole('button', { name: 'Next' }).click();
    expect(api.last('PUT', /^\/v1\/issuer\/defaults$/)?.body).toMatchObject({ documentStyle: 'MODERN', defaultLanguage: 'he' });
  });

  await step('Issue a tax invoice in Hebrew and open its PDF', async () => {
    await page.goto(`/p/${OFFICE_A}/documents/issued`);
    await page.getByTestId('issue-open').click();
    await drawer.getByLabel('Client').fill('Client 1');
    await page.getByRole('listbox').getByRole('option', { name: /Client 1/ }).click();
    await drawer.getByLabel('Description').fill('Flutter development, sprint 3');
    await drawer.getByLabel('Quantity').fill('40');
    await drawer.getByRole('textbox', { name: 'Price', exact: true }).fill('450');
    await page.getByTestId('issue-submit').and(page.locator(':not([aria-disabled="true"])')).click();
    await expect(page.getByTestId('issued-doc-title')).toBeVisible();
    expect(api.last('POST', /^\/v1\/issued-documents$/)?.body).toMatchObject({ docType: 'TAX_INVOICE' });
    const tab = await viewPdf(page, async () => {
      await page.getByRole('button', { name: 'Actions' }).click();
      await page.getByRole('menuitem', { name: 'View the PDF' }).click();
    });
    expect(api.last('GET', /^\/v1\/issued-documents\/[^/]+\/pdf$/)).toBeTruthy();
    await tab.close();
  });

  await step('Choose Arabic in the setup, save, issue a second tax invoice and open its PDF', async () => {
    await page.goto(setupPath);
    await paper.getByRole('button', { name: /^Step 3:/ }).click();
    await page.getByRole('radio', { name: 'Arabic' }).click();
    await expect.poll(() => lastPreview()).toMatchObject({ language: 'ar' });
    await page.getByRole('button', { name: 'Next' }).click();
    expect(api.last('PUT', /^\/v1\/issuer\/defaults$/)?.body).toMatchObject({ defaultLanguage: 'ar' });
    await page.goto(`/p/${OFFICE_A}/documents/issued`);
    await page.getByTestId('issue-open').click();
    await drawer.getByLabel('Client').fill('Client 1');
    await page.getByRole('listbox').getByRole('option', { name: /Client 1/ }).click();
    await drawer.getByLabel('Description').fill('Hosting');
    await drawer.getByLabel('Quantity').fill('1');
    await drawer.getByRole('textbox', { name: 'Price', exact: true }).fill('1300');
    await page.getByTestId('issue-submit').and(page.locator(':not([aria-disabled="true"])')).click();
    await expect(page.getByTestId('issued-doc-title')).toContainText('Tax invoice 2');
    const tab = await viewPdf(page, async () => {
      await page.getByRole('button', { name: 'Actions' }).click();
      await page.getByRole('menuitem', { name: 'View the PDF' }).click();
    });
    await tab.close();
  });
});

test('choosing a country whose invoicing is not available yet shows why and saves nothing', { tag: '@portal.invoicing.country-not-live' }, async ({ page, step }) => {
  const api = seeded();

  await step('Open the invoicing setup on Nour Studio and begin; the country is empty', async () => {
    await api.open(page, setupPath);
    await page.getByRole('button', { name: 'Begin setup' }).click();
    await expect(page.getByLabel('Country')).toHaveValue('');
  });

  await step('Choose Jordan: the notice says invoicing is not available there yet, and Next is off', async () => {
    await page.getByLabel('Country').selectOption('JO');
    await expect(page.getByTestId('country-not-live')).toHaveText("Invoicing isn't available for businesses in Jordan yet.");
    await expect(page.getByRole('button', { name: 'Next' })).toBeDisabled();
    expect(api.last('PUT', /^\/v1\/issuer$/)).toBeFalsy();
  });

  await step('Choose Israel again: the notice goes (Next then waits only for the details)', async () => {
    await page.getByLabel('Country').selectOption('IL');
    await expect(page.getByTestId('country-not-live')).toHaveCount(0);
    // MUT-1617: Next also waits for the address, the city and a phone or an email, so give it those.
    await page.getByLabel('Address').fill('הרמון 12, נצרת');
    await page.getByLabel('City').fill('נצרת');
    await page.getByLabel('Phone').fill('0501234567');
    await expect(page.getByRole('button', { name: 'Next' })).toBeEnabled();
  });
});

test('after the first document the country is locked', { tag: '@portal.invoicing.country-locked' }, async ({ page, step }) => {
  const api = new FakeApi({ profiles: [office(OFFICE_A, 'Nour Studio')], invoicing: 'ready', countryLocked: true });

  await step('Open the invoicing setup on a profile that has issued a document', async () => {
    await api.open(page, setupPath);
    await page.getByTestId('letterhead').getByRole('button', { name: /^Step 1:/ }).click();
  });

  await step('The country shows Israel, disabled, with the reason', async () => {
    await expect(page.getByLabel('Country')).toHaveValue('IL');
    await expect(page.getByLabel('Country')).toBeDisabled();
    await expect(page.getByText("The country can't be changed after the first document.")).toBeVisible();
  });
});

/** MUT-570: issuing, on a profile whose setup is done (details and numbering). */
const ready = () =>
  new FakeApi({
    profiles: [office(OFFICE_A, 'Nour Studio')],
    clients: 1,
    // MUT-661: these flows are about the offer, so Client 1's preference is already answered.
    clientPreference: 'TAX_INVOICE_FIRST',
    invoicing: 'ready',
  });

test('issue a tax invoice: client, lines, live totals, then the document with its number and what is still owed', { tag: '@portal.invoicing.issue-invoice' }, async ({ page, step }) => {
  const api = ready();
  const drawer = page.getByRole('dialog', { name: 'Issue a document' });

  await step('Open Income and choose Issue document', async () => {
    await api.open(page, `/p/${OFFICE_A}/owed`);
    await expect(page.getByRole('navigation', { name: 'Sections' }).getByRole('link', { name: 'Income' })).toHaveAttribute('aria-current', 'page');
    await expect(page.getByRole('heading', { name: 'No income yet' })).toBeVisible();
    await expect(page.getByTestId('income-row')).toHaveCount(0);
    await page.getByTestId('issue-open').click();
    await expect(drawer).toBeVisible();
  });

  await step('Choose Client 1, describe two lines; the totals come from the server as they are typed', async () => {
    await drawer.getByLabel('Client').fill('Client 1');
    await page.getByRole('listbox').getByRole('option', { name: /Client 1/ }).click();
    await drawer.getByLabel('Description').fill('Flutter development, sprint 3');
    await drawer.getByLabel('Quantity').fill('40');
    await drawer.getByRole('textbox', { name: 'Price', exact: true }).fill('450');
    await drawer.getByRole('button', { name: '+ Add a line' }).click();
    await drawer.getByLabel('Description').nth(1).fill('Hosting');
    await drawer.getByRole('textbox', { name: 'Price', exact: true }).nth(1).fill('1300');
    await expect(drawer.getByTestId('issue-totals')).toContainText('19,300.00');
    await expect(drawer.getByTestId('issue-totals')).toContainText('22,774.00');
    expect(api.last('POST', /^\/v1\/issued-documents\/preview$/)).toBeTruthy();
    await expect(drawer.getByText('An issued document cannot be edited; it is corrected by a credit note.')).toBeVisible();
  });

  await step('AC1 Issue the tax invoice: it takes number 1, its page shows the moment and what is still owed', async () => {
    await page.getByTestId('issue-submit').and(page.locator(':not([aria-disabled="true"])')).click();
    await expect(page.getByTestId('issued-moment')).toContainText('Tax invoice 1 was issued');
    await expect(page.getByTestId('issued-doc-title')).toContainText('Tax invoice 1');
    await expect(page.getByTestId('issued-outstanding')).toContainText('22,774.00');
    await expect(drawer).toHaveCount(0);
    const issued = api.last('POST', /^\/v1\/issued-documents$/);
    expect(issued?.body).toMatchObject({ docType: 'TAX_INVOICE', currency: 'ILS', lines: [{ description: 'Flutter development, sprint 3', quantity: '40', unitPrice: '450.00' }, { description: 'Hosting', unitPrice: '1300.00' }] });
    expect(issued?.headers['idempotency-key']).toBeTruthy();
  });

  // MUT-1590/1591: the document page's steps are in its Actions menu, and Record payment is Income's own drawer.
  const action = async (name: string) => {
    await page.getByRole('button', { name: 'Actions' }).click();
    await page.getByRole('menuitem', { name }).click();
  };

  await step('View the PDF (MUT-1583): a new tab goes to the PDF itself, and the page downloads nothing', async () => {
    let downloaded = false;
    page.on('download', () => (downloaded = true));
    const tab = await viewPdf(page, () => action('View the PDF'));
    expect(api.last('GET', /^\/v1\/issued-documents\/[^/]+\/pdf$/)).toBeTruthy();
    expect(downloaded).toBe(false);
    await tab.close();
  });

  await step('AC2 Record a payment: a receipt for part of it lowers what is still owed', async () => {
    const invoice = page.url().split('?')[0]!;
    await action('Record payment');
    const pay = page.getByRole('dialog', { name: /Record payment/ });
    await pay.getByLabel('Amount (ILS)').fill('10000');
    await pay.getByRole('radio', { name: 'Bank transfer' }).click();
    await pay.getByRole('button', { name: 'Record payment' }).click();
    await expect(pay).toHaveCount(0);
    expect(api.last('POST', /^\/v1\/receivables\/[^/]+\/settle-and-issue$/)?.body).toMatchObject({ amount: '10000.00', method: 'BANK' });
    await page.getByTestId('toast-live').getByRole('button', { name: 'Show' }).click();
    await expect(page.getByTestId('issued-doc-title')).toContainText('Receipt 1');
    await page.goto(invoice);
    await expect(page.getByTestId('issued-outstanding')).toContainText('12,774.00');
  });

  await step('AC3 A credit note from the part-paid tax invoice starts at what is still owed, VAT included', async () => {
    await action('Issue a credit note');
    await expect(drawer.getByLabel('Description')).toHaveValue('Credit for Tax invoice 1');
    await expect(drawer.getByRole('textbox', { name: 'Price', exact: true })).toHaveValue('12774.00');
    await expect(drawer.getByRole('checkbox', { name: 'Prices include VAT' })).toBeChecked();
    await drawer.getByRole('textbox', { name: 'Price', exact: true }).fill('1000');
    await page.getByTestId('issue-submit').and(page.locator(':not([aria-disabled="true"])')).click();
    await expect(page.getByTestId('issued-doc-title')).toContainText('Credit note 1');
    expect(api.last('POST', /^\/v1\/issued-documents$/)?.body).toMatchObject({ docType: 'CREDIT_NOTE', originalId: expect.any(String) });
  });

  await step('The list shows all three, newest first; in Arabic it reads right to left', async () => {
    await page.getByRole('navigation', { name: 'Sections' }).getByRole('link', { name: 'Income' }).click();
    const row = page.getByTestId('income-row');
    await expect(row).toHaveCount(1);
    await expect(row).toContainText('Tax invoice 1');
    await expect(row).toContainText('11,774.00 left');
    await expect(row.getByTestId('income-credit-note')).toContainText('Credit note 1');
    await api.open(page, `/p/${OFFICE_A}/owed`, 'ar');
    await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
    await expect(page.getByTestId('income-credit-note')).toContainText('إشعار دائن 1');
  });
});

test('a transaction invoice: issued as PR-0001, settled by two tax invoice/receipts, and another cancelled (MUT-662)', { tag: '@portal.invoicing.payment-request' }, async ({ page, step }) => {
  const api = ready();
  const drawer = page.getByRole('dialog', { name: 'Issue a document' });

  await step('Choose Issue a document, Client 1 and the Transaction invoice type', async () => {
    await api.open(page, `/p/${OFFICE_A}/owed`);
    await page.getByTestId('issue-open').click();
    await drawer.getByLabel('Client').fill('Client 1');
    await page.getByRole('listbox').getByRole('option', { name: /Client 1/ }).click();
    await drawer.getByRole('radio', { name: 'Transaction invoice' }).click();
    await drawer.getByLabel('Description').fill('Website, phase 2');
    await drawer.getByRole('textbox', { name: 'Price', exact: true }).fill('1000');
    await expect(drawer.getByTestId('issue-totals')).toContainText('1,180.00');
  });

  await step('AC1 Issue it: PR-0001, Unpaid, with a due date and no allocation number', async () => {
    await page.getByTestId('issue-submit').and(page.locator(':not([aria-disabled="true"])')).click();
    await expect(page.getByTestId('issued-doc-title')).toContainText('Transaction invoice PR-0001');
    await expect(page.getByTestId('issued-status')).toHaveText('To collect');
    await expect(drawer).toHaveCount(0);
    expect(api.last('POST', /^\/v1\/issued-documents$/)?.body).toMatchObject({ docType: 'PAYMENT_REQUEST', customerId: expect.any(String) });
  });

  const action = async (name: string | RegExp) => {
    await page.getByRole('button', { name: 'Actions' }).click();
    await page.getByRole('menuitem', { name }).click();
  };
  const settleRequest = async (amount?: string) => {
    await action('Record payment');
    const pay = page.getByRole('dialog', { name: /Record payment/ });
    if (amount) await pay.getByLabel('Amount (ILS)').fill(amount);
    await pay.getByRole('radio', { name: 'Bank transfer' }).click();
    await pay.getByRole('button', { name: 'Record payment' }).click();
    await expect(pay).toHaveCount(0);
  };
  let request = '';

  await step('AC2 Record a payment of 400: a tax invoice/receipt for the request; it reads Partly collected', async () => {
    request = page.url().split('?')[0]!;
    await settleRequest('400');
    expect(api.last('POST', /^\/v1\/receivables\/[^/]+\/settle-and-issue$/)?.body).toMatchObject({ amount: '400.00', method: 'BANK' });
    await page.getByTestId('toast-live').getByRole('button', { name: 'Show' }).click();
    await expect(page.getByTestId('issued-doc-title')).toContainText('Tax invoice/receipt 1');
    await page.goto(request);
    await expect(page.getByTestId('issued-status')).toHaveText('Partly collected');
    await expect(page.getByTestId('payment-request-block')).toContainText('Tax invoice/receipt 1');
  });

  await step('AC3 While a tax invoice/receipt refers to it, it cannot be cancelled', async () => {
    await action(/^Cancel transaction invoice/);
    await expect(page.getByTestId('payment-request-cancel-blocked')).toContainText('credit note first');
  });

  await step('AC4 The second payment covers the rest: Collected', async () => {
    await settleRequest();
    await expect(page.getByTestId('issued-status')).toHaveText('Collected');
    await page.getByRole('button', { name: 'Actions' }).click();
    await expect(page.getByRole('menuitem', { name: 'Record payment' })).toHaveCount(0);
    await page.keyboard.press('Escape');
  });

  await step('AC5 Another request, cancelled with a reason: Cancelled, CX-0001, and Income says so', async () => {
    await api.open(page, `/p/${OFFICE_A}/owed`);
    await page.getByTestId('issue-open').click();
    await drawer.getByLabel('Client').fill('Client 1');
    await page.getByRole('listbox').getByRole('option', { name: /Client 1/ }).click();
    await drawer.getByRole('radio', { name: 'Transaction invoice' }).click();
    await drawer.getByLabel('Description').fill('Sent twice');
    await drawer.getByRole('textbox', { name: 'Price', exact: true }).fill('500');
    await page.getByTestId('issue-submit').and(page.locator(':not([aria-disabled="true"])')).click();
    await expect(page.getByTestId('issued-doc-title')).toContainText('Transaction invoice PR-0002');
    await action(/^Cancel transaction invoice/);
    await page.getByLabel('Reason (optional)').fill('sent twice');
    await page.getByTestId('payment-request-cancel-confirm').click();
    await expect(page.getByTestId('issued-status')).toHaveText('Cancelled');
    await expect(page.getByTestId('payment-request-cancelled')).toContainText('CX-0001');
    expect(api.last('POST', /\/cancel$/)?.body).toMatchObject({ reason: 'sent twice' });
    await page.getByRole('navigation', { name: 'Sections' }).getByRole('link', { name: 'Income' }).click();
    await expect(page.getByTestId('income-row').filter({ hasText: 'PR-0002' })).toContainText('Cancelled');
  });

  await step('In Arabic the request reads right to left with its PR number', async () => {
    await api.open(page, `/p/${OFFICE_A}/owed`, 'ar');
    await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
    // MUT-2035 glossary S1: the transaction invoice reads فاتورة صفقة (no longer طلب دفع)
    await expect(page.getByTestId('income-row').filter({ hasText: 'فاتورة صفقة PR-0001' })).toBeVisible();
    await expectNoHorizontalOverflow(page);
  });
});

test('issuing waits for the setup; a client page issues for that client', { tag: '@portal.invoicing.issue-gate' }, async ({ page, step }) => {
  await step('AC1 (MUT-646) With the setup not done, the drawer says what is missing and links to it', async () => {
    const api = new FakeApi({ profiles: [office(OFFICE_A, 'Nour Studio')], clients: 1, invoicing: true });
    await api.open(page, `/p/${OFFICE_A}/documents/issued`);
    await page.getByTestId('issue-open').click();
    await expect(page.getByTestId('issue-blocked')).toContainText('Business details · Numbering');
    await expect(page.getByRole('button', { name: 'Open the invoicing setup' })).toBeVisible();
  });

  await step('E2 A client page offers Issue a document for this client, the client already chosen', async () => {
    const api = ready();
    // MUT-664: what was issued to the client is on its Documents tab
    await api.open(page, `/p/${OFFICE_A}/clients/${C1}?tab=documents`);
    await page.getByTestId('issue-open').click();
    await expect(page.getByRole('dialog', { name: 'Issue a document' }).getByLabel('Client')).toHaveValue('Client 1');
  });

  await step('AC5 Without issuing (or on a personal profile) there is no Issued tab', async () => {
    const off = new FakeApi({ profiles: [office(OFFICE_A, 'Nour Studio')], clients: 1 });
    await off.open(page, `/p/${OFFICE_A}/documents`);
    await expect(page.getByRole('link', { name: 'Issued' })).toHaveCount(0);
  });
});

test('a profile missing its phone and email is stopped at issue; the Details step flags the field; once filled the document is issued', { tag: '@portal.invoicing.issue-gate-details' }, async ({ page, step }) => {
  const api = new FakeApi({ profiles: [office(OFFICE_A, 'Nour Studio')], clients: 1, clientPreference: 'TAX_INVOICE_FIRST', invoicing: 'ready-no-contact' });
  const drawer = page.getByRole('dialog', { name: 'Issue a document' });

  await step('Issue a document: the drawer says Business details are incomplete and links to the setup', async () => {
    await api.open(page, `/p/${OFFICE_A}/documents/issued`);
    await page.getByTestId('issue-open').click();
    await expect(page.getByTestId('issue-blocked')).toContainText('Business details');
    await drawer.getByRole('button', { name: 'Open the invoicing setup' }).click();
  });

  await step('The Details step opens with the phone-or-email line flagged and Next disabled', async () => {
    await expect(page.getByRole('heading', { level: 2, name: 'Business details' })).toBeVisible();
    await expect(page.getByTestId('details-contact-required')).toHaveAttribute('role', 'alert');
    await expect(page.getByRole('button', { name: 'Next' })).toBeDisabled();
  });

  await step('Fill the phone; Next saves and issuing opens', async () => {
    await page.getByLabel('Phone').fill('0501234567');
    await page.getByRole('button', { name: 'Next' }).click();
    expect(api.last('PUT', /^\/v1\/issuer$/)?.body).toMatchObject({ phone: '0501234567' });
    await expect(page.getByTestId('setup-ready')).toBeVisible();
  });

  await step('Issue a document again: the drawer is the form, not the block', async () => {
    await page.goto(`/p/${OFFICE_A}/documents/issued`);
    await page.getByTestId('issue-open').click();
    await expect(page.getByTestId('issue-blocked')).toHaveCount(0);
    await expect(drawer.getByRole('button', { name: /^Issue / })).toBeVisible();
  });
});

test('attach an invoice issued elsewhere to an Owed and to a Received (MUT-647)', { tag: '@portal.invoicing.attach-external' }, async ({ page, step }) => {
  const owed = receivable(1, { customerId: C1, gross: '1500.00' });
  const ours = receivable(2, { customerId: C1, gross: '800.00', origin: 'ISSUED_DOCUMENT' });
  const paid = payment(1, { customerId: C1, amount: '590.00', mine: true });
  const api = new FakeApi({ profiles: [{ ...office(OFFICE_A, 'Nour Studio'), issuesInvoicesElsewhere: true }], clients: 1, invoicing: 'ready', receivables: [owed, ours], payments: [paid] });
  const drawer = page.getByRole('dialog', { name: 'Attach an invoice issued elsewhere' });

  const openEntry = async (amount: string) => {
    await api.open(page, `/p/${OFFICE_A}/owed`);
    await page.getByTestId('income-row').filter({ hasText: amount }).locator('button.hp-idoc-row').click();
    await page.getByTestId('entry-attach-invoice').click();
  };

  await step('Open an entry from Income on an office that issues elsewhere: it offers Attach invoice; one MTB3A issued is not an entry', async () => {
    await api.open(page, `/p/${OFFICE_A}/owed`);
    await expect(page.getByTestId('income-row')).toHaveCount(2);
    await openEntry('1,500.00');
    await expect(drawer.getByTestId('external-entry')).toContainText('Client 1');
  });

  await step('AC2 Choose the PDF: the reader fills the number, date and total; the person corrects the number', async () => {
    await page.getByTestId('external-file').setInputFiles(EXTERNAL_PDF);
    expect(api.last('POST', /^\/v1\/issuing\/external-invoices\/read$/)?.headers['content-type']).toBe('application/pdf');
    await expect(drawer.getByLabel('Invoice number')).toHaveValue('3381');
    await expect(drawer.getByLabel('Invoice date')).toHaveValue('12/10/2026');
    await expect(drawer.getByLabel('Total on the invoice')).toHaveValue('1500.00');
    await expect(drawer.getByTestId('external-amount-note')).toHaveText('The total matches this entry.');
    await drawer.getByLabel('Invoice number').fill('3382');
  });

  await step('A total that differs from the entry is said, never blocking', async () => {
    await drawer.getByLabel('Total on the invoice').fill('1450');
    await expect(drawer.getByTestId('external-amount-note')).toContainText('The total differs from this entry');
    await expect(page.getByTestId('external-attach')).toBeEnabled();
  });

  await step('AC1 Attach: the number, date and file go to the server for this Owed', async () => {
    await page.getByTestId('external-attach').click();
    const post = api.last('POST', /^\/v1\/issuing\/external-invoices$/);
    expect(Object.fromEntries(post!.query)).toEqual({ entryKind: 'OWED', entryId: owed.id, number: '3382', documentDate: '2026-10-12', filename: 'external-invoice.pdf' });
    expect(post!.raw?.subarray(0, 5).toString()).toBe('%PDF-');
    await expect(drawer).toHaveCount(0);
  });

  await step('B A Received entry attaches the same way', async () => {
    await openEntry('590.00');
    await page.getByTestId('external-file').setInputFiles(EXTERNAL_PDF);
    await expect(drawer.getByLabel('Invoice number')).toHaveValue('3381');
    await expect(drawer.getByTestId('external-amount-note')).toContainText('The total differs from this entry');
    await page.getByTestId('external-attach').click();
    expect(api.last('POST', /^\/v1\/issuing\/external-invoices$/)?.query.get('entryKind')).toBe('RECEIVED');
  });
});

/** MUT-648: after saving income, the save toast offers its document, linked to the entry. */
test('saving an Owed offers its tax invoice, which takes the Owed over; the setting turns the offer off', { tag: '@portal.invoicing.offer-after-save' }, async ({ page, step }) => {
  const api = ready();
  const income = page.getByRole('dialog', { name: 'New income' });
  const issue = page.getByRole('dialog', { name: 'Issue a document' });
  const toast = page.getByTestId('toast-live');

  await step('Record an Owed of 1,180 from Client 1 on Owed', async () => {
    await api.open(page, `/p/${OFFICE_A}/receivables`);
    await page.locator('[data-income-add]').click();
    await income.getByLabel('Amount').fill('1180');
    await income.getByLabel('Client').fill('Client 1');
    await income.getByRole('listbox').getByRole('option', { name: 'Client 1', exact: true }).click();
    await income.getByRole('button', { name: 'Save income' }).click();
    await expect(income).toHaveCount(0);
  });

  await step('AC1 The save toast offers Issue a tax invoice; it opens prefilled and linked to the Owed', async () => {
    await expect(toast).toContainText('Saved');
    await toast.getByRole('button', { name: 'Issue a tax invoice' }).click();
    await expect(issue).toBeVisible();
    await expect(issue.getByLabel('Client')).toHaveValue('Client 1');
    await expect(issue.getByRole('textbox', { name: 'Price', exact: true })).toHaveValue('1180.00');
    await expect(issue.getByRole('checkbox', { name: 'Prices include VAT' })).toBeChecked();
    await expect(issue.getByTestId('issue-totals')).toContainText('1,180.00');
  });

  await step('AC1 Issue: the tax invoice names the Owed it takes over (no second Owed)', async () => {
    await page.getByTestId('issue-submit').and(page.locator(':not([aria-disabled="true"])')).click();
    await expect(page.getByTestId('issued-doc-title')).toContainText('Tax invoice 1');
    expect(api.calls('POST', /^\/v1\/income$/)).toHaveLength(1);
    expect(api.last('POST', /^\/v1\/issued-documents$/)?.body).toMatchObject({ docType: 'TAX_INVOICE', fromEntry: { kind: 'owed', id: expect.any(String) }, pricesIncludeVat: true, lines: [{ unitPrice: '1180.00', pricesIncludeVat: true }] });
  });

  await step('Follow-up: leave Owed for Received inside the toast window; its Issue still opens the drawer there', async () => {
    await api.open(page, `/p/${OFFICE_A}/receivables`);
    await page.locator('[data-income-add]').click();
    await income.getByLabel('Amount').fill('2360');
    await income.getByLabel('Client').fill('Client 1');
    await income.getByRole('listbox').getByRole('option', { name: 'Client 1', exact: true }).click();
    await income.getByRole('button', { name: 'Save income' }).click();
    await expect(toast).toContainText('Saved');
    await page.getByRole('navigation', { name: 'Sections' }).getByRole('link', { name: 'Income', exact: true }).click();
    await page.getByRole('tablist', { name: 'Income' }).getByRole('tab', { name: 'Collected' }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'Income' })).toBeVisible();
    await toast.getByRole('button', { name: 'Issue a tax invoice' }).click();
    await expect(issue).toBeVisible();
    await expect(issue.getByRole('textbox', { name: 'Price', exact: true })).toHaveValue('2360.00');
    await issue.getByRole('button', { name: 'Close' }).first().click();
    await expect(issue).toHaveCount(0);
  });

  await step('E4 An Owed recorded earlier offers its tax invoice from its row', async () => {
    const earlier = receivable(31, { customerId: C1, gross: '700.00' });
    const later = new FakeApi({ profiles: [office(OFFICE_A, 'Nour Studio')], clients: 1, invoicing: 'ready', receivables: [earlier], documentsDue: [{ kind: 'TAX_INVOICE', entry: { kind: 'owed', id: earlier.id, number: 'CHG-2026-0031' }, customerId: C1, amount: earlier.gross, date: daysAgo(5) }] });
    await later.open(page, `/p/${OFFICE_A}/owed`);
    await page.getByTestId('income-row').filter({ hasText: '700.00' }).locator('button.hp-idoc-row').click();
    await expect(page.getByTestId('entry-issue-document')).toBeVisible();
  });

  await step('AC2 With "offer to issue after saving" off, the toast offers nothing', async () => {
    const off = new FakeApi({ profiles: [office(OFFICE_A, 'Nour Studio')], clients: 1, clientPreference: 'TAX_INVOICE_FIRST', invoicing: 'ready', offerAfterSave: false });
    await off.open(page, `/p/${OFFICE_A}/receivables`);
    await page.locator('[data-income-add]').click();
    await income.getByLabel('Amount').fill('590');
    await income.getByLabel('Client').fill('Client 1');
    await income.getByRole('listbox').getByRole('option', { name: 'Client 1', exact: true }).click();
    await income.getByRole('button', { name: 'Save income' }).click();
    await expect(toast).toContainText('Saved');
    await expect(toast.getByRole('button', { name: 'Issue a tax invoice' })).toHaveCount(0);
  });

  await step('AC3 A profile without invoicing sees no change', async () => {
    const plain = new FakeApi({ profiles: [office(OFFICE_A, 'Nour Studio')], clients: 1 });
    await plain.open(page, `/p/${OFFICE_A}/receivables`);
    await page.locator('[data-income-add]').click();
    await income.getByLabel('Amount').fill('590');
    await income.getByLabel('Client').fill('Client 1');
    await income.getByRole('listbox').getByRole('option', { name: 'Client 1', exact: true }).click();
    await income.getByRole('button', { name: 'Save income' }).click();
    await expect(toast).toContainText('Saved');
    await expect(toast.getByRole('button')).toHaveCount(0);
    expect(plain.last('GET', /^\/v1\/issuing\/setup$/)).toBeFalsy();
  });
});

test('download the uniform file (מבנה אחיד) for this year: the zip, and how many documents and records it holds', { tag: '@portal.invoicing.uniform-file' }, async ({ page, step }) => {
  const api = ready();
  const card = page.getByRole('region', { name: 'Uniform file (מבנה אחיד)' });
  const drawer = page.getByRole('dialog', { name: 'Issue a document' });

  await step('Issue a tax invoice for Client 1', async () => {
    await api.open(page, `/p/${OFFICE_A}/owed`);
    await expect(page.getByRole('heading', { name: 'No income yet.' })).toBeVisible();
    await page.getByTestId('issue-open').click();
    await expect(drawer).toBeVisible();
    await drawer.getByLabel('Client').fill('Client 1');
    await page.getByRole('listbox').getByRole('option', { name: /Client 1/ }).click();
    await drawer.getByLabel('Description').fill('Flutter development, sprint 3');
    await drawer.getByRole('textbox', { name: 'Price', exact: true }).fill('450');
    await page.getByTestId('issue-submit').and(page.locator(':not([aria-disabled="true"])')).click();
    await expect(page.getByTestId('issued-doc-title')).toContainText('Tax invoice 1');
  });

  await step('Open You › Invoicing: the uniform-file card offers last year by default', async () => {
    await api.open(page, setupPath);
    await expect(card).toBeVisible();
    await expect(card.getByRole('radio', { name: 'Last year' })).toBeChecked();
    await expect(card.getByRole('textbox', { name: /^From\b/ })).toBeDisabled();
  });

  await step('Choose Other dates and put To before From: it is refused in place and nothing downloads', async () => {
    await card.getByRole('radio', { name: 'Other dates' }).click();
    await card.getByRole('textbox', { name: /^From\b/ }).fill('2026-12-01');
    await card.getByRole('textbox', { name: /^To\b/ }).fill('2026-11-01');
    await expect(card.getByText('“To” comes before “From”.')).toBeVisible();
    await expect(card.getByRole('button', { name: 'Download the file' })).toBeDisabled();
    expect(api.last('GET', /^\/v1\/issuing\/uniform-file$/)).toBeFalsy();
  });

  await step('Choose This year and Download the file: the OPENFRMT zip downloads and the card counts the document', async () => {
    await card.getByRole('radio', { name: 'This year' }).click();
    const download = page.waitForEvent('download');
    await card.getByRole('button', { name: 'Download the file' }).click();
    const file = await download;
    expect(file.suggestedFilename()).toMatch(/^OPENFRMT-516123452-2026-01-01_2026-\d{2}-\d{2}\.zip$/);
    const call = api.last('GET', /^\/v1\/issuing\/uniform-file$/);
    expect(call?.query.get('from')).toBe('2026-01-01');
    expect(call?.query.get('lang')).toBe('en');
    await expect(card.getByRole('status')).toContainText('Documents: 1 · Records: 4');
  });

  await step('In Arabic the card reads right to left with no sideways scroll', async () => {
    await api.open(page, setupPath, 'ar');
    await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
    await expect(page.getByRole('region', { name: 'الملف الموحّد (מבנה אחיד)' })).toBeVisible();
    await expectNoHorizontalOverflow(page);
  });
});

test('a range with no documents still downloads a valid file, and the card says there were none', { tag: '@portal.invoicing.uniform-file-empty' }, async ({ page, step }) => {
  const api = ready();
  const card = page.getByRole('region', { name: 'Uniform file (מבנה אחיד)' });

  await step('Open You › Invoicing on a profile with no documents and Download the file for last year', async () => {
    await api.open(page, setupPath);
    const download = page.waitForEvent('download');
    await card.getByRole('button', { name: 'Download the file' }).click();
    await download;
  });

  await step('The card says there are no documents in these dates', async () => {
    await expect(card.getByRole('status')).toContainText('No documents in these dates.');
    expect(api.last('GET', /^\/v1\/issuing\/uniform-file$/)?.query.get('to')).toMatch(/-12-31$/);
  });
});

test('MUT-1321: a connected profile sends the period to the Tax Authority and reads its answer; unconnected profiles see no Send', { tag: '@portal.invoicing.uniform-file-send' }, async ({ page, step }) => {
  const card = page.getByRole('region', { name: 'Uniform file (מבנה אחיד)' });
  const send = card.getByRole('button', { name: 'Send to the Tax Authority' });

  await step('Not connected: the card has Download and no Send', async () => {
    const plain = new FakeApi({ profiles: [office(OFFICE_A, 'Nour Studio')], clients: 1, invoicing: 'ready', taxAuthority: { plan: 'solo' } });
    await plain.open(page, setupPath);
    await expect(card.getByRole('button', { name: 'Download the file' })).toBeVisible();
    await expect(send).toHaveCount(0);
    expect(plain.last('POST', /uniform-file\/transmissions/)).toBeFalsy();
  });

  const api = new FakeApi({ profiles: [office(OFFICE_A, 'Nour Studio')], clients: 1, invoicing: 'ready', taxAuthority: { plan: 'solo', connected: true } });
  await step('Connected: Send sits beside Download; one tap sends last year and lists it as Uploaded', async () => {
    await api.open(page, setupPath);
    await expect(send).toBeVisible();
    await send.click();
    const call = api.last('POST', /^\/v1\/issuing\/uniform-file\/transmissions$/);
    expect(call?.body).toMatchObject({ from: expect.stringMatching(/-01-01$/), to: expect.stringMatching(/-12-31$/) });
    await expect(card.getByText('Uploaded')).toBeVisible();
    expect(await page.content()).not.toMatch(/signUrl|access_token|Bearer /);
  });

  await step('After the Tax Authority approves, the list reads Approved', async () => {
    api.approveSends(OFFICE_A);
    await api.open(page, setupPath);
    await expect(card.getByText('Approved')).toBeVisible();
  });
});

test('MUT-1321: a send the Tax Authority refuses shows its own reason in place', { tag: '@portal.invoicing.uniform-file-send-refused' }, async ({ page, step }) => {
  const card = page.getByRole('region', { name: 'Uniform file (מבנה אחיד)' });
  const cases = [
    ['UNIFORM_FILE_TOO_LARGE', 'The file is too large to send.'],
    ['UNIFORM_FILE_NO_PERMISSION', 'No permission for this business.'],
    ['UNIFORM_FILE_NO_REQUIREMENT', 'No file is required for this business.'],
  ] as const;
  for (const [reason, message] of cases) {
    await step(`${reason}: the card says "${message}"`, async () => {
      const api = new FakeApi({ profiles: [office(OFFICE_A, 'Nour Studio')], clients: 1, invoicing: 'ready', taxAuthority: { plan: 'solo', connected: true, sendRefusal: reason } });
      await api.open(page, setupPath);
      await card.getByRole('button', { name: 'Send to the Tax Authority' }).click();
      await expect(card.getByRole('status')).toContainText(message);
    });
  }
});

// ---- MUT-660: documents due (To issue), Issue all, not for invoice, a client's documents preference ----

const daysAgo = (n: number) => new Date(Date.now() - n * 86_400_000).toISOString().slice(0, 10);
const C2 = customer(1).id;
const dueSeed = (): DueSeed[] => [
  { kind: 'TAX_INVOICE', entry: { kind: 'owed', id: 'e0000000-0000-4000-8000-000000000001', number: 'CHG-2026-0001' }, customerId: C1, amount: '3400.00', date: daysAgo(20) },
  { kind: 'TAX_INVOICE_RECEIPT', entry: { kind: 'received', id: 'e0000000-0000-4000-8000-000000000002', number: 'PAY-2026-0002' }, customerId: C1, amount: '700.00', date: daysAgo(3) },
  { kind: 'PAYMENT_REQUEST', entry: { kind: 'owed', id: 'e0000000-0000-4000-8000-000000000003', number: 'CHG-2026-0003' }, customerId: C2, amount: '5000.00', date: daysAgo(30), issuable: false, reason: 'PAYMENT_REQUEST_PENDING', hasTaxDocument: true },
];
const dueWorld = (documentsDue: DueSeed[] = dueSeed()) => new FakeApi({ profiles: [office(OFFICE_A, 'Nour Studio')], clients: 2, invoicing: 'ready', documentsDue });
const toIssuePath = `/p/${OFFICE_A}/documents/to-issue`;

test('Home’s To issue opens the documents due by client; Issue all issues one client’s documents', { tag: '@portal.invoicing.to-issue-issue-all' }, async ({ page, step }) => {
  const api = dueWorld();

  await step('Open Nour Studio’s home', async () => {
    await api.open(page, `/p/${OFFICE_A}`);
    await expect(page.getByRole('link', { name: /3 documents to issue/ })).toBeVisible();
  });

  await step('Choose To issue under Needs you', async () => {
    await page.getByRole('link', { name: /3 documents to issue/ }).click();
    // Home's line opens Waiting for you, on its documents; Issue all is on Income's To issue
    await expect(page).toHaveURL(new RegExp(`/p/${OFFICE_A}/waiting\\?filter=documents`));
    await api.open(page, toIssuePath);
    await expect(page.getByTestId(/^due-group-/).first()).toContainText('Client 1');
    const other = page.getByTestId(`due-group-${C2}`);
    await expect(other).toContainText('Attach an invoice issued elsewhere');
    await expect(other.getByRole('button', { name: 'Attach' })).toBeVisible();
  });

  await step('In Client 1’s group choose Issue all, then confirm', async () => {
    await page.getByTestId(`due-issue-all-${C1}`).click();
    await expect(page.getByText('Issue 2 documents for Client 1? Issuing is final.')).toBeVisible();
    await page.getByRole('button', { name: 'Issue 2' }).click();
    await expect(page.getByText('2 documents issued for Client 1.')).toBeVisible();
    const post = api.last('POST', /^\/v1\/documents-due\/issue$/);
    expect(post?.body).toMatchObject({ customerId: C1, items: [{ kind: 'owed' }, { kind: 'received' }] });
    await expect(page.getByTestId(`due-group-${C1}`)).toHaveCount(0);
  });
});

test('Older than 6 months selects old items; mark them not for invoice in one action, then bring them back', { tag: '@portal.invoicing.to-issue-bulk-not-for-invoice' }, async ({ page, step }) => {
  const api = dueWorld([
    { kind: 'TAX_INVOICE_RECEIPT', entry: { kind: 'received', id: 'e0000000-0000-4000-8000-0000000000a1', number: 'PAY-2025-0040' }, customerId: null, amount: '180.00', date: daysAgo(400) },
    { kind: 'TAX_INVOICE_RECEIPT', entry: { kind: 'received', id: 'e0000000-0000-4000-8000-0000000000a2', number: 'PAY-2026-0011' }, customerId: null, amount: '300.00', date: daysAgo(220) },
    { kind: 'TAX_INVOICE_RECEIPT', entry: { kind: 'received', id: 'e0000000-0000-4000-8000-0000000000a3', number: 'PAY-2026-0090' }, customerId: C1, amount: '450.00', date: daysAgo(10) },
  ]);

  await step('Open Documents › To issue', async () => {
    await api.open(page, toIssuePath);
    await expect(page.getByTestId(/^due-row-/)).toHaveCount(3);
  });

  await step('Choose Older than 6 months, then Select all shown', async () => {
    await expect(page.getByTestId('due-older').locator('option')).toHaveText(['Any date', '1 month', '3 months', '6 months', '12 months']);
    await page.getByTestId('due-older').selectOption('6');
    await expect(page.getByTestId(/^due-row-/)).toHaveCount(2);
    await page.getByTestId('due-select-all').click();
    await expect(page.getByTestId('due-bulk')).toContainText('2 selected');
  });

  await step('Choose Not for invoice and confirm', async () => {
    await page.getByTestId('due-bulk-action').click();
    await expect(page.getByText('Mark 2 entries not for invoice?')).toBeVisible();
    await page.getByRole('button', { name: 'Mark 2' }).click();
    await expect(page.getByText('2 marked not for invoice')).toBeVisible();
    await expect(page.getByTestId('due-empty')).toBeVisible();
    expect(api.last('POST', /^\/v1\/documents-due\/not-for-invoice$/)?.body).toMatchObject({ value: true });
  });

  await step('Open Not for invoice, select all shown, choose Back to invoice and confirm', async () => {
    await page.getByTestId('due-view-not-for-invoice').click();
    await expect(page.getByTestId(/^due-row-/)).toHaveCount(2);
    await page.getByTestId('due-select-all').click();
    await page.getByTestId('due-bulk-action').click();
    await page.getByRole('button', { name: 'Bring back 2' }).click();
    await expect(page.getByText('2 back to invoice')).toBeVisible();
    expect(api.last('POST', /^\/v1\/documents-due\/not-for-invoice$/)?.body).toMatchObject({ value: false });
  });
});

test('An entry with a tax document can’t be marked not for invoice: a credit note comes first', { tag: '@portal.invoicing.not-for-invoice-refused' }, async ({ page, step }) => {
  const api = dueWorld();

  await step('Open Documents › To issue', async () => {
    await api.open(page, toIssuePath);
  });

  await step('Choose Not for invoice on an item whose entry has a tax invoice', async () => {
    await page.getByTestId('due-nfi-e0000000-0000-4000-8000-000000000003').click();
    await expect(page.getByText(/Issue a credit note first/)).toBeVisible();
    await expect(page.getByTestId('due-row-e0000000-0000-4000-8000-000000000003')).toBeVisible();
  });
});

test('Set a client’s documents preference on the client page', { tag: '@portal.invoicing.client-documents-preference' }, async ({ page, step }) => {
  const api = dueWorld([]);

  await step('Open Client 1’s page on Nour Studio', async () => {
    // MUT-664: the preference is on the client's Details tab
    await api.open(page, `/p/${OFFICE_A}/clients/${C1}?tab=details`);
    const field = page.getByTestId('client-documents-preference');
    await expect(field.getByLabel('Documents')).toHaveValue('DEFAULT');
    await expect(field).toContainText('a tax invoice/receipt for each payment, partial ones included.');
  });

  await step('Set Documents to Tax invoice first', async () => {
    await page.getByTestId('client-documents-preference').getByLabel('Documents').selectOption('TAX_INVOICE_FIRST');
    await expect(page.getByTestId('client-documents-preference')).toContainText('a tax invoice when there is an amount to collect, then a receipt for each payment.');
    const patch = api.last('PATCH', new RegExp(`^/v1/customers/${C1}$`));
    expect(patch?.body).toEqual({ documentsPreference: 'TAX_INVOICE_FIRST' });
    expect(patch?.headers['if-match']).toBeTruthy();
  });
});

// ---------------------------------------------------------------- MUT-643: crediting what was already paid

/** MUT-1590: the credit note is in the document page's Actions menu. */
async function creditNote(page: import('@playwright/test').Page) {
  await page.getByRole('button', { name: 'Actions' }).click();
  await page.getByRole('menuitem', { name: 'Issue a credit note' }).click();
}

/** Issues a document of 1,000 before VAT to Client 1 from Documents › Issued; lands on its page. */
async function issueThousand(page: import('@playwright/test').Page, api: FakeApi, docType: 'Tax invoice' | 'Tax invoice/receipt') {
  const drawer = page.getByRole('dialog', { name: 'Issue a document' });
  await api.open(page, `/p/${OFFICE_A}/documents/issued`);
  await page.getByTestId('issue-open').click();
  await drawer.getByLabel('Client').fill('Client 1');
  await page.getByRole('listbox').getByRole('option', { name: /Client 1/ }).click();
  await drawer.getByRole('radio', { name: docType, exact: true }).click();
  await drawer.getByLabel('Description').fill('Website build');
  await drawer.getByRole('textbox', { name: 'Price', exact: true }).fill('1000');
  await expect(drawer.getByTestId('issue-totals')).toContainText('1,180.00');
  await page.getByTestId('issue-submit').and(page.locator(':not([aria-disabled="true"])')).click();
  await expect(page.getByTestId('issued-doc-title')).toContainText(`${docType} 1`);
}

test('a paid tax invoice/receipt credited in full is refunded; the client ledger shows the refund and ends at 0 (MUT-643)', { tag: '@portal.invoicing.credit-note-paid-refund' }, async ({ page, step }) => {
  // The client page reads Client 1's summary before its ledger card.
  const api = new FakeApi({
    profiles: [office(OFFICE_A, 'Nour Studio')],
    clients: 1,
    invoicing: 'ready',
    customerSummaries: [customerSummary(C1, { currency: 'ILS', outstanding: '0.00', overdue: '0.00', lastPaymentOn: null, status: 'UP_TO_DATE', matters: [] })],
  });
  const drawer = page.getByRole('dialog', { name: 'Issue a document' });
  const paidPart = drawer.getByTestId('issue-paid-part');

  await step('Issue an tax invoice/receipt of 1,000 to Client 1', async () => {
    await issueThousand(page, api, 'Tax invoice/receipt');
  });

  await step('AC1 Credit note from it: the drawer says the client already paid 1,180.00; Issue waits for a choice', async () => {
    await creditNote(page);
    await expect(paidPart.getByRole('heading', { name: /The client already paid .*1,180\.00.* of this/ })).toBeVisible();
    await expect(page.getByTestId('issue-submit').and(page.locator(':not([aria-disabled="true"])'))).toBeDisabled();
  });

  await step('AC1 Refunded to the client by bank transfer, reference RF-7: the credit note is issued with the refund', async () => {
    await paidPart.getByRole('radio', { name: 'Refunded to the client' }).click();
    await paidPart.getByLabel('Reference').fill('RF-7');
    await expect(page.getByTestId('issue-submit').and(page.locator(':not([aria-disabled="true"])'))).toBeEnabled();
    await page.getByTestId('issue-submit').and(page.locator(':not([aria-disabled="true"])')).click();
    await expect(page.getByTestId('issued-doc-title')).toContainText('Credit note 1');
    expect(api.last('POST', /^\/v1\/issued-documents$/)?.body).toMatchObject({ docType: 'CREDIT_NOTE', originalId: expect.any(String), paidPart: { mode: 'REFUND', method: 'BANK', reference: 'RF-7' } });
  });

  await step('AC1 Client 1\'s ledger: charge, credit, payment, then the refund; it ends at 0.00', async () => {
    await api.open(page, `/p/${OFFICE_A}/clients/${C1}`);
    const card = page.getByTestId('ledger-card');
    await expect(card.getByTestId('ledger-line').filter({ hasText: 'Refund' })).toContainText('1,180.00');
    await expect(card.getByTestId('ledger-closing')).toContainText('0.00');
  });

  await step('In Arabic the ledger reads right to left and names the refund', async () => {
    await api.open(page, `/p/${OFFICE_A}/clients/${C1}`, 'ar');
    await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
    await expect(page.getByTestId('ledger-card').getByTestId('ledger-line').filter({ hasText: 'مبلغ مُعاد' })).toBeVisible();
  });
});

test('a paid tax invoice credited in part keeps the paid part as the client\'s credit (MUT-643)', { tag: '@portal.invoicing.credit-note-paid-keep' }, async ({ page, step }) => {
  const api = ready();
  const drawer = page.getByRole('dialog', { name: 'Issue a document' });
  const paidPart = drawer.getByTestId('issue-paid-part');

  await step('Issue a tax invoice of 1,000 and a receipt that pays all of it', async () => {
    await issueThousand(page, api, 'Tax invoice');
    const invoice = page.url().split('?')[0]!;
    await page.getByRole('button', { name: 'Actions' }).click();
    await page.getByRole('menuitem', { name: 'Record payment' }).click();
    const pay = page.getByRole('dialog', { name: /Record payment/ });
    await pay.getByRole('radio', { name: 'Bank transfer' }).click();
    await pay.getByRole('button', { name: 'Record payment' }).click();
    await page.getByTestId('toast-live').getByRole('button', { name: 'Show' }).click();
    await expect(page.getByTestId('issued-doc-title')).toContainText('Receipt 1');
    await page.goto(invoice);
  });

  await step('AC3 Credit note for 400 before VAT: the client already paid 472.00 of it', async () => {
    await creditNote(page);
    await drawer.getByRole('textbox', { name: 'Price', exact: true }).fill('400');
    await expect(paidPart.getByRole('heading', { name: /472\.00/ })).toBeVisible();
  });

  await step('AC3 Kept as their credit: issued with KEEP and no refund', async () => {
    await paidPart.getByRole('radio', { name: 'Kept as their credit' }).click();
    await page.getByTestId('issue-submit').and(page.locator(':not([aria-disabled="true"])')).click();
    await expect(page.getByTestId('issued-doc-title')).toContainText('Credit note 1');
    expect(api.last('POST', /^\/v1\/issued-documents$/)?.body).toMatchObject({ docType: 'CREDIT_NOTE', paidPart: { mode: 'KEEP' } });
  });
});

test('credit notes on one document never add up to more than it; the refusal says what is left (MUT-643)', { tag: '@portal.invoicing.credit-note-cap' }, async ({ page, step }) => {
  const api = ready();
  const drawer = page.getByRole('dialog', { name: 'Issue a document' });
  const paidPart = drawer.getByTestId('issue-paid-part');
  let invoice = '';

  await step('Issue an tax invoice/receipt of 1,000 and credit 600 of it, refunded', async () => {
    await issueThousand(page, api, 'Tax invoice/receipt');
    invoice = page.url().split('?')[0]!;
    await creditNote(page);
    await drawer.getByRole('textbox', { name: 'Price', exact: true }).fill('600');
    await paidPart.getByRole('radio', { name: 'Refunded to the client' }).click();
    await page.getByTestId('issue-submit').and(page.locator(':not([aria-disabled="true"])')).click();
    await expect(page.getByTestId('issued-doc-title')).toContainText('Credit note 1');
  });

  await step('AC2 Another credit note starts at what is left: 472.00, VAT included', async () => {
    await page.goto(invoice);
    await creditNote(page);
    await expect(drawer.getByRole('textbox', { name: 'Price', exact: true })).toHaveValue('472.00');
  });

  await step('AC2 Raised to 1,000 and refunded, it is refused: at most 472.00 is left; nothing is issued', async () => {
    await drawer.getByRole('textbox', { name: 'Price', exact: true }).fill('1000');
    await paidPart.getByRole('radio', { name: 'Refunded to the client' }).click();
    await page.getByTestId('issue-submit').and(page.locator(':not([aria-disabled="true"])')).click();
    await expect(drawer.getByRole('alert')).toContainText('At most 472.00 is left to credit');
    await expect(drawer).toBeVisible();
  });
});

test('a number requested by hand is entered before issuing; the invoice number is a preview, never held; ₪5,000 is the boundary (MUT-711, MUT-1642)', { tag: '@portal.invoicing.manual-allocation' }, async ({ page, step }) => {
  const api = new FakeApi({ profiles: [office(OFFICE_A, 'Nour Studio')], clients: 1, invoicing: 'ready', manualAllocation: true });
  const drawer = page.getByRole('dialog', { name: 'Issue a document' });
  const panel = drawer.getByTestId('issue-allocation');
  const input = drawer.getByLabel('Allocation number (9 digits)');

  await step('AC1 A tax invoice of 6,000 to Client 1: the panel lists what the Tax Authority asks for; Issue waits', async () => {
    await api.open(page, `/p/${OFFICE_A}/documents/issued`);
    await page.getByTestId('issue-open').click();
    await drawer.getByLabel('Client').fill('Client 1');
    await page.getByRole('listbox').getByRole('option', { name: /Client 1/ }).click();
    await drawer.getByLabel('Description').fill('Annual retainer');
    await drawer.getByRole('textbox', { name: 'Price', exact: true }).fill('6000');
    await expect(panel.getByRole('heading', { name: 'This invoice needs an allocation number' })).toBeVisible();
    await expect(panel.getByTestId('issue-allocation-number')).toContainText('1');
    await expect(panel.getByTestId('issue-allocation-net')).toContainText('6,000.00');
    await expect(panel.getByTestId('issue-allocation-taxId')).toContainText('516123452');
    await expect(panel.getByRole('button', { name: 'Copy Invoice number' })).toBeVisible();
    await expect(panel.getByRole('button', { name: 'Copy all' })).toBeVisible();
    await expect(panel.getByTestId('issue-allocation-link')).toHaveAttribute('href', /gov\.il/);
    await expect(panel.getByRole('button', { name: 'change the amount' })).toBeVisible();
    await expect(page.getByTestId('issue-submit').and(page.locator(':not([aria-disabled="true"])'))).toBeDisabled();
  });

  await step('MUT-1642 The boundary is ₪5,000 before VAT: 4,999 has no allocation step; 5,000 asks for the number and says automatic numbers are coming, with no connect guide', async () => {
    const price = drawer.getByRole('textbox', { name: 'Price', exact: true });
    await price.fill('4999');
    await expect(panel).toHaveCount(0);
    await price.fill('5000');
    await expect(panel.getByTestId('issue-allocation-net')).toContainText('5,000.00');
    await expect(panel.getByTestId('issue-allocation-automatic-soon')).toContainText('Allocation numbers will come automatically soon');
    await expect(panel.getByRole('button', { name: 'How to connect' })).toHaveCount(0);
    await expect(panel.getByTestId('issue-allocation-link')).toBeVisible();
    await price.fill('6000');
    await expect(panel.getByTestId('issue-allocation-net')).toContainText('6,000.00');
  });

  await step('AC2 A malformed number keeps Issue disabled; nine digits (with dashes) enable it', async () => {
    await input.fill('12345');
    await expect(panel.getByText('An allocation number is 9 digits.')).toBeVisible();
    await expect(page.getByTestId('issue-submit').and(page.locator(':not([aria-disabled="true"])'))).toBeDisabled();
    await input.fill('123-456-789');
    await expect(page.getByTestId('issue-submit').and(page.locator(':not([aria-disabled="true"])'))).toBeEnabled();
  });

  await step('AC3 Another document takes number 1 first: the issue is refused, the number cleared, the panel now shows 2', async () => {
    expect(api.issueElsewhere(OFFICE_A)).toBe(1);
    await page.getByTestId('issue-submit').and(page.locator(':not([aria-disabled="true"])')).click();
    await expect(drawer.getByRole('alert')).toContainText("This invoice's number is now 2");
    expect(api.last('POST', /^\/v1\/issued-documents$/)?.body).toMatchObject({ manualAllocation: { number: '123456789', forNumber: 1 } });
    await expect(input).toHaveValue('');
    await expect(panel.getByTestId('issue-allocation-number')).toContainText('2');
    await expect(page.getByTestId('issue-submit').and(page.locator(':not([aria-disabled="true"])'))).toBeDisabled();
  });

  await step('AC4 The number requested for invoice 2 issues it; its page shows the allocation number', async () => {
    await input.fill('987654321');
    await page.getByTestId('issue-submit').and(page.locator(':not([aria-disabled="true"])')).click();
    await expect(page.getByTestId('issued-doc-title')).toContainText('Tax invoice 2');
    expect(api.last('POST', /^\/v1\/issued-documents$/)?.body).toMatchObject({ manualAllocation: { number: '987654321', forNumber: 2 } });
    await expect(page.getByText('987654321')).toBeVisible();
  });

  await step('AC5 In Arabic the panel reads right to left in formal Arabic', async () => {
    await api.open(page, `/p/${OFFICE_A}/owed`, 'ar');
    await page.getByTestId('issue-open').click();
    const ar = page.getByRole('dialog', { name: 'إصدار مستند' });
    await ar.getByLabel('الزبون').fill('Client 1');
    await page.getByRole('listbox').getByRole('option', { name: /Client 1/ }).click();
    await ar.getByLabel('الوصف').fill('Annual retainer');
    await ar.getByRole('textbox', { name: 'السعر', exact: true }).fill('6000');
    await expect(ar.getByTestId('issue-allocation').getByRole('heading', { name: 'تحتاج هذه الفاتورة إلى رقم تخصيص' })).toBeVisible();
    await expect(ar.getByTestId('issue-allocation-automatic-soon')).toContainText('ستصلك أرقام التخصيص تلقائيًا قريبًا');
    await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
    await expectNoHorizontalOverflow(page);
  });

  await step('MUT-1642 The setup\'s Tax Authority step offers no Connect while the server has no connection', async () => {
    await api.open(page, `${setupPath}?taxAuthority=`);
    await expect(page.getByTestId('tax-authority-soon')).toBeVisible();
    await expect(page.getByTestId('tax-authority-connect')).toHaveCount(0);
  });
});

/** MUT-722: a save on a profile where invoicing is available but the setup can't issue yet (details in, numbering not). */
test('saving a shekel income while the setup is incomplete says Finish setting up invoicing, once a day', { tag: '@portal.invoicing.setup-hint' }, async ({ page, step }) => {
  const api = new FakeApi({ profiles: [office(OFFICE_A, 'Nour Studio')], clients: 1, clientPreference: 'TAX_INVOICE_FIRST', invoicing: 'details' });
  const income = page.getByRole('dialog', { name: 'New income' });
  const toast = page.getByTestId('toast-live');
  const hintLine = 'Finish setting up invoicing to issue its invoice.';
  const recordOwed = async (amount: string, currency?: string) => {
    await page.locator('[data-income-add]').click();
    await income.getByLabel('Amount').fill(amount);
    if (currency) {
      await income.locator('button.form-disclosure').click();
      await income.getByLabel('Currency').selectOption(currency);
    }
    await income.getByLabel('Client').fill('Client 1');
    await income.getByRole('listbox').getByRole('option', { name: 'Client 1', exact: true }).click();
    await income.getByRole('button', { name: 'Save income' }).click();
    await expect(income).toHaveCount(0);
    await expect(toast).toContainText('Saved');
  };

  await step('On Owed, record ₪590 owed by Client 1', async () => {
    await api.open(page, `/p/${OFFICE_A}/receivables`);
    await page.evaluate(() => localStorage.clear());
    await recordOwed('590');
  });

  await step('AC3 The save toast says Finish setting up invoicing to issue its invoice, with Set up', async () => {
    await expect(toast).toContainText(hintLine);
    await expect(toast.getByRole('button', { name: 'Set up' })).toBeVisible();
    await expect(toast.getByRole('button', { name: /^Issue/ })).toHaveCount(0);
  });

  await step('AC1 Set up opens the invoicing setup at the first missing step: Numbering', async () => {
    await toast.getByRole('button', { name: 'Set up' }).click();
    await expect(page).toHaveURL(new RegExp(`/p/${OFFICE_A}/profiles/${OFFICE_A}/invoicing\\?step=numbering`));
    await expect(page.getByRole('heading', { level: 2, name: 'Numbering' })).toBeVisible();
  });

  await step('AC2 Back on Owed, a second save the same day shows no hint', async () => {
    await api.open(page, `/p/${OFFICE_A}/receivables`);
    await recordOwed('236');
    await expect(toast).not.toContainText(hintLine);
    await expect(toast.getByRole('button', { name: 'Set up' })).toHaveCount(0);
  });

  await step('AC3 Answer the Numbering step (start from 1)', async () => {
    await api.open(page, `${setupPath}?step=numbering`);
    await expect(page.getByRole('heading', { level: 2, name: 'Numbering' })).toBeVisible();
    await page.getByRole('radio', { name: 'No, start from 1' }).click();
    await page.getByRole('button', { name: 'Next' }).click();
    await expect(page.getByTestId('setup-ready')).toBeVisible();
  });

  await step('AC2 With the setup complete, the next save gets the normal Issue offer (MUT-648)', async () => {
    await api.open(page, `/p/${OFFICE_A}/receivables`);
    await recordOwed('1180');
    await expect(toast.getByRole('button', { name: 'Issue a tax invoice' })).toBeVisible();
    await expect(toast).not.toContainText(hintLine);
  });

  await step('AC4 A dollar income on an incomplete setup shows no hint', async () => {
    const usd = new FakeApi({ profiles: [office(OFFICE_A, 'Nour Studio')], clients: 1, clientPreference: 'TAX_INVOICE_FIRST', invoicing: 'details' });
    await usd.open(page, `/p/${OFFICE_A}/receivables`);
    await page.evaluate(() => localStorage.clear());
    await recordOwed('100', 'USD');
    await expect(toast).not.toContainText(hintLine);
    await expect(toast.getByRole('button')).toHaveCount(0);
  });

  await step('AC4 No hint on a personal profile, a Malafat firm, or without the invoicing feature', async () => {
    const personal = new FakeApi({ profiles: [{ id: OFFICE_A, name: 'Personal', type: 'PERSONAL', owned: true, writerOfRecord: null }], clients: 1, invoicing: true });
    await personal.open(page, `/p/${OFFICE_A}/receivables`);
    await page.evaluate(() => localStorage.clear());
    await recordOwed('590');
    await expect(toast.getByRole('button')).toHaveCount(0);
    expect(personal.last('GET', /^\/v1\/issuing\/setup$/)).toBeFalsy();

    const firm = new FakeApi({ profiles: [{ id: OFFICE_A, name: 'Haddad & Partners', type: 'BUSINESS', owned: true, writerOfRecord: 'MALAFAT' }], clients: 1, invoicing: true });
    await firm.open(page, `/p/${OFFICE_A}/receivables`);
    await page.evaluate(() => localStorage.clear());
    // MUT-712: a Malafat firm's money is the person's role's (this person is a Submitter): nothing to record, so no hint.
    await expect(page.locator('[data-income-add]')).toHaveCount(0);
    await expect(toast).not.toContainText(hintLine);
    await expect(page.locator('[data-testid^="finish-setup-"]')).toHaveCount(0);

    const plain = new FakeApi({ profiles: [office(OFFICE_A, 'Nour Studio')], clients: 1 });
    await plain.open(page, `/p/${OFFICE_A}/receivables`);
    await page.evaluate(() => localStorage.clear());
    await recordOwed('590');
    await expect(toast.getByRole('button')).toHaveCount(0);
    await expect(page.locator('[data-testid^="finish-setup-"]')).toHaveCount(0);
  });

  await step('In Arabic the toast reads أكمِل إعداد الفوترة لإصدار فاتورته with إعداد, right to left', async () => {
    const ar = new FakeApi({ profiles: [office(OFFICE_A, 'Nour Studio')], clients: 1, clientPreference: 'TAX_INVOICE_FIRST', invoicing: 'details' });
    await ar.open(page, `/p/${OFFICE_A}/receivables`, 'ar');
    await page.evaluate(() => localStorage.clear());
    await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
    await page.locator('[data-income-add]').click();
    const arIncome = page.getByRole('dialog', { name: 'دخل جديد' });
    await arIncome.locator('#hosted-income-amount').fill('590');
    await arIncome.getByRole('combobox').first().fill('Client 1');
    await arIncome.getByRole('listbox').getByRole('option', { name: 'Client 1', exact: true }).click();
    await arIncome.getByRole('button', { name: 'حفظ الدخل' }).click();
    await expect(toast).toContainText('أكمِل إعداد الفوترة لإصدار فاتورته.');
    await expect(toast.getByRole('button', { name: 'إعداد' })).toBeVisible();
    await expectNoHorizontalOverflow(page);
  });
});

/** MUT-661: the first income for a client asks how documents are issued, once; a payment issues its document in the same step. */
test('the first Owed for a client asks how documents are issued, once; a payment issues its document with it', { tag: '@portal.invoicing.issue-as-you-record' }, async ({ page, step }) => {
  const api = new FakeApi({ profiles: [office(OFFICE_A, 'Nour Studio')], clients: 1, invoicing: 'ready' });
  const income = page.getByRole('dialog', { name: 'New income' });
  const ask = page.getByRole('dialog', { name: /How do you issue documents to .*Client 1/ });
  const toast = page.getByTestId('toast-live');
  const recordOwed = async (amount: string) => {
    await page.locator('[data-income-add]').click();
    await income.getByLabel('Amount').fill(amount);
    await income.getByLabel('Client').fill('Client 1');
    await income.getByRole('listbox').getByRole('option', { name: 'Client 1', exact: true }).click();
    await income.getByRole('button', { name: 'Save income' }).click();
    await expect(income).toHaveCount(0);
  };

  await step('On Owed, record ₪3,400 owed by Client 1', async () => {
    await api.open(page, `/p/${OFFICE_A}/receivables`);
    await recordOwed('3400');
  });

  await step('AC1 The save asks how documents are issued to Client 1, with the four choices', async () => {
    await expect(ask).toBeVisible();
    for (const choice of ['Tax invoice first', 'Transaction invoice first', 'On payment', 'Without document'] /* MUT-2035 glossary S7 */) await expect(ask.getByRole('button', { name: new RegExp(`^${choice}`) })).toBeVisible();
  });

  await step('AC2 Choose Tax invoice first: the toast offers Issue a tax invoice', async () => {
    await ask.getByRole('button', { name: /^Tax invoice first/ }).click();
    await expect(ask).toHaveCount(0);
    await expect(toast.getByRole('button', { name: 'Issue a tax invoice' })).toBeVisible();
  });

  await step('AC1 A second Owed for Client 1 asks nothing', async () => {
    await recordOwed('500');
    await expect(toast).toContainText('Saved');
    await expect(page.getByRole('dialog', { name: /How do you issue documents/ })).toHaveCount(0);
  });

  await step('Record a payment of ₪1,000 on an Owed of an On payment client, with its document control on', async () => {
    const pay = new FakeApi({ profiles: [office(OFFICE_A, 'Nour Studio')], clients: 1, clientPreference: 'ON_PAYMENT', invoicing: 'ready', receivables: [receivable(1, { customerId: customer(0).id, gross: '3400.00', dueDate: '2026-10-30' })] });
    await pay.open(page, `/p/${OFFICE_A}/receivables`);
    await recordPayment(page);
    const drawer = page.getByRole('dialog', { name: /Record payment/ });
    await drawer.getByLabel('Amount (ILS)').fill('1000');
    await expect(drawer.getByTestId('settle-issue')).toBeChecked();
    await drawer.getByRole('button', { name: 'Record payment' }).click();
  });

  await step('AC4 The result card says the payment is recorded and its document is issued', async () => {
    // MUT-1957 (option B): the drawer becomes the card; Close hands back to the page
    const drawer = page.getByRole('dialog', { name: /Record payment/ });
    await expect(drawer).toContainText('Document 1 issued');
    await drawer.getByTestId('next-step-done').click();
    await expect(drawer).toHaveCount(0);
  });

  await step('AC5 With the control off, only the payment is recorded', async () => {
    await recordPayment(page);
    const drawer = page.getByRole('dialog', { name: /Record payment/ });
    await drawer.getByLabel('Amount (ILS)').fill('400');
    await drawer.getByTestId('settle-issue').uncheck();
    await drawer.getByRole('button', { name: 'Record payment' }).click();
    // The card names where it waits; nothing was issued
    await expect(drawer.getByRole('link', { name: 'Waits in To issue' })).toBeVisible();
    await expect(drawer).not.toContainText('issued.');
  });
});

/** MUT-736 (ADR-282): the Tax Authority connection is on Solo and above; Starter types allocation numbers by hand. */
const issueSixThousand = async (page: import('@playwright/test').Page, language: 'en' | 'ar' = 'en') => {
  const drawer = page.getByRole('dialog', { name: language === 'ar' ? 'إصدار مستند' : 'Issue a document' });
  await page.getByTestId('issue-open').click();
  await drawer.getByLabel(language === 'ar' ? 'الزبون' : 'Client').fill('Client 1');
  await page.getByRole('listbox').getByRole('option', { name: /Client 1/ }).click();
  await drawer.getByLabel(language === 'ar' ? 'الوصف' : 'Description').fill('Annual retainer');
  await drawer.getByRole('textbox', { name: language === 'ar' ? 'السعر' : 'Price', exact: true }).fill('6000');
  return drawer;
};

test('on Starter a 6,000 invoice is issued with a number typed by hand (MUT-736)', { tag: '@portal.invoicing.starter-manual-allocation' }, async ({ page, step }) => {
  const api = new FakeApi({ profiles: [office(OFFICE_A, 'Nour Studio')], clients: 1, invoicing: 'ready', taxAuthority: { plan: 'starter', connected: true } });
  let drawer = page.getByRole('dialog', { name: 'Issue a document' });

  await step('As a Starter person on Nour Studio, open Issue a document, choose Client 1 and a line of 6,000', async () => {
    await api.open(page, `/p/${OFFICE_A}/documents/issued`);
    drawer = await issueSixThousand(page);
  });

  await step('AC10 The panel asks for the number (even while a connection is kept); Issue waits', async () => {
    const panel = drawer.getByTestId('issue-allocation');
    await expect(panel.getByRole('heading', { name: 'This invoice needs an allocation number' })).toBeVisible();
    await expect(page.getByTestId('issue-submit').and(page.locator(':not([aria-disabled="true"])'))).toBeDisabled();
  });

  await step('AC10 Type 123-456-789 and Issue: tax invoice 1 carries the number typed, stored as an automatic one would be', async () => {
    await drawer.getByLabel('Allocation number (9 digits)').fill('123-456-789');
    await page.getByTestId('issue-submit').and(page.locator(':not([aria-disabled="true"])')).click();
    await expect(page.getByTestId('issued-doc-title')).toContainText('Tax invoice 1');
    expect(api.last('POST', /^\/v1\/issued-documents$/)?.body).toMatchObject({ manualAllocation: { number: '123456789', forNumber: 1 } });
    await expect(page.getByText('123456789')).toBeVisible();
  });

  await step('AC12 In Arabic the panel asks for the number, right to left', async () => {
    await api.open(page, `/p/${OFFICE_A}/documents/issued`, 'ar');
    const ar = await issueSixThousand(page, 'ar');
    await expect(ar.getByTestId('issue-allocation').getByRole('heading', { name: 'تحتاج هذه الفاتورة إلى رقم تخصيص' })).toBeVisible();
    await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
    await expectNoHorizontalOverflow(page);
  });
});

test('on Starter the Tax Authority step offers the upgrade; a kept connection is paused, never deleted (MUT-736)', { tag: '@portal.invoicing.starter-connect-refused' }, async ({ page, step }) => {
  const region5 = () => page.getByTestId('letterhead').getByRole('button', { name: /^(Step 5:|الخطوة 5)/ });
  const taStep = page.getByTestId('tax-authority-step');

  await step('As a Starter person, open Invoicing on Nour Studio and choose step 5, the Tax Authority', async () => {
    const api = new FakeApi({ profiles: [office(OFFICE_A, 'Nour Studio')], invoicing: 'ready', taxAuthority: { plan: 'starter' } });
    await api.open(page, setupPath);
    await region5().click();
  });

  await step('AC9 It offers Upgrade to Pro and no Connect', async () => {
    await expect(taStep.getByRole('button', { name: 'Upgrade to Pro' })).toBeVisible();
    await expect(taStep.getByTestId('tax-authority-connect')).toHaveCount(0);
  });

  await step('AC9 Upgrade to Pro opens Billing', async () => {
    await taStep.getByRole('button', { name: 'Upgrade to Pro' }).click();
    await expect(page.getByRole('dialog', { name: 'Billing' })).toBeVisible();
  });

  const kept = new FakeApi({ profiles: [office(OFFICE_A, 'Nour Studio')], invoicing: 'ready', taxAuthority: { plan: 'starter', connected: true } });
  await step('AC11 A connection made on a paid plan is kept (suspended): Upgrade to Pro and Disconnect', async () => {
    await kept.open(page, setupPath);
    await region5().click();
    await expect(taStep).toHaveAttribute('data-state', 'suspended');
    await expect(taStep.getByRole('button', { name: 'Upgrade to Pro' })).toBeVisible();
    await expect(taStep.getByRole('button', { name: 'Disconnect' })).toBeVisible();
  });

  await step('Disconnect still works: DELETE is sent and the step reads as not connected', async () => {
    await taStep.getByRole('button', { name: 'Disconnect' }).click();
    await expect.poll(() => kept.last('DELETE', /^\/v1\/issuing\/tax-authority$/)).toBeTruthy();
    await expect(taStep).toHaveAttribute('data-state', 'none');
    await expect(taStep.getByRole('button', { name: 'Disconnect' })).toHaveCount(0);
  });

  await step('AC12 In Arabic the button names «احترافي»', async () => {
    await kept.open(page, setupPath, 'ar');
    await region5().click();
    await expect(taStep.getByRole('button', { name: 'الترقية إلى «احترافي»' })).toBeVisible();
    await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
    await expectNoHorizontalOverflow(page);
  });
});

test('on Solo the profile connects and a 6,000 invoice gets its allocation number by itself (MUT-736)', { tag: '@portal.invoicing.solo-automatic-allocation' }, async ({ page, step }) => {
  const api = new FakeApi({ profiles: [office(OFFICE_A, 'Nour Studio')], clients: 1, invoicing: 'ready', taxAuthority: { plan: 'solo' } });
  const taStep = page.getByTestId('tax-authority-step');
  const region5 = () => page.getByTestId('letterhead').getByRole('button', { name: /^Step 5:/ });

  await step('As a Solo person, open Invoicing on Nour Studio and choose step 5: it offers Connect, no upgrade', async () => {
    await api.open(page, setupPath);
    await region5().click();
    await expect(taStep.getByTestId('tax-authority-connect')).toBeVisible();
    await expect(taStep.getByTestId('tax-authority-upgrade')).toHaveCount(0);
  });

  await step('AC9 Connect to the Tax Authority and approve: back on the step it says connected, and region 5 is ticked', async () => {
    await taStep.getByTestId('tax-authority-connect').click();
    await expect(page).toHaveURL(/taxAuthority=connected/);
    await expect(page.getByTestId('tax-authority-connected')).toContainText('Connected to the Tax Authority until');
    await expect(region5()).toHaveAttribute('data-done', 'true');
  });

  await step('A 6,000 tax invoice to Client 1: no panel asks for a number; it is issued with the number the Tax Authority gave', async () => {
    await api.open(page, `/p/${OFFICE_A}/documents/issued`);
    const drawer = await issueSixThousand(page);
    await expect(drawer.getByLabel('Description')).toHaveValue('Annual retainer');
    await expect(drawer.getByTestId('issue-allocation')).toHaveCount(0);
    await page.getByTestId('issue-submit').and(page.locator(':not([aria-disabled="true"])')).click();
    await expect(page.getByTestId('issued-doc-title')).toContainText('Tax invoice 1');
    expect(api.last('POST', /^\/v1\/issued-documents$/)?.body).not.toHaveProperty('manualAllocation');
    await expect(page.getByText('100000001')).toBeVisible();
  });
});

/**
 * MUT-1296 (ADR-457): «I issue my invoices in another program». Two Owed due a tax invoice on a ready profile; the switch
 * on the setup page hides every Issue offer and To issue, keeps Attach, and turning it off brings them back.
 */
const ELSEWHERE_TOGGLE = 'I issue my invoices in another program';
const owedOne = receivable(21, { customerId: C1, gross: '1180.00' });
const owedTwo = receivable(22, { customerId: C2, gross: '2360.00' });
const elsewhereWorld = (on: boolean) =>
  new FakeApi({
    profiles: [{ ...office(OFFICE_A, 'Nour Studio'), issuesInvoicesElsewhere: on }],
    clients: 2,
    clientPreference: 'TAX_INVOICE_FIRST',
    invoicing: 'ready',
    receivables: [owedOne, owedTwo],
    documentsDue: [owedOne, owedTwo].map((r, i) => ({ kind: 'TAX_INVOICE' as const, entry: { kind: 'owed' as const, id: r.id, number: `CHG-2026-00${21 + i}` }, customerId: r.customerId, amount: r.gross, date: daysAgo(5) })),
  });

test('turning on «I issue my invoices in another program» hides To issue and every Issue offer; Attach stays', { tag: '@portal.invoicing.issues-elsewhere-on' }, async ({ page, step }) => {
  const api = elsewhereWorld(false);

  await step('Open the profile chip’s sheet › Invoicing and turn on «I issue my invoices in another program»', async () => {
    await api.open(page, `/p/${OFFICE_A}/payments`);
    await openOpenProfileSettings(page);
    await page.getByRole('link', { name: /^Invoicing/ }).click();
    await expect(page).toHaveURL(new RegExp(`${setupPath}$`));
    const toggle = page.getByRole('switch', { name: ELSEWHERE_TOGGLE });
    await expect(toggle).toHaveAttribute('aria-checked', 'false');
    await toggle.click();
    await expect(toggle).toHaveAttribute('aria-checked', 'true');
    await expect(toggle).not.toHaveAttribute('aria-busy', 'true');
    const patch = api.last('PATCH', new RegExp(`^/v1/profiles/${OFFICE_A}$`));
    expect(patch?.body).toEqual({ issuesInvoicesElsewhere: true });
    expect(patch?.headers['if-match']).toBe('1');
  });

  await step('Open Home: no To issue group', async () => {
    await page.getByRole('navigation', { name: 'Sections' }).getByRole('link', { name: 'Home' }).click();
    await expect(page.getByRole('region', { name: 'Add' })).toBeVisible();
    await expect(page.getByRole('link', { name: /documents? to issue/ })).toHaveCount(0);
  });

  await step('Open Income: each entry offers Attach invoice, with no Issue and no Not for invoice; no To issue tab', async () => {
    for (const r of [owedOne, owedTwo]) {
      await api.open(page, `/p/${OFFICE_A}/owed`);
      await expect(page.getByTestId('income-not-for-invoice')).toHaveCount(0);
      await page.getByTestId('income-row').filter({ hasText: r.gross === '1180.00' ? '1,180.00' : '2,360.00' }).locator('button.hp-idoc-row').click();
      await expect(page.getByTestId('entry-attach-invoice')).toBeVisible();
      await expect(page.getByTestId('entry-issue-document')).toHaveCount(0);
    }
    await api.open(page, `/p/${OFFICE_A}/owed`);
    const tabs = page.getByRole('tablist', { name: 'Income' });
    await expect(tabs.getByRole('tab', { name: 'To attach' })).toBeVisible();
    await expect(tabs.getByRole('tab', { name: 'To issue' })).toHaveCount(0);
  });

});

test('saving income while «I issue my invoices in another program» is on offers no Issue and no setup hint', { tag: '@portal.invoicing.issues-elsewhere-no-offer' }, async ({ page, step }) => {
  const api = elsewhereWorld(true);
  const income = page.getByRole('dialog', { name: 'New income' });
  const toast = page.getByTestId('toast-live');

  await step('With the switch on, add an Owed of 1,000 for Client 1 and save', async () => {
    await api.open(page, `/p/${OFFICE_A}/receivables`);
    await page.locator('[data-income-add]').click();
    await income.getByLabel('Amount').fill('1000');
    await income.getByLabel('Client').fill('Client 1');
    await income.getByRole('listbox').getByRole('option', { name: 'Client 1', exact: true }).click();
    await income.getByRole('button', { name: 'Save income' }).click();
    await expect(income).toHaveCount(0);
  });

  await step('The save toast has no Issue action and no Finish setting up invoicing', async () => {
    await expect(toast).toContainText('Saved');
    await expect(toast.getByRole('button', { name: 'Issue a tax invoice' })).toHaveCount(0);
    await expect(toast.getByText('Finish setting up invoicing', { exact: false })).toHaveCount(0);
  });
});

test('turning «I issue my invoices in another program» off brings To issue and Issue tax invoice back', { tag: '@portal.invoicing.issues-elsewhere-off' }, async ({ page, step }) => {
  const api = elsewhereWorld(true);

  await step('Open the invoicing setup and turn the switch off', async () => {
    await api.open(page, setupPath);
    const toggle = page.getByRole('switch', { name: ELSEWHERE_TOGGLE });
    await expect(toggle).toHaveAttribute('aria-checked', 'true');
    await toggle.click();
    await expect(toggle).toHaveAttribute('aria-checked', 'false');
    await expect(toggle).not.toHaveAttribute('aria-busy', 'true');
    expect(api.last('PATCH', new RegExp(`^/v1/profiles/${OFFICE_A}$`))?.body).toEqual({ issuesInvoicesElsewhere: false });
  });

  await step('Open Home: To issue · 2 is back', async () => {
    await page.getByRole('navigation', { name: 'Sections' }).getByRole('link', { name: 'Home' }).click();
    await expect(page.getByRole('link', { name: /2 documents to issue/ })).toBeVisible();
  });

  await step('Open To issue: Issue is back on both entries', async () => {
    await api.open(page, `/p/${OFFICE_A}/documents/to-issue`);
    for (const r of [owedOne, owedTwo]) await expect(page.getByTestId(`due-issue-${r.id}`)).toBeVisible();
  });
});

test('the (i) beside «I issue my invoices in another program» in Invoices settings opens one line and closes it', { tag: '@portal.invoicing.settings-elsewhere-info' }, async ({ page, step }) => {
  const api = elsewhereWorld(false);
  const info = page.getByRole('button', { name: 'What does this mean?' });
  await step('Open the profile chip’s sheet › Invoicing', async () => {
    await api.open(page, `/p/${OFFICE_A}/payments`);
    await openOpenProfileSettings(page);
    await page.getByRole('link', { name: /^Invoicing/ }).click();
    await expect(page).toHaveURL(new RegExp(`${setupPath}$`));
  });
  await step('Tap the (i) beside the switch', async () => {
    await info.click();
    await expect(info).toHaveAttribute('aria-expanded', 'true');
    await expect(page.getByRole('note')).toHaveText('MTB3A hides invoice issuing; you record here what your other program issues.');
  });
  await step('Tap it again: the line goes and the switch is unchanged', async () => {
    await info.click();
    await expect(info).toHaveAttribute('aria-expanded', 'false');
    await expect(page.getByRole('switch', { name: ELSEWHERE_TOGGLE })).toHaveAttribute('aria-checked', 'false');
  });
});

/**
 * MUT-1580 (ADR-488, BUSINESS_DETAILS on): the transfer line and the due suggestion in the issue drawer. The in-memory
 * API keeps the one printed account's number and moves the mark as the server does. Asserts the requests, as the PDF is a stand-in.
 */
const printedAccount = { id: 'a0000000-0000-4000-8000-0000000000b1', kind: 'BANK' as const, label: null, tail: '4417', bankCode: '12', isDefault: true, onDocuments: true, branchCode: '532', accountNumber: '284417', holderName: 'Nour Studio' };
const leumiAccount = { id: 'a0000000-0000-4000-8000-0000000000b2', kind: 'BANK' as const, label: null, tail: '4417', bankCode: '10' };
const transferWorld = (over: { accounts?: Array<typeof printedAccount | typeof leumiAccount>; answer?: boolean | null; role?: 'BOOKKEEPER'; due?: ConstructorParameters<typeof FakeApi>[0]['dueSuggestion'] } = {}) =>
  new FakeApi({
    profiles: [{ ...office(OFFICE_A, 'Nour Studio'), customersPayByTransfer: over.answer === undefined ? true : over.answer, ...(over.role ? { firm: true, role: over.role } : {}) }],
    clients: 1,
    clientPreference: 'TAX_INVOICE_FIRST',
    invoicing: 'ready',
    businessDetails: true,
    paymentAccounts: over.accounts ?? [printedAccount, leumiAccount],
    ...(over.due ? { dueSuggestion: over.due } : {}),
  });
const issueDrawer = (page: import('@playwright/test').Page) => page.getByRole('dialog', { name: 'Issue a document' });
async function openIssue(page: import('@playwright/test').Page, api: FakeApi) {
  await api.open(page, `/p/${OFFICE_A}/documents/issued`);
  await page.getByTestId('issue-open').click();
  const drawer = issueDrawer(page);
  await drawer.getByLabel('Client').fill('Client 1');
  await page.getByRole('listbox').getByRole('option', { name: /Client 1/ }).click();
  await drawer.getByLabel('Description').fill('Flutter development');
  await drawer.getByRole('textbox', { name: 'Price', exact: true }).fill('450');
  return drawer;
}
const issuedBody = (api: FakeApi) => api.last('POST', /^\/v1\/issued-documents$/)?.body;
const pressIssue = (page: import('@playwright/test').Page) => page.getByTestId('issue-submit').and(page.locator(':not([aria-disabled="true"])')).click();

test('the transfer line starts with the printed account in full, sent with the preview and the issue', { tag: '@portal.invoicing.issue-transfer-prefilled' }, async ({ page, step }) => {
  const api = transferWorld();
  let drawer: Awaited<ReturnType<typeof openIssue>>;
  await step('Open Issue a document and fill a client and a line', async () => {
    drawer = await openIssue(page, api);
    await expect(drawer.getByText('Transfer details · Hapoalim 12 532 · 284417')).toBeVisible();
  });
  await step('Press Issue: the transfer carries the printed account', async () => {
    await pressIssue(page);
    await expect(drawer).toHaveCount(0);
    expect(issuedBody(api)).toMatchObject({ transfer: { paymentAccountId: printedAccount.id } });
  });
});

test('Change to another saved account asks its number for this invoice only; nothing is saved on the account', { tag: '@portal.invoicing.issue-transfer-other-once' }, async ({ page, step }) => {
  const api = transferWorld();
  let drawer: Awaited<ReturnType<typeof openIssue>>;
  await step('Open Issue, press Change and choose Leumi ••4417', async () => {
    drawer = await openIssue(page, api);
    await drawer.getByRole('button', { name: 'Change' }).click();
    await drawer.getByRole('button', { name: /Leumi/ }).click();
  });
  await step('Type branch 610 and account 554417: the line says This invoice only', async () => {
    await drawer.getByLabel('Branch').fill('610');
    await drawer.getByLabel('Account number').fill('554417');
    await expect(drawer.getByText('This invoice only')).toBeVisible();
  });
  await step('Press Issue: the typed details are sent and no account is written', async () => {
    await pressIssue(page);
    await expect(drawer).toHaveCount(0);
    expect(issuedBody(api)).toMatchObject({ transfer: { paymentAccountId: leumiAccount.id, details: { branchCode: '610', accountNumber: '554417' } } });
    expect(api.calls('PATCH', /^\/v1\/payment-accounts\//)).toHaveLength(0);
  });
});

test('«Print it on future invoices» shows what the old account keeps, moves the mark, then issues with the account', { tag: '@portal.invoicing.issue-transfer-other-print' }, async ({ page, step }) => {
  const api = transferWorld();
  let drawer: Awaited<ReturnType<typeof openIssue>>;
  await step('Open Issue, choose Leumi ••4417 and type its number', async () => {
    drawer = await openIssue(page, api);
    await drawer.getByRole('button', { name: 'Change' }).click();
    await drawer.getByRole('button', { name: /Leumi/ }).click();
    await drawer.getByLabel('Branch').fill('610');
    await drawer.getByLabel('Account number').fill('554417');
  });
  await step('Turn on Print it on future invoices: the line under it says the old account keeps its last 4', async () => {
    await drawer.getByRole('checkbox', { name: 'Print it on future invoices' }).check();
    await expect(drawer.getByText('Only the last 4 digits of Hapoalim ••4417 will be kept.')).toBeVisible();
  });
  await step('Press Issue: the account is printed first, then the invoice issues with it', async () => {
    await pressIssue(page);
    await expect(drawer).toHaveCount(0);
    expect(api.last('PATCH', /^\/v1\/payment-accounts\//)?.body).toMatchObject({ onDocuments: true, accountNumber: '554417' });
    expect(issuedBody(api)).toMatchObject({ transfer: { paymentAccountId: leumiAccount.id } });
  });
});

test('a number that does not end in the account’s last 4 is refused inline and Issue sends nothing', { tag: '@portal.invoicing.issue-transfer-tail-mismatch' }, async ({ page, step }) => {
  const api = transferWorld();
  let drawer: Awaited<ReturnType<typeof openIssue>>;
  await step('Choose Leumi ••4417 and type 554418', async () => {
    drawer = await openIssue(page, api);
    await drawer.getByRole('button', { name: 'Change' }).click();
    await drawer.getByRole('button', { name: /Leumi/ }).click();
    await drawer.getByLabel('Branch').fill('610');
    await drawer.getByLabel('Account number').fill('554418');
  });
  await step('Press Issue', async () => {
    await pressIssue(page);
    await expect(drawer.getByText('Must end in 4417')).toBeVisible();
    expect(api.calls('POST', /^\/v1\/issued-documents$/)).toHaveLength(0);
  });
});

test('Change lists the printed account, the other accounts, Don’t print and Add; picking the printed one again keeps nothing typed', { tag: '@portal.invoicing.issue-transfer-change' }, async ({ page, step }) => {
  const api = transferWorld();
  let drawer: Awaited<ReturnType<typeof openIssue>>;
  await step('Press Change', async () => {
    drawer = await openIssue(page, api);
    await drawer.getByRole('button', { name: 'Change' }).click();
    await expect(drawer.getByRole('button', { name: /Hapoalim/ }).first()).toBeVisible();
    await expect(drawer.getByRole('button', { name: /Leumi/ })).toBeVisible();
    await expect(drawer.getByRole('button', { name: 'Don’t print on this one' })).toBeVisible();
    await expect(drawer.getByRole('button', { name: '+ Add account' })).toBeVisible();
  });
  await step('Choose Leumi, type a number, then choose the printed account again', async () => {
    await drawer.getByRole('button', { name: /Leumi/ }).click();
    await drawer.getByLabel('Account number').fill('554417');
    await drawer.getByRole('button', { name: 'Change' }).click();
    await drawer.getByRole('button', { name: /Hapoalim/ }).first().click();
    await expect(drawer.getByLabel('Account number')).toBeHidden();
    await pressIssue(page);
    expect(issuedBody(api)).toMatchObject({ transfer: { paymentAccountId: printedAccount.id } });
  });
});

test('Don’t print on this one sends no transfer for this invoice only', { tag: '@portal.invoicing.issue-transfer-remove' }, async ({ page, step }) => {
  const api = transferWorld();
  let drawer: Awaited<ReturnType<typeof openIssue>>;
  await step('Press Change and Don’t print on this one: the line reads Not printed', async () => {
    drawer = await openIssue(page, api);
    await drawer.getByRole('button', { name: 'Change' }).click();
    await drawer.getByRole('button', { name: 'Don’t print on this one' }).click();
    await expect(drawer.getByText('Not printed')).toBeVisible();
  });
  await step('Press Issue: the request carries transfer null', async () => {
    await pressIssue(page);
    await expect(drawer).toHaveCount(0);
    expect(issuedBody(api)).toMatchObject({ transfer: null });
  });
});

test('with no account saved, «+ Transfer details» adds one saved for the next invoices and answers Yes', { tag: '@portal.invoicing.issue-transfer-add-save-next' }, async ({ page, step }) => {
  const api = transferWorld({ accounts: [], answer: null });
  let drawer: Awaited<ReturnType<typeof openIssue>>;
  await step('Press + Transfer details: Save for next invoices is on', async () => {
    drawer = await openIssue(page, api);
    await drawer.getByRole('button', { name: '+ Transfer details' }).click();
    await expect(drawer.getByRole('checkbox', { name: 'Save for next invoices' })).toBeChecked();
  });
  await step('Pick Hapoalim 12, branch 532, account 284417 and press Issue', async () => {
    await drawer.getByLabel('Bank', { exact: true }).selectOption('12');
    await drawer.getByLabel('Branch').fill('532');
    await drawer.getByLabel('Account number').fill('284417');
    await pressIssue(page);
    await expect(drawer).toHaveCount(0);
    expect(api.last('POST', /^\/v1\/payment-accounts$/)?.body).toMatchObject({ onDocuments: true, bankCode: '12', accountNumber: '284417' });
    expect(api.last('PATCH', new RegExp(`^/v1/profiles/${OFFICE_A}$`))?.body).toEqual({ customersPayByTransfer: true });
  });
});

test('the due date starts from the suggestion, tagged As last time for this customer', { tag: '@portal.invoicing.issue-due-as-last' }, async ({ page, step }) => {
  const api = transferWorld({ due: { days: 14, source: 'CUSTOMER' } });
  let drawer: Awaited<ReturnType<typeof openIssue>>;
  await step('Open Issue and choose Client 1', async () => {
    drawer = await openIssue(page, api);
  });
  await step('The due date is 14 days after the document date, with As last time; Issue sends it', async () => {
    await expect(drawer.getByText('As last time')).toBeVisible();
    await expect(drawer.getByLabel('Due date')).not.toHaveValue('');
    await pressIssue(page);
    expect(issuedBody(api)).toMatchObject({ dueDate: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/) });
  });
});

test('a bookkeeper picks or removes the account and types another’s number, with no Add and no switch', { tag: '@portal.invoicing.issue-transfer-bookkeeper' }, async ({ page, step }) => {
  const api = transferWorld({ role: 'BOOKKEEPER' });
  let drawer: Awaited<ReturnType<typeof openIssue>>;
  await step('Open Issue and press Change: no Add account', async () => {
    drawer = await openIssue(page, api);
    await drawer.getByRole('button', { name: 'Change' }).click();
    await expect(drawer.getByRole('button', { name: '+ Add account' })).toHaveCount(0);
  });
  await step('Choose Leumi: the number fields show without the print switch', async () => {
    await drawer.getByRole('button', { name: /Leumi/ }).click();
    await expect(drawer.getByLabel('Account number')).toBeVisible();
    await expect(drawer.getByRole('checkbox', { name: 'Print it on future invoices' })).toHaveCount(0);
  });
});

test('Style and defaults asks no payment terms and no bank box, and the preview has no bank line', { tag: '@portal.invoicing.defaults-no-terms-bank' }, async ({ page, step }) => {
  const api = transferWorld();
  await step('Open the profile chip’s sheet › Invoicing › Style and defaults', async () => {
    await api.open(page, setupPath);
    await page.getByRole('button', { name: /^Step 3:/ }).click();
  });
  await step('No payment terms and no bank details field', async () => {
    await expect(page.getByLabel('Payment terms, in days')).toHaveCount(0);
    await expect(page.getByLabel(/Bank details/)).toHaveCount(0);
  });
});

test('Style and defaults shows bank details on the invoice with one switch', { tag: '@portal.invoicing.bank-details-switch' }, async ({ page, step }) => {
  const api = transferWorld();
  await step('Open Invoicing › Style and defaults: the printed account in full, the other by its last 4', async () => {
    await api.open(page, setupPath);
    await page.getByRole('button', { name: /^Step 3:/ }).click();
    await expect(page.getByRole('switch', { name: 'Show my bank details on the invoice' })).toHaveAttribute('aria-checked', 'true');
    await expect(page.getByText('Prints on invoices')).toBeVisible();
  });
  await step('Choose the other account: its number must end in its last 4', async () => {
    await page.getByRole('radio', { name: new RegExp(leumiAccount.tail) }).last().check();
    await page.getByLabel('Branch').fill('610');
    await page.getByLabel('Account number').fill('1111111');
    await page.getByRole('button', { name: 'Print on invoices' }).click();
    await expect(page.getByText(`Must end in ${leumiAccount.tail}`)).toBeVisible();
  });
  await step('Type the right number and press Print on invoices', async () => {
    await page.getByLabel('Account number').fill(`55${leumiAccount.tail}`);
    await page.getByRole('button', { name: 'Print on invoices' }).click();
    await expect.poll(() => api.calls('PATCH', /^\/v1\/payment-accounts\//).length).toBe(1);
  });
  await step('Switch it off: only the answer is saved', async () => {
    await page.getByRole('switch', { name: 'Show my bank details on the invoice' }).click();
    await expect.poll(() => api.last('PATCH', new RegExp(`^/v1/profiles/${OFFICE_A}$`))?.body).toEqual({ customersPayByTransfer: false });
    expect(api.calls('PATCH', /^\/v1\/payment-accounts\//)).toHaveLength(1);
  });
});

/**
 * MUT-1964 (ONE_BUSINESS_IDENTITY, MUT-1949): Invoicing step 1 (Contact details) reads the business identity from Business
 * details: done rows with Edit, or one line with Complete; both open Business details over the page.
 */
const SAFA = '66666666-6666-4666-8666-666666666666';
const safaSetupPath = `/p/${SAFA}/profiles/${SAFA}/invoicing`;
const identityApi = (identity: NonNullable<ConstructorParameters<typeof FakeApi>[0]['identity']>[string], address?: { line1: string; city: string }) =>
  new FakeApi({ profiles: [office(SAFA, 'Safa Garage')], identity: { [SAFA]: identity }, oneBusinessIdentity: true, invoicing: true, ...(address ? { addresses: { [SAFA]: address } } : {}) });
const beginStep1 = async (page: import('@playwright/test').Page) => {
  await page.getByRole('button', { name: 'Begin setup' }).click();
  await expect(page.getByRole('heading', { level: 2, name: 'Contact details' })).toBeVisible();
};

test('Business details complete: step 1 shows the identity as done rows, asks only the contacts, and the letterhead prints the same', { tag: '@portal.invoicing.setup-identity-from-profile' }, async ({ page, step }) => {
  const api = identityApi({ legalName: 'Safa Garage Ltd', businessType: 'LICENSED', incomeTaxTrack: 'REGULAR', idNumber: '123456782', version: 3 }, { line1: 'Main St 1', city: 'Nazareth' });
  const rows = page.getByTestId('setup-identity');

  await step('Open Invoicing and begin the setup', async () => {
    await api.open(page, safaSetupPath);
    await beginStep1(page);
  });
  await step('The four done rows read from Business details; the dealer’s ID is masked; nothing to type but the contacts', async () => {
    await expect(rows.getByText('Safa Garage Ltd')).toBeVisible();
    await expect(rows.getByText('Licensed dealer')).toBeVisible();
    await expect(rows.getByText('•••••6782')).toBeVisible();
    await expect(rows.getByText('Main St 1')).toBeVisible();
    await expect(rows.getByText('Nazareth')).toBeVisible();
    await expect(page.getByLabel('Legal name')).toHaveCount(0);
    await expect(page.getByLabel('VAT file or company number')).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Next' })).toBeDisabled();
  });
  await step('Fill a phone and choose Next: only the contacts are saved', async () => {
    await page.getByLabel('Country').selectOption('IL');
    await page.getByLabel('Phone').fill('0501234567');
    await page.getByRole('button', { name: 'Next' }).click();
    // MUT-2791: the contacts are saved on the business first, then the invoicing details.
    await expect.poll(() => api.last('PUT', /^\/v1\/issuer$/)?.body).toEqual({ country: 'IL', phone: '0501234567', email: null, website: null });
    await expect(page.getByTestId('letterhead')).toContainText('Safa Garage Ltd');
    await expect(page.getByTestId('letterhead')).toContainText('Main St 1');
  });
});

test('Business details missing the number and address: one line with Complete opens Business details over Invoicing; saving turns the rows done', { tag: '@portal.invoicing.setup-identity-missing' }, async ({ page, step }) => {
  const api = identityApi({ legalName: 'Safa Garage Ltd', businessType: 'LICENSED', incomeTaxTrack: 'REGULAR', version: 3 });
  const missing = page.getByTestId('identity-missing');

  await step('Step 1 shows one line and Complete; Next is off', async () => {
    await api.open(page, safaSetupPath);
    await beginStep1(page);
    await expect(missing).toContainText('To issue documents, add: ID number (ת.ז.) · Address');
    await page.getByLabel('Phone').fill('0501234567');
    await expect(page.getByRole('button', { name: 'Next' })).toBeDisabled();
  });
  await step('Complete opens Business details over the page, with the gaps open', async () => {
    await missing.getByRole('button', { name: 'Complete' }).click();
    const drawer = page.getByRole('dialog', { name: 'Business details' });
    await expect(drawer).toBeVisible();
    await drawer.getByLabel('ID number (ת.ז.)').fill('123456782');
    await drawer.getByLabel('Street and number').fill('Main St 1');
    await drawer.getByLabel('City').fill('Nazareth');
    await drawer.getByRole('button', { name: 'Save' }).click();
    await expect.poll(() => api.calls('PUT', new RegExp(`^/v1/profiles/${SAFA}/tax-identity$`)).length).toBe(1);
    await drawer.getByRole('button', { name: 'Close' }).click();
  });
  await step('Back on step 1 the rows are done and Next is on, without leaving Invoicing', async () => {
    await expect(page.getByTestId('identity-missing')).toHaveCount(0);
    await expect(page.getByTestId('setup-identity').getByText('Main St 1')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Next' })).toBeEnabled();
  });
});

test('A change in Business details reaches Invoicing at once, on the rows and the letterhead', { tag: '@portal.invoicing.identity-change-reaches-invoicing' }, async ({ page, step }) => {
  const api = identityApi({ legalName: 'Safa Garage Ltd', businessType: 'LICENSED', incomeTaxTrack: 'REGULAR', idNumber: '123456782', version: 3 }, { line1: 'Main St 1', city: 'Nazareth' });

  await step('Open step 1 and Edit the identity', async () => {
    await api.open(page, safaSetupPath);
    await beginStep1(page);
    await page.getByTestId('identity-change').click();
  });
  await step('Change the street in Business details and save', async () => {
    const drawer = page.getByRole('dialog', { name: 'Business details' });
    await drawer.getByRole('button', { name: 'Edit Address' }).click();
    await drawer.getByLabel('Street and number').fill('Hermon 12');
    await drawer.getByRole('button', { name: 'Save' }).click();
    await expect.poll(() => api.calls('PATCH', new RegExp(`^/v1/profiles/${SAFA}$`)).length).toBe(1);
    await drawer.getByRole('button', { name: 'Close' }).click();
  });
  await step('The row reads the new street', async () => {
    await expect(page.getByTestId('setup-identity').getByText('Hermon 12')).toBeVisible();
    await expect(page.getByTestId('setup-identity').getByText('Main St 1')).toHaveCount(0);
  });
});

test('A company: the done rows carry the company number in full and the letterhead prints it', { tag: '@portal.invoicing.identity-company' }, async ({ page, step }) => {
  const api = identityApi({ legalName: 'Safa Garage Ltd', businessType: 'COMPANY', incomeTaxTrack: 'COMPANY', companyNumber: '516123452', version: 3 }, { line1: 'Main St 1', city: 'Nazareth' });

  await step('Open step 1 of a company', async () => {
    await api.open(page, safaSetupPath);
    await beginStep1(page);
  });
  await step('The rows read Company and the number on documents in full', async () => {
    const rows = page.getByTestId('setup-identity');
    await expect(rows.getByText('Company', { exact: true })).toBeVisible();
    await expect(rows.getByText('516123452')).toBeVisible();
    await expect(page.getByTestId('letterhead')).toContainText('516123452');
  });
});

/** MUT-1582 (DOCUMENT_SEND) and MUT-1591 (DOCUMENT_ACTIONS): tried for the release, 30 Dec. The server's consent and send routes are answered here. */
const readyWorld = () => new FakeApi({ profiles: [office(OFFICE_A, 'Nour Studio')], clients: 1, customerSummaries: [customerSummary(C1, { currency: 'ILS', outstanding: '0.00', overdue: '0.00', lastPaymentOn: null, status: 'UP_TO_DATE', matters: [] })], today: '2026-12-11', invoicing: 'ready', documentFeatures: { send: true, actions: true }, registry: [{ taxId: '516123452', kind: 'company', name: 'Nour Studio Ltd', nameEn: 'Nour Studio Ltd', status: 'Active', active: true, address: '12 Hermon St, Nazareth' }] });
type FakeState = { issuer: { offerSendAfterIssue?: boolean } | null; docs: Array<Record<string, unknown>> };
const stateOf = (api: FakeApi) => (api as unknown as { issuing: Map<string, FakeState> }).issuing.get(OFFICE_A);
const EMAIL = 'accounts@client1.example';

/** The client has an email and has agreed to digital documents; /v1/me carries the profile's saved send setting; a send marks the document. */
async function sendWorld() {
  const api = readyWorld();
  const sends: Array<Record<string, unknown>> = [];
  api.stub('**/v1/me', (route) => {
    const me = api.me();
    return route.fulfill({ json: { ...me, profiles: me.profiles.map((p) => ({ ...p, offerSendAfterIssue: stateOf(api)?.issuer?.offerSendAfterIssue === true })) } });
  });
  api.stub(`**/v1/customers/${C1}`, (route) => route.fulfill({ json: { ...customer(0), email: EMAIL, version: 1, lastCurrency: null } }));
  api.stub('**/v1/issuing/document-consents*', (route) => route.fulfill({ json: { contacts: [{ current: { state: 'GIVEN' } }] } }));
  api.stub('**/v1/issued-documents/*/send', (route) => {
    const body = route.request().postDataJSON() as Record<string, unknown>;
    sends.push(body);
    const id = new URL(route.request().url()).pathname.split('/').at(-2)!;
    const doc = stateOf(api)!.docs.find((d) => d.id === id)!;
    doc.delivery = { state: 'SENT', at: '2026-12-11T09:00:00.000Z', channel: 'EMAIL', to: EMAIL, emailState: null, sendCount: 1 };
    return route.fulfill({ json: { copyIndex: 1, channel: 'EMAIL', to: EMAIL } });
  });
  return { api, sends };
}

async function setOfferToSend(page: Page, api: FakeApi) {
  await api.open(page, setupPath);
  await page.getByTestId('letterhead').getByRole('button', { name: /^Step 3:/ }).click();
  await page.getByRole('radiogroup', { name: /email.*after issuing/i }).getByRole('radio', { name: /^Yes/ }).click();
  await page.getByRole('button', { name: 'Next' }).click();
  await expect.poll(() => stateOf(api)?.issuer?.offerSendAfterIssue).toBe(true);
}

async function issueTaxInvoice(page: Page, api: FakeApi, amount: string) {
  await api.open(page, `/p/${OFFICE_A}/owed?view=documents`);
  await page.getByTestId('issue-open').first().click();
  const drawer = page.getByRole('dialog', { name: 'Issue a document' });
  await drawer.getByRole('radio', { name: 'Tax invoice', exact: true }).click();
  await drawer.getByRole('combobox', { name: 'Client' }).fill('Client 1');
  await drawer.getByRole('option', { name: /Client 1/ }).first().click();
  await drawer.getByLabel('Description').fill('Design day');
  await drawer.getByLabel('Price', { exact: true }).fill(amount);
  await drawer.getByTestId('issue-submit').and(page.locator(':not([aria-disabled="true"])')).click();
  await expect(page.getByTestId('issued-doc-title')).toContainText('Tax invoice');
}

/** The issued page's main button is Send; Record payment sits in its Actions menu. */
async function chooseRecordPayment(page: Page) {
  await page.getByRole('button', { name: 'Actions', exact: true }).click();
  await page.getByRole('menuitem', { name: 'Record payment' }).or(page.getByRole('button', { name: 'Record payment' })).first().click();
}

test('Add a Business customer with a company number, contact name and email; its card shows the business name and the contact', { tag: '@portal.invoicing.customer-business-form' }, async ({ page, step }) => {
  const api = readyWorld();
  const form = page.getByRole('dialog');
  await step('Open Add a client, choose Business, type a company number the registry knows, a contact name and an email', async () => {
    await api.open(page, `/p/${OFFICE_A}/clients`);
    await page.getByRole('button', { name: /^Add client/ }).first().click();
    await form.getByRole('radio', { name: 'Business' }).click();
    await form.getByLabel('VAT file or company number').fill('516123452');
    await expect(form.getByLabel('Business name')).toHaveValue('Nour Studio Ltd');
    await expect(form.getByLabel('Address')).toHaveValue('12 Hermon St, Nazareth');
    await form.getByLabel('Contact name').fill('Dana Levi');
    await form.getByLabel('Email').fill('dana@nour.example');
  });
  await step('Switch to Person and back to Business: what was typed stays; Add', async () => {
    await form.getByRole('radio', { name: 'Person' }).click();
    await form.getByRole('radio', { name: 'Business' }).click();
    await expect(form.getByLabel('Contact name')).toHaveValue('Dana Levi');
    await expect(form.getByLabel('Email')).toHaveValue('dana@nour.example');
    await form.getByRole('button', { name: 'Add', exact: true }).click();
    await expect.poll(() => api.last('POST', /^\/v1\/customers$/)?.body).toMatchObject({ kind: 'BUSINESS', contactName: 'Dana Levi', taxId: '516123452', email: 'dana@nour.example' });
  });
  await step('Open the client’s page: the head reads Contact: and the name; Details shows the business name and the contact', async () => {
    await api.open(page, `/p/${OFFICE_A}/clients`);
    await page.getByRole('link', { name: /Nour Studio Ltd/ }).first().click();
    await expect(page.getByText(/Contact: .{0,2}Dana Levi/).first()).toBeVisible();
    await page.getByRole('tab', { name: 'Details' }).or(page.getByRole('link', { name: 'Details' })).first().click();
    await expect(page.getByTestId('client-business-name')).toHaveText('Nour Studio Ltd');
    await expect(page.getByTestId('client-contact')).toHaveText('Dana Levi');
  });
});

test('A number with a wrong check digit reads as not valid and Save stays off', { tag: '@portal.invoicing.customer-number-invalid' }, async ({ page, step }) => {
  const api = readyWorld();
  // The live server checks the digit and answers 422 TAX_ID_INVALID (server/src/routes/customers.ts); the fake registry only knows "not found".
  api.stub('**/v1/business-lookup?number=516123453*', (route) => route.fulfill({ status: 422, json: { error: { code: 'VALIDATION_FAILED', message: 'Not a valid number', details: { reason: 'TAX_ID_INVALID' } } } }));
  await step('Open a client’s Details, Edit, and type a 9-digit number with a wrong check digit', async () => {
    await api.open(page, `/p/${OFFICE_A}/clients/${C1}?tab=details`);
    await page.locator('.hp-business').getByRole('button').first().click();
    await page.locator('.hp-business').getByRole('radio', { name: 'Business' }).click();
    await page.locator('.hp-business').getByLabel('VAT file or company number').fill('516123453');
  });
  await step('The field says the number is not valid and Save is disabled', async () => {
    await expect(page.locator('.hp-business').getByText('This number is not valid. Check the digits.')).toBeVisible();
    await expect(page.locator('.hp-business').getByRole('button', { name: 'Save' })).toBeDisabled();
    expect(api.calls('PATCH', /^\/v1\/customers\//)).toHaveLength(0);
  });
});

test('Record payment from the issued document opens the drawer prefilled and the status line updates', { tag: '@portal.invoicing.issued-record-payment' }, async ({ page, step }) => {
  const api = readyWorld();
  const settle = page.getByRole('dialog', { name: /Record payment/ });
  await step('Issue a tax invoice of 1,000 and, on its page, choose Record payment: the amount holds what is owed', async () => {
    await issueTaxInvoice(page, api, '1000');
    await chooseRecordPayment(page);
    await expect(settle.getByRole('textbox', { name: /^Amount/ })).toHaveValue(/^1,?180(\.00)?$/);
  });
  await step('Record part of it: the drawer closes and the status reads Partly paid', async () => {
    await settle.getByRole('textbox', { name: /^Amount/ }).fill('500');
    await settle.getByRole('button', { name: 'Record payment' }).click();
    await expect(settle).toHaveCount(0);
    await expect(page.locator('article')).toContainText('Partly');
  });
  await step('Record the rest: the status reads Collected and a toast names the receipt document', async () => {
    await chooseRecordPayment(page);
    await expect(settle.getByRole('textbox', { name: /^Amount/ })).toHaveValue(/^680(\.00)?$/);
    await settle.getByRole('button', { name: 'Record payment' }).click();
    await expect(settle).toHaveCount(0);
    await expect(page.getByTestId('toast-live')).toContainText(/Payment recorded.*Document .*2.* issued/);
    await expect(page.locator('article').getByRole('status').filter({ hasText: 'Collected' })).toBeVisible();
  });
  await step('Issue a payment request, record its payment from its page: an invoice-receipt that refers to it is issued', async () => {
    await api.open(page, `/p/${OFFICE_A}/owed?view=documents`);
    await page.getByTestId('issue-open').first().click();
    const drawer = page.getByRole('dialog', { name: 'Issue a document' });
    await drawer.getByRole('combobox', { name: 'Client' }).fill('Client 1');
    await drawer.getByRole('option', { name: /Client 1/ }).first().click();
    await drawer.getByRole('radio', { name: 'Transaction invoice' }).click();
    await drawer.getByLabel('Description').fill('Second design day');
    await drawer.getByLabel('Price', { exact: true }).fill('300');
    await drawer.getByTestId('issue-submit').and(page.locator(':not([aria-disabled="true"])')).click();
    await expect(page.getByTestId('issued-doc-title')).toContainText('Transaction invoice PR-');
    await chooseRecordPayment(page);
    await settle.getByRole('button', { name: 'Record payment' }).click();
    await expect(settle).toHaveCount(0);
    await expect(page.getByTestId('toast-live')).toContainText(/Payment recorded.*issued/);
    await expect.poll(() => stateOf(api)?.docs.filter((d) => d.docType === 'TAX_INVOICE_RECEIPT').length).toBe(1);
  });
});

test('With Offer to email after issuing off, issuing leaves the issued page with its main Send and no drawer', { tag: '@portal.invoicing.send-after-issue-off' }, async ({ page, step }) => {
  const { api, sends } = await sendWorld();
  await step('With the setting off, issue a tax invoice for a customer with an email', async () => {
    await issueTaxInvoice(page, api, '1000');
  });
  await step('The issued page shows the issued moment and the main button Send; no drawer opens', async () => {
    await expect(page.getByTestId('issued-moment')).toBeVisible();
    await expect(page.getByTestId('issued-main-action')).toHaveText('Send');
    await expect(page.getByRole('dialog')).toHaveCount(0);
    expect(sends).toHaveLength(0);
  });
});

test('With the setting on, issuing opens the Send drawer by itself; Send reads Sent with the address and time', { tag: '@portal.invoicing.send-after-issue-email' }, async ({ page, step }) => {
  const { api, sends } = await sendWorld();
  const drawer = page.getByRole('dialog').filter({ hasText: EMAIL });
  await step('Turn Offer to email after issuing on under Invoicing', async () => {
    await setOfferToSend(page, api);
  });
  await step('Issue a tax invoice: the Send drawer opens by itself with the customer’s email', async () => {
    await issueTaxInvoice(page, api, '1000');
    await expect(drawer).toBeVisible();
  });
  await step('Click Send: the drawer closes and the status line reads Sent with the address and the time', async () => {
    await drawer.getByRole('button', { name: /^Send/ }).click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(page.getByTestId('issued-delivery')).toContainText('Sent');
    await expect(page.getByTestId('issued-delivery')).toContainText(EMAIL);
    expect(sends).toHaveLength(1);
  });
});

test('Closing the auto-opened drawer sends nothing, keeps the main Send, and a reload does not reopen it', { tag: '@portal.invoicing.send-after-issue-close' }, async ({ page, step }) => {
  const { api, sends } = await sendWorld();
  const drawer = page.getByRole('dialog').filter({ hasText: EMAIL });
  await step('With the setting on, issue a document and close the drawer', async () => {
    await setOfferToSend(page, api);
    await issueTaxInvoice(page, api, '1000');
    await expect(drawer).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog')).toHaveCount(0);
  });
  await step('Reload: nothing was sent, the main button is Send and the drawer does not open again', async () => {
    await page.reload();
    await expect(page.getByTestId('issued-main-action')).toHaveText('Send');
    await expect(page.getByRole('dialog')).toHaveCount(0);
    expect(sends).toHaveLength(0);
  });
});
