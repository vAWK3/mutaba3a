import { test, expect } from '../../support/qa';
import { passBillingAddress, FIRM, OFFICE_A, OFFICE_B, QA_TERMS_VERSION, QA_USER_ID, customer, malafatFirm, office, type StubOwner, type StubProfile } from '../../support/portal';
import { FakeApi, apiError, category, receivable, todayInJerusalem, uid, dmy } from '../../support/portalApi';
import { youRow, openProfileSheet } from '../../support/you';
import { pickCategory } from '../../support/categoryPicker';

/**
 * Hosted profiles (MUT-183): New profile and Manage profiles, both drawers on
 * the shell, opened from the profile switcher. The in-memory API
 * (qa/support/portalApi.ts) keeps each profile's version, so a PATCH with a
 * stale If-Match is refused as the server refuses it.
 */

/** MUT-2540: the open business's settings are on Business (the switcher only switches); its Business details card. */
async function openBusinessDetails(page: import('@playwright/test').Page) {
  await page.getByRole('navigation', { name: 'Sections' }).getByRole('link', { name: 'Business', exact: true }).click();
  await page.getByTestId('business-page').getByRole('link', { name: /^Business details/ }).click();
}

/** MUT-2540: a business's settings: switch to it if it isn't open, then Business, then its Details card. */
async function openProfileSettings(page: import('@playwright/test').Page, name: string) {
  const chip = page.locator('#hp-profile-chip');
  if (!(await chip.textContent())?.includes(name)) {
    await openProfileSheet(page);
    await page.getByRole('dialog', { name: 'Switch' }).locator('[data-profile-row]').filter({ hasText: name }).click();
    await expect(chip).toContainText(name);
  }
  await page.getByRole('navigation', { name: 'Sections' }).getByRole('link', { name: 'Business', exact: true }).click();
  await page.getByTestId('business-page').getByRole('link', { name: /^Business details/ }).click();
  await expect(page.getByTestId('profile-page')).toBeVisible();
}

/**
 * MUT-1657: a profile's settings are one page, `/p/:open/profiles/:id[/:section]`; the section sits in the pane beside the
 * list of sections (no dialog, no profile chip). `settings` is that pane.
 */
const settings = (page: import('@playwright/test').Page) => page.locator('section.hp-settings-pane');
// MUT-2617: a business's owners are on its Team page; the old Owners address opens it
const ownersPath = (_open: string, id: string) => `/p/${id}/firm`;
const ownersOf = (page: import('@playwright/test').Page) => page.getByRole('region', { name: 'Owners' });
const backFromPage = (page: import('@playwright/test').Page) => page.getByTestId('profile-page').getByRole('link', { name: /Back/ });

