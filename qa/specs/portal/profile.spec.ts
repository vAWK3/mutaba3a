import { test, expect } from '../../support/qa';
import { OFFICE_A, OFFICE_B, QA_USER_ID, office, type StubOwner, type StubProfile } from '../../support/portal';
import { FakeApi } from '../../support/portalApi';
import { openProfileSheet } from '../../support/you';
import { ClientBooksApi } from '../../support/clientBooksApi';
import { MessagesStub } from '../../support/messagesStub';

/**
 * MUT-1657 (You area Y1): a profile's settings are one page, `/p/<work>/profiles/<id>[/<section>]`, opened from its
 * chip. The page names the profile, shows no chip, and lists its sections; the old addresses redirect into it.
 */

const BASEL = 'b1111111-1111-4111-8111-111111111111';
const NOUR: StubOwner = { userId: QA_USER_ID, name: 'Nour Haddad', email: 'nour@office.ps', creator: true };
const personal: StubProfile = { ...office(OFFICE_B, 'Personal'), type: 'PERSONAL', personalDefault: true };
const shared: StubProfile = {
  ...office(OFFICE_A, 'Sader & Haddad'),
  owners: [NOUR, { userId: BASEL, name: 'Basel Sader', email: 'basel@sader.ps', creator: false }],
};

const pagePath = (work: string, id: string, section?: string) => `/p/${work}/profiles/${id}${section ? `/${section}` : ''}`;

function sectionList(page: import('@playwright/test').Page) {
  return page.getByTestId('profile-page').locator('.hp-settings-list');
}
function pane(page: import('@playwright/test').Page) {
  return page.getByTestId('profile-page').locator('.hp-settings-pane');
}

test('Owners of a business profile sit on its settings page and list Main owner and You', { tag: '@portal.profile.profile-owners-two-clicks-from-sheet' }, async ({ page, step }) => {
  const api = new FakeApi({ profiles: [shared, personal], businessDetails: true, identity: {} });

  await step('Open the business profile’s settings page', async () => {
    await api.open(page, pagePath(OFFICE_A, OFFICE_A));
    await expect(page.getByTestId('profile-page')).toBeVisible();
  });

  await step('Owners is under Details, Business details and Business papers', async () => {
    const rows = sectionList(page).getByRole('link').filter({ hasNotText: 'Back' });
    await expect(rows.nth(0)).toContainText('Details');
    await expect(rows.nth(1)).toContainText('Business details');
    await expect(rows.nth(2)).toContainText('Business papers');
    await expect(rows.nth(3)).toContainText('Owners');
    await expect(rows.nth(3)).toContainText('2 owners');
  });

  await step('Press Owners: the owners are listed with Main owner and You', async () => {
    await sectionList(page).getByRole('link', { name: /^Owners/ }).click();
    await expect(page).toHaveURL(new RegExp(`/profiles/${OFFICE_A}/owners`));
    await expect(pane(page).getByRole('heading', { name: 'Owners', level: 3 })).toBeVisible();
    const owners = pane(page).getByRole('listitem');
    await expect(owners.filter({ hasText: 'Nour Haddad' })).toContainText('Main owner');
    await expect(owners.filter({ hasText: 'Nour Haddad' })).toContainText('You');
    await expect(owners.filter({ hasText: 'Basel Sader' })).toBeVisible();
  });
});

test('With owner invites off, adding a partner opens Ask with its subject written', { tag: '@portal.profile.owners-invites-off-ask-topic' }, async ({ page, step }) => {
  const api = new FakeApi({ profiles: [shared, personal], support: { threads: [] } });

  await step('Open Owners of the business profile on a server without owner invites', async () => {
    await api.open(page, pagePath(OFFICE_A, OFFICE_A, 'owners'));
    await expect(pane(page).getByRole('button', { name: 'To add a partner, message us' })).toBeVisible();
    await expect(pane(page).getByRole('button', { name: 'Invite a partner' })).toHaveCount(0);
  });

  await step('Press To add a partner, message us: Ask opens with the message starting Add an owner', async () => {
    await pane(page).getByRole('button', { name: 'To add a partner, message us' }).click();
    const ask = page.getByRole('dialog', { name: 'Ask for help' });
    await expect(ask).toBeVisible();
    await expect(ask.getByLabel('Your message')).toHaveValue(/^Add an owner: /);
    await expect(page).toHaveURL(/askSubject=owners/);
  });
});

