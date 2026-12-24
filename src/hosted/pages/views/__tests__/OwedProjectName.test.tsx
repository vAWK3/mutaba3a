import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { screen } from '@testing-library/react';
import { ORG_A, emptyProfileRoutes, me, ok, profile, renderPortal, stubApi } from '../../../__tests__/harness';
import { PORTAL_LANGUAGE_KEY } from '../../../i18n/HostedLanguageProvider';

/** Release QA 2026-12-24: a project made from the picker has no currency, so the default list leaves it out; its name read as a dash. */
const PROJECT = 'aaaaaaaa-aaaa-4aaa-8aaa-000000000001';
const CLIENT = 'cccccccc-cccc-4ccc-8ccc-000000000001';
const stamp = '2026-12-01T00:00:00.000Z';

beforeEach(() => {
  localStorage.clear();
  localStorage.setItem(PORTAL_LANGUAGE_KEY, 'en');
});
afterEach(() => vi.unstubAllGlobals());

it('an Owed on a project with no currency shows the project by name', async () => {
  const body = me([profile()]);
  body.user.features = ['projects_v2'];
  const owed = {
    id: '7a000000-0000-4000-8000-000000000001', customerId: CLIENT, projectId: PROJECT, agreementId: null, origin: 'ADJUSTMENT', originId: null, currency: 'ILS',
    net: '500.00', vat: '0.00', gross: '500.00', paid: '0.00', credited: '0.00', outstanding: '500.00', vatTreatment: null, vatRateBasisPoints: 0,
    dueDate: '2026-12-20', postingDate: '2026-12-01', postedAt: stamp, status: 'DUE', title: 'Site visit', capturedByUserId: null, bouncedChequeId: null, writtenOff: null, version: 1,
  };
  stubApi({
    'GET /v1/me': () => ok(body),
    ...emptyProfileRoutes(),
    'GET /v1/customers': () => ok({ items: [{ id: CLIENT, name: 'Sami', kind: 'PERSON', version: 1, createdAt: stamp, updatedAt: stamp }], nextCursor: null }),
    'GET /v1/projects': ({ url }) =>
      ok({ items: url.searchParams.get('kind') === 'all' ? [{ id: PROJECT, name: 'Garden wall', customerId: CLIENT, currency: null, status: 'ACTIVE', version: 1, createdAt: stamp, updatedAt: stamp, archivedAt: null }] : [], nextCursor: null }),
    'GET /v1/receivables': () => ok({ items: [owed], nextCursor: null }),
  });
  renderPortal(`/p/${ORG_A}/owed?view=owed`);
  expect((await screen.findAllByText('Garden wall')).length).toBeGreaterThan(0);
});
