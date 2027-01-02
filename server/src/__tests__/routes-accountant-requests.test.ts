import { describe, expect, it } from 'vitest';
import { DAY, accountantHarness, businessOf, idem, inviteAccountant, json, person, read, type AccountantHarness, type Person } from './helpers/accountants.js';

/**
 * MUT-2001 (MUT-1425 R1, ADR-626): an approved accountant asks any address to share profiles; the person accepts per
 * profile or declines; the desk reads one list of both directions. Behind ACCOUNTANT_REQUESTS (404 when off).
 */
const SEND = '/v1/clients/requests';

function harness(overrides: Parameters<typeof accountantHarness>[0] = {}) {
  return accountantHarness({ accountantRequests: true, accountantProvisioning: true, ...overrides });
}

/** The person's address counts as verified (a provisioned account may not be yet). */
function verify(h: AccountantHarness, p: Person): Person {
  const people = (h.store as unknown as { people: Map<string, { emailVerifiedAt: Date | null }> }).people;
  people.get(p.userId)!.emailVerifiedAt = h.now();
  return p;
}

async function approved(h: AccountantHarness): Promise<Person> {
  const accountant = verify(h, await person(h, { sharing: false, displayName: 'Hadi Khatib' }));
  await h.store.provision.setApproval({ userId: accountant.userId, enabled: true, createLimitPerDay: null, lookupLimitPerDay: null, at: h.now() });
  return accountant;
}

/** Notices go out after the answer (no timing difference): let them run. */
const settle = () => new Promise((resolve) => setTimeout(resolve, 20));

const send = (h: AccountantHarness, who: Person, email: string, note?: string) => h.app.request(SEND, json({ email, ...(note ? { note } : {}) }, { ...who.auth, ...idem() }));
const list = (h: AccountantHarness, who: Person, query = '') => h.app.request(`${SEND}${query}`, { headers: who.auth });
const mine = (h: AccountantHarness, who: Person) => h.app.request('/v1/me/accountant-requests', { headers: who.auth });
const accept = (h: AccountantHarness, who: Person, id: string, profileIds: string[]) => h.app.request(`/v1/me/accountant-requests/${id}/accept`, json({ profileIds }, who.auth));

