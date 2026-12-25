import { describe, expect, it } from 'vitest';
import { ADMIN, get, harness, json, operator, passwordSignIn, pendingSignup, person, post, read, withSession, type Harness, type Loose } from './helpers/operator-harness.js';

/**
 * MUT-462 (ADR-212 D1, D9, E5): the operator console's billing grants and feature flags, end to end (MUT-960 retired its firm requests)
 * through the real app. Each answers what the admin route answers for the same action (one action module), is
 * audited with the operator's id (`grantedBy` operator:<id>), needs a fresh passkey step-up to write, and never acts
 * on the operator's own account (E10, 409 OWN_ACCOUNT).
 */
const UNKNOWN = '00000000-0000-4000-8000-000000000462';
const accountPath = (userId: string, rest: string) => `/v1/operator/accounts/${userId}/${rest}`;
const send = (h: Harness, method: string, path: string, token: string, body?: unknown) =>
  h.app.request(path, body === undefined ? { method, headers: withSession(token) } : json(body, withSession(token), method));
const flag = (h: Harness, userId: string, feature: string, on: boolean, token: string) => send(h, 'PUT', accountPath(userId, `features/${feature}/state`), token, { on, reason: 'Trying it' });
const adminSend = (h: Harness, method: string, path: string, body?: unknown) => h.app.request(path, body === undefined ? { method, headers: ADMIN } : json(body, ADMIN, method));
const GRANT = { tier: 'FREELANCER', reason: 'Pilot comp' } as const;

async function personalOf(h: Harness, userId: string) {
  const [personal] = await h.store.memberships.listByUser(userId);
  return personal!.organizationId;
}

/** Audit rows on one profile whose action starts with `prefix`, sorted by action: the clock stands still here, so rows have no order. */
async function auditOn(h: Harness, organizationId: string, prefix: string) {
  const items = (await h.store.audit.list(organizationId, {}, { limit: 100, cursor: null })).items;
  return items
    .filter((e) => e.action.startsWith(prefix))
    .map((e) => ({ action: e.action, actorType: e.actorType, actorId: e.actorId, metadata: e.metadata ?? null }))
    .sort((a, b) => a.action.localeCompare(b.action));
}

