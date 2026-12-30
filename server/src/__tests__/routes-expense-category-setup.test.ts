import { describe, expect, it } from 'vitest';
import { GENERAL_PRESET } from '../expenses/presets.js';
import { accountantHarness, businessOf, idem, json, person, read, shared, type AccountantHarness, type Loose, type Person } from './helpers/accountants.js';

/**
 * MUT-2136 (ADR-648): Employee expenses, category groups and icons, templates, the offers an existing profile gets and
 * the categories review (setup and Get started). Server half; the clients land with MUT-2138/2139/2203/2205.
 */
const OLD_GENERAL = GENERAL_PRESET.filter((t) => t.key !== 'employee_expenses').map((t) => ({ name: t.key === 'salaries' ? 'معاشات' : t.name, color: t.color }));

async function business(options: { categorySetup?: boolean; seed?: Array<{ name: string; color: string | null }> } = {}) {
  const h = accountantHarness(options.categorySetup ? { categorySetup: true } : {});
  const owner = await person(h);
  const profileId = await businessOf(h, owner);
  // A profile seeded before MUT-2136: the old general list, Salaries in its old Arabic.
  if (options.seed) await h.store.expenseCategories.seed(profileId, options.seed, h.now());
  return { h, owner, profileId };
}

const list = async (h: AccountantHarness, p: Person, profileId: string, lang = 'en') => (await read(await h.app.request('/v1/expense-categories?includeArchived=true', { headers: { ...p.on(profileId), 'accept-language': lang } }))).items as Loose[];
const offers = (h: AccountantHarness, p: Person, profileId: string, lang = 'en') => h.app.request('/v1/expense-categories/offers', { headers: { ...p.on(profileId), 'accept-language': lang } });
const template = (body: Loose, key: string) => (body.templates as Loose[]).find((t) => t.key === key);
const apply = (h: AccountantHarness, p: Person, profileId: string, entries: string[], key = idem()) => h.app.request('/v1/expense-categories/offers/apply', json({ entries }, { ...p.on(profileId), ...key }));
const review = (h: AccountantHarness, p: Person, profileId: string, body: Record<string, unknown>, key = idem()) => h.app.request('/v1/expense-categories/review', json(body, { ...p.on(profileId), ...key }));

describe('Employee expenses and groups (AC1, AC3)', () => {
  it('a new business profile has Employee expenses after Salaries, every category with its group and icon', async () => {
    const { h, owner, profileId } = await business();
    const items = await list(h, owner, profileId, 'ar');
    expect(items.map((c) => c.presetKey)).toEqual(GENERAL_PRESET.map((t) => t.key));
    expect(items.find((c) => c.presetKey === 'salaries')).toMatchObject({ name: 'رواتب وأجور', group: { key: 'workers', name: 'الموظفون', order: 2 }, icon: 'employees' });
    expect(items.find((c) => c.presetKey === 'employee_expenses')).toMatchObject({ name: 'مصاريف الموظفين', group: { key: 'workers' } });
    expect(items.find((c) => c.presetKey === 'other')).toMatchObject({ group: { key: 'other', order: 11 }, icon: 'tag' });
  });

  it('a typed category is in Other unless it names a group; a stored معاشات still reads as Salaries', async () => {
    const { h, owner, profileId } = await business({ seed: OLD_GENERAL });
    const typed = await read(await h.app.request('/v1/expense-categories', json({ name: 'Coffee' }, { ...owner.on(profileId), ...idem() })));
    expect(typed).toMatchObject({ group: { key: 'other' }, icon: 'tag' });
    const grouped = await read(await h.app.request('/v1/expense-categories', json({ name: 'Shears', groupKey: 'upkeep' }, { ...owner.on(profileId), ...idem() })));
    expect(grouped).toMatchObject({ group: { key: 'upkeep', name: 'Farm upkeep' }, icon: 'tools' });
    expect((await h.app.request('/v1/expense-categories', json({ name: 'X', groupKey: 'legal' }, { ...owner.on(profileId), ...idem() }))).status).toBe(422);
    expect((await list(h, owner, profileId, 'en')).find((c) => c.presetKey === 'salaries')).toMatchObject({ name: 'Salaries', group: { key: 'workers' } });
  });

  it('a taken name answers 409 with the category that holds it, across languages (AC8)', async () => {
    const { h, owner, profileId } = await business();
    const items = await list(h, owner, profileId);
    for (const name of ['feed', 'Salaries', 'שכר']) {
      if (name === 'feed') await h.app.request('/v1/expense-categories', json({ name: 'Feed' }, { ...owner.on(profileId), ...idem() }));
      const res = await h.app.request('/v1/expense-categories', json({ name }, { ...owner.on(profileId), ...idem() }));
      expect(res.status).toBe(409);
      const { details } = (await read(res)).error;
      const holder = name === 'feed' ? (await list(h, owner, profileId)).find((c) => c.name === 'Feed') : items.find((c) => c.presetKey === 'salaries');
      expect(details).toEqual({ reason: 'CATEGORY_NAME_TAKEN', existingId: holder.id });
    }
  });
});

