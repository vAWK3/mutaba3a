import { describe, expect, it } from 'vitest';
import { reconcileAll } from '../reconcile.js';
import { CreateOrganizationRequestSchema } from '../../schemas.js';
import type { LedgerStore } from '../../repositories/ports.js';

const org = (id: string, timezone: string) => ({ id, slug: id, timezone });
const storeOf = (organizations: ReturnType<typeof org>[]) => ({ organizations: { list: async () => organizations } }) as unknown as LedgerStore;

describe('reconcileAll (MUT-813)', () => {
  it('goes on past an organization with a bad timezone and reports its failure', async () => {
    const lines = await reconcileAll(storeOf([org('a', 'Asia/Jerusalem'), org('b', 'Mars/Olympus'), org('c', 'Pacific/Honolulu')]), new Date('2026-11-01T06:00:00Z'), { dry: true });
    expect(lines.map((l) => [l.organizationId, l.today, l.error !== undefined])).toEqual([
      ['a', '2026-11-01', false],
      ['b', '', true],
      ['c', '2026-10-31', false],
    ]);
  });
});

describe('CreateOrganizationRequest timezone (MUT-813)', () => {
  const base = { name: 'Firm', defaultCurrency: 'ILS' };
  it('accepts an IANA zone and refuses anything else', () => {
    expect(CreateOrganizationRequestSchema.safeParse({ ...base, timezone: 'Asia/Jerusalem' }).success).toBe(true);
    expect(CreateOrganizationRequestSchema.safeParse({ ...base, timezone: 'Mars/Olympus' }).success).toBe(false);
  });
});
