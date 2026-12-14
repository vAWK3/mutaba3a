import { describe, expect, it } from 'vitest';
import { MemoryLedgerStore } from '../../../../server/src/repositories/memory.js';
import { createLocalApp } from '../createLocalApp.js';
import { mintLocalSession } from '../mintLocalSession.js';

/**
 * MUT-1966 (MUT-1951, ADR-555): signed out, the preview carries the same `allocationSkipped` as the server: a tax invoice
 * over the threshold to a customer with no number says no allocation number will be requested; with a number it doesn't.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Loose = any;

const ISSUER = { legalName: 'Nour Haddad Design', vatId: '777777715', dealerType: 'LICENSED', city: 'Nazareth', address: 'Main St 1', phone: '0501234567' };

async function signedOut() {
  const store = new MemoryLedgerStore();
  const now = () => new Date('2026-12-12T09:00:00.000Z');
  const { token } = await mintLocalSession(store, now, 'ar');
  const app = createLocalApp({ store, now });
  let key = 0;
  let profile: Record<string, string> = {};
  const call = (path: string, init: { method?: string; body?: unknown } = {}) =>
    app.fetch(
      new Request(`http://local${path}`, {
        method: init.method ?? 'GET',
        headers: { Authorization: `Bearer ${token}`, ...profile, 'Content-Type': 'application/json', ...(init.method === 'POST' ? { 'Idempotency-Key': `allocation-skipped-${++key}` } : {}) },
        ...(init.body === undefined ? {} : { body: JSON.stringify(init.body) }),
      }),
    );
  const me = (await (await call('/v1/me')).json()) as Loose;
  // Issuing needs a business profile and the owner's invoicing grant (as on the server, `invoicingOn`).
  await store.features.grant({ userId: me.user.id, feature: 'invoicing', grantedBy: 'test', at: now(), audit: [] });
  profile = { 'X-Mutaba3a-Profile': me.profiles.find((p: { type: string | null }) => p.type === 'PERSONAL').id };
  const shop = (await (await call('/v1/profiles', { method: 'POST', body: { name: 'Studio', type: 'BUSINESS', defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' } })).json()) as Loose;
  profile = { 'X-Mutaba3a-Profile': shop.id };
  return { call };
}

const ok = async (res: Response, status = 200) => {
  expect(res.status, JSON.stringify(await res.clone().json())).toBe(status);
  return (await res.json()) as Loose;
};

const invoice = (customerId: string) => ({
  docType: 'TAX_INVOICE',
  documentDate: '2026-11-05',
  currency: 'ILS',
  language: 'ar',
  customerId,
  lines: [{ description: 'تصميم هوية', kind: 'SERVICE', quantity: '1', unitPrice: '10000.00' }],
});

describe('MUT-1966 signed out (local mode)', () => {
  it('the preview says no allocation number will be requested for a customer with no number, and nothing for one with a number', async () => {
    const { call } = await signedOut();
    await ok(await call('/v1/issuer', { method: 'PUT', body: ISSUER }));
    await ok(await call('/v1/issuing/numbering', { method: 'PUT', body: { alreadyIssuing: false } }));
    const noNumber = await ok(await call('/v1/customers', { method: 'POST', body: { name: 'Sami Khoury' } }), 201);
    const withNumber = await ok(await call('/v1/customers', { method: 'POST', body: { name: 'Galilee Bakery', kind: 'BUSINESS', taxId: '516123452' } }), 201);
    const skipped = await ok(await call('/v1/issued-documents/preview', { method: 'POST', body: invoice(noNumber.id) }));
    expect(skipped.allocationSkipped).toEqual({ reason: 'CUSTOMER_NO_NUMBER' });
    expect(skipped.allocation).toBeNull();
    const asked = await ok(await call('/v1/issued-documents/preview', { method: 'POST', body: invoice(withNumber.id) }));
    expect(asked.allocationSkipped).toBeNull();
    expect(asked.allocation).toMatchObject({ mode: 'MANUAL' });
  });
});
