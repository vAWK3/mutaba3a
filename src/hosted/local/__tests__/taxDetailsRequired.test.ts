import { describe, expect, it } from 'vitest';
import { MemoryLedgerStore } from '../../../../server/src/repositories/memory.js';
import { createLocalApp } from '../createLocalApp.js';
import { mintLocalSession } from '../mintLocalSession.js';
import { addCustomerTaxIdCountry, LOCAL_FORMAT_VERSION, migrate, type StoredSnapshot } from '../migrations/index.js';

/**
 * MUT-1853 (ADR-541): signed out, the same customer rule as the server: with the build's TAX_DETAILS_REQUIRED a business
 * customer at home is created only with its number, a business abroad keeps its country; off, nothing changes. Format 41
 * adds `taxIdCountry` (null) to every customer a device holds.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Loose = any;

async function signedOut(taxDetailsRequired: boolean) {
  const store = new MemoryLedgerStore();
  const now = () => new Date('2026-12-12T09:00:00.000Z');
  const { token } = await mintLocalSession(store, now, 'ar');
  const app = createLocalApp({ store, now, taxDetailsRequired });
  let key = 0;
  let profile: Record<string, string> = {};
  const call = (path: string, init: { method?: string; body?: unknown } = {}) =>
    app.fetch(
      new Request(`http://local${path}`, {
        method: init.method ?? 'GET',
        headers: { Authorization: `Bearer ${token}`, ...profile, 'Content-Type': 'application/json', ...(init.method === 'POST' ? { 'Idempotency-Key': `tax-details-${++key}` } : {}) },
        ...(init.body === undefined ? {} : { body: JSON.stringify(init.body) }),
      }),
    );
  const me = (await (await call('/v1/me')).json()) as Loose;
  profile = { 'X-Mutaba3a-Profile': me.profiles.find((p: { type: string | null }) => p.type === 'PERSONAL').id };
  return { call, me };
}

describe('MUT-1853 signed out (local mode)', () => {
  it('on: names the feature; a business at home needs its number, abroad it keeps its country', async () => {
    const { call, me } = await signedOut(true);
    expect(me.user.features).toContain('tax_details_required');
    const refused = await call('/v1/customers', { method: 'POST', body: { name: 'Acme', kind: 'BUSINESS' } });
    expect(refused.status, JSON.stringify(await refused.clone().json())).toBe(422);
    expect(((await refused.json()) as Loose).error.details).toMatchObject({ field: 'taxId', reason: 'TAX_ID_REQUIRED' });
    const abroad = await call('/v1/customers', { method: 'POST', body: { name: 'Berlin GmbH', kind: 'BUSINESS', taxIdCountry: 'DE' } });
    expect(abroad.status).toBe(201);
    expect(await abroad.json()).toMatchObject({ taxIdCountry: 'DE', taxId: null });
  });

  it('off: a business saves without a number, as before', async () => {
    const { call, me } = await signedOut(false);
    expect(me.user.features).not.toContain('tax_details_required');
    const saved = await call('/v1/customers', { method: 'POST', body: { name: 'Acme', kind: 'BUSINESS' } });
    expect(saved.status, JSON.stringify(await saved.clone().json())).toBe(201);
    expect(await saved.json()).toMatchObject({ taxIdCountry: null });
  });

  it('format 40 → 41: every customer a device holds gains taxIdCountry null', () => {
    expect(LOCAL_FORMAT_VERSION).toBe(41);
    const v40 = { formatVersion: 40, stateVersion: 1, savedAt: new Date(), maps: { custs: new Map([['c1', { id: 'c1', name: 'Acme', kind: 'BUSINESS', taxId: null }]]) } } as unknown as StoredSnapshot;
    expect((addCustomerTaxIdCountry(v40).maps.custs as Map<string, Loose>).get('c1')).toMatchObject({ name: 'Acme', taxIdCountry: null });
    const migrated = migrate(v40);
    expect(migrated.formatVersion).toBe(41);
    expect((migrated.maps.custs as Map<string, Loose>).get('c1').taxIdCountry).toBeNull();
  });
});
