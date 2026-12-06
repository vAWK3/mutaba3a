import { describe, expect, it } from 'vitest';
import { MemoryLedgerStore } from '../../../../repositories/memory.js';
import { connectionFrom } from '../service.js';
import { refreshTransmission, transmitUniformFile, type TransmitInput } from '../transmit.js';
import { TokenBox } from '../token-box.js';
import { FakeTaxAuthority } from './fake-client.js';

/** MUT-1321: sending a period's INI and BKM; the criteria of the brief (AC1–AC7) against the fake Tax Authority. */
const box = new TokenBox('a-test-secret-with-at-least-32-characters');
const NOW = new Date('2026-12-06T10:00:00Z');

async function setup(connect = true) {
  const client = new FakeTaxAuthority();
  const store = new MemoryLedgerStore();
  if (connect) {
    const tokens = await client.exchangeCode('good-code');
    await store.issuing.putTaxConnection(connectionFrom({ box, client }, tokens, { organizationId: 'p1', connectedByUserId: 'u1', connectedAt: NOW, refreshExpiresAt: null }, NOW));
  }
  return { client, store, deps: { store, client, box, stateSecret: 's', accountingSoftwareNumber: 987654321 } };
}
const input = (over: Partial<TransmitInput> = {}): TransmitInput => ({
  organizationId: 'p1', userId: 'u1', caseNumber: 199999996, range: { from: '2025-01-01', to: '2025-12-31' },
  ini: new Uint8Array(500), bkm: new Uint8Array(900), now: NOW, id: '00000000-0000-4000-8000-000000000001', ...over,
});

describe('transmitUniformFile', () => {
  it('AC1: gets links for the case and period, uploads INI then BKM, and records the send as Uploaded', async () => {
    const { deps, client, store } = await setup();
    const out = await transmitUniformFile(deps, input());
    expect(out.kind).toBe('sent');
    expect(client.linkRequests[0]!.request).toEqual({ caseNumber: 199999996, startPeriod: '2025-01-01', endPeriod: '2025-12-31' });
    expect(client.uploads.map((u) => [u.link.fileName.split('_')[0], u.size])).toEqual([['INI', 500], ['BKM', 900]]);
    const [row] = await store.issuing.listUniformFileTransmissions('p1', 10);
    expect(row).toMatchObject({ rangeFrom: '2025-01-01', rangeTo: '2025-12-31', iniStatus: 'Uploaded', bkmStatus: 'Uploaded', createdByUserId: 'u1' });
  });

  it('sends the representative\'s number only when an accountant acts for the business', async () => {
    const { deps, client } = await setup();
    await transmitUniformFile(deps, input({ representatorCompanyId: 19996 }));
    expect(client.linkRequests[0]!.request.representatorCompanyId).toBe(19996);
  });

  it('AC2: a file over the signed range is refused, and nothing is recorded', async () => {
    const { deps, client, store } = await setup();
    const out = await transmitUniformFile(deps, input({ bkm: new Uint8Array(client.maxBytes + 1) }));
    expect(out.kind).toBe('too_large');
    expect(await store.issuing.listUniformFileTransmissions('p1', 10)).toEqual([]);
  });

  it('AC3: no requirement and no permission each have their own outcome', async () => {
    for (const [answer, kind] of [[{ kind: 'no_requirement' }, 'no_requirement'], [{ kind: 'no_permission' }, 'no_permission'], [{ kind: 'unauthorized' }, 'unauthorized'], [{ kind: 'unavailable' }, 'unavailable'], [{ kind: 'refused', message: 'x' }, 'refused']] as const) {
      const { deps, client, store } = await setup();
      client.linkAnswers = [answer];
      expect((await transmitUniformFile(deps, input())).kind).toBe(kind);
      expect(client.uploads).toHaveLength(0);
      expect(await store.issuing.listUniformFileTransmissions('p1', 10)).toEqual([]);
    }
  });

  it('a failed upload records nothing and says failed', async () => {
    const { deps, client, store } = await setup();
    client.uploadAnswers = [{ kind: 'done' }, { kind: 'failed', status: 500 }];
    expect((await transmitUniformFile(deps, input())).kind).toBe('failed');
    expect(await store.issuing.listUniformFileTransmissions('p1', 10)).toEqual([]);
  });

  it('AC6: a profile that isn\'t connected makes no call to the Tax Authority', async () => {
    const { deps, client } = await setup(false);
    expect((await transmitUniformFile(deps, input())).kind).toBe('not_connected');
    expect(client.linkRequests).toHaveLength(0);
  });

  it('an expired connection asks to reconnect, still with no call', async () => {
    const { deps, client } = await setup();
    const late = new Date('2027-03-01T00:00:00Z');
    expect((await transmitUniformFile(deps, input({ now: late }))).kind).toBe('unauthorized');
    expect(client.linkRequests).toHaveLength(0);
  });

  it('AC7: nothing the caller gets back or the store keeps holds a signed link or a token', async () => {
    const { deps, store, client } = await setup();
    const out = await transmitUniformFile(deps, input());
    const kept = JSON.stringify([out, await store.issuing.listUniformFileTransmissions('p1', 10)]);
    expect(kept).not.toContain('SECRET-SIGNED-LINK');
    for (const token of client.issuedTokens) expect(kept).not.toContain(token);
  });
});