test('With owner invites on, the main owner invites a partner from the Owners section', { tag: '@portal.profile.owners-invites-on-invite' }, async ({ page, step }) => {
  const api = new FakeApi({ profiles: [{ ...shared, ownerInvites: [] }, personal] });

  await step('Open Owners with owner invites on: Invite a partner is offered', async () => {
    await api.open(page, pagePath(OFFICE_A, OFFICE_A, 'owners'));
    await expect(pane(page).getByRole('button', { name: 'To add a partner, message us' })).toHaveCount(0);
    await pane(page).getByRole('button', { name: 'Invite a partner' }).click();
  });

  await step('Invite a partner by email: the pending row appears in place and the seats line updates', async () => {
    await pane(page).getByLabel("Partner's email").fill('reem@studio.ps');
    await pane(page).getByRole('button', { name: 'Send invitation' }).click();
    await expect(page.getByTestId('toast-live')).toHaveText('Invitation sent to reem@studio.ps');
    expect(api.calls('POST', new RegExp(`^/v1/profiles/${OFFICE_A}/owner-invites$`))).toHaveLength(1);
    await expect(pane(page).getByRole('listitem').filter({ hasText: 'reem@studio.ps' })).toContainText(/Pending · ends/);
    await expect(pane(page).getByText(/3 of \d+ owners/)).toBeVisible();
  });
});

test('Another profile’s settings page names it, keeps the open profile, and Back opens the open profile’s Settings', { tag: '@portal.profile.profile-page-no-chip-heading-names-profile' }, async ({ page, step }) => {
  const api = new FakeApi({ profiles: [shared, personal], clients: 1 });
  await step('Open a link to Sader & Haddad’s settings page while the personal profile is open', async () => {
    await api.open(page, pagePath(OFFICE_B, OFFICE_A));
    await expect(page.getByRole('heading', { name: 'Sader & Haddad', level: 1 })).toBeVisible();
    // MUT-2540: the top bar stays, naming the open profile (the person's own reads You)
    await expect(page.locator('#hp-profile-chip')).toContainText('You');
  });

  await step('Back opens Settings of the personal profile, still the open one', async () => {
    await sectionList(page).getByRole('link', { name: /Back/ }).click();
    await expect(page).toHaveURL(new RegExp(`/p/${OFFICE_B}/settings$`));
    await expect(page.locator('#hp-profile-chip')).toContainText('You');
  });
});

test('The old addresses land in their section of the profile’s settings page', { tag: '@portal.profile.profile-settings-legacy-redirects' }, async ({ page, step }) => {
  // payroll: the Employees section shows only with the account's payroll feature (MUT-995)
  const api = new FakeApi({ profiles: [shared, personal], accountants: { [OFFICE_A]: [] }, businessDetails: true, identity: {}, invoicing: 'ready', payroll: true });
  const cases: Array<[string, RegExp]> = [
    [`/p/${OFFICE_A}/you/sharing?invite=true`, new RegExp(`/p/${OFFICE_A}/profiles/${OFFICE_A}/accountant\\?.*invite=true`)],
    [`/p/${OFFICE_A}/you/invoicing`, new RegExp(`/p/${OFFICE_A}/profiles/${OFFICE_A}/invoicing`)],
    [`/p/${OFFICE_A}/you/employees`, new RegExp(`/p/${OFFICE_A}/profiles/${OFFICE_A}/employees`)],
    [`/p/${OFFICE_B}/clients?editProfile=${OFFICE_A}`, new RegExp(`/p/${OFFICE_B}/profiles/${OFFICE_A}/details`)],
    [`/p/${OFFICE_A}/clients?schedule=${OFFICE_A}`, new RegExp(`/p/${OFFICE_A}/profiles/${OFFICE_A}/accountant`)],
    [`/p/${OFFICE_A}/clients?businessDetails=${OFFICE_A}`, new RegExp(`/p/${OFFICE_A}/profiles/${OFFICE_A}/business`)],
  ];

  await step('Open the app once', async () => {
    await api.open(page, `/p/${OFFICE_A}/clients`);
  });

  for (const [from, to] of cases) {
    await step(`Open ${from}: it lands on its section`, async () => {
      await page.goto(from);
      await expect(page).toHaveURL(to);
      await expect(page.getByTestId('profile-page')).toBeVisible();
    });
  }
});

test('On a phone-width screen the list is the page and a section opens with a back link naming the profile', { tag: '@portal.profile.profile-settings-narrow' }, async ({ page, step }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  const api = new FakeApi({ profiles: [shared, personal] });

  await step('Open the settings page at 375 px: the sections list fills the page', async () => {
    await api.open(page, pagePath(OFFICE_A, OFFICE_A));
    await expect(page.getByTestId('profile-page')).toHaveAttribute('data-view', 'list');
    await expect(sectionList(page)).toBeVisible();
    await expect(pane(page)).toBeHidden();
  });

  await step('Press Owners: it opens with the profile’s name above its title and as the back link', async () => {
    await sectionList(page).getByRole('link', { name: /^Owners/ }).click();
    await expect(page.getByTestId('profile-page')).toHaveAttribute('data-view', 'group');
    await expect(pane(page).locator('.hp-profile-page-eyebrow')).toHaveText('Sader & Haddad');
    await expect(pane(page).getByRole('link', { name: /Sader & Haddad/ })).toBeVisible();
  });

  await step('Press the back link: the list again', async () => {
    await pane(page).getByRole('link', { name: /Sader & Haddad/ }).click();
    await expect(page.getByTestId('profile-page')).toHaveAttribute('data-view', 'list');
    await expect(sectionList(page)).toBeVisible();
  });
});

