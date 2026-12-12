import { test, expect } from '../../support/qa';
import { expectNoHorizontalOverflow } from '../../support/brand';
import { openSignedInPortal } from '../../support/portal';

/** MUT-846: a shared profile whose creator's plan is ending shows the day to its co-owner; covered, it shows nothing. */

const SHARED = '44444444-4444-4444-8444-444444444444';
const profile = (coverageEnding?: { reason: 'closing' | 'cancelling' | 'lapsing'; endsAt: string }) => [
  { id: SHARED, name: 'Haddad Studio', type: 'BUSINESS' as const, owned: true, writerOfRecord: null, role: 'OWNER' as const, ...(coverageEnding ? { coverageEnding } : {}) },
];

test('A co-owner sees the day the creator’s plan ends, and nothing while it is covered', { tag: '@portal.coverage-ending.line' }, async ({ page, step }) => {
  await step('Open Home while the creator cancelled: one line names the day', async () => {
    await openSignedInPortal(page, { profiles: profile({ reason: 'cancelling', endsAt: '2027-03-31T12:00:00.000Z' }), path: `/p/${SHARED}` });
    const line = page.getByTestId('coverage-ending-line');
    await expect(line).toContainText('The plan covering this profile ends on');
    await expect(line).toContainText('cancelled');
    await expect(line).toHaveAttribute('data-tone', 'butter');
  });

  await step('Open it while the plan continues: no line', async () => {
    await page.goto('about:blank');
    await openSignedInPortal(page, { profiles: profile(), path: `/p/${SHARED}` });
    await expect(page.getByRole('navigation', { name: 'Sections' })).toBeVisible();
    await expect(page.getByTestId('coverage-ending-line')).toHaveCount(0);
  });

  await step('Open it in Arabic at 375 px', async () => {
    await page.setViewportSize({ width: 375, height: 812 });
    await page.goto('about:blank');
    await openSignedInPortal(page, { profiles: profile({ reason: 'closing', endsAt: '2027-03-31T12:00:00.000Z' }), path: `/p/${SHARED}`, language: 'ar' });
    await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
    await expect(page.getByTestId('coverage-ending-line')).toContainText('صاحب الملف أغلق حسابه');
    await expectNoHorizontalOverflow(page, 'Coverage ending, Arabic, 375');
  });
});
