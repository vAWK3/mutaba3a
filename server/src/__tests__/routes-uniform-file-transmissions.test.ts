import { describe, expect, it } from 'vitest';
import { FakeTaxAuthority } from '../jurisdictions/il/tax-authority/__tests__/fake-client.js';
import { TokenBox } from '../jurisdictions/il/tax-authority/token-box.js';
import { ADMIN, ORIGIN, issuingHarness, businessOf, json, person, read, type AccountantHarness } from './helpers/accountants.js';

/**
 * MUT-1321: sending the unified files to the Tax Authority, over HTTP, against the scripted fake. A signed link or a
 * token may never appear in an answer or the audit trail.
 */
const box = new TokenBox('route-test-secret-with-at-least-32-characters');
const ISSUER = { legalName: 'Barmajiyat Ltd.', vatId: '777777715', dealerType: 'COMPANY', city: 'Nazareth', address: 'Main St 1', phone: '0501234567' };
const PATH = '/v1/issuing/uniform-file/transmissions';
const RANGE = { from: '2025-01-01', to: '2025-12-31' };

function harness(client = new FakeTaxAuthority()) {
  return { h: issuingHarness({ taxAuthority: { client, box, stateSecret: 'state-secret-for-tests', accountingSoftwareNumber: 987654321 } }), client };
}

async function profile(h: AccountantHarness) {
  const owner = await person(h);
  expect((await h.app.request(`/admin/v1/users/${owner.userId}/features/invoicing`, { method: 'PUT', headers: ADMIN })).status).toBe(200);
  const profileId = await businessOf(h, owner, 'Barmajiyat');
  const on = owner.on(profileId);
  expect((await h.app.request('/v1/issuer', json(ISSUER, on, 'PUT'))).status).toBe(200);
  expect((await h.app.request('/v1/issuing/numbering', json({ alreadyIssuing: false }, on, 'PUT'))).status).toBe(200);
  return { owner, profileId, on };
}

async function connect(h: AccountantHarness, on: Record<string, string>) {
  const started = await read(await h.app.request('/v1/issuing/tax-authority/connect', { method: 'POST', headers: { ...on, origin: ORIGIN } }));
  const state = new URL(started.authorizeUrl).searchParams.get('state')!;
  expect((await h.app.request(`/v1/issuing/tax-authority/callback?code=good-code&state=${encodeURIComponent(state)}`)).status).toBe(302);
}

const send = (h: AccountantHarness, on: Record<string, string>, body: unknown = RANGE) => h.app.request(PATH, json(body, on));

describe('the send (MUT-1321)', () => {
  it('is 404 on a server without the Tax Authority configured', async () => {
    const h = issuingHarness();
    const w = await profile(h);
    expect((await send(h, w.on)).status).toBe(404);
  });

  it('AC6: a profile that is not connected is refused and nothing is called', async () => {
    const { h, client } = harness();
    const w = await profile(h);
    const res = await send(h, w.on);
    expect(res.status).toBe(409);
    expect((await read(res)).error.details.reason).toBe('TAX_AUTHORITY_NOT_CONNECTED');
    expect(client.linkRequests).toHaveLength(0);
  });

  it('AC1: sends the period for the issuer\'s case number, answers 201 Uploaded, and lists it', async () => {
    const { h, client } = harness();
    const w = await profile(h);
    await connect(h, w.on);
    const res = await send(h, w.on);
    expect(res.status).toBe(201);
    const body = await read(res);
    expect(body).toMatchObject({ from: '2025-01-01', to: '2025-12-31', ini: 'Uploaded', bkm: 'Uploaded', description: null });
    expect(client.linkRequests[0]!.request).toMatchObject({ caseNumber: 777777715, startPeriod: '2025-01-01', endPeriod: '2025-12-31' });
    expect(client.uploads).toHaveLength(2);
    const listed = await read(await h.app.request(PATH, { headers: w.on }));
    expect(listed.transmissions.map((t: { id: string }) => t.id)).toEqual([body.id]);
  });

  it('AC4: refresh stores the Tax Authority\'s answer, a failed item as Rejected with its reason', async () => {
    const { h, client } = harness();
    const w = await profile(h);
    await connect(h, w.on);
    const sent = await read(await send(h, w.on));
    const row = (await h.store.issuing.listUniformFileTransmissions(w.profileId, 1))[0]!;
    client.statusAnswers = [{ kind: 'statuses', items: [{ fileUniqueId: row.iniFileUniqueId, status: 'Approved', description: null, errorCode: null, errorMessage: null }, { fileUniqueId: row.bkmFileUniqueId, status: null, description: null, errorCode: 400, errorMessage: 'Permission denied.' }] }];
    const res = await h.app.request(`${PATH}/${sent.id}/refresh`, json({}, w.on));
    expect(res.status).toBe(200);
    expect(await read(res)).toMatchObject({ ini: 'Approved', bkm: 'Rejected', description: 'Permission denied.' });
  });

  it('AC2/AC3: too large, no requirement, no permission and a service that is down each answer their own way, recording nothing', async () => {
    const cases: [Parameters<typeof Object.assign>[1], number, string][] = [
      [{ kind: 'no_requirement' }, 422, 'UNIFORM_FILE_NO_REQUIREMENT'],
      [{ kind: 'no_permission' }, 422, 'UNIFORM_FILE_NO_PERMISSION'],
      [{ kind: 'unauthorized' }, 409, 'TAX_AUTHORITY_RECONNECT'],
      [{ kind: 'unavailable' }, 502, ''],
    ];
    for (const [answer, status, reason] of cases) {
      const { h, client } = harness();
      const w = await profile(h);
      await connect(h, w.on);
      client.linkAnswers = [answer as never];
      const res = await send(h, w.on);
      expect(res.status).toBe(status);
      if (reason) expect((await read(res)).error.details.reason).toBe(reason);
      expect(await h.store.issuing.listUniformFileTransmissions(w.profileId, 10)).toEqual([]);
    }
    const { h, client } = harness();
    const w = await profile(h);
    await connect(h, w.on);
    client.maxBytes = 10;
    const res = await send(h, w.on);
    expect(res.status).toBe(422);
    expect((await read(res)).error.details.reason).toBe('UNIFORM_FILE_TOO_LARGE');
  });

  it('refuses a range the download refuses', async () => {
    const { h } = harness();
    const w = await profile(h);
    await connect(h, w.on);
    for (const body of [{ from: '2025-12-31', to: '2025-01-01' }, { from: '2025-02-31', to: '2025-12-31' }, { from: '2025-01-01', to: '2999-01-01' }]) {
      const res = await send(h, w.on, body);
      expect(res.status).toBe(422);
      expect((await read(res)).error.details.reason).toBe('PERIOD_RANGE');
    }
  });

  it('AC7: no signed link or token in any answer or in the audit trail', async () => {
    const { h, client } = harness();
    const w = await profile(h);
    await connect(h, w.on);
    const sent = await send(h, w.on);
    const everything = JSON.stringify([await sent.clone().text(), await h.store.audit.listByOrganization(w.profileId, 100), await (await h.app.request(PATH, { headers: w.on })).text()]);
    expect(everything).not.toContain('SECRET-SIGNED-LINK');
    for (const token of client.issuedTokens) expect(everything).not.toContain(token);
    expect((await h.store.audit.listByOrganization(w.profileId, 100)).map((e) => e.action)).toContain('uniform_file.sent');
  });
});