test('Edit a profile’s name and currency; a change made elsewhere first asks for Reload', { tag: '@portal.profiles.edit' }, async ({ page, step }) => {
  const api = new FakeApi({ profiles: [office(OFFICE_A, 'Nour Studio'), office(OFFICE_B, 'Nour Accounting'), malafatFirm()], identity: {} });
  const pane = settings(page);
  const save = page.locator('button[form="hosted-profile-edit-form"]');

  await step('Open the profile chip’s sheet: it only switches, with no gears and no Manage profiles', async () => {
    await api.open(page, `/p/${OFFICE_A}/clients`);
    await openProfileSheet(page);
    const list = page.getByRole('dialog', { name: 'Switch' });
    await expect(list.getByRole('button', { name: 'Manage profiles' })).toHaveCount(0);
    await expect(list.locator('[data-profile-row]').filter({ hasText: 'Nour Accounting' })).toBeVisible();
    await expect(list.getByRole('button', { name: / settings$/ })).toHaveCount(0);
    await page.keyboard.press('Escape');
  });

  await step('Business, then Details: name, currency, the time zone as a fact, and Save waits for a change', async () => {
    await openProfileSettings(page, 'Nour Studio');
    await expect(page).toHaveURL(new RegExp(`/profiles/${OFFICE_A}(/details)?(\\?.*)?$`));
    await expect(page.getByTestId('profile-page').getByRole('heading', { level: 1, name: 'Nour Studio' })).toBeVisible();
    await expect(pane.getByRole('textbox', { name: 'Name', exact: true })).toHaveValue('Nour Studio');
    await expect(pane.getByLabel('Currency')).toHaveValue('ILS');
    await expect(pane).toContainText('Asia/Jerusalem');
    // MUT-2617: the tax details sit on the same page with their own Save; the name's Save shows once something is changed
    await expect(save).toHaveCount(0);
  });

  await step('Meanwhile it is renamed on the phone; rename it here and save: refused, with Reload', async () => {
    api.editedElsewhere(OFFICE_A, { name: 'Nour Studio Ltd' });
    await pane.getByRole('textbox', { name: 'Name', exact: true }).fill('Nour Design Studio');
    await pane.getByLabel('Currency').selectOption('USD');
    await save.click();
    await expect(pane.getByRole('alert')).toContainText('This profile was changed elsewhere. Reload to see the latest, then save again.');
    expect(api.last('PATCH', /^\/v1\/profiles\//)?.headers['if-match']).toBe('1');
  });

  await step('Reload: the form shows the name it has now', async () => {
    await pane.getByRole('button', { name: 'Reload' }).click();
    await expect(pane.getByRole('textbox', { name: 'Name', exact: true })).toHaveValue('Nour Studio Ltd');
    await expect(pane.getByRole('alert')).toHaveCount(0);
  });

  await step('Rename and change the currency again, and save', async () => {
    await pane.getByRole('textbox', { name: 'Name', exact: true }).fill('Nour Design Studio');
    await pane.getByLabel('Currency').selectOption('USD');
    await save.click();
    const patch = api.last('PATCH', /^\/v1\/profiles\//);
    await expect.poll(() => patch?.headers['if-match']).toBe('2');
    expect(patch?.body).toEqual({ name: 'Nour Design Studio', defaultCurrency: 'USD' });
  });

  await step('Saved: the page stays on Details under its new name and currency, and Back shows the chip with the new name', async () => {
    await expect(page.getByTestId('toast-live')).toHaveText(/Profile saved/);
    await expect(pane.getByRole('textbox', { name: 'Name', exact: true })).toHaveValue('Nour Design Studio');
    await expect(pane.getByLabel('Currency')).toHaveValue('USD');
    await expect(page.getByTestId('profile-page').getByRole('heading', { level: 1, name: 'Nour Design Studio' })).toBeVisible();
    await backFromPage(page).click();
    await expect(page.locator('#hp-profile-chip')).toContainText('Nour Design Studio');
  });
});

test('Change a profile’s type: the cards say what each seeds and the confirm counts what loses its category', { tag: '@portal.profiles.type-change' }, async ({ page, step }) => {
  const api = new FakeApi({ profiles: [office(OFFICE_A, 'Nour Studio'), office(OFFICE_B, 'Nour Accounting')], uncategorizedOnTypeChange: 3 });
  const pane = settings(page);
  const cards = pane.getByRole('radiogroup', { name: 'Profile type' });

  await step('Switch to Nour Accounting and open its Details from Business', async () => {
    await api.open(page, `/p/${OFFICE_A}`);
    await openProfileSettings(page, 'Nour Accounting');
    await expect(cards.getByRole('radio', { name: /Business/ })).toBeChecked();
    await expect(cards).toContainText('Groceries, rent, car, health…');
    await expect(cards).toContainText('Office rent, software, travel, taxes…');
  });

  await step('Choose Personal and save: asked first, with the count', async () => {
    await cards.getByRole('radio', { name: /Personal/ }).check();
    await pane.getByRole('button', { name: 'Save' }).click();
    await expect(pane.getByRole('heading', { name: 'Switch to Personal?' })).toBeFocused();
    await expect(pane).toContainText("This profile's expense categories will be replaced with the Personal set.");
    await expect(pane).toContainText('3 expenses will become uncategorized.');
    expect(api.last('GET', /\/type-change$/)?.query.get('to')).toBe('PERSONAL');
    expect(api.calls('PATCH', /^\/v1\/profiles\//)).toHaveLength(0);
  });

  await step('Back returns to the form; Save and Switch to Personal sends the one change', async () => {
    await pane.getByRole('button', { name: 'Back' }).click();
    await expect(pane.getByRole('button', { name: 'Save' })).toBeFocused();
    await pane.getByRole('button', { name: 'Save' }).click();
    await pane.getByRole('button', { name: 'Switch to Personal' }).click();
    await expect.poll(() => api.calls('PATCH', /^\/v1\/profiles\//).length).toBe(1);
    expect(api.last('PATCH', /^\/v1\/profiles\//)?.body).toEqual({ type: 'PERSONAL' });
  });

  await step('Saved: a lasting note says Now Personal with the count that lost its category, and Personal is checked', async () => {
    await expect(pane).toContainText('Now Personal. 3 expenses are uncategorized.');
    await expect(pane.getByRole('link', { name: 'Open Expenses' })).toBeVisible();
    await expect(cards.getByRole('radio', { name: /Personal/ })).toBeChecked();
    await expect(page.getByTestId('profile-page')).toContainText('Personal');
  });
});

test('New profile: name and type are asked for, the zone can be changed, and the new profile opens', { tag: '@portal.profiles.create' }, async ({ page, step }) => {
  const api = new FakeApi({ profiles: [office(OFFICE_A, 'Nour Studio')] });
  const drawer = page.getByRole('dialog', { name: 'New profile' });

  await step('Choose + New profile on the profile chip’s sheet', async () => {
    await api.open(page, `/p/${OFFICE_A}`);
    await openProfileSheet(page);
    await youRow(page, 'Add a business').click();
    await expect(drawer).toBeVisible();
    await expect(drawer.getByLabel('Currency')).toHaveValue('ILS');
  });

  await step('Create it empty: the name and the type are asked for', async () => {
    await drawer.getByRole('button', { name: 'Create profile' }).click();
    await expect(drawer.getByText('Enter a name')).toBeVisible();
    await expect(drawer.getByText('Choose Personal or Business')).toBeVisible();
    expect(api.calls('POST', /^\/v1\/profiles$/)).toHaveLength(0);
  });

  await step('Name it Home, Personal, in JOD, and change the zone to Asia/Amman', async () => {
    await drawer.getByLabel('Name').fill('Home');
    await drawer.getByRole('radio', { name: /Personal/ }).check();
    await drawer.getByLabel('Currency').selectOption('JOD');
    await drawer.getByRole('button', { name: 'Change' }).click();
    await expect(drawer.getByLabel('Time zone')).toBeFocused();
    await drawer.getByLabel('Time zone').selectOption('Asia/Amman');
  });

  await step('The server refuses at the cap: the drawer says so and stops offering Create', async () => {
    api.once('POST', /^\/v1\/profiles$/, apiError(409, 'CONFLICT', { reason: 'PROFILE_LIMIT', limit: 6 }));
    await drawer.getByRole('button', { name: 'Create profile' }).click();
    await expect(drawer.getByRole('note')).toContainText("You've reached your limit of 6 profiles.");
    await expect(drawer.getByRole('button', { name: 'Create profile' })).toHaveAttribute('aria-disabled', 'true');
  });

  await step('Close and open it again (a slot freed up), then create', async () => {
    await drawer.getByRole('button', { name: 'Cancel' }).click();
    await openProfileSheet(page);
    await youRow(page, 'Add a business').click();
    await drawer.getByLabel('Name').fill('Home');
    await drawer.getByRole('radio', { name: /Personal/ }).check();
    await drawer.getByLabel('Currency').selectOption('JOD');
    await drawer.getByRole('button', { name: 'Change' }).click();
    await drawer.getByLabel('Time zone').selectOption('Asia/Amman');
    await drawer.getByRole('button', { name: 'Create profile' }).click();
    await expect(drawer).toHaveCount(0);
  });

  await step('The new profile opens, and the server got exactly what was chosen', async () => {
    await expect(page.getByTestId('toast-live')).toHaveText(/Home is ready/);
    await expect(page.locator('#hp-profile-chip')).toContainText('Home');
    await expect(page.getByRole('heading', { level: 1, name: 'Home' })).toBeVisible();
    const post = api.last('POST', /^\/v1\/profiles$/);
    expect(post?.body).toEqual({ name: 'Home', type: 'PERSONAL', defaultCurrency: 'JOD', timezone: 'Asia/Amman' });
    expect(post?.headers['idempotency-key']).toMatch(/^[0-9a-f-]{36}$/);
  });
});

test('A Malafat-fed profile cannot be edited here, and at the cap New profile says why it does nothing', { tag: '@portal.profiles.limits' }, async ({ page, step }) => {
  const owned = Array.from({ length: 6 }, (_, i) => office(uid(0x4, i + 1), `Office ${i + 1}`));
  const api = new FakeApi({ profiles: [...owned, malafatFirm()] });

  await step('Open the profile chip’s sheet with six owned profiles', async () => {
    await api.open(page, `/p/${owned[0].id}`);
    await openProfileSheet(page);
    const newProfile = youRow(page, 'Add a business');
    await expect(newProfile).toHaveAttribute('aria-disabled', 'true');
    await expect(newProfile).toContainText("You've used 6 of 6 profiles");
  });

  await step('Choosing New profile (it stays focusable) opens nothing', async () => {
    await youRow(page, 'Add a business').focus();
    await page.keyboard.press('Enter');
    await expect(page.getByRole('dialog', { name: 'New profile' })).toHaveCount(0);
    await expect(page).not.toHaveURL(/newProfile/);
  });

  await step('The chip’s sheet: New profile is inert at the cap and says why', async () => {
    await openProfileSheet(page);
    const list = page.getByRole('dialog', { name: 'Switch' });
    await expect(list.getByRole('button', { name: /^Add a business/ })).toHaveAttribute('aria-disabled', 'true');
  });

  await step('A link to edit the firm opens its page as facts, with no form', async () => {
    await page.goto(`/p/${owned[0].id}?editProfile=${FIRM}`);
    await expect(page).toHaveURL(new RegExp(`/profiles/${FIRM}/details$`));
    await expect(settings(page)).toContainText('Connected to Malafat');
    await expect(settings(page).getByLabel('Name')).toHaveCount(0);
    await expect(page.getByRole('dialog')).toHaveCount(0);
  });
});

// MUT-373 (ADR-163): co-owners. Basel created Sader & Haddad; the signed-in person (Nour) co-owns it, or created it
// and shares it with Lina. OFFICE_B is Nour's built-in personal profile, where a leave or a removal lands.
const BASEL = 'b1111111-1111-4111-8111-111111111111';
const LINA = 'c1111111-1111-4111-8111-111111111111';
const NOUR: StubOwner = { userId: QA_USER_ID, name: 'Nour Haddad', email: 'nour@office.ps', creator: true };
const personal: StubProfile = { ...office(OFFICE_B, 'Personal'), type: 'PERSONAL', personalDefault: true };
const sharedByBasel: StubProfile = {
  ...office(OFFICE_A, 'Sader & Haddad'),
  owners: [{ userId: BASEL, name: 'Basel Sader', email: 'basel@sader.ps', creator: true }, { ...NOUR, creator: false }],
};
const sharedWithLina: StubProfile = {
  ...office(OFFICE_A, 'Sader & Haddad'),
  owners: [NOUR, { userId: LINA, name: 'Lina Saleh', email: 'lina@sader.ps', creator: false }],
};

test('A co-owner sees the shared profile named for their partner, owns it fully, and its Owners section lists both', { tag: '@portal.profiles.co-owner-write' }, async ({ page, step }) => {
  const api = new FakeApi({ profiles: [sharedByBasel, personal], clients: 1 });
  const pane = settings(page);
  const owners = ownersOf(page);

  await step('Open the profile chip’s sheet: the shared profile names Basel, beside your own personal profile and nothing of his', async () => {
    await api.open(page, `/p/${OFFICE_A}/payments`);
    await openProfileSheet(page);
    const rows = page.getByRole('dialog', { name: 'Switch' }).locator('[data-profile-row]');
    await expect(rows.filter({ hasText: 'Sader & Haddad' })).toContainText('Co-owned');
    // Each keeps a private personal profile: yours is listed, Basel's never is.
    await expect(rows).toHaveCount(2);
    await expect(rows.filter({ hasText: 'Personal' })).toContainText('Personal');
    await page.goto(`/p/${OFFICE_A}/payments`);
  });

  await step('Open the shared profile’s Details from Business: the sheet marks it Co-owned', async () => {
    await openProfileSheet(page);
    await expect(page.getByRole('dialog', { name: 'Switch' }).locator('[data-profile-row]', { hasText: 'Sader & Haddad' })).toContainText('Co-owned');
    await page.keyboard.press('Escape');
    await openProfileSettings(page, 'Sader & Haddad');
  });

  await step('The Team page’s Owners list Basel as creator and you; there is no Remove, Leave is at its foot', async () => {
    await expect(pane.getByRole('radio', { name: /Personal/ })).toBeDisabled();
    await page.getByRole('navigation', { name: 'Sections' }).getByRole('link', { name: 'Business', exact: true }).click();
    await page.getByTestId('business-page').getByRole('link', { name: /^Team/ }).click();
    await expect(page).toHaveURL(new RegExp(`/p/${OFFICE_A}/firm$`));
    const rows = owners.getByRole('listitem');
    await expect(rows.nth(0)).toContainText('Basel Sader');
    await expect(rows.nth(0)).toContainText('Main owner');
    await expect(rows.nth(1)).toContainText('Nour Haddad');
    await expect(rows.nth(1)).toContainText('You');
    await expect(owners.getByRole('button', { name: /^Remove/ })).toHaveCount(0);
    await expect(owners.getByRole('button', { name: 'Leave Sader & Haddad' })).toBeVisible();
  });

  await step('Go back and add a received income on the shared profile', async () => {
    // Payments is where income is added
    await page.getByRole('navigation', { name: 'Sections' }).getByRole('link', { name: 'Income', exact: true }).click();
    await page.getByRole('tablist', { name: 'Income sections' }).getByRole('tab', { name: 'Collected' }).click();
    await page.locator('[data-income-add]').click();
    const drawer = page.getByRole('dialog', { name: 'New income' });
    await expect(drawer.getByRole('radio', { name: 'Collected' })).toHaveAttribute('aria-checked', 'true');
    await drawer.getByLabel('Amount').fill('300');
    await drawer.getByRole('button', { name: 'Save income' }).click();
    await expect(drawer).toHaveCount(0);
    expect(api.last('POST', /^\/v1\/income$/)?.headers['x-mutaba3a-profile']).toBe(OFFICE_A);
  });
});

test('The creator removes a co-owner after an in-place confirm; the row goes and a toast says so', { tag: '@portal.profiles.co-owner-remove' }, async ({ page, step }) => {
  const api = new FakeApi({ profiles: [sharedWithLina, personal] });
  const owners = ownersOf(page);

  await step('Open the shared profile’s Owners: the creator gets Remove, never Leave', async () => {
    await api.open(page, ownersPath(OFFICE_B, OFFICE_A));
    await expect(owners.getByRole('listitem')).toHaveCount(2);
    await expect(owners.getByRole('button', { name: /^Leave/ })).toHaveCount(0);
  });

  await step('Remove on Lina’s row opens the confirm under it, naming her', async () => {
    await owners.getByRole('button', { name: 'Remove Lina Saleh' }).click();
    const confirm = owners.getByRole('group', { name: 'Remove Lina Saleh?' });
    await expect(confirm).toContainText('Lina Saleh loses access to Sader & Haddad. What they recorded stays.');
    await confirm.getByRole('button', { name: 'Remove Lina Saleh' }).click();
  });

  await step('The removal goes once with an Idempotency-Key; the toast says so and her row is gone', async () => {
    await expect(page.getByTestId('toast-live')).toHaveText('Lina Saleh removed from Sader & Haddad');
    await expect(owners.getByRole('listitem')).toHaveCount(1);
    const deletes = api.calls('DELETE', new RegExp(`^/v1/profiles/${OFFICE_A}/owners/${LINA}$`));
    expect(deletes).toHaveLength(1);
    expect(deletes[0]?.headers['idempotency-key']).toBeTruthy();
  });
});

test('A co-owner leaves the open shared profile and lands on their personal profile with a toast', { tag: '@portal.profiles.co-owner-leave' }, async ({ page, step }) => {
  const api = new FakeApi({ profiles: [sharedByBasel, personal] });
  const owners = ownersOf(page);

  await step('On the shared profile, open its Owners', async () => {
    await api.open(page, ownersPath(OFFICE_A, OFFICE_A));
    await expect(owners).toBeVisible();
  });

  await step('Leave opens a confirm that says what stays, and there is no Save', async () => {
    await owners.getByRole('button', { name: 'Leave Sader & Haddad' }).click();
    const confirm = owners.getByRole('group', { name: 'Leave Sader & Haddad?' });
    await expect(confirm).toContainText("You'll lose access to Sader & Haddad. What you recorded stays.");
    await expect(page.getByRole('button', { name: 'Save' })).toHaveCount(0);
    await confirm.getByRole('button', { name: 'Leave Sader & Haddad' }).click();
  });

  await step('The portal lands on the personal profile, the profile page is gone, and a toast says so', async () => {
    await expect(page).toHaveURL(new RegExp(`/p/${OFFICE_B}`));
    await expect(page.getByTestId('toast-live')).toHaveText('You left Sader & Haddad');
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(page.getByText("This profile isn't available")).toHaveCount(0);
    await openProfileSheet(page);
    await expect(page.getByRole('dialog', { name: 'Switch' }).locator('.hp-you-box').first().getByRole('button').filter({ hasText: 'Sader & Haddad' })).toHaveCount(0);
  });
});

test('Someone removed while working on the shared profile gets one screen naming it, and Switch profile opens the profiles', { tag: '@portal.profiles.co-owner-removed' }, async ({ page, step }) => {
  const api = new FakeApi({ profiles: [sharedByBasel, personal], clients: 1 });

  await step('Work on the shared profile’s Clients', async () => {
    await api.open(page, `/p/${OFFICE_A}/clients`);
    await expect(page.locator('.hp-profile-chip-name')).toHaveText('Sader & Haddad');
  });

  await step('Meanwhile Basel removes you; open Expenses', async () => {
    api.removedElsewhere(OFFICE_A);
    await page.getByRole('link', { name: 'Expenses', exact: true }).click();
  });

  await step('One screen says you are no longer on the team; Switch profile opens the profiles on your personal profile', async () => {
    const screenTitle = page.getByRole('heading', { name: "You're no longer on Sader & Haddad's team" });
    await expect(screenTitle).toBeVisible();
    await page.getByRole('button', { name: 'Switch profile' }).click();
    await expect(page).toHaveURL(new RegExp(`/p/${OFFICE_B}.*profiles=1`));
    await expect(page.getByRole('dialog', { name: 'Switch' })).toBeVisible();
  });
});

test('A business whose team you are on with no MTB3A role is listed greyed in the profiles, and opens nothing', { tag: '@portal.profiles.team-no-access' }, async ({ page, step }) => {
  const api = new FakeApi({ profiles: [sharedByBasel, personal], clients: 1, teamNoAccess: [{ id: uid(0x9, 1), name: 'Zeituna Restaurant' }] });

  await step('Open the profiles from the chip', async () => {
    await api.open(page, `/p/${OFFICE_A}/clients`);
    await openProfileSheet(page);
  });

  await step('Zeituna Restaurant is listed with "No access in MTB3A", and a tap keeps you where you are', async () => {
    const row = page.getByRole('dialog', { name: 'Switch' }).getByRole('button', { name: /Zeituna Restaurant/ });
    await expect(row).toContainText('No access in MTB3A');
    await expect(row).toHaveAttribute('aria-disabled', 'true');
    await row.focus();
    await page.keyboard.press('Enter');
    await expect(page).toHaveURL(new RegExp(`/p/${OFFICE_A}/clients`));
  });
});

test('A co-owner adds a client, records a payment and an expense, and renames the shared profile', { tag: '@portal.profiles.co-owner-full-rights' }, async ({ page, step }) => {
  const C1 = customer(0).id;
  const api = new FakeApi({
    profiles: [sharedByBasel, personal],
    clients: 1,
    categories: [category(1, 'Office supplies')],
    receivables: [receivable(1, { customerId: C1, gross: '500.00', dueDate: '2026-10-30' })],
  });
  const asShared = (method: string, path: RegExp) => api.last(method, path)?.headers['x-mutaba3a-profile'];

  await step('On Basel’s shared profile, add income for a client nobody has, with Add client', async () => {
    await api.open(page, `/p/${OFFICE_A}/receivables`);
    await page.getByRole('button', { name: '+ Add income' }).first().click();
    const drawer = page.getByRole('dialog', { name: 'New income' });
    await drawer.getByRole('radio', { name: 'To collect' }).click();
    await drawer.getByLabel('Client').fill('Ramallah Bakery');
    await drawer.getByRole('option', { name: /Add client.*Ramallah Bakery/ }).click();
    await page.getByRole('dialog', { name: 'Add a client' }).getByRole('button', { name: 'Add', exact: true }).click();
    await drawer.getByLabel('Amount').fill('900');
    await drawer.getByRole('button', { name: 'Save income' }).click();
    await expect(drawer).toHaveCount(0);
    expect(asShared('POST', /^\/v1\/customers$/)).toBe(OFFICE_A);
    expect(asShared('POST', /^\/v1\/income$/)).toBe(OFFICE_A);
  });

  await step('Record a payment on Client 1’s open entry', async () => {
    await page.getByRole('table', { name: 'To collect' }).getByRole('button', { name: /^Record payment for Client 1/ }).click();
    const drawer = page.getByRole('dialog', { name: /Record payment/ });
    await expect(drawer.getByLabel('Collected on')).toHaveValue(dmy(todayInJerusalem()));
    await drawer.getByRole('button', { name: 'Record payment' }).click();
    await expect(drawer).toHaveCount(0);
    expect(asShared('POST', /\/settle$/)).toBe(OFFICE_A);
  });

  await step('Record an expense', async () => {
    await page.goto(`/p/${OFFICE_A}/expenses`);
    await page.getByRole('button', { name: 'Record expense' }).first().click();
    const drawer = page.getByRole('dialog', { name: 'Record expense' });
    await drawer.getByLabel('Amount').fill('12.50');
    await pickCategory(drawer.getByLabel('Category'), 'Office supplies');
    await drawer.getByRole('button', { name: 'Save' }).click();
    await expect(drawer).toHaveCount(0);
    expect(asShared('POST', /^\/v1\/expenses$/)).toBe(OFFICE_A);
  });

  await step('Rename the shared profile on its page; going back shows the new name on the chip', async () => {
    await page.goto(`/p/${OFFICE_A}/expenses?editProfile=${OFFICE_A}`);
    const pane = settings(page);
    await pane.getByLabel('Name').fill('S&H Studio');
    await page.getByRole('button', { name: 'Save' }).click();
    await expect(page.getByTestId('toast-live')).toHaveText('Profile saved');
    const patch = api.last('PATCH', new RegExp(`^/v1/profiles/${OFFICE_A}$`));
    expect(patch?.body).toEqual({ name: 'S&H Studio' });
    await backFromPage(page).click();
    await expect(page.locator('.hp-profile-chip-name')).toHaveText('S&H Studio');
  });
});

// ---- MUT-1099 (layout A, MUT-1098, MUT-834 Q2 = B): invitations and the handover -------------------------------------

const PENDING = { id: 'f1111111-1111-4111-8111-111111111111', email: 'reem@studio.ps', kind: 'CO_OWNER' as const, state: 'pending' as const, invitedAt: '2026-12-03T09:00:00.000Z', expiresAt: '2026-12-17T09:00:00.000Z', targetUserId: null };
const OWNER_TOKEN = 'k'.repeat(43);
const ownerCheck = { kind: 'CO_OWNER', profileName: 'Sader Studio', inviterName: 'Basel Sader', maskedEmail: 'r***@studio.ps', state: 'open', expiresAt: '2026-12-17T09:00:00.000Z', termsVersion: QA_TERMS_VERSION };
const sharedStudio: StubProfile = { ...office(OFFICE_A, 'Sader Studio'), owners: [{ userId: BASEL, name: 'Basel Sader', email: 'basel@sader.ps', creator: true }, { ...NOUR, creator: false }] };

test('The main owner invites a partner in Owners; the pending row and the seats line follow', { tag: '@portal.profiles.co-owner-invite' }, async ({ page, step }) => {
  const api = new FakeApi({ profiles: [{ ...sharedWithLina, ownerInvites: [] }, personal] });
  const owners = ownersOf(page);

  await step('Open the shared profile: your row reads Main owner, and Invite a partner is offered', async () => {
    await api.open(page, ownersPath(OFFICE_B, OFFICE_A));
    await expect(owners.getByRole('listitem').nth(0)).toContainText('Main owner');
    await expect(owners.getByRole('button', { name: 'To add a partner, message us' })).toHaveCount(0);
  });

  await step('Invite a partner: type the address and send', async () => {
    await owners.getByRole('button', { name: 'Invite a partner' }).click();
    await owners.getByLabel("Partner's email").fill('reem@studio.ps');
    await owners.getByRole('button', { name: 'Send invitation' }).click();
  });

  await step('The invitation goes once with an Idempotency-Key; the pending row and "3 of 3 owners" show', async () => {
    await expect(page.getByTestId('toast-live')).toHaveText('Invitation sent to reem@studio.ps');
    const sent = api.calls('POST', new RegExp(`^/v1/profiles/${OFFICE_A}/owner-invites$`));
    expect(sent).toHaveLength(1);
    expect(sent[0]?.body).toEqual({ email: 'reem@studio.ps' });
    expect(sent[0]?.headers['idempotency-key']).toBeTruthy();
    await expect(owners.getByRole('listitem').filter({ hasText: 'reem@studio.ps' })).toContainText(/Pending · ends/);
    await expect(owners.getByText('3 of 3 owners')).toBeVisible();
  });

  await step('Keep closes the cancel confirm; the invitation stays and no seat is left to invite', async () => {
    await owners.getByRole('button', { name: 'Cancel the invitation to reem@studio.ps' }).click();
    await owners.getByRole('group', { name: 'Cancel the invitation to reem@studio.ps?' }).getByRole('button', { name: 'Keep' }).click();
    await expect(owners.getByText('reem@studio.ps')).toBeVisible();
    await expect(owners.getByRole('button', { name: 'Invite a partner' })).toHaveCount(0);
  });
});

// MUT-704 (AC 2): the plan sets the owner seats: Solo has none to give, Business has room for two partners.
test('Solo offers no partner invitation; Business invites two partners and not a third', { tag: '@portal.profiles.co-owner-seats' }, async ({ page, step }) => {
  const solo: StubProfile = { ...office(OFFICE_A, 'Solo Studio'), ownerInvites: [], ownerLimit: 1 };
  const business: StubProfile = { ...office(OFFICE_B, 'Business Office'), ownerInvites: [], ownerLimit: 3 };
  const api = new FakeApi({ profiles: [solo, business] });
  const owners = () => ownersOf(page);

  await step('Open the Solo profile’s Owners: no Invite a partner, one seat of one', async () => {
    await api.open(page, ownersPath(OFFICE_B, OFFICE_A));
    const section = owners();
    await expect(section.getByText('1 of 1 owners')).toBeVisible();
    await expect(section.getByText('Only you own this profile.')).toBeVisible();
    await expect(section.getByRole('button', { name: 'Invite a partner' })).toHaveCount(0);
  });

  await step('Open the Business profile: Invite a partner is offered', async () => {
    await page.goto(ownersPath(OFFICE_B, OFFICE_B));
    await expect(owners().getByRole('button', { name: 'Invite a partner' })).toBeVisible();
  });

  await step('Invite the first partner, reem@studio.ps', async () => {
    const section = owners();
    await section.getByRole('button', { name: 'Invite a partner' }).click();
    await section.getByLabel("Partner's email").fill('reem@studio.ps');
    await section.getByRole('button', { name: 'Send invitation' }).click();
    await expect(page.getByTestId('toast-live')).toHaveText('Invitation sent to reem@studio.ps');
    await expect(section.getByRole('button', { name: 'Invite a partner' })).toBeVisible();
  });

  await step('Invite the second partner, omar@studio.ps', async () => {
    const section = owners();
    await section.getByRole('button', { name: 'Invite a partner' }).click();
    await section.getByLabel("Partner's email").fill('omar@studio.ps');
    await section.getByRole('button', { name: 'Send invitation' }).click();
    await expect(section.getByRole('listitem').filter({ hasText: 'omar@studio.ps' })).toContainText(/Pending · ends/);
  });

  await step('A third partner is not offered: "3 of 3 owners" replaces Invite a partner', async () => {
    const section = owners();
    await expect(section.getByText('3 of 3 owners')).toBeVisible();
    await expect(section.getByRole('button', { name: 'Invite a partner' })).toHaveCount(0);
    expect(api.calls('POST', new RegExp(`^/v1/profiles/${OFFICE_B}/owner-invites$`))).toHaveLength(2);
  });
});

test('The main owner cancels a pending invitation and dismisses a declined one', { tag: '@portal.profiles.co-owner-invite-cancel' }, async ({ page, step }) => {
  const declined = { ...PENDING, id: 'f2222222-2222-4222-8222-222222222222', email: 'omar@studio.ps', state: 'declined' as const };
  const api = new FakeApi({ profiles: [{ ...sharedWithLina, ownerInvites: [PENDING, declined] }, personal] });
  const owners = ownersOf(page);

  await step('Open the shared profile: a pending row and a muted declined row', async () => {
    await api.open(page, ownersPath(OFFICE_B, OFFICE_A));
    await expect(owners.getByRole('listitem').filter({ hasText: 'omar@studio.ps' })).toContainText('Declined');
  });

  await step('Cancel invitation asks in place, then cancels', async () => {
    await owners.getByRole('button', { name: 'Cancel the invitation to reem@studio.ps' }).click();
    const confirm = owners.getByRole('group', { name: 'Cancel the invitation to reem@studio.ps?' });
    await expect(confirm.getByRole('button', { name: 'Keep' })).toBeVisible();
    await confirm.getByRole('button', { name: 'Cancel invitation' }).click();
    await expect(page.getByTestId('toast-live')).toHaveText('Invitation cancelled');
    expect(api.calls('DELETE', new RegExp(`^/v1/profiles/${OFFICE_A}/owner-invites/${PENDING.id}$`))).toHaveLength(1);
    await expect(owners.getByText('reem@studio.ps')).toHaveCount(0);
  });

  await step('Dismiss removes the declined row', async () => {
    await owners.getByRole('button', { name: 'Dismiss omar@studio.ps' }).click();
    await expect(owners.getByText('omar@studio.ps')).toHaveCount(0);
  });
});

test('A signed-in partner opens the invitation, accepts, and lands on the shared profile', { tag: '@portal.profiles.co-owner-invite-accept' }, async ({ page, step }) => {
  const api = new FakeApi({ profiles: [personal], ownerInvite: { check: ownerCheck, joins: sharedStudio } });

  await step('Open the link: the token leaves the address bar; the page names the profile and the address', async () => {
    await api.open(page, `/owner-invite#${OWNER_TOKEN}`);
    await expect(page.getByRole('heading', { name: 'Join Sader Studio?' })).toBeVisible();
    await expect(page.getByText(/For \u2068?r\*\*\*@studio\.ps\u2069? · ends/)).toBeVisible();
    await expect(page).toHaveURL(/\/owner-invite$/);
  });

  await step('Accept lands on the shared profile', async () => {
    await page.getByRole('button', { name: 'Accept' }).click();
    await expect(page).toHaveURL(new RegExp(`/p/${OFFICE_A}`));
    expect(api.calls('POST', /^\/v1\/owner-invites\/accept$/)[0]?.body).toEqual({ token: OWNER_TOKEN });
  });
});

test('A new partner creates an account from the invitation, the address fixed', { tag: '@portal.profiles.co-owner-invite-signup' }, async ({ page, step }) => {
  const api = new FakeApi({ profiles: [personal], signedIn: false, ownerInvite: { check: ownerCheck, joins: sharedStudio } });

  await step('Signed out: Sign in to accept or Create an account', async () => {
    await api.open(page, `/owner-invite#${OWNER_TOKEN}`);
    await expect(page.getByRole('heading', { name: 'Basel Sader invited you to Sader Studio' })).toBeVisible();
    await page.getByRole('button', { name: 'Create an account' }).click();
  });

  await step('The address is the invitation’s; name, password and terms', async () => {
    await expect(page.getByLabel('Email')).toHaveValue('r***@studio.ps');
    await page.getByLabel('Your name').fill('Reem Khoury');
    await page.getByLabel('Password').fill('a long enough passphrase');
    await page.getByRole('checkbox').check();
    await page.getByRole('button', { name: 'Create account and join' }).click();
  });

  await step('The account is made from the token and the person lands on the shared profile', async () => {
    await expect(page).toHaveURL(new RegExp(`/p/${OFFICE_A}`));
    expect(api.calls('POST', /^\/v1\/owner-invites\/signup$/)[0]?.body).toMatchObject({ token: OWNER_TOKEN, displayName: 'Reem Khoury' });
  });
});

test('Signed in as another account, the invitation says so', { tag: '@portal.profiles.co-owner-invite-wrong-account' }, async ({ page, step }) => {
  const api = new FakeApi({ profiles: [personal], ownerInvite: { check: ownerCheck, refuse: { status: 403, code: 'INVITE_EMAIL_MISMATCH', details: { maskedEmail: 'r***@studio.ps' } } } });

  await step('Open the link and Accept', async () => {
    await api.open(page, `/owner-invite#${OWNER_TOKEN}`);
    await page.getByRole('button', { name: 'Accept' }).click();
  });

  await step('The page names both addresses and offers another account', async () => {
    await expect(page.getByRole('heading', { name: 'This invitation was sent to another address' })).toBeVisible();
    await expect(page.getByText(/Sent to .*r\*\*\*@studio\.ps/)).toBeVisible();
    await expect(page.getByRole('button', { name: 'Sign out and use another account' })).toBeVisible();
    await expect(page.getByRole('link', { name: 'Back to MTB3A' })).toBeVisible();
  });
});

test('An invitation past its 14 days has ended', { tag: '@portal.profiles.co-owner-invite-ended' }, async ({ page, step }) => {
  const api = new FakeApi({ profiles: [personal], signedIn: false, ownerInvite: { check: { ...ownerCheck, state: 'expired' } } });

  await step('Open the expired link', async () => {
    await api.open(page, `/owner-invite#${OWNER_TOKEN}`);
    await expect(page.getByRole('heading', { name: 'This invitation has ended' })).toBeVisible();
    await expect(page.getByText('Ask Basel Sader for a new one.')).toBeVisible();
  });
});

test('The main owner asks the co-owner to take over; the receiver takes over from the card', { tag: '@portal.profiles.co-owner-handover' }, async ({ page, step }) => {
  const api = new FakeApi({ profiles: [{ ...sharedWithLina, ownerInvites: [] }, personal] });
  const owners = ownersOf(page);

  await step('Hand over names Lina directly and states the two facts', async () => {
    await api.open(page, ownersPath(OFFICE_B, OFFICE_A));
    await owners.getByRole('button', { name: 'Hand over' }).click();
    const confirm = owners.getByRole('group', { name: 'Hand over Sader & Haddad to Lina Saleh?' });
    await expect(confirm).toContainText('Lina Saleh becomes the main owner. Billing moves to Lina Saleh.');
    await confirm.getByRole('button', { name: 'Hand over to Lina Saleh' }).click();
  });

  await step('The request goes with {toUserId}; the waiting row offers Cancel request and Hand over is gone', async () => {
    await expect(owners.getByText(/Handover to Lina Saleh · Waiting · ends/)).toBeVisible();
    expect(api.calls('POST', new RegExp(`^/v1/profiles/${OFFICE_A}/handover$`))[0]?.body).toEqual({ toUserId: LINA });
    await expect(owners.getByRole('button', { name: 'Cancel request' })).toBeVisible();
    await expect(owners.getByRole('button', { name: 'Hand over' })).toHaveCount(0);
  });

  await step('As the receiver: the card asks, Take over makes you the main owner', async () => {
    const HANDOVER_ID = 'a2222222-2222-4222-8222-222222222222';
    const receiver = new FakeApi({
      profiles: [{ ...sharedByBasel, ownerInvites: [{ ...PENDING, id: HANDOVER_ID, kind: 'HANDOVER', email: NOUR.email, targetUserId: QA_USER_ID }] }, personal],
      handoverOffers: [{ inviteId: HANDOVER_ID, profileId: OFFICE_A, profileName: 'Sader & Haddad', fromName: 'Basel Sader', fromEmail: 'basel@sader.ps', expiresAt: PENDING.expiresAt }],
    });
    await receiver.open(page, ownersPath(OFFICE_B, OFFICE_A));
    const card = owners.getByRole('group', { name: 'Basel Sader asks you to take over Sader & Haddad' });
    await expect(card).toContainText('Billing moves to you.');
    await card.getByRole('button', { name: 'Take over' }).click();
    await expect(page.getByTestId('toast-live')).toHaveText("You're now the main owner of Sader & Haddad");
    expect(receiver.calls('POST', new RegExp(`^/v1/owner-invites/${HANDOVER_ID}/accept-handover$`))).toHaveLength(1);
    await expect(owners.getByRole('listitem').filter({ hasText: 'Nour Haddad' })).toContainText('Main owner');
    await expect(owners.getByRole('button', { name: /^Leave/ })).toHaveCount(0);
  });
});

test('The owner sets Bills due after 45 days and a new bill defaults to it', { tag: '@portal.profiles.bill-due-days' }, async ({ page, step }) => {
  const books = { ...office(OFFICE_A, 'Nour Studio'), bills: true };
  const api = new FakeApi({ profiles: [books] });

  await step('Open a business profile’s Details and set Bills due after (days) to 45', async () => {
    await api.open(page, `/p/${OFFICE_A}/expenses?view=bills&editProfile=${OFFICE_A}`);
    const pane = settings(page);
    await pane.getByLabel('Bills due after (days)').fill('45');
    await pane.getByRole('button', { name: 'Save' }).click();
    await expect.poll(() => api.calls('PATCH', `/v1/profiles/${OFFICE_A}`).length).toBe(1);
    expect(api.last('PATCH', `/v1/profiles/${OFFICE_A}`)?.body).toMatchObject({ billTermDays: 45 });
  });
  await step('Open Add bill on a profile that reads bills', async () => {
    await page.goto(`/p/${OFFICE_A}/expenses?view=bills&newBill=1`);
    const drawer = page.getByRole('dialog', { name: 'New bill' });
    await expect(drawer.getByRole('group', { name: 'Due' }).getByRole('button', { name: '45 days' })).toHaveAttribute('aria-pressed', 'true');
  });
});


/** MUT-1409 (epic MUT-1400): the business type at setup, Later, Business details and the Home card, over the in-memory identity stub. */
const SAFA = '66666666-6666-4666-8666-666666666666';
const identityApi = (identity: ConstructorParameters<typeof FakeApi>[0]['identity'] = {}, profiles = [office(OFFICE_A, 'Nour Studio')], moments = false, more: Partial<ConstructorParameters<typeof FakeApi>[0]> = {}) => new FakeApi({ profiles, identity, moments, ...more });

async function startNewBusiness(page: import('@playwright/test').Page, api: FakeApi, work = OFFICE_A) {
  const drawer = page.getByRole('dialog', { name: /New profile|Add a business/ });
  await api.open(page, `/p/${work}`);
  await openProfileSheet(page);
  await youRow(page, 'Add a business').click();
  await drawer.getByLabel('Name').fill('Safa Garage');
  await drawer.getByRole('radio', { name: /Business/ }).check();
  await passBillingAddress(page);
  return drawer;
}

test('A new business profile asks its business type; Create waits for a choice; a company has no track', { tag: '@portal.profiles.profile-create-business-type' }, async ({ page, step }) => {
  const api = identityApi();
  let drawer: Awaited<ReturnType<typeof startNewBusiness>>;

  await step('Open New profile, name it, choose Business', async () => {
    drawer = await startNewBusiness(page, api);
    await expect(drawer.getByText('Business type')).toBeVisible();
    await expect(drawer.getByRole('radio', { name: 'Licensed dealer' })).toBeVisible();
    await expect(drawer.getByRole('radio', { name: 'Nonprofit' })).toBeVisible();
  });
  await step('Press Create with no business type', async () => {
    // Create is aria-disabled until the type is chosen (it still takes the press and refuses it), so Playwright's enabled check is skipped.
    await drawer.getByRole('button', { name: 'Add the business' }).click({ force: true });
    expect(api.calls('POST', /^\/v1\/profiles$/)).toHaveLength(0);
  });
  await step('Choose Company and press Create', async () => {
    await drawer.getByRole('radio', { name: 'Company' }).check();
    await expect(drawer.getByText('Income tax track')).toHaveCount(0);
    await drawer.getByRole('button', { name: 'Add the business' }).click();
    await expect(drawer).toHaveCount(0);
    expect(api.last('POST', /^\/v1\/profiles$/)?.body).toMatchObject({ name: 'Safa Garage', type: 'BUSINESS', taxIdentity: { businessType: 'COMPANY' } });
  });
  await step('Open Business details of the new profile', async () => {
    await openBusinessDetails(page);
    // The Income tax track row reads Company too (a company's track), so the type is read from its own row.
    await expect(settings(page).getByRole('term').filter({ hasText: 'Business type' }).locator('xpath=following-sibling::*[1]')).toHaveText('Company');
  });
});

test('A licensed dealer must also choose the income tax track at setup', { tag: '@portal.profiles.profile-create-income-tax-track' }, async ({ page, step }) => {
  const api = identityApi();
  let drawer: Awaited<ReturnType<typeof startNewBusiness>>;

  await step('Open New profile, name it, choose Business and Licensed dealer', async () => {
    drawer = await startNewBusiness(page, api);
    await drawer.getByRole('radio', { name: 'Licensed dealer' }).check();
    await expect(drawer.getByText('Income tax track')).toBeVisible();
    await expect(drawer.getByRole('radio', { name: /Regular/ })).not.toBeChecked();
    await expect(drawer.getByRole('radio', { name: /Small business/ })).not.toBeChecked();
  });
  await step('Press Create before the income tax track is chosen', async () => {
    await drawer.getByRole('button', { name: 'Add the business' }).click({ force: true });
    expect(api.calls('POST', /^\/v1\/profiles$/)).toHaveLength(0);
  });
  await step('Choose Small business and press Create', async () => {
    await drawer.getByRole('radio', { name: /Small business/ }).check();
    await drawer.getByRole('button', { name: 'Add the business' }).click();
    await expect(drawer).toHaveCount(0);
    expect(api.last('POST', /^\/v1\/profiles$/)?.body).toMatchObject({ taxIdentity: { businessType: 'LICENSED', incomeTaxTrack: 'SMALL_BUSINESS' } });
  });
});

test('Later creates the business profile with no answer, and Business details shows no type', { tag: '@portal.profiles.profile-create-later' }, async ({ page, step }) => {
  const api = identityApi();
  let drawer: Awaited<ReturnType<typeof startNewBusiness>>;

  await step('Open New profile, name it, choose Business and press Later', async () => {
    drawer = await startNewBusiness(page, api);
    await drawer.getByRole('button', { name: 'Later' }).click();
    await expect(drawer).toHaveCount(0);
  });
  await step('The profile is created with no answer and Later follows', async () => {
    expect(api.last('POST', /^\/v1\/profiles$/)?.body).not.toHaveProperty('taxIdentity');
    await expect.poll(() => api.calls('POST', /\/tax-identity\/later$/).length).toBe(1);
    await openBusinessDetails(page);
    // MUT-1948: no type yet, so its group opens by itself with the menu empty
    await expect(settings(page).getByRole('combobox', { name: 'Business type' })).toHaveValue('');
  });
});

test('The owner adds the company number and withholding file; the ID number is masked until Show, and a wrong one is refused', { tag: '@portal.profiles.business-details-ids' }, async ({ page, step }) => {
  const api = identityApi({ [SAFA]: { legalName: 'Safa Garage Ltd', businessType: 'LICENSED', incomeTaxTrack: 'REGULAR', idNumber: '123456782', version: 3 } }, [office(SAFA, 'Safa Garage')], false, {
    // MUT-1964: the profile has its address, so no group opens by itself
    oneBusinessIdentity: true,
    addresses: { [SAFA]: { line1: 'Herzl 5', city: 'Haifa' } },
  });
  const details = settings(page);

  await step('Open the profile chip’s sheet and choose Business details', async () => {
    await api.open(page, `/p/${SAFA}`);
    await openBusinessDetails(page);
    await expect(details.getByText('Safa Garage Ltd')).toBeVisible();
    await expect(details.getByText('•••••6782')).toBeVisible();
    // MUT-1948 / MUT-2669: reads first; Save shows only once something changed
    await expect(details.getByRole('button', { name: 'Save' })).toHaveCount(0);
  });
  await step('Type a withholding file and press Save', async () => {
    await details.getByRole('button', { name: 'Edit Numbers' }).click();
    await expect(details.getByRole('button', { name: 'Save' })).toHaveCount(0);
    await details.getByLabel('Withholding file number').fill('912345678');
    await details.getByRole('button', { name: 'Save' }).click();
    await expect.poll(() => api.calls('PUT', `/v1/profiles/${SAFA}/tax-identity`).length).toBe(1);
    expect(api.last('PUT', `/v1/profiles/${SAFA}/tax-identity`)?.body).toEqual({ withholdingFileNumber: '912345678' });
    expect(api.last('PUT', `/v1/profiles/${SAFA}/tax-identity`)?.headers['if-match']).toBe('3');
  });
  await step('Press Show on the ID number and type a wrong number', async () => {
    await details.getByRole('button', { name: 'Show' }).click();
    await expect(details.getByText('123456782')).toBeVisible();
    await details.getByRole('button', { name: 'Edit Numbers' }).click();
    await expect(details.getByLabel('ID number (ת.ז.)')).toHaveValue('123456782');
    await details.getByLabel('ID number (ת.ז.)').fill('123456789');
    await expect(details.getByText('Not a valid ID number')).toBeVisible();
    await details.getByRole('button', { name: 'Save' }).click();
    expect(api.calls('PUT', `/v1/profiles/${SAFA}/tax-identity`)).toHaveLength(1);
  });
});

test('The owner sets the line of business in Business details and finds it again', { tag: '@portal.profiles.business-details-activity' }, async ({ page, step }) => {
  const api = identityApi({ [SAFA]: { legalName: 'Safa Garage Ltd', businessType: 'LICENSED', incomeTaxTrack: 'REGULAR', version: 3 } }, [office(SAFA, 'Safa Garage')]);
  const details = settings(page);

  await step('Open the profile chip’s sheet and choose Business details', async () => {
    await api.open(page, `/p/${SAFA}`);
    await openBusinessDetails(page);
    await expect(details.getByText('Services')).toBeVisible();
  });
  await step('Change Line of business from Services to Liberal profession and press Save', async () => {
    await details.getByRole('button', { name: 'Edit Business type' }).click();
    await expect(details.getByLabel('Line of business')).toHaveValue('SERVICES');
    await expect(details.getByRole('button', { name: 'Save' })).toHaveCount(0);
    await details.getByLabel('Line of business').selectOption('LIBERAL_PROFESSION');
    await details.getByRole('button', { name: 'Save' }).click();
    await expect.poll(() => api.calls('PUT', `/v1/profiles/${SAFA}/tax-identity`).length).toBe(1);
    expect(api.last('PUT', `/v1/profiles/${SAFA}/tax-identity`)?.body).toEqual({ activity: 'LIBERAL_PROFESSION' });
    expect(api.last('PUT', `/v1/profiles/${SAFA}/tax-identity`)?.headers['if-match']).toBe('3');
  });
  await step('Go back and open Business details again', async () => {
    await backFromPage(page).click();
    await openBusinessDetails(page);
    await expect(details.getByText('Liberal profession')).toBeVisible();
  });
});

test('A field the accountant changed is labelled until the owner opens Business details', { tag: '@portal.profiles.business-details-changed-by-accountant' }, async ({ page, step }) => {
  const api = identityApi({ [SAFA]: { legalName: 'Safa Garage Ltd', businessType: 'LICENSED', incomeTaxTrack: 'REGULAR', withholdingFileNumber: '912345678', changedByAccountant: ['withholdingFileNumber'], version: 2 } }, [office(SAFA, 'Safa Garage')]);
  const details = settings(page);

  await step('Open Business details after the accountant changed the withholding file', async () => {
    await api.open(page, `/p/${SAFA}?businessDetails=${SAFA}`);
    await expect(details.getByText('Changed by your accountant')).toHaveCount(1);
    await expect.poll(() => api.calls('POST', `/v1/profiles/${SAFA}/tax-identity/seen`).length).toBe(1);
  });
  await step('Go back and open it again', async () => {
    await backFromPage(page).click();
    await openBusinessDetails(page);
    await expect(details.getByText('912345678')).toBeVisible();
    await expect(details.getByText('Changed by your accountant')).toHaveCount(0);
  });
});

test('An existing business profile with no business type gets one Home card; Later ends it', { tag: '@portal.profiles.business-type-prompt' }, async ({ page, step }) => {
  const api = identityApi({}, [office(SAFA, 'Safa Garage')], true);
  const card = page.getByRole('region', { name: 'Business type' });

  await step('Open Home of a business profile that has never answered', async () => {
    await api.open(page, `/p/${SAFA}`);
    await expect(card).toContainText('Safa Garage');
    await expect(card.getByRole('radio', { name: 'Licensed dealer' })).toBeVisible();
    await expect(card.getByRole('button', { name: 'Later' })).toBeVisible();
  });
  await step('Choose Licensed dealer, then Regular, and save', async () => {
    await card.getByRole('radio', { name: 'Licensed dealer' }).check();
    await card.getByRole('radio', { name: /Regular/ }).check();
    await card.getByRole('button', { name: 'Save' }).click();
    await expect(card).toHaveCount(0);
    expect(api.last('PUT', `/v1/profiles/${SAFA}/tax-identity`)?.body).toEqual({ businessType: 'LICENSED', incomeTaxTrack: 'REGULAR' });
  });
});

/**
 * MUT-1578 (ADR-488, BUSINESS_DETAILS on): Business details › Bank transfer, and the transfer question in New profile.
 * The in-memory API keeps the one printed account's number and clears it when the mark moves.
 */
const hapoalim = { id: 'a0000000-0000-4000-8000-0000000000a1', kind: 'BANK' as const, label: null, tail: '4417', bankCode: '12', isDefault: true, onDocuments: true, branchCode: '532', accountNumber: '284417', holderName: 'Safa Garage' };
const leumi = { id: 'a0000000-0000-4000-8000-0000000000a2', kind: 'BANK' as const, label: null, tail: '4417', bankCode: '10' };
const transferApi = (extra: ConstructorParameters<typeof FakeApi>[0] = {}, profile: Partial<StubProfile> = { customersPayByTransfer: true }) =>
  new FakeApi({ profiles: [{ ...office(SAFA, 'Safa Garage'), ...profile }], identity: { [SAFA]: { legalName: 'Safa Garage Ltd', businessType: 'LICENSED', incomeTaxTrack: 'REGULAR', version: 1 } }, businessDetails: true, ...extra });
async function openTransfer(page: import('@playwright/test').Page, api: FakeApi) {
  await api.open(page, `/p/${SAFA}`);
  await openBusinessDetails(page);
  return settings(page).getByRole('region', { name: 'Bank transfer' });
}

test('Moving the print mark to another account asks its number, says what the old one keeps, and re-orders the rows', { tag: '@portal.profiles.business-details-transfer-edit' }, async ({ page, step }) => {
  const api = transferApi({ paymentAccounts: [hapoalim, leumi] });
  let group: Awaited<ReturnType<typeof openTransfer>>;
  await step('Open Business details: the printed account in full, the other by bank and last 4', async () => {
    group = await openTransfer(page, api);
    await expect(group.getByText('532 · 284417')).toBeVisible();
    await expect(group.getByText('Prints on invoices')).toBeVisible();
    await expect(group.getByText('••4417')).toBeVisible();
  });
  await step('Press Print on invoices on the other account', async () => {
    await group.getByRole('button', { name: 'Print on invoices' }).click();
    await expect(group.getByText('Only the last 4 digits of Hapoalim ••4417 will be kept.')).toBeVisible();
  });
  await step('Type branch 610 and account 554418: the number must end in 4417', async () => {
    await group.getByLabel('Branch').fill('610');
    await group.getByLabel('Account number').fill('554418');
    await group.getByRole('button', { name: 'Print on invoices' }).last().click();
    await expect(group.getByText('Must end in 4417')).toBeVisible();
  });
  await step('Correct it to 554417 and press Print on invoices', async () => {
    await group.getByLabel('Account number').fill('554417');
    await group.getByRole('button', { name: 'Print on invoices' }).last().click();
    await expect.poll(() => api.calls('PATCH', /^\/v1\/payment-accounts\//).length).toBe(1);
    expect(api.last('PATCH', /^\/v1\/payment-accounts\//)?.body).toMatchObject({ onDocuments: true, branchCode: '610', accountNumber: '554417' });
    await expect(group.getByText('610 · 554417')).toBeVisible();
    await expect(group.getByText('284417')).toHaveCount(0);
  });
});

test('Answering No in Business details hides the account rows', { tag: '@portal.profiles.business-details-transfer-no' }, async ({ page, step }) => {
  const api = transferApi({ paymentAccounts: [hapoalim] });
  let group: Awaited<ReturnType<typeof openTransfer>>;
  await step('Open Business details: the printed account shows', async () => {
    group = await openTransfer(page, api);
    await expect(group.getByText('532 · 284417')).toBeVisible();
  });
  await step('Press No', async () => {
    await group.getByRole('button', { name: 'No' }).click();
    await expect.poll(() => api.calls('PATCH', new RegExp(`^/v1/profiles/${SAFA}$`)).length).toBe(1);
    expect(api.last('PATCH', new RegExp(`^/v1/profiles/${SAFA}$`))?.body).toEqual({ customersPayByTransfer: false });
    await expect(group.getByText('532 · 284417')).toHaveCount(0);
    await expect(group.getByRole('button', { name: '+ Add account' })).toHaveCount(0);
  });
});

test('A profile with old bank text and no account gets a Review row that prefills the form', { tag: '@portal.profiles.business-details-legacy-review' }, async ({ page, step }) => {
  const api = transferApi({ invoicing: 'ready', issuerBankDetails: 'Bank Hapoalim 12-532-284417' });
  let group: Awaited<ReturnType<typeof openTransfer>>;
  await step('Open Business details: the row names the old text with Review', async () => {
    group = await openTransfer(page, api);
    await expect(group.getByText('From invoice settings')).toBeVisible();
  });
  await step('Press Review: the bank, branch and number are prefilled', async () => {
    await group.getByRole('button', { name: 'Review' }).click();
    await expect(group.getByLabel('Bank', { exact: true })).toHaveValue('12');
    await expect(group.getByLabel('Branch')).toHaveValue('532');
    await expect(group.getByLabel('Account number')).toHaveValue('284417');
  });
  await step('Press Add: the printed account is created', async () => {
    await group.getByRole('button', { name: 'Add', exact: true }).click();
    await expect.poll(() => api.calls('POST', /^\/v1\/payment-accounts$/).length).toBe(1);
    expect(api.last('POST', /^\/v1\/payment-accounts$/)?.body).toMatchObject({ onDocuments: true, bankCode: '12', accountNumber: '284417' });
  });
});

test('A new business profile asks «Do customers pay you by transfer?» and sends the answer with the one create', { tag: '@portal.profiles.create-business-transfer' }, async ({ page, step }) => {
  const api = transferApi({}, {});
  let drawer: Awaited<ReturnType<typeof startNewBusiness>>;
  await step('Open New profile, name it and choose Business', async () => {
    drawer = await startNewBusiness(page, api, SAFA);
    await expect(drawer.getByText('Do customers pay you by transfer?')).toBeVisible();
  });
  await step('Answer Yes, pick Hapoalim 12, branch 532, account 284417 and press Add the business', async () => {
    await drawer.getByRole('radio', { name: 'Company' }).check();
    await drawer.getByRole('radio', { name: 'Yes' }).check();
    await drawer.getByLabel('Bank', { exact: true }).selectOption('12');
    await drawer.getByLabel('Branch').fill('532');
    await drawer.getByLabel('Account number').fill('284417');
    await drawer.getByRole('button', { name: 'Add the business' }).click();
    await expect(drawer).toHaveCount(0);
    expect(api.last('POST', /^\/v1\/profiles$/)?.body).toMatchObject({ type: 'BUSINESS', customersPayByTransfer: true, transferAccount: { bankCode: '12', branchCode: '532', accountNumber: '284417' } });
  });
});
