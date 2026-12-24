import { randomUUID } from 'node:crypto';
import pino from 'pino';
import { describe, expect, it } from 'vitest';
import { markAllClean } from '../attachments/__tests__/scan-support.js';
import { MemoryAttachmentStorage } from '../attachments/storage.js';
import { cleanTypeName, customKindOf, sameTypeName } from '../business-papers/custom-types.js';
import { MemoryDocumentTypeLibrary, type DocumentTypeLibrary } from '../business-papers/type-library.js';
import { renderPush } from '../push/messages.js';
import { MemoryLedgerStore } from '../repositories/memory.js';
import { ADMIN, businessOf, issuingHarness, JOB, json, person, read, SAME_ORIGIN, shared, type AccountantHarness, type Loose, type Person } from './helpers/accountants.js';

/**
 * MUT-2400 (ADR-766): custom document types. Makhzan's list belongs to the business that asks (the accountant's office);
 * a client keeps only the types used on it.
 */
const FILE = { filename: 'scan.pdf', mimeType: 'application/pdf', sizeBytes: 2048 };
const NAME = 'Zanzibar tenancy contract';
const keyOf = (url: string) => new URL(url).pathname.replace(/^\/+/, '').replace(/^upload\//, '');

function harness(options: { library?: DocumentTypeLibrary | null; lines?: string[] } = {}) {
  const storage = new MemoryAttachmentStorage();
  const library = options.library === undefined ? new MemoryDocumentTypeLibrary('https://makhzan.example.test/types') : options.library;
  const lines = options.lines ?? [];
  const h = issuingHarness({ store: new MemoryLedgerStore(), businessPapers: true, accountantWrite: true, attachments: storage, attachmentUrlTtlSeconds: 600, logger: pino({ level: 'trace' }, { write: (line: string) => void lines.push(line) }), ...(library ? { documentTypes: library } : {}) });
  return { h, storage, library: library as MemoryDocumentTypeLibrary, lines };
}

async function client(h: AccountantHarness, name = 'Client Ltd') {
  const owner = await person(h);
  expect((await h.app.request(`/admin/v1/users/${owner.userId}/features/invoicing`, { method: 'PUT', headers: ADMIN })).status).toBe(200);
  const profileId = await businessOf(h, owner, name);
  return { owner, profileId, on: owner.on(profileId) };
}
type Client = Awaited<ReturnType<typeof client>>;

async function makhzan(h: AccountantHarness, officeId: string) {
  await h.store.integrations.connect({ organizationId: officeId, provider: 'DOCS', externalTenantId: officeId, displayName: 'Makhzan', connectedByApiKeyId: null, at: h.now() });
  await h.store.entitlements.grant({ row: { id: randomUUID(), organizationId: officeId, key: 'docs.requests', limits: null, source: 'OPERATOR', sourceProvider: null, sourceRef: null, startsAt: h.now(), endsAt: null, revokedAt: null, grantedBy: 'operator', createdAt: h.now() }, audit: [] });
}

/** An accountant with their own office (a business of theirs), with Makhzan on unless said otherwise. */
async function accountant(h: AccountantHarness, options: { on?: boolean } = {}) {
  const who = await person(h, { displayName: 'Hadi Accountant' });
  const officeId = await businessOf(h, who, `Office ${randomUUID().slice(0, 6)}`);
  expect(await h.store.accountantGrants.adoptOffice({ accountantUserId: who.userId, organizationId: officeId, at: h.now() })).toBe(true);
  if (options.on !== false) await makhzan(h, officeId);
  return { who, officeId };
}

/** `c` shares with the accountant; `write` turns the grant's write switch. */
async function link(h: AccountantHarness, c: Client, a: { who: Person }, write = true) {
  await shared(h, c.owner, c.profileId, a.who);
  const grants = await read(await h.app.request(`/v1/profiles/${c.profileId}/accountants`, { headers: c.owner.auth }));
  const grant = (grants.items ?? grants).find((g: Loose) => g.email === a.who.email);
  expect((await h.app.request(`/v1/profiles/${c.profileId}/accountants/${grant.id}/write`, json({ canWrite: write }, c.owner.auth, 'PUT'))).status).toBe(200);
  return a.who.on(c.profileId);
}

const list = async (h: AccountantHarness, headers: Record<string, string>) => read(await h.app.request('/v1/business-papers', { headers }));
const types = (h: AccountantHarness, headers: Record<string, string>) => h.app.request('/v1/business-papers/types', { headers });
const add = (h: AccountantHarness, headers: Record<string, string>, body: unknown) => h.app.request('/v1/business-papers/types', json(body, headers));
const customNames = async (h: AccountantHarness, headers: Record<string, string>): Promise<string[]> => ((await list(h, headers)).custom ?? []).map((r: Loose) => r.name);

async function upload(h: AccountantHarness, storage: MemoryAttachmentStorage, headers: Record<string, string>, kind: string) {
  const started = await read(await h.app.request(`/v1/business-papers/${kind}/upload`, json(FILE, headers)));
  storage.put(keyOf(started.upload.url), { sizeBytes: FILE.sizeBytes, contentType: FILE.mimeType }, new Uint8Array([1, 2, 3]));
  expect((await h.app.request(`/v1/business-papers/files/${started.fileId}/complete`, { method: 'POST', headers })).status).toBe(200);
  await markAllClean(h.store);
  return started.fileId as string;
}
const save = async (h: AccountantHarness, storage: MemoryAttachmentStorage, headers: Record<string, string>, kind: string, dates: Record<string, string> = {}) =>
  h.app.request(`/v1/business-papers/${kind}`, json({ attachmentId: await upload(h, storage, headers, kind), ...dates }, headers, 'PUT'));

describe('custom type names (MUT-2400)', () => {
  it('keeps 1 to 60 characters, trimmed, without control characters; letter case is one name', () => {
    expect(cleanTypeName('  Lease  ')).toBe('Lease');
    expect(cleanTypeName('ع'.repeat(60))).toHaveLength(60);
    expect(cleanTypeName('😀'.repeat(60))).not.toBeNull();
    for (const bad of ['', '   ', 'a'.repeat(61), 'a\nb', 'a\u202eb']) expect(cleanTypeName(bad)).toBeNull();
    expect(sameTypeName(' LEASE ', 'lease')).toBe(true);
    expect(customKindOf('office-a', '1')).toMatch(/^custom_[0-9a-f]{12}$/);
    expect(customKindOf('office-a', '1')).not.toBe(customKindOf('office-b', '1'));
  });
});

describe('custom document types (MUT-2400)', () => {
  it('a typed name is saved and put on the client in one step, and offered for the next client', async () => {
    const { h } = harness();
    const [one, two] = [await client(h, 'One'), await client(h, 'Two')];
    const a = await accountant(h);
    const onOne = await link(h, one, a);
    const onTwo = await link(h, two, a);

    const made = await add(h, onOne, { name: `  ${NAME} ` });
    expect(made.status).toBe(201);
    const { kind, name } = await read(made);
    expect([kind, name]).toEqual([expect.stringMatching(/^custom_[0-9a-f]{12}$/), NAME]);
    expect((await list(h, one.on)).custom).toEqual([{ kind, name: NAME, labels: { he: NAME, ar: NAME, en: NAME }, expires: 'typical', state: 'missing', paper: null }]);
    expect((await list(h, one.on)).items.map((r: Loose) => r.kind)).toHaveLength(6);

    const offered = await read(await types(h, onTwo));
    expect(offered).toEqual({ items: [{ id: expect.any(String), name: NAME, kind, used: false }], manageUrl: 'https://makhzan.example.test/types' });
    expect((await add(h, onTwo, { typeId: offered.items[0].id })).status).toBe(201);
    expect(await customNames(h, two.on)).toEqual([NAME]);
  });

  it('the same name twice is one type', async () => {
    const { h } = harness();
    const c = await client(h);
    const on = await link(h, c, await accountant(h));
    const first = await read(await add(h, on, { name: 'Lease' }));
    const again = await add(h, on, { name: '  lEASE ' });
    expect(again.status).toBe(200);
    expect(await read(again)).toEqual(first);
    expect((await read(await types(h, on))).items).toHaveLength(1);
    expect(await customNames(h, c.on)).toEqual(['Lease']);
  });

  it('a client sees only the types used on them, and no one else’s client learns them', async () => {
    const { h } = harness();
    const [one, two] = [await client(h, 'One'), await client(h, 'Two')];
    const a = await accountant(h);
    const onOne = await link(h, one, a);
    const onTwo = await link(h, two, a);
    await add(h, onOne, { name: 'Only one' });
    await add(h, onTwo, { name: 'Only two' });
    expect(await customNames(h, one.on)).toEqual(['Only one']);
    expect(await customNames(h, two.on)).toEqual(['Only two']);
    expect(await customNames(h, onOne)).toEqual(['Only one']);
    // The list itself is the office's: an owner never reaches it.
    expect((await types(h, one.on)).status).toBe(404);
    expect((await add(h, one.on, { name: 'Mine' })).status).toBe(404);
    // Another client's kind opens nothing here.
    const theirs = (await list(h, two.on)).custom[0].kind;
    expect((await h.app.request(`/v1/business-papers/${theirs}/history`, { headers: one.on })).status).toBe(404);
    expect((await h.app.request(`/v1/business-papers/${theirs}/upload`, json(FILE, one.on))).status).toBe(404);
  });

  it('two offices on one client keep their own lists', async () => {
    const { h, storage } = harness();
    const c = await client(h);
    const [a, b] = [await accountant(h), await accountant(h)];
    const asA = await link(h, c, a);
    const asB = await link(h, c, b);
    await add(h, asA, { name: 'From A' });
    const fromB = await read(await add(h, asB, { name: 'From B' }));
    expect((await read(await types(h, asA))).items.map((t: Loose) => t.name)).toEqual(['From A']);
    expect((await read(await types(h, asB))).items.map((t: Loose) => t.name)).toEqual(['From B']);
    // The owner sees both, used for them; each office sees its own empty one only.
    expect((await customNames(h, c.on)).sort()).toEqual(['From A', 'From B']);
    expect(await customNames(h, asA)).toEqual(['From A']);
    expect(await customNames(h, asB)).toEqual(['From B']);
    const bId = (await read(await types(h, asB))).items[0].id;
    expect((await add(h, asA, { typeId: bId })).status).toBe(404);
    // Once it holds a paper it is the client's document, which every accountant of theirs reads.
    expect((await save(h, storage, c.on, fromB.kind)).status).toBe(201);
    expect((await customNames(h, asA)).sort()).toEqual(['From A', 'From B']);
  });

  it('adding needs write access to the client, an office and Makhzan on for it', async () => {
    const { h } = harness();
    const c = await client(h);
    const reader = await link(h, c, await accountant(h), false);
    expect((await add(h, reader, { name: 'Lease' })).status).toBe(403);
    expect((await types(h, reader)).status).toBe(404);
    const off = await link(h, c, await accountant(h, { on: false }));
    expect((await add(h, off, { name: 'Lease' })).status).toBe(404);
    expect((await types(h, off)).status).toBe(404);
    const solo = { who: await person(h) };
    const noOffice = await link(h, c, solo);
    expect((await add(h, noOffice, { name: 'Lease' })).status).toBe(404);
    expect(await list(h, c.on)).not.toHaveProperty('custom');
  });

  it('refuses a bad name and both or neither of name and type', async () => {
    const { h } = harness();
    const c = await client(h);
    const on = await link(h, c, await accountant(h));
    for (const body of [{ name: ' ' }, { name: 'x'.repeat(61) }, {}, { name: 'a', typeId: 'b' }]) {
      const res = await add(h, on, body);
      expect(res.status).toBe(422);
      expect((await read(res)).error.details.reason).toBe('TYPE_NAME_INVALID');
    }
  });

  it('holds at most 20 per client', async () => {
    const { h } = harness();
    const c = await client(h);
    const on = await link(h, c, await accountant(h));
    for (let i = 0; i < 20; i++) expect((await add(h, on, { name: `Type ${i}` })).status).toBe(201);
    const over = await add(h, on, { name: 'One more' });
    expect(over.status).toBe(409);
    expect((await read(over)).error.details.reason).toBe('TYPE_CAP');
    expect((await add(h, on, { name: 'type 3' })).status).toBe(200);
  });

  it('works like a fixed type: versions, share link, reminder; links apart; the name in no log, audit or push', async () => {
    const lines: string[] = [];
    const { h, storage } = harness({ lines });
    const c = await client(h);
    const on = await link(h, c, await accountant(h));
    const { kind } = await read(await add(h, on, { name: NAME }));
    expect((await save(h, storage, c.on, kind, { expiresOn: '2026-12-01' })).status).toBe(201);
    expect((await save(h, storage, c.on, kind, { expiresOn: '2026-12-01' })).status).toBe(200);
    expect((await read(await h.app.request(`/v1/business-papers/${kind}/history`, { headers: c.on }))).items).toHaveLength(1);
    expect((await h.app.request(`/v1/business-papers/${kind}/file`, { headers: on })).status).toBe(200);
    expect((await h.app.request(`/v1/business-papers/${kind}`, { method: 'DELETE', headers: c.on })).status).toBe(200);
    expect((await h.app.request(`/v1/business-papers/${kind}/restore`, { method: 'POST', headers: c.on })).status).toBe(200);

    const share = await read(await h.app.request(`/v1/business-papers/${kind}/links`, json({}, c.on)));
    expect(share.kind).toBe(kind);
    const links = await read(await h.app.request('/v1/business-papers/links', { headers: c.on }));
    expect(links.items).toEqual([]);
    expect(links.custom).toEqual([expect.objectContaining({ id: share.id, kind })]);
    const shown = await read(await h.app.request('/v1/business-paper-links/view', json({ token: share.url.split('#')[1] }, SAME_ORIGIN)));
    expect(shown.labels).toEqual({ he: NAME, ar: NAME, en: NAME });
    expect((await read(await h.app.request('/jobs/v1/business-papers/sweep', { method: 'POST', headers: JOB }))).reminded).toBe(1);
    // The push has only a position in the fixed list to name a kind by: a custom one reads as a business paper.
    expect(renderPush('business_paper_expiring', { kind: -1, days: 7 }, 'en').body).toBe('A business paper expires in 7 days');

    const audit = await h.store.audit.listByOrganization(c.profileId, 100);
    expect(audit.map((e) => e.action)).toContain('business_paper.type_added');
    expect(JSON.stringify(audit)).not.toContain('Zanzibar');
    expect(lines.join('')).toContain('business_paper_link_viewed');
    expect(lines.join('')).toContain('"kind":"custom"');
    expect(lines.join('')).not.toContain('Zanzibar');
  });

  it('a type removed in Makhzan is no longer offered; its paper stays with its name', async () => {
    const { h, storage, library } = harness();
    const [c, other] = [await client(h), await client(h, 'Other')];
    const a = await accountant(h);
    const on = await link(h, c, a);
    const onOther = await link(h, other, a);
    const { kind } = await read(await add(h, on, { name: 'Lease' }));
    await save(h, storage, c.on, kind);
    const [type] = await library.list(a.officeId);
    library.edit(a.officeId, type!.id, { removed: true });
    expect((await read(await types(h, onOther))).items).toEqual([]);
    expect((await add(h, onOther, { typeId: type!.id })).status).toBe(404);
    expect(await customNames(h, c.on)).toEqual(['Lease']);
    expect((await save(h, storage, c.on, kind)).status).toBe(200);
  });

  it('an empty type leaves a client once it is removed or Makhzan is off', async () => {
    const { h } = harness();
    const c = await client(h);
    const a = await accountant(h);
    const on = await link(h, c, a);
    const { kind } = await read(await add(h, on, { name: 'Lease' }));
    // What MUT-2398 will write when Makhzan says the type went.
    const [copy] = await h.store.businessPapers.types(c.profileId);
    await h.store.businessPapers.saveType({ ...copy!, removedAt: h.now() }, 20);
    expect(await list(h, c.on)).not.toHaveProperty('custom');
    expect((await h.app.request(`/v1/business-papers/${kind}/upload`, json(FILE, c.on))).status).toBe(404);
    await h.store.businessPapers.saveType({ ...copy!, removedAt: null }, 20);
    await h.store.entitlements.end({ organizationId: a.officeId, key: 'docs.requests', source: 'OPERATOR', sourceProvider: null, at: h.now(), audit: () => [] });
    expect(await list(h, c.on)).not.toHaveProperty('custom');
  });

  it('with no library wired nothing custom is offered', async () => {
    const { h } = harness({ library: null });
    const c = await client(h);
    const on = await link(h, c, await accountant(h));
    expect((await types(h, on)).status).toBe(404);
    expect((await add(h, on, { name: 'Lease' })).status).toBe(404);
  });

  it('answers 503 when Makhzan cannot be reached, and papers still open', async () => {
    const library = new MemoryDocumentTypeLibrary();
    const lines: string[] = [];
    const { h } = harness({ library, lines });
    const c = await client(h);
    const on = await link(h, c, await accountant(h));
    await add(h, on, { name: 'Lease' });
    library.add = async () => Promise.reject(new Error(`no answer for ${NAME}`));
    library.list = async () => Promise.reject(new Error('down'));
    expect((await add(h, on, { name: NAME })).status).toBe(503);
    expect((await types(h, on)).status).toBe(503);
    expect(await customNames(h, c.on)).toEqual(['Lease']);
    expect(lines.join('')).not.toContain('Zanzibar');
  });
});
