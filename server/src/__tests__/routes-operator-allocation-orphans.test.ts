import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { get, harness, operator, passwordSignIn, person, read, type Harness } from './helpers/operator-harness.js';

/**
 * MUT-1953 (ADR-556): Operator › Allocation orphans. A number the Tax Authority granted that no issued document carries
 * after the grace period. 404 for a non-operator. The list is the record for the accountant: the API has no way to
 * cancel an approved number.
 */
const grant = (h: Harness, over: { requestKey?: string; documentNumber?: number; number?: string; at?: Date } = {}) =>
  h.store.issuing.saveAllocationGrant(
    { organizationId: randomUUID(), requestKey: over.requestKey ?? `key-${randomUUID()}`, invoiceId: 'a'.repeat(40), docType: 'TAX_INVOICE', documentNumber: over.documentNumber ?? 7, number: over.number ?? '123456789' },
    over.at ?? h.clock.now,
  );

describe('Operator › Allocation orphans (MUT-1953)', () => {
  it('is 404 for a person who is not an operator', async () => {
    const h = harness();
    const p = await person(h);
    const token = await passwordSignIn(h, p.email, p.password);
    expect((await get(h, '/v1/operator/allocation-orphans', token)).status).toBe(404);
  });

  it('lists a grant no document carries once the grace is over, oldest first, and not a fresh one', async () => {
    const h = harness();
    const op = await operator(h);
    const old = await grant(h, { number: '111111111', at: new Date(h.clock.now.getTime() - 3 * 3_600_000) });
    const older = await grant(h, { number: '222222222', at: new Date(h.clock.now.getTime() - 5 * 3_600_000) });
    await grant(h, { number: '333333333', at: new Date(h.clock.now.getTime() - 60_000) });
    const body = await read(await get(h, '/v1/operator/allocation-orphans', op.token));
    expect(body.items.map((r: { number: string }) => r.number)).toEqual(['222222222', '111111111']);
    expect(body.items[0]).toMatchObject({ id: older.id, organizationId: older.organizationId, requestKey: older.requestKey, docType: 'TAX_INVOICE', documentNumber: 7, grantedAt: older.createdAt.toISOString(), cancellable: false });
    expect(old.id).toBe(body.items[1].id);
  });
});
