import { describe, expect, it } from 'vitest';
import { actsThroughMalafat } from '../auth/delegation.js';
import { sessionAccessFor } from '../auth/writability.js';
import { LAW_FIRM_PRESET } from '../expenses/presets.js';
import { matrixWorld } from './helpers/malafat-matrix.js';
import { read } from './helpers/oauth-agent.js';

/** MUT-2672, MUT-2785: what stays Malafat's because the firm is connected, whoever owns its money. */
const via = { clientId: 'c', grantId: 'g', tenantId: 't', organizationId: 'o', scopes: ['read', 'write'] };

describe('a firm whose money MTB3A owns is still a firm connected to Malafat', () => {
  it('starts with the law-office expense categories, the switch on (MUT-2672)', async () => {
    const w = await matrixWorld({ door: 'portal', role: 'Partner', on: true });
    const { items } = await read(await w.get('/v1/expense-categories'));
    expect(items).toHaveLength(LAW_FIRM_PRESET.length);
  });

  it('answers Malafat’s key with the firm’s expenses, and refuses it once disconnected (MUT-2672)', async () => {
    const w = await matrixWorld({ door: 'key', role: 'Partner', on: true });
    await w.must(await w.expense(w.partnerHeaders), 201);
    expect((await read(await w.get('/v1/expenses'))).items).toHaveLength(1);
    const integration = await w.h.store.integrations.findByOrganizationAndProvider(w.firm.organizationId, 'MALAFAT');
    await w.h.store.integrations.disconnect(integration!.id, w.h.now());
    expect((await w.get('/v1/expenses')).status).toBe(403);
  });

  it('lets only a Partner, only through Malafat, write agreements, whoever owns the money (MUT-2785)', () => {
    for (const writer of ['MALAFAT', null] as const) {
      expect(sessionAccessFor('agreements', writer, null, 'OWNER', true)).toBe('read-write');
      expect(sessionAccessFor('agreements', writer, null, 'BOOKKEEPER', true)).toBe('read');
      expect(sessionAccessFor('agreements', writer, null, 'SUBMITTER', true)).toBe('read');
      expect(sessionAccessFor('agreements', writer, null, 'OWNER', false)).toBe('read');
    }
  });

  it('never counts another partner app, or a profile Malafat is not connected to (MUT-2785)', () => {
    expect(actsThroughMalafat(via, true)).toBe(true);
    expect(actsThroughMalafat({ ...via, provider: 'MALAFAT' }, true)).toBe(true);
    expect(actsThroughMalafat({ ...via, provider: 'MTHOOL' }, true)).toBe(false);
    expect(actsThroughMalafat(via, false)).toBe(false);
    expect(actsThroughMalafat(null, true)).toBe(false);
  });
});
