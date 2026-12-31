import fs from 'node:fs';
import { ConversationsStub } from '../../support/conversationsStub';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Page } from '@playwright/test';
import { test, expect } from '../../support/qa';
import { attachScreenshot, expectNoHorizontalOverflow } from '../../support/brand';
import { OFFICE_A, OFFICE_B, customer, malafatFirm, office, openSignedInPortal } from '../../support/portal';
import { FakeApi, currencyBlock, currentVerdict, customerSummary, payment, project, receivable, attachment, uid } from '../../support/portalApi';
import { openYou, openProfileSheet, openReportsRow } from '../../support/you';
import { expectOnlyKnownAxeViolations } from '../../support/axe';

/**
 * The signed-in portal's shell (hosted-portal.md §7.1): home first in the pill (MUT-657), Owed (the overview, at /owed), the
 * four destinations and what sits one level in (MUT-424), the profile switcher and client detail, and the floating
 * chrome (MUT-426: the pill, the You island, the ✦ More corner with Reports as its first row, page motion). Every /v1 call is answered by
 * the in-memory API in qa/support/portalApi.ts.
 */

const portalI18n = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../src/hosted/i18n');
const AR_HOSTED = (
  JSON.parse(fs.readFileSync(path.join(portalI18n, 'ar.json'), 'utf8')) as {
    hosted: {
      shell: { sections: string };
      destinations: Record<'income' | 'expenses' | 'customers', string>;
      client: { back: string };
      nav: { places: Record<'customers' | 'exchange', string> };
      special: { label: string; exchange: { name: string } };
      conversions: { title: string };
    };
  }
).hosted;
const AR = AR_HOSTED.shell;

const C1 = customer(0).id;
const C2 = customer(1).id;
const C3 = customer(2).id;
/** MUT-2540: a business's places in the sidebar, in order, with the release's switches on. */
const PLACES = ['Home', 'Waiting for you', 'Unassigned', 'Income', 'Quotes', 'Cheques', 'Expenses', 'Statements', 'Currency exchange', 'Customers', 'Suppliers', 'Reports', 'Budget', 'Projects', 'Events', 'Business'] as const;

/** Account-level reads You › Account and You › App make; they name no profile. */
// MUT-2617: the top bar's Conversation reads the account's threads, across profiles
const ACCOUNT_CALLS = /^\/v1\/(self-service|receipt-email|threads)(\/|\?|$)/;

function seeded() {
  return new FakeApi({
    profiles: [office(OFFICE_A, 'Nour Studio'), office(OFFICE_B, 'Nour Accounting'), malafatFirm()],
    // MUT-448: the Reports icon opens the Glance; its rows lead to each profile's own Reports
    verdicts: { '*': currentVerdict([{ profileId: OFFICE_A, name: 'Nour Studio', received: '4500.00' }, { profileId: OFFICE_B, name: 'Nour Accounting', received: '1200.00' }]) },
    clients: 3,
    summary: [
      currencyBlock('ILS', {
        outstanding: '4500.00',
        overdue: '1200.00',
        proposed: '800.00',
        customers: [
          { customerId: C3, outstanding: '0.00', overdue: '0.00', lastPaymentOn: '2026-09-01', status: 'SETTLED' },
          { customerId: C2, outstanding: '3300.00', overdue: '0.00', lastPaymentOn: '2026-10-02', status: 'OUTSTANDING' },
          { customerId: C1, outstanding: '1200.00', overdue: '1200.00', status: 'OVERDUE' },
        ],
      }),
      currencyBlock('USD', { outstanding: '950.00', overdue: '0.00', customers: [{ customerId: C2, outstanding: '950.00', overdue: '0.00', status: 'OUTSTANDING' }] }),
    ],
  });
}

test('signed in, the portal opens on home for the first profile, and Owed and the other places are one click away', { tag: '@portal.shell.navigate' }, async ({ page, step }) => {
  const api = seeded();
  const sidebar = page.getByRole('navigation', { name: 'Sections', exact: true });
  const place = (id: string) => page.locator(`.hp-sidebar [data-place="${id}"]`);

  await step('Open the portal signed in: home, lit first in the sidebar', async () => {
    await api.open(page, '/');
    await expect(page).toHaveURL(new RegExp(`/p/${OFFICE_A}$`));
    await expect(page.getByRole('heading', { level: 1, name: 'Home' })).toBeVisible();
    await expect(sidebar.getByRole('link', { name: 'Home', exact: true })).toHaveAttribute('aria-current', 'page');
  });

  await step('Open Income from the sidebar: its overview is at /owed', async () => {
    await place('income').click();
    await expect(page).toHaveURL(new RegExp(`/p/${OFFICE_A}/owed$`));
    await expect(page.getByRole('heading', { level: 1, name: 'Income' })).toBeVisible();
  });

  await step('Income opens on Owed: what is owed, overdue and proposed', async () => {
    const strip = page.getByRole('group', { name: 'ILS' });
    await expect(strip).toContainText('To collect');
    await expect(strip).toContainText('4,500.00');
    await expect(strip).toContainText('1,200.00');
    await expect(strip).toContainText('800.00');
    await expect(page.getByText(/^As of /)).toBeVisible();
  });

  await step('Screenshot the shell, for the spacing review (MUT-165 D9)', async () => {
    await attachScreenshot(page, 'portal-shell-overview-en');
  });

  await step('Switch the overview to USD', async () => {
    await page.getByRole('tab', { name: 'USD' }).click();
    await expect(page).toHaveURL(/currency=USD/);
    await expect(page.getByRole('group', { name: 'USD' })).toContainText('950.00');
  });

  // before the tour: Reports and Waiting for you also read across all profiles
  await step('Every figure so far came from this profile', async () => {
    const profileCalls = api.log.filter((call) => call.path !== '/v1/me' && !call.path.startsWith('/v1/me/') && !ACCOUNT_CALLS.test(call.path));
    expect(profileCalls.length).toBeGreaterThan(0);
    // A call names its profile in the X-Mutaba3a-Profile header, or in its path when the route is the profile's own (/v1/profiles/{id}/…, MUT-782).
    const inPath = (path: string) => path.startsWith(`/v1/profiles/${OFFICE_A}/`);
    const strays = profileCalls.filter((call) => (inPath(call.path) ? OFFICE_A : call.headers['x-mutaba3a-profile']) !== OFFICE_A).map((call) => call.path);
    expect(strays).toEqual([]);
  });

  await step('Visit each place in the sidebar: it opens and is the one lit', async () => {
    await expect(sidebar.locator('.hp-nav-name')).toHaveText([...PLACES]);
    const lit = sidebar.locator('[aria-current="page"]');
    for (const name of PLACES) {
      const link = sidebar.getByRole('link').filter({ has: page.locator('.hp-nav-name').getByText(name, { exact: true }) });
      await link.click();
      await expect(link).toHaveAttribute('aria-current', 'page');
      await expect(lit).toHaveCount(1);
      await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    }
  });

  await step('Choose العربية in the Language row of Settings, then go to Conversions: the shell turns right to left, in the portal’s Arabic', async () => {
    await openYou(page, 'app');
    await page.locator('.hp-langctl').getByRole('radio', { name: 'العربية' }).click();
    await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
    await page.goBack();
    const nav = page.getByRole('navigation', { name: AR.sections, exact: true });
    await expect(nav.getByRole('link', { name: AR_HOSTED.nav.places.customers, exact: true })).toBeVisible();
    await nav.getByRole('link', { name: AR_HOSTED.nav.places.exchange, exact: true }).click();
    await expect(page.getByRole('heading', { level: 1, name: AR_HOSTED.conversions.title })).toBeVisible();
    await attachScreenshot(page, 'portal-shell-conversions-ar');
  });
});

