import { describe, expect, it } from 'vitest';
import { ISSUER_LOGO_MAX_BYTES, renderIssuedWithLogo } from '../routes/issuing.js';
import type { IssuedDocumentRecord } from '../repositories/ports.js';
import { ADMIN, issuingHarness, businessOf, idem, json, person, read, shared, type AccountantHarness } from './helpers/accountants.js';

/**
 * MUT-1633 (ADR-495): the letterhead's data. The accent, the signer's name and the sign-by-hand line save with the
 * defaults (an older client that sends none keeps them); the signature and stamp images mirror the logo's routes; each
 * issued document freezes all of them in its issuer JSON.
 */
const ISSUER = { legalName: 'Barmajiyat Ltd.', vatId: '123456782', dealerType: 'COMPANY', city: 'Nazareth', address: 'Main St 1', phone: '0501234567' };
/** What an older phone build sends: no accent, no signer, no line. */
const OLD_DEFAULTS = { documentStyle: 'MODERN', ink: 'BLACK', defaultLanguage: 'he', pricesIncludeVat: false };
const PNG_2 = new Uint8Array(Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGP4z8AAAAMBAQDJ/pLvAAAAAElFTkSuQmCC', 'base64'));
const PNG = new Uint8Array(Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64'));

async function profile(h: AccountantHarness) {
  const owner = await person(h);
  expect((await h.app.request(`/admin/v1/users/${owner.userId}/features/invoicing`, { method: 'PUT', headers: ADMIN })).status).toBe(200);
  const profileId = await businessOf(h, owner, 'Barmajiyat');
  const on = owner.on(profileId);
  const customer = await read(await h.app.request('/v1/customers', json({ name: 'Acme Digital Ltd.' }, { ...on, ...idem() })));
  const body = { docType: 'TAX_INVOICE', documentDate: '2026-11-05', currency: 'ILS', language: 'he', customerId: customer.id, lines: [{ description: 'פיתוח Flutter', kind: 'SERVICE', quantity: '1', unitPrice: '1000.00' }] };
  return { owner, profileId, on, body };
}

/** The details saved and the numbering answered: ready to issue. Returns the details' version. */
async function ready(h: AccountantHarness, on: Record<string, string>): Promise<number> {
  const details = await read(await h.app.request('/v1/issuer', json(ISSUER, on, 'PUT')));
  await h.app.request('/v1/issuing/numbering', json({ alreadyIssuing: false }, on, 'PUT'));
  return details.version;
}

const defaults = (h: AccountantHarness, on: Record<string, string>, body: Record<string, unknown>, version: number) =>
  h.app.request('/v1/issuer/defaults', json(body, { ...on, 'if-match': String(version) }, 'PUT'));
const putImage = (h: AccountantHarness, on: Record<string, string>, path: string, bytes: Uint8Array, type = 'image/png', headers: Record<string, string> = {}) =>
  h.app.request(path, { method: 'PUT', headers: { ...on, 'content-type': type, ...headers }, body: bytes });
const setup = async (h: AccountantHarness, on: Record<string, string>) => read(await h.app.request('/v1/issuing/setup', { headers: on }));
const issue = async (h: AccountantHarness, w: Awaited<ReturnType<typeof profile>>) => read(await h.app.request('/v1/issued-documents', json(w.body, { ...w.on, ...idem() })));

describe('letterhead data (MUT-1633)', () => {
  it('AC2: the accent, signer and line save with the defaults; an older client that sends none keeps them', async () => {
    const h = issuingHarness();
    const w = await profile(h);
    const version = await ready(h, w.on);
    const before = await read(await h.app.request('/v1/issuer', { headers: w.on }));
    expect(before).toMatchObject({ accent: null, signLine: false, signerName: null });

    const saved = await read(await defaults(h, w.on, { ...OLD_DEFAULTS, accent: 'violet', signLine: true, signerName: ' Basel Sader ' }, version));
    expect(saved).toMatchObject({ accent: 'violet', signLine: true, signerName: 'Basel Sader' });
    expect(await read(await h.app.request('/v1/issuer', { headers: w.on }))).toMatchObject({ accent: 'violet', signLine: true, signerName: 'Basel Sader' });

    // An older phone build: none of the three fields, all three kept.
    const old = await read(await defaults(h, w.on, OLD_DEFAULTS, saved.version));
    expect(old).toMatchObject({ accent: 'violet', signLine: true, signerName: 'Basel Sader', documentStyle: 'MODERN' });
    // Saving the business details keeps them too.
    const renamed = await read(await h.app.request('/v1/issuer', json({ ...ISSUER, legalName: 'Barmajiyat Software Ltd.' }, { ...w.on, 'if-match': String(old.version) }, 'PUT')));
    expect(renamed).toMatchObject({ accent: 'violet', signLine: true, signerName: 'Basel Sader' });

    // Null clears the accent back to the style's default; an empty name clears the name.
    const cleared = await read(await defaults(h, w.on, { ...OLD_DEFAULTS, accent: null, signLine: false, signerName: '' }, renamed.version));
    expect(cleared).toMatchObject({ accent: null, signLine: false, signerName: null });
  });

  it('AC2: refuses an accent outside the presets and a signer name past 80 characters', async () => {
    const h = issuingHarness();
    const w = await profile(h);
    const version = await ready(h, w.on);
    expect((await defaults(h, w.on, { ...OLD_DEFAULTS, accent: 'red' }, version)).status).toBe(422);
    expect((await defaults(h, w.on, { ...OLD_DEFAULTS, accent: '#1B3A8C' }, version)).status).toBe(422);
    expect((await defaults(h, w.on, { ...OLD_DEFAULTS, signerName: 'א'.repeat(81) }, version)).status).toBe(422);
    expect((await defaults(h, w.on, { ...OLD_DEFAULTS, signerName: 'א'.repeat(80) }, version)).status).toBe(200);
  });

  for (const { kind, path, other, has } of [
    { kind: 'signature', path: '/v1/issuer/signature', other: '/v1/issuer/stamp', has: 'hasSignature' },
    { kind: 'stamp', path: '/v1/issuer/stamp', other: '/v1/issuer/signature', has: 'hasStamp' },
  ] as const) {
    it(`AC3: the ${kind} image: PNG or JPEG by its own bytes, at most 256 KB, read back, removed for new documents only`, async () => {
      const h = issuingHarness();
      const w = await profile(h);
      expect((await h.app.request(path, { headers: w.on })).status).toBe(404);
      const svg = await putImage(h, w.on, path, new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg"/>'));
      expect(svg.status).toBe(422);
      expect((await read(svg)).error.details).toMatchObject({ reason: 'NOT_AN_IMAGE' });
      expect((await putImage(h, w.on, path, PNG.slice(0, 40))).status).toBe(422);
      // Looks whole but its pixels are broken: the engine's trial print refuses it.
      expect((await putImage(h, w.on, path, new Uint8Array([...PNG.slice(0, 33), 0, 0, 0, 0, ...PNG.slice(-12)]))).status).toBe(422);
      expect((await putImage(h, w.on, path, new Uint8Array(ISSUER_LOGO_MAX_BYTES + 1).fill(0x89))).status).toBe(413);

      expect((await putImage(h, w.on, path, PNG)).status).toBe(204);
      const got = await h.app.request(path, { headers: w.on });
      expect(got.status).toBe(200);
      expect(got.headers.get('content-type')).toBe('image/png');
      expect(new Uint8Array(await got.arrayBuffer())).toEqual(PNG);
      expect(await setup(h, w.on)).toMatchObject({ [has]: true, hasLogo: false });
      // Wrong kind: the other slot is still empty, and this image never reads as the other kind.
      expect((await h.app.request(other, { headers: w.on })).status).toBe(404);
      const id = (await h.store.issuing.getSetup(w.profileId))?.[kind === 'signature' ? 'signatureId' : 'stampId'];
      expect(await h.store.issuing.getSignImage(w.profileId, kind === 'signature' ? 'stamp' : 'signature', id!)).toBeNull();

      expect((await h.app.request(path, { method: 'DELETE', headers: w.on })).status).toBe(204);
      expect((await h.app.request(path, { headers: w.on })).status).toBe(404);
      expect((await setup(h, w.on))[has]).toBe(false);
      // The row stays for the documents that print it.
      expect(await h.store.issuing.getSignImage(w.profileId, kind, id!)).toMatchObject({ kind });
    }, 30_000);

    it(`AC3: the ${kind} image refuses a stale If-Match with 409`, async () => {
      const h = issuingHarness();
      const w = await profile(h);
      // No details yet: any version is stale.
      expect((await putImage(h, w.on, path, PNG, 'image/png', { 'if-match': '1' })).status).toBe(409);
      const version = await ready(h, w.on);
      const stale = await putImage(h, w.on, path, PNG, 'image/png', { 'if-match': String(version + 1) });
      expect(stale.status).toBe(409);
      expect((await read(stale)).error.details).toMatchObject({ reason: 'VERSION_MISMATCH', currentVersion: version });
      expect((await h.app.request(path, { method: 'DELETE', headers: { ...w.on, 'if-match': String(version + 1) } })).status).toBe(409);
      expect((await putImage(h, w.on, path, PNG, 'image/png', { 'if-match': String(version) })).status).toBe(204);
      expect((await h.app.request(path, { method: 'DELETE', headers: { ...w.on, 'if-match': String(version) } })).status).toBe(204);
    });
  }

  it('AC4: an issued document freezes the accent, signature, stamp, signer and line; a later change touches only new ones', async () => {
    const h = issuingHarness();
    const w = await profile(h);
    const version = await ready(h, w.on);
    await defaults(h, w.on, { ...OLD_DEFAULTS, accent: 'wine', signLine: true, signerName: 'Basel Sader' }, version);
    expect((await putImage(h, w.on, '/v1/issuer/signature', PNG)).status).toBe(204);
    expect((await putImage(h, w.on, '/v1/issuer/stamp', PNG)).status).toBe(204);
    const { signatureId, stampId } = (await h.store.issuing.getSetup(w.profileId))!;

    const doc = await issue(h, w);
    expect(doc.issuer).toMatchObject({ accent: 'wine', signLine: true, signatureId, stampId, signerName: 'Basel Sader' });

    // Without a stamp: the key is absent, the rest stays.
    await h.app.request('/v1/issuer/stamp', { method: 'DELETE', headers: w.on });
    const noStamp = await issue(h, w);
    expect(noStamp.issuer).toMatchObject({ accent: 'wine', signLine: true, signatureId, signerName: 'Basel Sader' });
    expect(noStamp.issuer.stampId).toBeUndefined();

    // Without a signature the signer's name has nothing to sit under: neither is frozen.
    await h.app.request('/v1/issuer/signature', { method: 'DELETE', headers: w.on });
    const unsigned = await issue(h, w);
    expect(unsigned.issuer.signatureId).toBeUndefined();
    expect(unsigned.issuer.signerName).toBeUndefined();

    // The first document keeps what it was issued with.
    const first = await read(await h.app.request(`/v1/issued-documents/${doc.id}`, { headers: w.on }));
    expect(first.issuer).toMatchObject({ accent: 'wine', signatureId, stampId });
  });

  it('MUT-1618: a copy loads the signature and stamp its snapshot names, not the profile’s current ones', async () => {
    const h = issuingHarness();
    const w = await profile(h);
    const version = await ready(h, w.on);
    await defaults(h, w.on, { ...OLD_DEFAULTS, signLine: true, signerName: 'Basel Sader' }, version);
    expect((await putImage(h, w.on, '/v1/issuer/signature', PNG)).status).toBe(204);
    expect((await putImage(h, w.on, '/v1/issuer/stamp', PNG)).status).toBe(204);
    const doc = await issue(h, w);
    // The profile moves on: a new signature, no stamp.
    expect((await putImage(h, w.on, '/v1/issuer/signature', PNG_2)).status).toBe(204);
    await h.app.request('/v1/issuer/stamp', { method: 'DELETE', headers: w.on });

    const seen: Array<{ signatureImage?: Uint8Array | null; stampImage?: Uint8Array | null }> = [];
    const spy = async (_d: IssuedDocumentRecord, o: { signatureImage?: Uint8Array | null; stampImage?: Uint8Array | null }) => {
      seen.push(o);
      return new Uint8Array();
    };
    const record = (await h.store.issuing.getById(w.profileId, doc.id))!;
    await renderIssuedWithLogo(h.store, null, spy as never, record, { mark: 'COPY', originalNumber: null });
    expect(Buffer.from(seen[0]!.signatureImage!)).toEqual(Buffer.from(PNG));
    expect(Buffer.from(seen[0]!.stampImage!)).toEqual(Buffer.from(PNG));

    // A document from before the images (no snapshot keys) loads none, though the profile has a signature now.
    const bare = Object.fromEntries(Object.entries(record.issuer).filter(([key]) => key !== 'signatureId' && key !== 'stampId'));
    const old: IssuedDocumentRecord = { ...record, issuer: bare };
    await renderIssuedWithLogo(h.store, null, spy as never, old, { mark: 'COPY', originalNumber: null });
    expect(seen[1]).toMatchObject({ signatureImage: null, stampImage: null });
  }, 30_000);

  it('AC4: with no accent picked, a document takes the style’s default, or blue while an older phone set BLUE ink', async () => {
    const h = issuingHarness();
    const w = await profile(h);
    const version = await ready(h, w.on);
    const modern = await read(await defaults(h, w.on, OLD_DEFAULTS, version));
    expect((await issue(h, w)).issuer).toMatchObject({ accent: 'green', signLine: false });
    const minimal = await read(await defaults(h, w.on, { ...OLD_DEFAULTS, documentStyle: 'MINIMAL' }, modern.version));
    expect((await issue(h, w)).issuer.accent).toBe('graphite');
    await defaults(h, w.on, { ...OLD_DEFAULTS, documentStyle: 'MINIMAL', ink: 'BLUE' }, minimal.version);
    expect((await issue(h, w)).issuer.accent).toBe('blue');
  });

  it('an accountant reads the images but changes none of them', async () => {
    const h = issuingHarness();
    const w = await profile(h);
    expect((await putImage(h, w.on, '/v1/issuer/signature', PNG)).status).toBe(204);
    const accountant = await shared(h, w.owner, w.profileId);
    const on = accountant.on(w.profileId);
    expect((await h.app.request('/v1/issuer/signature', { headers: on })).status).toBe(200);
    expect((await putImage(h, on, '/v1/issuer/stamp', PNG)).status).toBe(403);
    expect((await h.app.request('/v1/issuer/signature', { method: 'DELETE', headers: on })).status).toBe(403);
  });
});

describe('damaged pictures (MUT-2838)', () => {
  it('MUT-2838: logo, signature and stamp answer 422 to a PNG whose picture data is damaged', async () => {
    const h = issuingHarness();
    const w = await profile(h);
    // A whole PNG by its chunks, with the compressed pixels overwritten.
    const damaged = new Uint8Array(PNG_2);
    damaged.fill(0xaa, PNG_2.indexOf(0x78, 33), damaged.length - 16);
    for (const path of ['/v1/issuer/logo', '/v1/issuer/signature', '/v1/issuer/stamp']) {
      expect((await putImage(h, w.on, path, damaged)).status, path).toBe(422);
      expect((await putImage(h, w.on, path, PNG_2)).status, path).toBe(204);
    }
  });
});
