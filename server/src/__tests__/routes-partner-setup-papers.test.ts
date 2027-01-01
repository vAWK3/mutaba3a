import { createHash, randomUUID } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import { markAllClean } from '../attachments/__tests__/scan-support.js';
import { MemoryAttachmentStorage } from '../attachments/storage.js';
import type { IdentityClaims } from '../identity/token.js';
import type { MembershipCheck } from '../identity/team-membership.js';
import { UniqueViolation } from '../repositories/memory.js';
import { identityApp, read, type Loose } from './helpers/identity-app.js';

/** A form, or the bytes of a picture. */
type Body = FormData | Uint8Array<ArrayBuffer> | string;

/** MUT-2790: papers, signature and stamp changed from the Barmajiyat business page, through the setup door. */
const PAGE = 'setup-page-service-token-with-32-characters';
const MALAFAT = 'malafat-service-token-with-at-least-32-chars';
const PNG = Uint8Array.from(Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64'));
/** The same picture with a comment nobody draws: another file. */
const PNG2 = Uint8Array.from(Buffer.concat([Buffer.from(PNG.slice(0, 33)), Buffer.from([0, 0, 0, 3]), Buffer.from('tEXta\0b'), Buffer.alloc(4), Buffer.from(PNG.slice(33))]));
/** Its picture data damaged, every chunk in place. */
const BROKEN_PNG = PNG.map((b, i) => (i === 50 ? b ^ 1 : b));
const PDF = new TextEncoder().encode('%PDF-1.7\nbooks approval\n%%EOF');
const PDF2 = new TextEncoder().encode('%PDF-1.7\nnewer approval\n%%EOF');
const sha = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex');
const DAY = 86_400_000;

const code = async (res: Response) => {
  const { error } = await read(res);
  return [res.status, error.code, error.details?.reason ?? null];
};

async function world(app: Record<string, unknown> = {}, on = true) {
  const storage = new MemoryAttachmentStorage();
  storage.strictHeads = true;
  const verifier = {
    verify: async (token: string): Promise<IdentityClaims | null> => {
      const [uid, method, age] = token.split('|');
      return uid ? { uid, email: null, emailVerified: false, authTime: new Date(h.now().getTime() - Number(age) * 60_000), authMethod: method as 'passkey' | 'other' } : null;
    },
  };
  const teamRows = new Map<string, MembershipCheck>();
  const team = { check: async (orgId: string, uid: string): Promise<MembershipCheck> => teamRows.get(`${orgId}:${uid}`) ?? { verdict: 'UNKNOWN', stale: false, source: null, role: null } };
  const h = identityApp({ app: { partnerServiceTokens: { MALAFAT }, businessPapers: true, attachments: storage, ...app, ...(on ? { businessSetup: { pageToken: PAGE, verifier, team } } : {}) } });
  let seq = 0;
  const person = async () => {
    const uid = `uid-${randomUUID()}`;
    const { user } = await h.store.users.create({ email: `p${++seq}@studio.example`, displayName: 'Samer', passwordHash: 'x', locale: 'en', personal: { name: 'Personal', slug: `personal-${uid}`, defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' }, at: h.now() });
    await h.store.barmajiyatIdentities.link({ uid, userId: user.id, proof: 'PASSWORD', at: h.now(), audit: [] });
    return { uid, userId: user.id };
  };
  const owner = await person();
  const made = await h.store.organizations.createOwned(owner.userId, { name: 'Atelier', slug: `atelier-${randomUUID()}`, defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem', profileType: 'BUSINESS', at: h.now() }, 10, { actorId: owner.userId, requestId: null });
  if (made.kind !== 'created') throw new Error('not created');
  const id = made.organization.id;
  const call = (path: string, options: { uid?: string; method?: string; age?: number; verb?: string; version?: string; idempotency?: string; body?: Body; provider?: 'SETUP' | 'MALAFAT' } = {}) => {
    const { uid = owner.uid, method = 'passkey', age = 1, verb = 'GET', version, idempotency = randomUUID(), body, provider = 'SETUP' } = options;
    return h.app.request(`/partner/v1/${provider}/profiles/${id}/setup${path}`, {
      method: verb,
      headers: { 'x-service-token': provider === 'SETUP' ? PAGE : MALAFAT, authorization: `Bearer ${uid}|${method}|${age}`, 'idempotency-key': idempotency, ...(version ? { 'if-match': version } : {}) },
      ...(body ? { body } : {}),
    });
  };
  const audits = async (action: string) => (await h.store.audit.listByOrganization(id, 50)).filter((e) => e.action === action);
  return { h, storage, teamRows, person, owner, id, call, audits };
}

describe('papers on the setup page (MUT-2790)', () => {
  const form = (bytes: Uint8Array | null, dates: Record<string, string> = {}, file: { name?: string; type?: string } = {}) => {
    const body = new FormData();
    if (bytes) body.set('file', new File([bytes as Uint8Array<ArrayBuffer>], file.name ?? 'approval.pdf', { type: file.type ?? 'application/pdf' }));
    for (const [k, v] of Object.entries(dates)) body.set(k, v);
    return body;
  };
  async function shelf(app: Record<string, unknown> = {}, on = true) {
    const w = await world(app, on);
    const list = async () => (await read(await w.call('/papers'))).items as Loose[];
    const row = async (kind = 'books_approval') => (await list()).find((r) => r.kind === kind)!;
    const put = (version: string | undefined, body: Body, options: Parameters<typeof w.call>[1] = {}, kind = 'books_approval') => w.call(`/papers/${kind}`, { verb: 'PUT', ...(version ? { version } : {}), body, ...options });
    return { ...w, list, row, put };
  }

  it('lists every kind, and adds one with its dates, which MTB3A then keeps as its own', async () => {
    const w = await shelf();
    expect((await w.list()).map((r) => [r.kind, r.state, r.paper])).toContainEqual(['owner_id', 'missing', null]);
    const empty = await w.row();
    const saved = await w.put(empty.version, form(PDF, { issuedOn: '2026-01-01', expiresOn: '2099-01-31' }));
    expect(saved.status, await saved.clone().text()).toBe(200);
    const row = await w.row();
    expect(await read(saved)).toEqual({ version: row.version, changed: ['paper'] });
    expect(row).toMatchObject({ state: 'ok', paper: { issuedOn: '2026-01-01', expiresOn: '2099-01-31', file: { name: 'approval.pdf', mimeType: 'application/pdf', sizeBytes: PDF.length, ready: false } } });
    expect((await w.h.store.businessPapers.current(w.id)).map((p) => [p.kind, p.createdByUserId])).toEqual([['books_approval', w.owner.userId]]);

    // It opens once the scan is clean.
    expect(await code(await w.call('/papers/books_approval/file'))).toEqual([409, 'CONFLICT', 'FILE_NOT_READY']);
    await markAllClean(w.h.store);
    expect((await read(await w.call('/papers/books_approval/file'))).url).toContain(`org/${w.id}/business-papers/`);
    expect((await w.audits('business_paper.saved')).map((e) => [e.actorId, e.metadata])).toEqual([[w.owner.userId, { kind: 'books_approval', section: 'business', via: 'SETUP', uid: w.owner.uid }]]);
  });

  it('reads no file before the app’s own token is right', async () => {
    const w = await shelf();
    let pulled = 0;
    const body = new ReadableStream({ pull: (out) => { pulled += 1; out.enqueue(new Uint8Array(1024)); if (pulled > 50) out.close(); } }, { highWaterMark: 0 });
    const res = await w.h.app.request(`/partner/v1/SETUP/profiles/${w.id}/setup/papers/books_approval`, { method: 'PUT', headers: { 'x-service-token': 'wrong', 'content-type': 'multipart/form-data; boundary=x' }, body, duplex: 'half' } as RequestInit);
    expect([await code(res), pulled]).toEqual([[401, 'SERVICE_UNAUTHORIZED', null], 0]);
  });

  it('a paper MTB3A saved in the same moment wins, and this file isn’t kept', async () => {
    const w = await shelf();
    const { version } = await w.row();
    const papers = w.h.store.businessPapers;
    const put = papers.put.bind(papers);
    let key = '';
    vi.spyOn(papers, 'put').mockImplementationOnce(async (input) => {
      key = (await papers.getFile(w.id, input.attachmentId))!.storageKey;
      const other = await papers.startFile({ id: randomUUID(), organizationId: w.id, filename: 'own.pdf', mimeType: 'application/pdf', sizeBytes: 9, storageKey: `org/${w.id}/business-papers/own`, requestId: null, at: input.at });
      await papers.completeFile(w.id, other.id, input.at, null);
      await put({ ...input, attachmentId: other.id });
      throw new UniqueViolation('business_papers_current');
    });
    expect(await code(await w.put(version, form(PDF)))).toEqual([409, 'CONFLICT', 'VERSION_MISMATCH']);
    expect(key).not.toBe('');
    expect(await w.storage.head(key)).toBeNull();
    expect((await w.row()).paper.file.name).toBe('own.pdf');
  });

  it('replaces and removes, keeping the earlier ones as MTB3A does, once per key', async () => {
    const w = await shelf();
    await w.put((await w.row()).version, form(PDF));
    const first = await w.row();
    const idempotency = randomUUID();
    expect((await w.put(first.version, form(PDF2), { idempotency })).status).toBe(200);
    const again = await w.put(first.version, form(PDF2), { idempotency });
    expect([again.status, again.headers.get('idempotent-replayed')]).toEqual([200, 'true']);
    expect((await code(await w.put(first.version, form(PDF), { idempotency }))).slice(0, 2)).toEqual([422, 'IDEMPOTENCY_KEY_REUSED']);
    expect(await w.h.store.businessPapers.history(w.id, 'books_approval')).toHaveLength(1);

    const second = await w.row();
    expect((await w.call('/papers/books_approval', { verb: 'DELETE', version: second.version })).status).toBe(200);
    expect(await w.row()).toMatchObject({ state: 'missing', paper: null });
    expect(await w.h.store.businessPapers.history(w.id, 'books_approval')).toHaveLength(2);
    expect(await w.audits('business_paper.removed')).toHaveLength(1);
    expect((await w.call('/papers/books_approval', { verb: 'DELETE', version: (await w.row()).version })).status).toBe(404);
    expect((await w.call('/papers/books_approval/file')).status).toBe(404);
  });

  it('refuses a version that is no longer current, also when only its dates changed in MTB3A', async () => {
    const w = await shelf();
    const empty = await w.row();
    await w.put(empty.version, form(PDF));
    const stale = await w.put(empty.version, form(PDF2));
    const row = await w.row();
    expect(stale.status).toBe(409);
    expect((await read(stale)).error.details).toMatchObject({ reason: 'VERSION_MISMATCH', current: { version: row.version, values: { paper: { id: row.paper.id } } } });
    await w.h.store.businessPapers.patch({ organizationId: w.id, kind: 'books_approval', expiresOn: '2099-05-01', at: w.h.now() });
    expect(await code(await w.call('/papers/books_approval', { verb: 'DELETE', version: row.version }))).toEqual([409, 'CONFLICT', 'VERSION_MISMATCH']);
    const now = (await w.row()).version;
    const both = await Promise.all([w.put(now, form(PDF)), w.put(now, form(PDF2))]);
    expect(both.map((r) => r.status).sort()).toEqual([200, 409]);
    expect((await w.put(undefined, form(PDF))).status).toBe(422);
  });

  it('applies MTB3A’s own file checks, and keeps nothing of a refused file', async () => {
    const w = await shelf();
    const { version } = await w.row();
    const reasonOf = async (body: Body, kind?: string) => (await code(await w.put(version, body, {}, kind)))[2];
    expect(await reasonOf(form(null))).toBe('FILE_REQUIRED');
    expect(await reasonOf(form(PDF, {}, { type: 'image/svg+xml' }))).toBe('MIME_TYPE_UNSUPPORTED');
    expect(await reasonOf(form(new Uint8Array()))).toBe('FILE_TOO_LARGE');
    expect(await reasonOf(form(PDF, {}, { type: 'image/png' }))).toBe('UPLOAD_MISMATCH');
    expect(await reasonOf(form(PDF, { issuedOn: '2026-05-01', expiresOn: '2026-04-01' }))).toBe('EXPIRES_BEFORE_ISSUED');
    expect((await w.put(version, form(PDF, { expiresOn: '2026-02-30' }))).status).toBe(422);
    expect((await w.put(version, form(new Uint8Array(15 * 1024 * 1024 + 65 * 1024)))).status).toBe(413);
    expect((await w.put(version, form(PDF), {}, 'not_a_kind')).status).toBe(422);
    expect((await w.put(version, form(PDF), {}, 'custom_0123456789ab')).status).toBe(409);
    expect((await w.row()).paper).toBeNull();
    expect(w.storage.objects.size).toBe(0);
  });

  it('is the owners’ alone: not an Admin’s, a stranger’s or a connected app’s', async () => {
    const w = await shelf();
    const { version } = await w.row();
    w.teamRows.set(`${w.id}:admin`, { verdict: 'ACTIVE', stale: false, source: 'TEAM', role: 'ADMIN' });
    const stranger = await w.person();
    await w.h.store.integrations.connect({ organizationId: w.id, provider: 'MALAFAT', externalTenantId: 'm', displayName: 'Malafat', connectedByApiKeyId: null, at: w.h.now() });
    for (const [options, answer] of [[{ uid: 'admin' }, 'ROLE_NOT_PERMITTED'], [{ uid: stranger.uid }, 'NOT_FOUND'], [{ provider: 'MALAFAT' as const }, 'INSUFFICIENT_SCOPE']] as const) {
      expect((await code(await w.call('/papers', options)))[1]).toBe(answer);
      expect((await code(await w.call('/papers/books_approval/file', options)))[1]).toBe(answer);
      expect((await code(await w.put(version, form(PDF), options)))[1]).toBe(answer);
      expect((await code(await w.call('/papers/books_approval', { verb: 'DELETE', version, ...options })))[1]).toBe(answer);
    }
    expect(w.storage.objects.size).toBe(0);
  });

  it('is 404 while either switch is off, and 402 on a lapsed plan', async () => {
    expect((await (await shelf({}, false)).call('/papers')).status).toBe(404);
    const off = await shelf({ businessPapers: false });
    expect((await off.call('/papers')).status).toBe(404);
    expect((await off.put('any', form(PDF))).status).toBe(404);
    const lapsed = await shelf({ billingGate: true });
    await lapsed.h.store.billing.setTrialStart(lapsed.owner.userId, new Date(lapsed.h.now().getTime() - 50 * DAY));
    expect((await lapsed.put((await lapsed.row()).version, form(PDF))).status).toBe(402);
  });
});

describe.each(['signature', 'stamp'] as const)('the %s on the setup page (MUT-2790)', (slot) => {
  async function images(app: Record<string, unknown> = {}) {
    const w = await world(app);
    const money = async () => read(await w.call('/money'));
    const change = (verb: 'PUT' | 'DELETE', version: string | undefined, bytes: Uint8Array | null, options: Parameters<typeof w.call>[1] = {}) =>
      w.call(`/images/${slot}`, { verb, ...(version ? { version } : {}), ...(bytes ? { body: bytes as Uint8Array<ArrayBuffer> } : {}), ...options });
    const heldId = async () => (await w.h.store.issuing.getSetup(w.id))?.[`${slot}Id`] ?? null;
    return { ...w, money, change, heldId };
  }

  it('adds, replaces and removes it, and an issued document’s own stays', async () => {
    const w = await images();
    const before = await w.money();
    expect(before[slot]).toBeNull();
    const idempotency = randomUUID();
    const saved = await w.change('PUT', before.versions[slot], PNG, { idempotency });
    expect(saved.status, await saved.clone().text()).toBe(200);
    const after = await w.money();
    expect(await read(saved)).toEqual({ version: after.versions[slot], changed: [slot] });
    expect(after[slot]).toEqual({ sha256: sha(PNG), contentType: 'image/png' });
    // Nothing else of Money moved.
    expect({ ...after.versions, [slot]: null }).toEqual({ ...before.versions, [slot]: null });
    const first = (await w.heldId())!;
    expect((await w.change('PUT', before.versions[slot], PNG, { idempotency })).headers.get('idempotent-replayed')).toBe('true');
    expect(await w.heldId()).toBe(first);

    const stale = await w.change('PUT', before.versions[slot], PNG2);
    expect([stale.status, (await read(stale)).error.details.current]).toEqual([409, { version: after.versions[slot], values: { [slot]: after[slot] } }]);
    expect((await w.change('PUT', after.versions[slot], PNG2)).status).toBe(200);
    expect((await w.change('DELETE', (await w.money()).versions[slot], null)).status).toBe(200);
    expect((await w.money())[slot]).toBeNull();
    expect((await w.call(`/images/${slot}`)).status).toBe(404);
    expect((await w.h.store.issuing.getSignImage(w.id, slot, first))?.sha256).toBe(sha(PNG));
    // Removing what isn't there changes nothing.
    expect((await read(await w.change('DELETE', (await w.money()).versions[slot], null))).changed).toEqual([]);

    expect((await w.audits(`issuer_${slot}.saved`)).map((e) => [e.actorId, (e.metadata as Loose).via])).toEqual([[w.owner.userId, 'SETUP'], [w.owner.userId, 'SETUP']]);
    expect(await w.audits(`issuer_${slot}.removed`)).toHaveLength(1);
    expect((await w.audits('setup.money.changed')).map((e) => (e.metadata as Loose).fields)).toEqual([[slot], [slot], [slot]]);
  });

  it('asks for a passkey or an emailed code, to save and to remove', async () => {
    const w = await images();
    const { versions } = await w.money();
    for (const options of [{ method: 'other' }, { age: 11 }]) {
      expect(await code(await w.change('PUT', versions[slot], PNG, options))).toEqual([401, 'UNAUTHENTICATED', 'CONFIRM_REQUIRED']);
      expect(await code(await w.change('DELETE', versions[slot], null, options))).toEqual([401, 'UNAUTHENTICATED', 'CONFIRM_REQUIRED']);
    }
    expect(await w.heldId()).toBeNull();
    expect((await read(await w.call(''))).confirm.groups).toContain('signatureAndStamp');
  });

  it('refuses what is not a PNG or a JPEG, over 256 KB, or sent without its version', async () => {
    const w = await images();
    const { versions } = await w.money();
    expect(await code(await w.change('PUT', versions[slot], PDF))).toEqual([422, 'VALIDATION_FAILED', 'NOT_AN_IMAGE']);
    expect(await code(await w.change('PUT', versions[slot], BROKEN_PNG))).toEqual([422, 'VALIDATION_FAILED', 'NOT_AN_IMAGE']);
    expect((await w.change('PUT', versions[slot], new Uint8Array(256 * 1024 + 1))).status).toBe(413);
    expect((await w.change('PUT', undefined, PNG)).status).toBe(422);
    expect(await w.heldId()).toBeNull();
  });

  it('is the owners’ alone, and shows nobody else its version', async () => {
    const w = await images();
    const { versions } = await w.money();
    w.teamRows.set(`${w.id}:admin`, { verdict: 'ACTIVE', stale: false, source: 'TEAM', role: 'ADMIN' });
    await w.h.store.integrations.connect({ organizationId: w.id, provider: 'MALAFAT', externalTenantId: 'm', displayName: 'Malafat', connectedByApiKeyId: null, at: w.h.now() });
    expect((await code(await w.change('PUT', versions[slot], PNG, { uid: 'admin' })))[1]).toBe('ROLE_NOT_PERMITTED');
    expect((await code(await w.change('DELETE', versions[slot], null, { provider: 'MALAFAT' })))[1]).toBe('INSUFFICIENT_SCOPE');
    const app = await read(await w.h.app.request(`/partner/v1/MALAFAT/profiles/${w.id}/setup/money`, { headers: { 'x-service-token': MALAFAT } }));
    expect(Object.keys(app.versions).sort()).toEqual(['accountants', 'bank', 'terms']);
    expect(await w.heldId()).toBeNull();
  });

  it('waits for a synced firm’s brand import, and refuses a lapsed plan', async () => {
    const w = await images({ malafatFirmIssuing: true });
    (w.h.store as unknown as { orgs: Map<string, { memberSyncAt: Date | null }> }).orgs.get(w.id)!.memberSyncAt = w.h.now();
    w.h.store.seedBrandPack({ organizationId: w.id, version: w.h.now(), firmName: 'Atelier', address: null, phone: null, email: null, website: null, footerNote: null, footerTooLong: false, documentStyle: null, signatoryName: null, links: {} as never, locales: [], updatedAt: w.h.now() });
    expect(await code(await w.change('PUT', (await w.money()).versions[slot], PNG))).toEqual([409, 'CONFLICT', 'BRAND_IMPORT_PENDING']);
    const lapsed = await images({ billingGate: true });
    await lapsed.h.store.billing.setTrialStart(lapsed.owner.userId, new Date(lapsed.h.now().getTime() - 50 * DAY));
    expect((await lapsed.change('PUT', (await lapsed.money()).versions[slot], PNG)).status).toBe(402);
  });
});