test.describe(() => {
  // the pill and its corners: what `portal_nav` off still serves
  test.use({ releaseSwitches: false });

  test('the ✦ More corner opens a menu with Reports, Currency exchange and Events, closes with Escape onto the corner, and opens Currency exchange', { tag: '@portal.shell.special-menu' }, async ({ page, step }) => {
    const api = seeded();
    const corner = page.getByRole('button', { name: 'Special features' });

    await step('Open Expenses and press the ✦ corner', async () => {
      await api.open(page, `/p/${OFFICE_A}/expenses`);
      await expect(corner).toHaveAttribute('aria-haspopup', 'menu');
      await corner.click();
      await expect(page.getByRole('menu', { name: 'Special features' })).toBeVisible();
      await expect(page).toHaveURL(new RegExp(`/p/${OFFICE_A}/expenses\\?special=1$`));
      await attachScreenshot(page, 'portal-special-menu-en');
    });

    await step('Read the rows, then press Escape', async () => {
      // MUT-1935: the rows have a name only; the Add tiles sit above them (@portal.shell.special.quick-entries)
      await expect(page.locator('.hp-special-row')).toHaveText(['Reports', 'Currency exchange', 'Events']);
      await page.keyboard.press('Escape');
      await expect(page.getByRole('menu')).toHaveCount(0);
      await expect(corner).toBeFocused();
    });

    await step('Press ✦ again and choose Currency exchange', async () => {
      await corner.click();
      await page.getByRole('menuitem', { name: /^Currency exchange/ }).click();
      await expect(page).toHaveURL(new RegExp(`/p/${OFFICE_A}/conversions$`));
      await expect(page.getByRole('heading', { level: 1, name: 'Currency exchange' })).toBeVisible();
      await expect(page.getByRole('navigation', { name: 'Sections', exact: true }).locator('[aria-current="page"]')).toHaveCount(0);
    });
  });
});

test.describe(() => {
  // the pill and its corners: what `portal_nav` off still serves
  test.use({ releaseSwitches: false });

  test('Reports is the first row of the ✦ More menu, lit on the Glance, and a second press returns', { tag: '@portal.shell.reports-in-more' }, async ({ page, step }) => {
    const api = seeded();

    await step('Open Expenses: no Reports icon in the corner, the ✦ corner is first', async () => {
      await api.open(page, `/p/${OFFICE_A}/expenses`);
      await expect(page.locator('.hp-reports')).toHaveCount(0);
      await expect(page.locator('#hp-special')).toBeVisible();
    });

    await step('Press ✦, then Reports: the Glance opens with the page it left', async () => {
      await (await openReportsRow(page)).click();
      await expect(page).toHaveURL(/\/reports\?back=/);
    });

    await step('Open the menu again: Reports is lit; pressing it returns', async () => {
      const row = await openReportsRow(page);
      await expect(row).toHaveAttribute('aria-current', 'page');
      await row.click();
      await expect(page).toHaveURL(new RegExp(`/p/${OFFICE_A}/(expenses$|waiting\\?filter=check)`));
    });
  });
});

test('the profile chip’s sheet lists each profile with its mark, switching keeps the section (MUT-1389), and a profile that is not yours says so', { tag: '@portal.shell.switch-profile' }, async ({ page, step }) => {
  const api = seeded();

  await step('Open Income on Nour Studio', async () => {
    await api.open(page, `/p/${OFFICE_A}/owed`);
    await expect(page.getByRole('heading', { level: 1, name: 'Income' })).toBeVisible();
  });

  const sheet = page.getByRole('dialog', { name: 'Switch' });
  await step('Open the profile chip: each profile with one mark, the open one ticked', async () => {
    await openProfileSheet(page);
    await expect(page).toHaveURL(new RegExp(`/p/${OFFICE_A}/owed\\?profiles=1$`));
    await expect(sheet.locator('[data-profile-row]', { hasText: 'Nour Studio' })).toHaveAttribute('aria-current', 'true');
    await expect(sheet.locator('[data-profile-row]', { hasText: 'Nour Studio' })).toContainText('Yours');
    await expect(sheet.locator('[data-profile-row]', { hasText: 'Nour Accounting' })).toContainText('Yours');
    await expect(sheet.locator('[data-profile-row]', { hasText: 'Haddad & Partners' })).toContainText('Member');
  });

  await step('Switch to Nour Accounting: Income stays Income, its figures read for that profile', async () => {
    await sheet.locator('[data-profile-row]', { hasText: 'Nour Accounting' }).click();
    await expect(page).toHaveURL(new RegExp(`/p/${OFFICE_B}/owed$`));
    await expect(page.locator('#hp-profile-chip')).toContainText('Nour Accounting');
    await expect(page.getByRole('heading', { level: 1, name: 'Income' })).toBeVisible();
    await expect.poll(() => api.last('GET', /^\/v1\/receivables$/)?.headers['x-mutaba3a-profile']).toBe(OFFICE_B);
  });

  await step('Open a profile id that is not on the account', async () => {
    await page.goto(`/p/${uid(0x5, 1)}/clients`);
    await expect(page.getByRole('heading', { name: "This profile isn't available" })).toBeVisible();
  });

  await step('Go to the first profile from there', async () => {
    await page.getByRole('button', { name: 'Go to Nour Studio' }).click();
    await expect(page).toHaveURL(new RegExp(`/p/${OFFICE_A}$`));
    await expect(page.getByRole('heading', { level: 1, name: 'Home' })).toBeVisible();
  });
});