describe('GET /v1/expense-categories/offers (AC5)', () => {
  it('an existing business is offered Employee expenses under general, and nothing it has in any wording', async () => {
    const { h, owner, profileId } = await business({ seed: OLD_GENERAL });
    const body = await read(await offers(h, owner, profileId, 'he'));
    expect(template(body, 'general')).toMatchObject({ name: 'עסק כללי וקמעונאות', add: [{ presetKey: 'employee_expenses', name: 'הוצאות עובדים', categoryId: null, group: { key: 'workers' } }], restore: [], off: [] });
    expect(body.templates.map((t: Loose) => t.key)).toEqual(['general', 'wholesale', 'services', 'farm_livestock']);
    expect(body.groups.map((g: Loose) => g.key)).toEqual(['workplace', 'workers', 'vehicles', 'tech', 'fees', 'marketing', 'wholesale', 'services', 'animals', 'upkeep', 'other']);
    expect(body.reviewedAt).toBeNull();
    const farm = template(body, 'farm_livestock');
    expect(farm.add.map((e: Loose) => e.presetKey)).toEqual(['employee_expenses', 'livestock_purchases', 'feed', 'vet_medicine', 'breeding', 'barn_supplies', 'day_labour_contractors', 'trucking', 'fuel', 'vehicle_upkeep', 'repairs_maintenance', 'land_barn_rent', 'hospitality']);
    expect(farm.off.map((e: Loose) => e.presetKey)).toEqual(['office_rent', 'ai_services', 'cloud_hosting']);
  });

  it.each([
    ['Hebrew', 'הוצאות עובדים'],
    ['Arabic', 'مصاريف الموظفين'],
    ['English in another case', 'employee expenses'],
  ])('never offers Employee expenses to a profile that has it in %s', async (_, name) => {
    const { h, owner, profileId } = await business({ seed: [...OLD_GENERAL, { name, color: null }] });
    expect(template(await read(await offers(h, owner, profileId)), 'general').add).toEqual([]);
  });

  it('an archived match comes back as Restore; an off entry with an expense is not offered', async () => {
    const { h, owner, profileId } = await business();
    const items = await list(h, owner, profileId);
    const employee = items.find((c) => c.presetKey === 'employee_expenses');
    await h.app.request(`/v1/expense-categories/${employee.id}`, json({ archived: true }, { ...owner.on(profileId), 'if-match': String(employee.version) }, 'PATCH'));
    const officeRent = items.find((c) => c.presetKey === 'office_rent');
    await h.app.request('/v1/expenses', json({ amount: '900.00', currency: 'ILS', occurredOn: '2026-11-01', categoryId: officeRent.id }, { ...owner.on(profileId), ...idem() }));
    const farm = template(await read(await offers(h, owner, profileId)), 'farm_livestock');
    expect(farm.restore).toEqual([expect.objectContaining({ presetKey: 'employee_expenses', categoryId: employee.id })]);
    expect(farm.add.map((e: Loose) => e.presetKey)).not.toContain('employee_expenses');
    expect(farm.off.map((e: Loose) => e.presetKey)).toEqual(['ai_services', 'cloud_hosting']);
  });

  it('a personal profile is 404; an accountant is 403 on every route', async () => {
    const { h, owner, profileId } = await business();
    expect((await offers(h, owner, owner.personalId)).status).toBe(404);
    const accountant = await shared(h, owner, profileId);
    expect((await offers(h, accountant, profileId)).status).toBe(403);
    expect((await apply(h, accountant, profileId, ['feed'])).status).toBe(403);
    expect((await review(h, accountant, profileId, { outcome: 'done' })).status).toBe(403);
  });
});

