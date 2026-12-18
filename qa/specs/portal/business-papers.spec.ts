import { test, expect } from '../../support/qa';
import { office } from '../../support/portal';
import { FakeApi } from '../../support/portalApi';

/**
 * MUT-2224: Business papers. Written with the build, not run yet (sprint mode, no QA). The papers routes are stubbed on
 * the page and keep their own state, so the link page and the stop answer from what the section made.
 */
const SAFA = '66666666-6666-4666-8666-666666666666';
const papersPath = `/p/${SAFA}/profiles/${SAFA}/papers`;
const FILE_ID = 'a0000000-0000-4000-8000-000000000001';
const LINK_ID = 'a0000000-0000-4000-8000-000000000002';
const labels = (en: string) => ({ he: en, ar: en, en });
const version = (expiresOn: string | null) => ({ id: 'v1', issuedOn: null, expiresOn, savedAt: '2026-12-18T08:00:00.000Z', endedAt: null, file: { name: 'cert.pdf', mimeType: 'application/pdf', sizeBytes: 100, ready: true } });

async function world(page: import('@playwright/test').Page, seeded: Record<string, { expiresOn: string | null; state: string }> = {}) {
  const api = new FakeApi({ profiles: [office(SAFA, 'Safa Garage')], extraFeatures: ['business_papers'] });
  const state: { papers: Record<string, { expiresOn: string | null; state: string }>; link: boolean } = { papers: { ...seeded }, link: false };
  const kinds: Array<[string, string]> = [
    ['books_approval', 'Books management approval'],
    ['withholding_certificate', 'Withholding tax certificate'],
  ];
  await page.route('**/v1/business-papers', (route) =>
    route.fulfill({ json: { items: kinds.map(([kind, name]) => ({ kind, labels: labels(name), expires: 'typical', state: state.papers[kind]?.state ?? 'missing', paper: state.papers[kind] ? version(state.papers[kind].expiresOn) : null })) } }),
  );
  await page.route('**/v1/business-papers/links', (route) => route.fulfill({ json: { items: state.link ? [{ id: LINK_ID, kind: 'withholding_certificate', url: 'https://app.example.test/bp#qa', expiresAt: '2026-12-25T10:00:00.000Z', createdAt: '2026-12-18T10:00:00.000Z', openCount: 0, lastOpenedAt: null }] : [] } }));
  await page.route('**/v1/business-papers/withholding_certificate/upload', (route) => route.fulfill({ status: 201, json: { fileId: FILE_ID, upload: { url: 'https://files.example.test/up', method: 'PUT', headers: {}, expiresAt: '2026-12-18T10:00:00.000Z' } } }));
  await page.route('https://files.example.test/up', (route) => route.fulfill({ status: 200, body: '' }));
  await page.route(`**/v1/business-papers/files/${FILE_ID}/complete`, (route) => route.fulfill({ json: version(null).file }));
  await page.route('**/v1/business-papers/withholding_certificate', (route) => {
    const body = route.request().postDataJSON() as { expiresOn: string | null };
    state.papers.withholding_certificate = { expiresOn: body.expiresOn, state: 'ok' };
    return route.fulfill({ status: 201, json: version(body.expiresOn) });
  });
  await page.route('**/v1/business-papers/withholding_certificate/links', (route) => {
    state.link = true;
    return route.fulfill({ status: 201, json: { id: LINK_ID, kind: 'withholding_certificate', url: 'https://app.example.test/bp#qa', expiresAt: '2026-12-25T10:00:00.000Z', createdAt: '2026-12-18T10:00:00.000Z', openCount: 0, lastOpenedAt: null } });
  });
  await page.route(`**/v1/business-paper-links/${LINK_ID}`, (route) => {
    state.link = false;
    return route.fulfill({ json: { id: LINK_ID, kind: 'withholding_certificate', url: '', expiresAt: '2026-12-25T10:00:00.000Z', createdAt: '2026-12-18T10:00:00.000Z', openCount: 0, lastOpenedAt: null } });
  });
  await page.route('**/v1/business-paper-links/view', (route) =>
    state.link
      ? route.fulfill({ json: { business: { name: 'Safa Garage' }, kind: 'withholding_certificate', labels: labels('Withholding tax certificate'), fileName: 'cert.pdf', download: { url: 'https://files.example.test/cert.pdf', expiresAt: '2026-12-18T10:02:00.000Z' } } })
      : route.fulfill({ status: 404, json: { code: 'NOT_FOUND', message: 'This link is no longer active', details: { reason: 'PAPER_LINK_UNAVAILABLE' } } }),
  );
  return { api, state };
}