test('the profile chip names the open profile, opens its sheet in one tap, keeps Spent when switching, and closes with Escape back onto the chip', { tag: '@portal.shell.profile-chip' }, async ({ page, step }) => {
  const api = seeded();
  const chip = page.locator('#hp-profile-chip');
  const sheet = page.getByRole('dialog', { name: 'Switch' });

  await step('Open Spent on Nour Studio: the chip shows the profile and is a dialog button', async () => {
    await page.setViewportSize(DESKTOP);
    await api.open(page, `/p/${OFFICE_A}/expenses`);
    await expect(chip).toContainText('Nour Studio');
    await expect(chip).toHaveAttribute('aria-haspopup', 'dialog');
    await expect(chip).toHaveAttribute('aria-expanded', 'false');
  });

  await step('One tap opens the sheet: each profile with exactly one mark, then the open profile’s settings and New profile', async () => {
    await chip.click();
    await expect(sheet).toBeVisible();
    await expect(chip).toHaveAttribute('aria-expanded', 'true');
    await expect(sheet.locator('[data-profile-row]', { hasText: 'Haddad & Partners' })).toContainText(/^Haddad & Partners\s*Member$/);
    await expect(sheet.getByText('This profile', { exact: true })).toHaveCount(0);
    await expect(sheet.getByRole('button', { name: / settings$/ })).toHaveCount(0);
    await expect(sheet.getByRole('button', { name: 'Add a business' })).toBeVisible();
    await expect(sheet.getByRole('button', { name: 'Manage profiles' })).toHaveCount(0);
    await attachScreenshot(page, 'portal-profile-sheet-en');
  });

  await step('The arrow keys walk the profiles, and Tab stays inside the sheet', async () => {
    await page.keyboard.press('ArrowDown');
    await expect(sheet.locator('[data-profile-row]', { hasText: 'Nour Accounting' })).toBeFocused();
    for (let i = 0; i < 20; i += 1) await page.keyboard.press('Tab');
    expect(await sheet.evaluate((el) => el.contains(document.activeElement))).toBe(true);
  });

  await step('Escape closes the sheet and focus returns to the chip', async () => {
    await page.keyboard.press('Escape');
    await expect(sheet).toHaveCount(0);
    await expect(chip).toBeFocused();
  });

  await step('Reopen and switch to Nour Accounting: Spent stays Spent', async () => {
    await chip.click();
    await sheet.locator('[data-profile-row]', { hasText: 'Nour Accounting' }).click();
    await expect(page).toHaveURL(new RegExp(`/p/${OFFICE_B}/expenses$`));
    await expect(chip).toContainText('Nour Accounting');
  });

  await step('On a phone the chip is at the start of the top bar and the sheet rises from the bottom', async () => {
    await page.setViewportSize(PHONE);
    await api.open(page, `/p/${OFFICE_A}/expenses`);
    const [bar, chipBox] = [await boxOf(page, '.hp-topbar'), await boxOf(page, '.hp-profile-chip')];
    expect(chipBox.x - bar.x).toBeGreaterThanOrEqual(0);
    expect(chipBox.x - bar.x).toBeLessThanOrEqual(8); // the top bar's own padding
    await chip.click();
    const box = await boxOf(page, '.hp-sheet');
    expect(Math.abs(PHONE.height - (box.y + box.height))).toBeLessThan(NEAR);
    expect(await noSidewaysScroll(page)).toBe(true);
    await attachScreenshot(page, 'portal-profile-sheet-phone-en');
  });
});

test('the old the profile chip’s sheet address opens the profile with the chip’s sheet, and the drawer keys still open their drawers', { tag: '@portal.shell.profiles-redirect' }, async ({ page, step }) => {
  const api = seeded();

  await step('Open /p/<id>/you/profiles', async () => {
    await api.open(page, `/p/${OFFICE_A}/you/profiles`);
    await expect(page).toHaveURL(new RegExp(`/p/${OFFICE_A}\\?profiles=1$`));
    await expect(page.getByRole('dialog', { name: 'Switch' })).toBeVisible();
  });

  await step('?newProfile opens its drawer over the page and ?manageProfiles opens the chip’s sheet', async () => {
    await page.goto(`/p/${OFFICE_A}?newProfile=true`);
    await expect(page.getByRole('dialog', { name: 'New profile' })).toBeVisible();
    await page.goto(`/p/${OFFICE_A}?manageProfiles=true`);
    await expect(page.getByRole('dialog', { name: 'Switch' })).toBeVisible();
    await expect(page).toHaveURL(new RegExp(`/p/${OFFICE_A}\\?profiles=1$`));
  });
});

test('a client opens to its ledger card, then its documents and its details with the matters', { tag: '@portal.shell.client-detail' }, async ({ page, step }) => {
  const logo = project(1, C1, 'Logo redesign');
  const site = project(2, C1, 'Website');
  const api = new FakeApi({
    profiles: [office(OFFICE_A, 'Nour Studio')],
    extraFeatures: ['projects_v2'],
    clients: 2,
    projects: [logo, site, project(3, C2, 'Other client matter')],
    summary: [currencyBlock('ILS', { outstanding: '1200.00', overdue: '1200.00', customers: [{ customerId: C1, outstanding: '1200.00', overdue: '1200.00', status: 'OVERDUE' }] })],
    customerSummaries: [
      customerSummary(C1, {
        currency: 'ILS',
        outstanding: '1200.00',
        overdue: '1200.00',
        lastPaymentOn: '2026-09-20',
        status: 'OVERDUE',
        matters: [
          { projectId: logo.id, agreed: '3000.00', posted: '3000.00', paid: '1800.00', outstanding: '1200.00', status: 'OVERDUE' },
          { projectId: site.id, agreed: '2000.00', posted: '2000.00', paid: '2000.00', outstanding: '0.00', status: 'PAID_IN_FULL' },
        ],
      }),
    ],
    receivables: [
      receivable(1, { customerId: C1, projectId: logo.id, gross: '1200.00', status: 'OVERDUE', origin: 'INSTALLMENT', dueDate: '2026-09-30' }),
      receivable(2, { customerId: C2, gross: '300.00' }),
    ],
    payments: [payment(1, { customerId: C1, amount: '1800.00', number: 'PAY-0101' }), payment(2, { customerId: C2, amount: '50.00', number: 'PAY-0202' })],
    attachments: [attachment(1, { filename: 'invoice-logo.pdf', customerId: C1, invoiceNumber: 'INV-7' }), attachment(2, { filename: 'other.pdf', customerId: C2 })],
  });

  await step('Open Clients and choose Client 1', async () => {
    await api.open(page, `/p/${OFFICE_A}/clients`);
    await page.getByRole('link', { name: 'Client 1' }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'Client 1' })).toBeVisible();
  });

  await step('The ledger card shows this client’s movements, newest first, with the running balance', async () => {
    const card = page.getByTestId('ledger-card');
    await expect(card).toBeVisible();
    // 1,200 owed against 1,800 paid in the fake: the client is in credit, shown without a minus sign (D15).
    await expect(page.getByTestId('ledger-closing')).toContainText('Client in credit · ');
    await expect(page.getByTestId('ledger-closing')).toContainText('600.00');
    const lines = card.getByTestId('ledger-line');
    await expect(lines).toHaveCount(2);
    await expect(lines.first()).toContainText('PAY-0101');
    await expect(card).not.toContainText('PAY-0202');
    const asked = api.last('GET', new RegExp(`^/v1/customers/${C1}/statement$`));
    expect(asked?.query.get('order')).toBe('desc');
    expect(asked?.query.get('currency')).toBe('ILS');
  });

  await step('Documents tab: this client’s documents', async () => {
    await page.getByRole('tab', { name: 'Documents' }).click();
    const table = page.getByRole('table', { name: 'Documents' });
    await expect(table).toContainText('invoice-logo.pdf');
    await expect(table).not.toContainText('other.pdf');
  });

  await step('Details tab: the last payment and the ILS figures', async () => {
    await page.getByRole('tab', { name: 'Details' }).click();
    await expect(page).toHaveURL(/tab=details/);
    await expect(page.getByText('Last payment: Sep 20, 2026')).toBeVisible();
    const strip = page.getByRole('group', { name: 'ILS' });
    await expect(strip).toContainText('To collect');
    await expect(strip).toContainText('1,200.00');
  });

  // MUT-1457 (ADR-475): with Projects on, the client's matters are their projects, each opening on its own page.
  await step('Projects tab: each project with what is left and what was received, opening on its own page', async () => {
    await page.getByRole('tab', { name: 'Projects' }).click();
    const projects = page.getByRole('table', { name: 'Projects' });
    const logoRow = projects.getByRole('row', { name: /Logo redesign/ });
    await expect(logoRow).toContainText('1,200.00');
    await expect(logoRow).toContainText('1,800.00');
    const siteRow = projects.getByRole('row', { name: /Website/ });
    await expect(siteRow).toContainText('0.00');
    await expect(siteRow).toContainText('2,000.00');
    await logoRow.getByText('Logo redesign').click();
    await expect(page.getByRole('heading', { level: 1, name: 'Logo redesign' })).toBeVisible();
    await expect(page.getByTestId('project-entry').first()).toContainText('1,200.00');
    await expect(page.getByTestId('project-entry').first().getByTestId('project-entry-late')).toHaveText('Late');
    await page.goBack();
    await expect(page.getByRole('heading', { level: 1, name: 'Client 1' })).toBeVisible();
  });

  await step('Back to All clients', async () => {
    await page.getByRole('link', { name: 'All clients' }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'Clients' })).toBeVisible();
  });
});