describe('POST /v1/expense-categories/offers/apply (AC2, AC6)', () => {
  it('adds Employee expenses in one tap in the viewer language, and changes none of the profile’s own categories', async () => {
    const { h, owner, profileId } = await business({ seed: OLD_GENERAL });
    const before = await list(h, owner, profileId);
    const res = await h.app.request('/v1/expense-categories/offers/apply', json({ entries: ['employee_expenses'] }, { ...owner.on(profileId), ...idem(), 'accept-language': 'ar' }));
    expect(res.status).toBe(200);
    const body = await read(res);
    expect(body.added).toEqual([expect.objectContaining({ name: 'مصاريف الموظفين', presetKey: 'employee_expenses', group: expect.objectContaining({ key: 'workers' }) })]);
    expect((await h.store.expenseCategories.getById(profileId, body.added[0].id))!.name).toBe('مصاريف الموظفين');
    const after = await list(h, owner, profileId);
    expect(after.filter((c) => c.presetKey !== 'employee_expenses').map((c) => [c.id, c.name, c.version])).toEqual(before.map((c) => [c.id, c.name, c.version]));
    const events = await h.store.audit.listByOrganization(profileId, 20);
    expect(events.find((e: Loose) => e.action === 'expense_category.offer_applied')).toMatchObject({ actorId: owner.userId, metadata: { entries: ['employee_expenses'], added: 1, restored: 0 } });
  });

  it('replays the same key; a second apply skips what now exists, and restores what was archived', async () => {
    const { h, owner, profileId } = await business();
    const key = idem();
    const first = await read(await apply(h, owner, profileId, ['feed', 'fuel'], key));
    expect(await read(await apply(h, owner, profileId, ['feed', 'fuel'], key))).toEqual(first);
    const again = await read(await apply(h, owner, profileId, ['feed', 'fuel']));
    expect(again).toMatchObject({ added: [], restored: [], archived: [] });
    const feed = first.added.find((c: Loose) => c.presetKey === 'feed');
    await h.app.request(`/v1/expense-categories/${feed.id}`, json({ archived: true }, { ...owner.on(profileId), 'if-match': String(feed.version) }, 'PATCH'));
    expect((await read(await apply(h, owner, profileId, ['feed']))).restored).toEqual([expect.objectContaining({ id: feed.id, archived: false })]);
    expect((await list(h, owner, profileId)).filter((c) => c.presetKey === 'feed')).toHaveLength(1);
  });

  it('two applies at once create one row', async () => {
    const { h, owner, profileId } = await business();
    await Promise.all([apply(h, owner, profileId, ['goods_for_resale']), apply(h, owner, profileId, ['goods_for_resale'])]);
    expect((await list(h, owner, profileId)).filter((c) => c.presetKey === 'goods_for_resale')).toHaveLength(1);
  });

  it('on a profile never read before, seeds the preset first and adds to it', async () => {
    const { h, owner, profileId } = await business();
    await apply(h, owner, profileId, ['feed']);
    expect((await list(h, owner, profileId)).map((c) => c.presetKey).sort()).toEqual([...GENERAL_PRESET.map((t) => t.key), 'feed'].sort());
  });

  it('refuses a key no template offers', async () => {
    const { h, owner, profileId } = await business();
    const res = await apply(h, owner, profileId, ['groceries']);
    expect(res.status).toBe(422);
    expect((await read(res)).error.details).toMatchObject({ reason: 'UNKNOWN_PRESET_KEY', keys: ['groceries'] });
  });
});

