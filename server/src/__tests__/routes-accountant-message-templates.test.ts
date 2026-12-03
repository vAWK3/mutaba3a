import pino from 'pino';
import { describe, expect, it } from 'vitest';
import { fill } from '../accountant-messages/fill.js';
import { valuesFor } from '../accountant-messages/variables.js';
import { STARTERS } from '../accountant-messages/starters.js';
import { accountantHarness, businessOf, json, person, read, shared, type AccountantHarness, type Person } from './helpers/accountants.js';

/**
 * MUT-980 (epic MUT-977): accountant message templates, the starters, the office name and the preview. Session-only
 * routes under /v1/clients for an accountant with an ACTIVE grant; ACCOUNTANT_MESSAGES off answers 404 on all of them.
 */
const call = (h: AccountantHarness, method: string, path: string, who: Person, body?: unknown, extra: Record<string, string> = {}) =>
  h.app.request(path, body === undefined ? { method, headers: { ...who.auth, ...extra } } : json(body, { ...who.auth, ...extra }, method));

async function setup(over: { flag?: boolean; locale?: 'en' | 'ar' } = {}) {
  const h = accountantHarness({ accountantMessages: over.flag ?? true });
  const owner = await person(h, { displayName: 'Samer Haddad', ...(over.locale ? { locale: over.locale } : {}) });
  const profileId = await businessOf(h, owner, 'Haddad Studio');
  const accountant = await shared(h, owner, profileId);
  return { h, owner, profileId, accountant };
}

const BODIES = { ar: 'مرحبا {{clientName}}، فواتير {{vatPeriod}} حتى {{vatDueDate}}.', en: 'Hi {{clientName}}, receipts for {{vatPeriod}} by {{vatDueDate}}.' };

describe('the dark flag', () => {
  it('answers 404 on every route while ACCOUNTANT_MESSAGES is off', async () => {
    const { h, accountant, profileId } = await setup({ flag: false });
    const id = '00000000-0000-4000-8000-000000000001';
    for (const [m, p, b] of [
      ['GET', '/v1/clients/message-templates'],
      ['POST', '/v1/clients/message-templates', { name: 'x', bodies: { en: 'x' } }],
      ['GET', '/v1/clients/message-templates/starters'],
      ['POST', '/v1/clients/message-templates/starters/receipts/copy', {}],
      ['GET', `/v1/clients/message-templates/${id}`],
      ['PATCH', `/v1/clients/message-templates/${id}`, { name: 'x' }],
      ['POST', `/v1/clients/message-templates/${id}/archive`, {}],
      ['GET', '/v1/clients/message-settings'],
      ['PUT', '/v1/clients/message-settings', { officeName: 'x' }],
      ['POST', '/v1/clients/messages/preview', { bodies: { en: 'x' }, profileId }],
    ] as [string, string, unknown?][]) {
      expect((await call(h, m, p, accountant, b, m === 'PATCH' ? { 'if-match': '1' } : {})).status, `${m} ${p}`).toBe(404);
    }
  });
});

describe('who may use it', () => {
  it('a person with no client is 404 (not an accountant); the client\'s owner too', async () => {
    const { h, owner } = await setup();
    const loner = await person(h);
    expect((await call(h, 'GET', '/v1/clients/message-templates', loner)).status).toBe(404);
    expect((await call(h, 'GET', '/v1/clients/message-templates', owner)).status).toBe(404);
    expect((await h.app.request('/v1/clients/message-templates')).status).toBe(401);
  });
});

