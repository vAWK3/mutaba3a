import { test, expect } from '../../support/qa';
import { OFFICE_A, office } from '../../support/portal';
import { FakeApi, apiError, category, expense, expenseGroup, project, todayInJerusalem, uid, dmy } from '../../support/portalApi';

/**
 * Events in the portal (MUT-2472; MUT-268's groups, renamed): ✦ Special › Events,
 * an event's page (headline per currency, ≈ converted, day and category charts,
 * members by day, Left out), its drawers, and the Event line on an expense. The
 * in-memory API (qa/support/portalApi.ts) computes membership the way the
 * server does: dated in the window and not left out, or kept. Dates are
 * relative to today, so every group's status reads the same on any day.
 */

const day = (offset: number) => {
  const d = new Date(`${todayInJerusalem()}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + offset);
  return d.toISOString().slice(0, 10);
};
const shown = (iso: string) => new Intl.DateTimeFormat('en-US', { dateStyle: 'medium', timeZone: 'UTC' }).format(new Date(`${iso}T00:00:00Z`));

const rentCat = category(1, 'Rent');
const travelCat = category(2, 'Travel');
const START = day(-15);
const END = day(-11);

const taxi = expense(1, { amount: '18.000', currency: 'JOD', title: 'Airport taxi', categoryId: travelCat.id, occurredOn: START });
const rent = expense(2, { amount: '30.000', currency: 'JOD', title: 'Rent October', categoryId: rentCat.id, occurredOn: START });
const pass = expense(3, { amount: '66.000', currency: 'JOD', title: 'Dead Sea day pass', occurredOn: day(-13) });
const esim = expense(4, { amount: '40.00', currency: 'USD', title: 'eSIM top-up', occurredOn: day(-13) });
const deposit = expense(5, { amount: '20.000', currency: 'JOD', title: 'Rent deposit', categoryId: rentCat.id, occurredOn: day(-12) });
const flight = expense(6, { amount: '120.000', currency: 'JOD', title: 'Flight to Amman', categoryId: travelCat.id, occurredOn: day(-22) });
const lunch = expense(7, { amount: '50.00', title: 'Lunch at home', occurredOn: day(-3) });

const jordan = expenseGroup(1, { name: 'Jordan trip', startOn: START, endOn: END });
const groupPath = (id: string) => `/p/${OFFICE_A}/events/${id}`;

function world(extra: Partial<ConstructorParameters<typeof FakeApi>[0]> = {}) {
  return new FakeApi({ profiles: [office(OFFICE_A, 'Nour Studio')], categories: [rentCat, travelCat], expenses: [taxi, rent, pass, esim, flight, lunch], groups: [jordan], ...extra });
}

test('Create an event from two dates: the Offered step lists what the dates hold, an untick is a left-out mark, and the page opens', { tag: '@portal.events.create' }, async ({ page, step }) => {
  const api = world({ groups: [] });
  const drawer = page.getByRole('dialog', { name: 'New event' });

  await step('Open Events from the ✦ menu', async () => {
    await api.open(page, `/p/${OFFICE_A}/expenses`);
    await page.getByRole('button', { name: 'Special features' }).click();
    await page.getByRole('menuitem', { name: /^Events/ }).click();
    await expect(page).toHaveURL(new RegExp(`/p/${OFFICE_A}/events$`));
    await expect(page.getByRole('heading', { name: 'No events yet' })).toBeVisible();
  });

  await step('Choose New event and press Next on an empty form', async () => {
    await page.getByRole('button', { name: 'New event' }).first().click();
    await expect(drawer).toBeVisible();
    await expect(drawer.getByRole('textbox', { name: /^From\b/ })).toHaveValue(dmy(todayInJerusalem()));
    await expect(drawer.getByPlaceholder('Trip to Istanbul')).toBeVisible();
    await drawer.getByRole('button', { name: 'Next' }).click();
    await expect(drawer.getByText('Add a name')).toBeVisible();
  });

  await step('Name it Jordan trip, pick its five days, and press Next: the dates already hold expenses', async () => {
    await drawer.getByLabel('Name').fill('Jordan trip');
    await drawer.getByRole('textbox', { name: /^From\b/ }).fill(START);
    await drawer.getByRole('textbox', { name: /^To\b/ }).fill(END);
    await drawer.getByRole('button', { name: 'Next' }).click();
    await expect(drawer.getByText(/4 in these dates/)).toBeVisible();
    await expect(drawer.getByLabel(/Dead Sea day pass/)).toBeChecked();
  });

  await step('Untick the Dead Sea day pass and add the rest', async () => {
    await drawer.getByLabel(/Dead Sea day pass/).uncheck();
    await expect(drawer.getByText(/3 in these dates/)).toBeVisible();
    await drawer.getByRole('button', { name: 'Add 3' }).click();
    await expect(drawer).toHaveCount(0);
  });

  await step('The server got the event once, keyed for a safe retry, then one left-out mark for the unticked expense', async () => {
    const post = api.last('POST', /^\/v1\/expense-groups$/);
    expect(post?.body).toEqual({ name: 'Jordan trip', startOn: START, endOn: END });
    expect(post?.headers['idempotency-key']).toMatch(/^[0-9a-f-]{36}$/);
    const marks = api.calls('PUT', /\/expense-groups\/.*\/expenses\//);
    expect(marks).toHaveLength(1);
    expect(marks[0]?.body).toEqual({ mode: 'excluded' });
  });

  await step('The event page opens without the unticked expense, which is under Left out, and the toast offers Undo', async () => {
    await expect(page.getByRole('heading', { level: 1, name: 'Jordan trip' })).toBeVisible();
    const headline = page.getByRole('group', { name: 'Total spent' });
    await expect(headline).toContainText('JOD 48.000');
    await expect(page.getByText('Left out · 1')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Undo' })).toBeVisible();
  });
});

test('Leave an expense out: it leaves the totals at once and moves to Left out; Undo and Bring back restore it', { tag: '@portal.events.leave-out-undo' }, async ({ page, step }) => {
  const api = world();
  const headline = page.getByRole('group', { name: 'Total spent' });

  await step('Open the Jordan trip', async () => {
    await api.open(page, groupPath(jordan.id));
    await expect(headline).toContainText('JOD 114.000');
  });

  await step('Leave out the Dead Sea day pass', async () => {
    await page.getByRole('button', { name: 'Leave out: Dead Sea day pass' }).click();
    await expect(headline).toContainText('JOD 48.000');
    await expect(page.getByText('Left out · 1')).toBeVisible();
    await expect.poll(() => api.markOf(jordan.id, pass.id)).toBe('excluded');
  });

  await step('Undo', async () => {
    await page.getByRole('button', { name: 'Undo' }).click();
    await expect.poll(() => api.markOf(jordan.id, pass.id)).toBeUndefined();
    await expect(headline).toContainText('JOD 114.000');
    await expect(page.getByRole('button', { name: 'Leave out: Dead Sea day pass' })).toBeVisible();
  });

  await step('Leave it out again, open Left out and Bring back', async () => {
    await page.getByRole('button', { name: 'Leave out: Dead Sea day pass' }).click();
    await expect.poll(() => api.markOf(jordan.id, pass.id)).toBe('excluded');
    await page.getByText('Left out · 1').click();
    await page.getByRole('button', { name: 'Bring back: Dead Sea day pass' }).click();
    await expect.poll(() => api.markOf(jordan.id, pass.id)).toBeUndefined();
    await expect(headline).toContainText('JOD 114.000');
    expect(api.calls('DELETE', new RegExp(`/expense-groups/${jordan.id}/expenses/${pass.id}$`))).toHaveLength(2);
  });
});

test('Add an expense from before the event: it joins as Kept, counts, and gets its own bar', { tag: '@portal.events.add-from-outside' }, async ({ page, step }) => {
  const api = world();
  const drawer = page.getByRole('dialog', { name: 'Add from before' });

  await step('Open the group and choose Add from outside these dates', async () => {
    await api.open(page, groupPath(jordan.id));
    await page.getByRole('button', { name: 'Add from before' }).click();
    await expect(drawer).toBeVisible();
    await expect(drawer.getByText(`${shown(day(-29))} – ${shown(day(-16))}`)).toBeVisible();
  });

  await step('Tick the flight booked a week before the trip and add it', async () => {
    await drawer.getByLabel(/Flight to Amman/).check();
    await drawer.getByRole('button', { name: 'Add (1)' }).click();
    await expect(drawer).toHaveCount(0);
    await expect.poll(() => api.markOf(jordan.id, flight.id)).toBe('included');
  });

  await step('It is listed before the trip as Kept, counted, and has its own bar', async () => {
    await expect(page.getByRole('group', { name: 'Total spent' })).toContainText('JOD 234.000');
    const table = page.getByRole('table', { name: 'By day' });
    await expect(table.getByRole('row', { name: /Flight to Amman/ })).toContainText('Kept');
    await expect(table.getByRole('rowheader', { name: /· Before$/ })).toBeVisible();
    await expect(page.getByRole('group', { name: /JOD per day/ }).getByRole('button', { name: /JOD 120\.000.*Before/ })).toBeVisible();
  });
});

test('Totals never add currencies; ≈ names the profile currency and rate date; the tab scopes chart and categories', { tag: '@portal.events.currencies-converted' }, async ({ page, step }) => {
  const api = world();
  const headline = page.getByRole('group', { name: 'Total spent' });

  await step('Open a group with JOD and USD expenses', async () => {
    await api.open(page, groupPath(jordan.id));
    await expect(headline).toContainText('JOD 114.000');
    await expect(headline).toContainText('$40.00');
    await expect(page.getByText(/at today's rate/)).toBeVisible();
    await expect(page.getByText(/1 JOD = 5\.2239 ILS \(USD peg\)/)).toBeVisible();
    await expect(page.getByRole('tab', { name: 'JOD' })).toHaveAttribute('aria-selected', 'true');
  });

  await step('Switch the currency tab to USD', async () => {
    await page.getByRole('tab', { name: 'USD' }).click();
    await expect(page.getByRole('group', { name: 'USD per day. Arrow keys move between days.' })).toBeVisible();
    await expect(page).toHaveURL(/currency=USD/);
    await expect(page.getByRole('button', { name: /Uncategorized/ })).toContainText('$40.00');
    await expect(headline).toContainText('JOD 114.000');
  });
});

test('Filter by a category and leave all of it out in one go, with one Undo', { tag: '@portal.events.category-prune' }, async ({ page, step }) => {
  const api = world({ expenses: [taxi, rent, pass, esim, deposit, flight, lunch] });
  const table = page.getByRole('table', { name: 'By day' });

  await step('Open the group and click Rent in By category', async () => {
    await api.open(page, groupPath(jordan.id));
    await page.getByRole('button', { name: /^Rent/ }).click();
    await expect(page).toHaveURL(new RegExp(`category=${rentCat.id}`));
    await expect(table).not.toContainText('Airport taxi');
    await expect(table).toContainText('Rent deposit');
  });

  await step('Choose Leave out all 2 Rent', async () => {
    await page.getByRole('button', { name: 'Leave out all 2 Rent' }).click();
    await expect(page.getByText('Left out 2 · Rent')).toBeVisible();
    await expect.poll(() => [api.markOf(jordan.id, rent.id), api.markOf(jordan.id, deposit.id)]).toEqual(['excluded', 'excluded']);
    const puts = api.calls('PUT', /\/expense-groups\//).map((c) => c.path.split('/').pop());
    expect(puts).toEqual([rent.id, deposit.id]);
  });

  await step('Undo', async () => {
    await page.getByRole('button', { name: 'Undo' }).click();
    await expect.poll(() => [api.markOf(jordan.id, rent.id), api.markOf(jordan.id, deposit.id)]).toEqual([undefined, undefined]);
    await expect(table).toContainText('Rent October');
  });
});

test('Empty, upcoming and deleted events say what is going on; a failed list offers Try again', { tag: '@portal.events.states' }, async ({ page, step }) => {
  const quiet = expenseGroup(2, { name: 'Quiet week', startOn: day(-60), endOn: day(-55) });
  const istanbul = expenseGroup(3, { name: 'Istanbul', startOn: day(20), endOn: day(26) });
  const api = world({ groups: [jordan, quiet, istanbul] });

  await step('Open a past group with nothing in its dates', async () => {
    await api.open(page, groupPath(quiet.id));
    await expect(page.getByRole('heading', { name: 'Nothing in these dates yet' })).toBeVisible();
    await expect(page.getByRole('main').getByRole('button', { name: 'Add from before' }).first()).toBeVisible();
  });

  await step('Open an upcoming group', async () => {
    await page.goto(groupPath(istanbul.id));
    await expect(page.getByRole('heading', { name: `Istanbul starts ${shown(day(20))}` })).toBeVisible();
  });

  await step('Open a group that was deleted', async () => {
    await page.goto(groupPath(uid(0xb, 99)));
    await expect(page.getByRole('heading', { name: 'This event was deleted' })).toBeVisible();
    // The card's way back, not the breadcrumb of the same name
    await expect(page.locator('.hp-empty').getByRole('link', { name: 'Events' })).toHaveAttribute('href', `/p/${OFFICE_A}/events`);
  });

  await step('Open Groups while the server is unreachable, then Try again', async () => {
    // Twice: the portal retries a failed read once before it shows the card
    api.once('GET', /^\/v1\/expense-groups$/, apiError(503, 'UNAVAILABLE'));
    api.once('GET', /^\/v1\/expense-groups$/, apiError(503, 'UNAVAILABLE'));
    await page.goto(`/p/${OFFICE_A}/events`);
    await page.getByRole('button', { name: 'Try again' }).click();
    // Quiet week ended long ago; Istanbul is still ahead
    await expect(page.getByRole('list', { name: 'Ended' })).toContainText('Quiet week');
    await expect(page.getByRole('list', { name: 'Now and upcoming' })).toContainText('Istanbul');
  });
});

test("An expense's drawer shows its Event line, next to its project, and adds it to another event", { tag: '@portal.events.in-groups-line' }, async ({ page, step }) => {
  const amman = expenseGroup(4, { name: 'Amman conference', startOn: day(-5), endOn: day(-4) });
  // The pass is on a project and in an event: both show, neither hides the other
  const booth = project(1, null, 'Orbit Labs booth', 'JOD');
  const api = world({ groups: [jordan, amman], projects: [booth], expenses: [taxi, rent, { ...pass, projectId: booth.id }, esim, flight, lunch], extraFeatures: ['projects_v2'] });
  const drawer = page.getByRole('dialog', { name: 'Edit expense' });

  await step('Open an expense from the Expenses list', async () => {
    await api.open(page, `/p/${OFFICE_A}/expenses`);
    await page.getByRole('table', { name: 'Expenses' }).getByRole('row', { name: /Dead Sea day pass/ }).click();
    await expect(drawer.getByRole('link', { name: 'Jordan trip' })).toBeVisible();
    await expect(drawer.locator('.hp-in-groups')).toContainText('Event · Jordan trip');
    await expect(drawer.getByRole('button', { name: 'Leave out: Jordan trip' })).toBeVisible();
    await expect(drawer.getByRole('combobox', { name: 'Project', exact: true })).toHaveValue('Orbit Labs booth');
  });

  await step('Choose Add to event… and pick Amman conference', async () => {
    await drawer.getByRole('button', { name: 'Add to event…' }).click();
    const menu = drawer.getByRole('menu');
    await expect(menu.getByRole('menuitem')).toHaveText(['Amman conference']);
    await menu.getByRole('menuitem', { name: 'Amman conference' }).click();
    await expect.poll(() => api.markOf(amman.id, pass.id)).toBe('included');
    await expect(drawer.getByRole('link', { name: 'Amman conference' })).toBeVisible();
  });
});

test('Edit an event with If-Match, then delete it from the ⋯ menu: no confirm, Undo brings it back', { tag: '@portal.events.edit-delete' }, async ({ page, step }) => {
  const api = world();
  const drawer = page.getByRole('dialog', { name: 'Edit event' });
  const more = page.getByRole('button', { name: 'More actions' }).first();

  await step('Choose Edit from ⋯, rename the event and save', async () => {
    await api.open(page, groupPath(jordan.id));
    await more.click();
    await page.getByRole('menuitem', { name: 'Edit' }).click();
    await drawer.getByLabel('Name').fill('Amman and the Dead Sea');
    await drawer.getByRole('button', { name: 'Save' }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'Amman and the Dead Sea' })).toBeVisible();
    const patch = api.last('PATCH', /\/expense-groups\//);
    expect(patch?.headers['if-match']).toBe('1');
    expect(patch?.body).toMatchObject({ name: 'Amman and the Dead Sea' });
  });

  await step('Choose Delete event: Events opens at once with an Undo, and no DELETE has gone yet', async () => {
    await more.click();
    await page.getByRole('menuitem', { name: 'Delete event' }).click();
    await expect(page).toHaveURL(new RegExp(`/p/${OFFICE_A}/events$`));
    await expect(page.getByText(/ deleted$/)).toBeVisible();
    expect(api.calls('DELETE', new RegExp(`/expense-groups/${jordan.id}$`))).toHaveLength(0);
  });

  await step('Undo brings the event back; nothing was deleted', async () => {
    await page.getByRole('button', { name: 'Undo' }).click();
    await expect(page).toHaveURL(new RegExp(`/p/${OFFICE_A}/events/${jordan.id}$`));
    expect(api.calls('DELETE', new RegExp(`/expense-groups/${jordan.id}$`))).toHaveLength(0);
  });
});

test('The ✦ Special menu shows Events after Projects with projects_v2 on, and where Groups was with it off', { tag: '@portal.events.special-row' }, async ({ page, step }) => {
  const row = (name: string) => page.getByRole('menu', { name: 'Special features' }).getByRole('menuitem', { name });

  await step('With projects_v2 off the row sits where Groups was', async () => {
    await world().open(page, `/p/${OFFICE_A}/expenses`);
    await page.getByRole('button', { name: 'Special features' }).click();
    await expect(row('Events')).toBeVisible();
    await expect(row('Projects')).toHaveCount(0);
    await expect(row('Groups')).toHaveCount(0);
    await row('Events').click();
    await expect(page).toHaveURL(new RegExp(`/p/${OFFICE_A}/events$`));
  });

  await step('With projects_v2 on, Events follows Projects', async () => {
    await world({ extraFeatures: ['projects_v2'] }).open(page, `/p/${OFFICE_A}/expenses`);
    await page.getByRole('button', { name: 'Special features' }).click();
    const names = await page.getByRole('menu', { name: 'Special features' }).getByRole('menuitem').allTextContents();
    const at = (name: string) => names.findIndex((n) => n.startsWith(name));
    expect(at('Projects')).toBeGreaterThan(-1);
    expect(at('Events')).toBe(at('Projects') + 1);
  });
});

test('An old group address opens the event, with projects_v2 on or off', { tag: '@portal.events.old-group-link' }, async ({ page, step }) => {
  await step('Off: the old list and the old group open Events', async () => {
    const api = world();
    await api.open(page, `/p/${OFFICE_A}/expenses/groups`);
    await expect(page).toHaveURL(new RegExp(`/p/${OFFICE_A}/events$`));
    await page.goto(`/p/${OFFICE_A}/expenses/groups/${jordan.id}`);
    await expect(page).toHaveURL(new RegExp(`/p/${OFFICE_A}/events/${jordan.id}$`));
    await expect(page.getByRole('heading', { level: 1, name: 'Jordan trip' })).toBeVisible();
  });

  await step('On: the same, never Projects', async () => {
    const api = world({ extraFeatures: ['projects_v2'] });
    await api.open(page, `/p/${OFFICE_A}/expenses/groups/${jordan.id}`);
    await expect(page).toHaveURL(new RegExp(`/p/${OFFICE_A}/events/${jordan.id}$`));
    await expect(page.getByRole('heading', { level: 1, name: 'Jordan trip' })).toBeVisible();
  });
});

test('In Arabic on a 375 px phone the event page reads right to left without sideways scrolling', { tag: '@portal.events.arabic-375' }, async ({ page, step }) => {
  const api = world();

  await step('Open the group in Arabic on a 375 px wide screen', async () => {
    await page.setViewportSize({ width: 375, height: 812 });
    await api.open(page, groupPath(jordan.id), 'ar');
    await expect(page.getByRole('group', { name: 'إجمالي المصروف' })).toBeVisible();
  });

  await step('It is right to left, folded for a phone, and never scrolls sideways', async () => {
    await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
    await expect(page.getByRole('button', { name: 'إجراءات أخرى' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'تعديل', exact: true })).toBeHidden();
    const table = page.getByRole('table', { name: 'حسب اليوم' });
    await expect(table.getByRole('columnheader', { name: 'التصنيف' })).toHaveCount(0);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  });
});