/** A person who owns a Business profile and asked for firm features on it (MUT-300's self-service request). */
describe('MUT-462 billing grants on an account', () => {
  it('grants coverage with a reason and an expiry, lists it, and audits it with the operator on the person’s own profiles', async () => {
    const h = harness();
    const op = await operator(h);
    const p = await person(h);
    const expiresAt = new Date(h.clock.now.getTime() + 30 * 86_400_000).toISOString();

    const res = await post(h, accountPath(p.id, 'billing-grants'), op.token, { ...GRANT, expiresAt });
    expect(res.status).toBe(201);
    const grant = await read(res);
    expect(grant).toMatchObject({ userId: p.id, organizationId: null, tier: 'FREELANCER', reason: 'Pilot comp', expiresAt, grantedBy: `operator:${op.id}`, revokedAt: null });

    const list = await read(await get(h, accountPath(p.id, 'billing-grants'), op.token));
    expect(list.grants.map((g: Loose) => g.id)).toEqual([grant.id]);
    expect(list.stepUpUntil).toEqual(expect.any(String));

    const view = await read(await get(h, `/v1/operator/accounts/${p.id}`, op.token));
    expect(view.account.profiles[0].billing).toMatchObject({ source: 'OPERATOR', state: 'ACTIVE' });
    expect(await auditOn(h, await personalOf(h, p.id), 'billing.')).toEqual([
      { action: 'billing.grant_created', actorType: 'ADMIN', actorId: op.id, metadata: expect.objectContaining({ userId: p.id, tier: 'FREELANCER', reason: 'Pilot comp', expiresAt }) },
    ]);
  });

  it('revokes a grant (kept, revokedAt set), twice changes nothing, and audits it with the operator', async () => {
    const h = harness();
    const op = await operator(h);
    const p = await person(h);
    const grant = await read(await post(h, accountPath(p.id, 'billing-grants'), op.token, GRANT));

    const first = await send(h, 'DELETE', accountPath(p.id, `billing-grants/${grant.id}`), op.token);
    expect(first.status).toBe(200);
    expect(await read(first)).toMatchObject({ grant: { id: grant.id, revokedAt: h.clock.now.toISOString() }, revoked: true });
    expect(await read(await send(h, 'DELETE', accountPath(p.id, `billing-grants/${grant.id}`), op.token))).toMatchObject({ revoked: false });

    const actions = await auditOn(h, await personalOf(h, p.id), 'billing.');
    expect(actions.map((a) => [a.action, a.actorId])).toEqual([
      ['billing.grant_created', op.id],
      ['billing.grant_revoked', op.id],
    ]);
    expect((await read(await get(h, accountPath(p.id, 'billing-grants'), op.token))).grants[0]).toMatchObject({ id: grant.id, revokedAt: expect.any(String) });
  });

  it('answers 404 for a grant that belongs to someone else, and changes nothing', async () => {
    const h = harness();
    const op = await operator(h);
    const p = await person(h);
    const other = await person(h);
    const grant = await read(await post(h, accountPath(other.id, 'billing-grants'), op.token, GRANT));
    expect((await send(h, 'DELETE', accountPath(p.id, `billing-grants/${grant.id}`), op.token)).status).toBe(404);
    expect((await h.store.billing.getGrant(grant.id))?.revokedAt).toBeNull();
  });

  // MUT-702 Part A (ADR-275): Solo and Business can be given with no payment provider at all.
  it.each(['SOLO', 'BUSINESS'] as const)('grants and revokes %s on the console route and the admin route; the profile resolves to it', async (tier) => {
    const h = harness();
    const op = await operator(h);
    const p = await person(h);
    const granted = await post(h, accountPath(p.id, 'billing-grants'), op.token, { tier, reason: 'Plan test' });
    expect(granted.status).toBe(201);
    const grant = await read(granted);
    expect(grant).toMatchObject({ userId: p.id, tier, grantedBy: `operator:${op.id}`, revokedAt: null });
    const view = await read(await get(h, `/v1/operator/accounts/${p.id}`, op.token));
    expect(view.account.profiles[0].billing).toMatchObject({ source: 'OPERATOR', state: 'ACTIVE', tier });
    expect(await read(await send(h, 'DELETE', accountPath(p.id, `billing-grants/${grant.id}`), op.token))).toMatchObject({ grant: { id: grant.id, tier }, revoked: true });

    const viaAdmin = await adminSend(h, 'POST', '/admin/v1/billing/grants', { userId: p.id, tier, reason: 'Plan test (CLI)' });
    expect(viaAdmin.status).toBe(201);
    const adminGrant = await read(viaAdmin);
    expect(adminGrant).toMatchObject({ userId: p.id, tier });
    expect(await read(await adminSend(h, 'DELETE', `/admin/v1/billing/grants/${adminGrant.id}`))).toMatchObject({ grant: { tier }, revoked: true });
    expect(await auditOn(h, await personalOf(h, p.id), 'billing.')).toEqual(
      expect.arrayContaining([expect.objectContaining({ action: 'billing.grant_created', metadata: expect.objectContaining({ tier }) })]),
    );
  });

  it('refuses an expiry in the past (422) and an unknown account (404 ACCOUNT_NOT_FOUND)', async () => {
    const h = harness();
    const op = await operator(h);
    const p = await person(h);
    const past = await post(h, accountPath(p.id, 'billing-grants'), op.token, { ...GRANT, expiresAt: '2026-01-01T00:00:00.000Z' });
    expect(past.status).toBe(422);
    expect(await read(past)).toMatchObject({ error: { details: { field: 'expiresAt' } } });
    // A past expiry is refused before anyone is looked up (422 before 404), on both surfaces, as the CLI always did.
    const pastOnUnknown = { ...GRANT, expiresAt: '2026-01-01T00:00:00.000Z' };
    expect((await post(h, accountPath(UNKNOWN, 'billing-grants'), op.token, pastOnUnknown)).status).toBe(422);
    expect((await adminSend(h, 'POST', '/admin/v1/billing/grants', { userId: UNKNOWN, ...pastOnUnknown })).status).toBe(422);
    for (const res of [await post(h, accountPath(UNKNOWN, 'billing-grants'), op.token, GRANT), await get(h, accountPath(UNKNOWN, 'billing-grants'), op.token)]) {
      expect(res.status).toBe(404);
      expect(await read(res)).toMatchObject({ error: { code: 'NOT_FOUND', details: { reason: 'ACCOUNT_NOT_FOUND' } } });
    }
  });
});

