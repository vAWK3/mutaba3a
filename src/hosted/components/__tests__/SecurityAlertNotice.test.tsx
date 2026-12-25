import { describe, expect, it } from 'vitest';
import { screen, waitFor } from '@testing-library/react';
import { ORG_A, emptyProfileRoutes, locationOf, me, ok, profile, renderPortal, stubApi, type StubRequest } from '../../__tests__/harness';

/**
 * MUT-1152 (MUT-1151, ADR-420): the newest security alert from Me as the first notice on Home, through the real portal
 * with /v1 stubbed. What triggers an alert is the server's (routes-security-alerts.test.ts).
 */
const AT = '2026-12-04T09:05:00.000Z';
const NEW_DEVICE = { id: '11111111-1111-4111-8111-111111111111', kind: 'new_device', at: AT, device: 'Chrome · Windows', profileId: null, profileName: null };
const TAX = { id: '22222222-2222-4222-8222-222222222222', kind: 'tax_authority_refresh_refused', at: '2026-12-04T08:00:00.000Z', device: null, profileId: ORG_A, profileName: 'Barmajiyat' };

function portal(alerts: unknown[] | undefined, locale: 'en' | 'ar' = 'en', seenStatus = 204) {
  let current = alerts;
  const api = stubApi({
    'GET /v1/me': () => ok({ ...me([profile()], locale), ...(current ? { securityAlerts: current } : {}) }),
    'POST /v1/me/security-alerts/seen': () => {
      if (seenStatus === 204) current = undefined;
      return new Response(seenStatus === 204 ? null : '{"error":{"code":"INTERNAL","message":"x"}}', { status: seenStatus });
    },
    ...emptyProfileRoutes(),
  });
  return { ...renderPortal(`/p/${ORG_A}`), api };
}
const seenCalls = (calls: StubRequest[]) => calls.filter((c) => c.method === 'POST' && c.url.pathname === '/v1/me/security-alerts/seen');

describe('the security alert on Home (MUT-1152)', () => {
  it('shows the newest alert as an alert line with both actions', async () => {
    portal([NEW_DEVICE, TAX]);
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('New sign-in: Chrome · Windows');
    expect(alert).not.toHaveTextContent('Tax Authority');
    expect(screen.getByRole('button', { name: 'Change password' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'It was me' })).toBeInTheDocument();
  });

  it('MUT-2584: a Barmajiyat account was connected, in each language', async () => {
    for (const [locale, line] of [['en', 'A Barmajiyat account was connected'], ['ar', 'رُبط حساب Barmajiyat بحسابك']] as const) {
      const { unmount } = portal([{ ...NEW_DEVICE, kind: 'identity_linked', device: null }], locale);
      expect(await screen.findByRole('alert')).toHaveTextContent(line);
      unmount();
    }
  });

  it('shows the time on the 24-hour clock, with no am/pm, in Arabic and English (Basel, 2026-11-28)', async () => {
    const evening = { ...NEW_DEVICE, at: '2026-12-06T18:03:00.000Z' };
    for (const locale of ['en', 'ar'] as const) {
      const { unmount } = portal([evening], locale);
      const alert = await screen.findByRole('alert');
      expect(alert).toHaveTextContent('20:03');
      expect(alert.textContent).not.toMatch(/\b[AP]M\b|\d\s?[صم](\s|$)/);
      unmount();
    }
  });

  it('It was me is the button and comes first; Change password is a separate link after it', async () => {
    portal([NEW_DEVICE]);
    const alert = await screen.findByRole('alert');
    const [first, second] = Array.from(alert.querySelectorAll('button'));
    expect(first).toHaveTextContent('It was me');
    expect(first).not.toHaveClass('hp-link-button');
    expect(second).toHaveTextContent('Change password');
    expect(second).toHaveClass('hp-link-button');
    expect(alert.querySelector('p')).not.toContainElement(first!);
  });

  it('names the profile on a Tax Authority alert, in Arabic', async () => {
    portal([TAX], 'ar');
    expect(await screen.findByRole('alert')).toHaveTextContent('رفضت سلطة الضرائب ربط Barmajiyat');
    expect(screen.getByRole('button', { name: 'كنت أنا' })).toBeInTheDocument();
  });

  it('It was me sends the newest alert’s time and the line goes', async () => {
    const { user, api } = portal([NEW_DEVICE, TAX]);
    await user.click(await screen.findByRole('button', { name: 'It was me' }));
    await waitFor(() => expect(seenCalls(api.calls)).toHaveLength(1));
    expect(seenCalls(api.calls)[0]!.body).toEqual({ through: AT });
    await waitFor(() => expect(screen.queryByRole('button', { name: 'It was me' })).toBeNull());
  });

  it('a refused It was me brings the line back', async () => {
    const { user } = portal([NEW_DEVICE], 'en', 500);
    await user.click(await screen.findByRole('button', { name: 'It was me' }));
    expect(await screen.findByRole('button', { name: 'It was me' })).toBeInTheDocument();
  });

  it('Change password opens its drawer', async () => {
    const { user, router } = portal([NEW_DEVICE]);
    await user.click(await screen.findByRole('button', { name: 'Change password' }));
    await waitFor(() => expect(locationOf(router)).toContain('changePassword=true'));
  });

  it('shows nothing without alerts, or for a kind this portal does not know', async () => {
    for (const alerts of [undefined, [{ ...NEW_DEVICE, kind: 'something_new' }]]) {
      const { unmount } = portal(alerts);
      expect(await screen.findByRole('heading', { level: 1, name: 'Home' })).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: 'It was me' })).toBeNull();
      unmount();
    }
  });
});