test('a client’s VAT or company number fills its name and address from the registry, and saves with the address', { tag: '@portal.shell.client-business' }, async ({ page, step }) => {
  const api = new FakeApi({
    profiles: [office(OFFICE_A, 'Nour Studio')],
    clients: 1,
    customerSummaries: [customerSummary(C1, { currency: 'ILS', outstanding: '0.00', overdue: '0.00', lastPaymentOn: null, status: 'ACTIVE', matters: [] })],
    registry: [
      { taxId: '516123452', kind: 'company', name: 'אקמי דיגיטל בע״מ', nameEn: 'ACME DIGITAL LTD', status: 'פעילה', active: true, address: 'הרצל 5, חיפה' },
      { taxId: '510000045', kind: 'company', name: 'ישנה בע״מ', nameEn: null, status: 'מחוקה', active: false, address: null },
    ],
  });
  const card = page.getByRole('region', { name: 'Details' });

  await step('Open Client 1 and choose Add business details', async () => {
    // MUT-664: business details are on the client's Details tab
    await api.open(page, `/p/${OFFICE_A}/clients/${C1}?tab=details`);
    await expect(page.getByRole('heading', { level: 1, name: 'Client 1' })).toBeVisible();
    await card.getByRole('button', { name: 'Add details' }).click();
  });

  await step('Choose Business and type a company number: the registry name shows and its address fills Address', async () => {
    await card.getByRole('radio', { name: 'Business' }).check();
    await card.getByLabel('VAT file or company number').fill('51-612345-2');
    await expect(card.getByText('Registrar of Companies: אקמי דיגיטל בע״מ')).toBeVisible();
    await expect(card.getByLabel('Address')).toHaveValue('הרצל 5, חיפה');
    await expect(card.getByRole('checkbox', { name: /Rename this client to the registered name/ })).toBeChecked();
    expect(api.last('GET', /^\/v1\/business-lookup$/)?.query.get('number')).toBe('516123452');
  });

  await step('Save: the card shows the number and the address', async () => {
    await card.getByRole('button', { name: 'Save' }).click();
    await expect(card.getByText('516123452')).toBeVisible();
    await expect(card.getByText('הרצל 5, חיפה')).toBeVisible();
    const patch = api.last('PATCH', new RegExp(`^/v1/customers/${C1}$`));
    expect(patch?.body).toEqual({ kind: 'BUSINESS', taxId: '516123452', address: 'הרצל 5, חיפה', name: 'אקמי דיגיטל בע״מ', contactName: null, email: null, phone: null });
    await expect(page.getByRole('heading', { level: 1, name: 'אקמי דיגיטל בע״מ' })).toBeVisible();
    expect(patch?.headers['if-match']).toBe('1');
  });

  await step('A dissolved company warns with its status; a sole dealer is not in the registry', async () => {
    await card.getByRole('button', { name: 'Edit' }).click();
    const number = card.getByLabel('VAT file or company number');
    await number.fill('510000045');
    await expect(card.getByRole('alert')).toContainText('“מחוקה”');
    await number.fill('000000018');
    await expect(card.getByText(/Not found in the registry/)).toBeVisible();
    await card.getByRole('button', { name: 'Cancel' }).click();
  });

  await step('In Arabic the card reads التفاصيل, right to left, the number left to right', async () => {
    await api.open(page, `/p/${OFFICE_A}/clients/${C1}?tab=details`, 'ar');
    const ar = page.getByRole('region', { name: 'التفاصيل' });
    await expect(ar).toBeVisible();
    await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
    await expect(ar.locator('dd[dir="ltr"]').filter({ hasText: '516123452' })).toHaveCount(1);
  });
});

test('an account with no profile yet is offered New profile and Sign out', { tag: '@portal.shell.no-profiles' }, async ({ page, step }) => {
  const api = new FakeApi({ profiles: [] });

  await step('Sign in to an account with no profile', async () => {
    await api.open(page, '/');
    await expect(page.getByRole('heading', { name: "You don't have a profile yet" })).toBeVisible();
    await expect(page.getByRole('navigation', { name: 'Sections', exact: true })).toHaveCount(0);
  });

  await step('New profile opens the New profile drawer', async () => {
    await page.getByRole('main').getByRole('button', { name: '+ New profile' }).click();
    await expect(page.getByRole('dialog', { name: 'New profile' })).toBeVisible();
    await expect(page).toHaveURL(/newProfile=true/);
  });

  await step('Back closes it; Sign out is there beside it', async () => {
    await page.goBack();
    await expect(page.getByRole('dialog', { name: 'New profile' })).toHaveCount(0);
    await expect(page.getByRole('main').getByRole('button', { name: 'Sign out' })).toBeVisible();
  });
});

test('once firm features are on, home shows one note that Dismiss keeps gone, in English and Arabic', { tag: '@portal.shell.firm-enabled-banner' }, async ({ page, step }) => {
  const TEXT = "Team is on for Khatib Law.";
  const api = new FakeApi({ profiles: [{ ...office(OFFICE_A, 'Khatib Law'), firm: true }, { ...office(OFFICE_B, 'Sader Office'), firm: true }] });

  await step('Sign in to the firm profile: home shows the note', async () => {
    await api.open(page, `/p/${OFFICE_A}`);
    await expect(page.getByRole('heading', { level: 1, name: 'Home' })).toBeVisible();
    await expect(page.getByRole('note').filter({ hasText: TEXT })).toBeVisible();
  });

  await step('Dismiss it', async () => {
    await page.getByRole('button', { name: 'Dismiss' }).click();
    await expect(page.getByText(TEXT)).toHaveCount(0);
  });

  await step('Reload the portal: it stays gone', async () => {
    await page.reload();
    await expect(page.getByRole('heading', { level: 1, name: 'Home' })).toBeVisible();
    await expect(page.getByText(TEXT)).toHaveCount(0);
  });

  await step('In Arabic, on the other firm profile: right to left, and the note in Arabic', async () => {
    await api.open(page, `/p/${OFFICE_B}`, 'ar');
    await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
    await expect(page.getByRole('note').filter({ hasText: 'الفريق مفعّل لملف Sader Office' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'إغلاق' })).toBeVisible();
  });
});

/** The logotype's mask file, in the dev server (/src/assets/…) or a build (/assets/wordmark-<hash>.svg). */
const WORDMARK_FILE = /\/wordmark[^/]*\.svg$/;