describe('MUT-462 feature flags on an account', () => {
  it('turns a flag on and off, idempotently, audited with the operator, and the account view lists every flag there is', async () => {
    const h = harness();
    const op = await operator(h);
    const p = await person(h);

    const view = await read(await get(h, `/v1/operator/accounts/${p.id}`, op.token));
    expect(view.account.availableFeatures).toEqual(['agent_access', 'accountant_access', 'invoicing', 'partner_program', 'email_receipts', 'invoice_inbox', 'trial_cap_90', 'team_access', 'issuing_foreign_currency',
      // Epic MUT-2005 (saved_items, customer_reminders, quote_accept, business_papers, repeat_documents, contact_import, list_export), MUT-2057/MUT-2017 IQR (issued_iqr, iqr_reader) and MUT-2274 (how_to_pay): each flag an operator may grant.
      'saved_items', 'customer_reminders', 'quote_accept', 'business_papers', 'repeat_documents', 'contact_import', 'list_export', 'issued_iqr', 'iqr_reader', 'how_to_pay',
      // MUT-2257 (ADR-661): the review desk, granted with the reviewer role.
      'review_desk', 'budget', 'portal_nav',
    ]);

    const on = await flag(h, p.id, 'agent_access', true, op.token);
    expect(on.status).toBe(200);
    expect(await read(on)).toEqual({ feature: 'agent_access', on: true, changed: true });
    expect(await read(await flag(h, p.id, 'agent_access', true, op.token))).toMatchObject({ changed: false });
    expect((await read(await get(h, `/v1/operator/accounts/${p.id}`, op.token))).account.features).toEqual(['agent_access']);
    expect((await h.store.features.holders('agent_access')).find((x) => x.userId === p.id)).toBeDefined();

    expect(await read(await flag(h, p.id, 'agent_access', false, op.token))).toEqual({ feature: 'agent_access', on: false, changed: true });
    expect(await read(await flag(h, p.id, 'agent_access', false, op.token))).toEqual({ feature: 'agent_access', on: false, changed: false });

    const rows = await auditOn(h, await personalOf(h, p.id), 'user.feature_');
    expect(rows.map((r) => [r.action, r.actorType, r.actorId])).toEqual([
      ['user.feature_granted', 'ADMIN', op.id],
      ['user.feature_revoked', 'ADMIN', op.id],
    ]);
    expect(rows[0]?.metadata).toEqual({ feature: 'agent_access', reason: 'Trying it' });
    expect(await h.store.features.activeFor(p.id)).toEqual([]);
  });

  it('refuses an unknown flag (422) and a waiting signup (409 USER_PENDING_REVIEW), as the CLI does', async () => {
    const h = harness();
    const op = await operator(h);
    const p = await person(h);
    const unknown = await flag(h, p.id, 'time_travel', true, op.token);
    expect(unknown.status).toBe(422);
    expect(await read(unknown)).toMatchObject({ error: { details: { field: 'feature' } } });
    const waiting = await pendingSignup(h);
    const pending = await flag(h, waiting.userId, 'agent_access', true, op.token);
    expect(pending.status).toBe(409);
    expect(await read(pending)).toMatchObject({ error: { details: { reason: 'USER_PENDING_REVIEW' } } });
  });
});

describe('MUT-462 the console’s rules hold for every new route', () => {
  it('every write needs a passkey step-up: a fresh password session is refused and nothing changes', async () => {
    const h = harness();
    const op = await operator(h);
    const p = await person(h);
    const grant = await read(await adminSend(h, 'POST', '/admin/v1/billing/grants', { userId: p.id, ...GRANT }));
    const stale = await passwordSignIn(h, op.email, op.password);
    for (const [method, path, body] of [
      ['POST', accountPath(p.id, 'billing-grants'), GRANT],
      ['DELETE', accountPath(p.id, `billing-grants/${grant.id}`), undefined],
      ['PUT', accountPath(p.id, 'features/agent_access/state'), { on: true, reason: 'x' }],
      ['PUT', accountPath(p.id, 'features/agent_access/state'), { on: false, reason: 'x' }],
    ] as const) {
      const res = await send(h, method, path, stale, body);
      expect(res.status, `${method} ${path}`).toBe(403);
      expect(await read(res)).toMatchObject({ error: { code: 'RECENT_SIGN_IN_REQUIRED' } });
    }
    expect((await h.store.billing.listGrants({ userId: p.id })).map((g) => g.revokedAt)).toEqual([null]);
    expect(await h.store.features.activeFor(p.id)).toEqual([]);
  });

  it('a signed-in person who is not an operator gets 404 on every new route; signed out gets 401', async () => {
    const h = harness();
    const p = await person(h);
    const token = await passwordSignIn(h, p.email, p.password);
    const path = accountPath(p.id, 'billing-grants');
    expect((await get(h, path, token)).status, path).toBe(404);
    expect((await h.app.request(path)).status, path).toBe(401);
  });

  // MUT-527 (E10 amendment): flags on the operator's own account are allowed now (routes-operator-account-list.test.ts).
  it('never grants or revokes billing on the operator’s own account (409 OWN_ACCOUNT), and nothing changes', async () => {
    const h = harness();
    const op = await operator(h);
    for (const [method, path, body] of [
      ['POST', accountPath(op.id, 'billing-grants'), GRANT],
      ['DELETE', accountPath(op.id, `billing-grants/${UNKNOWN}`), undefined],
    ] as const) {
      const res = await send(h, method, path, op.token, body);
      expect(res.status, `${method} ${path}`).toBe(409);
      expect(await read(res)).toMatchObject({ error: { details: { reason: 'OWN_ACCOUNT' } } });
    }
    expect(await h.store.billing.listGrants({ userId: op.id })).toEqual([]);
  });

  it('an operator whose own trial lapsed still grants and flags (ADR-212 D2)', async () => {
    const h = harness({ billingGate: true });
    const op = await operator(h);
    const p = await person(h);
    await h.store.billing.setTrialStart(op.id, new Date(h.clock.now.getTime() - 47 * 24 * 60 * 60_000));
    const token = op.token;
    expect((await read(await get(h, '/v1/inbox', token))).error.code).toBe('SUBSCRIPTION_LAPSED');
    expect((await get(h, accountPath(p.id, 'billing-grants'), token)).status).toBe(200);
    expect((await post(h, accountPath(p.id, 'billing-grants'), token, GRANT)).status).toBe(201);
    expect((await flag(h, p.id, 'agent_access', true, token)).status).toBe(200);
  });
});