describe('accountant client requests (MUT-2001)', () => {
  it('answers 404 on every route while ACCOUNTANT_REQUESTS is off, and /v1/me names the feature only when on', async () => {
    const off = accountantHarness({ accountantProvisioning: true });
    const a = await approved(off);
    expect((await send(off, a, 'x@client.ps')).status).toBe(404);
    expect((await list(off, a)).status).toBe(404);
    expect((await mine(off, a)).status).toBe(404);
    expect((await read(await off.app.request('/v1/me', { headers: a.auth }))).user.features).not.toContain('accountant_requests');
    const on = harness();
    const b = await approved(on);
    expect((await read(await on.app.request('/v1/me', { headers: b.auth }))).user.features).toContain('accountant_requests');
  });

  it('is for approved accountants only (403), needs an Idempotency-Key, and refuses throwaway addresses', async () => {
    const h = harness();
    const stranger = await person(h, { sharing: false });
    const res = await send(h, stranger, 'x@client.ps');
    expect(res.status).toBe(403);
    expect((await read(res)).error.code).toBe('ACCOUNTANT_NOT_APPROVED');
    const a = await approved(h);
    expect((await h.app.request(SEND, json({ email: 'x@client.ps' }, a.auth))).status).toBe(422);
    const refused = await send(h, a, 'x@mailinator.com');
    expect(refused.status).toBe(422);
    expect((await read(refused)).error.details.reason).toBe('ADDRESS_REFUSED');
  });

  it('answers the same 202 for an unknown address and an existing account; the account gets it in the app, the unknown address a sign-up mail', async () => {
    const h = harness();
    const a = await approved(h);
    const client = verify(h, await person(h, { sharing: false }));
    const known = await send(h, a, client.email, 'Please share your books');
    const unknown = await send(h, a, 'nobody@new-client.ps');
    expect(known.status).toBe(202);
    expect(unknown.status).toBe(202);
    const k = await read(known);
    const u = await read(unknown);
    expect(Object.keys(k).sort()).toEqual(['id', 'status']);
    expect(k.status).toBe('pending');
    expect(u.status).toBe('pending');
    await settle();
    const mails = h.transport.list().filter((m) => m.template === 'accountant-request');
    expect(mails.map((m) => m.to).sort()).toEqual([client.email, 'nobody@new-client.ps'].sort());
    // The note is never in a mail.
    expect(mails.every((m) => !m.text.includes('Please share your books'))).toBe(true);

    const received = await read(await mine(h, client));
    expect(received.items).toHaveLength(1);
    expect(received.items[0]).toMatchObject({ id: k.id, note: 'Please share your books', accountant: { name: 'Hadi Khatib', email: a.email } });
  });

  it('the person accepts chosen profiles they own: one grant each, the desk then lists the client, and the desk row reads accepted', async () => {
    const h = harness();
    const a = await approved(h);
    const client = verify(h, await person(h, { sharing: false, displayName: 'Samer Haddad' }));
    const business = await businessOf(h, client, 'Café Nour');
    const { id } = await read(await send(h, a, client.email));
    // A profile that isn't theirs is refused, and nothing is written.
    const other = await person(h, { sharing: false });
    expect((await accept(h, client, id, [other.personalId])).status).toBe(404);
    const res = await accept(h, client, id, [business]);
    expect(res.status).toBe(200);
    expect(await read(res)).toEqual({ granted: [{ profileId: business }], skipped: [] });
    expect(await h.store.accountantGrants.findActive(a.userId, business)).toMatchObject({ origin: 'ACCOUNTANT_REQUEST', status: 'ACTIVE' });
    const clients = await read(await h.app.request('/v1/clients', { headers: a.auth }));
    expect(clients.items.map((c: { profileId: string }) => c.profileId)).toContain(business);
    const desk = await read(await list(h, a));
    expect(desk.items[0]).toMatchObject({ id, direction: 'outgoing', status: 'accepted', name: 'Samer Haddad' });
    // Answered: a second answer, or someone else's, is 404.
    expect((await accept(h, client, id, [business])).status).toBe(404);
    expect((await h.app.request(`/v1/me/accountant-requests/${id}/decline`, json({}, other.auth))).status).toBe(404);
  });

  it('a decline shows on the desk, and a new request to that address is refused for 7 days with the same 429 shape', async () => {
    const h = harness();
    const a = await approved(h);
    const client = verify(h, await person(h, { sharing: false }));
    const { id } = await read(await send(h, a, client.email));
    expect((await h.app.request(`/v1/me/accountant-requests/${id}/decline`, json({}, client.auth))).status).toBe(204);
    expect((await read(await list(h, a))).items[0]).toMatchObject({ id, status: 'declined' });
    const again = await send(h, a, client.email);
    expect(again.status).toBe(429);
    const body = await read(again);
    expect(body.error.code).toBe('RATE_LIMITED');
    expect(body.error.details.retryAfterSeconds).toBe(7 * 86_400);
    expect(again.headers.get('retry-after')).toBe(String(7 * 86_400));
    h.setNow(new Date(h.now().getTime() + 7 * DAY + 1000));
    expect((await send(h, a, client.email)).status).toBe(202);
  });

  it('cancel and resend act only on the accountant’s own pending requests; a resend waits a day', async () => {
    const h = harness();
    const a = await approved(h);
    const b = await approved(h);
    const { id } = await read(await send(h, a, 'later@client.ps'));
    expect((await h.app.request(`${SEND}/${id}/cancel`, json({}, b.auth))).status).toBe(404);
    expect((await h.app.request(`${SEND}/${id}/resend`, json({}, a.auth))).status).toBe(429);
    h.setNow(new Date(h.now().getTime() + DAY + 1000));
    const resent = await h.app.request(`${SEND}/${id}/resend`, json({}, a.auth));
    expect(resent.status).toBe(200);
    expect(await read(resent)).toMatchObject({ id, status: 'pending' });
    const cancelled = await h.app.request(`${SEND}/${id}/cancel`, json({}, a.auth));
    expect(await read(cancelled)).toMatchObject({ id, status: 'cancelled' });
    expect((await h.app.request(`${SEND}/${id}/resend`, json({}, a.auth))).status).toBe(404);
  });

  it('lists an owner’s invite to the accountant’s address as incoming; the desk accepts it without the token, or declines it and the owner reads declined', async () => {
    const h = harness();
    const a = await approved(h);
    const owner = await person(h, { displayName: 'Rana Haddad' });
    const first = await businessOf(h, owner, 'Rana Studio');
    const second = await businessOf(h, owner, 'Rana Shop');
    expect((await inviteAccountant(h, owner, first, a.email)).status).toBe(201);
    expect((await inviteAccountant(h, owner, second, a.email)).status).toBe(201);
    const desk = await read(await list(h, a));
    const incoming = desk.items.filter((r: { direction: string }) => r.direction === 'incoming');
    expect(incoming).toHaveLength(2);
    expect(incoming[0]).toMatchObject({ name: 'Rana Haddad', status: 'pending' });
    const byProfile = (name: string) => incoming.find((r: { profileNames: string[] }) => r.profileNames[0] === name).id as string;

    const ok = await h.app.request(`/v1/clients/invites/${byProfile('Rana Studio')}/accept`, json({}, a.auth));
    expect(ok.status).toBe(200);
    expect((await read(ok)).profileId).toBe(first);
    // Someone else can't answer an invite to this address.
    const b = await approved(h);
    expect((await h.app.request(`/v1/clients/invites/${byProfile('Rana Shop')}/decline`, json({}, b.auth))).status).toBe(404);
    expect((await h.app.request(`/v1/clients/invites/${byProfile('Rana Shop')}/decline`, json({}, a.auth))).status).toBe(204);
    const sharing = await read(await h.app.request(`/v1/profiles/${second}/accountants`, { headers: owner.auth }));
    expect(sharing.items.map((g: { status: string }) => g.status)).toEqual(['declined']);
  });

  it('pages the desk list newest first with a cursor', async () => {
    const h = harness();
    const a = await approved(h);
    for (let i = 0; i < 3; i++) {
      await send(h, a, `p${i}@client.ps`);
      h.setNow(new Date(h.now().getTime() + 60_000));
    }
    const page1 = await read(await list(h, a, '?limit=2'));
    expect(page1.items.map((r: { email: string }) => r.email)).toEqual(['p2@client.ps', 'p1@client.ps']);
    const page2 = await read(await list(h, a, `?limit=2&cursor=${page1.nextCursor}`));
    expect(page2.items.map((r: { email: string }) => r.email)).toEqual(['p0@client.ps']);
    expect(page2.nextCursor).toBeNull();
    expect((await list(h, a, '?cursor=%%%')).status).toBe(422);
  });

  it('an address already sharing every profile with the accountant answers the same 202 and writes nothing', async () => {
    const h = harness();
    const a = await approved(h);
    const client = verify(h, await person(h, { sharing: false }));
    const { id } = await read(await send(h, a, client.email));
    expect((await accept(h, client, id, [client.personalId])).status).toBe(200);
    const res = await send(h, a, client.email);
    expect(res.status).toBe(202);
    const desk = await read(await list(h, a));
    expect(desk.items).toHaveLength(1);
  });

  it('Add client on an address with an account sends a request and answers requested, without code or card (Basel, option A)', async () => {
    const h = harness();
    const a = await approved(h);
    const client = verify(h, await person(h, { sharing: false }));
    const res = await h.app.request(
      '/v1/accountant/customers',
      json({ email: client.email, displayName: 'Samer', profileName: 'Café', defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem', locale: 'ar' }, { ...a.auth, ...idem() }),
    );
    expect(res.status).toBe(200);
    expect(await read(res)).toEqual({ status: 'requested' });
    expect((await read(await mine(h, client))).items).toHaveLength(1);
  });

  it.each([[true, ['Please share your books']], [false, []]] as const)('MUT-2001: with conversations on and the note switch %s, accepting writes the note as the thread’s first message only when on', async (noteOn, expected) => {
    const h = harness({ accountantMessages: true, accountantRequestNoteToThread: noteOn });
    const a = await approved(h);
    const client = verify(h, await person(h, { sharing: false }));
    const business = await businessOf(h, client, 'Café Nour');
    const { id } = await read(await send(h, a, client.email, 'Please share your books'));
    expect((await accept(h, client, id, [business])).status).toBe(200);
    await settle();
    const { threads } = await read(await h.app.request(`/v1/threads?profileId=${business}`, { headers: client.auth }));
    const messages = [];
    for (const t of threads as Array<{ id: string }>) messages.push(...(await read(await h.app.request(`/v1/threads/${t.id}`, { headers: client.auth }))).messages);
    expect(messages.map((m: { body: string }) => m.body)).toEqual(expected);
    if (noteOn) expect(messages[0]).toMatchObject({ from: 'accountant', mine: false });
  });

  it('MUT-2001: send, cancel, resend, accept, decline and the invite answers are each audited with ids only', async () => {
    const h = harness();
    const a = await approved(h);
    const client = verify(h, await person(h, { sharing: false }));
    const owner = await person(h, { displayName: 'Rana Haddad' });
    const studio = await businessOf(h, owner, 'Rana Studio');
    const shop = await businessOf(h, owner, 'Rana Shop');
    const note = 'private-note-words';

    // Cancel and resend on an address with no account.
    const first = (await read(await send(h, a, 'later@client.ps', note))).id as string;
    h.setNow(new Date(h.now().getTime() + DAY + 1000));
    expect((await h.app.request(`${SEND}/${first}/resend`, json({}, a.auth))).status).toBe(200);
    expect((await h.app.request(`${SEND}/${first}/cancel`, json({}, a.auth))).status).toBe(200);
    // Accept by one person, decline by another.
    const accepted = (await read(await send(h, a, client.email, note))).id as string;
    expect((await accept(h, client, accepted, [client.personalId])).status).toBe(200);
    const other = verify(h, await person(h, { sharing: false }));
    const declined = (await read(await send(h, a, other.email, note))).id as string;
    expect((await h.app.request(`/v1/me/accountant-requests/${declined}/decline`, json({}, other.auth))).status).toBe(204);
    // The desk answers two invites.
    for (const profile of [studio, shop]) expect((await inviteAccountant(h, owner, profile, a.email)).status).toBe(201);
    const incoming = (await read(await list(h, a))).items.filter((r: { direction: string }) => r.direction === 'incoming') as Array<{ id: string; profileNames: string[] }>;
    const inviteOf = (name: string) => incoming.find((r) => r.profileNames[0] === name)!.id;
    expect((await h.app.request(`/v1/clients/invites/${inviteOf('Rana Studio')}/accept`, json({}, a.auth))).status).toBe(200);
    expect((await h.app.request(`/v1/clients/invites/${inviteOf('Rana Shop')}/decline`, json({}, a.auth))).status).toBe(204);

    const orgs = new Set<string>([studio, shop]);
    for (const p of [a, client, other, owner]) for (const m of await h.store.memberships.listByUser(p.userId)) orgs.add(m.organizationId);
    const rows = (await Promise.all([...orgs].map((o) => h.store.audit.listByOrganization(o, 500)))).flat().filter((r) => /^accountant\.(request|invite)\./.test(r.action));
    const of = (action: string) => rows.filter((r) => r.action === action).map((r) => [r.actorId, r.entityId]);
    expect(of('accountant.request.sent')).toEqual(expect.arrayContaining([[a.userId, first], [a.userId, accepted], [a.userId, declined]]));
    expect(of('accountant.request.resent')).toEqual([[a.userId, first]]);
    expect(of('accountant.request.cancelled')).toEqual([[a.userId, first]]);
    expect(of('accountant.request.accepted')).toEqual([[client.userId, accepted]]);
    expect(of('accountant.request.declined')).toEqual([[other.userId, declined]]);
    // The desk's rows are the grants themselves, under the grants' ids.
    expect(of('accountant.invite.accepted_on_desk')).toEqual([[a.userId, inviteOf('Rana Studio')]]);
    expect(of('accountant.invite.declined_on_desk')).toEqual([[a.userId, inviteOf('Rana Shop')]]);
    expect(rows.map((r) => r.metadata ?? {})).toEqual(rows.map(() => ({})));
    expect(JSON.stringify(rows)).not.toMatch(/private-note-words|@/);
  });

  it('a person who blocked the accountant doesn’t see their request and gets no notice', async () => {
    const h = harness();
    const a = await approved(h);
    const client = verify(h, await person(h, { sharing: false }));
    await h.store.accountantMessages.setBlock({ recipientUserId: client.userId, accountantUserId: a.userId, blocked: true, at: h.now() });
    expect((await send(h, a, client.email)).status).toBe(202);
    await settle();
    expect(h.transport.list({ to: client.email }).filter((m) => m.template === 'accountant-request')).toHaveLength(0);
    expect((await read(await mine(h, client))).items).toHaveLength(0);
  });
});