test('sign-in, the tab title and You › App name the product MTB3A in English and متابعة in Arabic', { tag: '@portal.shell.mtb3a-name' }, async ({ page, step }) => {
  const wordmarkFetches: string[] = [];
  page.on('request', (request) => {
    if (WORDMARK_FILE.test(new URL(request.url()).pathname)) wordmarkFetches.push(request.url());
  });

  await step('Open sign-in in English on a cold load: a 40px mark with the MTB3A logotype, fetched once', async () => {
    await page.route('**/v1/**', (route) => route.fulfill({ status: 401, contentType: 'application/json', body: JSON.stringify({ error: { code: 'UNAUTHENTICATED', message: 'Sign in' } }) }));
    await page.addInitScript(() => {
      if (localStorage.getItem('mutaba3a-portal-language') === null) localStorage.setItem('mutaba3a-portal-language', 'en');
    });
    await page.goto('/sign-in');
    const lockup = page.locator('.hp-wordmark');
    await expect(lockup.getByRole('img', { name: 'MTB3A' })).toBeVisible();
    await expect(lockup.locator('img')).toHaveAttribute('width', '40');
    await expect(page).toHaveTitle('MTB3A');
    await page.waitForLoadState('networkidle');
    // The preload is used, not fetched a second time (eng re-run R3); Chromium only (R6)
    expect(wordmarkFetches).toHaveLength(1);
    const initiators = await page.evaluate(() =>
      performance.getEntriesByType('resource').filter((entry) => /\/wordmark[^/]*\.svg$/.test(new URL(entry.name).pathname)).map((entry) => (entry as PerformanceResourceTiming).initiatorType),
    );
    expect(initiators).toEqual(['link']);
    await attachScreenshot(page, 'mtb3a-signin-en');
  });

  await step('In forced colours (high contrast) the logotype is the page text’s colour, and the mark has a ring', async () => {
    await page.emulateMedia({ forcedColors: 'active' });
    const colours = await page.locator('.hp-wordmark').evaluate((lockup) => ({
      logotype: getComputedStyle(lockup.querySelector('.logotype')!).backgroundColor,
      text: getComputedStyle(document.querySelector('h1')!).color,
      ring: getComputedStyle(lockup.querySelector('.wordmark-mark')!).outlineStyle,
    }));
    expect(colours.logotype).toBe(colours.text);
    expect(colours.ring).toBe('solid');
    await attachScreenshot(page, 'mtb3a-signin-en-forced-colors');
    await page.emulateMedia({ forcedColors: 'none' });
  });

  await step('Switch to Arabic: متابعة as live text, no logotype, and the tab follows', async () => {
    await page.getByRole('radio', { name: 'العربية' }).click();
    await expect(page.locator('.hp-wordmark .brand-name-ar')).toHaveText('متابعة');
    await expect(page.getByRole('img', { name: 'MTB3A' })).toHaveCount(0);
    await expect(page).toHaveTitle('متابعة');
    await attachScreenshot(page, 'mtb3a-signin-ar');
  });

  await step('Sign in at desktop width: the chrome has no wordmark, the tab says MTB3A, and You › App shows a 32px mark', async () => {
    await page.unrouteAll({ behavior: 'ignoreErrors' });
    await openSignedInPortal(page, { profiles: [office(OFFICE_A, 'Sader Office')], path: '/' });
    await expect(page.locator('.hp-chrome .hp-wordmark')).toHaveCount(0);
    await expect(page).toHaveTitle('MTB3A');
    await openYou(page, 'app');
    await page.locator('nav.hp-settings-list a[href*="/settings/about"]').click();
    const lockup = page.locator('.hp-you-wordmark');
    await expect(lockup.getByRole('img', { name: 'MTB3A' })).toBeVisible();
    await expect(lockup.locator('img')).toHaveAttribute('width', '32');
    await attachScreenshot(page, 'mtb3a-you-app-en');
  });
});

/* ---------- MUT-426: the floating chrome ---------- */

const DESKTOP = { width: 1280, height: 800 };
const PHONE = { width: 375, height: 812 };
const NARROW = { width: 320, height: 640 };
/** An iPad in portrait: the narrowest width with the desktop layout. */
const TABLET = { width: 768, height: 1024 };
/** A name long enough to fill the island to its widest. */
const LONG_NAME = 'Nour Accounting and Architecture Studio';
type Box = { x: number; y: number; width: number; height: number };
const overlaps = (a: Box, b: Box) => a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
const boxOf = async (page: Page, selector: string): Promise<Box> => {
  const box = await page.locator(selector).boundingBox();
  if (!box) throw new Error(`${selector} has no box`);
  return box;
};
const NEAR = 2;

function crowded() {
  return new FakeApi({ profiles: [office(OFFICE_A, 'Nour Studio'), office(OFFICE_B, LONG_NAME)], clients: 40 });
}

async function noSidewaysScroll(page: Page): Promise<boolean> {
  return page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth);
}

