import { test, expect } from '../../support/qa';
import { OFFICE_A, office } from '../../support/portal';
import { FakeApi } from '../../support/portalApi';

/** Books (MUT-2817): the months, a month's steps and the month close. The server's reads are stubbed. */

const BASE = `/p/${OFFICE_A}`;

test('A month shows its steps, names a missing statement, closes after naming what is left, and reopens', { tag: '@portal.books.month-close' }, async ({ page, step }) => {
  const api = new FakeApi({ profiles: [office(OFFICE_A, 'Nour Studio')], categories: [], receipts: [], extraFeatures: ['portal_nav', 'review_inbox'] });
  let closedThrough: string | null = null;
  const posted: unknown[] = [];
  const month = (m: string, review: number) => {
    const closed = closedThrough !== null && m <= closedThrough;
    const missing = m === '2026-11' ? [{ accountId: '00000000-0000-4000-8000-000000000066', kind: 'CARD', label: null, tail: '9130' }] : [];
    return { month: m, current: false, closed, closable: !closed, steps: { review, statements: 0, needsReceipt: 0, booksCheck: 0, close: closed ? 'CLOSED' : 'OPEN' }, left: review, missingStatements: missing };
  };
  const json = (body: unknown) => ({ status: 200, contentType: 'application/json', body: JSON.stringify(body) });
  api.stub('**/v1/books/months', (route) => {
    const year = Number(new URL(route.request().url()).searchParams.get('year'));
    return route.fulfill(json({ year, closedThrough, check: { lastRunAt: null, changed: false }, months: year === 2026 ? [month('2026-10', 0), month('2026-11', 2)] : [], undated: { review: 0, statements: 0, booksCheck: 0 }, otherYears: 0 }));
  });
  api.stub('**/v1/close', (route) => {
    if (route.request().method() === 'POST') {
      posted.push(route.request().postDataJSON());
      closedThrough = '2026-11';
    }
    return route.fulfill(json({ closedThrough, next: null, lastEnded: '2026-11', pending: { count: 0, more: false, ids: [] } }));
  });
  api.stub('**/v1/close/reopen', (route) => {
    posted.push(route.request().postDataJSON());
    closedThrough = '2026-10';
    return route.fulfill(json({ closedThrough }));
  });
  api.stub('**/v1/review', (route) => route.fulfill(json({ items: [], nextCursor: null })));
  api.stub('**/v1/bank-statements/reads', (route) => route.fulfill(json({ items: [] })));

  // The stubbed months are 2026's, so the browser's day is set inside that year
  await page.clock.setFixedTime(new Date('2026-12-15T10:00:00Z'));

  await step('Open Books from the sidebar: the oldest open month is first', async () => {
    await api.open(page, BASE);
    await page.getByRole('link', { name: /^Books/ }).first().click();
    const rows = page.getByRole('list', { name: 'Books' }).getByRole('link');
    await expect(rows).toHaveText([/October 2026.*Ready/, /November 2026.*2 left/]);
  });

  await step('Open November and its statements: the card with none is named', async () => {
    await page.getByRole('link', { name: /November 2026/ }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'November 2026' })).toBeVisible();
    await page.getByRole('button', { name: /Statements/ }).click();
    await expect(page.getByRole('link', { name: /No November statement.*9130/ })).toBeVisible();
  });

  await step('Close November: the question names what is left and the earlier months', async () => {
    await page.getByRole('button', { name: /Month close/ }).click();
    const dialog = page.getByRole('dialog', { name: 'Close November 2026?' });
    await expect(dialog.getByRole('list', { name: 'Month close' })).toContainText('To review');
    await expect(dialog).toContainText('Earlier months close too');
    await dialog.getByRole('button', { name: 'Close November 2026' }).click();
    await expect(page.getByTestId('toast-live')).toHaveText(/November 2026 closed/);
    await expect(page.getByRole('button', { name: 'Reopen' })).toBeVisible();
    expect(posted).toEqual([{ month: '2026-11' }]);
  });

  await step('Reopen with a reason: the steps are back', async () => {
    await page.getByRole('button', { name: 'Reopen' }).click();
    await page.getByLabel(/Reason/).fill('A receipt was late');
    await page.getByRole('button', { name: 'Reopen November 2026' }).click();
    await expect(page.getByRole('navigation', { name: 'November 2026' })).toBeVisible();
    expect(posted[1]).toEqual({ month: '2026-11', reason: 'A receipt was late' });
  });
});
