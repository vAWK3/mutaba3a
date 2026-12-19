import { test, expect } from '../../support/qa';
import { attachScreenshot } from '../../support/brand';

/** MUT-2254 (ADR-660): the answers bank as the built website shows it. */

test.describe('with JavaScript off', () => {
  test.use({ javaScriptEnabled: false });

  test('a reviewed answer is visible with its date, and its FAQPage is the visible text', { tag: '@web-built.answers.block' }, async ({ page, step }) => {
    await step('Open /features: question heading, answer, review date', async () => {
      await page.goto('/features');
      const block = page.locator('#answer-what-is-mtb3a');
      await expect(block.locator('h3')).toHaveText('ما هي متابعة؟');
      await expect(block).toContainText('آخر مراجعة');
      await attachScreenshot(page, 'answer block');
    });
    await step('The page carries a FAQPage with the same questions and answers', async () => {
      const blocks = await page.locator('script[type="application/ld+json"]').allTextContents();
      const faq = blocks.map((b) => JSON.parse(b) as { '@type': string; mainEntity?: Array<{ name: string; acceptedAnswer: { text: string } }> }).find((b) => b['@type'] === 'FAQPage');
      expect(faq?.mainEntity?.length).toBeGreaterThan(0);
      const visible = (await page.locator('#root').textContent()) ?? '';
      for (const entry of faq!.mainEntity!) {
        expect(visible).toContain(entry.name);
        expect(visible).toContain(entry.acceptedAnswer.text);
      }
    });
  });
});

// ADR-694: tax answers publish without a reviewer, so the VAT-rate answer is live; the one answer still a draft is the tax-office one.
const DRAFT_QUESTION = 'Which tax office handles my file?';

test('a draft tax answer is on no page and not in llms-full.txt', { tag: '@web-built.answers.draft-hidden' }, async ({ page, step }) => {
  await step('Open the VAT calculator: the draft tax-office answer is absent', async () => {
    await page.goto('/en/tools/vat-calculator');
    await expect(page.locator('#root')).not.toContainText(DRAFT_QUESTION);
    expect(await page.locator('script[type="application/ld+json"]').allTextContents()).not.toContain(DRAFT_QUESTION);
  });
  await step('Open /llms-full.txt: reviewed answers only', async () => {
    const response = await page.goto('/llms-full.txt');
    const text = (await response?.text()) ?? '';
    expect(text).toContain('## What is MTB3A?');
    expect(text).not.toContain(DRAFT_QUESTION);
  });
});