test('the top bar and the sidebar, or the bar at the bottom of a phone, never cover each other at any width, mirrored in Arabic', { tag: '@portal.shell.floating-chrome' }, async ({ page, step }) => {
  const api = crowded();
  /** The top bar's own objects stay inside the window and off each other. */
  const topBarIsClear = async (width: number) => {
    const boxes = await page.locator('.hp-topbar > :not(.hp-topbar-space)').evaluateAll((els) => els.map((el) => el.getBoundingClientRect().toJSON() as Box).filter((box) => box.width > 0));
    expect(boxes.length).toBeGreaterThan(2);
    for (const box of boxes) {
      expect(box.x).toBeGreaterThanOrEqual(0);
      expect(box.x + box.width).toBeLessThanOrEqual(width + NEAR);
    }
    expect(boxes.flatMap((a, i) => boxes.slice(i + 1).filter((b) => overlaps(a, b)).map((b) => [a, b]))).toEqual([]);
  };

  await step('On a desktop, the bar is on top and the sidebar at the start, beside the page', async () => {
    await page.setViewportSize(DESKTOP);
    await api.open(page, `/p/${OFFICE_A}/clients`);
    await expect(page.getByRole('heading', { level: 1, name: 'Clients' })).toBeVisible();
    await expect(page.locator('.hp-pill, .hp-special, .hp-bottombar')).toHaveCount(0);
    const [bar, side, main] = [await boxOf(page, '.hp-topbar'), await boxOf(page, '.hp-sidebar'), await boxOf(page, '.hp-page')];
    expect(bar.y).toBeLessThan(NEAR);
    expect(side.x).toBeLessThan(NEAR);
    expect(side.y).toBeGreaterThanOrEqual(bar.y + bar.height - NEAR);
    expect([overlaps(bar, side), overlaps(side, main)]).toEqual([false, false]);
    await topBarIsClear(DESKTOP.width);
    await attachScreenshot(page, 'portal-chrome-desktop-en');
  });

  await step('Scrolled, the frame stays usable and the page stays axe-clean', async () => {
    await page.mouse.wheel(0, 600);
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(0);
    await expectOnlyKnownAxeViolations(page, 'portalSignedIn');
    await attachScreenshot(page, 'portal-chrome-desktop-scrolled-en');
  });

  await step('In dark mode the frame keeps its contrast', async () => {
    await page.emulateMedia({ colorScheme: 'dark' });
    await expectOnlyKnownAxeViolations(page, 'portalSignedIn');
    await attachScreenshot(page, 'portal-chrome-desktop-dark');
    await page.emulateMedia({ colorScheme: 'light' });
  });

  await step('In Arabic on a desktop, the sidebar is on the right', async () => {
    await api.open(page, `/p/${OFFICE_A}/clients`, 'ar');
    await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
    const [side, main] = [await boxOf(page, '.hp-sidebar'), await boxOf(page, '.hp-page')];
    expect(Math.abs(DESKTOP.width - (side.x + side.width))).toBeLessThan(20);
    expect(overlaps(side, main)).toBe(false);
    await topBarIsClear(DESKTOP.width);
    await attachScreenshot(page, 'portal-chrome-desktop-ar');
  });

  await step('On a 375px phone, the places are a bar at the bottom and the person is at the top end', async () => {
    await page.setViewportSize(PHONE);
    await api.open(page, `/p/${OFFICE_A}/clients`);
    await expect(page.locator('.hp-sidebar')).toHaveCount(0);
    const [bottom, island] = [await boxOf(page, '.hp-bottombar'), await boxOf(page, '.hp-island')];
    expect(Math.abs(PHONE.height - (bottom.y + bottom.height))).toBeLessThan(NEAR);
    expect(island.x + island.width / 2).toBeGreaterThan(PHONE.width / 2);
    await expect(page.locator('.hp-profile-chip-name')).toHaveText('Nour Studio');
    await expect(page.locator('.hp-island')).toHaveAttribute('aria-label', 'Settings');
    await topBarIsClear(PHONE.width);
    expect(await noSidewaysScroll(page)).toBe(true);
    await attachScreenshot(page, 'portal-chrome-phone-en');
  });

  await step('Typing in the page search hides the bottom bar for the keyboard; leaving the field brings it back', async () => {
    const bar = page.locator('.hp-bottombar');
    await page.locator('.hp-page .hp-search input').focus();
    await expect(bar).toBeHidden();
    await page.locator('.hp-page .hp-search input').blur();
    await expect(bar).toBeVisible();
  });

  await step('In Arabic on the phone, the person moves to the top left', async () => {
    await api.open(page, `/p/${OFFICE_A}/clients`, 'ar');
    const island = await boxOf(page, '.hp-island');
    expect(island.x + island.width / 2).toBeLessThan(PHONE.width / 2);
    await topBarIsClear(PHONE.width);
    await attachScreenshot(page, 'portal-chrome-phone-ar');
  });

  for (const language of ['en', 'ar'] as const) {
    await step(`At 320px in ${language === 'en' ? 'English' : 'Arabic'}, nothing scrolls sideways and no label in the bar is cut`, async () => {
      await page.setViewportSize(NARROW);
      await api.open(page, `/p/${OFFICE_A}/clients`, language);
      await expect(page.locator('.hp-bottombar')).toBeVisible();
      expect(await noSidewaysScroll(page)).toBe(true);
      const cut = await page.locator('.hp-bottombar .hp-nav-name').evaluateAll((names) => names.filter((name) => name.scrollWidth > name.clientWidth).map((name) => name.textContent));
      expect(cut).toEqual([]);
      const bar = await boxOf(page, '.hp-bottombar');
      expect(bar.x).toBeGreaterThanOrEqual(0);
      expect(bar.x + bar.width).toBeLessThanOrEqual(NARROW.width);
      await topBarIsClear(NARROW.width);
      await attachScreenshot(page, `portal-chrome-320-${language}`);
    });
  }

  for (const language of ['en', 'ar'] as const) {
    await step(`On a 768px tablet in ${language === 'en' ? 'English' : 'Arabic'}, a long profile name never covers the top bar's buttons`, async () => {
      await page.setViewportSize(TABLET);
      await api.open(page, `/p/${OFFICE_B}/clients`, language);
      await expect(page.locator('.hp-profile-chip-name')).toBeVisible();
      await topBarIsClear(TABLET.width);
      expect(await noSidewaysScroll(page)).toBe(true);
      await attachScreenshot(page, `portal-chrome-768-${language}`);
    });
  }
});

test('the You island is the person only, opens You › Account lit, and a second press returns to the exact page', { tag: '@portal.shell.island' }, async ({ page, step }) => {
  const api = seeded();
  const island = page.locator('.hp-island');

  await step('Open a client: the island is the avatar, with no profile name or ring; the profile is the chip’s', async () => {
    await page.setViewportSize(DESKTOP);
    await api.open(page, `/p/${OFFICE_A}/clients/${C1}`);
    await expect(island).toHaveAttribute('aria-label', 'Settings');
    await expect(island).not.toContainText('Nour Studio');
    await expect(page.locator('#hp-profile-chip')).toContainText('Nour Studio');
    await expect(island).not.toHaveAttribute('aria-current', 'page');
  });

  await step('Press the island: You › Account opens and the island is lit; the chip stays', async () => {
    await island.click();
    await expect(page).toHaveURL(new RegExp(`/p/${OFFICE_A}/settings`));
    await expect(island).toHaveAttribute('aria-current', 'page');
    await expect(page.locator('nav.hp-settings-list').getByRole('link', { name: /^Sign-in & security/ })).toHaveAttribute('aria-current', 'page');
    // MUT-2540: the switcher is in the top bar of every page, Settings included
    await expect(page.locator('#hp-profile-chip')).toContainText('Nour Studio');
    await attachScreenshot(page, 'portal-island-on-en');
  });

  await step('Press it again: back on that client, not the Clients list', async () => {
    await island.click();
    await expect(page).toHaveURL(new RegExp(`/p/${OFFICE_A}/clients/${C1}$`));
    await expect(island).not.toHaveAttribute('aria-current', 'page');
  });

  await step('Open You again, then leave it from a tab', async () => {
    await island.click();
    await page.getByRole('navigation', { name: 'Sections', exact: true }).getByRole('link', { name: 'Income', exact: true }).click();
    await page.getByRole('tablist', { name: 'Income sections' }).getByRole('tab', { name: 'Collected' }).click();
    await expect(page).toHaveURL(new RegExp(`/p/${OFFICE_A}/owed\\?view=received$`));
    await expect(island).not.toHaveAttribute('aria-current', 'page');
  });

  await step('From a profile’s Reports, through every business together, the chip reads All profiles and switching lands on that profile’s Reports', async () => {
    const sidebar = page.getByRole('navigation', { name: 'Sections', exact: true });
    await sidebar.getByRole('link', { name: 'Reports', exact: true }).click();
    await page.getByRole('link', { name: 'All my businesses' }).click();
    await expect(page).toHaveURL(/\/reports\?back=/);
    await expect(page.locator('#hp-profile-chip')).toContainText('All profiles');
    await page.getByRole('list', { name: 'Your profiles' }).getByRole('link', { name: /^Nour Studio,/ }).click();
    await expect(page).toHaveURL(new RegExp(`/p/${OFFICE_A}/reports\\?`));
    await expect(sidebar.getByRole('link', { name: 'Reports', exact: true })).toHaveAttribute('aria-current', 'page');
    await openProfileSheet(page);
    await page.getByRole('dialog', { name: 'Switch' }).locator('[data-profile-row]', { hasText: 'Nour Accounting' }).click();
    await expect(page).toHaveURL(new RegExp(`/p/${OFFICE_B}/reports$`));
  });
});

