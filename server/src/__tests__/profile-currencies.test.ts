import { describe, expect, it } from 'vitest';
import { IL_PACK } from '../jurisdictions/il/index.js';
import { coreRules } from '../jurisdictions/core.js';
import { rulesFor } from '../issuing/rules.js';
import { chosenCurrencies } from '../money.js';
import { harness, json, person, read, type Harness, type Person } from './helpers/oauth-agent.js';

/** MUT-2773: the currencies a business works with, chosen with its default. */
let seq = 0;
const as = (p: Person, extra: Record<string, string> = {}) => ({ ...p.cookie, 'idempotency-key': `mut2773-test-key-${++seq}`, ...extra });
const create = async (h: Harness, p: Person, body: Record<string, unknown>) => h.app.request('/v1/profiles', json({ name: 'Cedar', type: 'BUSINESS', defaultCurrency: 'ILS', timezone: 'Asia/Hebron', ...body }, as(p)));
const patch = async (h: Harness, p: Person, id: string, version: number, body: Record<string, unknown>) =>
  h.app.request(`/v1/profiles/${id}`, { ...json(body, as(p, { 'if-match': `"${version}"` })), method: 'PATCH' });

describe('chosenCurrencies', () => {
  it('keeps the default, in the supported order; an empty choice stays empty', () => {
    expect(chosenCurrencies(['JOD', 'USD', 'JOD'], 'ILS')).toEqual(['ILS', 'USD', 'JOD']);
    expect(chosenCurrencies([], 'ILS')).toEqual([]);
  });
});

describe('a business profile’s currencies', () => {
  it('a business made without a choice was never asked; with one, the default is added', async () => {
    const h = harness();
    const p = await person(h);
    expect((await read(await create(h, p, {}))).currencies).toEqual([]);
    expect((await read(await create(h, p, { name: 'Olive', currencies: ['JOD'] }))).currencies).toEqual(['ILS', 'JOD']);
  });

  it('refuses a choice on a personal profile and an unsupported or empty one', async () => {
    const h = harness();
    const p = await person(h);
    expect((await create(h, p, { type: 'PERSONAL', currencies: ['USD'] })).status).toBe(422);
    expect((await create(h, p, { currencies: ['CHF'] })).status).toBe(422);
    expect((await create(h, p, { currencies: [] })).status).toBe(422);
  });

  it('is changed later, and a new default joins the choice', async () => {
    const h = harness();
    const p = await person(h);
    const made = await read(await create(h, p, { currencies: ['USD'] }));
    const changed = await read(await patch(h, p, made.id as string, made.version as number, { currencies: ['EUR'] }));
    expect(changed.profile).toMatchObject({ currencies: ['ILS', 'EUR'] });
    const redefaulted = await read(await patch(h, p, made.id as string, (changed.profile as { version: number }).version, { defaultCurrency: 'JOD' }));
    expect(redefaulted.profile).toMatchObject({ defaultCurrency: 'JOD', currencies: ['ILS', 'EUR', 'JOD'] });
  });
});

describe('the issuing currencies offered', () => {
  const abroad = () => coreRules('PS', { timezone: 'Asia/Hebron', defaultCurrency: 'ILS' });
  const offered = (chosen: string[]) => rulesFor('PS', ['PS'], abroad, false, false, false, undefined, chosen).rules!.currency.issuing;

  it('are the chosen ones and the default under the core rules, all of them when never asked', () => {
    expect(offered(['JOD'])).toEqual(['ILS', 'JOD']);
    expect(offered([])).toEqual(['ILS', 'USD', 'EUR', 'JOD', 'GBP', 'EGP', 'LBP', 'KWD']);
    expect(offered(['KWD', 'GBP'])).toEqual(['ILS', 'GBP', 'KWD']);
  });

  it('do not change in Israel', () => {
    expect(rulesFor('IL', ['IL'], () => IL_PACK, true, false, false, undefined, ['ILS']).rules!.currency.issuing).toEqual(['ILS', 'USD', 'EUR', 'JOD']);
  });
});

describe('MUT-2421: a business in one of the four new currencies', () => {
  it.each(['GBP', 'EGP', 'LBP', 'KWD'])('is made with %s as its own', async (code) => {
    const h = harness();
    const p = await person(h);
    const res = await create(h, p, { defaultCurrency: code, currencies: [code] });
    expect(res.status).toBe(201);
    expect(await read(res)).toMatchObject({ defaultCurrency: code, currencies: [code] });
  });
});