describe('templates: create, read, update, archive', () => {
  it('creates version 1, lists it, reads it', async () => {
    const { h, accountant } = await setup();
    const res = await call(h, 'POST', '/v1/clients/message-templates', accountant, { name: ' Receipts ', bodies: { ...BODIES, he: '   ' } });
    expect(res.status).toBe(201);
    const t = await read(res);
    expect(t).toMatchObject({ name: 'Receipts', currentVersion: 1, version: 1, bodies: BODIES, copiedFromStarter: null });
    expect((await read(await call(h, 'GET', '/v1/clients/message-templates', accountant))).items.map((i: { id: string }) => i.id)).toEqual([t.id]);
    expect(await read(await call(h, 'GET', `/v1/clients/message-templates/${t.id}`, accountant))).toMatchObject({ id: t.id, bodies: BODIES });
  });

  it('every edit adds a version; If-Match is required; a stale one is a 409; versions stay readable', async () => {
    const { h, accountant } = await setup();
    const t = await read(await call(h, 'POST', '/v1/clients/message-templates', accountant, { name: 'A', bodies: { en: 'one {{clientName}}' } }));
    expect((await call(h, 'PATCH', `/v1/clients/message-templates/${t.id}`, accountant, { name: 'B' })).status).toBe(422);
    const ok = await call(h, 'PATCH', `/v1/clients/message-templates/${t.id}`, accountant, { bodies: { en: 'two', he: 'שתיים' } }, { 'if-match': '1' });
    expect(ok.status).toBe(200);
    expect(await read(ok)).toMatchObject({ currentVersion: 2, version: 2, bodies: { en: 'two', he: 'שתיים' } });
    const stale = await call(h, 'PATCH', `/v1/clients/message-templates/${t.id}`, accountant, { name: 'C' }, { 'if-match': '1' });
    expect(stale.status).toBe(409);
    expect((await read(stale)).error).toMatchObject({ code: 'CONFLICT', details: { reason: 'VERSION_MISMATCH', currentVersion: 2 } });
    expect(await read(await call(h, 'GET', `/v1/clients/message-templates/${t.id}?version=1`, accountant))).toMatchObject({ version: 1, currentVersion: 2, bodies: { en: 'one {{clientName}}' } });
    expect((await call(h, 'GET', `/v1/clients/message-templates/${t.id}?version=9`, accountant)).status).toBe(404);
    expect((await call(h, 'PATCH', `/v1/clients/message-templates/${t.id}`, accountant, {}, { 'if-match': '2' })).status).toBe(422);
  });

  it('archiving hides it from the list; a repeat is 204; edits then 404', async () => {
    const { h, accountant } = await setup();
    const t = await read(await call(h, 'POST', '/v1/clients/message-templates', accountant, { name: 'A', bodies: { en: 'x' } }));
    expect((await call(h, 'POST', `/v1/clients/message-templates/${t.id}/archive`, accountant, {})).status).toBe(204);
    expect((await call(h, 'POST', `/v1/clients/message-templates/${t.id}/archive`, accountant, {})).status).toBe(204);
    expect((await read(await call(h, 'GET', '/v1/clients/message-templates', accountant))).items).toEqual([]);
    expect((await call(h, 'PATCH', `/v1/clients/message-templates/${t.id}`, accountant, { name: 'x' }, { 'if-match': '1' })).status).toBe(404);
  });

  it('another accountant\'s template is a 404 on every route, never a 403', async () => {
    const { h, accountant } = await setup();
    const owner2 = await person(h);
    const profile2 = await businessOf(h, owner2, 'Other Co');
    const other = await shared(h, owner2, profile2);
    const t = await read(await call(h, 'POST', '/v1/clients/message-templates', accountant, { name: 'Mine', bodies: { en: 'secret' } }));
    expect((await call(h, 'GET', `/v1/clients/message-templates/${t.id}`, other)).status).toBe(404);
    expect((await call(h, 'PATCH', `/v1/clients/message-templates/${t.id}`, other, { name: 'x' }, { 'if-match': '1' })).status).toBe(404);
    expect((await call(h, 'POST', `/v1/clients/message-templates/${t.id}/archive`, other, {})).status).toBe(404);
    expect((await read(await call(h, 'GET', '/v1/clients/message-templates', other))).items).toEqual([]);
    expect((await call(h, 'POST', '/v1/clients/messages/preview', other, { templateId: t.id, profileId: profile2 })).status).toBe(404);
  });

  it('refuses an empty body, an unknown variable, an amount, and a body over 1000 characters', async () => {
    const { h, accountant } = await setup();
    const post = (bodies: unknown) => call(h, 'POST', '/v1/clients/message-templates', accountant, { name: 'x', bodies });
    const empty = await post({ en: '   ' });
    expect(empty.status).toBe(422);
    expect((await read(empty)).error.code).toBe('EMPTY_BODY');
    const unknown = await post({ en: 'Hi {{clientName}} {{favouriteColour}}' });
    expect(unknown.status).toBe(422);
    expect((await read(unknown)).error).toMatchObject({ code: 'UNKNOWN_VARIABLE', details: { locale: 'en', names: ['favouriteColour'] } });
    const amount = await post({ ar: 'عليك 200 شيكل' });
    expect(amount.status).toBe(422);
    expect((await read(amount)).error.code).toBe('AMOUNT_NOT_ALLOWED');
    expect((await post({ en: 'Pay ₪500' })).status).toBe(422);
    expect((await post({ en: 'x'.repeat(1001) })).status).toBe(422);
    expect((await post({ en: 'x'.repeat(1000) })).status).toBe(201);
    expect((await call(h, 'POST', '/v1/clients/message-templates', accountant, { name: '', bodies: { en: 'x' } })).status).toBe(422);
    expect((await call(h, 'PATCH', `/v1/clients/message-templates/${(await read(await post({ en: 'ok' }))).id}`, accountant, { bodies: { en: 'Pay $20' } }, { 'if-match': '1' })).status).toBe(422);
  });
});