/**
 * The view transitions the router starts, read in the page: the type it named and the animation on the incoming
 * page's snapshot (`::view-transition-new(root)`). jsdom has no view transitions, so this is the motion's proof (D6).
 */
async function watchViewTransitions(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const log: { types: string[]; incoming: string[] }[] = [];
    (window as unknown as { __qaVt: typeof log }).__qaVt = log;
    const start = document.startViewTransition?.bind(document);
    if (!start) return;
    document.startViewTransition = ((arg: StartViewTransitionOptions | ViewTransitionUpdateCallback) => {
      const transition = start(arg as StartViewTransitionOptions);
      const entry = { types: typeof arg === 'object' && arg.types ? [...arg.types] : [], incoming: [] as string[] };
      log.push(entry);
      void transition.ready.then(() => {
        entry.incoming = document
          .getAnimations()
          .filter((animation) => (animation.effect as KeyframeEffect | null)?.pseudoElement === '::view-transition-new(root)')
          .map((animation) => (animation as CSSAnimation).animationName);
      });
      return transition;
    }) as typeof document.startViewTransition;
  });
}

const transitions = (page: Page) => page.evaluate(() => (window as unknown as { __qaVt: { types: string[]; incoming: string[] }[] }).__qaVt);
const lastTransition = async (page: Page) => {
  await expect.poll(async () => (await transitions(page)).at(-1)?.incoming.length ?? 0).toBeGreaterThan(0);
  return (await transitions(page)).at(-1);
};

test('pages slide by depth, mirrored in Arabic, the You page grows from the island, and reduced motion cross-fades', { tag: '@portal.shell.page-motion' }, async ({ page, step }) => {
  const api = seeded();
  await watchViewTransitions(page);

  await step('Open Customers: the browser takes view-transition types, as the router checks them', async () => {
    await page.setViewportSize(DESKTOP);
    await api.open(page, `/p/${OFFICE_A}/clients`);
    await expect(page.getByRole('heading', { level: 1, name: 'Clients' })).toBeVisible();
    expect(await page.evaluate(() => [CSS.supports('selector(:active-view-transition-type(a))'), CSS.supports('selector(:active-view-transition-type(a)')])).toEqual([true, true]);
  });

  await step('Customers → a client slides forward, in from the inline end', async () => {
    await page.locator(`a[href="/p/${OFFICE_A}/clients/${C1}"]`).first().click();
    await expect(page).toHaveURL(new RegExp(`/p/${OFFICE_A}/clients/${C1}`));
    expect(await lastTransition(page)).toEqual({ types: ['forward'], incoming: ['hp-vt-in-from-right'] });
  });

  await step('Its back link slides the other way', async () => {
    await page.getByRole('main').getByRole('link', { name: 'All clients', exact: true }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'Clients' })).toBeVisible();
    expect(await lastTransition(page)).toEqual({ types: ['back'], incoming: ['hp-vt-in-from-left'] });
  });

  await step('Tab to tab cross-fades', async () => {
    await page.getByRole('navigation', { name: 'Sections', exact: true }).getByRole('link', { name: 'Income', exact: true }).click();
    expect(await lastTransition(page)).toEqual({ types: ['fade'], incoming: ['hp-vt-fade-in'] });
  });

  await step('The You page grows out of the island', async () => {
    await page.locator('.hp-island').click();
    expect(await lastTransition(page)).toEqual({ types: ['island'], incoming: ['hp-vt-grow-from-right'] });
  });

  await step('Opening a drawer starts no transition: drawers never fade the page', async () => {
    // MUT-2620: the list's Plan row opens Billing itself
    const before = (await transitions(page)).length;
    await page.locator('nav.hp-settings-list').getByRole('button', { name: /^Plan/ }).click();
    await expect(page.getByRole('dialog', { name: 'Billing' })).toBeVisible();
    expect((await transitions(page)).length).toBe(before);
    await page.keyboard.press('Escape');
  });

  await step('In Arabic, forward comes in from the left and back from the right', async () => {
    await api.open(page, `/p/${OFFICE_A}/clients`, 'ar');
    await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
    await page.locator(`a[href="/p/${OFFICE_A}/clients/${C1}"]`).first().click();
    expect(await lastTransition(page)).toEqual({ types: ['forward'], incoming: ['hp-vt-in-from-left'] });
    await page.getByRole('main').getByRole('link', { name: AR_HOSTED.client.back, exact: true }).click();
    expect(await lastTransition(page)).toEqual({ types: ['back'], incoming: ['hp-vt-in-from-right'] });
  });

  await step('With reduced motion, the same move only cross-fades', async () => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await api.open(page, `/p/${OFFICE_A}/clients`);
    await page.locator(`a[href="/p/${OFFICE_A}/clients/${C1}"]`).first().click();
    expect(await lastTransition(page)).toEqual({ types: ['forward'], incoming: ['hp-vt-fade-in'] });
  });
});

test.describe(() => {
  // the pill and its corners: what `portal_nav` off still serves
  test.use({ releaseSwitches: false });

  test('with reduced transparency the pill and the island are solid, with no blur', { tag: '@portal.shell.reduced-transparency' }, async ({ page, step }) => {
    const api = seeded();
    const glass = () => page.locator('.hp-pill').evaluate((el) => ({ filter: getComputedStyle(el).backdropFilter, background: getComputedStyle(el).backgroundColor }));
    /** The alpha of a computed colour, in any notation: `… / 0.74)` or rgba's fourth value; 1 when it has none. */
    const alphaOf = (color: string) => {
      const slash = /\/\s*([\d.]+)\)$/.exec(color);
      if (slash) return Number(slash[1]);
      const rgba = /^rgba\([^,]+,[^,]+,[^,]+,\s*([\d.]+)\)$/.exec(color);
      return rgba ? Number(rgba[1]) : 1;
    };

    await step('By default the pill is glass: blurred and see-through', async () => {
      await page.setViewportSize(DESKTOP);
      await api.open(page, `/p/${OFFICE_A}`);
      const { filter, background } = await glass();
      expect(filter).toContain('blur');
      expect(alphaOf(background)).toBeLessThan(1);
    });

    await step('Ask for reduced transparency (Chromium, through the DevTools protocol): solid, no blur', async () => {
      const cdp = await page.context().newCDPSession(page);
      await cdp.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-transparency', value: 'reduce' }] });
      await expect.poll(async () => (await glass()).filter).toBe('none');
      expect(alphaOf((await glass()).background)).toBe(1);
      await attachScreenshot(page, 'portal-chrome-reduced-transparency');
    });
  });
});

