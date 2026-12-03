import { describe, expect, it } from 'vitest';
import { STORE_ACCESS } from '../auth/store-guard.js';
import { accountantScopes, ACCOUNTANT_DOMAINS } from '../auth/writability.js';
import { inviteAccountant, person, read } from './helpers/accountants.js';
import { addEmployee, apiKeyOn, call, clientBase, coOwnerOf, IL_ID_1, memberAs, ownerBase, payrollHarness, payrollSetup, uploadItem, type PayrollHarness } from './helpers/payroll.js';

/**
 * MUT-992 AC1 (ADR-395): who reaches payroll, through both doors, pinned. Every row is asked of every route family:
 * the list, one employee, a write (add) and a file read. Owner and co-owner through the owner's door; an ACTIVE
 * accountant through the client door; everyone else is refused, the same way whichever route they try.
 */

type Who = 'owner' | 'coOwner' | 'bookkeeper' | 'submitter' | 'accountantActive' | 'accountantRevoked' | 'accountantLeft' | 'pendingInvite' | 'stranger' | 'apiKey';

async function world(h: PayrollHarness) {
  const { owner, profileId, accountant } = await payrollSetup(h);
  const employee = await addEmployee(h, owner.auth, ownerBase(profileId), { idNumber: IL_ID_1 });
  const uploaded = await uploadItem(h, owner.auth, ownerBase(profileId), employee.id, 'il.form101');
  expect(uploaded.res.status).toBe(200);

  const coOwner = await coOwnerOf(h, profileId);
  const bookkeeper = await memberAs(h, profileId, 'BOOKKEEPER');
  const submitter = await memberAs(h, profileId, 'SUBMITTER');
  const revoked = await payrollSetupAccountant(h, owner, profileId, 'revoke');
  const left = await payrollSetupAccountant(h, owner, profileId, 'leave');
  const pending = await person(h, { displayName: 'Pending Accountant' });
  expect((await inviteAccountant(h, owner, profileId, pending.email)).status).toBe(201);
  const stranger = await person(h, { displayName: 'Stranger' });
  const apiKey = await apiKeyOn(h);

  const headers: Record<Who, Record<string, string>> = {
    owner: owner.auth,
    coOwner: coOwner.auth,
    bookkeeper: bookkeeper.auth,
    submitter: submitter.auth,
    accountantActive: accountant.auth,
    accountantRevoked: revoked.auth,
    accountantLeft: left.auth,
    pendingInvite: pending.auth,
    stranger: stranger.auth,
    apiKey,
  };
  return { profileId, employeeId: employee.id as string, headers };
}

/** Another accountant shared on the profile, then revoked by the owner or leaving by themselves. */
async function payrollSetupAccountant(h: PayrollHarness, owner: Awaited<ReturnType<typeof payrollSetup>>['owner'], profileId: string, end: 'revoke' | 'leave') {
  const { shared } = await import('./helpers/accountants.js');
  const acc = await shared(h, owner, profileId, await person(h, { displayName: `Accountant ${end}` }));
  if (end === 'leave') {
    expect((await h.app.request(`/v1/clients/${profileId}`, { method: 'DELETE', headers: acc.auth })).status).toBe(204);
  } else {
    const list = await read(await h.app.request(`/v1/profiles/${profileId}/accountants`, { headers: owner.auth }));
    const grant = list.items.find((g: { email: string; status: string }) => g.email === acc.email && g.status === 'active');
    expect((await h.app.request(`/v1/profiles/${profileId}/accountants/${grant.id}`, { method: 'DELETE', headers: owner.auth })).status).toBe(204);
  }
  return acc;
}

/** What each door answers, per person: the status every probe returns. */
const OWNER_DOOR: Record<Who, number> = {
  owner: 200,
  coOwner: 200,
  bookkeeper: 403,
  submitter: 403,
  accountantActive: 404,
  accountantRevoked: 404,
  accountantLeft: 404,
  pendingInvite: 404,
  stranger: 404,
  apiKey: 403,
};
const CLIENT_DOOR: Record<Who, number> = {
  owner: 404,
  coOwner: 404,
  bookkeeper: 404,
  submitter: 404,
  accountantActive: 200,
  accountantRevoked: 404,
  accountantLeft: 404,
  pendingInvite: 404,
  stranger: 404,
  apiKey: 403,
};

