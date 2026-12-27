import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import type { AppDependencies } from '../../app.js';
import { createPushService } from '../../push/service.js';
import { FakePushSender } from '../../push/fake-sender.js';
import { renderPush } from '../../push/messages.js';
import type { LedgerStore } from '../../repositories/ports.js';
import { businessOf, json, person, read, type Loose, type Person } from './accountants.js';
import { call, clientBase, coOwnerOf, ownerBase, TEST_VAULT } from './payroll.js';
import { giveAccess, hoursFor, hoursHarness, hoursWorld, MONTH, type HoursWorld } from './payroll-hours.js';

/**
 * MUT-2575 (ADR-780 d2): the accountant reads the month filed to them, is told it arrived, and finds it in Waiting for you;
 * nobody with a role in the business ever does. Through the real app, on both stores.
 */
const PHONE = { 'x-app-platform': 'ios', 'x-app-version': '0.14.1', 'x-app-build': '51' };
const HOURS_KIND = 'payroll_hours_filed';
const LOG = { warn: () => undefined, info: () => undefined, error: () => undefined, debug: () => undefined };

export function describePayrollHoursRead(name: string, makeStore: () => LedgerStore | null): void {
  async function world(over: Partial<AppDependencies> = {}) {
    const sender = new FakePushSender();
    const first = hoursHarness(makeStore(), over);
    // The push runs on the store the app runs on.
    const h = hoursHarness(first.store, { businessHome: true, push: createPushService({ store: first.store, sender, logger: LOG as never }), ...over });
    const w = await hoursWorld(h);
    return { ...tools(w), w, h, sender };
  }

  function tools(w: HoursWorld) {
    const { h, profileId } = w;
    const ask = (p: Person, month = MONTH, client = profileId) => call(h, 'GET', `${clientBase(client)}/hours?month=${month}`, p.auth);
    const month = async (p: Person, of = MONTH) => {
      const res = await ask(p, of);
      expect(res.status, await res.clone().text()).toBe(200);
      return (await read(res)) as Loose;
    };
    const waiting = async (p: Person): Promise<Loose[]> => {
      const body = await read(await h.app.request('/v1/clients/waiting', { headers: p.auth }));
      expect(body.failed).toEqual([]);
      return ((body.groups as Loose[]).find((g) => g.source === 'payroll_hours')?.items ?? []) as Loose[];
    };
    const bell = async (p: Person, headers: Record<string, string> = {}): Promise<Loose[]> =>
      ((await read(await h.app.request('/v1/me/notifications', { headers: { ...p.auth, ...headers } }))).items as Loose[]).filter((i) => i.reminderKind === HOURS_KIND);
    const me = async (p: Person, headers: Record<string, string> = {}) => read(await h.app.request('/v1/me', { headers: { ...p.auth, ...headers } }));
    const phone = async (p: Person, token: string) => expect((await h.app.request('/v1/push-devices', json({ platform: 'ios', token }, p.auth))).status).toBeLessThan(300);
    const channels = () => h.serverEvents.events.filter((e) => e.name === 'payroll_hours_notice_sent').map((e) => e.properties.channel);
    const views = async () => (await w.audits()).filter((e) => e.action === 'payroll.hours.viewed');
    const makeOwner = async (userId: string) =>
      expect((await h.store.memberships.grantOwner(userId, profileId, h.now(), 5, { organizationId: profileId, actorType: 'ADMIN', actorId: 'test', action: 'membership.granted', entityType: 'membership', entityId: null, metadata: {}, requestId: null })).kind).toBe('granted');
    /** A member of the business in this role, set as the members page sets it: the shared helper writes the memory store. */
    const member = async (role: 'BOOKKEEPER' | 'SUBMITTER') => {
      const p = await person(h, { displayName: `A ${role.toLowerCase()}` });
      await h.store.features.grant({ userId: w.owner.userId, feature: 'team_access', grantedBy: 'test', at: h.now(), audit: [] });
      await h.store.memberships.grant(p.userId, profileId, h.now());
      await h.store.memberships.setRole({ organizationId: profileId, userId: p.userId, role, at: h.now(), audit: { organizationId: profileId, actorType: 'USER', actorId: w.owner.userId, action: 'member.role_changed', entityType: 'user', entityId: p.userId, requestId: null } });
      expect((await h.store.memberships.find(p.userId, profileId))!.role).toBe(role);
      return p;
    };
    return { ask, month, waiting, bell, me, phone, channels, views, makeOwner, member };
  }

  /** The accountant's office over the client, with a colleague who manages it. */
  async function office(t: Awaited<ReturnType<typeof world>>, head = t.w.accountant, officeName = 'Khoury Accounting') {
    const { h, profileId } = t.w;
    const officeId = await businessOf(h, head, officeName);
    expect(await h.store.accountantGrants.adoptOffice({ accountantUserId: head.userId, organizationId: officeId, at: h.now() })).toBe(true);
    await h.store.features.grant({ userId: head.userId, feature: 'team_access', grantedBy: 'test', at: h.now(), audit: [] });
    const join = async (p: Person, to = officeId) => void (await h.store.memberships.grant(p.userId, to, h.now()));
    const setRole = async (p: Person, role: 'OWNER' | 'BOOKKEEPER' | 'SUBMITTER') =>
      expect((await h.store.memberships.setRole({ organizationId: officeId, userId: p.userId, role, at: h.now(), audit: { organizationId: officeId, actorType: 'USER', actorId: head.userId, action: 'member.role_changed', entityType: 'user', entityId: p.userId, requestId: null } })).kind).toBe('updated');
    const manage = async (userId: string | null) => expect((await h.app.request(`/v1/clients/${profileId}/manager`, json({ managerUserId: userId }, head.auth, 'PUT'))).status).toBe(200);
    const scope = async (p: Person, body: Record<string, boolean>) => expect((await h.app.request(`/v1/accountant-office/members/${p.userId}/scope`, json(body, head.auth, 'PUT'))).status).toBe(200);
    const staff = await person(h, { displayName: 'Omar Staff' });
    await join(staff);
    await manage(staff.userId);
    return { officeId, head, staff, join, setRole, manage, scope };
  }
  const OFFICE = { accountantOffice: true, payroll: { vault: TEST_VAULT } } as const;

  describe(`${name}: the accountant reads a month of hours (MUT-2575)`, () => {
    it('answers every employee filed: all figures, the days with their sessions, sick periods, the version and what changed', async () => {
      const { w, h, ask, month } = await world();
      const [a, b] = w.employees;
      expect(await month(w.accountant)).toEqual({ access: 'full', month: MONTH, items: [] });
      const sent = { a: hoursFor(a), b: hoursFor(b, { overtimeMinutes: null, vacationLeft: null }) };
      const filed = await w.file([sent.a, sent.b]);
      const arrived = h.now().toISOString();
      const figures = (s: typeof sent.a) => Object.fromEntries(Object.entries(s).filter(([key]) => key !== 'employeeId' && key !== 'version'));
      const itemOf = (i: 0 | 1, s: typeof sent.a) => ({ employeeId: s.employeeId, filingId: filed[i]!.filingId, version: 1, figuresAt: arrived, payslipOutdated: false, figures: figures(s), changed: null });
      const res = await ask(w.accountant);
      expect(res.headers.get('cache-control')).toBe('private, no-store');
      const first = await read(res);
      expect(first).toEqual({ access: 'full', month: MONTH, items: [itemOf(0, sent.a), itemOf(1, sent.b)].sort((x, y) => (x.employeeId < y.employeeId ? -1 : 1)) });
      const day = first.items.find((i: Loose) => i.employeeId === a).figures.perDay;
      expect(day.map((d: Loose) => d.sessions)).toEqual([[{ start: '2026-11-01T08:02:00+02:00', end: '2026-11-01T16:02:00+02:00', autoClosed: false }], null]);

      w.later(60);
      await w.file([hoursFor(a, { version: 2, amended: true, sickDays: 3, sickLeft: null })]);
      const again = (await month(w.accountant)).items.find((i: Loose) => i.employeeId === a);
      expect(again).toMatchObject({ filingId: filed[0]!.filingId, version: 2, figuresAt: h.now().toISOString(), changed: { sickDays: 2, sickLeft: 40 } });
      expect(again.figures).toMatchObject({ amended: true, sickDays: 3, sickLeft: null });
    });

    it('says when the payslip is older than the hours; a payslip still being scanned counts, a refused one doesn’t', async () => {
      const { w, month, waiting } = await world();
      const [a] = w.employees;
      const outdated = async () => (await month(w.accountant)).items[0].payslipOutdated as boolean;
      await w.file([hoursFor(a)]);
      expect(await outdated()).toBe(false);
      const slip = await w.payslip(a, null);
      expect([await outdated(), (await waiting(w.accountant)).length]).toEqual([false, 0]);
      w.later(10);
      await w.file([hoursFor(a, { version: 2, sickDays: 1 })]);
      expect([await outdated(), (await waiting(w.accountant)).length]).toEqual([true, 1]);
      await w.verdict(slip, 'INFECTED');
      expect([await outdated(), (await waiting(w.accountant)).length]).toEqual([false, 1]);
    });

    it('422 for a month that is not one, and none asked', async () => {
      const { w, ask, h } = await world();
      for (const bad of ['2026-13', 'november', '']) expect((await ask(w.accountant, bad)).status).toBe(422);
      expect((await call(h, 'GET', `${clientBase(w.profileId)}/hours`, w.accountant.auth)).status).toBe(422);
    });

    it('a deleted employee’s hours are gone from it', async () => {
      const { w, h, month, waiting } = await world();
      const [a, b] = w.employees;
      await w.file([hoursFor(a), hoursFor(b)]);
      expect((await call(h, 'DELETE', `${ownerBase(w.profileId)}/employees/${a}`, w.owner.auth)).status).toBe(204);
      expect((await month(w.accountant)).items.map((i: Loose) => i.employeeId)).toEqual([b]);
      expect((await waiting(w.accountant)).map((i) => i.count)).toEqual([1]);
    });

    it('one audit row per person, client, month and UTC day, with ids and the month; none for a month with nothing, none when hidden', async () => {
      const t = await world();
      const { w, h, ask, month, views } = t;
      await month(w.accountant);
      expect(await views()).toEqual([]);
      await w.file([hoursFor(w.employees[0])]);
      await Promise.all([ask(w.accountant), ask(w.accountant), ask(w.accountant)]);
      await month(w.accountant, '2026-10');
      const rows = await views();
      expect(rows.map((e) => [e.actorType, e.actorId, e.entityId, e.metadata])).toEqual([['USER', w.accountant.userId, null, { month: MONTH }]]);
      h.setNow(new Date(Math.floor(h.now().getTime() / 86_400_000) * 86_400_000 + 86_400_000));
      await month(w.accountant);
      expect(await views()).toHaveLength(2);
      const joined = await giveAccess(h, w.owner, w.profileId);
      await t.makeOwner(joined.userId);
      expect(await month(joined)).toEqual({ access: 'hidden', month: MONTH });
      expect(await views()).toHaveLength(2);
    });

    it('figures do not leave when the read can’t be recorded, nor a month that doesn’t open', async () => {
      const { w, h, ask } = await world();
      await w.file([hoursFor(w.employees[0], { sickDays: 13.37 })]);
      const hours = h.store.payrollHours;
      const { recordView, sealedFor } = hours;
      try {
        hours.recordView = async () => { throw new Error('connection lost'); };
        const res = await ask(w.accountant);
        expect([res.status, (await res.text()).includes('13.37')]).toEqual([500, false]);
        hours.recordView = recordView;
        hours.sealedFor = async (...args) => (await sealedFor(...args)).map((r) => ({ ...r, figuresSealed: 'other' }));
        const broken = await ask(w.accountant);
        expect([broken.status, (await read(broken)).error.code]).toEqual([500, 'INTERNAL']);
      } finally {
        Object.assign(hours, { recordView, sealedFor });
      }
    });
  });

  describe(`${name}: who may (ADR-780 d2)`, () => {
    /** What a person gets everywhere: the read, Waiting, the bell and the feature. */
    async function sees(t: Awaited<ReturnType<typeof world>>, p: Person) {
      const res = await t.ask(p);
      const body = await read(res);
      return {
        read: res.status !== 200 ? res.status : body.access === 'hidden' ? body : body.items.length,
        waiting: (await t.waiting(p)).length,
        bell: (await t.bell(p)).length,
      };
    }
    const HIDDEN = { read: { access: 'hidden', month: MONTH }, waiting: 0, bell: 0 };
    const NOTHING = { read: 404, waiting: 0, bell: 0 };

    it('owner, co-owner, bookkeeper and submitter of the business: 404 by the client door, hidden when they are also its accountant', async () => {
      const t = await world();
      const { w, h } = t;
      const people: Array<[string, Person]> = [['owner', w.owner], ['co-owner', await coOwnerOf(h, w.profileId)], ['bookkeeper', await t.member('BOOKKEEPER')], ['submitter', await t.member('SUBMITTER')], ['stranger', await person(h)]];
      await w.file([hoursFor(w.employees[0])]);
      for (const [who, p] of people) expect({ who, ...(await sees(t, p)) }).toEqual({ who, ...NOTHING });
      for (const [, p] of people.slice(0, 1)) expect((await t.me(p)).user.features).not.toContain('payroll_hours');
    });

    it('in the accountant’s office and in the business, whatever the role in each: hidden, and payroll itself works as before', async () => {
      const t = await world(OFFICE);
      const { w, h } = t;
      const o = await office(t);
      await o.scope(o.staff, { payroll: true });
      const both = {
        'office owner, co-owner of the business': await coOwnerOf(h, w.profileId),
        'office owner, bookkeeper': await t.member('BOOKKEEPER'),
        'office owner, submitter': await t.member('SUBMITTER'),
        'office owner, owner of the business': w.owner,
      };
      for (const p of Object.values(both)) {
        await o.join(p);
        await o.setRole(p, 'OWNER');
      }
      const filed = await w.file([hoursFor(w.employees[0])]);
      for (const [who, p] of Object.entries(both)) {
        expect({ who, ...(await sees(t, p)) }).toEqual({ who, ...HIDDEN });
        const text = await (await t.ask(p)).text();
        expect([...w.employees, filed[0]!.filingId].filter((id) => text.includes(id))).toEqual([]);
        expect((await call(h, 'GET', `${clientBase(w.profileId)}/employees`, p.auth)).status).toBe(200);
      }
      // Staff the office lets in, who are also the business's bookkeeper.
      const staffToo = await t.member('BOOKKEEPER');
      await o.join(staffToo);
      await o.scope(staffToo, { payroll: true, allClients: true });
      expect(await sees(t, staffToo)).toEqual(HIDDEN);
      expect(await sees(t, o.staff)).toEqual({ read: 1, waiting: 1, bell: 1 });
      expect(await sees(t, o.head)).toMatchObject({ read: 1, waiting: 1 });
      // The day the office's manager joins the business, everything closes, the row they already had included.
      await t.makeOwner(o.staff.userId);
      expect(await sees(t, o.staff)).toEqual(HIDDEN);
    });

    it('office staff only while an owner lets them open payroll, and only the clients they work; a submitter never', async () => {
      const t = await world(OFFICE);
      const { w, h } = t;
      const o = await office(t);
      const [submitter, elsewhere] = [await person(h), await person(h)];
      for (const p of [submitter, elsewhere]) await o.join(p);
      await o.scope(elsewhere, { payroll: true });
      await o.setRole(submitter, 'SUBMITTER');
      await w.file([hoursFor(w.employees[0])]);
      expect(await sees(t, o.staff)).toEqual(NOTHING);
      expect((await t.me(o.staff)).user.features).not.toContain('payroll_hours');
      expect(await sees(t, submitter)).toEqual(NOTHING);
      expect(await sees(t, elsewhere)).toEqual(NOTHING);
      await o.scope(o.staff, { payroll: true });
      expect(await sees(t, o.staff)).toMatchObject({ read: 1, waiting: 1 });
      expect((await t.me(o.staff)).user.features).toContain('payroll_hours');
      await o.scope(o.staff, { payroll: false });
      expect(await sees(t, o.staff)).toEqual(NOTHING);
    });

    it('ended access is a 404 on the next request; a new accountant has an empty month until the app files again', async () => {
      const t = await world();
      const { w, h } = t;
      await w.file([hoursFor(w.employees[0])]);
      expect(await sees(t, w.accountant)).toEqual({ read: 1, waiting: 1, bell: 1 });
      await w.revoke(w.accountantId);
      expect(await sees(t, w.accountant)).toEqual(NOTHING);
      const next = await giveAccess(h, w.owner, w.profileId);
      expect(await sees(t, next)).toEqual({ read: 0, waiting: 0, bell: 0 });
      // The same accountant, let in again, is a new access too.
      await giveAccess(h, w.owner, w.profileId, w.accountant);
      expect(await sees(t, w.accountant)).toEqual({ read: 0, waiting: 0, bell: 0 });
      const accountants = await w.accountants();
      const names = await Promise.all(accountants.map(async (a) => ({ id: a.id, userId: (await h.store.accountantGrants.listByOrganization(w.profileId)).find((g) => g.id === a.id)!.accountantUserId })));
      w.accountantId = names.find((n) => n.userId === next.userId)!.id;
      expect((await w.file([hoursFor(w.employees[0])]))[0]!.outcome).toBe('moved');
      expect(await sees(t, next)).toEqual({ read: 1, waiting: 1, bell: 1 });
      expect(await sees(t, w.accountant)).toEqual({ read: 0, waiting: 0, bell: 0 });
    });

    it('two accountants with their own access: only the one it was filed to', async () => {
      const t = await world();
      const { w, h } = t;
      const second = await giveAccess(h, w.owner, w.profileId);
      await w.file([hoursFor(w.employees[0])]);
      expect(await sees(t, w.accountant)).toEqual({ read: 1, waiting: 1, bell: 1 });
      expect(await sees(t, second)).toEqual({ read: 0, waiting: 0, bell: 0 });
    });

    it('goes through the same door as the rest of payroll, the plan’s check included', async () => {
      const t = await world({ accountantPlan: { on: true, freeClients: 0, maxClients: 100 } });
      const { w, h, ask } = t;
      await w.file([hoursFor(w.employees[0])]);
      const rest = await call(h, 'GET', `${clientBase(w.profileId)}/employees`, w.accountant.auth);
      const hours = await ask(w.accountant);
      // MUT-1724 retired the cap, so the check lets everyone through today; what it answers is what this route answers.
      expect(hours.status).toBe(rest.status);
    });
  });

  describe(`${name}: the accountant hears of it`, () => {
    it('one push and one bell row with the client and the month; nothing more within 24 hours, once more after', async () => {
      const t = await world();
      const { w, h, sender } = t;
      const [a, b] = w.employees;
      await t.phone(w.accountant, 'accountant-phone');
      await t.phone(w.owner, 'owner-phone');
      const mails = h.transport.list({}).length;
      await w.file([hoursFor(a)]);
      expect(sender.deliveries.map((d) => [d.token, d.body, d.data])).toEqual([['accountant-phone', expect.stringMatching(/: hours for November 2026 are in$/), { kind: HOURS_KIND, profileId: w.profileId, month: MONTH }]]);
      const profileName = (await h.store.organizations.getById(w.profileId))!.name;
      expect(sender.deliveries[0]!.body).toContain(profileName);
      expect(await t.bell(w.accountant)).toEqual([expect.objectContaining({ subject: MONTH, profileId: w.profileId, profileName, read: false, target: { type: 'payroll', profileId: w.profileId, month: MONTH } })]);
      expect(await t.bell(w.owner)).toEqual([]);

      await w.file([hoursFor(b), hoursFor(a, { version: 2, sickDays: 1 })]);
      await w.file([hoursFor(a, { version: 2, sickDays: 1 })]);
      w.later(23 * 60 + 59);
      await w.file([hoursFor(a, { version: 3 })]);
      expect(sender.deliveries).toHaveLength(1);
      expect(t.channels()).toEqual(['bell', 'push']);
      w.later(1);
      await w.file([hoursFor(a, { version: 4, sickDays: 1 })]);
      expect(sender.deliveries).toHaveLength(2);
      expect(await t.bell(w.accountant)).toHaveLength(2);
      expect(t.channels()).toEqual(['bell', 'push', 'bell', 'push']);
      expect(h.transport.list({})).toHaveLength(mails);
    });

    it('another month of the same client is another notification, under a key a phone takes', async () => {
      const t = await world();
      const { w, h, sender } = t;
      await t.phone(w.accountant, 'accountant-phone');
      h.setNow(new Date('2026-12-02T09:00:00.000Z'));
      await w.file([hoursFor(w.employees[0])]);
      h.setNow(new Date('2026-12-03T09:00:00.000Z'));
      expect((await w.put([hoursFor(w.employees[0], { days: 0, minutes: 0, perDay: [], sickPeriods: [] })], { month: '2026-12' }, undefined, '2026-12')).status).toBe(200);
      const keys = sender.deliveries.map((d) => d.collapseKey!);
      expect(keys).toEqual([`${HOURS_KIND}:${w.profileId}:2026-11`, `${HOURS_KIND}:${w.profileId}:2026-12`]);
      for (const key of keys) expect(Buffer.byteLength(key)).toBeLessThanOrEqual(64);
      expect((await t.bell(w.accountant)).map((r) => r.subject)).toEqual(['2026-12', '2026-11']);
    });

    it('two calls at once tell once', async () => {
      const t = await world();
      const { w, sender } = t;
      await t.phone(w.accountant, 'accountant-phone');
      const both = await Promise.all(w.employees.map((e) => w.put([hoursFor(e)])));
      expect(both.map((r) => r.status)).toEqual([200, 200]);
      expect(sender.deliveries).toHaveLength(1);
      expect(await t.bell(w.accountant)).toHaveLength(1);
      expect(t.channels()).toEqual(['bell', 'push']);
    });

    it('an unchanged or refused call tells nobody', async () => {
      const t = await world();
      const { w } = t;
      await w.file([hoursFor(w.employees[0], { version: 2 })]);
      w.later(25 * 60);
      await w.file([hoursFor(w.employees[0], { version: 2 })]);
      expect((await w.put([hoursFor(w.employees[0])])).status).toBe(409);
      expect(await t.bell(w.accountant)).toHaveLength(1);
    });

    it('follows the accountant notices’ switch and quiet hours; the bell row is there either way', async () => {
      const t = await world();
      const { w, h, sender } = t;
      await t.phone(w.accountant, 'accountant-phone');
      await h.store.users.setMailCategory(w.accountant.userId, 'accountantNotices', true, h.now());
      await w.file([hoursFor(w.employees[0])]);
      expect(sender.deliveries).toEqual([]);
      expect(t.channels()).toEqual(['bell']);

      const quiet = await world();
      await quiet.phone(quiet.w.accountant, 'accountant-phone');
      quiet.h.setNow(new Date('2026-11-06T20:30:00.000Z'));
      await quiet.w.file([hoursFor(quiet.w.employees[0])]);
      expect(quiet.sender.deliveries).toEqual([]);
      expect(await quiet.bell(quiet.w.accountant)).toHaveLength(1);
    });

    it('in an office: the client’s manager when they may read it, else the owners, else whoever may; never someone of the business', async () => {
      const t = await world(OFFICE);
      const { w, h } = t;
      const o = await office(t);
      const told = async (people: Record<string, Person>) => {
        const out: string[] = [];
        for (const [who, p] of Object.entries(people)) if ((await h.store.notifications.recentOf(p.userId, new Date(0), 50)).some((r) => r.kind === HOURS_KIND)) out.push(who);
        return out;
      };
      const people = { head: o.head, staff: o.staff, owner: w.owner };
      // The manager may not open payroll: it goes to those who may.
      await w.file([hoursFor(w.employees[0])]);
      expect(await told(people)).toEqual(['head']);
      await o.scope(o.staff, { payroll: true });
      w.later(25 * 60);
      await w.file([hoursFor(w.employees[0], { version: 2 })]);
      expect(await told(people)).toEqual(['head', 'staff']);

      // Nobody manages it, and the office's owner joined the business: down to the staff who may.
      const second = await world(OFFICE);
      const p = await office(second);
      await p.scope(p.staff, { payroll: true, allClients: true });
      await p.manage(null);
      await second.makeOwner(p.head.userId);
      await second.w.file([hoursFor(second.w.employees[0])]);
      expect([(await second.bell(p.staff)).length, (await second.h.store.notifications.recentOf(p.head.userId, new Date(0), 50)).filter((r) => r.kind === HOURS_KIND).length]).toEqual([1, 0]);
    });

    it('a failure to tell never fails the filing', async () => {
      const t = await world();
      const { w, h } = t;
      const { recentOf } = h.store.notifications;
      h.store.notifications.recentOf = async () => { throw new Error('connection lost'); };
      try {
        await w.file([hoursFor(w.employees[0])]);
      } finally {
        h.store.notifications.recentOf = recentOf;
      }
      expect((await t.waiting(w.accountant)).length).toBe(1);
    });

    it('a phone from before gets no row and no dot until it says `hours`; the row marks read', async () => {
      const t = await world();
      const { w, h } = t;
      await w.file([hoursFor(w.employees[0])]);
      const old = { ...PHONE, 'x-mutaba3a-notices': 'approvals, joined, taken' };
      const fresh = { ...PHONE, 'x-mutaba3a-notices': 'approvals, joined, taken, hours' };
      expect([await t.bell(w.accountant, old), (await t.me(w.accountant, old)).notificationsUnread]).toEqual([[], false]);
      const [row] = await t.bell(w.accountant, fresh);
      expect((await t.me(w.accountant, fresh)).notificationsUnread).toBe(true);
      expect((await h.app.request(`/v1/me/notifications/${row!.id as string}/read`, { method: 'POST', headers: { ...w.accountant.auth, ...fresh } })).status).toBe(204);
      expect((await t.me(w.accountant, fresh)).notificationsUnread).toBe(false);
    });

    it('has words in the three languages', () => {
      const vars = { year: 2026, month: 11 };
      const names = { client: 'Saleh & Co' };
      expect(renderPush(HOURS_KIND, vars, 'ar', names).body).toBe('وصلت ساعات العمل عن تشرين الثاني 2026: \u2068Saleh & Co\u2069');
      expect(renderPush(HOURS_KIND, vars, 'en', names).body).toBe('Saleh & Co: hours for November 2026 are in');
      expect(renderPush(HOURS_KIND, vars, 'he', names).body).toBe('\u2068Saleh & Co\u2069: התקבלו שעות העבודה לחודש נובמבר 2026');
      expect(renderPush(HOURS_KIND, vars, 'en').body).toBe('Hours for November 2026 are in');
    });
  });

  describe(`${name}: Waiting for you`, () => {
    it('one row per client and month, counting employees, until each has a payslip newer than their hours', async () => {
      const t = await world();
      const { w, h, waiting } = t;
      const [a, b] = w.employees;
      expect(await waiting(w.accountant)).toEqual([]);
      const arrived = h.now().toISOString();
      await w.file([hoursFor(a)]);
      w.later(5);
      await w.file([hoursFor(b)]);
      const name = (await h.store.organizations.getById(w.profileId))!.name;
      const row = { id: `payroll_hours:${w.profileId}:${MONTH}`, action: 'OPEN', opens: { kind: 'PAYROLL_MONTH', id: MONTH }, party: null, number: null, amountMinor: null, currency: null, dueOn: null, at: arrived, note: null, count: 2, period: null, client: { profileId: w.profileId, name } };
      expect(await waiting(w.accountant)).toEqual([row]);
      const slip = await w.payslip(a);
      expect(await waiting(w.accountant)).toEqual([{ ...row, count: 1, at: h.now().toISOString() }]);
      await w.payslip(b);
      expect(await waiting(w.accountant)).toEqual([]);
      w.later(5);
      await w.file([hoursFor(a, { version: 2, sickDays: 1 })]);
      expect((await waiting(w.accountant)).map((r) => r.count)).toEqual([1]);
      w.later(5);
      const replaced = await w.payslip(a);
      expect(await waiting(w.accountant)).toEqual([]);
      await w.withdraw(a, replaced);
      expect(slip).not.toBe(replaced);
      expect((await waiting(w.accountant)).map((r) => r.count)).toEqual([1]);
    });

    it('several clients and months; a failing read is named and the rest are answered', async () => {
      const t = await world();
      const { w, h } = t;
      const other = await hoursWorld(h);
      await other.revoke(other.accountantId);
      await giveAccess(h, other.owner, other.profileId, w.accountant);
      other.accountantId = (await other.accountants())[0]!.id;
      await w.file([hoursFor(w.employees[0])]);
      w.later(5);
      await other.file(other.employees.map((e) => hoursFor(e)));
      expect((await t.waiting(w.accountant)).map((r) => [r.client.profileId, r.count])).toEqual([[w.profileId, 1], [other.profileId, 2]]);
      const { waiting } = h.store.payrollHours;
      h.store.payrollHours.waiting = async () => { throw new Error('connection lost'); };
      try {
        const body = await read(await h.app.request('/v1/clients/waiting', { headers: w.accountant.auth }));
        expect([body.status, body.failed]).toEqual(['partial', [{ source: 'payroll_hours', filter: 'DOCUMENTS' }]]);
      } finally {
        h.store.payrollHours.waiting = waiting;
      }
    });
  });

  describe(`${name}: PAYROLL_HOURS off`, () => {
    it('404 before sign-in, and nothing says hours: not Me, the bell, its dot, or Waiting', async () => {
      const t = await world();
      const { w } = t;
      await w.file([hoursFor(w.employees[0])]);
      expect((await t.me(w.accountant)).user.features).toContain('payroll_hours');
      const off = hoursHarness(w.h.store, { businessHome: true, payrollHours: null });
      const url = `${clientBase(w.profileId)}/hours?month=${MONTH}`;
      for (const headers of [{}, w.accountant.auth]) expect((await off.app.request(url, { headers })).status).toBe(404);
      const me = await read(await off.app.request('/v1/me', { headers: w.accountant.auth }));
      expect([me.user.features.includes('payroll'), me.notificationsUnread]).toEqual([true, false]);
      for (const text of [JSON.stringify(me), await (await off.app.request('/v1/me/notifications', { headers: w.accountant.auth })).text(), await (await off.app.request('/v1/clients/waiting', { headers: w.accountant.auth })).text()]) expect(text).not.toMatch(/payroll_hours|PAYROLL_MONTH/);
    });
  });

  describe(`${name}: no other door`, () => {
    it('the owner’s door, a key, the app’s token and no credential at all', async () => {
      const t = await world();
      const { w, h } = t;
      await w.file([hoursFor(w.employees[0])]);
      for (const headers of [w.owner.auth, w.accountant.auth]) expect((await h.app.request(`${ownerBase(w.profileId)}/hours?month=${MONTH}`, { headers })).status).toBe(404);
      const url = `${clientBase(w.profileId)}/hours?month=${MONTH}`;
      for (const headers of [{}, { 'x-service-token': 'mthool-service-token-with-at-least-32-chars' }, { authorization: `Bearer mk_test_${randomUUID()}` }]) expect((await h.app.request(url, { headers: headers as Record<string, string> })).status).toBeGreaterThanOrEqual(401);
      const owner = await t.me(w.owner);
      expect(JSON.stringify(owner)).not.toMatch(/payroll_hours/);
    });
  });
}