test('the keyboard meets the switcher, search, New, Notifications, Settings and then the sidebar, each with a visible focus ring', { tag: '@portal.shell.keyboard' }, async ({ page, step }) => {
  const api = seeded();
  const focused = () =>
    page.evaluate(() => {
      const el = document.activeElement as HTMLElement | null;
      return { name: el?.getAttribute('aria-label') ?? el?.textContent ?? '', current: el?.getAttribute('aria-current') ?? null, ring: el ? getComputedStyle(el).boxShadow : 'none' };
    });

  await step('Tab from the top of Income', async () => {
    await page.setViewportSize(DESKTOP);
    await api.open(page, `/p/${OFFICE_A}/owed`);
    await expect(page.getByRole('heading', { level: 1, name: 'Income' })).toBeVisible();
    await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
    const seen: Awaited<ReturnType<typeof focused>>[] = [];
    for (let i = 0; i < 14 && seen.at(-1)?.name !== 'Income'; i += 1) {
      await page.keyboard.press('Tab');
      const now = await focused();
      expect(now.ring, `${now.name} shows a focus ring`).not.toBe('none');
      seen.push(now);
    }
    const names = seen.map((item) => item.name);
    expect(names[0]).toBe('Profile: Nour Studio');
    expect(names).toContain('Notifications');
    expect(names.indexOf('Settings')).toBeGreaterThan(names.indexOf('Notifications'));
    expect(names.indexOf('Home')).toBeGreaterThan(names.indexOf('Settings'));
    expect(seen.at(-1)).toMatchObject({ name: 'Income', current: 'page' });
    expect(seen.slice(0, -1).map((item) => item.current).filter(Boolean)).toEqual([]);
  });

  await step('Enter on the island opens Settings, where the island is aria-current', async () => {
    for (let i = 0; i < 14 && (await focused()).name !== 'Settings'; i += 1) await page.keyboard.press('Shift+Tab');
    await page.keyboard.press('Enter');
    await expect(page.locator('.hp-island')).toHaveAttribute('aria-current', 'page');
  });
});

test('the clients list shows each client’s balance per currency, stacked and never summed (MUT-774)', { tag: '@portal.shell.client-balances' }, async ({ page, step }) => {
  const C3 = customer(2).id;
  const seed = () =>
    new FakeApi({
      profiles: [office(OFFICE_A, 'Nour Studio')],
      clients: 4,
      receivables: [
        receivable(1, { customerId: C1, gross: '1200.00' }),
        receivable(2, { customerId: C2, gross: '300.00' }),
        receivable(3, { customerId: C2, gross: '40.00', currency: 'USD' }),
        receivable(4, { customerId: C3, gross: '500.00' }),
      ],
      payments: [payment(1, { customerId: C1, amount: '1800.00' }), payment(2, { customerId: C2, amount: '50.00' }), payment(3, { customerId: C3, amount: '500.00' })],
    });
  const row = (name: string) => page.getByRole('row', { name: new RegExp(name) });

  await step('Open Clients with one client in credit, one owing in ILS and USD, one settled and one with no movement', async () => {
    const api = seed();
    await api.open(page, `/p/${OFFICE_A}/clients`);
    await expect(page.getByRole('columnheader', { name: 'Balance' })).toBeVisible();
    await expect(row('Client 1').getByTestId('client-balance-ILS')).toHaveText(/^Client in credit · .*600\.00$/);
    await expect(row('Client 2').getByTestId('client-balance-ILS')).toContainText('250.00');
    await expect(row('Client 2').getByTestId('client-balance-USD')).toContainText('40.00');
    await expect(row('Client 3').getByText('Collected', { exact: true })).toBeVisible();
    await expect(row('Client 4').getByRole('cell', { name: '—' }).first()).toBeVisible();
    expect(api.calls('GET', /^\/v1\/customer-balances$/).length).toBeGreaterThan(0);
  });

  await step('Open Clients in Arabic', async () => {
    const api = seed();
    await api.open(page, `/p/${OFFICE_A}/clients`, 'ar');
    await expect(page.getByRole('columnheader', { name: 'الرصيد' })).toBeVisible();
    await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
    await expectNoHorizontalOverflow(page, 'Clients with balances in Arabic');
  });
});

test('a client with no movements opens to the ledger-empty scene (MUT-774)', { tag: '@portal.shell.ledger-empty' }, async ({ page, step }) => {
  await step('Open a client that has no movements yet', async () => {
    // A client with no movement: its summary has no currency, so the card has nothing to show.
    const api = new FakeApi({ profiles: [office(OFFICE_A, 'Nour Studio')], clients: 1, customerSummaries: [{ ...customerSummary(C1, { currency: 'ILS', outstanding: '0.00', overdue: '0.00', status: 'SETTLED', matters: [] }), currencies: [] }] });
    await api.open(page, `/p/${OFFICE_A}/clients/${C1}`);
    const empty = page.getByTestId('ledger-empty');
    await expect(empty).toContainText('No movements yet');
    await expect(empty.locator('[data-scene="ledger-empty"]')).toBeVisible();
  });
});


test('the bell shows a dot while anything is unread, lists the notifications, and a row opens its target and clears the dot', { tag: '@portal.shell.bell' }, async ({ page, step }) => {
  const api = new FakeApi({
    profiles: [office(OFFICE_A, 'Nour Studio')],
    extraFeatures: ['accountant_threads'],
    notifications: [
      { id: 'message:m1', kind: 'message', reminderKind: null, profileId: OFFICE_A, profileName: 'Nour Studio', subject: 'Samir Accounting', at: '2026-12-16T08:00:00.000Z', read: false, target: { type: 'thread', threadId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', profileId: OFFICE_A } },
      { id: 'reminder:r1', kind: 'reminder', reminderKind: 'receipts_ready', profileId: OFFICE_A, profileName: 'Nour Studio', subject: null, at: '2026-12-16T07:00:00.000Z', read: false, target: { type: 'receipts', profileId: OFFICE_A } },
    ],
  });
  const bell = () => page.getByRole('button', { name: /^Notifications/ });

  await step('Open Expenses with two unread notifications', async () => {
    await api.open(page, `/p/${OFFICE_A}/expenses`);
    await expect(page.getByRole('button', { name: 'Notifications, new' })).toBeVisible();
    await expect(page.getByTestId('bell-dot')).toBeVisible();
  });

  await step('Press the bell', async () => {
    await bell().click();
    const list = page.getByRole('dialog', { name: 'Notifications' });
    await expect(list.getByText(/Message from .Samir Accounting/)).toBeVisible();
    await expect(list.getByText('Receipts read')).toBeVisible();
    await attachScreenshot(page, 'portal-bell-en');
  });

  await step('Open the receipts notification', async () => {
    await page.getByRole('button', { name: /Receipts read/ }).click();
    await expect(page).toHaveURL(new RegExp(`/p/${OFFICE_A}/(expenses$|waiting\\?filter=check)`));
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(page.getByTestId('bell-dot')).toBeVisible();
  });

  await step('Press the bell again and open the message notification: the conversation opens', async () => {
    const conversations = new ConversationsStub({ [OFFICE_A]: 'Nour Studio' });
    conversations.seed(OFFICE_A, [{ from: 'accountant', body: 'Please send the September receipts' }]).id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
    await page.route(/\/v1\/threads\//, async (route) => {
      const request = route.request();
      const url = new URL(request.url());
      const answer = conversations.answer(request.method(), url.pathname.slice(url.pathname.indexOf('/v1/')), url, null);
      await (answer ? route.fulfill(answer) : route.fallback());
    });
    await bell().click();
    await page.getByRole('button', { name: /Message from .Samir Accounting/ }).click();
    await expect(page).toHaveURL(/\?thread=aaaaaaaa-/);
    await expect(page.getByRole('dialog')).toContainText('Please send the September receipts');
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Notifications', exact: true })).toBeVisible();
    await expect(page.getByTestId('bell-dot')).toHaveCount(0);
  });
});