test('A firm bookkeeper sees Details read-only and Firm', { tag: '@portal.profile.profile-member-readonly' }, async ({ page, step }) => {
  const firm: StubProfile = { id: OFFICE_A, name: 'Sader & Partners', type: 'BUSINESS', owned: false, writerOfRecord: null, firm: true, role: 'BOOKKEEPER' };
  const api = new FakeApi({ profiles: [firm, personal] });

  await step('Open the firm’s settings page as its bookkeeper', async () => {
    await api.open(page, pagePath(OFFICE_A, OFFICE_A));
    await expect(page.getByRole('heading', { name: 'Sader & Partners', level: 1 })).toBeVisible();
  });

  await step('The rows are what a bookkeeper reads, Export and Team: no Owners, Accountant, Invoicing or Categories', async () => {
    const rows = sectionList(page).getByRole('link').filter({ hasNotText: 'Back' });
    await expect(rows).toHaveText([/^Details/, /^Business details/, /^Business papers/, /^Export/, /^Team/]);
  });

  await step('Details reads Connected to Malafat with the name, and nothing to save', async () => {
    await expect(pane(page)).toContainText('Connected to Malafat');
    await expect(pane(page)).toContainText('Sader & Partners');
    await expect(pane(page).getByRole('button', { name: 'Save' })).toHaveCount(0);
  });
});

test('The chip’s sheet only switches: the profiles and Add a business, and the open business’s settings open from Business', { tag: '@portal.profile.chip-door-current-profile' }, async ({ page, step }) => {
  const api = new FakeApi({ profiles: [shared, personal] });

  await step('Open the profile chip’s sheet', async () => {
    await api.open(page, `/p/${OFFICE_A}`);
    await openProfileSheet(page);
  });

  await step('The sheet lists the profiles and Add a business, with no settings', async () => {
    const sheet = page.getByRole('dialog', { name: 'Switch' });
    await expect(sheet.locator('[data-profile-row]')).toHaveCount(2);
    await expect(sheet.getByRole('button', { name: 'Manage profiles' })).toHaveCount(0);
    await expect(sheet.getByRole('button', { name: /settings$/ })).toHaveCount(0);
    await expect(sheet.getByRole('button', { name: 'Add a business' })).toBeVisible();
    await page.keyboard.press('Escape');
  });

  await step('Open Business, then Details: the profile’s page opens with the heading focused', async () => {
    await page.getByRole('navigation', { name: 'Sections' }).getByRole('link', { name: 'Business', exact: true }).click();
    await page.getByTestId('business-page').getByRole('link', { name: /^Details/ }).click();
    await expect(page).toHaveURL(new RegExp(`/p/${OFFICE_A}/profiles/${OFFICE_A}/details`));
    await expect(page.getByRole('heading', { level: 1, name: 'Sader & Haddad' })).toBeFocused();
  });
});

test('The personal profile’s settings open from its Settings, after switching to it', { tag: '@portal.profile.chip-gear-other-profile-no-switch' }, async ({ page, step }) => {
  const api = new FakeApi({ profiles: [shared, personal] });

  await step('Switch to You from the chip’s sheet', async () => {
    await api.open(page, `/p/${OFFICE_A}`);
    await openProfileSheet(page);
    await page.getByRole('dialog', { name: 'Switch' }).getByRole('button', { name: /^You/ }).click();
    await expect(page).toHaveURL(new RegExp(`/p/${OFFICE_B}$`));
  });

  await step('Open Settings, then Personal settings: its page opens', async () => {
    await page.locator('.hp-island').click();
    await page.locator('nav.hp-settings-list').getByRole('link', { name: 'Personal settings' }).click();
    await expect(page).toHaveURL(new RegExp(`/p/${OFFICE_B}/profiles/${OFFICE_B}`));
    await expect(page.getByRole('heading', { level: 1, name: 'Personal' })).toBeVisible();
  });
});

test('Settings holds only the person; accountant messages are not a Settings row (MUT-1715)', { tag: '@portal.profile.settings-person-only' }, async ({ page, step }) => {
  const messages = new MessagesStub();
  messages.receive('Hello.');
  const api = new ClientBooksApi({ messages });

  await step('Open Settings', async () => {
    await api.open(page, `/p/${OFFICE_A}/settings`);
    await expect(page.locator('nav.hp-settings-list')).toBeVisible();
  });

  // MUT-1715 (2026-12-15) removed the From your accountant page and its Settings row: messages are conversations now.
  await step('No profile rows and no From your accountant row; Privacy & data follows Notifications', async () => {
    const rows = page.locator('nav.hp-settings-list a.hp-you-row');
    await expect(rows.filter({ hasText: 'Office A' })).toHaveCount(0);
    await expect(rows.filter({ hasText: 'From your accountant' })).toHaveCount(0);
    const texts = await rows.allInnerTexts();
    const at = texts.findIndex((text) => text.includes('Notifications'));
    expect(at).toBeGreaterThanOrEqual(0);
    expect(texts[at + 1]).toContain('Privacy & data');
  });
});