describe('starters', () => {
  it('lists the six, and copies one into an owned template', async () => {
    const { h, accountant } = await setup();
    const list = await read(await call(h, 'GET', '/v1/clients/message-templates/starters', accountant));
    expect(list.items.map((s: { key: string }) => s.key)).toEqual(STARTERS.map((s) => s.key));
    expect(list.items[0]).toMatchObject({ key: 'receipts', bodies: STARTERS[0]!.bodies });
    expect(list.items[0].meta).toBeUndefined();
    const copy = await call(h, 'POST', '/v1/clients/message-templates/starters/receipts/copy', accountant, {});
    expect(copy.status).toBe(201);
    const t = await read(copy);
    expect(t).toMatchObject({ name: STARTERS[0]!.name.en, copiedFromStarter: 'receipts', currentVersion: 1, bodies: STARTERS[0]!.bodies });
    expect((await read(await call(h, 'GET', '/v1/clients/message-templates', accountant))).items).toHaveLength(1);
    const named = await read(await call(h, 'POST', '/v1/clients/message-templates/starters/holiday/copy', accountant, { name: 'Eid' }));
    expect(named.name).toBe('Eid');
    expect((await call(h, 'POST', '/v1/clients/message-templates/starters/nope/copy', accountant, {})).status).toBe(404);
    // The copy is the accountant's: editing it leaves the starter alone.
    await call(h, 'PATCH', `/v1/clients/message-templates/${t.id}`, accountant, { bodies: { en: 'mine' } }, { 'if-match': '1' });
    expect((await read(await call(h, 'GET', '/v1/clients/message-templates/starters', accountant))).items[0].bodies).toEqual(STARTERS[0]!.bodies);
  });

  it('every starter saves as it stands (the save guards accept the seeded copy)', async () => {
    const { h, accountant } = await setup();
    for (const s of STARTERS) expect((await call(h, 'POST', '/v1/clients/message-templates', accountant, { name: s.key, bodies: s.bodies })).status, s.key).toBe(201);
  });
});

describe('the office name', () => {
  it('none, set, cleared', async () => {
    const { h, accountant } = await setup();
    expect(await read(await call(h, 'GET', '/v1/clients/message-settings', accountant))).toEqual({ officeName: null });
    expect(await read(await call(h, 'PUT', '/v1/clients/message-settings', accountant, { officeName: '  Hadi & Co ' }))).toEqual({ officeName: 'Hadi & Co' });
    expect(await read(await call(h, 'GET', '/v1/clients/message-settings', accountant))).toEqual({ officeName: 'Hadi & Co' });
    expect(await read(await call(h, 'PUT', '/v1/clients/message-settings', accountant, { officeName: '' }))).toEqual({ officeName: null });
    expect((await call(h, 'PUT', '/v1/clients/message-settings', accountant, { officeName: 'x'.repeat(81) })).status).toBe(422);
  });
});

