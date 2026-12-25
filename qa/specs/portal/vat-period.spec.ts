import { test, expect } from '../../support/qa';
import { expectNoHorizontalOverflow } from '../../support/brand';
import { OFFICE_A, OFFICE_B, office } from '../../support/portal';
import { actAsPerson } from '../../support/posthog';
import { CAFE, CARD_PROFILE, ClientBooksApi, STUDIO, type StubClient, type StubVat } from '../../support/clientBooksApi';
import { FakeApi, type StubVatPeriod } from '../../support/portalApi';

/**
 * MUT-783 (epic MUT-762; MUT-782's routes, ADR-343): the client's VAT period on home and the accountant's desk, over
 * in-memory APIs that answer the way the server does. One role per flow; the handover between them is MUT-782's route tests.
 */

const PHONE = { width: 375, height: 812 };
const HOME = `/p/${OFFICE_A}`;
const KEY = '2026-B5';

const period = (state: StubVatPeriod['state'], over: Partial<StubVatPeriod> = {}): StubVatPeriod => ({
  periodKey: KEY, kind: 'BIMONTHLY', year: 2026, firstMonth: 9, lastMonth: 10, startDate: '2026-09-01', endDate: '2026-10-31', due: '2026-11-15', state, note: null,
  announcedAt: new Date().toISOString(), doneAt: null, ...over,
});

const client = (profileId: string, name: string, ownerName: string): StubClient => ({ profileId, name, ownerName, status: 'active', entriesThisMonth: 4, lastActivityAt: new Date().toISOString() });
const CAFE_C = client(CAFE, 'Café Nour', 'Samer Haddad');
const BAKERY_C = client(CARD_PROFILE, 'Bakery', 'Layla Saeed');
const STUDIO_C = client(STUDIO, 'Studio', 'Rana Haddad');

const deskVat = (): Record<string, StubVat> => ({
  // A far filing day, so the desk reads the day (Nov 15), not how late it is against today's clock
  [CAFE]: { chosenKind: null, period: period('OPEN', { due: '2099-11-15' }) },
  [CARD_PROFILE]: { chosenKind: null, period: period('CLIENT_DONE', { due: '2099-11-15' }) },
  [STUDIO]: { chosenKind: null, period: period('CONFIRMED', { due: '2099-11-15' }) },
});
const rowOf = (page: import('@playwright/test').Page, name: string) => page.getByRole('table', { name: 'Client books' }).getByRole('row').filter({ hasText: name });

test('A client sees the VAT period that ended on home and says all receipts are sent, once', { tag: '@portal.vat-period.client-done' }, async ({ page, step }) => {
  const api = new FakeApi({ profiles: [office(OFFICE_A, 'Nour Studio')], vatPeriod: period('OPEN') });

  await step('Open home with a VAT period that ended and nothing else waiting', async () => {
    await api.open(page, HOME);
    const group = page.getByRole('region', { name: 'VAT · Sep – Oct 2026' });
    await expect(group).toBeVisible();
    await expect(group.getByText('Nov 15')).toBeVisible();
    await expect(group.getByRole('button', { name: 'Done' })).toBeVisible();
    await expect(page.getByRole('main').locator('.hp-amount')).toHaveCount(0);
  });

  await step('Tap Done', async () => {
    const group = page.getByRole('region', { name: 'VAT · Sep – Oct 2026' });
    await group.getByRole('button', { name: 'Done' }).click();
    await expect(group.getByText('Waiting for your accountant')).toBeVisible();
    await expect(group.getByRole('button', { name: 'Done' })).toHaveCount(0);
    expect(api.calls('POST', new RegExp(`/vat-periods/${KEY}/done$`))).toHaveLength(1);
  });

  await step('Open home in Arabic at 375 px', async () => {
    await page.setViewportSize(PHONE);
    const arabic = new FakeApi({ profiles: [office(OFFICE_A, 'Nour Studio')], vatPeriod: period('OPEN', { firstMonth: 1, lastMonth: 2 }) });
    await arabic.open(page, HOME, 'ar');
    const group = page.getByRole('region', { name: /ضريبة القيمة المضافة/ });
    await expect(group).toBeVisible();
    await expect(group).toContainText('كانون الثاني');
    await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
    await expectNoHorizontalOverflow(page, 'Home VAT period, Arabic, 375');
  });
});