describe('refreshTransmission', () => {
  async function sent() {
    const s = await setup();
    await transmitUniformFile(s.deps, input());
    const row = (await s.store.issuing.listUniformFileTransmissions('p1', 1))[0]!;
    return { ...s, row };
  }

  it('reads both files\' status and stores it', async () => {
    const { deps, client, row, store } = await sent();
    client.statusAnswers = [{ kind: 'statuses', items: [{ fileUniqueId: row.iniFileUniqueId, status: 'Approved', description: null, errorCode: null, errorMessage: null }, { fileUniqueId: row.bkmFileUniqueId, status: 'Approved', description: null, errorCode: null, errorMessage: null }] }];
    const out = await refreshTransmission(deps, row, NOW);
    expect(out).toMatchObject({ kind: 'status', record: { iniStatus: 'Approved', bkmStatus: 'Approved', description: null } });
    expect(await store.issuing.getUniformFileTransmission('p1', row.id)).toMatchObject({ iniStatus: 'Approved' });
  });

  it('AC4: one failed item shows its own reason, never a success', async () => {
    const { deps, client, row } = await sent();
    client.statusAnswers = [{ kind: 'statuses', items: [{ fileUniqueId: row.iniFileUniqueId, status: 'Approved', description: null, errorCode: null, errorMessage: null }, { fileUniqueId: row.bkmFileUniqueId, status: null, description: null, errorCode: 400, errorMessage: 'Permission denied.' }] }];
    const out = await refreshTransmission(deps, row, NOW);
    expect(out).toMatchObject({ kind: 'status', record: { iniStatus: 'Approved', bkmStatus: 'Rejected', description: 'Permission denied.' } });
  });

  it('keeps the Tax Authority\'s reason for a rejected file', async () => {
    const { deps, client, row } = await sent();
    client.statusAnswers = [{ kind: 'statuses', items: [{ fileUniqueId: row.iniFileUniqueId, status: 'Rejected', description: 'Bad record A100', errorCode: null, errorMessage: null }, { fileUniqueId: row.bkmFileUniqueId, status: 'Uploaded', description: null, errorCode: null, errorMessage: null }] }];
    expect(await refreshTransmission(deps, row, NOW)).toMatchObject({ record: { iniStatus: 'Rejected', bkmStatus: 'Uploaded', description: 'Bad record A100' } });
  });

  it('leaves the stored status when the service is down', async () => {
    const { deps, client, row } = await sent();
    client.statusAnswers = [{ kind: 'unavailable' }];
    expect(await refreshTransmission(deps, row, NOW)).toEqual({ kind: 'unavailable', record: row });
  });
});