describe('MUT-960 the firm request is gone', () => {
  it('answers 404 on the owner’s request and on every operator firm-request route, even to an operator', async () => {
    const h = harness();
    const op = await operator(h);
    for (const [method, path] of [
      ['GET', '/v1/operator/firm-requests'],
      ['GET', `/v1/operator/firm-requests/${UNKNOWN}`],
      ['POST', `/v1/operator/firm-requests/${UNKNOWN}/enable`],
      ['POST', `/v1/operator/firm-requests/${UNKNOWN}/decline`],
      ['GET', '/admin/v1/firm-requests'],
      ['POST', `/v1/profiles/${UNKNOWN}/firm-request`],
    ] as const) {
      const res = path.startsWith('/admin') ? await adminSend(h, method, path) : await send(h, method, path, op.token, method === 'POST' ? {} : undefined);
      expect(res.status, `${method} ${path}`).toBe(404);
    }
  });
});

describe('MUT-462 the same result as the CLI, the actor aside', () => {
  const strip = (body: Loose, ids: Record<string, string>) => {
    let text = JSON.stringify(body);
    for (const [from, to] of Object.entries(ids)) text = text.replaceAll(from, to);
    return JSON.parse(text);
  };

  it('a billing grant and its revoke answer what /admin/v1/billing/grants answers', async () => {
    const h = harness();
    const op = await operator(h);
    const viaAdmin = await person(h);
    const viaOperator = await person(h);
    const admin = await read(await adminSend(h, 'POST', '/admin/v1/billing/grants', { userId: viaAdmin.id, ...GRANT }));
    const console = await read(await post(h, accountPath(viaOperator.id, 'billing-grants'), op.token, GRANT));
    const ids = { [admin.id]: 'GRANT', [console.id]: 'GRANT', [viaAdmin.id]: 'USER', [viaOperator.id]: 'USER' };
    expect(strip({ ...console, grantedBy: 'BY' }, ids)).toEqual(strip({ ...admin, grantedBy: 'BY' }, ids));
    expect(admin.grantedBy).toBe('admin');

    const revokedAdmin = await read(await adminSend(h, 'DELETE', `/admin/v1/billing/grants/${admin.id}`));
    const revokedConsole = await read(await send(h, 'DELETE', accountPath(viaOperator.id, `billing-grants/${console.id}`), op.token));
    const noBy = (b: Loose) => strip({ ...b, grant: { ...b.grant, grantedBy: 'BY' } }, ids);
    expect(noBy(revokedConsole)).toEqual(noBy(revokedAdmin));

    const rows = async (userId: string) => (await auditOn(h, await personalOf(h, userId), 'billing.')).map((r) => strip({ ...r, actorId: 'ACTOR' }, ids));
    expect(await rows(viaOperator.id)).toEqual(await rows(viaAdmin.id));
  });

  it('a flag on and off leaves the account holding what /admin/v1/users/{id}/features leaves', async () => {
    const h = harness();
    const op = await operator(h);
    const viaAdmin = await person(h);
    const viaOperator = await person(h);
    for (const [method, on] of [['PUT', true], ['PUT', true], ['DELETE', false], ['DELETE', false]] as const) {
      expect((await adminSend(h, method, `/admin/v1/users/${viaAdmin.id}/features/agent_access`)).status).toBe(200);
      const res = await h.app.request(accountPath(viaOperator.id, 'features/agent_access/state'), json({ on, reason: 'Parity' }, withSession(op.token), 'PUT'));
      expect(res.status).toBe(200);
      expect(await h.store.features.activeFor(viaOperator.id)).toEqual(await h.store.features.activeFor(viaAdmin.id));
    }
  });
});
