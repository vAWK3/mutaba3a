import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { screen } from '@testing-library/react';
import { ORG_A, emptyProfileRoutes, fail, me, ok, profile, renderPortal, stubApi } from '../../../__tests__/harness';
import { PORTAL_LANGUAGE_KEY } from '../../../i18n/HostedLanguageProvider';
import type { HostedProfile } from '../../../api/client';

/**
 * Owed on a business profile whose invoicing setup read answers 404 (a Malafat firm while MALAFAT_FIRM_ISSUING is off):
 * the setup is asked once, the page draws, and nothing asks again. It used to loop: the page waited on `!setup.isLoading`,
 * the refetch of the errored read made it pending again, the skeleton replaced the list, and the list mounting refetched.
 */
const SETTLE_MS = 700;

function portal() {
  const firm: HostedProfile = profile({ writerOfRecord: null, owned: true, type: 'BUSINESS', business: true, issuesInvoicesElsewhere: false }) as HostedProfile;
  const m = me([firm]);
  m.user.features = [...m.user.features, 'invoicing', 'business_terms'];
  const api = stubApi({
    'GET /v1/me': () => ok(m),
    ...emptyProfileRoutes(),
    'GET /v1/issuing/setup': () => fail(404, 'NOT_FOUND'),
    'GET /v1/issuer': () => fail(404, 'NOT_FOUND'),
  });
  return { ...renderPortal(`/p/${ORG_A}/owed`), api };
}

beforeEach(() => localStorage.setItem(PORTAL_LANGUAGE_KEY, 'en'));
afterEach(() => vi.unstubAllGlobals());

describe('Owed when the invoicing setup answers 404', () => {
  it('reads the setup once and stays drawn', async () => {
    const { api } = portal();
    await screen.findByRole('heading', { name: 'Income' });
    await new Promise((resolve) => setTimeout(resolve, SETTLE_MS));
    expect(api.count('GET /v1/issuing/setup')).toBe(1);
  });
});