describe('preview', () => {
  async function withVat(over: { locale?: 'en' | 'ar' } = {}) {
    const s = await setup(over);
    await s.h.store.vatPeriods.setKind({ organizationId: s.profileId, kind: 'BIMONTHLY', userId: s.accountant.userId, at: s.h.now(), audit: [] });
    return s;
  }
  const preview = (s: Awaited<ReturnType<typeof setup>>, body: Record<string, unknown>) => call(s.h, 'POST', '/v1/clients/messages/preview', s.accountant, { profileId: s.profileId, ...body });

  it('fills the message as the client would read it, and equals what fill gives for the same client', async () => {
    const s = await withVat();
    await call(s.h, 'PUT', '/v1/clients/message-settings', s.accountant, { officeName: 'Hadi Office' });
    const res = await preview(s, { bodies: { en: 'Hi {{clientName}} of {{businessName}}, {{vatPeriod}} due {{vatDueDate}}. {{accountantName}}, {{officeName}}' } });
    expect(res.status).toBe(200);
    const got = await read(res);
    const expected = fill('Hi {{clientName}} of {{businessName}}, {{vatPeriod}} due {{vatDueDate}}. {{accountantName}}, {{officeName}}', valuesFor({
      locale: 'en', clientName: 'Samer Haddad', businessName: 'Haddad Studio', accountantName: 'Hadi Accountant', officeName: 'Hadi Office',
      vat: { kind: 'BIMONTHLY', country: null, latest: null }, timezone: 'Asia/Jerusalem', now: s.h.now(),
    }));
    expect(got).toEqual({ locale: 'en', text: expected.text, missing: [] });
    expect(got.text).toContain('Samer Haddad');
    expect(got.text).toContain('September - October');
    expect(got.text).toContain('15 November');
  });

  it('reads in the owner\'s language, else the first language the message has', async () => {
    const s = await withVat({ locale: 'ar' });
    const both = await read(await preview(s, { bodies: BODIES }));
    expect(both.locale).toBe('ar');
    expect(both.text).toContain('أيلول - تشرين الأول');
    expect(both.text).toContain('15 تشرين الثاني');
    const enOnly = await read(await preview(s, { bodies: { en: 'Hi {{clientName}}' } }));
    expect(enOnly.locale).toBe('en');
    expect((await read(await preview(s, { bodies: BODIES, locale: 'en' }))).locale).toBe('en');
  });

  it('drops what it can\'t fill and lists it: the office name, and the VAT values of a client who files none', async () => {
    const s = await setup();
    const got = await read(await preview(s, { bodies: { en: 'Hi {{clientName}}, from {{officeName}}, for {{vatPeriod}} by {{vatDueDate}}.' } }));
    expect(got.missing).toEqual(['officeName', 'vatPeriod', 'vatDueDate']);
    expect(got.text).not.toMatch(/\{\{|\}\}/);
    expect(got.text).toContain('Samer Haddad');
  });

  it('previews a stored template, at a version, equal to the same text sent as bodies', async () => {
    const s = await withVat();
    const t = await read(await call(s.h, 'POST', '/v1/clients/message-templates', s.accountant, { name: 'A', bodies: { en: 'v1 {{clientName}}' } }));
    await call(s.h, 'PATCH', `/v1/clients/message-templates/${t.id}`, s.accountant, { bodies: { en: 'v2 {{vatPeriod}}' } }, { 'if-match': '1' });
    expect((await read(await preview(s, { templateId: t.id }))).text).toContain('v2 ');
    const v1 = await read(await preview(s, { templateId: t.id, version: 1 }));
    expect(v1).toEqual(await read(await preview(s, { bodies: { en: 'v1 {{clientName}}' } })));
  });

  it('needs bodies or a templateId, not both', async () => {
    const s = await setup();
    expect((await preview(s, {})).status).toBe(422);
    expect((await preview(s, { bodies: { en: 'x' }, templateId: '00000000-0000-4000-8000-000000000001' })).status).toBe(422);
    expect((await preview(s, { bodies: { en: '  ' } })).status).toBe(422);
    expect((await preview(s, { bodies: { en: '{{nope}}' } })).status).toBe(422);
  });

  it('a profile the accountant has no ACTIVE grant on is a 404, and so is a revoked one', async () => {
    const s = await setup();
    const strangerOwner = await person(s.h);
    const strangerProfile = await businessOf(s.h, strangerOwner, 'Not mine');
    expect((await call(s.h, 'POST', '/v1/clients/messages/preview', s.accountant, { bodies: { en: 'x' }, profileId: strangerProfile })).status).toBe(404);
    const grants = await s.h.store.accountantGrants.listForAccountant(s.accountant.userId);
    const res = await s.h.app.request(`/v1/profiles/${s.profileId}/accountants/${grants[0]!.id}`, { method: 'DELETE', headers: s.owner.auth });
    expect(res.status).toBeLessThan(300);
    expect((await preview(s, { bodies: { en: 'x' } })).status).toBe(404);
    // ... and with no client left the templates are gone from view, too
    expect((await call(s.h, 'GET', '/v1/clients/message-templates', s.accountant)).status).toBe(404);
  });

  it('preview refuses nothing about amounts (the accountant is still typing), but save does', async () => {
    const s = await setup();
    expect((await preview(s, { bodies: { en: 'Pay ₪500' } })).status).toBe(200);
  });
});

describe('the text is never logged', () => {
  it('a create, an edit and a preview write no body to the log', async () => {
    const lines: string[] = [];
    const logger = pino({ level: 'trace' }, { write: (line: string) => void lines.push(line) });
    const h = accountantHarness({ accountantMessages: true, logger });
    const owner = await person(h);
    const profileId = await businessOf(h, owner);
    const accountant = await shared(h, owner, profileId);
    const secret = 'zq-secret-body-text-81734';
    const t = await read(await call(h, 'POST', '/v1/clients/message-templates', accountant, { name: 'A', bodies: { en: `Hi ${secret}` } }));
    await call(h, 'PATCH', `/v1/clients/message-templates/${t.id}`, accountant, { bodies: { en: `again ${secret}` } }, { 'if-match': '1' });
    await call(h, 'POST', '/v1/clients/messages/preview', accountant, { bodies: { en: `${secret}` }, profileId });
    expect(lines.length).toBeGreaterThan(0);
    expect(lines.join('\n')).not.toContain(secret);
  });
});