test('An accountant sees who is waiting on the desk and confirms a client\'s period', { tag: '@portal.vat-period.desk-confirm' }, async ({ page, step }) => {
  const api = new ClientBooksApi({ clients: [CAFE_C, BAKERY_C, STUDIO_C], vat: deskVat() });

  await step('Open the desk with clients in each state', async () => {
    await api.open(page, '/client-books');
    await expect(rowOf(page, 'Café Nour')).toContainText('Waiting for documents');
    await expect(rowOf(page, 'Café Nour')).toContainText('Sep – Oct 2026');
    await expect(rowOf(page, 'Café Nour')).toContainText('Nov 15');
    await expect(rowOf(page, 'Bakery')).toContainText('Ready');
    await expect(rowOf(page, 'Studio')).toContainText('Filed');
    const chips = page.getByRole('group', { name: 'Status' });
    await expect(chips.getByRole('button', { name: /Ready/ })).toContainText('1');
  });

  await step('Filter to the clients who sent', async () => {
    await page.getByRole('group', { name: 'Status' }).getByRole('button', { name: /Ready/ }).click();
    await expect(rowOf(page, 'Bakery')).toBeVisible();
    await expect(rowOf(page, 'Café Nour')).toHaveCount(0);
  });

  await step('Open the client\'s book from the status and confirm', async () => {
    await rowOf(page, 'Bakery').getByRole('link', { name: 'VAT period: Bakery' }).click();
    const strip = page.getByTestId('client-period-strip');
    await expect(strip.getByText('Ready')).toBeVisible();
    await strip.getByRole('button', { name: /^Confirm/ }).click();
    await expect(strip.getByText('Filed')).toBeVisible();
    await page.getByTestId('client-book-band').getByRole('link', { name: 'Clients, as you left them' }).click();
    await page.getByRole('group', { name: 'Status' }).getByRole('button', { name: /^Filed/ }).click();
    await expect(rowOf(page, 'Bakery')).toContainText('Filed');
    await rowOf(page, 'Bakery').getByRole('link', { name: 'VAT period: Bakery' }).click();
    await expect(strip.getByText('Filed')).toBeVisible();
    await expect(strip.getByRole('button', { name: /^Confirm/ })).toHaveCount(0);
    const [post] = api.calls('POST', `/v1/clients/${CARD_PROFILE}/vat-periods/${KEY}/review`);
    expect(post?.body).toEqual({ decision: 'CONFIRMED' });
  });
});

test('An accountant asks a client for more receipts with a note, and chooses how often the client files', { tag: '@portal.vat-period.desk-ask-more' }, async ({ page, step }) => {
  const api = new ClientBooksApi({ clients: [CAFE_C, BAKERY_C, STUDIO_C], vat: deskVat() });
  await api.open(page, `/client-books?vat=${CARD_PROFILE}`);
  const drawer = page.getByRole('dialog', { name: 'Bakery' });

  await step('Open a client\'s VAT drawer and choose Ask for missing receipts', async () => {
    await expect(drawer.getByText('Ready')).toBeVisible();
    await drawer.getByRole('button', { name: 'Ask for missing receipts' }).click();
    const note = drawer.getByRole('textbox', { name: 'Note' });
    await expect(note).toBeVisible();
    await expect(note).toHaveAttribute('maxlength', '200');
    await expect(drawer.getByRole('spinbutton', { name: 'Receipts asked for' })).toHaveValue('3');
    await expect(drawer.getByRole('region', { name: 'What the owner receives' })).toContainText('3 receipts');
  });

  await step('Write a note and send it', async () => {
    await drawer.getByRole('textbox', { name: 'Note' }).fill('October fuel');
    await drawer.getByRole('button', { name: 'Ask for missing receipts' }).click();
    await expect(drawer.getByRole('textbox', { name: 'Note' })).toHaveCount(0);
    await expect(drawer.getByText('More needed')).toBeVisible();
    await expect(drawer.getByText('October fuel')).toBeVisible();
    const [post] = api.calls('POST', `/v1/clients/${CARD_PROFILE}/vat-periods/${KEY}/review`);
    expect(post?.body).toEqual({ decision: 'MORE_NEEDED', note: 'October fuel' });
  });

  await step('Choose "Monthly" for the client', async () => {
    await drawer.getByRole('combobox', { name: 'VAT period' }).selectOption('MONTHLY');
    await expect.poll(() => api.calls('PUT', `/v1/clients/${CARD_PROFILE}/vat-period`)[0]?.body).toEqual({ kind: 'MONTHLY' });
  });
});

