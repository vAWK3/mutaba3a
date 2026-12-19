import { describe, expect, it } from 'vitest';
import { MemoryLedgerStore } from '../../../../server/src/repositories/memory.js';
import { createLocalApp } from '../createLocalApp.js';
import { mintLocalSession } from '../mintLocalSession.js';

/**
 * MUT-1956 (ADR-558, S1): signed out, the same route writes a chosen client to a Received recorded with no client
 * (`PUT /v1/payments/{id}/client`, the issue form's «Update the income too»). Invoicing itself is off signed out, so the
 * customer step never shows there; the route still behaves the same over the browser's store.
 */
async function signedOut() {
  const store = new MemoryLedgerStore();
  const now = () => new Date('2026-12-19T09:00:00.000Z');
  const { token } = await mintLocalSession(store, now, 'ar');
  const app = createLocalApp({ store, now });
  let key = 0;
  const call = (path: string, init: { method?: string; body?: unknown; headers?: Record<string, string> } = {}) =>
    app.fetch(
      new Request(`http://local${path}`, {
        method: init.method ?? 'GET',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json', ...(init.method === 'POST' ? { 'Idempotency-Key': `customer-first-${++key}` } : {}), ...init.headers },
        ...(init.body === undefined ? {} : { body: JSON.stringify(init.body) }),
      }),
    );
  const me = (await (await call('/v1/me')).json()) as { profiles: Array<{ id: string; type: string | null }> };
  const at = { 'X-Mutaba3a-Profile': me.profiles[0]!.id };
  return { call, at };
}

describe('MUT-1956 signed out (local mode)', () => {
  it('links the chosen client to a Received recorded with no client, once', async () => {
    const { call, at } = await signedOut();
    const rami = (await (await call('/v1/customers', { method: 'POST', body: { name: 'Rami' }, headers: at })).json()) as { id: string };
    const created = await call('/v1/income', { method: 'POST', body: { kind: 'received', amount: '2000.00', currency: 'ILS', occurredOn: '2026-12-18' }, headers: at });
    expect(created.status).toBe(201);
    const saved = (await created.json()) as { id: string; version: number; customerId: string | null };
    expect(saved.customerId).toBeNull();

    const linked = await call(`/v1/payments/${saved.id}/client`, { method: 'PUT', body: { customerId: rami.id }, headers: { ...at, 'If-Match': String(saved.version) } });
    expect(linked.status).toBe(200);
    const after = (await linked.json()) as { customerId: string; version: number };
    expect(after.customerId).toBe(rami.id);

    const again = await call(`/v1/payments/${saved.id}/client`, { method: 'PUT', body: { customerId: rami.id }, headers: { ...at, 'If-Match': String(after.version) } });
    expect(again.status).toBe(409);
  });
});