test('Upload a withholding certificate, share it for 7 days, stop it and the link ends', { tag: '@portal.business-papers.upload-share' }, async ({ page, step }) => {
  const { api } = await world(page);

  await step('Add the withholding tax certificate with an expiry', async () => {
    await api.open(page, papersPath);
    await page.getByTestId('paper-withholding_certificate').getByTestId('paper-add').click();
    const drawer = page.getByTestId('paper-drawer');
    await drawer.getByTestId('paper-file').setInputFiles({ name: 'cert.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4') });
    await drawer.getByLabel('Expiry date · Optional').fill('2027-12-31');
    await page.getByTestId('paper-save').click();
    await expect(page.getByTestId('paper-withholding_certificate').getByTestId('paper-share-open')).toBeVisible();
    await expect(page.getByTestId('paper-withholding_certificate').getByTestId('paper-badge')).toHaveCount(0);
  });

  await step('Share for 7 days and copy the link', async () => {
    await page.getByTestId('paper-withholding_certificate').getByTestId('paper-share-open').click();
    await page.getByTestId('paper-share-copy').click();
    await expect(page.getByText('Link copied')).toBeVisible();
    await expect(page.getByTestId('paper-link')).toBeVisible();
  });

  await step('Open the link signed out', async () => {
    const visitor = await page.context().browser()!.newContext();
    const other = await visitor.newPage();
    await other.route('**/v1/business-paper-links/view', (route) => route.fulfill({ json: { business: { name: 'Safa Garage' }, kind: 'withholding_certificate', labels: labels('Withholding tax certificate'), fileName: 'cert.pdf', download: { url: 'https://files.example.test/cert.pdf', expiresAt: '2026-12-18T10:02:00.000Z' } } }));
    await other.route('**/v1/me', (route) => route.fulfill({ status: 401, json: { code: 'UNAUTHENTICATED', message: 'Sign in' } }));
    await other.goto(new URL('/bp#qa', page.url()).toString());
    await expect(other.getByRole('heading', { name: 'Withholding tax certificate' })).toBeVisible();
    await expect(other.getByRole('button', { name: 'Download' })).toBeVisible();
    await visitor.close();
  });

  await step('Stop the link, then the link shows the calm page', async () => {
    await page.getByTestId('paper-link-stop').click();
    await expect(page.getByText('Link stopped')).toBeVisible();
    await page.goto(new URL('/bp#qa', page.url()).toString());
    await expect(page.getByTestId('paper-link-off')).toHaveText(/This link has ended/);
    await expect(page.getByRole('button', { name: 'Download' })).toHaveCount(0);
  });
});

test('A paper expiring in 10 days carries the only badge; a missing one stays quiet', { tag: '@portal.business-papers.expiring-badge' }, async ({ page, step }) => {
  const { api } = await world(page, { books_approval: { expiresOn: '2026-12-28', state: 'expiring' } });
  await step('Open Business papers', async () => {
    await api.open(page, papersPath);
    await expect(page.getByTestId('paper-books_approval').getByTestId('paper-badge')).toContainText(/Expires in \d+ days?/);
    await expect(page.getByTestId('paper-withholding_certificate').getByTestId('paper-badge')).toHaveCount(0);
    await expect(page.getByTestId('paper-withholding_certificate').getByTestId('paper-add')).toBeVisible();
  });
});