test('A client sees what the accountant did with the period: more needed with the note, then confirmed', { tag: '@portal.vat-period.client-result' }, async ({ page, step }) => {
  const api = new FakeApi({ profiles: [office(OFFICE_A, 'Nour Studio')], vatPeriod: period('MORE_NEEDED', { note: 'October fuel', doneAt: new Date().toISOString() }) });
  const group = () => page.getByRole('region', { name: 'VAT · Sep – Oct 2026' });

  await step('Open home with a period the accountant asked more for', async () => {
    await api.open(page, HOME);
    await expect(group().getByText('Your accountant needs more')).toBeVisible();
    await expect(group().getByText('October fuel')).toBeVisible();
    await expect(group().getByRole('button', { name: 'Done' })).toBeVisible();
  });

  await step('Tap Done again', async () => {
    await group().getByRole('button', { name: 'Done' }).click();
    await expect(group().getByText('Waiting for your accountant')).toBeVisible();
    await expect(group().getByRole('button', { name: 'Done' })).toHaveCount(0);
    await expect(group().getByText('October fuel')).toHaveCount(0);
  });

  await step('Open home with a period the accountant confirmed', async () => {
    const confirmed = new FakeApi({ profiles: [office(OFFICE_A, 'Nour Studio')], vatPeriod: period('CONFIRMED') });
    await confirmed.open(page, HOME);
    await expect(group().getByText('Confirmed by your accountant')).toBeVisible();
    await expect(group().getByRole('button', { name: 'Done' })).toHaveCount(0);
  });
});

/** MUT-1323: the detailed VAT report (PCN874) on the owner's Download a period, for the VAT period that ended. */
test('The owner downloads the detailed VAT report of the VAT period that ended', { tag: '@portal.vat-period.vat-detailed-download' }, async ({ page, step, analytics }) => {
  const OCTOBER = { key: '2026-M10', from: '2026-10', to: '2026-10' };
  const api = new FakeApi({ profiles: [office(OFFICE_A, 'Nour Personal'), office(OFFICE_B, 'Studio')], accountants: { [OFFICE_B]: [] }, periodDownloads: true, vatDetailed: OCTOBER, usageConsent: {}, moments: true });
  const section = page.locator('section', { has: page.getByRole('heading', { name: 'Download a period' }) }).last();

  await step('Open Sharing on a company whose period status names October as the ended VAT period', async () => {
    await actAsPerson(page);
    await api.open(page, `/p/${OFFICE_B}`);
    await page.getByRole('complementary', { name: 'Share usage counts?' }).getByRole('button', { name: 'Share', exact: true }).click();
    await expect.poll(() => analytics.events().some((e) => e.event === 'analytics_opted_in'), { timeout: 15_000 }).toBe(true);
    await page.goto(`/p/${OFFICE_B}/profiles/${OFFICE_B}/accountant`);
    await expect(section).toBeVisible();
    for (const name of ['Excel report', 'Documents (zip)', 'Detailed VAT report (PCN874)']) await expect(section.getByRole('button', { name, exact: true })).toBeVisible();
  });

  await step('Press Detailed VAT report (PCN874)', async () => {
    await section.getByRole('button', { name: 'Detailed VAT report (PCN874)' }).click();
    const status = section.getByRole('status');
    await expect(status).toContainText('3 sales · 2 purchases');
    await expect(status).toContainText('1 expense left out: no supplier number');
    const asked = api.last('GET', /\/v1\/period-downloads\/ticket$/);
    expect([asked?.query.get('type'), asked?.query.get('from'), asked?.query.get('to')]).toEqual(['vat-detailed', '2026-10', '2026-10']);
  });

  await step('Press Download', async () => {
    const download = page.waitForEvent('download');
    await section.getByRole('button', { name: 'Download', exact: true }).click();
    expect((await download).suggestedFilename()).toBe('PCN874-514713288-202610.txt');
    await expect.poll(() => analytics.events().some((e) => e.event === 'period_downloaded'), { timeout: 15_000 }).toBe(true);
    expect(analytics.events().find((e) => e.event === 'period_downloaded')!.properties).toMatchObject({ place: 'owner', file: 'vat_detailed', months: 1 });
  });

  await step('In Arabic at 375 px', async () => {
    await page.setViewportSize(PHONE);
    const arabic = new FakeApi({ profiles: [office(OFFICE_A, 'Nour Personal'), office(OFFICE_B, 'Studio')], accountants: { [OFFICE_B]: [] }, periodDownloads: true, vatDetailed: OCTOBER });
    await arabic.open(page, `/p/${OFFICE_B}/profiles/${OFFICE_B}/accountant`, 'ar');
    await expect(page.getByRole('button', { name: 'تقرير ضريبة القيمة المضافة المفصّل (PCN874)' })).toBeVisible();
    await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
    await expectNoHorizontalOverflow(page, 'Sharing download, Arabic, 375');
  });
});
