import type { Page } from '@playwright/test';
import { test, expect } from '../../support/qa';
import { ClientBooksApi } from '../../support/clientBooksApi';
import { ReviewsStub, reviewFixtures } from '../../support/reviewsStub';

/**
 * MUT-2270 (epic MUT-2250, ADR-661, layout B): the reviewer's Reviews at /client-books/reviews. In-memory API: the
 * review routes are qa/support/reviewsStub.ts, and the operator's actions are its methods (the console is MUT-2271's spec).
 */
const pane = (page: Page) => page.locator('.hp-reviews-pane');
const list = (page: Page) => page.getByRole('complementary', { name: 'Reviews' });

test('The reviewer answers a question with one of its options', { tag: '@portal.review-desk.reviewer-answers-question' }, async ({ page, step }) => {
  const { deposit, cheque } = reviewFixtures();
  const api = new ClientBooksApi({ features: ['review_desk'], reviews: new ReviewsStub([deposit, cheque], { consented: true }) });

  await step('Open Reviews from the mail link: the deposit question is in the pane', async () => {
    await api.open(page, `/client-books/reviews?item=${deposit.id}&via=email`);
    await expect(pane(page).getByRole('heading', { name: 'Refundable deposit' })).toBeVisible();
  });

  await step('Pick an option and send: Undo is offered and the next item opens', async () => {
    await pane(page).getByRole('radio', { name: 'Income when applied' }).check();
    await pane(page).getByRole('button', { name: 'Send answer' }).click();
    await expect(page.getByRole('button', { name: 'Undo' })).toBeVisible();
    await expect(pane(page).getByRole('heading', { name: 'Returned cheque' })).toBeVisible();
  });

  await step('History holds the answer with its time', async () => {
    await list(page).getByRole('link', { name: 'History' }).click();
    await list(page).getByRole('link', { name: /Refundable deposit/ }).click();
    await expect(pane(page).getByText(/^Your answer · /)).toBeVisible();
    await expect(pane(page).getByText('Income when applied')).toBeVisible();
  });
});

test('The reviewer approves a help page, naming himself on the first approval', { tag: '@portal.review-desk.reviewer-approves-content' }, async ({ page, step }) => {
  const { allocation } = reviewFixtures();
  const api = new ClientBooksApi({ features: ['review_desk'], reviews: new ReviewsStub([allocation]) });

  await step('Approve version 1: the name step opens with the byline preview', async () => {
    await api.open(page, `/client-books/reviews?item=${allocation.id}`);
    await pane(page).getByRole('button', { name: 'Approve version 1' }).click();
    await pane(page).getByLabel('Name').fill('Samer Khoury');
    await pane(page).getByLabel('Professional title').fill('CPA');
    await expect(pane(page).getByText(/^Reviewed by Samer Khoury, CPA, /)).toBeVisible();
  });

  await step('Approve and show this name: History shows it approved, locked, with the byline', async () => {
    await pane(page).getByRole('button', { name: 'Approve and show this name' }).click();
    await expect(page.getByText('Approved', { exact: true })).toBeVisible();
    await page.goto(`about:blank`);
    await api.open(page, `/client-books/reviews?tab=history&item=${allocation.id}`);
    await expect(pane(page).getByText(/^Approved version 1 · /)).toBeVisible();
    await expect(pane(page).getByText('Locked')).toBeVisible();
    await expect(pane(page).getByText(/^Reviewed by Samer Khoury, CPA, /)).toBeVisible();
  });
});

test('The reviewer asks for changes, the operator sends version 2, and he approves it', { tag: '@portal.review-desk.reviewer-asks-changes-then-approves-v2' }, async ({ page, step }) => {
  const { allocation } = reviewFixtures();
  const reviews = new ReviewsStub([allocation], { consented: true });
  const api = new ClientBooksApi({ features: ['review_desk'], reviews });

  await step('Ask for changes on version 1 with a note', async () => {
    await api.open(page, `/client-books/reviews?item=${allocation.id}`);
    await pane(page).getByRole('button', { name: 'Ask for changes' }).click();
    await pane(page).getByLabel('What should change?').fill('Name the form');
    await pane(page).locator('form', { has: page.getByLabel('What should change?') }).getByRole('button', { name: 'Send', exact: true }).click();
    await expect(page.getByText('Sent', { exact: true })).toBeVisible();
  });

  await step('The operator sends version 2: it is back under To approve with what changed and his note', async () => {
    reviews.newVersion(allocation, { en: 'Version two, naming the form.' }, { en: 'Named the form' });
    await page.goto('about:blank');
    await api.open(page, `/client-books/reviews?item=${allocation.id}`);
    await expect(list(page).getByRole('heading', { name: /To approve/ })).toBeVisible();
    await expect(pane(page).getByText('Named the form')).toBeVisible();
    await pane(page).getByRole('button', { name: 'Show version 1' }).click();
    await expect(pane(page).getByText('Name the form')).toBeVisible();
  });

  await step('Approve version 2', async () => {
    await pane(page).getByRole('button', { name: 'Approve version 2' }).click();
    await expect(page.getByText('Approved', { exact: true })).toBeVisible();
    expect(reviews.statusOf(allocation)).toBe('approved');
  });
});

test('The reviewer confirms one meeting answer and corrects another', { tag: '@portal.review-desk.reviewer-confirms-meeting-answer' }, async ({ page, step }) => {
  const { deposit, cheque } = reviewFixtures();
  const reviews = new ReviewsStub([deposit, cheque], { consented: true });
  reviews.recordMeetingAnswer(deposit, 'Income when it is applied to an invoice');
  reviews.recordMeetingAnswer(cheque, 'Yes, on the return date');
  const api = new ClientBooksApi({ features: ['review_desk'], reviews });

  await step('Both wait under To confirm with the meeting answer quoted', async () => {
    await api.open(page, `/client-books/reviews?item=${deposit.id}`);
    await expect(list(page).getByRole('heading', { name: 'To confirm 2' })).toBeVisible();
    await expect(pane(page).getByText('Income when it is applied to an invoice')).toBeVisible();
  });

  await step('Confirm the first', async () => {
    await pane(page).getByRole('button', { name: 'Confirm' }).click();
    await expect(page.getByText('Confirmed', { exact: true })).toBeVisible();
    expect(reviews.statusOf(deposit)).toBe('answered');
  });

  await step('Correct the second with his own text', async () => {
    await list(page).getByRole('link', { name: /Returned cheque/ }).click();
    await pane(page).getByRole('button', { name: 'Correct' }).click();
    await expect(pane(page).getByLabel('Your answer')).toHaveValue('Yes, on the return date');
    await pane(page).getByLabel('Your answer').fill('Yes, on the day the bank returned it');
    await pane(page).getByRole('button', { name: 'Send correction' }).click();
    await expect.poll(() => reviews.statusOf(cheque)).toBe('answered');
    expect(cheque.decisions.at(-1)!.text).toBe('Yes, on the day the bank returned it');
  });
});

test('Someone who is not a reviewer has no Reviews', { tag: '@portal.review-desk.non-reviewer-gets-404' }, async ({ page, step }) => {
  const api = new ClientBooksApi({ features: [] });

  await step('Open /client-books/reviews: it does not open, and the pill has no Reviews', async () => {
    await api.open(page, '/client-books/reviews');
    await expect(page).not.toHaveURL(/\/client-books\/reviews/);
    await expect(page.getByTestId('desk-pill-reviews')).toHaveCount(0);
  });
});