describe('payroll access matrix (ADR-395)', () => {
  it('every person, through both doors, on the list, one employee, a file and a write', async () => {
    const h = payrollHarness();
    const { profileId, employeeId, headers } = await world(h);
    h.setNow(new Date(h.now().getTime() + 60_000));
    const { markAllClean } = await import('../attachments/__tests__/scan-support.js');
    await markAllClean(h.store);

    for (const [door, base, expected] of [
      ['owner', ownerBase(profileId), OWNER_DOOR],
      ['accountant', clientBase(profileId), CLIENT_DOOR],
    ] as const) {
      for (const who of Object.keys(expected) as Who[]) {
        const want = expected[who];
        const probes = [
          await call(h, 'GET', `${base}/employees`, headers[who]),
          await call(h, 'GET', `${base}/employees/${employeeId}`, headers[who]),
          await call(h, 'GET', `${base}/employees/${employeeId}/items/il.form101/download`, headers[who]),
        ];
        for (const res of probes) expect(`${door} ${who} ${res.status}`).toBe(`${door} ${who} ${want}`);
        const write = await call(h, 'PATCH', `${base}/employees/${employeeId}`, headers[who], { position: `Set by ${who}` });
        expect(`${door} ${who} write ${write.status}`).toBe(`${door} ${who} write ${want}`);
      }
    }
    // Only the two who may write did.
    const writes = (await h.store.payroll.getEmployee(profileId, employeeId))!;
    expect(['Set by coOwner', 'Set by accountantActive']).toContain(writes.position);
  });

  it('a bookkeeper or submitter is told NOT_OWNER; an API key is refused as a credential', async () => {
    const h = payrollHarness();
    const { profileId, headers } = await world(h);
    const bookkeeper = await read(await call(h, 'GET', `${ownerBase(profileId)}/employees`, headers.bookkeeper));
    expect(bookkeeper.error).toMatchObject({ code: 'READ_ONLY_PROFILE', details: { reason: 'NOT_OWNER' } });
    const key = await read(await call(h, 'GET', `${ownerBase(profileId)}/employees`, headers.apiKey));
    expect(key.error.code).toBe('PRINCIPAL_NOT_ACCEPTED');
  });

  it('an accountant on a profile route never reaches payroll: no payroll scope, and the store refuses it below the routes', () => {
    expect(ACCOUNTANT_DOMAINS.has('payroll' as never)).toBe(false);
    expect(accountantScopes().some((s) => s.startsWith('payroll'))).toBe(false);
    // MUT-993: the token lookup is the public routes' own, beneath the guard: refused under every guard ('operator').
    // MUT-1147: the retention sweep's four are a job beneath the guard, refused under every guard too.
    const OPERATOR = new Set(['findUploadLinkByDigest', 'listPurgeable', 'claimForPurge', 'listFileKeys', 'purgeEmployee']);
    for (const [method, access] of Object.entries(STORE_ACCESS.payroll)) expect(`${method}:${String(access)}`).toBe(`${method}:${OPERATOR.has(method) ? 'operator' : 'sessionOnly'}`);
  });

  it('a personal profile is 404 through both doors, even to its owner', async () => {
    const h = payrollHarness();
    const { owner } = await payrollSetup(h);
    expect((await call(h, 'GET', `${ownerBase(owner.personalId)}/employees`, owner.auth)).status).toBe(404);
    expect((await call(h, 'POST', `${ownerBase(owner.personalId)}/employees`, owner.auth, { firstName: 'A', lastName: 'B', startOn: '2026-11-01' })).status).toBe(404);
    expect((await call(h, 'GET', `${clientBase(owner.personalId)}/employees`, owner.auth)).status).toBe(404);
  });

  it('a grant that ends loses payroll on the very next request', async () => {
    const h = payrollHarness();
    const { owner, profileId, accountant } = await payrollSetup(h);
    expect((await call(h, 'GET', `${clientBase(profileId)}/employees`, accountant.auth)).status).toBe(200);
    const list = await read(await h.app.request(`/v1/profiles/${profileId}/accountants`, { headers: owner.auth }));
    expect((await h.app.request(`/v1/profiles/${profileId}/accountants/${list.items[0].id}`, { method: 'DELETE', headers: owner.auth })).status).toBe(204);
    expect((await call(h, 'GET', `${clientBase(profileId)}/employees`, accountant.auth)).status).toBe(404);
  });
});