describe('POST /v1/expense-categories/review (AC7, AC9)', () => {
  it('adds, archives and restores in one write; archiving keeps the expense’s category; done stamps the profile', async () => {
    const { h, owner, profileId } = await business({ categorySetup: true });
    const items = await list(h, owner, profileId);
    const office = items.find((c) => c.presetKey === 'office_rent');
    const expense = await read(await h.app.request('/v1/expenses', json({ amount: '900.00', currency: 'ILS', occurredOn: '2026-11-01', categoryId: office.id }, { ...owner.on(profileId), ...idem() })));
    const res = await review(h, owner, profileId, { outcome: 'done', add: ['feed', 'vet_medicine'], archive: [office.id] });
    expect(res.status).toBe(200);
    const body = await read(res);
    expect(body.added.map((c: Loose) => c.presetKey)).toEqual(['feed', 'vet_medicine']);
    expect(body.archived).toEqual([expect.objectContaining({ id: office.id, archived: true })]);
    expect(body.reviewedAt).toBe(h.now().toISOString());
    expect((await read(await h.app.request(`/v1/expenses/${expense.id}`, { headers: owner.on(profileId) }))).categoryId).toBe(office.id);
    expect((await read(await offers(h, owner, profileId))).reviewedAt).toBe(h.now().toISOString());
    const restored = await read(await review(h, owner, profileId, { outcome: 'skipped', restore: [office.id] }));
    expect(restored.restored).toEqual([expect.objectContaining({ id: office.id, archived: false })]);
    expect((await h.store.audit.listByOrganization(profileId, 30)).filter((e: Loose) => e.action === 'expense_category.reviewed').map((e: Loose) => e.metadata.outcome).sort()).toEqual(['done', 'skipped']);
  });

  it('Get started has a categories step while CATEGORY_SETUP is on: open, done after Done, open again after a type change', async () => {
    const { h, owner, profileId } = await business({ categorySetup: true });
    const step = async () => ((await read(await h.app.request('/v1/me/get-started', { headers: owner.auth }))).steps as Loose[]).find((s) => s.id === 'categories');
    expect(await step()).toEqual({ id: 'categories', done: false });
    await review(h, owner, profileId, { outcome: 'skipped' });
    expect(await step()).toEqual({ id: 'categories', done: false });
    await review(h, owner, profileId, { outcome: 'done' });
    expect(await step()).toEqual({ id: 'categories', done: true });
    expect((await read(await h.app.request('/v1/me', { headers: owner.auth }))).user.features).toContain('category_setup');
    const profile = (await read(await h.app.request('/v1/me', { headers: owner.auth }))).profiles.find((p: Loose) => p.id === profileId);
    expect((await h.app.request(`/v1/profiles/${profileId}`, json({ type: 'PERSONAL' }, { ...owner.auth, 'if-match': String(profile.version) }, 'PATCH'))).status).toBe(200);
    expect((await h.store.organizations.getById(profileId))!.categoriesReviewedAt ?? null).toBeNull();
    expect(await step()).toBeUndefined();
  });

  it('the categories step is done once one of the person\'s businesses is reviewed, like the client and expense steps', async () => {
    const { h, owner, profileId } = await business({ categorySetup: true });
    const other = await businessOf(h, owner);
    expect(other).not.toBe(profileId);
    const step = async () => ((await read(await h.app.request('/v1/me/get-started', { headers: owner.auth }))).steps as Loose[]).find((s) => s.id === 'categories');
    expect(await step()).toEqual({ id: 'categories', done: false });
    await review(h, owner, other, { outcome: 'done' });
    expect(await step()).toEqual({ id: 'categories', done: true });
  });

  it('has no categories step with CATEGORY_SETUP off, and an accountant never sees one', async () => {
    const off = await business();
    expect(((await read(await off.h.app.request('/v1/me/get-started', { headers: off.owner.auth }))).steps as Loose[]).map((s) => s.id)).not.toContain('categories');
    expect((await read(await off.h.app.request('/v1/me', { headers: off.owner.auth }))).user.features).not.toContain('category_setup');
    const on = await business({ categorySetup: true });
    const accountant = await shared(on.h, on.owner, on.profileId);
    expect(((await read(await on.h.app.request('/v1/me/get-started', { headers: accountant.auth }))).steps as Loose[]).map((s) => s.id)).not.toContain('categories');
  });
});
