import { describe, expect, it } from 'vitest';
import { randomUUID } from 'node:crypto';
import type { LedgerStore, Organization } from '../ports.js';
import { rankVendors } from '../../vendors/ranking.js';
import { suggestVendors } from '../../vendors/suggest.js';
import { SYNTHETIC_END, SYNTHETIC_TIMEZONE, syntheticProfiles } from '../../vendors/__fixtures__/synthetic-history.js';

/** MUT-254 storage contract (ADR-183): vendors saved from typed names, matched exactly on save (V1), fuzzy only in search. */
export function describeLedgerStoreVendorsContract(name: string, makeStore: () => Promise<LedgerStore>): void {
  const unique = () => Math.random().toString(36).slice(2, 10);
  const at = (ms: number) => new Date(Date.UTC(2026, 9, 24, 10, 0, 0, ms));
  const org = (store: LedgerStore, label = 'Firm'): Promise<Organization> =>
    store.organizations.create({ name: label, slug: `${label.toLowerCase()}-${unique()}`, defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' });

  async function world(store: LedgerStore) {
    const a = await org(store, 'A');
    const b = await org(store, 'B');
    const { user } = await store.users.create({ email: `v-${unique()}@firm.ps`, displayName: 'Nour', passwordHash: 'x', locale: 'en', organizationId: a.id, personal: { name: 'Personal', slug: `personal-${unique()}`, defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' }, at: at(0) });
    return { a, b, user };
  }

  describe(`${name} LedgerStore vendors contract (MUT-254)`, () => {
    it('creates a vendor from a typed name, and the same name however it is written finds it again, in one profile only', async () => {
      const store = await makeStore();
      const w = await world(store);
      const created = await store.vendors.resolve({ organizationId: w.a.id, name: '  Super Deal Ltd ' }, at(1));
      expect(created).toMatchObject({ organizationId: w.a.id, canonicalName: 'Super Deal Ltd', registrationNo: null, phone: null, email: null, lastCategoryId: null, lastUsedAt: at(1), version: 1, createdAt: at(1), updatedAt: at(1) });
      expect(created).not.toHaveProperty('registrationKey');

      for (const typed of ['super deal', 'SUPER-DEAL', 'Super Deal, Inc.']) {
        expect((await store.vendors.resolve({ organizationId: w.a.id, name: typed }, at(2)))?.id).toBe(created!.id);
      }
      const other = await store.vendors.resolve({ organizationId: w.b.id, name: 'Super Deal' }, at(3));
      expect(other!.id).not.toBe(created!.id);
      expect(await store.vendors.getById(w.a.id, created!.id)).toEqual(created);
      expect(await store.vendors.getById(w.b.id, created!.id)).toBeNull();
    });

    it('folds Arabic letter forms, so a typed variant is the same vendor', async () => {
      const store = await makeStore();
      const w = await world(store);
      const bakery = await store.vendors.resolve({ organizationId: w.a.id, name: 'مخبز الأقصى' }, at(1));
      expect((await store.vendors.resolve({ organizationId: w.a.id, name: 'مخبز الاقصى' }, at(2)))?.id).toBe(bakery!.id);
    });

    it('resolves nothing for a name that normalises to nothing', async () => {
      const store = await makeStore();
      const w = await world(store);
      expect(await store.vendors.resolve({ organizationId: w.a.id, name: '  ...  ' }, at(1))).toBeNull();
      expect(await store.vendors.search(w.a.id, '', 10)).toEqual([]);
    });

    it('matches the registration number first: another name with the same number is an alias of that vendor', async () => {
      const store = await makeStore();
      const w = await world(store);
      const cab = await store.vendors.resolve({ organizationId: w.a.id, name: 'Yellow Cab', registrationNo: '516667276' }, at(1));
      const viaNumber = await store.vendors.resolve({ organizationId: w.a.id, name: 'Yellow Taxi', registrationNo: '51-666-7276' }, at(2));
      expect(viaNumber!.id).toBe(cab!.id);
      expect(viaNumber!.canonicalName).toBe('Yellow Cab');
      // The alias now finds it on its own, with no number.
      expect((await store.vendors.resolve({ organizationId: w.a.id, name: 'yellow taxi' }, at(3)))?.id).toBe(cab!.id);
      const hits = await store.vendors.search(w.a.id, 'taxi', 10);
      expect(hits.map((h) => [h.vendor.id, h.matchedName])).toEqual([[cab!.id, 'Yellow Taxi']]);
    });

    it('never merges: a number already held by one vendor never moves a name another vendor owns', async () => {
      const store = await makeStore();
      const w = await world(store);
      const cab = await store.vendors.resolve({ organizationId: w.a.id, name: 'Yellow Cab', registrationNo: '516667276' }, at(1));
      const shop = await store.vendors.resolve({ organizationId: w.a.id, name: 'Corner Shop' }, at(2));
      // The number wins; "Corner Shop" stays Corner Shop's name, not an alias of the cab.
      expect((await store.vendors.resolve({ organizationId: w.a.id, name: 'Corner Shop', registrationNo: '516667276' }, at(3)))?.id).toBe(cab!.id);
      expect((await store.vendors.resolve({ organizationId: w.a.id, name: 'Corner Shop' }, at(4)))?.id).toBe(shop!.id);
    });

    it('fills a missing number, phone or email on a name match, and never overwrites one', async () => {
      const store = await makeStore();
      const w = await world(store);
      const v = await store.vendors.resolve({ organizationId: w.a.id, name: 'Corner Shop', phone: '+970 2 555 0100' }, at(1));
      const filled = await store.vendors.resolve({ organizationId: w.a.id, name: 'corner shop', registrationNo: '٥١٦٦٦٧٢٧٦', phone: '+970 9 999 9999', email: 'shop@corner.test' }, at(2));
      expect(filled).toMatchObject({ id: v!.id, registrationNo: '٥١٦٦٦٧٢٧٦', phone: '+970 2 555 0100', email: 'shop@corner.test', version: 1, updatedAt: at(2) });
      const kept = await store.vendors.resolve({ organizationId: w.a.id, name: 'Corner Shop', registrationNo: '99999999', email: 'other@corner.test' }, at(3));
      expect(kept).toMatchObject({ id: v!.id, registrationNo: '٥١٦٦٦٧٢٧٦', email: 'shop@corner.test' });
      // A short "number" is no number.
      const tiny = await store.vendors.resolve({ organizationId: w.a.id, name: 'Kiosk', registrationNo: '1234' }, at(4));
      expect(tiny!.registrationNo).toBeNull();
    });

    it('two first sightings of one name at once make one vendor', async () => {
      const store = await makeStore();
      const w = await world(store);
      const [x, y] = await Promise.all([
        store.vendors.resolve({ organizationId: w.a.id, name: 'Race Cafe' }, at(1)),
        store.vendors.resolve({ organizationId: w.a.id, name: 'race cafe' }, at(1)),
      ]);
      expect(x!.id).toBe(y!.id);
      expect((await store.vendors.search(w.a.id, 'race', 10)).length).toBe(1);
    });

    it('touch stamps lastUsedAt and remembers a category, but never the automatic Other and never another profile’s', async () => {
      const store = await makeStore();
      const w = await world(store);
      const travel = await store.expenseCategories.create(w.a.id, { name: 'Travel', color: null }, at(0));
      const other = await store.expenseCategories.create(w.a.id, { name: 'Other', color: null }, at(0));
      const foreign = await store.expenseCategories.create(w.b.id, { name: 'Food', color: null }, at(0));
      const v = (await store.vendors.resolve({ organizationId: w.a.id, name: 'Yellow Cab' }, at(1)))!;

      await store.vendors.touch(w.a.id, v.id, { categoryId: travel.id }, at(2));
      expect(await store.vendors.getById(w.a.id, v.id)).toMatchObject({ lastCategoryId: travel.id, lastUsedAt: at(2), version: 1 });
      await store.vendors.touch(w.a.id, v.id, { categoryId: other.id }, at(3));
      await store.vendors.touch(w.a.id, v.id, { categoryId: foreign.id }, at(4));
      await store.vendors.touch(w.a.id, v.id, { categoryId: null }, at(5));
      expect(await store.vendors.getById(w.a.id, v.id)).toMatchObject({ lastCategoryId: travel.id, lastUsedAt: at(5), version: 1 });
      // Another profile can't touch it.
      await store.vendors.touch(w.b.id, v.id, { categoryId: null }, at(9));
      expect((await store.vendors.getById(w.a.id, v.id))!.lastUsedAt).toEqual(at(5));
    });

    it('MUT-303: touch learns a currency and a VAT, keeps them when not told, and clears VAT only while it still matches', async () => {
      const store = await makeStore();
      const w = await world(store);
      const v = (await store.vendors.resolve({ organizationId: w.a.id, name: 'Bezeq' }, at(1)))!;
      expect(v).toMatchObject({ lastCurrency: null, lastVatTreatment: null, lastVatRateBasisPoints: null });
      const vat16 = { treatment: 'STANDARD_RATED' as const, rateBasisPoints: 1600 };

      await store.vendors.touch(w.a.id, v.id, { categoryId: null, currency: 'EUR', vat: { set: vat16 } }, at(2));
      expect(await store.vendors.getById(w.a.id, v.id)).toMatchObject({ lastCurrency: 'EUR', lastVatTreatment: 'STANDARD_RATED', lastVatRateBasisPoints: 1600 });
      await store.vendors.touch(w.a.id, v.id, { categoryId: null }, at(3));
      expect(await store.vendors.getById(w.a.id, v.id)).toMatchObject({ lastCurrency: 'EUR', lastVatRateBasisPoints: 1600 });
      // A stale clear (another VAT than the default) keeps it; the matching one forgets it.
      await store.vendors.touch(w.a.id, v.id, { categoryId: null, vat: { clearIf: { treatment: 'STANDARD_RATED', rateBasisPoints: 1700 } } }, at(4));
      expect((await store.vendors.getById(w.a.id, v.id))!.lastVatRateBasisPoints).toBe(1600);
      await store.vendors.touch(w.a.id, v.id, { categoryId: null, vat: { clearIf: vat16 } }, at(5));
      expect(await store.vendors.getById(w.a.id, v.id)).toMatchObject({ lastCurrency: 'EUR', lastVatTreatment: null, lastVatRateBasisPoints: null });
      // Another profile can't teach it.
      await store.vendors.touch(w.b.id, v.id, { categoryId: null, currency: 'USD' }, at(6));
      expect((await store.vendors.getById(w.a.id, v.id))!.lastCurrency).toBe('EUR');
    });

    it('a profile type change drops every vendor’s remembered category with the old categories', async () => {
      const store = await makeStore();
      const { user, personalOrganization: personal } = await store.users.create({ email: `t-${unique()}@firm.ps`, displayName: 'Rana', passwordHash: 'x', locale: 'en', personal: { name: 'Personal', slug: `personal-${unique()}`, defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' }, at: at(0) });
      const created = await store.organizations.createOwned(user.id, { name: 'Studio', slug: `studio-${unique()}`, defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem', profileType: 'PERSONAL', at: at(0) }, 10, { actorId: user.id, requestId: 'req-mut254' });
      if (created.kind !== 'created') throw new Error(created.kind);
      const profile = created.organization;
      const food = await store.expenseCategories.create(profile.id, { name: 'Food', color: null }, at(0));
      const v = (await store.vendors.resolve({ organizationId: profile.id, name: 'Cafe' }, at(1)))!;
      await store.vendors.touch(profile.id, v.id, { categoryId: food.id }, at(2));

      const result = await store.organizations.updateOwned(profile.id, user.id, profile.version, { profileType: 'BUSINESS' }, [{ name: 'Software', color: null }], at(3), { actorId: user.id, requestId: 'req-mut254', fields: ['type'], preset: { name: 'general', locale: 'en' } });
      expect(result.kind).toBe('updated');
      expect((await store.vendors.getById(profile.id, v.id))!.lastCategoryId).toBeNull();
      expect(personal.id).not.toBe(profile.id);
    });

    it('search ranks a prefix above a contains above a near-miss, one row per vendor, never another profile’s', async () => {
      const store = await makeStore();
      const w = await world(store);
      const deal = (await store.vendors.resolve({ organizationId: w.a.id, name: 'Super Deal' }, at(1)))!;
      const mega = (await store.vendors.resolve({ organizationId: w.a.id, name: 'Mega Super Store' }, at(2)))!;
      const dell = (await store.vendors.resolve({ organizationId: w.a.id, name: 'Supr Dell' }, at(3)))!;
      await store.vendors.resolve({ organizationId: w.b.id, name: 'Super Market' }, at(4));

      const hits = await store.vendors.search(w.a.id, 'super', 10);
      expect(hits.map((h) => h.vendor.id)).toEqual([deal.id, mega.id]);
      expect(hits.map((h) => h.score)).toEqual([1, 0.8]);
      expect(hits.map((h) => h.exact)).toEqual([false, false]);
      // An exact key ranks first and says so, ahead of another vendor it is merely a prefix of.
      const superV = (await store.vendors.resolve({ organizationId: w.a.id, name: 'Super' }, at(5)))!;
      expect((await store.vendors.search(w.a.id, 'SUPER', 10)).map((h) => [h.vendor.id, h.exact])).toEqual([[superV.id, true], [deal.id, false], [mega.id, false]]);
      const fuzzy = await store.vendors.search(w.a.id, 'super dell', 10);
      expect(fuzzy[0]!.vendor.id).toBe(dell.id);
      expect(fuzzy[0]!.score).toBeLessThan(0.8);
      expect(await store.vendors.search(w.a.id, 'zzz', 10)).toEqual([]);
      expect((await store.vendors.search(w.a.id, 'super', 1)).length).toBe(1);
    });

    it('a near-miss of a vendor last used long ago is suggested among 100 vendors (MUT-869)', async () => {
      const store = await makeStore();
      const w = await world(store);
      const old = (await store.vendors.resolve({ organizationId: w.a.id, name: 'Carrefour' }, at(1)))!;
      for (let i = 0; i < 99; i += 1) await store.vendors.resolve({ organizationId: w.a.id, name: `Shop ${i}` }, at(10 + i));
      expect((await store.vendors.search(w.a.id, 'carefour', 10)).map((h) => h.vendor.id)).toEqual([old.id]);
      expect((await store.vendors.search(w.a.id, 'arref', 10)).map((h) => h.vendor.id)).toEqual([old.id]);
    });

    it('prefix and contains still outrank a fuzzy hit, exact first, with many vendors around', async () => {
      const store = await makeStore();
      const w = await world(store);
      const fuzzy = (await store.vendors.resolve({ organizationId: w.a.id, name: 'Supar' }, at(1)))!;
      const contains = (await store.vendors.resolve({ organizationId: w.a.id, name: 'Mega Super Mart' }, at(2)))!;
      const prefix = (await store.vendors.resolve({ organizationId: w.a.id, name: 'Super Deal' }, at(3)))!;
      const exact = (await store.vendors.resolve({ organizationId: w.a.id, name: 'Super' }, at(4)))!;
      for (let i = 0; i < 60; i += 1) await store.vendors.resolve({ organizationId: w.a.id, name: `Other ${i}` }, at(10 + i));
      const hits = await store.vendors.search(w.a.id, 'super', 10);
      expect(hits.map((h) => h.vendor.id)).toEqual([exact.id, prefix.id, contains.id, fuzzy.id]);
    });

    it('an Arabic near-miss (ة/ه, ى/ي, tashkeel) of an old vendor still matches', async () => {
      const store = await makeStore();
      const w = await world(store);
      const old = (await store.vendors.resolve({ organizationId: w.a.id, name: 'صيدلية الشفاء' }, at(1)))!;
      for (let i = 0; i < 60; i += 1) await store.vendors.resolve({ organizationId: w.a.id, name: `متجر ${i}` }, at(10 + i));
      for (const typed of ['صيدليه الشفاء', 'صيدلِيّة الشفاء', 'صيدلية الشفى']) {
        expect((await store.vendors.search(w.a.id, typed, 10)).map((h) => h.vendor.id)).toContain(old.id);
      }
    });

    it('past the name cap a profile keeps prefix and contains hits, not fuzzy ones', async () => {
      const store = await makeStore();
      const w = await world(store);
      const old = (await store.vendors.resolve({ organizationId: w.a.id, name: 'Carrefour' }, at(1)))!;
      for (let i = 0; i < 19; i += 1) await store.vendors.resolve({ organizationId: w.a.id, name: `Shop ${i}` }, at(10 + i));
      const cap = { nameScanCap: 10 };
      expect((await store.vendors.search(w.a.id, 'carefour', 10, cap)).map((h) => h.vendor.id)).not.toContain(old.id);
      expect((await store.vendors.search(w.a.id, 'arref', 10, cap)).map((h) => h.vendor.id)).toEqual([old.id]);
      expect((await store.vendors.search(w.a.id, 'carefour', 10)).map((h) => h.vendor.id)).toEqual([old.id]);
      await store.vendors.touch(w.a.id, old.id, { categoryId: null }, at(100));
      expect((await store.vendors.search(w.a.id, 'carefour', 10, cap)).map((h) => h.vendor.id)).toContain(old.id);
    });

    it('an empty query lists the most recently used vendors first', async () => {
      const store = await makeStore();
      const w = await world(store);
      const old = (await store.vendors.resolve({ organizationId: w.a.id, name: 'Old Shop' }, at(1)))!;
      const fresh = (await store.vendors.resolve({ organizationId: w.a.id, name: 'Fresh Shop' }, at(2)))!;
      await store.vendors.touch(w.a.id, old.id, { categoryId: null }, at(5));
      expect((await store.vendors.search(w.a.id, '  ', 10)).map((h) => h.vendor.id)).toEqual([old.id, fresh.id]);
    });

    it('an expense keeps its vendor link through an update, and refuses a vendor that does not exist', async () => {
      const store = await makeStore();
      const w = await world(store);
      const here = (await store.vendors.resolve({ organizationId: w.a.id, name: 'Here' }, at(1)))!;
      const there = (await store.vendors.resolve({ organizationId: w.a.id, name: 'There' }, at(1)))!;
      const base = { organizationId: w.a.id, occurredOn: '2026-10-24', amountMinor: 1_000n, currency: 'ILS', title: null, vendor: 'Here', categoryId: null, customerId: null, projectId: null, notes: null, vatTreatment: null, vatRateBasisPoints: null, netMinor: null, vatMinor: null, allocationNumber: null, createdByUserId: w.user.id };
      const expense = await store.expenses.create({ ...base, vendorId: here.id }, at(2));
      expect(expense.vendorId).toBe(here.id);
      expect((await store.expenses.create(base, at(2))).vendorId).toBeNull();
      const moved = await store.expenses.update(w.a.id, expense.id, expense.version, { vendor: 'There', vendorId: there.id }, at(3));
      expect(moved).toMatchObject({ kind: 'updated', record: { vendor: 'There', vendorId: there.id } });
      const cleared = await store.expenses.update(w.a.id, expense.id, expense.version + 1, { vendor: null, vendorId: null }, at(4));
      expect(cleared).toMatchObject({ kind: 'updated', record: { vendor: null, vendorId: null } });
      await expect(store.expenses.create({ ...base, vendorId: randomUUID() }, at(5))).rejects.toThrow();
    });
  });

  describe(`${name} LedgerStore vendor ranking reads (MUT-1029, ADR-525 §2)`, () => {
    const expense = (w: { a: Organization; user: { id: string } }, vendorId: string | null, occurredOn: string, extra: Record<string, unknown> = {}) => ({
      organizationId: w.a.id, occurredOn, amountMinor: 1_000n, currency: 'ILS', title: null, vendor: vendorId ? 'V' : null, vendorId, categoryId: null, customerId: null, projectId: null, notes: null,
      vatTreatment: null, vatRateBasisPoints: null, netMinor: null, vatMinor: null, allocationNumber: null, createdByUserId: w.user.id, ...extra,
    });

    it('history: live, vendor-linked rows on or after `since`, newest created first, capped, narrowed by vendor, one profile only', async () => {
      const store = await makeStore();
      const w = await world(store);
      const paz = (await store.vendors.resolve({ organizationId: w.a.id, name: 'Paz' }, at(1)))!;
      const ace = (await store.vendors.resolve({ organizationId: w.a.id, name: 'Ace' }, at(1)))!;
      const elsewhere = (await store.vendors.resolve({ organizationId: w.b.id, name: 'Paz' }, at(1)))!;
      const old = await store.expenses.create(expense(w, paz.id, '2025-01-01'), at(2));
      const one = await store.expenses.create(expense(w, paz.id, '2026-10-01', { occurredTime: '08:15', amountMinor: 1_850n }), at(3));
      const two = await store.expenses.create(expense(w, ace.id, '2026-10-02', { currency: 'USD' }), at(4));
      const gone = await store.expenses.create(expense(w, ace.id, '2026-10-03'), at(5));
      await store.expenses.softDelete(w.a.id, gone.id, at(6), 'remove');
      await store.expenses.create(expense(w, null, '2026-10-04'), at(7));
      await store.expenses.create({ ...expense(w, elsewhere.id, '2026-10-05'), organizationId: w.b.id }, at(8));

      const rows = await store.vendors.history(w.a.id, { since: '2026-01-01', cap: 10 });
      expect(rows).toEqual([
        { vendorId: ace.id, occurredOn: '2026-10-02', occurredTime: null, createdAt: at(4), amountMinor: 1_000n, currency: 'USD', categoryId: null },
        { vendorId: paz.id, occurredOn: '2026-10-01', occurredTime: '08:15', createdAt: at(3), amountMinor: 1_850n, currency: 'ILS', categoryId: null },
      ]);
      expect(rows.some((r) => r.createdAt.getTime() === old.createdAt.getTime() && r.occurredOn === old.occurredOn)).toBe(false);
      expect((await store.vendors.history(w.a.id, { since: '2026-01-01', cap: 1 })).map((r) => r.vendorId)).toEqual([ace.id]);
      expect((await store.vendors.history(w.a.id, { since: '2020-01-01', cap: 10, vendorIds: [paz.id] })).map((r) => r.occurredOn)).toEqual(['2026-10-01', '2025-01-01']);
      expect(await store.vendors.history(w.a.id, { since: '2020-01-01', cap: 10, vendorIds: [] })).toEqual([]);
      expect(one.vendorId).toBe(paz.id);
      expect(two.vendorId).toBe(ace.id);
    });

    it('listByIds: this profile’s vendors only', async () => {
      const store = await makeStore();
      const w = await world(store);
      const paz = (await store.vendors.resolve({ organizationId: w.a.id, name: 'Paz' }, at(1)))!;
      const other = (await store.vendors.resolve({ organizationId: w.b.id, name: 'Paz' }, at(1)))!;
      expect(await store.vendors.listByIds(w.a.id, [paz.id, other.id, randomUUID()])).toEqual([paz]);
      expect(await store.vendors.listByIds(w.a.id, [])).toEqual([]);
    });

    it('ranks a synthetic history exactly as the pure ranker does over the same rows', async () => {
      const store = await makeStore();
      const w = await world(store);
      const fixture = syntheticProfiles(7, 1)[0]!.rows.slice(-400);
      const ids = new Map<string, string>();
      for (const row of fixture) {
        let id = ids.get(row.vendorId);
        if (!id) {
          id = (await store.vendors.resolve({ organizationId: w.a.id, name: `Synthetic ${row.vendorId}` }, row.createdAt))!.id;
          ids.set(row.vendorId, id);
        }
        await store.expenses.create(expense(w, id, row.occurredOn, { occurredTime: row.occurredTime, amountMinor: row.amountMinor, currency: row.currency }), row.createdAt);
      }
      const now = new Date(`${SYNTHETIC_END}T06:30:00Z`);
      const context = { on: SYNTHETIC_END, amountMinor: 2_500n, currency: 'ILS' };
      const result = await suggestVendors(store, w.a.id, { q: '', limit: 10, context, timezone: SYNTHETIC_TIMEZONE, now });
      expect(result.ranking).toBe('context');
      const vendors = await store.vendors.listByIds(w.a.id, [...ids.values()]);
      const rows = fixture.map((r) => ({ ...r, vendorId: ids.get(r.vendorId)! }));
      const expected = rankVendors(rows, { entryDate: SYNTHETIC_END, amountMinor: 2_500n, currency: 'ILS', timezone: SYNTHETIC_TIMEZONE }, now, vendors, { liveCategoryIds: new Set() });
      expect(result.items.map((i) => i.vendor.id)).toEqual(expected.items.slice(0, 10).map((i) => i.vendorId));
      expect(result.items.map((i) => i.usualAmount)).toEqual(expected.items.slice(0, 10).map((i) => i.usualAmount));
    }, 120_000);
  });
}
