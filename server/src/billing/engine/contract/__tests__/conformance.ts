import { beforeEach, describe, expect, it } from 'vitest';

/**
 * What any billing engine must do (BAR-143, docs/bar-123/plan.md §3 and §4.2). Barmajiyat runs it on the reference engine;
 * MTB3A vendors this one file and runs it on its own server with Stripe test clocks. It imports nothing but vitest and
 * talks only through the adapter, so it holds no price: amounts are compared with what the engine says a line costs.
 */
export interface EngineAdapter {
  /** One call to the port, authenticated as the door (or with the operator's key), and as `uid` when given. `key`: the Idempotency-Key (one is made when absent). */
  call(method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE', path: string, opts?: { body?: unknown; uid?: string; key?: string; operator?: boolean }): Promise<{ status: number; body: any }>;
  /** Moves the clock to noon of a day in Asia/Jerusalem, doing on the way everything a passing day does. */
  advanceTo(isoDate: string): Promise<void>;
  seedPerson(): Promise<{ uid: string; email: string }>;
  seedOrg(ownerUid: string): Promise<string>;
  /** The organization's `app` is covered by a person's own plan: `uid`'s when given. */
  cover(orgId: string, app: string, plan: string, uid?: string, interval?: 'month' | 'year'): Promise<void>;
  /** That person's plan was ended for `endsOn`, goes on (`{}`), its payment failed and it is still on, or it is gone (`null`). */
  changeCover(orgId: string, app: string, to: { endsOn?: string; failing?: boolean } | null): Promise<void>;
  /** The person has `plan` of `app` as a gift, with no end, and it covers these organizations. Answers its `grantRef`. */
  grantPerson(uid: string, app: string, plan: string, orgIds: string[]): Promise<string>;
  /** Has `line` start the day after the organization's grant of that app ends, as a move plans it (0.9.0). */
  planLine(orgId: string, line: string): Promise<void>;
  /** The account's card, as the hosted page would leave it: one that pays, one that is refused, or one that pays these invoices only (0.21.0). Everything open is tried with it at once. */
  setCard(accountId: string, card: 'pays' | 'declines' | { pays: string[] }): Promise<void>;
  /** The account owes `minor` from earlier bills too small for the card (MUT-2827). Without it the carried-amount cases are skipped: the engine has no way to be put in that state. */
  carry?(accountId: string, minor: number): Promise<void>;
  /** Opens or closes sales, as the engine's own switch does (BAR-341). Without it those cases are skipped. */
  setSales?(open: boolean): Promise<void>;
  /** `false`: this engine doesn't issue pilot invoices yet (BAR-326), and those cases are skipped. It tests itself that both routes answer 404. */
  pilotInvoices?: false;
  /** Every event sent to the door so far, oldest first. */
  events(): Promise<{ id: string; type: string; orgId?: string; version: number; at: string }[]>;
}

/** What the engine's jurisdiction table says of an invoice address (0.15.0, BAR-219). */
export interface ConformanceRow { provider: string; seller: string; issuedBy: 'provider' | 'mtb3a' }
export interface ConformanceOptions {
  /** The part of an amount the engine adds as VAT for an address in Israel. 0 while that tax is switched off there. Default 0.18. */
  vat?: number;
  /** Israel's row, and that of a country with none of its own (the suite uses GB). Default: the table as Barmajiyat ships it. */
  rows?: { il: ConformanceRow; other: ConformanceRow };
}

/** `make` gives a fresh engine whose clock is at noon on `start`. Every test makes its own. */
export function engineConformance(make: (start: string) => Promise<EngineAdapter> | EngineAdapter, options: ConformanceOptions = {}): void {
  const vat = options.vat ?? 0.18;
  const rows = options.rows ?? { il: { provider: 'stripe', seller: 'Barmajiyat Ltd', issuedBy: 'mtb3a' }, other: { provider: 'stripe', seller: 'Barmajiyat Ltd', issuedBy: 'provider' } };
  const SOLO = 'mtb3a.solo';
  /** Two plans of one app with a trial. MTB3A's line has neither a trial nor a bigger plan. */
  const STARTER = 'malafat.starter';
  const PROFESSIONAL = 'malafat.professional';
  const EMPLOYEES = 'mthool.employees';
  const BASIC = 'makhzan.basic';
  const PLUS = 'makhzan.plus';
  let e: EngineAdapter;
  let owner: { uid: string; email: string };
  let org: string;

  const ok = async (r: Promise<{ status: number; body: any }>, status = 200): Promise<any> => {
    const x = await r;
    expect(x.status, JSON.stringify(x.body)).toBe(status);
    return x.body;
  };
  const refused = async (r: Promise<{ status: number; body: any }>, status: number, code: string) => {
    const x = await r;
    expect([x.status, x.body?.error?.code]).toEqual([status, code]);
  };
  const account = async (uid: string, currency = 'ILS', card: 'pays' | 'declines' | null = 'pays'): Promise<string> => {
    const a = await ok(e.call('POST', '/engine/v1/accounts', { uid, body: { name: 'Account', currency, billTo: { legalName: 'Account Ltd', email: 'billing@example.test', address: { country: 'IL' } } } }), 201);
    if (card) await e.setCard(a.id, card);
    return a.id as string;
  };
  const at = (orgId: string) => `/engine/v1/orgs/${orgId}`;
  const pay = (orgId: string, uid: string, accountId: string) => e.call('PUT', `${at(orgId)}/payer`, { uid, body: { accountId } });
  const add = (orgId: string, line: string, body: object = {}) => e.call('PUT', `${at(orgId)}/lines/${line}`, { uid: owner.uid, body });
  const end = (orgId: string, line: string) => e.call('DELETE', `${at(orgId)}/lines/${line}`, { uid: owner.uid });
  const count = (orgId: string, month: string, quantity: number, digest = `d-${quantity}`, extra: object = {}) => e.call('PUT', `${at(orgId)}/lines/${EMPLOYEES}/quantity/${month}`, { body: { quantity, digest, ...extra } });
  const claim = (claimedOn: string, previousOwner = owner.uid) => e.call('POST', `${at(org)}/payer/handover`, { body: { claimedOn, previousOwner } });
  const charged = (accountId: string, uid: string, month: string) => ok(e.call('GET', `/engine/v1/accounts/${accountId}/charges?month=${month}`, { uid }));
  const bill = (orgId: string) => ok(e.call('GET', `${at(orgId)}/subscription`));
  const charges = async (orgId: string, ...months: string[]): Promise<any[]> => (await Promise.all(months.map((m) => ok(e.call('GET', `${at(orgId)}/charges?month=${m}`))))).flat();
  const on = async (orgId: string, key: string): Promise<boolean> => (await ok(e.call('GET', `${at(orgId)}/entitlements`))).items.some((i: any) => i.key === key && i.on === true);
  describe('whether sales are open (BAR-341)', () => {
    beforeEach(async () => { e = await make('2027-01-01'); owner = await e.seedPerson(); org = await e.seedOrg(owner.uid); });
    it('is left out, or is yes or no', async () => {
      expect(['undefined', 'boolean']).toContain(typeof (await bill(org)).salesOpen);
    });
    it('is said of every organization, with a payer or without, and of a change\'s answer too', async ({ skip }) => {
      if (!e.setSales) return skip();
      const other = await e.seedOrg(owner.uid);
      await e.setSales(true);
      await ok(pay(org, owner.uid, await account(owner.uid)));
      expect((await ok(add(org, SOLO))).salesOpen).toBe(true);
      expect([(await bill(org)).salesOpen, (await bill(other)).salesOpen]).toEqual([true, true]);
    });
    it('an account says it too, and a request to pay, to someone with no business', async ({ skip }) => {
      if (!e.setSales) return skip();
      const who = await e.seedPerson(), a = await account(who.uid);
      await ok(e.call('PUT', `${at(org)}/payer`, { uid: owner.uid, body: { email: who.email, lines: [{ line: SOLO }] } }), 202);
      const said = async () => [
        (await ok(e.call('GET', `/engine/v1/accounts/${a}`, { uid: who.uid }))).salesOpen, (await ok(e.call('GET', `/engine/v1/people/${who.uid}/accounts`, { uid: who.uid })))[0].salesOpen,
        (await ok(e.call('GET', `/engine/v1/people/${who.uid}/payer-requests`, { uid: who.uid })))[0].salesOpen,
      ];
      await e.setSales(true);
      expect(await said()).toEqual([true, true, true]);
      await e.setSales(false);
      for (const open of await said()) expect(open ?? false).toBe(false);
    });
    it('only says so: while it says closed a line is bought the same, or refused with nothing bought by an engine that is closed itself', async ({ skip }) => {
      if (!e.setSales) return skip();
      // An engine that is closed itself may refuse a new account too: that comes first.
      await ok(pay(org, owner.uid, await account(owner.uid)));
      await e.setSales(false);
      const r = await add(org, SOLO);
      if (r.status === 200) return expect(r.body.lines.map((l: any) => l.line)).toContain(SOLO);
      expect([r.status, r.body?.error?.code]).toEqual([409, 'NO_PRICE']);
      expect((await bill(org)).lines).toEqual([]);
      await e.setSales(true);
      await ok(add(org, SOLO));
    });
    it('closed is never said as open', async ({ skip }) => {
      if (!e.setSales) return skip();
      await e.setSales(true);
      await e.setSales(false);
      expect((await bill(org)).salesOpen ?? false).toBe(false);
    });
  });
  const priceOf = async (orgId: string, line: string): Promise<number> => (await bill(orgId)).lines.find((l: any) => l.line === line).amountMinor;
  /** An organization with a line two months old, past any trial: added on 1 January, today 10 March. */
  const pastTrial = async (accountId: string, body: object = {}, line = SOLO) => {
    await ok(pay(org, owner.uid, accountId));
    await ok(add(org, line, body));
    await e.advanceTo('2027-03-10');
  };
  /** What the operator's setup fee of an app is charged as. */
  const FEE = 'mthool.setup_fee';
  /** Nobody pays twice: one row for each line and month. */
  const onlyOnce = (rows: any[]) => expect(new Set(rows.map((c) => `${c.line}|${c.month}`)).size).toBe(rows.length);

  describe('billing engine conformance', () => {
    beforeEach(async () => {
      e = await make('2027-01-01');
      owner = await e.seedPerson();
      org = await e.seedOrg(owner.uid);
    });

    describe('one charge for each organization, line and month', () => {
      it('charges a flat line once a month, on the 4th, on one invoice with last month\'s count', async () => {
        const a = await account(owner.uid);
        await pastTrial(a);
        await ok(add(org, EMPLOYEES));
        await e.advanceTo('2027-04-03');
        expect(await charges(org, '2027-04')).toEqual([]);
        await e.advanceTo('2027-04-04');
        await ok(count(org, '2027-03', 7));
        const [flat] = await charges(org, '2027-04');
        const units = (await charges(org, '2027-03')).find((c) => c.line === EMPLOYEES);
        expect(flat).toMatchObject({ line: SOLO, accountId: a, status: 'paid', amountMinor: await priceOf(org, SOLO) });
        expect(units).toMatchObject({ accountId: a, status: 'paid', amountMinor: 7 * (await priceOf(org, EMPLOYEES)) });
        expect(units.invoiceId).toBe(flat.invoiceId);
        await e.advanceTo('2027-04-30');
        onlyOnce(await charges(org, '2027-02', '2027-03', '2027-04'));
      });

      it('gives the same answer to a retry of every write, and does nothing the second time', async () => {
        const twice = async (method: 'POST' | 'PUT' | 'PATCH' | 'DELETE', path: string, body?: unknown, uid?: string) => {
          const opts = { ...(body !== undefined ? { body } : {}), ...(uid ? { uid } : {}), key: `k-${path.length}-${method}-${Math.random().toString(36).slice(2, 10)}` };
          const first = await e.call(method, path, opts);
          expect(first.status, `${method} ${path} ${JSON.stringify(first.body)}`).toBeLessThan(300);
          expect(await e.call(method, path, opts), `${method} ${path}`).toEqual(first);
          return first.body;
        };
        const manager = await e.seedPerson();
        const body = { name: 'A', currency: 'ILS', billTo: { legalName: 'A Ltd', email: 'a@example.test', address: { country: 'IL' } } };
        const { id } = await twice('POST', '/engine/v1/accounts', body, owner.uid);
        expect((await ok(e.call('GET', `/engine/v1/people/${owner.uid}/accounts`, { uid: owner.uid })))).toHaveLength(1);
        await e.setCard(id, 'pays');
        await twice('PATCH', `/engine/v1/accounts/${id}`, { name: 'B' }, owner.uid);
        await twice('PUT', `/engine/v1/accounts/${id}/managers/${manager.uid}`, {}, owner.uid);
        await twice('PUT', `${at(org)}/payer`, { accountId: id }, owner.uid);
        await twice('PUT', `${at(org)}/lines/${SOLO}`, {}, owner.uid);
        await twice('PUT', `${at(org)}/lines/${EMPLOYEES}`, {}, owner.uid);
        await e.advanceTo('2027-02-04');
        await twice('PUT', `${at(org)}/lines/${EMPLOYEES}/quantity/2027-01`, { quantity: 3, digest: 'x' });
        await twice('DELETE', `${at(org)}/lines/${EMPLOYEES}`, undefined, owner.uid);
        await twice('DELETE', `${at(org)}/payer`, undefined, owner.uid);
        await twice('PUT', `${at(org)}/payer/keep`, {}, owner.uid);
        await twice('POST', `${at(org)}/payer/handover`, { previousOwner: owner.uid });
        await twice('POST', `/engine/v1/accounts/${id}/owner`, { uid: manager.uid }, owner.uid);
        await e.advanceTo('2027-02-28');
        onlyOnce(await charges(org, '2027-01', '2027-02'));
      });

      it('refuses one Idempotency-Key for two different writes', async () => {
        const a = await account(owner.uid);
        await ok(e.call('PATCH', `/engine/v1/accounts/${a}`, { uid: owner.uid, body: { name: 'One' }, key: 'same' }));
        await refused(e.call('PATCH', `/engine/v1/accounts/${a}`, { uid: owner.uid, body: { name: 'Two' }, key: 'same' }), 409, 'IDEMPOTENCY_CONFLICT');
      });

      it('takes a replayed quantity once, and refuses another count after the charge', async () => {
        const a = await account(owner.uid);
        await ok(pay(org, owner.uid, a));
        await ok(add(org, EMPLOYEES));
        await refused(count(org, '2027-01', 5), 409, 'PERIOD_OPEN');
        await e.advanceTo('2027-02-04');
        await ok(count(org, '2027-01', 5));
        await ok(count(org, '2027-01', 5));
        await refused(count(org, '2027-01', 6), 409, 'ALREADY_CHARGED');
        const rows = await charges(org, '2027-01');
        expect(rows).toHaveLength(1);
        expect(rows[0]).toMatchObject({ quantity: 5, amountMinor: 5 * (await priceOf(org, EMPLOYEES)) });
      });

      it('prorates the first part-month by days, and never charges the trial', async () => {
        const a = await account(owner.uid);
        await ok(pay(org, owner.uid, a));
        await ok(add(org, STARTER));
        const { trialEndsOn } = (await bill(org)).lines[0];
        expect(trialEndsOn).toBe('2027-01-14');
        await e.advanceTo('2027-01-14');
        expect(await charges(org, '2027-01')).toEqual([]);
        await e.advanceTo('2027-02-04');
        const price = await priceOf(org, STARTER);
        expect(await charges(org, '2027-01', '2027-02')).toMatchObject([{ month: '2027-01', amountMinor: Math.round((price * 17) / 31) }, { month: '2027-02', amountMinor: price }]);
      });

      it('returns VAT beside every amount', async () => {
        const a = await account(owner.uid);
        await pastTrial(a);
        const [c] = await charges(org, '2027-03');
        expect(c.taxMinor).toBe(Math.round(c.amountMinor * vat));
        expect((await bill(org)).nextCharge).toMatchObject({ on: '2027-04-04', amountMinor: c.amountMinor, taxMinor: c.taxMinor });
      });
    });

    // MUT-2634: packs on a business's bill.
    describe('packs', () => {
      const DOCS = 'mtb3a.pack_documents';
      const max = async (key: string): Promise<number | undefined> => (await ok(e.call('GET', `${at(org)}/entitlements`))).items.find((i: any) => i.key === key)?.limits.max;
      const packLine = async (line: string): Promise<any> => (await bill(org)).lines.find((l: any) => l.line === line);
      /** A business that pays for its plan by the month, or `interval`, on 1 January. */
      const paying = async (body: object = {}) => {
        const a = await account(owner.uid);
        await ok(pay(org, owner.uid, a));
        await ok(add(org, SOLO, body));
        return a;
      };

      it('needs the plan', async () => {
        await ok(pay(org, owner.uid, await account(owner.uid)));
        await refused(add(org, DOCS), 409, 'LINE_REQUIRES');
      });

      it('added mid-month, is charged in full that day and adds to the limit at once', async () => {
        await paying();
        const documents = (await max('mtb3a.documents_per_month'))!;
        await e.advanceTo('2027-01-20');
        await ok(add(org, DOCS));
        const price = await priceOf(org, DOCS);
        expect((await charges(org, '2027-01')).filter((c) => c.line === DOCS)).toMatchObject([{ amountMinor: price, status: 'paid' }]);
        expect(await max('mtb3a.documents_per_month')).toBe(documents + 250);
        await e.advanceTo('2027-02-04');
        expect((await charges(org, '2027-02')).filter((c) => c.line === DOCS)).toMatchObject([{ amountMinor: price }]);
      });

      it('is billed by the year beside a yearly plan', async () => {
        await paying({ interval: 'year' });
        await e.advanceTo('2027-03-20');
        await ok(add(org, DOCS));
        expect(await packLine(DOCS)).toMatchObject({ interval: 'year' });
        const price = await priceOf(org, DOCS);
        await e.advanceTo('2028-02-28');
        expect((await charges(org, '2027-03', '2027-04', '2028-01')).filter((c) => c.line === DOCS)).toMatchObject([{ month: '2027-03', amountMinor: Math.round((price * 10) / 12) }, { month: '2028-01', amountMinor: price }]);
      });

      it('by the month beside a yearly plan when asked, and never by the year beside a monthly one (0.19.0)', async () => {
        await paying({ interval: 'year' });
        await ok(add(org, DOCS, { interval: 'month' }));
        expect(await packLine(DOCS)).toMatchObject({ interval: 'month' });
        await e.advanceTo('2027-02-04');
        const price = await priceOf(org, DOCS);
        expect((await charges(org, '2027-01', '2027-02')).filter((c) => c.line === DOCS).map((c) => c.amountMinor)).toEqual([price, price]);
        await refused(add(org, DOCS, { interval: 'year' }), 409, 'INTERVAL_KEPT');
        const monthly = await e.seedOrg(owner.uid);
        await ok(pay(monthly, owner.uid, await account(owner.uid))); await ok(add(monthly, SOLO));
        await refused(add(monthly, DOCS, { interval: 'year' }), 409, 'INTERVAL_KEPT');
      });

      it('removed, stays to the month\'s end, and is free to take back until then', async () => {
        await paying();
        await ok(add(org, DOCS));
        const documents = (await max('mtb3a.documents_per_month'))!;
        await ok(end(org, DOCS));
        expect(await packLine(DOCS)).toMatchObject({ endsAt: '2027-01-31' });
        expect(await max('mtb3a.documents_per_month')).toBe(documents);
        await ok(add(org, DOCS));
        expect((await charges(org, '2027-01')).filter((c) => c.line === DOCS)).toHaveLength(1);
        await ok(end(org, DOCS));
        await e.advanceTo('2027-02-04');
        expect(await packLine(DOCS)).toBeUndefined();
        expect(await max('mtb3a.documents_per_month')).toBe(documents - 250);
        expect((await charges(org, '2027-02')).filter((c) => c.line === DOCS)).toEqual([]);
      });

      it('ends with its plan', async () => {
        await paying();
        await ok(add(org, DOCS));
        await ok(end(org, SOLO));
        expect(await packLine(DOCS)).toMatchObject({ endsAt: '2027-01-31' });
      });

      it('takes a number only where there can be several', async () => {
        await paying();
        await refused(add(org, DOCS, { quantity: 2 }), 400, 'VALIDATION_FAILED');
      });
    });

    describe('changing who pays', () => {
      it('takes effect at the month\'s end: the old account pays this month, the new one from the next', async () => {
        const [x, y] = [await account(owner.uid), await account(owner.uid)];
        await pastTrial(x);
        await ok(add(org, EMPLOYEES));
        expect(await ok(pay(org, owner.uid, y))).toMatchObject({ effectiveFrom: '2027-04-01' });
        expect(await bill(org)).toMatchObject({ payer: { accountId: x, endsOn: '2027-03-31' }, nextPayer: { accountId: y, from: '2027-04-01' } });
        await e.advanceTo('2027-04-04');
        await ok(count(org, '2027-03', 4));
        const rows = await charges(org, '2027-03', '2027-04');
        onlyOnce(rows);
        expect(rows.map((c) => [c.line, c.month, c.accountId]).sort()).toEqual([[SOLO, '2027-03', x], [SOLO, '2027-04', y], [EMPLOYEES, '2027-03', x]].sort());
      });

      it('leaves a yearly line with the account that paid it until its renewal', async () => {
        const [x, y] = [await account(owner.uid), await account(owner.uid)];
        // Added on 1 March, so the year runs to the end of February.
        await e.advanceTo('2027-03-01');
        await ok(pay(org, owner.uid, x));
        await ok(add(org, SOLO, { interval: 'year' }));
        await e.advanceTo('2027-06-15');
        expect((await charges(org, '2027-03'))).toMatchObject([{ accountId: x, status: 'paid' }]);
        const change = await ok(pay(org, owner.uid, y));
        expect(change.lines).toEqual([{ line: SOLO, from: '2028-03-01' }]);
        await e.advanceTo('2028-03-04');
        const months = ['2027-04', '2027-05', '2027-06', '2027-07', '2027-08', '2027-09', '2027-10', '2027-11', '2027-12', '2028-01', '2028-02'];
        expect(await charges(org, ...months)).toEqual([]);
        expect(await charges(org, '2028-03')).toMatchObject([{ accountId: y, status: 'paid' }]);
      });

      it('takes effect at once when the month is unpaid: the new account pays it once, the old one never', async () => {
        const [x, y] = [await account(owner.uid), await account(owner.uid)];
        await pastTrial(x);
        await e.setCard(x, 'declines');
        await e.advanceTo('2027-04-10');
        expect(await bill(org)).toMatchObject({ status: 'past_due', unpaid: { since: '2027-04-04' } });
        expect(await ok(pay(org, owner.uid, y))).toEqual({ effectiveFrom: '2027-04-10' });
        await e.setCard(x, 'pays');
        await e.advanceTo('2027-04-30');
        expect(await charges(org, '2027-04')).toMatchObject([{ accountId: y, status: 'paid' }]);
        expect((await bill(org)).status).toBe('active');
        expect((await ok(e.call('GET', `/engine/v1/accounts/${x}/invoices`, { uid: owner.uid }))).items.filter((i: any) => i.period === '2027-04' && i.status !== 'void')).toEqual([]);
      });

      it('takes effect at once when nobody pays yet', async () => {
        expect(await ok(pay(org, owner.uid, await account(owner.uid)))).toEqual({ effectiveFrom: '2027-01-01' });
      });

      it('refuses an account the person isn\'t on, as if it didn\'t exist', async () => {
        const stranger = await e.seedPerson();
        await refused(pay(org, owner.uid, await account(stranger.uid)), 404, 'ACCOUNT_NOT_FOUND');
      });

      it('asks someone else by email, and approving sets the payer and adds the waiting lines in one call', async () => {
        const payer = await e.seedPerson();
        const stranger = await e.seedPerson();
        const { request } = await ok(e.call('PUT', `${at(org)}/payer`, { uid: owner.uid, body: { email: payer.email, lines: [{ line: EMPLOYEES }] } }), 202);
        const a = await account(payer.uid);
        const seen = await ok(e.call('GET', `/engine/v1/people/${payer.uid}/payer-requests`, { uid: payer.uid }));
        expect(seen).toMatchObject([{ id: request.id, orgId: org, lines: [{ line: EMPLOYEES }], first: [{ accountId: a }] }]);
        await refused(e.call('POST', `${at(org)}/payer/requests/${request.id}/approve`, { uid: stranger.uid, body: { accountId: a } }), 404, 'REQUEST_NOT_FOUND');
        await ok(e.call('POST', `${at(org)}/payer/requests/${request.id}/approve`, { uid: payer.uid, body: { accountId: a } }));
        expect(await bill(org)).toMatchObject({ status: 'active', payer: { accountId: a }, lines: [{ line: EMPLOYEES }] });
      });

      it('takes a request for an address nobody has as any other, and a second request for the organization replaces the first', async () => {
        const payer = await e.seedPerson();
        const ask = (email: string) => e.call('PUT', `${at(org)}/payer`, { uid: owner.uid, body: { email } });
        const first = await ok(ask('nobody@nowhere.test'), 202);
        expect(Object.keys(first)).toEqual(['request']);
        expect(Object.keys(first.request).sort()).toEqual(['expiresAt', 'id']);
        const second = await ok(ask(payer.email), 202);
        expect(Object.keys(second.request).sort()).toEqual(['expiresAt', 'id']);
        await refused(e.call('DELETE', `${at(org)}/payer/requests/${first.request.id}`, { uid: owner.uid }), 404, 'REQUEST_NOT_FOUND');
        expect(await ok(e.call('GET', `/engine/v1/people/${payer.uid}/payer-requests`, { uid: payer.uid }))).toMatchObject([{ id: second.request.id }]);
        expect((await bill(org)).request).toMatchObject({ id: second.request.id });
      });

      it('forgets a request that is withdrawn, denied or 14 days old', async () => {
        const payer = await e.seedPerson();
        const a = await account(payer.uid);
        const ask = async () => (await ok(e.call('PUT', `${at(org)}/payer`, { uid: owner.uid, body: { email: payer.email } }), 202)).request.id as string;
        const approve = (id: string) => e.call('POST', `${at(org)}/payer/requests/${id}/approve`, { uid: payer.uid, body: { accountId: a } });
        const withdrawn = await ask();
        await ok(e.call('DELETE', `${at(org)}/payer/requests/${withdrawn}`, { uid: owner.uid }));
        await refused(approve(withdrawn), 404, 'REQUEST_NOT_FOUND');
        const denied = await ask();
        await ok(e.call('POST', `${at(org)}/payer/requests/${denied}/deny`, { uid: payer.uid, body: {} }));
        await refused(approve(denied), 404, 'REQUEST_NOT_FOUND');
        const old = await ask();
        await e.advanceTo('2027-01-16');
        await refused(approve(old), 404, 'REQUEST_NOT_FOUND');
      });

      it('lets the account\'s owner stop paying at a month start at least 30 days ahead, and take it back', async () => {
        const a = await account(owner.uid);
        await pastTrial(a);
        expect(await ok(e.call('DELETE', `${at(org)}/payer`, { uid: owner.uid }))).toEqual({ effectiveFrom: '2027-05-01' });
        await ok(e.call('PUT', `${at(org)}/payer/keep`, { uid: owner.uid, body: {} }));
        expect((await bill(org)).payer).not.toHaveProperty('endsOn');
        await ok(e.call('DELETE', `${at(org)}/payer`, { uid: owner.uid }));
        await e.advanceTo('2027-05-04');
        expect(await charges(org, '2027-04')).toMatchObject([{ accountId: a, status: 'paid' }]);
        expect(await bill(org)).toMatchObject({ status: 'past_due' });
        expect(await charges(org, '2027-05')).toMatchObject([{ accountId: null, status: 'open' }]);
      });
    });

    describe('a firm hands a client over', () => {
      const claimed = async () => {
        const firm = await account(owner.uid);
        await pastTrial(firm);
        await ok(add(org, EMPLOYEES));
        await e.advanceTo('2027-03-12');
        expect(await ok(claim('2027-03-12'))).toEqual({ payerEndsOn: '2027-03-31', graceEndsOn: '2027-04-14' });
        return firm;
      };

      it('says on the firm\'s account that its end can\'t be taken back (BAR-210)', async () => {
        const firm = await claimed();
        expect((await ok(e.call('GET', `/engine/v1/accounts/${firm}`, { uid: owner.uid }))).paysFor).toMatchObject([{ orgId: org, status: 'until', canKeep: false }]);
        await refused(e.call('PUT', `${at(org)}/payer/keep`, { uid: owner.uid }), 409, 'NOTHING_TO_KEEP');
      });

      it('bills the claim month to the firm, counted up to the claim day', async () => {
        const firm = await claimed();
        await e.advanceTo('2027-04-04');
        await ok(count(org, '2027-03', 9, 'x', { through: '2027-03-12' }));
        const rows = await charges(org, '2027-03', '2027-04');
        onlyOnce(rows);
        expect(rows.map((c) => c.accountId)).toEqual([firm, firm]);
        expect(rows.find((c) => c.line === EMPLOYEES)).toMatchObject({ quantity: 9, through: '2027-03-12' });
      });

      it('keeps everything on for the grace with no charge, and off after it', async () => {
        await claimed();
        await e.advanceTo('2027-04-14');
        expect(await bill(org)).toMatchObject({ status: 'trialing', reason: 'handover', graceEndsOn: '2027-04-14' });
        expect(await charges(org, '2027-04')).toEqual([]);
        expect(await on(org, 'hr.work_hours')).toBe(true);
        await e.advanceTo('2027-04-15');
        expect((await bill(org)).status).toBe('past_due');
        expect(await on(org, 'hr.work_hours')).toBe(false);
      });

      it('charges the client from the month after the claim, when they choose', async () => {
        const firm = await claimed();
        const client = await e.seedPerson();
        await e.advanceTo('2027-04-09');
        const own = await account(client.uid);
        expect(await ok(pay(org, client.uid, own))).toEqual({ effectiveFrom: '2027-04-09' });
        const rows = await charges(org, '2027-03', '2027-04');
        onlyOnce(rows);
        expect(rows).toMatchObject([{ month: '2027-03', accountId: firm }, { month: '2027-04', accountId: own, status: 'paid', amountMinor: await priceOf(org, SOLO) }]);
        expect((await ok(e.call('GET', `${at(org)}/invoices`, { uid: client.uid }))).items.every((i: any) => i.accountId === own)).toBe(true);
      });
    });

    describe('a claim on any day of the month', () => {
      it.each(['2027-04-01', '2027-04-12', '2027-04-30'])('%s: the firm pays that month once, the client the next one once, and everything stays on', async (day) => {
        const firm = await account(owner.uid);
        await pastTrial(firm);
        await ok(add(org, EMPLOYEES));
        await e.advanceTo(day);
        if (day >= '2027-04-04') await ok(count(org, '2027-03', 5));
        const first = await ok(claim(day));
        expect(first).toEqual({ payerEndsOn: '2027-04-30', graceEndsOn: '2027-05-14' });
        expect(await ok(claim(day))).toEqual(first);
        if (day < '2027-04-04') { await e.advanceTo('2027-04-04'); await ok(count(org, '2027-03', 5)); }
        await e.advanceTo('2027-05-04');
        await ok(count(org, '2027-04', 6, 'april', { through: day }));
        for (const d of ['2027-05-04', '2027-05-09', '2027-05-14']) {
          await e.advanceTo(d);
          expect([await on(org, 'hr.work_hours'), await on(org, 'mtb3a.books_check')], d).toEqual([true, true]);
        }
        const client = await e.seedPerson();
        const own = await account(client.uid);
        await ok(pay(org, client.uid, own));
        await e.advanceTo('2027-06-04');
        await ok(count(org, '2027-05', 7, 'may'));
        const rows = await charges(org, '2027-04', '2027-05');
        onlyOnce(rows);
        expect(rows.map((c) => [c.month, c.line, c.accountId, c.status]).sort()).toEqual([['2027-04', SOLO, firm, 'paid'], ['2027-04', EMPLOYEES, firm, 'paid'], ['2027-05', SOLO, own, 'paid'], ['2027-05', EMPLOYEES, own, 'paid']].sort());
        expect((await charged(firm, owner.uid, '2027-06')).items).toEqual([]);
      });

      it('told after midnight, a claim on the last day still ends with that month', async () => {
        await pastTrial(await account(owner.uid));
        await e.advanceTo('2027-04-01');
        expect(await ok(claim('2027-03-31'))).toEqual({ payerEndsOn: '2027-03-31', graceEndsOn: '2027-04-14' });
        expect(await bill(org)).toMatchObject({ status: 'trialing', reason: 'handover' });
        await e.advanceTo('2027-04-04');
        expect(await charges(org, '2027-04')).toEqual([]);
        await refused(claim('2027-03-30'), 400, 'VALIDATION_FAILED');
      });

      it('chosen before the month ends, the client pays from the 1st and there is no grace left', async () => {
        await pastTrial(await account(owner.uid));
        await e.advanceTo('2027-03-12');
        const answer = await ok(claim('2027-03-12'));
        const client = await e.seedPerson();
        const own = await account(client.uid);
        expect(await ok(pay(org, client.uid, own))).toEqual({ effectiveFrom: '2027-04-01' });
        expect(await ok(claim('2027-03-12'))).toEqual(answer);
        expect(await bill(org)).not.toHaveProperty('graceEndsOn');
        await e.advanceTo('2027-04-20');
        expect(await bill(org)).not.toHaveProperty('graceEndsOn');
        expect((await bill(org)).status).toBe('active');
        expect(await charges(org, '2027-04')).toMatchObject([{ accountId: own, status: 'paid' }]);
      });

      it('is refused when the account that pays isn\'t the previous owner\'s, and nothing ends', async () => {
        const other = await e.seedPerson();
        await pastTrial(await account(owner.uid));
        await refused(claim('2027-03-10', other.uid), 409, 'PAYER_NOT_PREVIOUS_OWNER');
        expect((await bill(org)).payer).not.toHaveProperty('endsOn');
      });
    });

    describe('what an account is charged in a month', () => {
      it('is its documents: a firm\'s clients on one, its own business on another, each with that month\'s lines and last month\'s counts', async () => {
        const firm = await account(owner.uid);
        const [mine, client] = [await e.seedOrg(owner.uid), await e.seedOrg(owner.uid)];
        for (const id of [org, client]) await ok(e.call('PUT', `${at(id)}/payer`, { uid: owner.uid, body: { accountId: firm, group: mine } }));
        await ok(pay(mine, owner.uid, firm));
        for (const id of [org, client, mine]) await ok(add(id, EMPLOYEES));
        await ok(add(org, SOLO));
        expect((await bill(org)).payer).toMatchObject({ accountId: firm, group: mine });
        await e.advanceTo('2027-02-04');
        for (const [id, n] of [[org, 4], [client, 11], [mine, 2]] as const) await ok(count(id, '2027-01', n));
        await e.advanceTo('2027-03-04');
        const { items, ...totals } = await charged(firm, owner.uid, '2027-02');
        const unit = await priceOf(org, EMPLOYEES);
        const least = (await bill(org)).lines.find((l: any) => l.line === EMPLOYEES).minimum.amountMinor;
        const costs = (n: number) => Math.max(n * unit, least);
        const counts = items.filter((c: any) => c.line === EMPLOYEES);
        expect(counts.map((c: any) => [c.orgId, c.group, c.quantity, c.unitMinor, c.amountMinor, c.month, c.from, c.to]).sort()).toEqual([[org, mine, 4, unit, costs(4), '2027-01', '2027-01-01', '2027-01-31'], [client, mine, 11, unit, costs(11), '2027-01', '2027-01-01', '2027-01-31'], [mine, undefined, 2, unit, costs(2), '2027-01', '2027-01-01', '2027-01-31']].sort());
        expect(items.find((c: any) => c.line === SOLO && c.month === '2027-02')).toMatchObject({ orgId: org, group: mine, invoiceId: counts.find((c: any) => c.orgId === client).invoiceId });
        expect(new Set(items.map((c: any) => c.invoiceId)).size).toBe(2);
        const total = (k: string) => items.reduce((n: number, c: any) => n + c[k], 0);
        expect(totals).toEqual({ currency: 'ILS', amountMinor: total('amountMinor'), taxMinor: total('taxMinor'), totalMinor: total('amountMinor') + total('taxMinor'), final: true, ended: [] });
      });

      it('is for the people on the account', async () => {
        const [a, stranger] = [await account(owner.uid), await e.seedPerson()];
        await refused(e.call('GET', `/engine/v1/accounts/${a}/charges?month=2027-01`, { uid: stranger.uid }), 404, 'ACCOUNT_NOT_FOUND');
        await refused(e.call('GET', `/engine/v1/accounts/${a}/charges`, { uid: owner.uid }), 400, 'VALIDATION_FAILED');
      });
    });

    describe('a plan brings its per-user line (BAR-349)', () => {
      const USERS = { starter: 'malafat.extra_users_starter', professional: 'malafat.extra_users_professional' };
      const users = async (orgId: string, month: string) => (await ok(e.call('GET', `/engine/v1/lines?unit=users&month=${month}`))).items.filter((l: any) => l.orgId === orgId);
      const countUsers = (line: string, month: string, quantity: number) => e.call('PUT', `${at(org)}/lines/${line}/quantity/${month}`, { body: { quantity, digest: `u-${quantity}` } });
      it('starts it with the plan, after the trial, and bills only the users above what the plan includes', async () => {
        await ok(pay(org, owner.uid, await account(owner.uid)));
        await ok(add(org, PROFESSIONAL));
        expect((await bill(org)).lines.map((l: any) => l.line).sort()).toEqual([USERS.professional, PROFESSIONAL].sort());
        await e.advanceTo('2027-03-10');
        // 13 users on Professional: 5 are included, 8 are charged.
        await e.advanceTo('2027-03-04');
        await ok(countUsers(USERS.professional, '2027-02', 13));
        const unit = (await priceOf(org, USERS.professional));
        expect((await charges(org, '2027-02')).find((c) => c.line === USERS.professional)).toMatchObject({ quantity: 8, amountMinor: 8 * unit });
        await ok(countUsers(USERS.professional, '2027-02', 13));
        await e.advanceTo('2027-04-04');
        expect((await countUsers(USERS.professional, '2027-03', 5)).body.charged).toBe(false);
      });
      it('can\'t be bought or ended alone, and ends with its plan', async () => {
        await ok(pay(org, owner.uid, await account(owner.uid)));
        await refused(add(org, USERS.starter), 409, 'LINE_REQUIRES');
        await ok(add(org, STARTER));
        await ok(add(org, USERS.starter));
        expect((await bill(org)).lines).toHaveLength(2);
        await refused(end(org, USERS.starter), 409, 'LINE_COVERED');
        await ok(end(org, STARTER));
        // Ended inside its trial, the plan's user line never began.
        expect((await bill(org)).lines.map((l: any) => [l.line, l.endsAt])).toEqual([[STARTER, expect.any(String)]]);
      });
      it('moves to the new plan\'s line on the day of the change, counting nobody twice and leaving nobody out', async () => {
        await ok(pay(org, owner.uid, await account(owner.uid)));
        await ok(add(org, STARTER));
        await e.advanceTo('2027-03-10');
        await ok(add(org, PROFESSIONAL));
        const now = (await bill(org)).lines.filter((l: any) => l.kind === 'per_unit' && (l.endsAt === undefined || l.endsAt >= '2027-03-10'));
        expect(now.map((l: any) => l.line)).toEqual([USERS.professional]);
        await e.advanceTo('2027-04-04');
        // March: one line counts the whole month once, with the plan that is on at its end.
        const [march] = await users(org, '2027-03');
        expect(march).toMatchObject({ line: USERS.professional, from: '2027-03-01', to: '2027-03-31' });
        expect(await users(org, '2027-03')).toHaveLength(1);
        await refused(countUsers(USERS.starter, '2027-03', 9), 404, 'LINE_NOT_FOUND');
        await ok(countUsers(USERS.professional, '2027-03', 9));
        expect((await charges(org, '2027-03')).find((c) => c.line === USERS.professional)).toMatchObject({ quantity: 4, from: '2027-03-01', to: '2027-03-31' });
      });
      it('charges a yearly plan\'s extra users monthly', async () => {
        await ok(pay(org, owner.uid, await account(owner.uid)));
        await ok(add(org, STARTER, { interval: 'year' }));
        expect((await bill(org)).lines.find((l: any) => l.line === USERS.starter)).toMatchObject({ interval: 'month', kind: 'per_unit' });
      });
      // The ticket's own figures, before VAT: Professional 720 with 5 users in it, and 120 for each one above.
      it('charges Professional with 13 users 1,680 for the month, and with 5 users 720', async () => {
        await ok(pay(org, owner.uid, await account(owner.uid)));
        await ok(add(org, PROFESSIONAL));
        const paid = async (month: string) => (await charges(org, month)).map((c) => [c.line, c.amountMinor]).sort();
        await e.advanceTo('2027-04-04');
        await ok(countUsers(USERS.professional, '2027-03', 13));
        expect(await paid('2027-03')).toEqual([[USERS.professional, 96000], [PROFESSIONAL, 72000]].sort());
        await e.advanceTo('2027-05-04');
        expect((await countUsers(USERS.professional, '2027-04', 5)).body.charged).toBe(false);
        expect(await paid('2027-04')).toEqual([[PROFESSIONAL, 72000]]);
      });
      it('charges a yearly Starter its 12 extra users, 1,680, in each month it counts', async () => {
        await ok(pay(org, owner.uid, await account(owner.uid)));
        await ok(add(org, STARTER, { interval: 'year' }));
        const paid = async (month: string) => (await charges(org, month)).map((c) => [c.line, c.quantity, c.amountMinor]);
        await e.advanceTo('2027-03-04');
        await ok(countUsers(USERS.starter, '2027-02', 13));
        await e.advanceTo('2027-04-04');
        await ok(countUsers(USERS.starter, '2027-03', 13));
        // The plan's year is charged once, when the trial ends in January: these months are the users alone.
        expect(await paid('2027-02')).toEqual([[USERS.starter, 12, 168000]]);
        expect(await paid('2027-03')).toEqual([[USERS.starter, 12, 168000]]);
      });
      // Port 0.18.0: a change called off takes its line with it.
      const perUser = async () => (await bill(org)).lines.filter((l: any) => l.kind === 'per_unit').map((l: any) => [l.line, l.endsAt !== undefined]);
      it('a smaller plan called off leaves no line of its own: the plan kept counts its users at its own price', async () => {
        await ok(pay(org, owner.uid, await account(owner.uid)));
        await ok(add(org, PROFESSIONAL));
        await e.advanceTo('2027-03-10');
        await ok(add(org, STARTER));
        await ok(add(org, PROFESSIONAL));
        expect(await perUser()).toEqual([[USERS.professional, false]]);
        await e.advanceTo('2027-05-04');
        await refused(countUsers(USERS.starter, '2027-04', 13), 404, 'LINE_NOT_FOUND');
        await ok(countUsers(USERS.professional, '2027-04', 13));
        expect((await charges(org, '2027-04')).filter((c) => c.line.includes('extra_users'))).toMatchObject([{ line: USERS.professional, quantity: 8 }]);
      });
      it('a smaller plan ended before its day leaves nothing to count after the last plan\'s day', async () => {
        await ok(pay(org, owner.uid, await account(owner.uid)));
        await ok(add(org, PROFESSIONAL));
        await e.advanceTo('2027-03-10');
        await ok(add(org, 'malafat.hr_compliance'));
        await ok(add(org, STARTER));
        await ok(end(org, STARTER));
        expect((await bill(org)).lines.map((l: any) => l.endsAt)).toEqual(['2027-03-31', '2027-03-31', '2027-03-31']);
        await e.advanceTo('2027-05-04');
        expect((await bill(org)).lines).toEqual([]);
        for (const line of [USERS.starter, USERS.professional]) await refused(countUsers(line, '2027-04', 13), 404, 'LINE_NOT_FOUND');
        expect(await charges(org, '2027-04', '2027-05')).toEqual([]);
      });
      it('a plan ended in its trial and then kept has its line again, from the day after the trial', async () => {
        await ok(pay(org, owner.uid, await account(owner.uid)));
        await ok(add(org, PROFESSIONAL));
        const before = (await bill(org)).lines.find((l: any) => l.line === USERS.professional);
        await ok(end(org, PROFESSIONAL));
        await ok(add(org, PROFESSIONAL));
        expect((await bill(org)).lines.find((l: any) => l.line === USERS.professional)).toEqual(before);
        await e.advanceTo('2027-03-04');
        await ok(countUsers(USERS.professional, '2027-02', 13));
        expect((await charges(org, '2027-02')).find((c) => c.line === USERS.professional)).toMatchObject({ quantity: 8 });
      });
      it('an add-on bought alone ends when the plan moves up to one that includes it', async () => {
        await ok(pay(org, owner.uid, await account(owner.uid)));
        await ok(add(org, STARTER));
        await e.advanceTo('2027-03-10');
        await ok(add(org, 'malafat.annex_generator'));
        await ok(add(org, 'malafat.firm'));
        expect((await bill(org)).lines.find((l: any) => l.line === 'malafat.annex_generator').endsAt).toBe('2027-03-31');
        await e.advanceTo('2027-04-04');
        expect((await charges(org, '2027-04')).map((c) => c.line)).toEqual(['malafat.firm']);
      });
      it('that plan then ended: buying something else, or a plan again, never brings the add-on back', async () => {
        await ok(pay(org, owner.uid, await account(owner.uid)));
        await ok(add(org, STARTER)); await ok(add(org, 'malafat.annex_generator')); await ok(add(org, 'malafat.firm'));
        await ok(end(org, 'malafat.firm'));
        await e.advanceTo('2027-01-20');
        await ok(add(org, BASIC));
        expect((await bill(org)).lines.find((l: any) => l.line === 'malafat.annex_generator')).toBeUndefined();
        await ok(add(org, STARTER));
        await e.advanceTo('2027-04-04');
        expect((await charges(org, '2027-01', '2027-02', '2027-03', '2027-04')).filter((c) => c.line.includes('annex'))).toEqual([]);
      });
      it('a year of it that is paid stays to its end, whatever is bought and ended after', async () => {
        await ok(pay(org, owner.uid, await account(owner.uid)));
        await ok(e.call('POST', `${at(org)}/trials`, { operator: true, body: { app: 'malafat' } }));
        await ok(add(org, STARTER, { interval: 'year' })); await ok(add(org, 'malafat.annex_generator', { interval: 'year' })); await ok(add(org, 'malafat.firm'));
        await ok(end(org, 'malafat.firm'));
        await e.advanceTo('2027-02-03');
        await ok(add(org, STARTER)); await ok(end(org, STARTER));
        expect((await bill(org)).lines.find((l: any) => l.line === 'malafat.annex_generator').endsAt).toBe('2027-12-31');
      });
      it('called off before it starts: the add-on goes on, unless its owner ended it meanwhile', async () => {
        for (const ended of [false, true]) {
          const biz = await e.seedOrg(owner.uid), who = await e.seedPerson(), a = await account(who.uid);
          await ok(pay(biz, owner.uid, await account(owner.uid)));
          await ok(add(biz, STARTER)); await ok(add(biz, 'malafat.annex_generator'));
          const { request } = await ok(e.call('PUT', `${at(biz)}/payer`, { uid: owner.uid, body: { email: who.email, lines: [{ line: 'malafat.firm' }] } }), 202);
          await ok(e.call('POST', `${at(biz)}/payer/requests/${request.id}/approve`, { uid: who.uid, body: { accountId: a } }));
          const annex = async () => (await bill(biz)).lines.find((l: any) => l.line === 'malafat.annex_generator').endsAt;
          expect(await annex()).toBe('2027-01-31');
          if (ended) await ok(end(biz, 'malafat.annex_generator'));
          await ok(add(biz, STARTER));
          expect(await annex()).toBe(ended ? '2027-01-14' : undefined);
        }
      });
      it('a new payer\'s bigger plan doesn\'t cut a trial short, and is the only plan from its day', async () => {
        const ask = async (biz: string) => {
          const who = await e.seedPerson(), a = await account(who.uid);
          const { request } = await ok(e.call('PUT', `${at(biz)}/payer`, { uid: owner.uid, body: { email: who.email, lines: [{ line: 'malafat.firm' }] } }), 202);
          await ok(e.call('POST', `${at(biz)}/payer/requests/${request.id}/approve`, { uid: who.uid, body: { accountId: a } }));
        };
        const plans = async (biz: string) => (await bill(biz)).lines.filter((l: any) => l.plan).map((l: any) => [l.line, l.since, l.endsAt]);
        const kept = await e.seedOrg(owner.uid);
        for (const biz of [org, kept]) { await ok(pay(biz, owner.uid, await account(owner.uid))); await ok(add(biz, STARTER)); await ask(biz); }
        expect(await plans(org)).toEqual([[STARTER, '2027-01-01', '2027-01-31'], ['malafat.firm', '2027-02-01', undefined]]);
        await ok(add(kept, STARTER));
        expect(await plans(kept)).toEqual([[STARTER, '2027-01-01', undefined]]);
        await e.advanceTo('2027-02-04');
        const paid = async (biz: string) => (await charges(biz, '2027-01', '2027-02')).map((c) => [c.month, c.line]).sort();
        expect(await paid(org)).toEqual([['2027-01', STARTER], ['2027-02', 'malafat.firm']]);
        expect(await paid(kept)).toEqual([['2027-01', STARTER], ['2027-02', STARTER]]);
      });
      describe('a new payer\'s plan after a trial', () => {
        const FIRM = 'malafat.firm';
        /** Starter on trial from today, then somebody else approves Firm from the first of next month. */
        const sold = async (o: { interval?: string; ended?: boolean } = {}) => {
          const biz = await e.seedOrg(owner.uid), who = await e.seedPerson(), a = await account(who.uid);
          await ok(pay(biz, owner.uid, await account(owner.uid)));
          await ok(add(biz, STARTER, o.interval ? { interval: o.interval } : {}));
          if (o.ended) await ok(end(biz, STARTER));
          const { request } = await ok(e.call('PUT', `${at(biz)}/payer`, { uid: owner.uid, body: { email: who.email, lines: [{ line: FIRM }] } }), 202);
          await ok(e.call('POST', `${at(biz)}/payer/requests/${request.id}/approve`, { uid: who.uid, body: { accountId: a } }));
          return biz;
        };
        const plans = async (biz: string) => (await bill(biz)).lines.filter((l: any) => l.plan).map((l: any) => [l.line, l.since, l.endsAt, l.trialEndsOn]);
        const paid = async (biz: string, ...months: string[]) => (await charges(biz, ...months)).map((c) => [c.month, c.line, c.amountMinor]);
        it('ended by its owner, before or after the new payer said yes: it is kept and paid for to the month\'s end, by the month', async () => {
          const USERS = 'malafat.extra_users_starter', running = await sold();
          for (const interval of ['month', 'year']) for (const late of [false, true]) {
            const biz = await sold({ ended: !late, interval });
            if (late) await ok(end(biz, STARTER));
            expect(await plans(biz)).toEqual([[STARTER, '2027-01-01', '2027-01-31', '2027-01-14'], [FIRM, '2027-02-01', undefined, undefined]]);
            expect((await bill(biz)).lines.find((l: any) => l.line === USERS)).toMatchObject({ since: '2027-01-15', endsAt: '2027-01-31' });
          }
          const [biz, year] = [await sold({ ended: true }), await sold({ ended: true, interval: 'year' })];
          const { nextCharge } = await bill(biz);
          await e.advanceTo('2027-02-04');
          const price = (await paid(running, '2027-01'))[0]![2];
          for (const b of [biz, year]) expect((await paid(b, '2027-01', '2027-02')).map(([m, l, n]) => [m, l, l === STARTER ? n : 0])).toEqual([['2027-01', STARTER, price], ['2027-02', FIRM, 0]]);
          expect(nextCharge).toMatchObject({ on: '2027-01-15', amountMinor: price });
        });
        it('the new plan called off: the owner\'s last day holds again, or the end of what is charged since', async () => {
          const [early, late] = [await sold({ ended: true }), await sold({ ended: true })];
          await ok(end(early, FIRM));
          expect(await plans(early)).toEqual([[STARTER, '2027-01-01', '2027-01-14', '2027-01-14']]);
          expect((await bill(early)).lines).toHaveLength(1);
          await e.advanceTo('2027-01-20');
          await ok(end(late, FIRM));
          expect((await plans(late)).map(([l, , to]: any[]) => [l, to])).toEqual([[STARTER, '2027-01-31']]);
          await e.advanceTo('2027-02-04');
          expect(await paid(early, '2027-01', '2027-02')).toEqual([]);
          expect((await paid(late, '2027-01', '2027-02')).map(([m, l]) => [m, l])).toEqual([['2027-01', STARTER]]);
        });
        it('the same yearly plan, ended in its trial: this month is the old payer\'s, by the month, and the year is the new one\'s from the 1st', async () => {
          const monthly = await sold(), biz = await e.seedOrg(owner.uid), who = await e.seedPerson(), a = await account(owner.uid), b = await account(who.uid);
          await ok(pay(biz, owner.uid, a)); await ok(add(biz, STARTER, { interval: 'year' })); await ok(end(biz, STARTER));
          const { request } = await ok(e.call('PUT', `${at(biz)}/payer`, { uid: owner.uid, body: { email: who.email, lines: [{ line: STARTER }] } }), 202);
          await ok(e.call('POST', `${at(biz)}/payer/requests/${request.id}/approve`, { uid: who.uid, body: { accountId: b } }));
          const first = (await bill(biz)).nextCharge;
          await e.advanceTo('2027-01-16');
          const second = (await bill(biz)).nextCharge, year = await priceOf(biz, STARTER);
          expect(first).toMatchObject({ on: '2027-01-15', amountMinor: (await paid(monthly, '2027-01'))[0]![2] });
          expect(second).toMatchObject({ on: '2027-02-04', amountMinor: year });
          await e.advanceTo('2027-03-04');
          expect((await charges(biz, '2027-01', '2027-02', '2027-03')).map((c) => [c.month, c.accountId, c.amountMinor])).toEqual([['2027-01', a, first.amountMinor], ['2027-02', b, year]]);
        });
        it('bought by the year: the days between are charged by the month, and a plan kept after all goes by the year from the new payer\'s first day', async () => {
          const [monthly, yearly, kept] = [await sold(), await sold({ interval: 'year' }), await sold({ interval: 'year' })];
          await ok(add(kept, STARTER));
          expect((await bill(kept)).lines.find((l: any) => l.line === STARTER)).toMatchObject({ interval: 'year' });
          const next = (await bill(yearly)).nextCharge;
          await e.advanceTo('2027-01-16');
          expect(await paid(yearly, '2027-01')).toEqual(await paid(monthly, '2027-01'));
          expect(next).toMatchObject({ on: '2027-01-15', amountMinor: (await paid(yearly, '2027-01'))[0]![2] });
          expect(await paid(kept, '2027-01')).toEqual(await paid(monthly, '2027-01'));
          await e.advanceTo('2027-02-04');
          expect((await paid(kept, '2027-02'))[0]![2]).toBeGreaterThan(next.amountMinor * 5);
          expect((await paid(yearly, '2027-02')).map(([, l]) => l)).toEqual([FIRM]);
        });
        it('a trial longer than that: the rest is the new plan\'s, charged the day after to whoever pays then, as the bill said', async () => {
          await e.advanceTo('2027-01-25');
          const biz = await sold();
          expect(await plans(biz)).toEqual([[STARTER, '2027-01-25', '2027-01-31', '2027-02-07'], [FIRM, '2027-02-01', undefined, '2027-02-07']]);
          const { nextCharge } = await bill(biz);
          expect(nextCharge.on).toBe('2027-02-08');
          await e.advanceTo('2027-02-07');
          expect(await paid(biz, '2027-01', '2027-02')).toEqual([]);
          await e.advanceTo('2027-02-09');
          expect(await paid(biz, '2027-01', '2027-02')).toEqual([['2027-02', FIRM, nextCharge.amountMinor]]);
          await e.advanceTo('2027-03-04');
          expect(await paid(biz, '2027-03')).toHaveLength(1);
        });
        it('another plan bought in the days charged by the month: the rest of the month at the month\'s price, and by the year after it', async () => {
          const PRO = 'malafat.professional';
          const [monthly, yearly, down] = [await sold(), await sold({ interval: 'year' }), await sold({ interval: 'year' })];
          await e.advanceTo('2027-01-16');
          const shown = await ok(e.call('POST', `${at(yearly)}/lines/${PRO}/preview`, { uid: owner.uid, body: {} }));
          await ok(add(monthly, PRO)); await ok(add(yearly, PRO)); await ok(add(down, PRO)); await ok(add(down, STARTER));
          expect(await paid(yearly, '2027-01')).toEqual(await paid(monthly, '2027-01'));
          expect((await paid(yearly, '2027-01')).find(([, l]) => l === PRO)![2]).toBe(shown.amountMinor);
          expect((await bill(yearly)).lines.find((l: any) => l.line === PRO)).toMatchObject({ interval: 'year' });
          await e.advanceTo('2027-02-04');
          expect(await paid(yearly, '2027-02')).toEqual([['2027-02', PRO, shown.nextFull.amountMinor]]);
          expect((await paid(down, '2027-02')).map(([, l]) => l)).toEqual([STARTER]);
        });
        it('called off while the trial it was to take over is on: the trial is whole again, ended by its owner or not', async () => {
          await e.advanceTo('2027-01-25');
          for (const ended of [false, true]) {
            const biz = await sold({ ended });
            expect((await plans(biz))[0]).toEqual([STARTER, '2027-01-25', '2027-01-31', '2027-02-07']);
            await ok(end(biz, FIRM));
            expect(await plans(biz)).toEqual([[STARTER, '2027-01-25', '2027-02-07', '2027-02-07']]);
          }
        });
      });
      describe('nothing is charged past what it runs', () => {
        const FIRM = 'malafat.firm', GUESTS = 'malafat.guest_collaborate_upgrade', HR = 'malafat.hr_compliance', LIT = 'malafat.litigation_tracking', API = 'malafat.custom_integration';
        const biz = async () => { const b = await e.seedOrg(owner.uid); await ok(pay(b, owner.uid, await account(owner.uid))); return b; };
        const give = (b: string, plan: string, until: string) => ok(e.call('POST', `${at(b)}/gift`, { operator: true, body: { app: 'malafat', plan, until, reason: 'pilot', by: 'basel' } }));
        const approve = async (b: string, ...lines: object[]) => {
          const who = await e.seedPerson();
          return approveAs({ ...who, a: await account(who.uid) }, b, ...lines);
        };
        const approveAs = async (who: { uid: string; email: string; a: string }, b: string, ...lines: object[]) => {
          const { request } = await ok(e.call('PUT', `${at(b)}/payer`, { uid: owner.uid, body: { email: who.email, lines } }), 202);
          await ok(e.call('POST', `${at(b)}/payer/requests/${request.id}/approve`, { uid: who.uid, body: { accountId: who.a } }));
          return who;
        };
        const line = async (b: string, id: string) => (await bill(b)).lines.find((l: any) => l.line === id);
        const paid = async (b: string, ...months: string[]) => (await charges(b, ...months)).map((c) => c.line).sort();
        const preview = (b: string, id: string) => ok(e.call('POST', `${at(b)}/lines/${id}/preview`, { uid: owner.uid, body: {} }));
        it('bought beside a given plan whose last day is known: charged to that day, never past it', async () => {
          const b = await biz();
          await give(b, 'starter', '2027-01-15');
          await e.advanceTo('2027-01-10');
          await ok(add(b, GUESTS));
          expect(await line(b, GUESTS)).toMatchObject({ since: '2027-01-10', endsAt: '2027-01-15' });
          const price = (await line(b, GUESTS)).amountMinor;
          await e.advanceTo('2027-02-04');
          expect((await charges(b, '2027-01', '2027-02')).map((c) => [c.line, c.amountMinor])).toEqual([[GUESTS, Math.round((price * 6) / 31)]]);
        });
        it('a trial that ends while a new owner still has days to choose a payer: nothing is turned off before those are over', async () => {
          const b = await biz();
          await e.advanceTo('2027-01-25');
          await ok(add(b, STARTER));
          const { graceEndsOn } = await ok(e.call('POST', `${at(b)}/payer/handover`, { body: { claimedOn: '2027-01-25', previousOwner: owner.uid } }));
          const { trialEndsOn } = await line(b, STARTER);
          expect(trialEndsOn < graceEndsOn).toBe(true);
          for (const day of ['2027-02-08', '2027-02-10', graceEndsOn]) {
            await e.advanceTo(day);
            expect(await bill(b)).not.toHaveProperty('readOnlyFrom');
            expect(await charges(b, '2027-02')).toEqual([]);
          }
          const who = await e.seedPerson();
          await ok(pay(b, who.uid, await account(who.uid)));
          expect(await paid(b, '2027-02')).toEqual([STARTER]);
          expect(await bill(b)).not.toHaveProperty('readOnlyFrom');
        });
        it('a bigger yearly plan in the last month of its payer: that month by the month, and the year is the next payer\'s', async () => {
          const b = await biz(), who = await e.seedPerson();
          await ok(add(b, STARTER, { interval: 'year' }));
          await e.advanceTo('2028-01-02');
          await ok(pay(b, who.uid, await account(who.uid)));
          await ok(add(b, FIRM));
          const year = (await line(b, FIRM)).amountMinor;
          await e.advanceTo('2028-02-04');
          const [now, next] = [await charges(b, '2028-01'), await charges(b, '2028-02')].map((l) => l.filter((c) => c.line === FIRM));
          expect(now).toHaveLength(1);
          expect(now![0].amountMinor).toBeLessThan(year / 6);
          expect(next!.map((c) => c.amountMinor)).toEqual([year]);
        });
        it('the payer who was to come doesn\'t: the plan they said yes to goes with them, and the owner\'s last day holds', async () => {
          const b = await e.seedOrg(owner.uid), mine = await account(owner.uid), other = await e.seedPerson();
          await ok(pay(b, owner.uid, mine)); await ok(add(b, STARTER)); await ok(end(b, STARTER));
          await approve(b, { line: FIRM });
          expect((await line(b, STARTER)).endsAt).toBe('2027-01-31');
          await ok(pay(b, other.uid, await account(other.uid)));
          expect(await line(b, FIRM)).toBeUndefined();
          expect((await line(b, STARTER)).endsAt).toBe('2027-01-14');
          await approve(b, { line: FIRM });
          await ok(pay(b, owner.uid, mine));
          expect(await line(b, FIRM)).toBeUndefined();
          expect((await line(b, STARTER)).endsAt).toBe('2027-01-14');
          await e.advanceTo('2027-02-04');
          expect(await charges(b, '2027-01', '2027-02')).toEqual([]);
        });
        it('the payer who was to come doesn\'t, and nobody had ended the plan before: it goes on with its add-ons, paid as before', async () => {
          const b = await e.seedOrg(owner.uid), mine = await account(owner.uid);
          await ok(pay(b, owner.uid, mine)); await ok(add(b, STARTER)); await ok(add(b, HR));
          await approve(b, { line: FIRM });
          expect((await line(b, STARTER)).endsAt).toBe('2027-01-31');
          await ok(pay(b, owner.uid, mine));
          expect(await line(b, FIRM)).toBeUndefined();
          for (const id of [STARTER, HR]) expect(await line(b, id)).not.toHaveProperty('endsAt');
          await e.advanceTo('2027-02-04');
          expect(await paid(b, '2027-02')).toEqual([HR, STARTER].sort());
        });
        it('the payer who was to come doesn\'t: what they said yes to behind a given plan never starts', async () => {
          const b = await e.seedOrg(owner.uid), mine = await account(owner.uid);
          await give(b, 'starter', '2027-03-15'); await ok(pay(b, owner.uid, mine));
          await approve(b, { line: FIRM });
          await ok(pay(b, owner.uid, mine));
          await e.advanceTo('2027-03-20');
          expect(await line(b, FIRM)).toBeUndefined();
          expect(await charges(b, '2027-02', '2027-03')).toEqual([]);
        });
        it('the payer who was to come doesn\'t: a plan that went on only because of them ends on its owner\'s last day', async () => {
          const b = await e.seedOrg(owner.uid), mine = await account(owner.uid);
          await ok(pay(b, owner.uid, mine)); await ok(add(b, STARTER)); await ok(end(b, STARTER));
          const { endsAt } = await line(b, STARTER);
          await approve(b, { line: STARTER });
          expect(await line(b, STARTER)).not.toHaveProperty('endsAt');
          await ok(pay(b, owner.uid, mine));
          expect((await line(b, STARTER)).endsAt).toBe(endsAt);
        });
        it('a plan that went on because of a payer who came, and paid, doesn\'t end when that one is asked again and doesn\'t come (BAR-360)', async () => {
          const b = await e.seedOrg(owner.uid), other = await e.seedPerson();
          await ok(pay(b, owner.uid, await account(owner.uid))); await ok(add(b, STARTER)); await ok(end(b, STARTER));
          const who = await approve(b, { line: STARTER });
          await e.advanceTo('2027-03-10');
          const theirs = await account(other.uid);
          await ok(pay(b, other.uid, theirs));
          await e.advanceTo('2027-04-10');
          await approveAs(who, b, { line: GUESTS });
          await ok(pay(b, other.uid, theirs));
          expect(await line(b, STARTER)).not.toHaveProperty('endsAt');
          expect(await line(b, GUESTS)).toBeUndefined();
        });
        it('the payer who was to come said yes twice and doesn\'t: the plan its owner had ended still ends (BAR-360)', async () => {
          const b = await e.seedOrg(owner.uid), mine = await account(owner.uid);
          await ok(pay(b, owner.uid, mine)); await ok(add(b, STARTER)); await ok(end(b, STARTER));
          const { endsAt } = await line(b, STARTER);
          const who = await approve(b, { line: STARTER });
          await approveAs(who, b, { line: FIRM });
          await ok(pay(b, owner.uid, mine));
          expect(await line(b, FIRM)).toBeUndefined();
          expect((await line(b, STARTER)).endsAt).toBe(endsAt);
          await e.advanceTo('2027-02-04');
          expect(await charges(b, '2027-01', '2027-02')).toEqual([]);
        });
        it('a plan behind a given one starts no earlier than the payer who said yes to it, also when the given one ends sooner (BAR-360)', async () => {
          const b = await e.seedOrg(owner.uid);
          await give(b, 'starter', '2027-03-15'); await ok(pay(b, owner.uid, await account(owner.uid)));
          await approve(b, { line: FIRM });
          await ok(e.call('PUT', `${at(b)}/gift/malafat`, { operator: true, body: { until: '2027-01-20', reason: 'pilot', by: 'basel' } }));
          await e.advanceTo('2027-01-25');
          expect(await charges(b, '2027-01')).toEqual([]);
          await e.advanceTo('2027-02-04');
          expect(await charges(b, '2027-01')).toEqual([]);
          expect(await paid(b, '2027-02')).toEqual([FIRM]);
          expect((await line(b, FIRM)).since).toBe('2027-02-01');
        });
        it('the given plan ends sooner: the add-on said yes to with the plan starts with it, one bought beside the given plan doesn\'t run with none (BAR-360)', async () => {
          const shorten = (b: string) => ok(e.call('PUT', `${at(b)}/gift/malafat`, { operator: true, body: { until: '2027-01-20', reason: 'pilot', by: 'basel' } }));
          const b = await e.seedOrg(owner.uid);
          await give(b, 'starter', '2027-03-15'); await ok(pay(b, owner.uid, await account(owner.uid)));
          await ok(add(b, LIT));
          await approve(b, { line: FIRM }, { line: HR }); await shorten(b);
          await e.advanceTo('2027-01-25');
          expect((await bill(b)).lines.filter((l: any) => l.kind === 'flat').map((l: any) => [l.line, l.since, l.status]).sort()).toEqual([[FIRM, '2027-02-01', 'scheduled'], [HR, '2027-02-01', 'scheduled']]);
          await e.advanceTo('2027-02-04');
          expect(await paid(b, '2027-02')).toEqual([FIRM, HR].sort());
        });
        it('a next plan that starts after the given one leaves days with none, and an add-on isn\'t charged for them (BAR-360)', async () => {
          const b = await e.seedOrg(owner.uid);
          await give(b, 'starter', '2027-01-20'); await ok(pay(b, owner.uid, await account(owner.uid))); await ok(add(b, HR));
          await approve(b, { line: FIRM });
          expect((await line(b, HR)).endsAt).toBe('2027-01-20');
          await e.advanceTo('2027-01-31');
          expect(await paid(b, '2027-01')).toEqual([HR]);
        });
        it('a payer who started by taking over an unpaid bill keeps what they said yes to before (BAR-360)', async () => {
          const b = await e.seedOrg(owner.uid), other = await e.seedPerson(), a = await account(owner.uid);
          await ok(pay(b, owner.uid, a)); await ok(add(b, STARTER));
          await e.advanceTo('2027-02-02'); await ok(end(b, STARTER));
          const who = await approve(b, { line: STARTER });
          await e.setCard(a, 'declines'); await e.advanceTo('2027-02-04');
          await ok(pay(b, who.uid, who.a));
          await e.advanceTo('2027-03-10');
          const theirs = await account(other.uid);
          await ok(pay(b, other.uid, theirs)); await e.advanceTo('2027-04-10');
          await approveAs(who, b, { line: GUESTS }); await ok(pay(b, other.uid, theirs));
          expect(await line(b, STARTER)).not.toHaveProperty('endsAt');
        });
        it('a claim told the day after takes off a payer who started that day, and the plan they kept ends (BAR-360)', async () => {
          const b = await e.seedOrg(owner.uid);
          await ok(pay(b, owner.uid, await account(owner.uid))); await ok(add(b, STARTER));
          await e.advanceTo('2027-02-10'); await ok(end(b, STARTER));
          await approve(b, { line: STARTER });
          await e.advanceTo('2027-03-01');
          await ok(e.call('POST', `${at(b)}/payer/handover`, { body: { claimedOn: '2027-02-28', previousOwner: owner.uid } }));
          expect(await line(b, STARTER)).toHaveProperty('endsAt');
        });
        it('long after a given plan, a smaller plan booked for next month leaves a paid add-on running, whoever books it (BAR-360)', async () => {
          const mine = await account(owner.uid), orgs: string[] = [];
          for (let n = 0; n < 2; n++) { const b = await e.seedOrg(owner.uid); orgs.push(b); await give(b, 'starter', '2027-01-20'); await ok(pay(b, owner.uid, mine)); }
          await e.advanceTo('2027-01-21');
          for (const b of orgs) { await ok(add(b, 'malafat.professional')); await ok(add(b, HR)); }
          await e.advanceTo('2027-02-10');
          await ok(add(orgs[0]!, STARTER)); await approve(orgs[1]!, { line: STARTER });
          for (const b of orgs) expect(await line(b, HR)).not.toHaveProperty('endsAt');
          await e.advanceTo('2027-03-10');
          for (const b of orgs) expect(await paid(b, '2027-03')).toEqual([HR, STARTER].sort());
        });
        it('with no plan on today and one that starts later, an add-on isn\'t sold for a day (BAR-360)', async () => {
          const b = await e.seedOrg(owner.uid);
          await give(b, 'starter', '2027-01-20'); await ok(pay(b, owner.uid, await account(owner.uid)));
          await approve(b, { line: FIRM });
          await e.advanceTo('2027-01-25');
          await refused(add(b, HR), 409, 'LINE_REQUIRES');
          expect(await charges(b, '2027-01')).toEqual([]);
        });
        it('what a payer said yes to is theirs on their first day too, when the next one doesn\'t come (BAR-360)', async () => {
          const b = await e.seedOrg(owner.uid);
          await give(b, 'starter', '2027-03-15'); await ok(pay(b, owner.uid, await account(owner.uid)));
          const who = await approve(b, { line: FIRM });
          await e.advanceTo('2027-02-01');
          await approve(b, { line: FIRM }); await ok(pay(b, who.uid, who.a));
          expect((await bill(b)).covered[0].next).toMatchObject({ line: FIRM, from: '2027-03-16' });
        });
        it('a payer replaced on their first day over an unpaid bill leaves the plan they kept to whoever pays (BAR-360)', async () => {
          const b = await e.seedOrg(owner.uid), a = await account(owner.uid), [third, fourth] = [await e.seedPerson(), await e.seedPerson()];
          await ok(pay(b, owner.uid, a)); await ok(add(b, STARTER));
          await e.advanceTo('2027-02-02'); await ok(end(b, STARTER)); await approve(b, { line: STARTER });
          await e.setCard(a, 'declines'); await e.advanceTo('2027-03-01');
          await ok(pay(b, third.uid, await account(third.uid)));
          await e.advanceTo('2027-03-10');
          await ok(pay(b, fourth.uid, await account(fourth.uid)));
          expect(await line(b, STARTER)).not.toHaveProperty('endsAt');
        });
        it('an add-on that ends with a given plan says the day it would end if ended now, when that is sooner (BAR-360)', async () => {
          const b = await e.seedOrg(owner.uid);
          await give(b, 'starter', '2027-03-15'); await ok(pay(b, owner.uid, await account(owner.uid))); await ok(add(b, HR));
          const { canEndOn } = await line(b, HR);
          expect(await line(b, HR)).toMatchObject({ endsAt: '2027-03-15', canEndOn: '2027-01-31' });
          await ok(end(b, HR));
          expect((await line(b, HR)).endsAt).toBe(canEndOn);
          expect(await line(b, HR)).not.toHaveProperty('canEndOn');
        });
        it('a booked plan keeps its interval when the next payer says yes to it (BAR-360)', async () => {
          const b = await e.seedOrg(owner.uid);
          await give(b, 'starter', '2027-03-15'); await ok(pay(b, owner.uid, await account(owner.uid))); await ok(add(b, STARTER));
          const who = await e.seedPerson(), theirs = await account(who.uid);
          const { request } = await ok(e.call('PUT', `${at(b)}/payer`, { uid: owner.uid, body: { email: who.email, lines: [{ line: STARTER, interval: 'year' }] } }), 202);
          await refused(e.call('POST', `${at(b)}/payer/requests/${request.id}/approve`, { uid: who.uid, body: { accountId: theirs } }), 409, 'INTERVAL_KEPT');
        });
        it('an add-on its owner ended beside a given plan still ends when the payer who wanted it doesn\'t come, and not when the owner kept it (BAR-360)', async () => {
          const mine = await account(owner.uid);
          for (const kept of [false, true]) {
            const b = await e.seedOrg(owner.uid);
            await give(b, 'starter', '2027-03-15'); await ok(pay(b, owner.uid, mine)); await ok(add(b, HR)); await ok(end(b, HR));
            const { endsAt } = await line(b, HR);
            await approve(b, { line: HR });
            if (kept) await ok(add(b, HR));
            await ok(pay(b, owner.uid, mine));
            expect((await line(b, HR)).endsAt).toBe(kept ? '2027-03-15' : endsAt);
          }
        });
        it('a pack its owner kept after the next payer said yes to it goes on when that one doesn\'t come (BAR-360)', async () => {
          const b = await e.seedOrg(owner.uid), mine = await account(owner.uid), PACK = 'mtb3a.pack_documents';
          await ok(pay(b, owner.uid, mine)); await ok(add(b, SOLO)); await ok(add(b, PACK)); await ok(end(b, PACK));
          await approve(b, { line: PACK }); await ok(add(b, PACK)); await ok(pay(b, owner.uid, mine));
          expect(await line(b, PACK)).not.toHaveProperty('endsAt');
        });
        it('a new owner takes over before the payer who was to come does: nobody is charged for what that one said yes to', async () => {
          const b = await biz();
          await ok(add(b, STARTER)); await approve(b, { line: FIRM });
          await ok(e.call('POST', `${at(b)}/payer/handover`, { body: { claimedOn: '2027-01-01', previousOwner: owner.uid } }));
          expect(await line(b, FIRM)).toBeUndefined();
          expect(await line(b, STARTER)).not.toHaveProperty('endsAt');
        });
        it('an add-on beside a given plan that ends with a month, when the plan after it includes it: it ends that day', async () => {
          const b = await biz();
          await give(b, 'starter', '2027-02-28'); await ok(add(b, GUESTS)); await ok(add(b, FIRM));
          expect((await line(b, GUESTS)).endsAt).toBe('2027-02-28');
          await e.advanceTo('2027-03-04');
          expect(await line(b, GUESTS)).toBeUndefined();
          expect(await paid(b, '2027-03')).toEqual([FIRM]);
        });
        it('an add-on that hasn\'t started when nothing carries it any more: it never starts', async () => {
          const [included, alone] = [await biz(), await biz()];
          await give(included, 'firm', '2027-01-18'); await approve(included, { line: PROFESSIONAL }, { line: LIT }); await ok(add(included, FIRM));
          expect(await line(included, LIT)).toBeUndefined();
          await give(alone, 'starter', '2027-01-05'); await approve(alone, { line: STARTER, interval: 'year' }, { line: API, interval: 'year' }); await ok(end(alone, STARTER));
          expect((await bill(alone)).lines).toEqual([]);
          await e.advanceTo('2027-02-04');
          expect(await paid(included, '2027-02')).toEqual([FIRM]);
          expect(await paid(alone, '2027-01', '2027-02')).toEqual([]);
        });
        it('a plan called off and another bought: an add-on paid for the year goes on, and the first plan\'s users don\'t', async () => {
          for (const second of [false, true]) {
            const b = await biz();
            await ok(add(b, STARTER, { interval: 'year' })); await ok(add(b, HR, { interval: 'year' })); await approve(b, { line: FIRM });
            if (!second) await ok(end(b, FIRM));
            await ok(add(b, PROFESSIONAL));
            expect(await line(b, HR)).not.toHaveProperty('endsAt');
            expect((await bill(b)).lines.map((l: any) => l.line).sort()).toEqual(['malafat.extra_users_professional', HR, PROFESSIONAL].sort());
          }
          const ended = await biz();
          await ok(add(ended, PROFESSIONAL)); await approve(ended, { line: FIRM }); await ok(add(ended, STARTER)); await ok(end(ended, STARTER));
          expect((await bill(ended)).lines.map((l: any) => l.line)).toEqual([STARTER]);
        });
        it('by the year, ended or made smaller before its renewal is charged: a month is charged, never the year', async () => {
          const [stopped, smaller, kept, monthly] = [await biz(), await biz(), await biz(), await biz()];
          for (const b of [stopped, smaller, kept]) await ok(add(b, FIRM, { interval: 'year' }));
          await e.advanceTo('2028-01-02');
          const month = (await preview(monthly, FIRM)).nextFull.amountMinor;
          await ok(end(stopped, FIRM)); await ok(add(smaller, STARTER)); await ok(end(kept, FIRM)); await ok(add(kept, FIRM));
          expect((await bill(stopped)).nextCharge).toMatchObject({ on: '2028-01-04', amountMinor: month });
          expect(await line(kept, FIRM)).toMatchObject({ interval: 'year' });
          await e.advanceTo('2028-02-04');
          for (const b of [stopped, smaller]) expect((await charges(b, '2028-01')).map((c) => [c.line, c.amountMinor])).toEqual([[FIRM, month]]);
          expect(await paid(stopped, '2028-02')).toEqual([]);
          expect(await paid(smaller, '2028-02')).toEqual([STARTER]);
          expect((await charges(kept, '2028-01'))[0].amountMinor).toBeGreaterThan(month * 5);
          expect(await paid(kept, '2028-02')).toEqual([]);
        });
        it('by the year, made bigger before its renewal is charged: one year is charged, as the preview said', async () => {
          const b = await biz();
          await ok(add(b, STARTER, { interval: 'year' }));
          await e.advanceTo('2028-01-02');
          const shown = await preview(b, FIRM);
          expect(shown.nextFull.on).toBe('2029-01-04');
          await ok(add(b, FIRM));
          await e.advanceTo('2028-03-04');
          expect((await charges(b, '2028-01', '2028-02', '2028-03')).map((c) => [c.line, c.amountMinor])).toEqual([[FIRM, shown.amountMinor]]);
        });
        it('a new payer\'s plan from a day it has no price on is refused', async () => {
          e = await make('2026-12-20'); owner = await e.seedPerson(); org = await e.seedOrg(owner.uid);
          const ask = async (line: string, yes: boolean) => {
            const who = await e.seedPerson(), a = await account(who.uid);
            const { request } = await ok(e.call('PUT', `${at(org)}/payer`, { uid: owner.uid, body: { email: who.email, lines: [{ line }] } }), 202);
            const r = e.call('POST', `${at(org)}/payer/requests/${request.id}/approve`, { uid: who.uid, body: { accountId: a } });
            return yes ? ok(r) : refused(r, 409, 'NO_PRICE');
          };
          await ask('mtb3a.firm', true); await ask('mtb3a.business', false);
          await e.advanceTo('2027-01-04');
          expect((await bill(org)).lines.map((l: any) => l.line)).toEqual(['mtb3a.firm']);
        });
        it('a yearly add-on goes to the end of its plan\'s year, pro rata, and renews with it (0.19.0)', async () => {
          const b = await biz();
          await ok(e.call('POST', `${at(b)}/trials`, { operator: true, body: { app: 'malafat' } }));
          await ok(add(b, STARTER, { interval: 'year' }));
          await e.advanceTo('2027-06-10');
          const shown = await ok(e.call('POST', `${at(b)}/lines/${API}/preview`, { uid: owner.uid, body: { interval: 'year' } }));
          await ok(add(b, API, { interval: 'year' }));
          const year = await priceOf(b, API), of = async (...m: string[]) => (await charges(b, ...m)).filter((c) => c.line === API).map((c) => c.amountMinor);
          expect(await of('2027-06')).toEqual([Math.round((year * (6 + 21 / 30)) / 12)]);
          expect(shown).toMatchObject({ amountMinor: Math.round((year * (6 + 21 / 30)) / 12), nextFull: { on: '2028-01-04', amountMinor: year } });
          await e.advanceTo('2028-02-04');
          expect(await of('2027-07', '2027-12', '2028-01', '2028-02')).toEqual([year]);
          await ok(end(b, STARTER));
          expect((await line(b, API)).endsAt).toBe('2028-12-31');
        });
        it('an add-on goes by the year only with a plan that does (0.19.0)', async () => {
          const [monthly, yearly, given] = [await biz(), await biz(), await biz()];
          await ok(add(monthly, STARTER)); await ok(add(yearly, STARTER, { interval: 'year' })); await give(given, 'starter', '2027-06-30');
          for (const b of [monthly, given]) { await refused(add(b, API, { interval: 'year' }), 409, 'INTERVAL_KEPT'); await ok(add(b, API)); }
          await ok(add(yearly, API, { interval: 'month' })); await ok(add(yearly, HR, { interval: 'year' }));
          expect([(await line(yearly, API)).interval, (await line(yearly, HR)).interval]).toEqual(['month', 'year']);
        });
        describe('an add-on bought in its plan\'s trial (0.19.0)', () => {
          it('is free to the plan\'s last trial day, and charged the day after by its days, as the preview and the bill said', async () => {
            const b = await biz();
            await ok(add(b, STARTER));
            await e.advanceTo('2027-01-10');
            const shown = await preview(b, HR);
            await ok(add(b, HR));
            expect(await line(b, HR)).toMatchObject({ status: 'trialing', trialEndsOn: '2027-01-14', canEndOn: '2027-01-14' });
            const { nextCharge } = await bill(b), price = await priceOf(b, HR);
            await e.advanceTo('2027-01-14');
            expect(await charges(b, '2027-01')).toEqual([]);
            expect(await on(b, 'legal.hr_compliance')).toBe(true);
            await e.advanceTo('2027-01-15');
            const made = await charges(b, '2027-01');
            expect(made.find((c) => c.line === HR)).toMatchObject({ amountMinor: Math.round((price * 17) / 31), status: 'paid' });
            expect(shown).toMatchObject({ chargedOn: '2027-01-15', amountMinor: Math.round((price * 17) / 31), nextFull: { on: '2027-02-04', amountMinor: price } });
            expect(nextCharge).toMatchObject({ on: '2027-01-15', amountMinor: made.reduce((n, c) => n + c.amountMinor, 0) });
          });
          it('ended in the trial it costs nothing, and ends with the trial', async () => {
            const b = await biz();
            await ok(add(b, STARTER)); await ok(add(b, HR)); await ok(end(b, HR));
            expect((await line(b, HR)).endsAt).toBe('2027-01-14');
            await e.advanceTo('2027-02-04');
            expect(await paid(b, '2027-01', '2027-02')).toEqual([STARTER, STARTER]);
          });
          it('goes with the plan: another plan in the trial, or its end', async () => {
            const [moved, ended] = [await biz(), await biz()];
            for (const b of [moved, ended]) { await ok(add(b, STARTER)); await ok(add(b, HR)); }
            await ok(add(moved, PROFESSIONAL)); await ok(end(ended, STARTER));
            expect(await line(moved, HR)).toMatchObject({ trialEndsOn: '2027-01-14' });
            expect((await line(ended, HR)).endsAt).toBe('2027-01-14');
            await e.advanceTo('2027-02-04');
            expect(await paid(ended, '2027-01', '2027-02')).toEqual([]);
            expect(await paid(moved, '2027-01')).toEqual([HR, PROFESSIONAL].sort());
          });
          it('a card refused when it ends turns both off together', async () => {
            const b = await e.seedOrg(owner.uid), a = await account(owner.uid);
            await ok(pay(b, owner.uid, a)); await ok(add(b, STARTER)); await ok(add(b, HR));
            await e.setCard(a, 'declines');
            await e.advanceTo('2027-01-16');
            expect(await on(b, 'legal.hr_compliance')).toBe(true);
            await e.advanceTo('2027-01-17');
            for (const key of ['legal.hr_compliance', 'legal.case_management']) expect(await on(b, key)).toBe(false);
          });
        });
        it('a payer already chosen for later, in a currency the line isn\'t sold in: refused now, and every business is still charged', async () => {
          const [b, other] = [await biz(), await biz()];
          await ok(add(other, STARTER));
          await ok(pay(b, owner.uid, await account(owner.uid, 'USD')));
          await refused(add(b, STARTER), 409, 'NO_PRICE');
          expect((await bill(b)).lines).toEqual([]);
          await e.advanceTo('2027-02-04');
          expect(await paid(other, '2027-02')).toEqual([STARTER]);
        });
        it('the same for a plan that waits for a given one to end', async () => {
          const b = await biz();
          await ok(pay(b, owner.uid, await account(owner.uid, 'USD')));
          await give(b, 'starter', '2027-01-19');
          await refused(add(b, STARTER), 409, 'NO_PRICE');
          await e.advanceTo('2027-02-04');
          expect((await bill(b)).lines).toEqual([]);
        });
        it('an add-on asked for again while the plan that includes it runs to its last day is refused', async () => {
          const b = await biz();
          await ok(e.call('POST', `${at(b)}/trials`, { operator: true, body: { app: 'malafat' } }));
          await ok(add(b, STARTER, { interval: 'year' })); await ok(add(b, LIT));
          await e.advanceTo('2027-01-20'); await ok(add(b, FIRM)); await ok(add(b, STARTER));
          await refused(add(b, LIT), 409, 'LINE_COVERED');
          await e.advanceTo('2027-02-04');
          expect(await paid(b, '2027-02')).toEqual([]);
        });
        it('an add-on that starts before the plan that includes it, with a plan that carries it until then: it runs until then', async () => {
          const b = await biz();
          await ok(e.call('POST', `${at(b)}/trials`, { operator: true, body: { app: 'malafat' } }));
          await ok(add(b, STARTER, { interval: 'year' })); const who = await approve(b, { line: LIT }); // the year is charged
          await approveAs(who, b, { line: FIRM });
          const [lit, firm] = [await line(b, LIT), await line(b, FIRM)];
          expect(firm.since > '2027-02-01').toBe(true);
          expect(lit).toMatchObject({ since: '2027-02-01', endsAt: new Date(Date.parse(firm.since) - 864e5).toISOString().slice(0, 10) });
        });
        it('an add-on the new plan includes: not charged again, also when it was to end later or this month isn\'t charged yet', async () => {
          const [later, early] = [await biz(), await biz()];
          await ok(add(later, STARTER, { interval: 'year' })); await ok(add(later, LIT)); await ok(add(early, STARTER)); await ok(add(early, LIT));
          await e.advanceTo('2027-01-20');
          await ok(end(later, STARTER));
          expect((await line(later, LIT)).endsAt).toBe('2027-12-31');
          await ok(add(later, FIRM));
          expect((await line(later, LIT)).endsAt).toBe('2027-01-31');
          await e.advanceTo('2027-02-02');
          await ok(add(early, FIRM));
          // Only January's users are still to come that day.
          expect((await bill(early)).nextCharge).toMatchObject({ on: '2027-02-04', amountMinor: 0, countedLines: true });
          await e.advanceTo('2027-02-04');
          for (const b of [later, early]) expect((await paid(b, '2027-02')).filter((l) => l === LIT)).toEqual([]);
        });
      });
      it('an add-on isn\'t sold while a plan that includes it runs, also when a smaller one is booked', async () => {
        await ok(pay(org, owner.uid, await account(owner.uid)));
        await ok(add(org, 'malafat.firm')); await e.advanceTo('2027-01-20'); await ok(add(org, STARTER));
        await refused(add(org, 'malafat.annex_generator'), 409, 'LINE_COVERED');
        await e.advanceTo('2027-02-02');
        await ok(add(org, 'malafat.annex_generator'));
      });
      it('a plan bought now takes the place of one that waits for a new payer', async () => {
        const who = await e.seedPerson(), a = await account(who.uid);
        await ok(pay(org, owner.uid, await account(owner.uid)));
        const { request } = await ok(e.call('PUT', `${at(org)}/payer`, { uid: owner.uid, body: { email: who.email, lines: [{ line: 'malafat.firm' }] } }), 202);
        await ok(e.call('POST', `${at(org)}/payer/requests/${request.id}/approve`, { uid: who.uid, body: { accountId: a } }));
        await ok(add(org, STARTER));
        expect((await bill(org)).lines.map((l: any) => l.line).sort()).toEqual(['malafat.extra_users_starter', STARTER]);
      });
      it('an add-on can\'t be kept past its plan', async () => {
        await ok(pay(org, owner.uid, await account(owner.uid)));
        await ok(add(org, PROFESSIONAL)); await ok(add(org, 'malafat.hr_compliance')); await ok(end(org, PROFESSIONAL));
        await refused(add(org, 'malafat.hr_compliance'), 409, 'LINE_REQUIRES');
        await ok(add(org, PROFESSIONAL));
        expect((await bill(org)).lines.find((l: any) => l.line === 'malafat.hr_compliance').endsAt).toBeUndefined();
      });
      it('a smaller plan replaced by another, and a bigger one bought before it starts, leave one line to count', async () => {
        await ok(pay(org, owner.uid, await account(owner.uid)));
        await ok(add(org, PROFESSIONAL));
        await e.advanceTo('2027-03-10');
        await ok(add(org, STARTER));
        await ok(add(org, 'malafat.firm'));
        expect((await perUser()).filter(([, ending]: any) => !ending)).toEqual([['malafat.extra_users_firm', false]]);
        await e.advanceTo('2027-05-04');
        expect(await users(org, '2027-04')).toMatchObject([{ line: 'malafat.extra_users_firm' }]);
      });
      it('can\'t be kept alone once its plan is ending', async () => {
        await ok(pay(org, owner.uid, await account(owner.uid)));
        await ok(add(org, PROFESSIONAL));
        await e.advanceTo('2027-03-10');
        await ok(end(org, PROFESSIONAL));
        await refused(add(org, USERS.professional), 409, 'LINE_REQUIRES');
        expect(await perUser()).toEqual([[USERS.professional, true]]);
      });
    });

    describe('which organizations are counted', () => {
      const counted = (month: string, unit = 'employees') => ok(e.call('GET', `/engine/v1/lines?unit=${unit}&month=${month}`));
      const mine = async (month: string, unit?: string) => (await counted(month, unit)).items.filter((l: any) => l.orgId === org);

      it('lists a per-unit line for the months it was on, the last one too after it ended', async () => {
        await pastTrial(await account(owner.uid));
        await ok(add(org, EMPLOYEES));
        await ok(end(org, EMPLOYEES));
        await e.advanceTo('2027-04-04');
        expect(await mine('2027-02')).toEqual([]);
        expect(await mine('2027-03')).toEqual([{ orgId: org, line: EMPLOYEES, from: '2027-03-10', to: '2027-03-31' }]);
        expect(await mine('2027-04')).toEqual([]);
        expect(await mine('2027-03', 'users')).toEqual([]);
        await ok(count(org, '2027-03', 2));
        expect(await mine('2027-03')).toHaveLength(1);
      });

      it('ends a claimed month on the claim day, also when the client has chosen a payer since', async () => {
        await pastTrial(await account(owner.uid));
        await ok(add(org, EMPLOYEES));
        await e.advanceTo('2027-03-12');
        await ok(claim('2027-03-12'));
        const client = await e.seedPerson();
        await ok(pay(org, client.uid, await account(client.uid)));
        await e.advanceTo('2027-04-20');
        expect(await mine('2027-03')).toEqual([{ orgId: org, line: EMPLOYEES, from: '2027-03-10', to: '2027-03-31', through: '2027-03-12' }]);
        expect(await mine('2027-04')).toEqual([{ orgId: org, line: EMPLOYEES, from: '2027-04-01', to: '2027-04-30' }]);
      });

      it('refuses a unit it doesn\'t know and a call without a month', async () => {
        await refused(e.call('GET', '/engine/v1/lines?unit=robots&month=2027-01'), 400, 'VALIDATION_FAILED');
        await refused(e.call('GET', '/engine/v1/lines?unit=employees'), 400, 'VALIDATION_FAILED');
      });
    });

    describe('lines', () => {
      it('keeps an ended line on to the period end, and charges nothing after it', async () => {
        await pastTrial(await account(owner.uid));
        await ok(end(org, SOLO));
        await ok(end(org, SOLO));
        expect((await bill(org)).lines).toMatchObject([{ line: SOLO, endsAt: '2027-03-31' }]);
        await e.advanceTo('2027-03-31');
        expect(await on(org, 'mtb3a.books_check')).toBe(true);
        await e.advanceTo('2027-04-05');
        expect(await on(org, 'mtb3a.books_check')).toBe(false);
        expect(await charges(org, '2027-04')).toEqual([]);
        expect((await bill(org)).status).toBe('ended');
      });

      it('takes an ending back', async () => {
        await pastTrial(await account(owner.uid));
        await ok(end(org, SOLO));
        await ok(add(org, SOLO));
        expect((await bill(org)).lines[0]).not.toHaveProperty('endsAt');
        await e.advanceTo('2027-04-04');
        expect(await charges(org, '2027-03', '2027-04')).toHaveLength(2);
      });

      it('charges the difference for a bigger plan now, and starts a smaller one at the period end', async () => {
        await pastTrial(await account(owner.uid), {}, STARTER);
        const starter = await priceOf(org, STARTER);
        await ok(add(org, PROFESSIONAL));
        const professional = await priceOf(org, PROFESSIONAL);
        // 22 of March's 31 days are left on the 10th.
        expect((await charges(org, '2027-03')).find((c) => c.line === PROFESSIONAL).amountMinor).toBe(Math.round((professional * 22) / 31) - Math.round((starter * 22) / 31));
        await ok(add(org, STARTER));
        const lines = (await bill(org)).lines.filter((l: any) => l.kind === 'flat');
        expect(lines).toMatchObject([{ line: PROFESSIONAL, endsAt: '2027-03-31' }, { line: STARTER, status: 'scheduled', since: '2027-04-01' }]);
        await e.advanceTo('2027-04-04');
        expect(await charges(org, '2027-04')).toMatchObject([{ line: STARTER, amountMinor: starter }]);
      });

      it('has at most one Makhzan plan: a bigger one works at once, a smaller one from the period end', async () => {
        const requests = async (): Promise<number> => (await ok(e.call('GET', `${at(org)}/entitlements`))).items.find((i: any) => i.key === 'docs.requests_per_month')?.limits.max;
        // Its prices start in 2027-03. There is no trial, so the first days are charged.
        await e.advanceTo('2027-06-10');
        await ok(pay(org, owner.uid, await account(owner.uid)));
        await ok(add(org, BASIC));
        const [basic, few] = [await priceOf(org, BASIC), await requests()];
        expect(await charges(org, '2027-06')).toMatchObject([{ line: BASIC, status: 'paid', amountMinor: Math.round((basic * 21) / 30) }]);

        await ok(add(org, PLUS));
        expect((await bill(org)).lines).toMatchObject([{ line: PLUS, status: 'active', since: '2027-06-10' }]);
        const [plus, more] = [await priceOf(org, PLUS), await requests()];
        expect(more).toBeGreaterThan(few);
        expect((await charges(org, '2027-06')).find((c) => c.line === PLUS).amountMinor).toBe(Math.round((plus * 21) / 30) - Math.round((basic * 21) / 30));

        await ok(add(org, BASIC));
        expect((await bill(org)).lines).toMatchObject([{ line: PLUS, endsAt: '2027-06-30' }, { line: BASIC, status: 'scheduled', since: '2027-07-01' }]);
        expect(await requests()).toBe(more);
        await e.advanceTo('2027-07-04');
        expect(await requests()).toBe(few);
        expect(await charges(org, '2027-07')).toMatchObject([{ line: BASIC, amountMinor: basic }]);
      });

      // Sold until 2026-12-31 (BAR-317): a line that started on such a price keeps it, and nothing newer has one.
      describe('a first-year price', () => {
        const ask = (line: string, body: object = {}) => ok(e.call('POST', `${at(org)}/lines/${line}/preview`, { uid: owner.uid, body }));
        const of = async (line: string) => (await bill(org)).lines.find((l: any) => l.line === line);

        it('is kept by a line that started on it, and told before it was added', async () => {
          e = await make('2026-12-26');
          owner = await e.seedPerson();
          org = await e.seedOrg(owner.uid);
          await ok(pay(org, owner.uid, await account(owner.uid)));
          const seen = await ask(BASIC);
          await ok(add(org, BASIC));
          const l = await of(BASIC);
          expect(l.later.amountMinor).toBeGreaterThan(l.amountMinor);
          expect(l.later.totalMinor).toBe(l.later.amountMinor + l.later.taxMinor);
          expect(seen.later).toEqual(l.later);
          await e.advanceTo('2027-02-04');
          expect(await charges(org, '2027-01', '2027-02')).toMatchObject([{ amountMinor: l.amountMinor }, { amountMinor: l.amountMinor }]);
        });

        it('is nothing to a line added from 2027', async () => {
          await e.advanceTo('2027-03-10');
          expect(await ask(BASIC, { currency: 'ILS' })).not.toHaveProperty('later');
          await ok(pay(org, owner.uid, await account(owner.uid)));
          await ok(add(org, BASIC));
          expect(await of(BASIC)).not.toHaveProperty('later');
        });
      });

      it('says what adding a line costs first, and changes nothing', async () => {
        await ok(pay(org, owner.uid, await account(owner.uid)));
        const before = await bill(org);
        const seen = await ok(e.call('POST', `${at(org)}/lines/${STARTER}/preview`, { uid: owner.uid, body: {} }));
        expect(seen).toMatchObject({ chargedOn: '2027-01-15', nextFull: { on: '2027-02-04' } });
        expect(await bill(org)).toEqual(before);
        await ok(add(org, STARTER));
        await e.advanceTo('2027-02-04');
        expect(await charges(org, '2027-01', '2027-02')).toMatchObject([{ amountMinor: seen.amountMinor }, { amountMinor: seen.nextFull.amountMinor }]);
      });

      it('never charges an app that a person\'s plan covers', async () => {
        await e.cover(org, 'mtb3a', 'business');
        await ok(pay(org, owner.uid, await account(owner.uid)));
        expect(await bill(org)).toMatchObject({ covered: [{ app: 'mtb3a', plan: 'business', coveredBy: 'person-plan' }], lines: [] });
        expect(await on(org, 'mtb3a.books_check')).toBe(true);
        await refused(add(org, SOLO), 409, 'LINE_COVERED');
        await e.advanceTo('2027-03-05');
        expect(await charges(org, '2027-01', '2027-02', '2027-03')).toEqual([]);
      });

      it('refuses a line that isn\'t sold, has no payer, no card or no price in the account\'s currency', async () => {
        await refused(add(org, 'mtb3a.nothing'), 404, 'LINE_UNKNOWN');
        await refused(add(org, SOLO), 409, 'NO_PAYER');
        const usd = await account(owner.uid, 'USD', null);
        await ok(pay(org, owner.uid, usd));
        await refused(add(org, SOLO), 409, 'NO_PAYMENT_METHOD');
        await e.setCard(usd, 'pays');
        await refused(add(org, STARTER), 409, 'NO_PRICE');
        await refused(add(org, 'malafat.custom_domain'), 409, 'NO_PRICE');
        const other = await e.seedOrg(owner.uid);
        await ok(pay(other, owner.uid, await account(owner.uid)));
        await refused(add(other, 'malafat.custom_domain'), 409, 'LINE_REQUIRES');
      });
    });

    describe('an account in euros', () => {
      it('is charged in euros for a line sold in them, and refused one that is not', async () => {
        await ok(pay(org, owner.uid, await account(owner.uid, 'EUR')));
        await ok(add(org, BASIC));
        const rows = await charges(org, '2027-01');
        expect(rows.map((c) => [c.line, c.currency, c.amountMinor])).toEqual([[BASIC, 'EUR', await priceOf(org, BASIC)]]);
        await refused(add(org, SOLO), 409, 'NO_PRICE');
      });
    });

    describe('a per-unit line with a monthly minimum', () => {
      /** Counted for January, on 4 February. */
      const start = async () => {
        await ok(pay(org, owner.uid, await account(owner.uid)));
        await ok(add(org, EMPLOYEES));
        const { amountMinor: unit, minimum } = (await bill(org)).lines[0];
        await e.advanceTo('2027-02-04');
        return { unit, minimum, /** The most units the minimum still covers. */ most: Math.floor(minimum.amountMinor / unit) };
      };

      it('charges the minimum for any count it covers, and the count above it', async () => {
        const { unit, minimum, most } = await start();
        expect(most).toBeGreaterThan(1);
        const months = ['2027-01', '2027-02', '2027-03'], counts = [1, most, most + 1];
        for (const [i, m] of months.entries()) {
          await e.advanceTo(`2027-0${i + 2}-04`);
          expect(await ok(count(org, m, counts[i]!))).toMatchObject({ quantity: counts[i], charged: true });
        }
        const [one, full, above] = await charges(org, ...months);
        expect(one).toMatchObject({ quantity: 1, unitMinor: unit, minimumMinor: minimum.amountMinor, amountMinor: minimum.amountMinor, taxMinor: minimum.taxMinor, totalMinor: minimum.totalMinor });
        expect(full.amountMinor).toBe(Math.max(most * unit, minimum.amountMinor));
        expect(above).toMatchObject({ quantity: most + 1, unitMinor: unit, amountMinor: (most + 1) * unit });
        expect(above.amountMinor).toBeGreaterThan(minimum.amountMinor);
        // It is said only when it is why the amount is higher than the count's.
        for (const c of [full, above]) expect(c.minimumMinor).toBe(c.amountMinor > c.quantity * unit ? c.amountMinor : undefined);
      });

      it('says it on the charge an account\'s statement is made from, and on its invoice', async () => {
        const { minimum } = await start();
        await ok(count(org, '2027-01', 1));
        const { payer } = await bill(org);
        expect(await charged(payer.accountId, owner.uid, '2027-02')).toMatchObject({ amountMinor: minimum.amountMinor, items: [{ quantity: 1, minimumMinor: minimum.amountMinor, amountMinor: minimum.amountMinor }] });
      });

      it('charges nothing for a month with nobody in it, or one nobody reported', async () => {
        await start();
        expect(await ok(count(org, '2027-01', 0))).toMatchObject({ quantity: 0, charged: false });
        // February is never reported.
        await e.advanceTo('2027-04-10');
        expect(await charges(org, '2027-01', '2027-02', '2027-03', '2027-04')).toEqual([]);
        expect((await bill(org)).status).toBe('active');
      });

      it('is the whole of it for a line that was on for a part of the month', async () => {
        await ok(pay(org, owner.uid, await account(owner.uid)));
        await e.advanceTo('2027-01-30');
        await ok(add(org, EMPLOYEES));
        const { minimum } = (await bill(org)).lines[0];
        await e.advanceTo('2027-02-04');
        await ok(count(org, '2027-01', 1));
        expect(await charges(org, '2027-01')).toMatchObject([{ from: '2027-01-30', amountMinor: minimum.amountMinor }]);
      });

      it('is told before the line is added, with and without a payer, and only of a line that has one', async () => {
        const ask = (line: string, body: object = {}) => ok(e.call('POST', `${at(org)}/lines/${line}/preview`, { uid: owner.uid, body }));
        const bare = await ask(EMPLOYEES, { currency: 'ILS' });
        expect(Object.keys(bare.minimum)).toEqual(['amountMinor']);
        expect(bare.minimum.amountMinor).toBeGreaterThan(bare.nextFull.amountMinor);
        await ok(pay(org, owner.uid, await account(owner.uid)));
        const seen = await ask(EMPLOYEES);
        expect(seen.minimum.amountMinor).toBe(bare.minimum.amountMinor);
        expect(seen.minimum.totalMinor).toBe(seen.minimum.amountMinor + seen.minimum.taxMinor);
        await ok(add(org, EMPLOYEES));
        await ok(add(org, SOLO));
        const { lines } = await bill(org);
        expect(lines.find((l: any) => l.line === EMPLOYEES).minimum).toEqual(seen.minimum);
        expect(lines.find((l: any) => l.line === SOLO)).not.toHaveProperty('minimum');
        expect(await ask(BASIC)).not.toHaveProperty('minimum');
      });
    });

    describe('a one-time setup fee', () => {
      const fees = `/engine/v1/orgs`;
      const give = (month: string, amountMinor = 12_345, extra: object = {}, orgId = org) => e.call('PUT', `${fees}/${orgId}/setup-fees/mthool`, { body: { amountMinor, currency: 'ILS', month, ...extra }, operator: true });
      const drop = () => e.call('DELETE', `${fees}/${org}/setup-fees/mthool`, { operator: true });
      const list = async () => (await ok(e.call('GET', `${fees}/${org}/setup-fees`, { operator: true }))).items;
      const months = ['2027-01', '2027-02', '2027-03', '2027-04', '2027-05'];

      it('isn\'t there unless the operator gives it', async () => {
        await ok(pay(org, owner.uid, await account(owner.uid)));
        await ok(add(org, EMPLOYEES));
        expect(await list()).toEqual([]);
        await e.advanceTo('2027-04-10');
        expect(await charges(org, ...months)).toEqual([]);
        expect(await bill(org)).not.toHaveProperty('setupFees');
      });

      it('is charged once, on the 4th of its month, on that day\'s invoice, as the bill said', async () => {
        const a = await account(owner.uid);
        await ok(pay(org, owner.uid, a));
        await ok(add(org, SOLO));
        const plain = (await bill(org)).nextCharge;
        const given = await ok(give('2027-02'));
        expect(given).toMatchObject({ app: 'mthool', line: FEE, month: '2027-02', amountMinor: 12_345, currency: 'ILS', charged: false });
        expect(given.totalMinor).toBe(given.amountMinor + given.taxMinor);
        const s = await bill(org);
        expect(s.setupFees).toEqual([{ app: 'mthool', line: FEE, on: '2027-02-04', amountMinor: 12_345, taxMinor: given.taxMinor, totalMinor: given.totalMinor, currency: 'ILS' }]);
        expect(s.nextCharge).toMatchObject({ on: '2027-02-04', amountMinor: plain.amountMinor + 12_345, taxMinor: plain.taxMinor + given.taxMinor });
        await e.advanceTo('2027-02-03');
        expect(await charges(org, '2027-02')).toEqual([]);
        await e.advanceTo('2027-05-10');
        const rows = await charges(org, ...months), mine = rows.filter((c) => c.line === FEE);
        expect(mine).toMatchObject([{ month: '2027-02', accountId: a, amountMinor: 12_345, taxMinor: given.taxMinor, status: 'paid' }]);
        expect(mine[0].quantity).toBeUndefined();
        expect(mine[0].invoiceId).toBe(rows.find((c) => c.line === SOLO && c.month === '2027-02').invoiceId);
        expect(await bill(org)).not.toHaveProperty('setupFees');
        expect(await list()).toMatchObject([{ month: '2027-02', charged: true }]);
        await refused(give('2027-06'), 409, 'ALREADY_CHARGED');
        await refused(drop(), 409, 'ALREADY_CHARGED');
        onlyOnce(rows);
      });

      it('is replaced or taken back until it is charged', async () => {
        await ok(pay(org, owner.uid, await account(owner.uid)));
        await ok(give('2027-02'));
        await ok(give('2027-03', 777));
        expect(await list()).toMatchObject([{ month: '2027-03', amountMinor: 777 }]);
        await ok(drop());
        await refused(drop(), 404, 'FEE_NOT_FOUND');
        await e.advanceTo('2027-04-10');
        expect(await charges(org, ...months)).toEqual([]);
      });

      it('needs an amount, the payer\'s currency, a charge day still to come, and an account with a card', async () => {
        await refused(give('2027-02'), 409, 'NO_PAYER');
        const a = await account(owner.uid, 'ILS', null);
        await ok(pay(org, owner.uid, a));
        await refused(give('2027-02'), 409, 'NO_PAYMENT_METHOD');
        await e.setCard(a, 'pays');
        for (const bad of [{ amountMinor: 0 }, { amountMinor: 1.5 }, { amountMinor: undefined }, { currency: 'USD' }, { month: undefined }]) await refused(give('2027-02', 100, bad), 400, 'VALIDATION_FAILED');
        await e.advanceTo('2027-02-04');
        await refused(give('2027-02'), 400, 'VALIDATION_FAILED');
        expect(await list()).toEqual([]);
      });

      it('waits while nobody pays, and never makes the business unpaid for that', async () => {
        const [x, y] = [await account(owner.uid), await account(owner.uid)];
        await ok(pay(org, owner.uid, x));
        await ok(give('2027-03'));
        // Stopped with notice: February is the last month it pays for.
        await ok(e.call('DELETE', `${at(org)}/payer`, { uid: owner.uid }));
        await e.advanceTo('2027-03-10');
        expect(await charges(org, ...months)).toEqual([]);
        expect((await bill(org)).unpaid).toBeUndefined();
        await ok(pay(org, owner.uid, y));
        expect((await bill(org)).setupFees).toMatchObject([{ on: '2027-04-04' }]);
        await e.advanceTo('2027-04-04');
        expect(await charges(org, ...months)).toMatchObject([{ line: FEE, month: '2027-04', accountId: y }]);
      });

      it('is the operator\'s to give: the door\'s key opens none of it', async () => {
        for (const [method, path] of [['GET', ''], ['PUT', '/mthool'], ['DELETE', '/mthool']] as const) expect((await e.call(method, `${fees}/${org}/setup-fees${path}`, { ...(method === 'PUT' ? { body: { amountMinor: 1, currency: 'ILS', month: '2027-02' } } : {}) })).status).toBe(401);
      });
    });

    /** Port 0.14.0 (BAR-338): the operator's discount on a business. Every price on the bill stays the full one. */
    describe('a discount on a business', () => {
      const path = (orgId = org) => `${at(orgId)}/discount`;
      const give = (percent: unknown, until: unknown, orgId = org) => e.call('PUT', path(orgId), { body: { percent, until }, operator: true });
      const drop = () => e.call('DELETE', path(), { operator: true });
      const months = ['2027-01', '2027-02', '2027-03', '2027-04'];

      it('isn\'t there unless the operator gives it', async () => {
        await pastTrial(await account(owner.uid));
        expect(await bill(org)).not.toHaveProperty('discount');
        expect((await bill(org)).nextCharge).not.toHaveProperty('discount');
        for (const c of await charges(org, ...months)) expect(c).not.toHaveProperty('discount');
        await refused(drop(), 404, 'DISCOUNT_NOT_FOUND');
      });

      it('takes all of every charge up to its last day, says how much, and none of the first one after', async () => {
        const a = await account(owner.uid);
        await ok(pay(org, owner.uid, a));
        expect(await ok(give(100, '2027-03-31'))).toEqual({ percent: 100, until: '2027-03-31' });
        await ok(add(org, SOLO));
        const price = await priceOf(org, SOLO);
        const s = await bill(org);
        expect(s.discount).toEqual({ percent: 100, until: '2027-03-31' });
        expect(s.nextCharge).toMatchObject({ on: '2027-02-04', amountMinor: 0, taxMinor: 0, totalMinor: 0, discount: { percent: 100, amountMinor: price } });
        await e.advanceTo('2027-04-10');
        const rows = await charges(org, ...months);
        onlyOnce(rows);
        const [february, march, april] = ['2027-02', '2027-03', '2027-04'].map((m) => rows.find((c) => c.month === m));
        for (const c of [february, march]) expect(c).toMatchObject({ line: SOLO, accountId: a, status: 'paid', amountMinor: 0, taxMinor: 0, totalMinor: 0, discount: { percent: 100, amountMinor: price } });
        expect(april).toMatchObject({ status: 'paid', amountMinor: price });
        expect(april).not.toHaveProperty('discount');
        const after = await bill(org);
        expect(after).not.toHaveProperty('discount');
        expect(after.nextCharge).toMatchObject({ on: '2027-05-04', amountMinor: price });
        expect(after.nextCharge).not.toHaveProperty('discount');
      });

      it('is on the invoice, line by line and in all', async () => {
        const a = await account(owner.uid);
        await ok(pay(org, owner.uid, a));
        await ok(give(100, '2027-03-31'));
        await ok(add(org, SOLO));
        const price = await priceOf(org, SOLO);
        await e.advanceTo('2027-02-04');
        const { items } = await ok(e.call('GET', `${at(org)}/invoices`, { uid: owner.uid }));
        const inv = items.find((i: any) => i.issuedOn === '2027-02-04');
        expect(inv).toMatchObject({ status: 'paid', amountMinor: 0, taxMinor: 0, totalMinor: 0, discountMinor: price });
        expect(inv.lines).toMatchObject([{ line: SOLO, month: '2027-02', amountMinor: 0, discount: { percent: 100, amountMinor: price } }]);
      });

      it('takes a part off the amount, and the VAT is that of what is left', async () => {
        const a = await account(owner.uid);
        await ok(pay(org, owner.uid, a));
        await ok(add(org, SOLO));
        const line = (await bill(org)).lines.find((l: any) => l.line === SOLO);
        await ok(give(25, '2027-12-31'));
        expect((await bill(org)).lines.find((l: any) => l.line === SOLO)).toMatchObject({ amountMinor: line.amountMinor, taxMinor: line.taxMinor });
        await e.advanceTo('2027-02-04');
        const [c] = await charges(org, '2027-02');
        const off = Math.round(line.amountMinor * 0.25);
        expect(c).toMatchObject({ amountMinor: line.amountMinor - off, discount: { percent: 25, amountMinor: off }, status: 'paid' });
        expect(c.totalMinor).toBe(c.amountMinor + c.taxMinor);
        expect(c.taxMinor).toBe(Math.round(c.amountMinor * vat));
        expect((await bill(org)).nextCharge).toMatchObject({ on: '2027-03-04', amountMinor: line.amountMinor - off, discount: { percent: 25, amountMinor: off } });
      });

      it('asks the card for nothing while the charge is nothing, and for all of it from the day after', async () => {
        const a = await account(owner.uid, 'ILS', 'declines');
        await ok(pay(org, owner.uid, a));
        await ok(give(100, '2027-02-28'));
        await ok(add(org, SOLO));
        await e.advanceTo('2027-02-10');
        expect(await bill(org)).toMatchObject({ status: 'active' });
        expect(await bill(org)).not.toHaveProperty('unpaid');
        await e.advanceTo('2027-03-04');
        expect(await bill(org)).toMatchObject({ status: 'past_due', unpaid: { amountMinor: await priceOf(org, SOLO), since: '2027-03-04' } });
      });

      it('is replaced or taken back, and what was charged stays as it was', async () => {
        const a = await account(owner.uid);
        await ok(pay(org, owner.uid, a));
        await ok(give(100, '2027-06-30'));
        await ok(add(org, SOLO));
        const price = await priceOf(org, SOLO);
        await ok(give(50, '2027-02-28'));
        expect((await bill(org)).discount).toEqual({ percent: 50, until: '2027-02-28' });
        await e.advanceTo('2027-02-04');
        await ok(drop());
        expect(await bill(org)).not.toHaveProperty('discount');
        await e.advanceTo('2027-03-04');
        const rows = await charges(org, '2027-01', '2027-02', '2027-03');
        expect(rows.find((c) => c.month === '2027-01')).toMatchObject({ amountMinor: 0, discount: { percent: 100 } });
        expect(rows.find((c) => c.month === '2027-02')).toMatchObject({ discount: { percent: 50, amountMinor: Math.round(price * 0.5) } });
        expect(rows.find((c) => c.month === '2027-03')).toMatchObject({ amountMinor: price });
        expect(rows.find((c) => c.month === '2027-03')).not.toHaveProperty('discount');
      });

      it('needs a whole percent from 1 to 100 and a last day still to come', async () => {
        for (const [percent, until] of [[0, '2027-06-30'], [101, '2027-06-30'], [12.5, '2027-06-30'], [undefined, '2027-06-30'], [50, undefined], [50, '2027-13-01'], [50, '2026-12-31']] as const) await refused(give(percent, until), 400, 'VALIDATION_FAILED');
        await ok(give(50, '2027-01-01'));
      });

      it('is the operator\'s to give: the door\'s key opens none of it', async () => {
        for (const method of ['GET', 'PUT', 'DELETE'] as const) expect((await e.call(method, path(), { ...(method === 'PUT' ? { body: { percent: 100, until: '2027-06-30' } } : {}) })).status).toBe(401);
        await ok(give(100, '2027-06-30'));
        expect(await ok(e.call('GET', path(), { operator: true }))).toEqual({ discount: { percent: 100, until: '2027-06-30' } });
        await ok(drop());
        expect(await ok(e.call('GET', path(), { operator: true }))).toEqual({ discount: null });
      });
    });

    describe('who is sold to, who is invoiced, and by whom (0.15.0)', () => {
      const party = (country: string, legalName = `${country} Ltd`) => ({ legalName, address: { country } });
      const create = (orgId: string, soldTo: unknown, accountId: unknown, group?: string) => e.call('POST', at(orgId), { uid: owner.uid, body: { soldTo, accountId, ...(group ? { group } : {}) } });
      const correct = (orgId: string, soldTo: unknown) => e.call('PUT', `${at(orgId)}/sold-to`, { body: { soldTo } });
      const where = (orgId: string) => ok(e.call('GET', `${at(orgId)}/jurisdiction`));
      const bills = async (accountId: string, issuedOn: string, uid = owner.uid): Promise<any[]> => (await ok(e.call('GET', `/engine/v1/accounts/${accountId}/invoices`, { uid }))).items.filter((i: any) => i.issuedOn === issuedOn && i.status !== 'void');
      const issued = (orgId: string) => e.call('POST', `${at(orgId)}/document-issued`, { body: {} });

      it('starts an organization only with who it is, its country, and an account that pays', async () => {
        const a = await account(owner.uid);
        for (const [soldTo, accountId] of [[undefined, a], [{ legalName: 'X Ltd', address: {} }, a], [{ address: { country: 'GB' } }, a], [party('gb'), a], [party('GB'), undefined]]) await refused(create(org, soldTo, accountId), 400, 'VALIDATION_FAILED');
        await refused(create(org, party('GB'), 'ba_none'), 404, 'ACCOUNT_NOT_FOUND');
        expect(await where(org)).toEqual({ orgId: org, version: 0, country: null, confirmed: false });
        expect(await ok(create(org, party('GB'), a), 201)).toEqual({ orgId: org, soldTo: party('GB') });
        expect((await ok(e.call('GET', `${at(org)}/payer`))).payer).toMatchObject({ accountId: a, from: '2027-01-01' });
        await refused(create(org, party('GB'), a), 409, 'ORG_EXISTS');
      });

      it('keeps two organizations of one account apart: each its own bill, row and jurisdiction', async () => {
        const a = await account(owner.uid), other = await e.seedOrg(owner.uid);
        await ok(create(org, party('IL'), a), 201);
        await ok(create(other, party('GB'), a), 201);
        await ok(add(org, SOLO));
        await ok(add(other, SOLO));
        await e.advanceTo('2027-02-04');
        const docs = await bills(a, '2027-02-04');
        expect(docs).toHaveLength(2);
        expect(docs.find((d) => d.lines[0].orgId === org)).toMatchObject({ ...rows.il, billTo: party('IL') });
        expect(docs.find((d) => d.lines[0].orgId === other)).toMatchObject({ ...rows.other, billTo: party('GB') });
        expect([(await where(org)).country, (await where(other)).country]).toEqual(['IL', 'GB']);
        const [mine] = await charges(org, '2027-02');
        expect(mine.taxMinor).toBe(Math.round(mine.amountMinor * vat));
      });

      it('invoices the firm while it pays for a client, and the client from the month after the hand-over', async () => {
        const firm = await account(owner.uid), firmOrg = await e.seedOrg(owner.uid), client = await e.seedPerson();
        await ok(create(firmOrg, party('IL', 'Firm Ltd'), firm), 201);
        await ok(create(org, party('GB', 'Client Ltd'), firm, firmOrg), 201);
        await ok(add(org, SOLO));
        await e.advanceTo('2027-02-04');
        expect(await bills(firm, '2027-02-04')).toMatchObject([{ ...rows.il, billTo: party('IL', 'Firm Ltd'), group: firmOrg }]);
        expect(await where(org)).toMatchObject({ country: 'GB' });
        const before = (await bill(org)).lines[0];
        await ok(claim('2027-02-04'));
        const own = await account(client.uid);
        await ok(pay(org, client.uid, own));
        await e.advanceTo('2027-03-04');
        expect(await bills(own, '2027-03-04', client.uid)).toMatchObject([{ ...rows.other, billTo: party('GB', 'Client Ltd') }]);
        expect(await bills(firm, '2027-03-04')).toEqual([]);
        expect(await where(org)).toMatchObject({ country: 'GB', version: 1 });
        const { line, since, amountMinor, currency } = before;
        expect((await bill(org)).lines).toMatchObject([{ line, since, amountMinor, currency }]);
        onlyOnce(await charges(org, '2027-01', '2027-02', '2027-03'));
      });

      it('takes a new country from next month: this month stays where it is, and is charged once', async () => {
        const a = await account(owner.uid);
        await ok(create(org, party('IL'), a), 201);
        await ok(add(org, SOLO));
        await e.advanceTo('2027-02-02');
        await ok(correct(org, party('GB')));
        expect(await where(org)).toEqual({ orgId: org, version: 2, country: 'GB', confirmed: true });
        await e.advanceTo('2027-02-10');
        expect(await bills(a, '2027-02-04')).toMatchObject([{ ...rows.il, billTo: party('IL') }]);
        await e.advanceTo('2027-03-04');
        expect(await bills(a, '2027-02-04')).toMatchObject([{ ...rows.il, billTo: party('IL') }]);
        expect(await bills(a, '2027-03-04')).toMatchObject([{ ...rows.other, billTo: party('GB') }]);
        const all = await charges(org, '2027-01', '2027-02', '2027-03');
        expect(all).toHaveLength(3);
        onlyOnce(all);
      });

      it('never puts two clients on one bill made out to one of them when they move to a firm (BAR-219)', async () => {
        const a = await account(owner.uid), fig = await e.seedOrg(owner.uid), firmOrg = await e.seedOrg(owner.uid);
        await ok(create(org, party('IL', 'Olive'), a), 201);
        await ok(create(fig, party('IL', 'Fig'), a), 201);
        await ok(create(firmOrg, party('GB', 'Firm'), a), 201);
        await ok(add(org, SOLO));
        await ok(add(fig, SOLO));
        await e.advanceTo('2027-04-02');
        for (const id of [org, fig]) await ok(e.call('PUT', `${at(id)}/payer`, { uid: owner.uid, body: { accountId: a, group: firmOrg } }));
        await e.advanceTo('2027-04-04');
        const docs = await bills(a, '2027-04-04');
        expect(docs.map((d) => d.billTo.legalName).sort()).toEqual(['Fig', 'Olive']);
        for (const d of docs) expect(new Set(d.lines.map((l: any) => l.orgId)).size).toBe(1);
        expect(docs.find((d) => d.billTo.legalName === 'Olive').lines.map((l: any) => l.orgId)).toEqual([org]);
      });

      it('makes a month\'s bill out to the payer of that month, not to one an ended link had (BAR-219)', async () => {
        const a = await account(owner.uid), b = await account(owner.uid), firmOrg = await e.seedOrg(owner.uid);
        await ok(create(firmOrg, party('IL', 'Firm'), a), 201);
        await ok(create(org, party('IL', 'Client'), a, firmOrg), 201);
        await ok(add(org, SOLO));
        await e.advanceTo('2027-02-10');
        await ok(pay(org, owner.uid, b));
        await e.advanceTo('2027-03-10');
        await ok(e.call('PUT', `${at(org)}/payer`, { uid: owner.uid, body: { accountId: a } }));
        await e.advanceTo('2027-05-02');
        await ok(correct(firmOrg, party('GB', 'Firm')));
        await e.advanceTo('2027-05-04');
        const may = (await bills(a, '2027-05-04')).filter((d) => d.lines.some((l: any) => l.orgId === org));
        expect(may).toHaveLength(1);
        expect(may[0].billTo.legalName).toBe('Client');
      });

      it('locks the country, and only that, at the first issued document', async () => {
        await refused(issued(org), 409, 'SOLD_TO_MISSING');
        await ok(create(org, party('GB'), await account(owner.uid)), 201);
        expect(await ok(issued(org))).toEqual({ orgId: org, soldTo: party('GB'), lockedOn: '2027-01-01' });
        await e.advanceTo('2027-01-05');
        expect(await ok(issued(org))).toMatchObject({ lockedOn: '2027-01-01' });
        await refused(correct(org, party('IL')), 409, 'JURISDICTION_LOCKED');
        expect(await ok(correct(org, party('GB', 'New Name Ltd')))).toMatchObject({ soldTo: party('GB', 'New Name Ltd'), lockedOn: '2027-01-01' });
        expect(await where(org)).toEqual({ orgId: org, version: 1, country: 'GB', confirmed: true });
      });

      it('knows no country for an organization from before until it is confirmed, whoever pays, and bills the account\'s address', async () => {
        const a = await account(owner.uid);
        await ok(pay(org, owner.uid, a));
        await ok(add(org, SOLO));
        expect(await where(org)).toEqual({ orgId: org, version: 0, country: null, confirmed: false });
        expect(await ok(e.call('GET', `${at(org)}/sold-to`))).toEqual({ orgId: org, soldTo: null });
        await e.advanceTo('2027-02-04');
        expect(await bills(a, '2027-02-04')).toMatchObject([{ ...rows.il, billTo: { legalName: 'Account Ltd', address: { country: 'IL' } } }]);
        await ok(correct(org, party('GB')));
        expect(await where(org)).toEqual({ orgId: org, version: 1, country: 'GB', confirmed: true });
        const told = (await e.events()).filter((x) => x.type === 'jurisdiction.changed' && x.orgId === org);
        expect(told).toMatchObject([{ version: 1 }]);
      });
    });

    describe('a pilot invoice (0.16.0)', () => {
      const month = '2027-01', NOT_ISSUED = 'BAR-326: this engine does not issue pilot invoices yet';
      const issue = (key: string, over: object = {}) => e.call('PUT', `${at(org)}/pilot-invoices/${month}`, { operator: true, key, body: { currency: 'ILS', language: 'en', note: 'Pilot, nothing to pay', lines: [{ app: 'mtb3a', line: SOLO, listMinor: 3900 }], ...over } });
      const listed = async () => { const { items } = await ok(e.call('GET', `/engine/v1/pilot-invoices/${month}`, { operator: true })); return items.find((b: any) => b.orgId === org); };

      it('is issued once a month for a business, whatever is asked again, and charges nothing', async ({ skip }) => {
        if (e.pilotInvoices === false) return skip(NOT_ISSUED);
        expect(await listed()).toMatchObject({ orgId: org, invoice: null });
        const first = await ok(issue('one'));
        const again = await ok(issue('two', { note: 'Other' }));
        expect([again.number, again.issuedOn]).toEqual([first.number, first.issuedOn]);
        expect((await listed()).invoice).toMatchObject({ number: first.number });
        expect(await charges(org, month)).toEqual([]);
      });
      it('is the operator\'s, has a line, and has a link exactly when it has an offer', async ({ skip }) => {
        if (e.pilotInvoices === false) return skip(NOT_ISSUED);
        expect((await e.call('GET', `/engine/v1/pilot-invoices/${month}`)).status).toBe(401);
        expect((await e.call('PUT', `${at(org)}/pilot-invoices/${month}`, { body: {} })).status).toBe(401);
        await refused(issue('a', { lines: [] }), 400, 'VALIDATION_FAILED');
        await refused(issue('b', { link: 'https://page.test/' }), 400, 'VALIDATION_FAILED');
        expect((await listed()).invoice).toBeNull();
      });
    });

    describe('a card that is refused', () => {
      it('leaves everything on until the read-only day, off from it, and on again once paid', async () => {
        const a = await account(owner.uid);
        await pastTrial(a);
        await e.setCard(a, 'declines');
        await e.advanceTo('2027-04-04');
        const { status, readOnlyFrom, unpaid } = await bill(org);
        expect(status).toBe('past_due');
        expect(unpaid).toMatchObject({ amountMinor: await priceOf(org, SOLO), since: '2027-04-04' });
        expect(await on(org, 'mtb3a.books_check')).toBe(true);
        await e.advanceTo(readOnlyFrom);
        expect(await on(org, 'mtb3a.books_check')).toBe(false);
        await e.setCard(a, 'pays');
        expect(await on(org, 'mtb3a.books_check')).toBe(true);
        const rows = await charges(org, '2027-04');
        expect(rows).toMatchObject([{ accountId: a, status: 'paid' }]);
      });
    });

    describe('a card that is refused before one whole month was paid for (0.19.0, BAR-348)', () => {
      const KEY = 'mtb3a.books_check';
      const start = async (day: string, line = SOLO, body: object = {}) => {
        if (day !== '2027-01-01') await e.advanceTo(day);
        const a = await account(owner.uid);
        await ok(pay(org, owner.uid, a)); await ok(add(org, line, body));
        return a;
      };
      it('never tried again: on through the end of the next day, off after it, on again once paid', async () => {
        const a = await start('2027-01-10');
        await e.setCard(a, 'declines');
        await e.advanceTo('2027-02-04');
        expect(await bill(org)).toMatchObject({ status: 'past_due', readOnlyFrom: '2027-02-06', unpaid: { since: '2027-02-04' } });
        await e.advanceTo('2027-02-05');
        expect(await on(org, KEY)).toBe(true);
        await e.advanceTo('2027-02-06');
        expect(await on(org, KEY)).toBe(false);
        await e.advanceTo('2027-02-20');
        await e.setCard(a, 'pays');
        expect(await on(org, KEY)).toBe(true);
        expect(await bill(org)).not.toHaveProperty('readOnlyFrom');
      });
      it('tried again and refused: off that day; paid at the second try: nothing was off', async () => {
        const a = await start('2027-01-10');
        await e.setCard(a, 'declines');
        await e.advanceTo('2027-02-04');
        await e.setCard(a, 'declines');
        expect(await bill(org)).toMatchObject({ status: 'past_due', readOnlyFrom: '2027-02-04' });
        expect(await on(org, KEY)).toBe(false);
        await e.setCard(a, 'pays');
        expect([await on(org, KEY), (await bill(org)).status]).toEqual([true, 'active']);
      });
      it('the part first month isn\'t a whole one; the month after it, paid, is: then there are 14 days, and a second refusal changes nothing', async () => {
        const a = await start('2027-01-10');
        await e.advanceTo('2027-02-20');
        await e.setCard(a, 'declines');
        await e.advanceTo('2027-03-04');
        expect(await bill(org)).toMatchObject({ readOnlyFrom: '2027-03-18' });
        await e.setCard(a, 'declines');
        expect(await bill(org)).toMatchObject({ readOnlyFrom: '2027-03-18' });
        expect(await on(org, KEY)).toBe(true);
      });
      it('a month bought on its first day is whole; a trial and a month that cost nothing aren\'t', async () => {
        const a = await start('2027-01-01');
        await e.setCard(a, 'declines');
        await e.advanceTo('2027-02-04');
        expect((await bill(org)).readOnlyFrom).toBe('2027-02-18');
        e = await make('2027-01-01'); owner = await e.seedPerson(); org = await e.seedOrg(owner.uid);
        const b = await account(owner.uid);
        await ok(pay(org, owner.uid, b)); await ok(e.call('PUT', `${at(org)}/discount`, { operator: true, body: { percent: 100, until: '2027-03-31' } })); await ok(add(org, SOLO));
        await e.setCard(b, 'declines');
        await e.advanceTo('2027-04-04');
        expect((await bill(org)).readOnlyFrom).toBe('2027-04-06');
      });
      it('a count: a whole month of it counts once it is paid', async () => {
        const a = await start('2027-01-01', EMPLOYEES);
        await e.advanceTo('2027-02-04'); await ok(count(org, '2027-01', 3));
        await e.setCard(a, 'declines');
        await e.advanceTo('2027-03-04'); await ok(count(org, '2027-02', 3));
        expect((await bill(org)).readOnlyFrom).toBe('2027-03-18');
        const other = await e.seedOrg(owner.uid), b = await account(owner.uid);
        await ok(pay(other, owner.uid, b)); await ok(add(other, EMPLOYEES)); await e.setCard(b, 'declines');
        await e.advanceTo('2027-04-04'); await ok(count(other, '2027-03', 3));
        expect((await bill(other)).readOnlyFrom).toBe('2027-04-06');
      });
      it('stays with the organization when the payer changes', async () => {
        await start('2027-01-10');
        await e.advanceTo('2027-03-10');
        const who = await account(owner.uid);
        await ok(pay(org, owner.uid, who)); await e.setCard(who, 'declines');
        await e.advanceTo('2027-04-04');
        expect((await bill(org)).readOnlyFrom).toBe('2027-04-18');
      });
    });

    describe('two unpaid bills: each has its own days (0.21.0, BAR-369)', () => {
      const KEY = 'mtb3a.books_check';
      /** Paid since 1 January; a trial ends on 28 February, so there is a bill on 1 March and another on the 4th, both refused. */
      const two = async () => {
        const a = await account(owner.uid);
        await ok(pay(org, owner.uid, a)); await ok(add(org, SOLO));
        await e.advanceTo('2027-02-15');
        await ok(add(org, STARTER));
        await e.setCard(a, 'declines');
        await e.advanceTo('2027-03-01');
        expect(await bill(org)).toMatchObject({ readOnlyFrom: '2027-03-15', unpaid: { since: '2027-03-01' } });
        await e.advanceTo('2027-03-04');
        const rows = await charges(org, '2027-03');
        const first = rows.find((c) => c.line === STARTER)!.invoiceId as string, second = rows.find((c) => c.line === SOLO)!.invoiceId as string;
        expect(first).not.toBe(second);
        return { a, first, second };
      };
      const once = async () => onlyOnce(await charges(org, '2027-01', '2027-02', '2027-03', '2027-04'));

      it('both unpaid: off on the first one\'s day', async () => {
        await two();
        expect(await bill(org)).toMatchObject({ readOnlyFrom: '2027-03-15', unpaid: { since: '2027-03-01' } });
        await e.advanceTo('2027-03-14');
        expect(await on(org, KEY)).toBe(true);
        await e.advanceTo('2027-03-15');
        expect(await on(org, KEY)).toBe(false);
      });
      it('refused 1 March and 4 March, the first paid on the 10th: open until the 18th', async () => {
        const { a, first } = await two();
        await e.advanceTo('2027-03-10');
        await e.setCard(a, { pays: [first] });
        expect(await bill(org)).toMatchObject({ status: 'past_due', readOnlyFrom: '2027-03-18', unpaid: { since: '2027-03-04', amountMinor: await priceOf(org, SOLO) } });
        await e.advanceTo('2027-03-17');
        expect(await on(org, KEY)).toBe(true);
        await e.advanceTo('2027-03-18');
        expect(await on(org, KEY)).toBe(false);
        await e.setCard(a, 'pays');
        expect([await on(org, KEY), (await bill(org)).status]).toEqual([true, 'active']);
        await once();
      });
      it('the newer paid first: the older keeps its day', async () => {
        const { a, second } = await two();
        await e.advanceTo('2027-03-10');
        await e.setCard(a, { pays: [second] });
        expect(await bill(org)).toMatchObject({ readOnlyFrom: '2027-03-15', unpaid: { since: '2027-03-01' } });
        await e.advanceTo('2027-03-15');
        expect(await on(org, KEY)).toBe(false);
        await once();
      });
      it('off for the first, which is then paid: on again until the second one\'s day', async () => {
        const { a, first } = await two();
        await e.advanceTo('2027-03-16');
        expect(await on(org, KEY)).toBe(false);
        await e.setCard(a, { pays: [first] });
        expect([await on(org, KEY), (await bill(org)).readOnlyFrom]).toEqual([true, '2027-03-18']);
        await e.advanceTo('2027-03-18');
        expect(await on(org, KEY)).toBe(false);
        await once();
      });
      it('off for both: paying one leaves it off, since the day it went off, and every month it was off is free', async () => {
        const { a, first } = await two();
        await e.advanceTo('2027-03-20');
        await e.setCard(a, { pays: [first] });
        expect(await on(org, KEY)).toBe(false);
        const { states } = await ok(e.call('GET', `${at(org)}/entitlements`));
        expect(states.map((x: any) => [x.app, x.state, x.since])).toEqual([['malafat', 'unpaid', '2027-03-15'], ['mtb3a', 'unpaid', '2027-03-15']]);
        await e.advanceTo('2027-05-10');
        await e.setCard(a, 'pays');
        expect(await on(org, KEY)).toBe(true);
        expect(await charges(org, '2027-04')).toEqual([]);
        onlyOnce(await charges(org, '2027-03', '2027-05'));
      });
      it('three bills: the first day of those still unpaid', async () => {
        const a = await account(owner.uid);
        await ok(pay(org, owner.uid, a)); await ok(add(org, SOLO)); await ok(add(org, EMPLOYEES));
        await e.advanceTo('2027-02-04'); await ok(count(org, '2027-01', 3));
        await e.advanceTo('2027-02-15'); await ok(add(org, STARTER));
        await e.setCard(a, 'declines');
        await e.advanceTo('2027-03-06'); await ok(count(org, '2027-02', 3));
        const rows = await charges(org, '2027-02', '2027-03'), of = (line: string, month: string) => rows.find((c) => c.line === line && c.month === month)!.invoiceId as string;
        const [one, four, six] = [of(STARTER, '2027-03'), of(SOLO, '2027-03'), of(EMPLOYEES, '2027-02')];
        expect(new Set([one, four, six]).size).toBe(3);
        expect((await bill(org)).readOnlyFrom).toBe('2027-03-15');
        await e.advanceTo('2027-03-08'); await e.setCard(a, { pays: [four] });
        expect((await bill(org)).readOnlyFrom).toBe('2027-03-15');
        await e.advanceTo('2027-03-09'); await e.setCard(a, { pays: [one] });
        expect(await bill(org)).toMatchObject({ readOnlyFrom: '2027-03-20', unpaid: { since: '2027-03-06' } });
        await e.advanceTo('2027-03-19');
        expect(await on(org, KEY)).toBe(true);
        await e.advanceTo('2027-03-20');
        expect(await on(org, KEY)).toBe(false);
      });
      it('one bill for two organizations: each keeps its own other bills\' days, and its own rule before a whole paid month', async () => {
        const a = await account(owner.uid), client = await e.seedOrg(owner.uid), late = await e.seedOrg(owner.uid);
        for (const id of [org, client, late]) await ok(e.call('PUT', `${at(id)}/payer`, { uid: owner.uid, body: { accountId: a, group: org } }));
        for (const id of [org, client]) await ok(add(id, SOLO));
        await e.advanceTo('2027-02-15'); await ok(add(org, STARTER)); await ok(add(late, SOLO));
        await e.setCard(a, 'declines');
        await e.advanceTo('2027-03-04');
        const shared = (await charges(client, '2027-03'))[0]!.invoiceId as string, rows = await charges(org, '2027-03');
        expect([rows.find((c) => c.line === SOLO)!.invoiceId, (await charges(late, '2027-03'))[0]!.invoiceId]).toEqual([shared, shared]);
        const days = async () => Promise.all([org, client, late].map(async (id) => (await bill(id)).readOnlyFrom));
        expect(await days()).toEqual(['2027-03-15', '2027-03-18', '2027-03-06']);
        // The card refuses the shared one again: only who never paid for a whole month is off at once.
        await e.setCard(a, { pays: [rows.find((c) => c.line === STARTER)!.invoiceId] });
        expect(await days()).toEqual(['2027-03-18', '2027-03-18', '2027-03-04']);
        await e.setCard(a, { pays: [shared] });
        expect(await days()).toEqual([undefined, undefined, undefined]);
      });
      it('a bill made void has no days: another account takes everything over, or nothing changes', async () => {
        const { a, first, second } = await two();
        const other = await account(owner.uid, 'ILS', 'declines');
        await e.advanceTo('2027-03-10');
        await refused(pay(org, owner.uid, other), 409, 'PAYMENT_FAILED');
        expect(await bill(org)).toMatchObject({ readOnlyFrom: '2027-03-15', unpaid: { since: '2027-03-01' } });
        await e.setCard(other, 'pays');
        await ok(pay(org, owner.uid, other));
        const { items } = await ok(e.call('GET', `/engine/v1/accounts/${a}/invoices`, { uid: owner.uid }));
        expect(items.filter((i: any) => [first, second].includes(i.id) && i.status !== 'void')).toEqual([]);
        expect(await bill(org)).not.toHaveProperty('readOnlyFrom');
        await e.advanceTo('2027-03-20');
        expect(await on(org, KEY)).toBe(true);
        await once();
      });
      it('before one whole month was paid for, each bill has its own next day, and is off at once when it is tried again and refused', async () => {
        await e.advanceTo('2027-01-20');
        const a = await account(owner.uid);
        await ok(pay(org, owner.uid, a)); await ok(add(org, STARTER)); await ok(add(org, SOLO));
        await e.setCard(a, 'declines');
        await e.advanceTo('2027-02-03');
        expect((await bill(org)).readOnlyFrom).toBe('2027-02-05');
        await e.advanceTo('2027-02-04');
        expect(await bill(org)).toMatchObject({ readOnlyFrom: '2027-02-05', unpaid: { since: '2027-02-03' } });
        expect(await on(org, KEY)).toBe(true);
        const first = (await charges(org, '2027-02')).find((c) => c.line === STARTER)!.invoiceId as string;
        await e.setCard(a, { pays: [first] });
        expect(await bill(org)).toMatchObject({ readOnlyFrom: '2027-02-04', unpaid: { since: '2027-02-04' } });
        expect(await on(org, KEY)).toBe(false);
        await e.setCard(a, 'pays');
        expect([await on(org, KEY), (await bill(org)).status]).toEqual([true, 'active']);
      });
      it('one card pays the old bill and refuses the newer one at once: still off, and nothing is charged until that is paid too', async () => {
        await e.advanceTo('2027-01-15');
        const a = await account(owner.uid);
        await ok(pay(org, owner.uid, a)); for (const line of [SOLO, EMPLOYEES, STARTER]) await ok(add(org, line));
        await e.setCard(a, 'declines');
        await e.advanceTo('2027-01-29');
        expect((await bill(org)).readOnlyFrom).toBe('2027-01-31');
        await e.advanceTo('2027-02-04'); await ok(count(org, '2027-01', 3));
        const rows = await charges(org, '2027-01'), first = rows.find((c) => c.line === STARTER)!.invoiceId as string;
        expect(rows.find((c) => c.line === EMPLOYEES)).toMatchObject({ status: 'open' });
        await e.advanceTo('2027-02-05');
        await e.setCard(a, { pays: [first] });
        expect([await on(org, KEY), await charges(org, '2027-02')]).toEqual([false, []]);
        await e.advanceTo('2027-02-10');
        await e.setCard(a, 'pays');
        expect(await on(org, KEY)).toBe(true);
        const due = await charges(org, '2027-02');
        expect(due.map((c) => c.line).sort()).toEqual([STARTER, SOLO].sort());
        onlyOnce(due);
      });
      it('a claim nobody paid after: the bill the firm was refused for keeps its own day', async () => {
        const firm = await account(owner.uid);
        await ok(pay(org, owner.uid, firm)); await ok(add(org, EMPLOYEES));
        await e.advanceTo('2027-02-04'); await ok(count(org, '2027-01', 3));
        await e.advanceTo('2027-03-04'); await ok(count(org, '2027-02', 3));
        await e.advanceTo('2027-03-10');
        expect(await ok(claim('2027-03-10'))).toMatchObject({ graceEndsOn: '2027-04-14' });
        await e.setCard(firm, 'declines');
        await e.advanceTo('2027-04-04'); await ok(count(org, '2027-03', 3, 'd', { through: '2027-03-10' }));
        expect((await bill(org)).readOnlyFrom).toBe('2027-04-18');
        await e.advanceTo('2027-04-17');
        expect(await on(org, 'hr.work_hours')).toBe(true);
        await e.advanceTo('2027-04-18');
        expect(await on(org, 'hr.work_hours')).toBe(false);
      });
      it('two accounts each owe one of the bills: each says since when it owes', async () => {
        const a = await account(owner.uid), b = await account(owner.uid);
        await ok(pay(org, owner.uid, a)); await ok(add(org, SOLO));
        await e.advanceTo('2027-03-02');
        expect(await ok(pay(org, owner.uid, b))).toMatchObject({ effectiveFrom: '2027-04-01' });
        await e.advanceTo('2027-03-11'); await ok(add(org, STARTER));
        for (const id of [a, b]) await e.setCard(id, 'declines');
        await e.advanceTo('2027-04-04');
        const since = async (id: string) => (await ok(e.call('GET', `/engine/v1/accounts/${id}`, { uid: owner.uid }))).unpaid?.since;
        expect([await since(a), await since(b)]).toEqual(['2027-03-25', '2027-04-04']);
        expect(await bill(org)).toMatchObject({ readOnlyFrom: '2027-04-08', unpaid: { since: '2027-03-25' } });
      });
    });

    it('a pack for a smaller plan booked next is sold while the bought plan is on, and charged once a month (BAR-374)', async () => {
      const PACK = 'mtb3a.pack_documents';
      await ok(pay(org, owner.uid, await account(owner.uid))); await ok(add(org, 'mtb3a.business'));
      await e.advanceTo('2027-03-10');
      await ok(add(org, SOLO)); await ok(add(org, PACK));
      expect((await bill(org)).lines.find((l: any) => l.line === PACK)).toMatchObject({ status: 'active', since: '2027-03-10' });
      await e.advanceTo('2027-04-10');
      const rows = await charges(org, '2027-03', '2027-04');
      onlyOnce(rows);
      expect(rows.filter((c) => c.line === PACK).map((c) => [c.month, c.status])).toEqual([['2027-03', 'paid'], ['2027-04', 'paid']]);
    });

    describe('a month that was read-only all through is free by count too (0.25.0, BAR-372)', () => {
      const counted = async (month: string) => (await ok(count(org, month, 5))).charged;
      /** MTB3A and Mthool by the month from 1 January. February is refused on the 4th, and everything is read-only from the 18th. */
      const closed = async () => {
        const a = await account(owner.uid);
        await ok(pay(org, owner.uid, a)); await ok(add(org, SOLO)); await ok(add(org, EMPLOYEES));
        await e.advanceTo('2027-02-01');
        await e.setCard(a, 'declines');
        await e.advanceTo('2027-02-20');
        expect(await bill(org)).toMatchObject({ readOnlyFrom: '2027-02-18' });
        return a;
      };
      it('the bill is paid just before the count comes: that month is free, and one that was open for some days isn\'t', async () => {
        const a = await closed();
        await e.advanceTo('2027-04-02');
        await e.setCard(a, 'pays');
        await e.advanceTo('2027-04-04');
        expect([await counted('2027-02'), await counted('2027-03')]).toEqual([true, false]);
        expect(await counted('2027-03')).toBe(false);
        expect((await charges(org, '2027-03')).filter((c) => c.line === EMPLOYEES)).toEqual([]);
        await e.advanceTo('2027-05-04');
        expect(await counted('2027-04')).toBe(true);
        onlyOnce(await charges(org, '2027-02', '2027-03', '2027-04'));
      });
      it.each([['2027-03-31', true], ['2027-04-01', false]])('paid on %s: March is charged: %s', async (day, charge) => {
        const a = await closed();
        await e.advanceTo(day);
        await e.setCard(a, 'pays');
        await e.advanceTo('2027-04-04');
        expect(await counted('2027-03')).toBe(charge);
      });
      it.each([['2027-04-02', '2027-04-02'], ['2027-03-20', '2027-04-02'], ['2027-04-02', null]])('extra users that stopped alone over two bills, the first paid on %s and the second on %s: March is free', async (first, second) => {
        const USERS = 'malafat.extra_users_professional', a = await account(owner.uid);
        const users = async (month: string) => (await ok(e.call('PUT', `${at(org)}/lines/${USERS}/quantity/${month}`, { body: { quantity: 9, digest: month } }))).charged;
        const refusedFor = async (month: string) => (await charges(org, month)).find((c) => c.line === USERS).invoiceId as string;
        await ok(e.call('POST', `${at(org)}/trials`, { operator: true, body: { app: 'malafat' } }));
        await ok(pay(org, owner.uid, a)); await ok(add(org, PROFESSIONAL, { interval: 'year' }));
        await e.advanceTo('2027-02-01');
        await e.setCard(a, 'declines');
        await e.advanceTo('2027-02-04');
        await users('2027-01');
        const off = (await bill(org)).lines.find((l: any) => l.line === USERS).offFrom;
        expect(off > '2027-02-04' && off < '2027-03-01').toBe(true);
        await e.advanceTo('2027-03-04');
        expect(await users('2027-02')).toBe(true);
        await e.advanceTo(first);
        await e.setCard(a, second === first ? 'pays' : { pays: [await refusedFor('2027-01')] });
        if (second !== null && second !== first) { await e.advanceTo(second); await e.setCard(a, 'pays'); }
        await e.advanceTo('2027-04-04');
        expect(await users('2027-03')).toBe(false);
      });
      it('two months closed, counted late: both are free', async () => {
        const a = await closed();
        await e.advanceTo('2027-05-02');
        await e.setCard(a, 'pays');
        await e.advanceTo('2027-05-04');
        expect([await counted('2027-04'), await counted('2027-03'), await counted('2027-02')]).toEqual([false, false, true]);
      });
    });

    it('the same long after a given plan of the app: the pack doesn\'t end that night, and goes on with the plan that was booked (BAR-374)', async () => {
      const PACK = 'mtb3a.pack_documents', pack = async () => (await bill(org)).lines.find((l: any) => l.line === PACK);
      await ok(e.call('POST', `${at(org)}/gift`, { operator: true, body: { app: 'mtb3a', plan: 'solo', until: '2027-01-20', reason: 'pilot', by: 'basel' } }));
      await ok(pay(org, owner.uid, await account(owner.uid)));
      await e.advanceTo('2027-01-21');
      await ok(add(org, 'mtb3a.business'));
      await e.advanceTo('2027-03-10');
      await ok(add(org, SOLO)); await ok(add(org, PACK));
      expect(await pack()).not.toHaveProperty('endsAt');
      await e.advanceTo('2027-04-10');
      expect(await pack()).toMatchObject({ status: 'active' });
      expect((await charges(org, '2027-03', '2027-04')).filter((c) => c.line === PACK).map((c) => c.month)).toEqual(['2027-03', '2027-04']);
    });

    it('a plan still on trial doesn\'t sell a pack for a smaller one that starts later with a new payer (BAR-374)', async () => {
      const who = await e.seedPerson();
      await e.advanceTo('2027-01-10');
      await ok(pay(org, owner.uid, await account(owner.uid))); await ok(add(org, 'mtb3a.business'));
      const { request } = await ok(e.call('PUT', `${at(org)}/payer`, { uid: owner.uid, body: { email: who.email, lines: [{ line: SOLO }] } }), 202);
      await ok(e.call('POST', `${at(org)}/payer/requests/${request.id}/approve`, { uid: who.uid, body: { accountId: await account(who.uid) } }));
      await refused(add(org, 'mtb3a.pack_documents'), 409, 'LINE_REQUIRES');
    });

    describe('a pack beside a person\'s own plan goes by that plan\'s last day (0.26.0, BAR-417)', () => {
      const PACK = 'mtb3a.pack_documents';
      const pack = async () => (await bill(org)).lines.find((l: any) => l.line === PACK);
      const packMonths = async () => (await charges(org, '2027-01', '2027-02', '2027-03', '2027-04', '2027-05', '2027-06')).filter((c) => c.line === PACK && c.status === 'paid').map((c) => c.month);
      const plan = (to: { endsOn?: string; failing?: boolean } | null) => e.changeCover(org, 'mtb3a', to);
      /** The person's Solo and a pack by the month, charged for January and February. */
      const beside = async () => {
        await e.cover(org, 'mtb3a', 'solo');
        await ok(pay(org, owner.uid, await account(owner.uid))); await ok(add(org, PACK, { interval: 'month' }));
        await e.advanceTo('2027-02-10');
        expect(await pack()).not.toHaveProperty('endsAt');
      };
      it('1. ended on a known day: the pack is charged until then and ends that day, and can be taken off sooner', async () => {
        await beside();
        const price = await priceOf(org, PACK);
        await plan({ endsOn: '2027-04-15' }); await e.advanceTo('2027-02-11');
        expect(await pack()).toMatchObject({ endsAt: '2027-04-15', canEndOn: '2027-02-28' });
        await e.advanceTo('2027-04-15');
        expect(await pack()).toMatchObject({ endsAt: '2027-04-15' });
        await plan(null); await e.advanceTo('2027-06-10');
        expect(await packMonths()).toEqual(['2027-01', '2027-02', '2027-03', '2027-04']);
        const april = (await charges(org, '2027-04')).find((c) => c.line === PACK)!;
        // 1 to 15 April of 30 days.
        expect(april.amountMinor).toBe(Math.round(price / 2));
        expect((await bill(org)).lines).toEqual([]);
      });
      it('1. and taken off by its owner before that: it isn\'t charged again', async () => {
        await beside();
        await plan({ endsOn: '2027-04-15' }); await e.advanceTo('2027-02-11');
        await ok(end(org, PACK)); await e.advanceTo('2027-04-10');
        expect(await packMonths()).toEqual(['2027-01', '2027-02']);
      });
      it('2. gone with no day known before: the pack ends with what is charged, and nothing more is', async () => {
        await beside();
        await plan(null); await e.advanceTo('2027-02-11');
        expect(await pack()).toMatchObject({ endsAt: '2027-02-28' });
        await e.advanceTo('2027-06-10');
        expect(await packMonths()).toEqual(['2027-01', '2027-02']);
        expect((await bill(org)).lines).toEqual([]);
      });
      it('2. gone on the first of a month, before the pack is charged for it: it is off that day', async () => {
        await beside();
        await e.advanceTo('2027-02-28'); await plan(null); await e.advanceTo('2027-03-01');
        expect(await pack()).toBeUndefined();
        await e.advanceTo('2027-04-10');
        expect(await packMonths()).toEqual(['2027-01', '2027-02']);
      });
      it('3. its payment fails: nothing changes while it is on; given up, the pack ends with what is charged', async () => {
        await beside();
        await plan({ failing: true }); await e.advanceTo('2027-03-10');
        expect(await pack()).not.toHaveProperty('endsAt');
        await plan(null); await e.advanceTo('2027-03-11');
        expect(await pack()).toMatchObject({ endsAt: '2027-03-31' });
        await e.advanceTo('2027-06-10');
        expect(await packMonths()).toEqual(['2027-01', '2027-02', '2027-03']);
      });
      it.each([['after it was ended', { endsOn: '2027-02-20' }], ['after it was gone', null]] as const)('4. renewed %s, while the pack is on: the pack goes on, and no month is charged twice', async (_, to) => {
        await beside();
        await plan(to); await e.advanceTo('2027-02-12');
        expect(await pack()).toHaveProperty('endsAt');
        if (to === null) await e.cover(org, 'mtb3a', 'solo'); else await plan({});
        await e.advanceTo('2027-02-13');
        expect(await pack()).not.toHaveProperty('endsAt');
        await e.advanceTo('2027-04-10');
        onlyOnce(await charges(org, '2027-01', '2027-02', '2027-03', '2027-04'));
        expect(await packMonths()).toEqual(['2027-01', '2027-02', '2027-03', '2027-04']);
      });
      it('4b. renewed after the pack\'s last day: the pack stays ended, and can be bought again', async () => {
        await beside();
        await plan(null); await e.advanceTo('2027-03-10');
        await e.cover(org, 'mtb3a', 'solo'); await e.advanceTo('2027-04-10');
        expect(await pack()).toBeUndefined();
        expect(await packMonths()).toEqual(['2027-01', '2027-02']);
        await ok(add(org, PACK, { interval: 'month' }));
        expect(await packMonths()).toEqual(['2027-01', '2027-02', '2027-04']);
      });
      it('5. followed by the business\'s own plan, on the pack\'s last day too: the pack goes on with it, charged once a month', async () => {
        await beside();
        await plan(null); await e.advanceTo('2027-02-28');
        await ok(add(org, SOLO));
        expect(await pack()).not.toHaveProperty('endsAt');
        await e.advanceTo('2027-04-10');
        onlyOnce((await charges(org, '2027-01', '2027-02', '2027-03', '2027-04')).filter((c) => c.line === PACK));
        expect(await packMonths()).toEqual(['2027-01', '2027-02', '2027-03', '2027-04']);
      });
      it.each([['1. ended on a known day: it ends with the plan, though it is charged further', { endsOn: '2027-04-15' }, '2027-04-15'], ['2. gone with no day known before: it stays for what is charged', null, '2027-12-31']] as const)('a pack by the year, %s', async (_, to, last) => {
        await e.cover(org, 'mtb3a', 'solo', undefined, 'year');
        await ok(pay(org, owner.uid, await account(owner.uid))); await ok(add(org, PACK, { interval: 'year' }));
        await e.advanceTo('2027-02-10');
        await plan(to); await e.advanceTo('2027-02-11');
        expect(await pack()).toMatchObject({ endsAt: last });
        await e.advanceTo('2027-04-15'); await plan(null); await e.advanceTo('2028-02-10');
        expect(await pack()).toBeUndefined();
        expect((await charges(org, '2027-01', '2027-02', '2027-04', '2027-05', '2028-01', '2028-02')).filter((c) => c.line === PACK).map((c) => c.month)).toEqual(['2027-01']);
      });
      it('its own charge is unpaid when the plan goes: it ends with that month all the same, is tried again, and paid brings nothing back', async () => {
        await e.cover(org, 'mtb3a', 'solo');
        const a = await account(owner.uid);
        await ok(pay(org, owner.uid, a)); await ok(add(org, PACK, { interval: 'month' }));
        await e.advanceTo('2027-03-02');
        await e.setCard(a, 'declines'); await e.advanceTo('2027-03-10');
        await plan(null); await e.advanceTo('2027-03-11');
        expect(await pack()).toMatchObject({ endsAt: '2027-03-31' });
        expect(await packMonths()).toEqual(['2027-01', '2027-02']);
        await e.setCard(a, 'pays'); await e.advanceTo('2027-06-10');
        expect(await packMonths()).toEqual(['2027-01', '2027-02', '2027-03']);
        expect((await bill(org)).lines).toEqual([]);
      });
      it.each([['at once', null], ['on a day already known', { endsOn: '2027-02-20' }]] as const)('a pack that waits for a later payer, and the plan goes %s before they start: it never starts', async (_, to) => {
        await e.cover(org, 'mtb3a', 'solo');
        await ok(pay(org, owner.uid, await account(owner.uid))); await ok(add(org, 'mtb3a.pack_receipts', { interval: 'month' }));
        await e.advanceTo('2027-02-10');
        if (to) { await plan(to); await e.advanceTo('2027-02-11'); }
        const next = await e.seedPerson(), a = await account(next.uid);
        const { request } = await ok(e.call('PUT', `${at(org)}/payer`, { uid: owner.uid, body: { email: next.email, lines: [{ line: PACK }] } }), 202);
        await ok(e.call('POST', `${at(org)}/payer/requests/${request.id}/approve`, { uid: next.uid, body: { accountId: a } }));
        expect((await pack()).since > '2027-02-20').toBe(true);
        await e.advanceTo('2027-02-20'); await plan(null); await e.advanceTo('2027-06-10');
        expect(await pack()).toBeUndefined();
        expect(await packMonths()).toEqual([]);
      });
      it('a pack that waits for a later payer starts when the plan is still on then', async () => {
        await e.cover(org, 'mtb3a', 'solo');
        await ok(pay(org, owner.uid, await account(owner.uid))); await ok(add(org, 'mtb3a.pack_receipts', { interval: 'month' }));
        await e.advanceTo('2027-02-10');
        const next = await e.seedPerson(), a = await account(next.uid);
        const { request } = await ok(e.call('PUT', `${at(org)}/payer`, { uid: owner.uid, body: { email: next.email, lines: [{ line: PACK }] } }), 202);
        await ok(e.call('POST', `${at(org)}/payer/requests/${request.id}/approve`, { uid: next.uid, body: { accountId: a } }));
        await e.advanceTo('2027-04-10');
        expect(await packMonths()).toEqual(['2027-03', '2027-04']);
      });
      it('an operator\'s grant beside the plan the person pays for: the pack goes on', async () => {
        await beside();
        await e.grantPerson(owner.uid, 'mtb3a', 'business', [org]); await e.advanceTo('2027-04-10');
        expect(await pack()).not.toHaveProperty('endsAt');
        expect(await packMonths()).toEqual(['2027-01', '2027-02', '2027-03', '2027-04']);
      });
      it('a bigger plan of the person\'s takes its place: the pack isn\'t for that one, and ends with what is charged', async () => {
        await beside();
        await plan(null); await e.cover(org, 'mtb3a', 'business'); await e.advanceTo('2027-02-11');
        expect(await pack()).toMatchObject({ endsAt: '2027-02-28' });
        await e.advanceTo('2027-04-10');
        expect(await packMonths()).toEqual(['2027-01', '2027-02']);
      });
      it('an operator\'s grant of the same plan to that person carries it on', async () => {
        await beside();
        await plan(null); await e.grantPerson(owner.uid, 'mtb3a', 'solo', [org]); await e.advanceTo('2027-04-10');
        expect(await pack()).not.toHaveProperty('endsAt');
        expect(await packMonths()).toEqual(['2027-01', '2027-02', '2027-03', '2027-04']);
      });
    });
    describe('a pack by the month beside a yearly plan that is ending (0.24.0, BAR-375)', () => {
      const PACK = 'mtb3a.pack_documents';
      const pack = async () => (await bill(org)).lines.find((l: any) => l.line === PACK);
      const months = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, i) => `2027-${String(from + i).padStart(2, '0')}`);
      const packMonths = async (...of: string[]) => (await charges(org, ...of)).filter((c) => c.line === PACK && c.status === 'paid').map((c) => c.month);
      /** The plan by the year and the pack by the month from 1 January, the plan ended on 10 February. */
      const ending = async () => {
        await ok(pay(org, owner.uid, await account(owner.uid))); await ok(add(org, SOLO, { interval: 'year' })); await ok(add(org, PACK, { interval: 'month' }));
        await e.advanceTo('2027-02-10');
        await ok(end(org, SOLO));
      };
      it('is charged every month to the plan\'s last day, says when it is charged next, and can be taken off sooner', async () => {
        await ending();
        expect(await pack()).toMatchObject({ endsAt: '2027-12-31', canEndOn: '2027-02-28' });
        expect((await bill(org)).nextCharge).toMatchObject({ on: '2027-03-04', amountMinor: await priceOf(org, PACK) });
        await e.advanceTo('2028-02-10');
        expect(await packMonths(...months(1, 12), '2028-01', '2028-02')).toEqual(months(1, 12));
        expect((await bill(org)).lines).toEqual([]);
      });
      it('taken off by its owner, after the plan is ended or before: it isn\'t charged again', async () => {
        await ending();
        await ok(end(org, PACK));
        expect(await pack()).toMatchObject({ endsAt: '2027-02-28' });
        expect(await pack()).not.toHaveProperty('canEndOn');
        await e.advanceTo('2027-04-10');
        expect(await packMonths(...months(1, 4))).toEqual(months(1, 2));
        e = await make('2027-01-01'); owner = await e.seedPerson(); org = await e.seedOrg(owner.uid);
        await ok(pay(org, owner.uid, await account(owner.uid))); await ok(add(org, SOLO, { interval: 'year' })); await ok(add(org, PACK, { interval: 'month' })); await ok(end(org, PACK)); await ok(end(org, SOLO));
        await e.advanceTo('2027-04-10');
        expect(await packMonths(...months(1, 4))).toEqual(['2027-01']);
      });
      it('the plan kept after all: the pack goes on with it, and no month is charged twice', async () => {
        await ending();
        await e.advanceTo('2027-04-10');
        await ok(add(org, SOLO, { interval: 'year' }));
        expect(await pack()).not.toHaveProperty('endsAt');
        await e.advanceTo('2027-06-10');
        onlyOnce(await charges(org, ...months(1, 6)));
        expect(await packMonths(...months(1, 6))).toEqual(months(1, 6));
      });
      it('in its last month, before that is charged: it can still be taken off, and isn\'t charged then', async () => {
        await ending();
        await e.advanceTo('2027-12-02');
        expect(await pack()).toMatchObject({ endsAt: '2027-12-31', canEndOn: '2027-12-31' });
        await ok(end(org, PACK));
        expect(await pack()).not.toHaveProperty('canEndOn');
        await e.advanceTo('2027-12-20');
        expect(await packMonths('2027-11', '2027-12')).toEqual(['2027-11']);
      });
      it('left over from a plan that was replaced today by one without it: not charged again', async () => {
        await ok(pay(org, owner.uid, await account(owner.uid))); await ok(add(org, SOLO)); await ok(add(org, PACK));
        await e.advanceTo('2027-03-02');
        await ok(add(org, 'mtb3a.business'));
        expect(await pack()).toMatchObject({ endsAt: '2027-03-31' });
        await e.advanceTo('2027-04-10');
        expect(await packMonths('2027-02', '2027-03', '2027-04')).toEqual(['2027-02']);
      });
      it('taken off by its owner, kept by a later payer who is then called off: it ends the day its owner said, also when the plan was ended meanwhile', async () => {
        const a = await account(owner.uid), who = await e.seedPerson(), b = await account(who.uid);
        await ok(pay(org, owner.uid, a)); await ok(add(org, SOLO, { interval: 'year' })); await ok(add(org, PACK, { interval: 'month' }));
        await e.advanceTo('2027-02-10');
        await ok(end(org, PACK));
        const { request } = await ok(e.call('PUT', `${at(org)}/payer`, { uid: owner.uid, body: { email: who.email, lines: [{ line: PACK, interval: 'month' }] } }), 202);
        await ok(e.call('POST', `${at(org)}/payer/requests/${request.id}/approve`, { uid: who.uid, body: { accountId: b } }));
        await ok(end(org, SOLO));
        await ok(pay(org, owner.uid, a));
        expect(await pack()).toMatchObject({ endsAt: '2027-02-28' });
        await e.advanceTo('2027-05-10');
        expect(await packMonths(...months(1, 5))).toEqual(months(1, 2));
      });
      it('its plan had been ended, and another takes its place today: the pack ends with this month, never on and free to the old last day', async () => {
        await ok(pay(org, owner.uid, await account(owner.uid))); await ok(add(org, SOLO, { interval: 'year' })); await ok(add(org, PACK, { interval: 'month' }));
        await e.advanceTo('2027-02-10');
        await ok(end(org, SOLO));
        expect(await pack()).toMatchObject({ endsAt: '2027-12-31' });
        await e.advanceTo('2027-03-10');
        await ok(add(org, 'mtb3a.business'));
        expect(await pack()).toMatchObject({ endsAt: '2027-03-31' });
        await e.advanceTo('2027-06-10');
        expect(await pack()).toBeUndefined();
        expect(await packMonths(...months(1, 6))).toEqual(months(1, 3));
      });
      it('the same when the plan ends on the very day the pack does: that month isn\'t charged', async () => {
        const a = await account(owner.uid), who = await e.seedPerson(), b = await account(who.uid);
        await ok(pay(org, owner.uid, a)); await ok(add(org, SOLO)); await ok(add(org, PACK));
        await e.advanceTo('2027-02-01');
        await ok(end(org, PACK));
        const { request } = await ok(e.call('PUT', `${at(org)}/payer`, { uid: owner.uid, body: { email: who.email, lines: [{ line: PACK, interval: 'month' }] } }), 202);
        await ok(e.call('POST', `${at(org)}/payer/requests/${request.id}/approve`, { uid: who.uid, body: { accountId: b } }));
        await e.advanceTo('2027-02-02');
        await ok(end(org, SOLO));
        await e.advanceTo('2027-02-03');
        await ok(pay(org, owner.uid, a));
        expect(await pack()).toMatchObject({ endsAt: '2027-02-28' });
        await e.advanceTo('2027-03-10');
        expect(await packMonths(...months(1, 3))).toEqual(['2027-01']);
      });
      it('beside a given plan that ends within the month: it can end that day at the latest, never later', async () => {
        await ok(e.call('POST', `${at(org)}/gift`, { operator: true, body: { app: 'mtb3a', plan: 'solo', until: '2027-03-15', reason: 'pilot', by: 'basel' } }));
        await ok(pay(org, owner.uid, await account(owner.uid))); await ok(add(org, PACK));
        await e.advanceTo('2027-03-02');
        expect(await pack()).toMatchObject({ endsAt: '2027-03-15', canEndOn: '2027-03-15' });
      });
      it('a pack by the year whose plan ends before its renewal is charged: that month, never the year', async () => {
        await ok(pay(org, owner.uid, await account(owner.uid))); await ok(add(org, SOLO, { interval: 'year' })); await ok(add(org, PACK, { interval: 'year' }));
        await e.advanceTo('2028-01-02');
        await ok(end(org, SOLO));
        expect((await pack()).endsAt).toBe('2028-01-31');
        await e.advanceTo('2028-02-10');
        const rows = (await charges(org, '2028-01', '2028-02')).filter((c) => c.line === PACK), year = (await charges(org, '2027-01')).find((c) => c.line === PACK)!;
        expect(rows.map((c) => c.month)).toEqual(['2028-01']);
        expect(rows[0]!.amountMinor).toBeLessThan(year.amountMinor / 2);
      });
    });

    describe('what is paid by the year stays on when something else is refused (0.23.0, BAR-371)', () => {
      const PACK = 'mtb3a.pack_receipts', KEY = 'mtb3a.books_check', LIMIT = 'mtb3a.scans_per_month';
      const answer = (orgId: string) => ok(e.call('GET', `${at(orgId)}/entitlements`));
      const most = async (orgId: string): Promise<number> => (await answer(orgId)).items.find((i: any) => i.key === LIMIT).limits.max;
      /** The plan by the year and the pack by the month, bought on `day`. */
      const bought = async (day: string, yearly = true) => {
        if (day !== '2027-01-01') await e.advanceTo(day);
        const a = await account(owner.uid);
        await ok(pay(org, owner.uid, a)); await ok(add(org, SOLO, yearly ? { interval: 'year' } : {}));
        const plan = await most(org);
        await ok(add(org, PACK, { interval: 'month' }));
        const both = await most(org);
        expect(both).toBeGreaterThan(plan);
        return { a, plan, both };
      };
      it('bought 10 January, the pack refused on 4 February: it stops on the 6th, and the business stays open', async () => {
        const { a, plan, both } = await bought('2027-01-10');
        await e.setCard(a, 'declines');
        await e.advanceTo('2027-02-04');
        const b = await bill(org);
        expect(b).toMatchObject({ status: 'past_due', unpaid: { since: '2027-02-04', amountMinor: await priceOf(org, PACK) } });
        expect(b).not.toHaveProperty('readOnlyFrom');
        await e.advanceTo('2027-02-05');
        expect(await most(org)).toBe(both);
        await e.advanceTo('2027-02-06');
        const x = await answer(org);
        expect([x.states, await most(org), await on(org, KEY)]).toEqual([undefined, plan, true]);
        await e.advanceTo('2027-02-20');
        await e.setCard(a, 'pays');
        expect([await most(org), (await bill(org)).status]).toEqual([both, 'active']);
        const rows = await charges(org, '2027-01', '2027-02');
        onlyOnce(rows);
        expect(rows.filter((c) => c.line === PACK).map((c) => [c.month, c.status])).toEqual([['2027-01', 'paid'], ['2027-02', 'paid']]);
      });
      it('after one whole paid month it has 14 days; refused again before that, it stops at once', async () => {
        const { a, plan, both } = await bought('2027-01-01');
        await e.setCard(a, 'declines');
        await e.advanceTo('2027-02-17');
        expect(await most(org)).toBe(both);
        await e.advanceTo('2027-02-18');
        expect([await most(org), await on(org, KEY)]).toEqual([plan, true]);
        e = await make('2027-01-01'); owner = await e.seedPerson(); org = await e.seedOrg(owner.uid);
        const late = await bought('2027-01-10');
        await e.setCard(late.a, 'declines');
        await e.advanceTo('2027-02-04');
        await e.setCard(late.a, 'declines');
        expect([await most(org), await on(org, KEY)]).toEqual([late.plan, true]);
      });
      it('stopped for months: they aren\'t charged, and paying turns it on and charges this month\'s, once', async () => {
        const { a, plan, both } = await bought('2027-01-10');
        await e.setCard(a, 'declines');
        await e.advanceTo('2027-04-20');
        expect([await most(org), await on(org, KEY)]).toEqual([plan, true]);
        expect(await charges(org, '2027-03', '2027-04')).toEqual([]);
        await e.setCard(a, 'pays');
        expect([await most(org), (await bill(org)).status]).toEqual([both, 'active']);
        const rows = await charges(org, '2027-02', '2027-03', '2027-04');
        expect(rows.map((c) => [c.line, c.month, c.status])).toEqual([[PACK, '2027-02', 'paid'], [PACK, '2027-04', 'paid']]);
        await e.advanceTo('2027-05-10');
        expect((await charges(org, '2027-05')).map((c) => c.line)).toEqual([PACK]);
      });
      it('the plan renews while the pack is stopped; the plan refused then is its own bill, and turns everything off on its own day', async () => {
        const { a, plan } = await bought('2027-01-10');
        await e.setCard(a, 'declines');
        await e.advanceTo('2028-01-03');
        expect([await most(org), await on(org, KEY)]).toEqual([plan, true]);
        await e.advanceTo('2028-01-04');
        expect(await bill(org)).toMatchObject({ readOnlyFrom: '2028-01-18', unpaid: { since: '2027-02-04' } });
        expect((await charges(org, '2028-01')).map((c) => c.line)).toEqual([SOLO]);
        const pack = (await charges(org, '2027-02'))[0]!.invoiceId as string, year = (await charges(org, '2028-01'))[0]!.invoiceId as string;
        await e.setCard(a, { pays: [pack] });
        expect((await bill(org)).readOnlyFrom).toBe('2028-01-18');
        await e.advanceTo('2028-01-18');
        expect(await on(org, KEY)).toBe(false);
        expect((await answer(org)).states).toMatchObject([{ app: 'mtb3a', state: 'unpaid', since: '2028-01-18' }]);
        await e.setCard(a, { pays: [year] });
        expect(await on(org, KEY)).toBe(true);
      });
      it('the plan and its pack are refused on two bills, and the plan is paid: it is on again, and only the pack stays off', async () => {
        const { a, plan, both } = await bought('2027-01-10');
        await e.setCard(a, 'declines');
        await e.advanceTo('2028-01-05');
        const first = (await charges(org, '2027-02'))[0]!.invoiceId as string, year = (await charges(org, '2028-01'))[0]!.invoiceId as string;
        await e.setCard(a, { pays: [first] });
        const again = (await charges(org, '2028-01')).find((c) => c.line === PACK)!.invoiceId as string;
        expect(again).not.toBe(year);
        await e.advanceTo('2028-01-19');
        expect(await on(org, KEY)).toBe(false);
        await e.setCard(a, { pays: [year] });
        expect([await on(org, KEY), await most(org), (await answer(org)).states]).toEqual([true, plan, undefined]);
        expect(await bill(org)).toMatchObject({ status: 'past_due' });
        await e.setCard(a, 'pays');
        expect([await most(org), (await bill(org)).status]).toEqual([both, 'active']);
      });
      it('a plan by the month is on the same bill as its pack: the whole business, as before', async () => {
        const { a } = await bought('2027-01-10', false);
        await e.setCard(a, 'declines');
        await e.advanceTo('2027-02-04');
        expect((await bill(org)).readOnlyFrom).toBe('2027-02-06');
        await e.advanceTo('2027-02-06');
        expect(await on(org, KEY)).toBe(false);
      });
      const line = async (orgId: string, id: string): Promise<any> => (await bill(orgId)).lines.find((l: any) => l.line === id);
      it('another app\'s monthly plan on the same bill: the pack stops and that app is off, and the app paid by the year stays on', async () => {
        const { a, plan, both } = await bought('2027-01-01');
        await ok(add(org, BASIC));
        await e.setCard(a, 'declines');
        await e.advanceTo('2027-02-04');
        expect((await bill(org)).readOnlyFrom).toBe('2027-02-18');
        expect([(await line(org, PACK)).offFrom, (await line(org, BASIC)).offFrom, await line(org, SOLO)]).toEqual(['2027-02-18', '2027-02-18', expect.not.objectContaining({ offFrom: expect.anything() })]);
        await e.advanceTo('2027-02-17');
        expect([await most(org), await on(org, 'docs.signatures')]).toEqual([both, true]);
        await e.advanceTo('2027-02-18');
        expect([await most(org), await on(org, 'docs.signatures'), await on(org, KEY)]).toEqual([plan, false, true]);
        expect((await answer(org)).states).toEqual([{ app: 'makhzan', state: 'unpaid', since: '2027-02-18', lines: [BASIC] }]);
        // Neither is charged while it is off.
        await e.advanceTo('2027-04-20');
        expect(await charges(org, '2027-03', '2027-04')).toEqual([]);
        await e.setCard(a, 'pays');
        expect([await most(org), await on(org, 'docs.signatures'), (await bill(org)).status, (await answer(org)).states]).toEqual([both, true, 'active', undefined]);
        const rows = await charges(org, '2027-02', '2027-03', '2027-04');
        onlyOnce(rows);
        expect(rows.map((c) => `${c.line} ${c.month}`).sort()).toEqual([`${BASIC} 2027-02`, `${BASIC} 2027-04`, `${PACK} 2027-02`, `${PACK} 2027-04`].sort());
      });
      it('the app paid by the year renews while another app is off, and its refused renewal turns it off on its own day', async () => {
        const a = await account(owner.uid);
        await ok(pay(org, owner.uid, a)); await ok(add(org, SOLO, { interval: 'year' })); await ok(add(org, BASIC));
        await e.setCard(a, 'declines');
        await e.advanceTo('2028-01-03');
        expect([await on(org, KEY), await on(org, 'docs.signatures')]).toEqual([true, false]);
        await e.advanceTo('2028-01-04');
        expect((await charges(org, '2028-01')).map((c) => [c.line, c.status])).toEqual([[SOLO, 'open']]);
        expect([(await line(org, SOLO)).offFrom, (await line(org, BASIC)).offFrom, (await bill(org)).readOnlyFrom]).toEqual(['2028-01-18', '2027-02-18', '2027-02-18']);
        await e.advanceTo('2028-01-17');
        expect(await on(org, KEY)).toBe(true);
        await e.advanceTo('2028-01-18');
        expect(await on(org, KEY)).toBe(false);
        expect((await answer(org)).states.map((x: any) => [x.app, x.since])).toEqual([['makhzan', '2027-02-18'], ['mtb3a', '2028-01-18']]);
        // Each comes back with its own bill.
        const old = (await charges(org, '2027-02'))[0]!.invoiceId as string, year = (await charges(org, '2028-01'))[0]!.invoiceId as string;
        await e.setCard(a, { pays: [year] });
        expect([await on(org, KEY), await on(org, 'docs.signatures')]).toEqual([true, false]);
        await e.setCard(a, { pays: [old] });
        expect([await on(org, KEY), await on(org, 'docs.signatures')]).toEqual([true, true]);
        onlyOnce(await charges(org, '2028-01'));
      });
      it('an app paid by the month is off with the others, as before', async () => {
        const a = await account(owner.uid);
        await ok(pay(org, owner.uid, a)); await ok(add(org, SOLO)); await ok(add(org, BASIC));
        await e.setCard(a, 'declines');
        await e.advanceTo('2027-02-18');
        expect([await on(org, KEY), await on(org, 'docs.signatures')]).toEqual([false, false]);
      });
      it('a Malafat add-on beside a plan paid by the year stops alone, and is charged for the days left when it is paid', async () => {
        const ADDON = 'malafat.annex_generator', ADDS = 'legal.annex_generator', CASES = 'legal.case_management';
        const a = await account(owner.uid);
        await ok(pay(org, owner.uid, a)); await ok(add(org, PROFESSIONAL, { interval: 'year' }));
        await e.advanceTo('2027-01-15');
        await ok(add(org, ADDON, { interval: 'month' }));
        await e.advanceTo('2027-03-01');
        await e.setCard(a, 'declines');
        await e.advanceTo('2027-03-04');
        expect((await bill(org))).not.toHaveProperty('readOnlyFrom');
        expect((await line(org, ADDON)).offFrom).toBe('2027-03-18');
        await e.advanceTo('2027-03-17');
        expect([await on(org, ADDS), await on(org, CASES)]).toEqual([true, true]);
        await e.advanceTo('2027-03-18');
        expect([await on(org, ADDS), await on(org, CASES), (await answer(org)).states]).toEqual([false, true, undefined]);
        await e.advanceTo('2027-05-20');
        expect((await charges(org, '2027-04', '2027-05')).filter((c) => c.line === ADDON)).toEqual([]);
        await e.setCard(a, 'pays');
        expect([await on(org, ADDS), (await bill(org)).status]).toEqual([true, 'active']);
        const rows = (await charges(org, '2027-03', '2027-04', '2027-05')).filter((c) => c.line === ADDON), full = await priceOf(org, ADDON);
        expect(rows.map((c) => [c.month, c.status, c.amountMinor])).toEqual([['2027-03', 'paid', full], ['2027-05', 'paid', Math.round((full * 12) / 31)]]);
      });
      it('a stopped add-on is ended, paid and added again the same day: it is charged from that day, as a new one', async () => {
        const ADDON = 'malafat.annex_generator', ADDS = 'legal.annex_generator';
        const a = await account(owner.uid);
        await ok(pay(org, owner.uid, a)); await ok(add(org, PROFESSIONAL, { interval: 'year' }));
        await e.advanceTo('2027-01-15');
        await ok(add(org, ADDON, { interval: 'month' }));
        await e.advanceTo('2027-03-01');
        await e.setCard(a, 'declines');
        await e.advanceTo('2027-05-20');
        await ok(end(org, ADDON));
        // Not while what it was refused for is still unpaid.
        await refused(add(org, ADDON, { interval: 'month' }), 409, 'PAYMENT_FAILED');
        await e.setCard(a, 'pays');
        expect(await on(org, ADDS)).toBe(false);
        await ok(add(org, ADDON, { interval: 'month' }));
        expect(await on(org, ADDS)).toBe(true);
        const rows = (await charges(org, '2027-03', '2027-04', '2027-05')).filter((c) => c.line === ADDON), full = await priceOf(org, ADDON);
        expect(rows.map((c) => [c.month, c.status, c.amountMinor])).toEqual([['2027-03', 'paid', full], ['2027-05', 'paid', Math.round((full * 12) / 31)]]);
        await e.advanceTo('2027-06-10');
        expect((await charges(org, '2027-06')).filter((c) => c.line === ADDON)).toHaveLength(1);
      });
      it.each([['a pack', SOLO, PACK, KEY], ['an add-on', PROFESSIONAL, 'malafat.annex_generator', 'legal.case_management']])('%s is ended while it is stopped and paid, and a new payer takes it from the 1st that same day: nothing until then', async (_, plan, extra, base) => {
        const a = await account(owner.uid), who = await e.seedPerson(), b = await account(who.uid);
        await ok(pay(org, owner.uid, a)); await ok(add(org, plan, { interval: 'year' }));
        await e.advanceTo('2027-01-15');
        await ok(add(org, extra, { interval: 'month' }));
        await e.advanceTo('2027-03-01');
        await e.setCard(a, 'declines');
        await e.advanceTo('2027-05-20');
        await ok(end(org, extra));
        await e.setCard(a, 'pays');
        const { request } = await ok(e.call('PUT', `${at(org)}/payer`, { uid: owner.uid, body: { email: who.email, lines: [{ line: extra, interval: 'month' }] } }), 202);
        await ok(e.call('POST', `${at(org)}/payer/requests/${request.id}/approve`, { uid: who.uid, body: { accountId: b } }));
        const sources = async () => JSON.stringify((await answer(org)).items).includes(`"${extra}"`);
        expect([await sources(), await on(org, base)]).toEqual([false, true]);
        await e.advanceTo('2027-06-04');
        expect([await sources(), await on(org, base)]).toEqual([true, true]);
        const rows = (await charges(org, '2027-03', '2027-04', '2027-05', '2027-06')).filter((c) => c.line === extra);
        expect(rows.map((c) => [c.month, c.accountId, c.status])).toEqual([['2027-03', a, 'paid'], ['2027-06', b, 'paid']]);
      });
      it.each([['a pack', SOLO, PACK], ['an add-on', PROFESSIONAL, 'malafat.annex_generator']])('%s whose month was paid after it stopped, taken by a later payer who is then called off: bought again that month, it isn\'t charged twice', async (_, plan, extra) => {
        const a = await account(owner.uid), who = await e.seedPerson(), b = await account(who.uid);
        // No whole month is paid for yet by 4 February, so it stops on the 6th.
        await e.advanceTo('2027-01-10');
        await ok(pay(org, owner.uid, a)); await ok(add(org, plan, { interval: 'year' }));
        await e.advanceTo('2027-01-15');
        await ok(add(org, extra, { interval: 'month' }));
        // An add-on's trial ends with its plan's, on 23 January: that charge is paid.
        await e.advanceTo('2027-02-01');
        await e.setCard(a, 'declines');
        await e.advanceTo('2027-02-10');
        expect((await line(org, extra)).offFrom).toBe('2027-02-06');
        await ok(end(org, extra));
        await e.setCard(a, 'pays');
        const { request } = await ok(e.call('PUT', `${at(org)}/payer`, { uid: owner.uid, body: { email: who.email, lines: [{ line: extra, interval: 'month' }] } }), 202);
        await ok(e.call('POST', `${at(org)}/payer/requests/${request.id}/approve`, { uid: who.uid, body: { accountId: b } }));
        await e.advanceTo('2027-02-12');
        await ok(pay(org, owner.uid, a));
        await ok(add(org, extra, { interval: 'month' }));
        expect(JSON.stringify((await answer(org)).items)).toContain(`"${extra}"`);
        await e.advanceTo('2027-03-10');
        expect((await charges(org, '2027-02', '2027-03')).filter((c) => c.line === extra).map((c) => [c.month, c.accountId, c.status])).toEqual([['2027-02', a, 'paid'], ['2027-03', a, 'paid']]);
      });
      it('an add-on whose trial\'s own charge fails, taken by a later payer who is then called off and bought again that month: nobody is charged twice', async () => {
        const extra = 'malafat.annex_generator', a = await account(owner.uid), who = await e.seedPerson(), b = await account(who.uid);
        await e.advanceTo('2027-01-10');
        await ok(pay(org, owner.uid, a)); await ok(add(org, PROFESSIONAL, { interval: 'year' }));
        await e.advanceTo('2027-01-15');
        await ok(add(org, extra, { interval: 'month' }));
        await e.setCard(a, 'declines');
        // The trial ends on 23 January: both are refused on the 24th, and off from the 26th.
        await e.advanceTo('2027-02-10');
        expect((await line(org, extra)).offFrom).toBe('2027-01-26');
        await ok(end(org, extra));
        await e.setCard(a, 'pays');
        const { request } = await ok(e.call('PUT', `${at(org)}/payer`, { uid: owner.uid, body: { email: who.email, lines: [{ line: extra, interval: 'month' }] } }), 202);
        await ok(e.call('POST', `${at(org)}/payer/requests/${request.id}/approve`, { uid: who.uid, body: { accountId: b } }));
        await e.advanceTo('2027-02-12');
        await ok(pay(org, owner.uid, a));
        await ok(add(org, extra, { interval: 'month' }));
        await e.advanceTo('2027-03-10');
        const rows = (await charges(org, '2027-01', '2027-02', '2027-03')).filter((c) => c.status !== 'void');
        onlyOnce(rows);
        const mine = rows.filter((c) => c.line === extra);
        expect(mine.map((c) => c.month)).toEqual([...new Set(mine.map((c) => c.month))]);
        expect(mine.every((c) => c.accountId === a && c.status === 'paid')).toBe(true);
        expect(mine.map((c) => c.month)).toEqual(expect.arrayContaining(['2027-01', '2027-03']));
        expect(rows.filter((c) => c.line === PROFESSIONAL).map((c) => [c.month, c.accountId, c.status])).toEqual([['2027-01', a, 'paid']]);
      });
      it('the other app\'s bill is paid first: an app that went off later keeps its own day, and its count of that month is charged', async () => {
        const USERS = 'malafat.extra_users_professional', a = await account(owner.uid);
        await ok(pay(org, owner.uid, a)); await ok(add(org, PROFESSIONAL, { interval: 'year' })); await ok(add(org, BASIC));
        await e.advanceTo('2027-02-01');
        await e.setCard(a, 'declines');
        await e.advanceTo('2028-01-20');
        expect((await answer(org)).states).toMatchObject([{ app: 'makhzan', since: '2027-02-18' }, { app: 'malafat', since: '2028-01-18' }]);
        const other = (await charges(org, '2027-02')).find((c) => c.line === BASIC)!.invoiceId as string;
        await e.setCard(a, { pays: [other] });
        expect((await answer(org)).states.find((x: any) => x.app === 'malafat')).toMatchObject({ state: 'unpaid', since: '2028-01-18' });
        await e.advanceTo('2028-02-04');
        expect((await ok(e.call('PUT', `${at(org)}/lines/${USERS}/quantity/2028-01`, { body: { quantity: 20, digest: 'x' } }))).charged).toBe(true);
      });
      it('a plan paid by the year and nobody left to pay its pack: only the pack stops', async () => {
        const { plan, both } = await bought('2027-01-01');
        await e.advanceTo('2027-01-10');
        await ok(e.call('DELETE', `${at(org)}/payer`, { uid: owner.uid }));
        await e.advanceTo('2027-03-04');
        expect((await charges(org, '2027-03')).map((c) => [c.line, c.status])).toEqual([[PACK, 'open']]);
        const b = await bill(org);
        expect(b).not.toHaveProperty('readOnlyFrom');
        expect((await line(org, PACK)).offFrom).toBe('2027-03-18');
        await e.advanceTo('2027-03-17');
        expect(await most(org)).toBe(both);
        await e.advanceTo('2027-03-18');
        expect([await most(org), await on(org, KEY), (await answer(org)).states]).toEqual([plan, true, undefined]);
        // A new payer pays what is open, and it is on again.
        await ok(pay(org, owner.uid, await account(owner.uid)));
        expect([await most(org), (await bill(org)).status]).toEqual([both, 'active']);
        onlyOnce(await charges(org, '2027-03'));
      });
      it('nobody pays the plan\'s next year either: it is off on its own day, not on the pack\'s', async () => {
        const { plan } = await bought('2027-01-01');
        await e.advanceTo('2027-01-10');
        await ok(e.call('DELETE', `${at(org)}/payer`, { uid: owner.uid }));
        await e.advanceTo('2028-01-04');
        expect([await most(org), await on(org, KEY), (await bill(org)).readOnlyFrom]).toEqual([plan, true, '2028-01-18']);
        await e.advanceTo('2028-01-18');
        expect(await on(org, KEY)).toBe(false);
      });
      it('a stopped pack ends the day its owner ends it: what was refused is paid, and it doesn\'t come back', async () => {
        const { a, plan } = await bought('2027-01-10');
        await e.setCard(a, 'declines');
        await e.advanceTo('2027-03-05');
        expect((await line(org, PACK)).canEndOn).toBe('2027-03-05');
        const ended = await ok(end(org, PACK));
        expect(ended.lines.find((l: any) => l.line === PACK).endsAt).toBe('2027-03-05');
        await e.setCard(a, 'pays');
        expect([await most(org), (await bill(org)).status]).toEqual([plan, 'active']);
        await e.advanceTo('2027-03-06');
        expect([await most(org), await on(org, KEY), (await bill(org)).lines.map((l: any) => l.line)]).toEqual([plan, true, [SOLO]]);
        expect((await charges(org, '2027-02', '2027-03')).map((c) => [c.line, c.month, c.status])).toEqual([[PACK, '2027-02', 'paid']]);
        // Bought again, it is charged as a new one.
        await ok(add(org, PACK, { interval: 'month' }));
        expect((await charges(org, '2027-03')).map((c) => [c.line, c.status])).toEqual([[PACK, 'paid']]);
      });
      it('ended by its owner before it stops: it keeps its last day, as any pack', async () => {
        const { a, both } = await bought('2027-01-01');
        await e.setCard(a, 'declines');
        await e.advanceTo('2027-02-10');
        const ended = await ok(end(org, PACK));
        expect(ended.lines.find((l: any) => l.line === PACK).endsAt).toBe('2027-02-28');
        expect(await most(org)).toBe(both);
        await e.advanceTo('2027-03-10');
        expect([await on(org, KEY), await charges(org, '2027-03')]).toEqual([true, []]);
      });
    });

    describe('why an app is off (BAR-348)', () => {
      const states = async (orgId: string): Promise<any[] | undefined> => (await ok(e.call('GET', `${at(orgId)}/entitlements`))).states;
      it('puts every paid app on a bill in one state on the same day, and takes them all out with one payment', async () => {
        const a = await account(owner.uid);
        await ok(pay(org, owner.uid, a));
        for (const line of [SOLO, STARTER, BASIC, EMPLOYEES]) await ok(add(org, line));
        await e.advanceTo('2027-03-10');
        expect(await states(org)).toBeUndefined();
        await e.setCard(a, 'declines');
        await e.advanceTo('2027-04-04');
        expect(await states(org)).toBeUndefined();
        const { readOnlyFrom } = await bill(org);
        await e.advanceTo(readOnlyFrom);
        const unpaid = await states(org);
        expect(unpaid!.map((x) => [x.app, x.state, x.since])).toEqual([['makhzan', 'unpaid', readOnlyFrom], ['malafat', 'unpaid', readOnlyFrom], ['mtb3a', 'unpaid', readOnlyFrom], ['mthool', 'unpaid', readOnlyFrom]]);
        expect(unpaid!.find((x) => x.app === 'makhzan').lines).toEqual([BASIC]);
        await e.setCard(a, 'pays');
        expect(await states(org)).toBeUndefined();
      });
      it('says an app ended, with its last day, apart from one never bought', async () => {
        await ok(pay(org, owner.uid, await account(owner.uid)));
        await ok(add(org, SOLO));
        await ok(end(org, SOLO));
        await e.advanceTo('2027-03-10');
        expect(await states(org)).toMatchObject([{ app: 'mtb3a', state: 'ended', lastDay: '2027-01-31', since: '2027-02-01', lines: [SOLO] }]);
      });
      it('says nothing for a paid app of an organization nobody can charge, and for one never bought', async () => {
        expect(await states(org)).toBeUndefined();
      });
    });

    describe('an amount carried from bills too small to charge (0.17.0, MUT-2827)', () => {
      const carried = async (minor = 39): Promise<string> => {
        const a = await account(owner.uid);
        await e.carry!(a, minor);
        return a;
      };
      it('shows it beside a price, not inside it, on the first charge above zero', async ({ skip }) => {
        if (!e.carry) return skip();
        const a = await carried();
        await ok(pay(org, owner.uid, a));
        const p = await ok(e.call('POST', `${at(org)}/lines/${SOLO}/preview`, { uid: owner.uid, body: {} }));
        expect(p.carriedMinor).toBe(39);
        expect(p.totalMinor).toBe(p.amountMinor + p.taxMinor);
        const clean = await account(owner.uid);
        const org2 = await e.seedOrg(owner.uid);
        await ok(pay(org2, owner.uid, clean));
        expect((await ok(e.call('POST', `${at(org2)}/lines/${SOLO}/preview`, { uid: owner.uid, body: {} }))).carriedMinor).toBeUndefined();
      });
      it('charges nothing and says PRICE_CHANGED when the account owes more than the buyer was shown', async ({ skip }) => {
        if (!e.carry) return skip();
        const a = await carried();
        await ok(pay(org, owner.uid, a));
        await refused(add(org, SOLO, { carriedMinor: 0 }), 409, 'PRICE_CHANGED');
        expect((await bill(org)).lines).toEqual([]);
        expect(await charges(org, '2027-01')).toEqual([]);
        await ok(add(org, SOLO, { carriedMinor: 39 }));
        expect((await bill(org)).lines).toHaveLength(1);
      });
      it('is not checked when the buyer sends nothing, and a payer change and an approval check it too', async ({ skip }) => {
        if (!e.carry) return skip();
        const a = await carried();
        const other = await account(owner.uid);
        await ok(pay(org, owner.uid, other));
        await ok(add(org, SOLO));
        await refused(e.call('PUT', `${at(org)}/payer`, { uid: owner.uid, body: { accountId: a, carriedMinor: 0 } }), 409, 'PRICE_CHANGED');
        await ok(e.call('PUT', `${at(org)}/payer`, { uid: owner.uid, body: { accountId: a, carriedMinor: 39 } }));
      });
      it('is on the next charge, left out when nothing is owed, and is the first bill\'s alone on the invoice', async ({ skip }) => {
        if (!e.carry) return skip();
        const a = await account(owner.uid);
        await ok(pay(org, owner.uid, a));
        await ok(add(org, SOLO));
        expect((await bill(org)).nextCharge.carriedMinor).toBeUndefined();
        await e.carry(a, 39);
        const next = (await bill(org)).nextCharge;
        expect(next.carriedMinor).toBe(39);
        expect(next.totalMinor).toBe(next.amountMinor + next.taxMinor);
        await e.advanceTo('2027-02-04');
        const [doc] = (await ok(e.call('GET', `/engine/v1/accounts/${a}/invoices`, { uid: owner.uid }))).items.filter((i: any) => i.issuedOn === '2027-02-04');
        expect(doc.carriedMinor).toBe(39);
        expect(doc.totalMinor).toBe(doc.amountMinor + doc.taxMinor);
      });
    });

    describe('what is on', () => {
      it('answers for an organization it has never heard of: nothing is on', async () => {
        expect(await ok(e.call('GET', `${at('00000000-0000-4000-8000-000000000000')}/entitlements`))).toMatchObject({ items: [] });
      });

      it('raises the version and sends one event for each change', async () => {
        await ok(pay(org, owner.uid, await account(owner.uid)));
        const before = await ok(e.call('GET', `${at(org)}/entitlements`));
        await ok(add(org, SOLO));
        const after = await ok(e.call('GET', `${at(org)}/entitlements`));
        expect(after.version).toBeGreaterThan(before.version);
        const sent = (await e.events()).filter((x) => x.orgId === org);
        expect(sent).toHaveLength(1);
        expect(sent[0]).toMatchObject({ type: 'entitlements.changed', version: after.version });
      });
    });

    describe('the operator\'s list of who pays today', () => {
      it('has every organization with a covered app or a line once, and opens with the operator\'s key only', async () => {
        const [covered, quiet] = [await e.seedOrg(owner.uid), await e.seedOrg(owner.uid)];
        await e.cover(covered, 'mtb3a', 'business');
        const a = await account(owner.uid);
        await ok(pay(org, owner.uid, a));
        await ok(add(org, EMPLOYEES));
        const all: any[] = [];
        for (let cursor: string | undefined, i = 0; i === 0 || cursor; i++) {
          expect(i).toBeLessThan(1000);
          const page: any = await ok(e.call('GET', `/engine/v1/orgs${cursor ? `?cursor=${encodeURIComponent(cursor)}` : ''}`, { operator: true }));
          all.push(...page.items);
          cursor = page.nextCursor;
        }
        const of = (id: string) => all.filter((o) => o.orgId === id);
        expect(of(covered)).toMatchObject([{ lines: [], covers: [{ app: 'mtb3a', plan: 'business', planRef: expect.any(String), paidThrough: expect.stringMatching(/^\d{4}-\d\d-\d\d$/), renews: true }], trialsUsed: ['mtb3a'] }]);
        expect(of(org)).toMatchObject([{ payerAccountId: a, covers: [], lines: [{ line: EMPLOYEES }] }]);
        expect(of(quiet)).toEqual([]);
        expect(JSON.stringify(all)).not.toContain('"Account"');
        expect((await e.call('GET', '/engine/v1/orgs')).status).toBe(401);
        expect((await e.call('GET', `${at(org)}/subscription`, { operator: true })).status).toBe(401);
      });
    });

    /** Port 0.17.0 (BAR-350): an operator gives an organization a plan, or records that its trial is used. */
    describe('a plan given to an organization, and a trial already used', () => {
      const give = (orgId: string, body: object = {}, key?: string) => e.call('POST', `${at(orgId)}/gift`, { operator: true, body: { app: 'mtb3a', plan: 'solo', reason: 'pilot', by: 'basel', ...body }, ...(key ? { key } : {}) });
      const used = (orgId: string) => e.call('POST', `${at(orgId)}/trials`, { operator: true, body: { app: 'malafat' } });
      const sources = async (orgId: string) => (await ok(e.call('GET', `${at(orgId)}/entitlements`))).items.filter((i: any) => i.on).flatMap((i: any) => i.sources);
      it('turns on what a bought plan does, says which plan, is never charged, and gives no second trial', async () => {
        expect(await ok(give(org, { until: '2027-03-15' }))).toEqual({ orgId: org, app: 'mtb3a', plan: 'solo', until: '2027-03-15', reason: 'pilot', by: 'basel' });
        const src = await sources(org);
        expect(src.length).toBeGreaterThan(0);
        expect(src.every((x: any) => x.type === 'grant' && x.plan === 'solo')).toBe(true);
        expect(await ok(give(org, { until: '2027-03-15' }))).toMatchObject({ plan: 'solo' });
        await refused(give(org, { until: '2027-04-15' }), 409, 'ALREADY_GIVEN');
        await refused(give(org, { plan: 'business', until: '2027-03-15' }), 409, 'ALREADY_GIVEN');
        expect(await ok(give(org, { until: '2027-03-15', reason: 'another', by: 'other' }))).toMatchObject({ reason: 'pilot', by: 'basel' });
        await e.advanceTo('2027-03-10');
        expect(await charges(org, '2027-01', '2027-02', '2027-03')).toEqual([]);
      });
      it('refuses a plan nobody sells and a last day that has passed', async () => {
        await refused(give(org, { plan: 'nope' }), 404, 'LINE_UNKNOWN');
        await refused(give(org, { until: '2026-12-01' }), 400, 'VALIDATION_FAILED');
        await refused(e.call('POST', `${at(org)}/gift`, { body: { app: 'mtb3a', plan: 'solo', reason: 'x', by: 'y' } }), 401, 'UNAUTHENTICATED');
      });
      it('records a used trial: the firm buys with no second 14 days; one that never had one still gets it', async () => {
        const fresh = await e.seedOrg(owner.uid);
        await ok(used(org)); await ok(used(org));
        await ok(pay(org, owner.uid, await account(owner.uid)));
        await ok(pay(fresh, owner.uid, await account(owner.uid)));
        await ok(add(org, STARTER)); await ok(add(fresh, STARTER));
        const [gone, first] = [(await bill(org)).lines[0], (await bill(fresh)).lines[0]];
        expect(gone.trialEndsOn).toBeUndefined();
        expect(first.trialEndsOn).toBe('2027-01-14');
        await refused(e.call('POST', `${at(org)}/trials`, { operator: true, body: { app: 'nope' } }), 404, 'LINE_UNKNOWN');
      });
      it('a trial that still runs elsewhere: a plan and add-ons bought by its last day are free through it, and charged the day after (MAL-1943)', async () => {
        const [early, late] = [org, await e.seedOrg(owner.uid)], a = await account(owner.uid), HR = 'malafat.hr_compliance';
        const until = (orgId: string, endsOn: string) => e.call('POST', `${at(orgId)}/trials`, { operator: true, body: { app: 'malafat', endsOn } });
        for (const b of [early, late]) { await ok(pay(b, owner.uid, a)); await ok(until(b, '2027-02-10')); expect(await ok(until(b, '2027-02-20'))).toEqual({ orgId: b, app: 'malafat' }); }
        await e.advanceTo('2027-02-12');
        await ok(add(early, STARTER)); await ok(add(early, HR));
        expect((await bill(early)).lines.filter((l: any) => l.kind === 'flat').map((l: any) => l.trialEndsOn)).toEqual(['2027-02-20', '2027-02-20']);
        await e.advanceTo('2027-02-20');
        expect(await charges(early, '2027-02')).toEqual([]);
        await e.advanceTo('2027-02-21');
        expect((await charges(early, '2027-02')).map((c) => c.line).sort()).toEqual([HR, STARTER].sort());
        await ok(add(late, STARTER));
        expect((await bill(late)).lines[0].trialEndsOn).toBeUndefined();
        expect((await charges(late, '2027-02')).map((c) => c.line)).toEqual([STARTER]);
        await refused(until(late, '2027-01-31'), 400, 'VALIDATION_FAILED');
        await refused(until(late, '2127-02-20'), 400, 'VALIDATION_FAILED');
      });

      /** Port 0.18.0. */
      describe('and what can be done with it', () => {
        const UNTIL = '2027-03-15', FROM = '2027-03-16';
        const firm = { app: 'malafat', plan: 'professional' };
        const moveEnd = (until: string, orgId = org, app = 'malafat') => e.call('PUT', `${at(orgId)}/gift/${app}`, { operator: true, body: { until, reason: 'notice', by: 'basel' } });
        const answer = async (orgId: string) => Object.fromEntries((await ok(e.call('GET', `${at(orgId)}/entitlements`))).items.filter((i: any) => i.on).map((i: any) => [i.key, i.limits]));
        const next = async () => (await bill(org)).covered.find((c: any) => c.app === 'malafat')?.next;
        const payer = async () => { const a = await account(owner.uid); await ok(pay(org, owner.uid, a)); return a; };

        it('turns on every key and limit the bought one does, beside another app\'s plan too', async () => {
          const buyer = await e.seedOrg(owner.uid);
          await payer(); await ok(pay(buyer, owner.uid, await account(owner.uid)));
          await ok(give(org, firm)); await ok(add(buyer, PROFESSIONAL));
          expect(await answer(org)).toEqual(await answer(buyer));
          await ok(add(org, BASIC)); await ok(add(buyer, BASIC));
          expect(await answer(org)).toEqual(await answer(buyer));
        });
        it('has add-ons with it, one off sale too, and none that isn\'t the plan\'s', async () => {
          const addOns = ['malafat.client_portal', 'malafat.hr_compliance'];
          expect(await ok(give(org, { ...firm, until: UNTIL, addOns }))).toMatchObject({ addOns });
          expect(await ok(give(org, { ...firm, until: UNTIL, addOns: [...addOns].reverse() }))).toMatchObject({ addOns });
          expect(Object.keys(await answer(org))).toEqual(expect.arrayContaining(['legal.client_portal', 'legal.hr_compliance', 'legal.custom_domain']));
          await refused(give(org, { ...firm, until: UNTIL }), 409, 'ALREADY_GIVEN');
          await e.advanceTo(FROM);
          expect(await answer(org)).toEqual({});
          const other = await e.seedOrg(owner.uid);
          for (const line of ['makhzan.basic', STARTER, 'malafat.extra_users_professional', 'malafat.nope']) await refused(give(other, { ...firm, addOns: [line] }), 404, 'LINE_UNKNOWN');
        });
        it('gets a last day later, which can be moved, and runs out on it', async () => {
          await ok(give(org, firm));
          expect(await ok(moveEnd(UNTIL))).toEqual({ orgId: org, ...firm, until: UNTIL, reason: 'notice', by: 'basel' });
          expect(await ok(moveEnd('2027-02-10'))).toMatchObject({ until: '2027-02-10' });
          await e.advanceTo('2027-02-10');
          expect(await answer(org)).toHaveProperty(['legal.case_management']);
          await e.advanceTo('2027-02-11');
          expect(await answer(org)).toEqual({});
          // A list run again never turns it back on; the operator can.
          await refused(give(org, firm), 409, 'ALREADY_GIVEN');
          await ok(moveEnd(UNTIL));
          expect(await answer(org)).toHaveProperty(['legal.case_management']);
          await refused(moveEnd('2027-02-10'), 400, 'VALIDATION_FAILED');
          await refused(moveEnd(UNTIL, org, 'mtb3a'), 404, 'GRANT_NOT_FOUND');
          expect((await e.call('PUT', `${at(org)}/gift/malafat`, { uid: owner.uid, body: { until: UNTIL, reason: 'x', by: 'y' } })).status).toBe(401);
        });
        it('is refused to an organization that has a plan of its own', async () => {
          await payer(); await ok(add(org, PROFESSIONAL));
          await refused(give(org, firm), 409, 'HAS_PAID_PLAN');
          await ok(give(org, { until: UNTIL }));
        });
        it('with no end, a plan can\'t be bought beside it', async () => {
          await payer(); await ok(give(org, firm));
          await refused(add(org, PROFESSIONAL), 409, 'LINE_COVERED');
        });
        it('a plan bought while it runs starts the day after, charged then and for nothing before', async () => {
          await ok(give(org, { ...firm, until: UNTIL }));
          await refused(add(org, PROFESSIONAL), 409, 'NO_PAYER');
          const a = await payer();
          const p = await ok(e.call('POST', `${at(org)}/lines/${PROFESSIONAL}/preview`, { uid: owner.uid, body: {} }));
          expect(p.chargedOn).toBe(FROM);
          const s = await ok(add(org, PROFESSIONAL));
          expect(s.lines).toEqual([]);
          expect(await next()).toMatchObject({ line: PROFESSIONAL, from: FROM, payer: { accountId: a } });
          expect(await next()).not.toHaveProperty('interval');
          await ok(add(org, PROFESSIONAL));
          await e.advanceTo(UNTIL);
          expect(await charges(org, '2027-01', '2027-02', '2027-03')).toEqual([]);
          await e.advanceTo(FROM);
          expect(await charges(org, '2027-03')).toMatchObject([{ line: PROFESSIONAL, status: 'paid', amountMinor: p.amountMinor }]);
          const after = await bill(org);
          expect(after.covered).toEqual([]);
          expect(after.lines.map((l: any) => [l.line, l.since, l.trialEndsOn])).toEqual([[PROFESSIONAL, FROM, undefined], ['malafat.extra_users_professional', FROM, undefined]]);
          await refused(moveEnd('2027-04-30'), 409, 'HAS_PAID_PLAN');
        });
        it('by the year too, and the last one bought is the one that starts', async () => {
          await ok(give(org, { ...firm, until: UNTIL })); await payer();
          await ok(add(org, PROFESSIONAL));
          const month = (await next()).amountMinor;
          const p = await ok(e.call('POST', `${at(org)}/lines/${STARTER}/preview`, { uid: owner.uid, body: { interval: 'year' } }));
          await ok(add(org, STARTER, { interval: 'year' }));
          expect(await next()).toMatchObject({ line: STARTER, interval: 'year' });
          expect((await next()).amountMinor).not.toBe(month);
          await e.advanceTo(FROM);
          expect(await charges(org, '2027-03')).toMatchObject([{ line: STARTER, amountMinor: p.amountMinor }]);
          expect((await bill(org)).lines[0]).toMatchObject({ line: STARTER, interval: 'year' });
        });
        describe('an add-on bought beside it', () => {
          const HR = 'malafat.hr_compliance';
          const line = async (id = HR) => (await bill(org)).lines.find((l: any) => l.line === id);
          const over = (id: string, body: object = {}) => add(org, id, body);
          it('is charged as any other, and isn\'t one the plan has already', async () => {
            await ok(give(org, { ...firm, addOns: ['malafat.annex_generator'] })); await payer();
            for (const id of ['malafat.custom_domain', 'malafat.annex_generator']) await refused(over(id), 409, 'LINE_COVERED');
            await refused(over('malafat.extra_users_professional'), 409, 'LINE_COVERED');
            await ok(over(HR));
            expect(await line()).not.toHaveProperty('endsAt');
            expect(await charges(org, '2027-01')).toMatchObject([{ line: HR, status: 'paid' }]);
            expect(await answer(org)).toHaveProperty(['legal.hr_compliance']);
            await e.advanceTo('2027-02-04');
            expect(await charges(org, '2027-02')).toMatchObject([{ line: HR }]);
          });
          it('ends the same day as the plan, which the bill says at once, and its last month is charged to that day', async () => {
            await ok(give(org, firm)); await payer(); await ok(over(HR));
            await ok(moveEnd(UNTIL));
            expect((await line()).endsAt).toBe(UNTIL);
            await ok(moveEnd('2027-02-10'));
            expect((await line()).endsAt).toBe('2027-02-10');
            await ok(moveEnd(UNTIL));
            await e.advanceTo('2027-03-01');
            const part = Math.round(((await priceOf(org, HR)) * 15) / 31);
            expect((await bill(org)).nextCharge).toMatchObject({ on: '2027-03-04', amountMinor: part });
            await e.advanceTo(UNTIL);
            expect((await bill(org)).nextCharge).toBeUndefined();
            expect(await charges(org, '2027-03')).toMatchObject([{ line: HR, amountMinor: part }]);
            expect(await answer(org)).toHaveProperty(['legal.hr_compliance']);
            await e.advanceTo(FROM);
            expect((await bill(org)).lines).toEqual([]);
            expect(await answer(org)).not.toHaveProperty(['legal.hr_compliance']);
            await e.advanceTo('2027-04-04');
            expect(await charges(org, '2027-04')).toEqual([]);
          });
          it('an end set or moved earlier after the month is charged gives nothing back, and those days aren\'t charged twice', async () => {
            await ok(give(org, firm)); await payer(); await ok(over(HR));
            await ok(moveEnd('2027-01-10'));
            expect((await line()).endsAt).toBe('2027-01-10');
            await e.advanceTo('2027-01-12');
            expect(await line()).toBeUndefined();
            await ok(add(org, PROFESSIONAL)); await ok(over(HR));
            expect((await charges(org, '2027-01')).filter((c) => c.line === HR)).toMatchObject([{ amountMinor: await priceOf(org, HR) }]);
            await e.advanceTo('2027-02-04');
            expect((await charges(org, '2027-02')).filter((c) => c.line === HR)).toHaveLength(1);
          });
          it('days already charged are kept for it while another account\'s plan only waits to start', async () => {
            await ok(give(org, firm)); await payer(); await ok(over(HR));
            await ok(moveEnd('2027-01-10'));
            await e.advanceTo('2027-01-12');
            const who = await e.seedPerson(), a = await account(who.uid);
            const { request } = await ok(e.call('PUT', `${at(org)}/payer`, { uid: owner.uid, body: { email: who.email, lines: [{ line: PROFESSIONAL }, { line: HR }] } }), 202);
            await ok(e.call('POST', `${at(org)}/payer/requests/${request.id}/approve`, { uid: who.uid, body: { accountId: a } }));
            await ok(end(org, HR)); await ok(end(org, PROFESSIONAL));
            await ok(add(org, PROFESSIONAL)); await ok(over(HR));
            expect((await charges(org, '2027-01')).filter((c) => c.line === HR)).toHaveLength(1);
          });
          it('goes on after all when its last month was charged to the plan\'s last day: the rest of the month is charged the day after', async () => {
            await ok(give(org, { ...firm, until: UNTIL })); await payer(); await ok(over(HR));
            await e.advanceTo('2027-03-10');
            await ok(add(org, PROFESSIONAL));
            expect(await line()).not.toHaveProperty('endsAt');
            const price = await priceOf(org, HR), mine = async (m: string) => (await charges(org, m)).filter((c) => c.line === HR).map((c) => c.amountMinor);
            expect(await mine('2027-03')).toEqual([Math.round((price * 15) / 31)]);
            expect((await bill(org)).nextCharge.on).toBe(FROM);
            await e.advanceTo('2027-04-04');
            expect((await mine('2027-03')).reduce((a, b) => a + b, 0)).toBe(price);
            expect(await mine('2027-04')).toEqual([price]);
          });
          it('goes on with the plan bought to follow, and ends after all when that is called off', async () => {
            await ok(give(org, { ...firm, until: UNTIL })); await payer(); await ok(over(HR));
            await ok(add(org, PROFESSIONAL));
            expect(await line()).not.toHaveProperty('endsAt');
            await ok(e.call('DELETE', `${at(org)}/subscription/next/${PROFESSIONAL}`, { uid: owner.uid }));
            expect((await line()).endsAt).toBe(UNTIL);
            await ok(add(org, PROFESSIONAL));
            await e.advanceTo('2027-04-04');
            expect((await charges(org, '2027-04')).map((c) => c.line).sort()).toEqual([HR, PROFESSIONAL].sort());
          });
          it('bought again with a plan after the given one ran out: charged from that day', async () => {
            await ok(give(org, { ...firm, until: UNTIL })); await payer(); await ok(over(HR));
            await e.advanceTo('2027-03-20');
            await refused(over(HR), 409, 'LINE_REQUIRES');
            await ok(add(org, PROFESSIONAL)); await ok(over(HR));
            const price = await priceOf(org, HR);
            expect((await charges(org, '2027-03')).filter((c) => c.line === HR).map((c) => c.amountMinor)).toEqual([Math.round((price * 15) / 31), Math.round((price * 12) / 31)]);
          });
          it('ended by its owner stays ended, whatever the plan\'s last day', async () => {
            await ok(give(org, firm)); await payer(); await ok(over(HR));
            await ok(end(org, HR));
            expect((await line()).endsAt).toBe('2027-01-31');
            await ok(moveEnd(UNTIL));
            expect((await line()).endsAt).toBe('2027-01-31');
            await ok(over(HR));
            expect((await line()).endsAt).toBe(UNTIL);
            await ok(end(org, HR));
            await ok(moveEnd('2027-04-15'));
            expect((await line()).endsAt).toBe('2027-01-31');
          });
          it('can be given later too, unless it is paid for', async () => {
            const change = (body: object) => e.call('PUT', `${at(org)}/gift/malafat`, { operator: true, body: { reason: 'x', by: 'y', ...body } });
            await ok(give(org, firm)); await payer();
            expect(await ok(change({ addOns: [HR] }))).toEqual({ orgId: org, ...firm, addOns: [HR], reason: 'x', by: 'y' });
            expect(await answer(org)).toHaveProperty(['legal.hr_compliance']);
            expect(await ok(change({ until: UNTIL }))).toMatchObject({ until: UNTIL, addOns: [HR] });
            await ok(change({ addOns: [] }));
            expect(await answer(org)).not.toHaveProperty(['legal.hr_compliance']);
            await ok(over(HR));
            await refused(change({ addOns: [HR] }), 409, 'HAS_PAID_PLAN');
            await refused(change({ addOns: ['malafat.nope'] }), 404, 'LINE_UNKNOWN');
            await refused(change({}), 400, 'VALIDATION_FAILED');
          });
          it('a pack too, added to the given plan\'s limit', async () => {
            await ok(give(org)); await payer();
            const key = 'mtb3a.documents_per_month', before = (await answer(org))[key].max;
            await ok(over('mtb3a.pack_documents'));
            expect((await answer(org))[key].max).toBeGreaterThan(before);
            await ok(moveEnd(UNTIL, org, 'mtb3a'));
            expect((await line('mtb3a.pack_documents')).endsAt).toBe(UNTIL);
          });
        });
        describe('and something else happens before it starts', () => {
          const GIFT = { ...firm, until: UNTIL };
          const HR = 'malafat.hr_compliance', FIRM = 'malafat.firm', ANNEX = 'malafat.annex_generator', YEAR = ['01', '02', '03', '04', '05', '06'].map((m) => `2027-${m}`);
          const lines = async () => (await bill(org)).lines.map((l: any) => l.line).sort();
          const of = async (id: string) => (await charges(org, ...YEAR)).filter((c) => c.line === id).map((c) => c.month).sort();
          const callOff = (id: string) => e.call('DELETE', `${at(org)}/subscription/next/${id}`, { uid: owner.uid });
          /** Somebody else says yes to paying, from the first of next month, with these lines. */
          const newPayer = async (...wanted: object[]) => {
            const who = await e.seedPerson(), a = await account(who.uid);
            const { request } = await ok(e.call('PUT', `${at(org)}/payer`, { uid: owner.uid, body: { email: who.email, lines: wanted } }), 202);
            return ok(e.call('POST', `${at(org)}/payer/requests/${request.id}/approve`, { uid: who.uid, body: { accountId: a } }));
          };

          it('a plan that starts with a new payer takes its place, and the other way round: never two', async () => {
            await ok(give(org, { ...firm, until: '2027-01-20' })); await payer();
            await ok(add(org, PROFESSIONAL));
            await newPayer({ line: FIRM });
            expect(await next()).toBeUndefined();
            expect(await lines()).toEqual(['malafat.extra_users_firm', FIRM]);
            await ok(add(org, PROFESSIONAL));
            expect(await lines()).toEqual([]);
            expect(await next()).toMatchObject({ line: PROFESSIONAL, from: '2027-01-21' });
            await e.advanceTo('2027-04-04');
            expect(await of(FIRM)).toEqual([]);
            expect(await lines()).toEqual(['malafat.extra_users_professional', PROFESSIONAL]);
          });
          it('a new payer needs a card and a price for it in their currency, and nobody\'s day is held up', async () => {
            await ok(give(org, GIFT)); await payer(); await ok(add(org, PROFESSIONAL));
            await refused(pay(org, owner.uid, await account(owner.uid, 'USD')), 409, 'NO_PRICE');
            await refused(pay(org, owner.uid, await account(owner.uid, 'ILS', null)), 409, 'NO_PAYMENT_METHOD');
            await e.advanceTo(FROM);
            expect(await of(PROFESSIONAL)).toEqual(['2027-03']);
          });
          it('another grant that lasts longer holds it back, whichever came first', async () => {
            const ref = await e.grantPerson(owner.uid, 'malafat', 'professional', [org]);
            await ok(e.call('POST', `${at(org)}/cover/move`, { operator: true, body: { grantRef: ref, until: '2027-02-10' } }));
            await e.planLine(org, PROFESSIONAL);
            await payer();
            await ok(give(org, GIFT));
            expect(await next()).toMatchObject({ from: FROM });
            await ok(moveEnd('2027-02-05'));
            expect(await next()).toMatchObject({ from: '2027-02-11' });
            await e.advanceTo('2027-02-10');
            expect(await charges(org, ...YEAR)).toEqual([]);
            await e.advanceTo('2027-02-11');
            expect(await of(PROFESSIONAL)).toEqual(['2027-02']);
          });
          it('a cover with no end that is gone again before its day takes nothing from it', async () => {
            const ref = await e.grantPerson(owner.uid, 'malafat', 'professional', [org]);
            const over = (path: string, body: object) => ok(e.call('POST', `${at(org)}/cover/${path}`, { operator: true, body: { grantRef: ref, ...body } }));
            await over('move', { until: '2027-02-10' });
            await ok(give(org, GIFT)); await payer(); await ok(add(org, PROFESSIONAL));
            await over('move/undo', {});
            // Covered with no end: the bill names no day for it.
            expect(await next()).toBeUndefined();
            await over('move', { until: '2027-02-10' });
            expect(await next()).toMatchObject({ line: PROFESSIONAL, from: FROM });
            await e.advanceTo(FROM);
            expect(await of(PROFESSIONAL)).toEqual(['2027-03']);
          });
          it('is priced, before it is bought, for whoever pays on its first day', async () => {
            await ok(give(org, { app: 'mtb3a', plan: 'solo', until: UNTIL })); await payer();
            await ok(pay(org, owner.uid, await account(owner.uid, 'USD')));
            const p = await ok(e.call('POST', `${at(org)}/lines/${SOLO}/preview`, { uid: owner.uid, body: {} }));
            expect(p).toMatchObject({ currency: 'USD', chargedOn: FROM });
            await ok(add(org, SOLO));
            await e.advanceTo(FROM);
            expect(await charges(org, '2027-03')).toMatchObject([{ currency: 'USD', amountMinor: p.amountMinor }]);
          });
          it('can\'t be moved to a day it has no price on', async () => {
            e = await make('2026-12-10'); owner = await e.seedPerson(); org = await e.seedOrg(owner.uid);
            await ok(give(org, { app: 'mtb3a', plan: 'solo', until: '2026-12-20' })); await payer(); await ok(add(org, 'mtb3a.business'));
            const move = (until: string) => e.call('PUT', `${at(org)}/gift/mtb3a`, { operator: true, body: { until, reason: 'pilot', by: 'op' } });
            await refused(move('2027-01-03'), 409, 'NO_PRICE');
            const from = async () => (await bill(org)).covered.find((c: any) => c.app === 'mtb3a').next.from;
            expect(await from()).toBe('2026-12-21');
            await ok(move('2026-12-22'));
            expect(await from()).toBe('2026-12-23');
          });
          it('a smaller plan booked later brings back no add-on the running one includes', async () => {
            await ok(give(org, { app: 'malafat', plan: 'starter', until: '2027-02-10' })); await payer();
            await ok(add(org, ANNEX)); await ok(add(org, FIRM, { interval: 'year' }));
            await e.advanceTo('2027-02-12');
            await ok(add(org, STARTER));
            expect((await bill(org)).lines.find((l: any) => l.line === ANNEX)).toBeUndefined();
            await e.advanceTo('2027-06-04');
            expect(await of(ANNEX)).toEqual(['2027-01', '2027-02']);
          });
          it('nor does anything else bought once the smaller one runs', async () => {
            await ok(give(org, { app: 'malafat', plan: 'starter', until: '2027-02-10' })); await payer();
            await ok(add(org, ANNEX)); await ok(add(org, FIRM));
            await e.advanceTo('2027-02-12');
            await ok(add(org, STARTER));
            await e.advanceTo('2027-03-02');
            await ok(add(org, HR));
            expect((await bill(org)).lines.find((l: any) => l.line === ANNEX)).toBeUndefined();
            expect(await of(ANNEX)).toEqual(['2027-01', '2027-02']);
          });
          it('covered with no end by then: nothing starts', async () => {
            await ok(give(org, GIFT)); await payer(); await ok(add(org, PROFESSIONAL));
            await e.grantPerson(owner.uid, 'malafat', 'professional', [org]);
            await e.advanceTo('2027-04-04');
            expect(await charges(org, ...YEAR)).toEqual([]);
            expect(await lines()).toEqual([]);
          });
          it('a move undone, and the person\'s grant has no end again: what the business bought never starts and is never charged', async () => {
            const ref = await e.grantPerson(owner.uid, 'malafat', 'professional', [org]);
            const over = (path: string, body: object) => ok(e.call('POST', `${at(org)}/cover/${path}`, { operator: true, body: { grantRef: ref, ...body } }));
            await over('move', { until: '2027-02-10' });
            await ok(give(org, GIFT)); await payer(); await ok(add(org, STARTER));
            expect(await next()).toMatchObject({ line: STARTER, from: FROM });
            // The person's grant is back and has no end: there is nothing to start, and nothing is charged.
            await over('move/undo', {});
            await e.advanceTo('2027-04-04');
            expect(await charges(org, ...YEAR)).toEqual([]);
            expect(await lines()).toEqual([]);
          });
          it('an operator\'s planned line doesn\'t take the place of what the business bought', async () => {
            await ok(give(org, GIFT)); await payer(); await ok(add(org, PROFESSIONAL));
            await expect(e.planLine(org, STARTER)).rejects.toThrow();
            expect(await next()).toMatchObject({ line: PROFESSIONAL });
          });
          it('a per-unit plan is counted from its first day, never charged on it', async () => {
            await ok(give(org, { app: 'mthool', plan: 'employees', until: UNTIL })); await payer();
            const p = await ok(e.call('POST', `${at(org)}/lines/${EMPLOYEES}/preview`, { uid: owner.uid, body: {} }));
            expect(p).toMatchObject({ chargedOn: '2027-04-04', amountMinor: 0 });
            await ok(add(org, EMPLOYEES));
            await e.advanceTo(FROM);
            expect(await charges(org, '2027-03')).toEqual([]);
            await e.advanceTo('2027-04-04');
            await ok(count(org, '2027-03', 10));
            expect(await charges(org, '2027-03')).toMatchObject([{ line: EMPLOYEES, quantity: 10, from: FROM }]);
          });
          it('its extra users are counted from its first day, when the day\'s work runs late too', async () => {
            await ok(give(org, GIFT)); await payer(); await ok(add(org, PROFESSIONAL));
            await e.advanceTo('2027-04-04');
            const r = await ok(e.call('PUT', `${at(org)}/lines/malafat.extra_users_professional/quantity/2027-03`, { body: { quantity: 13, digest: 'u' } }));
            expect(r).toMatchObject({ charged: true });
            expect((await charges(org, '2027-03')).find((c) => c.line.includes('extra_users'))).toMatchObject({ quantity: 8, from: FROM, to: '2027-03-31' });
          });
          it('a pack beside it is charged each month until it ends', async () => {
            await ok(give(org, { until: '2027-05-15' })); await payer();
            await ok(add(org, 'mtb3a.pack_documents'));
            expect((await bill(org)).nextCharge).toMatchObject({ on: '2027-02-04' });
            await e.advanceTo('2027-06-04');
            expect(await of('mtb3a.pack_documents')).toEqual(['2027-01', '2027-02', '2027-03', '2027-04', '2027-05']);
            expect(await lines()).toEqual([]);
            const [april, may] = (await charges(org, '2027-04', '2027-05')).map((c) => c.amountMinor);
            expect(may).toBe(Math.round((april * 15) / 31));
          });
          it('an add-on the coming plan includes isn\'t paid for twice', async () => {
            await ok(give(org, { app: 'malafat', plan: 'starter', until: UNTIL })); await payer();
            await ok(add(org, ANNEX)); await ok(add(org, HR));
            await ok(add(org, FIRM));
            const ends = Object.fromEntries((await bill(org)).lines.map((l: any) => [l.line, l.endsAt]));
            expect(ends).toEqual({ [ANNEX]: UNTIL, [HR]: undefined });
            await e.advanceTo('2027-05-04');
            expect(await of(ANNEX)).toEqual(['2027-01', '2027-02', '2027-03']);
            expect(await of(HR)).toEqual(['2027-01', '2027-02', '2027-03', '2027-04', '2027-05']);
          });
          it('the plan of a new payer called off: an add-on beside the given plan ends with it again', async () => {
            await ok(give(org, { ...firm, until: '2027-01-20' })); await payer(); await ok(add(org, HR));
            await newPayer({ line: PROFESSIONAL });
            await ok(end(org, PROFESSIONAL));
            expect((await bill(org)).lines.map((l: any) => [l.line, l.endsAt])).toEqual([[HR, '2027-01-20']]);
            await e.advanceTo('2027-04-04');
            expect(await of(HR)).toEqual(['2027-01']);
          });
          it('says before it is bought that an add-on will end', async () => {
            await ok(give(org, { ...firm, until: '2027-01-20' })); await payer();
            const look = (body = {}) => ok(e.call('POST', `${at(org)}/lines/${HR}/preview`, { uid: owner.uid, body }));
            expect(await look()).toMatchObject({ endsOn: '2027-01-20' });
            await ok(add(org, PROFESSIONAL));
            expect(await look()).not.toHaveProperty('endsOn');
            await ok(callOff(PROFESSIONAL));
          });
          it('priced in another currency with nobody paying, a plan that waits for the given one isn\'t asked for a price in it', async () => {
            await ok(give(org, { ...firm, until: UNTIL })); await payer(); await ok(add(org, STARTER));
            await ok(e.call('DELETE', `${at(org)}/payer`, { uid: owner.uid }));
            await e.advanceTo('2027-03-02');
            expect(await ok(e.call('POST', `${at(org)}/lines/${BASIC}/preview`, { uid: owner.uid, body: { currency: 'USD' } }))).toMatchObject({ currency: 'USD' });
          });
          it('an unpaid add-on doesn\'t say the app is off while the plan is given', async () => {
            await ok(give(org, { ...firm, until: '2027-06-30' })); const a = await payer(); await ok(add(org, HR));
            await e.setCard(a, 'declines');
            await e.advanceTo('2027-02-25');
            const x = await ok(e.call('GET', `${at(org)}/entitlements`));
            expect((x.states ?? []).filter((s: any) => s.app === 'malafat')).toEqual([]);
            expect(x.items.find((i: any) => i.key === 'legal.case_management')?.on).toBe(true);
            expect(x.items.find((i: any) => i.key === 'legal.hr_compliance')).toBeUndefined();
          });
          it('another plan can be given once the first ran out', async () => {
            await ok(give(org, { ...firm, until: '2027-01-20' }));
            await e.advanceTo('2027-01-21');
            expect(await ok(give(org, { app: 'malafat', plan: 'starter', until: UNTIL }))).toMatchObject({ plan: 'starter', until: UNTIL });
          });
          it('a plan that is scheduled or covered by a person\'s plan isn\'t given on top', async () => {
            await payer(); await newPayer({ line: PROFESSIONAL });
            await refused(give(org, GIFT), 409, 'HAS_PAID_PLAN');
            const other = await e.seedOrg(owner.uid);
            await e.cover(other, 'malafat', 'professional');
            await refused(give(other, GIFT), 409, 'HAS_PAID_PLAN');
          });
        });
        it('follows the last day when that is moved, and can be called off, which leaves the gift as it was', async () => {
          await ok(give(org, { ...firm, until: UNTIL })); await payer();
          await ok(add(org, PROFESSIONAL));
          await ok(moveEnd('2027-04-15'));
          expect(await next()).toMatchObject({ from: '2027-04-16' });
          await e.advanceTo('2027-04-10');
          expect(await charges(org, '2027-03', '2027-04')).toEqual([]);
          const s = await ok(e.call('DELETE', `${at(org)}/subscription/next/${PROFESSIONAL}`, { uid: owner.uid }));
          expect(s.covered).toEqual([{ ...firm, coveredBy: 'grant', until: '2027-04-15' }]);
          expect(s).not.toHaveProperty('readOnlyFrom');
          await e.advanceTo('2027-05-04');
          expect(await charges(org, '2027-04', '2027-05')).toEqual([]);
        });
      });
    });

    /** Port 0.8.0 (BAR-195): a pilot's grant, which covers all they own, becomes one grant on each business, to a day the operator names. */
    describe('a person\'s grant moves to each of their businesses', () => {
      const UNTIL = '2027-03-15';
      let second: string, grantRef: string;
      const move = (orgId: string, body: object = {}, key?: string) => e.call('POST', `${at(orgId)}/cover/move`, { operator: true, body: { grantRef, until: UNTIL, ...body }, ...(key ? { key } : {}) });
      const undo = (orgId: string) => e.call('POST', `${at(orgId)}/cover/move/undo`, { operator: true, body: { grantRef } });
      const plan = (uid = owner.uid) => ok(e.call('GET', `/engine/v1/people/${uid}/move-plan`));
      const keys = async (orgId: string): Promise<string[]> => (await ok(e.call('GET', `${at(orgId)}/entitlements`))).items.filter((i: any) => i.on && i.sources.some((x: any) => x.type === 'grant')).map((i: any) => i.key);
      const today = async (orgId: string) => {
        for (let cursor: string | undefined, i = 0; i === 0 || cursor; i++) {
          const page: any = await ok(e.call('GET', `/engine/v1/orgs${cursor ? `?cursor=${encodeURIComponent(cursor)}` : ''}`, { operator: true }));
          const found = page.items.find((o: any) => o.orgId === orgId);
          if (found) return found;
          cursor = page.nextCursor;
        }
        return undefined;
      };
      const MONTHS = ['2027-01', '2027-02', '2027-03', '2027-04'];
      beforeEach(async () => {
        second = await e.seedOrg(owner.uid);
        grantRef = await e.grantPerson(owner.uid, 'mtb3a', 'solo', [org, second]);
      });

      it('one business at a time, with everything still on and nothing to pay', async () => {
        const before = await keys(org);
        expect(before.length).toBeGreaterThan(0);
        expect(await plan()).toEqual({ uid: owner.uid, check: 'ok', lines: expect.arrayContaining([org, second].map((orgId) => ({ orgId, app: 'mtb3a', plan: 'solo', grantRef, moved: false }))) });
        expect(await ok(move(org))).toEqual({ orgId: org, app: 'mtb3a', plan: 'solo', until: UNTIL, grantRef });
        expect([await keys(org), await keys(second)]).toEqual([before, before]);
        const [moved, waits] = [await today(org), await today(second)];
        expect(moved).toMatchObject({ lines: [], covers: [], planGrants: [{ app: 'mtb3a', plan: 'solo', until: UNTIL }], trialsUsed: ['mtb3a'] });
        expect([...moved.grants].sort()).toEqual([...before].sort());
        expect(moved.grantsUntil).toEqual(Object.fromEntries(before.map((k) => [k, UNTIL])));
        expect(waits).toMatchObject({ planGrants: [{ app: 'mtb3a', plan: 'solo' }], grantsUntil: {} });
        expect(waits.planGrants[0]).not.toHaveProperty('until');
        expect(JSON.stringify([moved, waits])).not.toContain(owner.uid);
        await ok(move(second));
        const { check, lines } = await plan();
        expect([check, lines.length, lines.every((l: any) => l.moved && l.until === UNTIL)]).toEqual(['ok', 2, true]);
        await e.advanceTo('2027-03-10');
        for (const o of [org, second]) expect(await charges(o, ...MONTHS)).toEqual([]);
      });

      it('changes nothing the second time, and has one day only', async () => {
        const first = await ok(move(org, {}, 'one'));
        expect(await ok(move(org, {}, 'one'))).toEqual(first);
        await refused(move(org, { until: '2027-03-16' }, 'one'), 409, 'IDEMPOTENCY_CONFLICT');
        expect(await ok(move(org))).toEqual(first);
        await refused(move(org, { until: '2027-03-16' }), 409, 'ALREADY_MOVED');
        expect((await today(org)).planGrants).toHaveLength(1);
      });

      it('is on through its last day and off the day after, with no charge for any day of it', async () => {
        await ok(move(org));
        const a = await account(owner.uid);
        await ok(pay(org, owner.uid, a));
        await refused(add(org, SOLO), 409, 'LINE_COVERED');
        await e.advanceTo(UNTIL);
        expect(await keys(org)).not.toEqual([]);
        expect((await ok(e.call('GET', `${at(org)}/entitlements`))).nextChangeAt).toBeDefined();
        const { version } = await ok(e.call('GET', `${at(org)}/entitlements`));
        await e.advanceTo('2027-03-16');
        expect(await keys(org)).toEqual([]);
        expect((await ok(e.call('GET', `${at(org)}/entitlements`))).version).toBeGreaterThan(version);
        expect(await today(org)).toBeUndefined();
        expect(await charges(org, ...MONTHS)).toEqual([]);
        await ok(add(org, SOLO));
        const [line] = (await bill(org)).lines;
        expect(line).toMatchObject({ line: SOLO, status: 'active', since: '2027-03-16' });
        await e.advanceTo('2027-04-20');
        const rows = await charges(org, ...MONTHS);
        expect(rows.map((c) => c.month)).toEqual(['2027-03', '2027-04']);
        expect(rows[0].amountMinor).toBe(Math.round((line.amountMinor * 16) / 31));
        onlyOnce(rows);
      });

      it('goes back until the business is charged, and can move again', async () => {
        const before = await keys(org);
        await ok(move(org));
        await ok(undo(org));
        await ok(undo(org));
        expect(await keys(org)).toEqual(before);
        expect((await plan()).lines.find((l: any) => l.orgId === org)).toEqual({ orgId: org, app: 'mtb3a', plan: 'solo', grantRef, moved: false });
        expect(await ok(move(org, { until: '2027-02-10' }))).toMatchObject({ until: '2027-02-10' });
        await ok(move(second, { until: '2027-02-10' }));
        await e.advanceTo('2027-02-11');
        await ok(pay(org, owner.uid, await account(owner.uid)));
        await ok(add(org, SOLO));
        await refused(undo(org), 409, 'ALREADY_CHARGED');
        await ok(undo(second));
        expect(await keys(second)).toEqual(before);
      });

      it('moves nobody who has a paid plan or was ever charged, and no business that pays already', async () => {
        const [payer, charged, other] = [await e.seedPerson(), await e.seedPerson(), await e.seedPerson()];
        const [a, b, c, d] = [await e.seedOrg(payer.uid), await e.seedOrg(charged.uid), await e.seedOrg(charged.uid), await e.seedOrg(other.uid)];
        const refs = [await e.grantPerson(payer.uid, 'mtb3a', 'solo', [a]), await e.grantPerson(charged.uid, 'mtb3a', 'solo', [b]), await e.grantPerson(other.uid, 'mtb3a', 'solo', [d])];
        await e.cover(await e.seedOrg(payer.uid), 'mtb3a', 'solo', payer.uid);
        const acc = await account(charged.uid);
        await ok(pay(c, charged.uid, acc));
        await ok(e.call('PUT', `${at(c)}/lines/${BASIC}`, { uid: charged.uid, body: {} }));
        await e.cover(d, 'mtb3a', 'solo');
        for (const [i, [who, o]] of ([[payer, a], [charged, b], [other, d]] as const).entries()) {
          expect(await plan(who.uid)).toMatchObject({ check: 'has_paid_plan', lines: [{ orgId: o, moved: false }] });
          await refused(move(o, { grantRef: refs[i] }), 409, 'HAS_PAID_PLAN');
        }
        expect((await plan()).check).toBe('ok');
      });

      /** Port 0.9.0 (BAR-201): the covered line says until when, and what starts after. */
      describe('a line planned for the day the cover ends', () => {
        const FROM = '2027-03-16';
        const endNext = (orgId = org, line = SOLO, key?: string) => e.call('DELETE', `${at(orgId)}/subscription/next/${line}`, { uid: owner.uid, ...(key ? { key } : {}) });
        const row = async () => (await bill(org)).covered.find((c: any) => c.app === 'mtb3a');
        beforeEach(async () => {
          await ok(move(org));
          await e.planLine(org, SOLO);
        });

        it('says until when it is covered and what starts the day after, not among the lines', async () => {
          const s = await bill(org);
          expect(s.lines).toEqual([]);
          expect(await row()).toMatchObject({ app: 'mtb3a', plan: 'solo', coveredBy: 'grant', until: UNTIL, next: { line: SOLO, plan: 'solo', from: FROM, currency: 'ILS', amountMinor: expect.any(Number) } });
          expect((await row()).next).not.toHaveProperty('payer');
        });

        it('says who pays and the VAT once someone does', async () => {
          const a = await account(owner.uid);
          await ok(pay(org, owner.uid, a));
          expect((await row()).next).toMatchObject({ taxMinor: expect.any(Number), payer: { accountId: a, name: 'Account' } });
        });

        it('is an ordinary line on its day, with no cover and nothing coming', async () => {
          await ok(pay(org, owner.uid, await account(owner.uid)));
          const amount = (await row()).next.amountMinor;
          await e.advanceTo(FROM);
          const s = await bill(org);
          expect(s.covered).toEqual([]);
          expect(s.lines).toMatchObject([{ line: SOLO, since: FROM, status: 'active', amountMinor: amount }]);
        });

        // The pilot chooses during the grace, so the line's first charge has someone to take it (BAR-230).
        it('is charged to the account chosen during the grace, with nothing unpaid', async () => {
          const a = await account(owner.uid);
          await ok(pay(org, owner.uid, a));
          expect((await bill(org)).payer).toMatchObject({ accountId: a });
          await e.advanceTo(FROM);
          expect(await charges(org, FROM.slice(0, 7))).toMatchObject([{ accountId: a, status: 'paid' }]);
          expect(await bill(org)).toMatchObject({ status: 'active' });
        });

        it('can be ended before its day, once, and the cover stays to its last day', async () => {
          const first = await ok(endNext(org, SOLO, 'end-next'));
          expect(await ok(endNext(org, SOLO, 'end-next'))).toEqual(first);
          expect(first.covered).toEqual([{ app: 'mtb3a', plan: 'solo', coveredBy: 'grant', until: UNTIL }]);
          await refused(endNext(), 404, 'LINE_NOT_FOUND');
          await e.advanceTo(UNTIL);
          expect((await keys(org)).length).toBeGreaterThan(0);
          await e.advanceTo(FROM);
          expect(await bill(org)).toMatchObject({ lines: [], covered: [] });
          expect(await keys(org)).toEqual([]);
        });

        it('has nothing to end once it has started, or for a business with none planned', async () => {
          await refused(endNext(second), 404, 'LINE_NOT_FOUND');
          await e.advanceTo(FROM);
          await refused(endNext(), 404, 'LINE_NOT_FOUND');
        });
      });

      it('refuses a day that has passed, a grant or business it doesn\'t know, and any key but the operator\'s', async () => {
        await refused(move(org, { until: '2026-12-31' }), 400, 'VALIDATION_FAILED');
        await refused(e.call('POST', `${at(org)}/cover/move`, { operator: true, body: { grantRef } }), 400, 'VALIDATION_FAILED');
        await refused(move(org, { grantRef: 'nope' }), 404, 'GRANT_NOT_FOUND');
        await refused(move(await e.seedOrg(owner.uid)), 404, 'GRANT_NOT_FOUND');
        await refused(e.call('POST', `${at(org)}/cover/move/undo`, { operator: true, body: { grantRef: 'nope' } }), 404, 'GRANT_NOT_FOUND');
        for (const path of ['cover/move', 'cover/move/undo']) expect((await e.call('POST', `${at(org)}/${path}`, { uid: owner.uid, body: { grantRef, until: UNTIL } })).status).toBe(401);
        expect((await e.call('GET', `/engine/v1/people/${owner.uid}/move-plan`, { operator: true })).status).toBe(200);
        expect(await plan('nobody-known')).toEqual({ uid: 'nobody-known', check: 'ok', lines: [] });
      });
    });

    /** Port 0.5.0 (BAR-190): the dates and sums a page shows before a person decides. The engine says each one; nobody else works them out. */
    describe('what is told before a change', () => {
      const dayBefore = (day: string) => new Date(Date.parse(`${day}T00:00:00Z`) - 86_400_000).toISOString().slice(0, 10);
      const view = (accountId: string, uid = owner.uid) => ok(e.call('GET', `/engine/v1/accounts/${accountId}`, { uid }));
      const previewPayer = (accountId: string, uid = owner.uid) => e.call('POST', `${at(org)}/payer/preview`, { uid, body: { accountId } });
      const summed = (m: any) => expect(m.totalMinor, JSON.stringify(m)).toBe(m.amountMinor + m.taxMinor);

      it('puts the total with VAT beside every amount and its VAT', async () => {
        const a = await account(owner.uid);
        await pastTrial(a);
        const s = await bill(org);
        expect(s.lines[0].taxMinor).toBe(Math.round(s.lines[0].amountMinor * vat));
        for (const m of [s.lines[0], s.nextCharge]) summed(m);
        const p = await ok(e.call('POST', `${at(org)}/lines/${BASIC}/preview`, { uid: owner.uid, body: {} }));
        for (const m of [p, p.nextFull]) summed(m);
        const month = await charged(a, owner.uid, '2027-03');
        for (const m of [month, ...month.items]) summed(m);
        const { items } = await ok(e.call('GET', `/engine/v1/accounts/${a}/invoices`, { uid: owner.uid }));
        expect(items.length).toBeGreaterThan(0);
        for (const i of items) for (const m of [i, ...i.lines]) summed(m);
        await e.setCard(a, 'declines');
        await e.advanceTo('2027-04-04');
        summed((await bill(org)).unpaid);
      });

      it('says on each line the last day it would be on if ended today, and ends it on that day', async () => {
        const a = await account(owner.uid);
        await pastTrial(a);
        const { canEndOn } = (await bill(org)).lines[0];
        expect(canEndOn).toBe('2027-03-31');
        const ended = (await ok(end(org, SOLO))).lines[0];
        expect([ended.endsAt, ended.canEndOn]).toEqual([canEndOn, undefined]);
      });

      it('says on an account what stopping today would leave it paying for, and each organization\'s state', async () => {
        const a = await account(owner.uid);
        await pastTrial(a);
        const [paying] = (await view(a)).paysFor;
        expect(paying).toMatchObject({ orgId: org, status: 'paying', canStopOn: expect.any(String) });
        const { effectiveFrom } = await ok(e.call('DELETE', `${at(org)}/payer`, { uid: owner.uid }));
        expect(paying.canStopOn).toBe(dayBefore(effectiveFrom));
        const [until] = (await view(a)).paysFor;
        expect([until.status, until.to, until.canStopOn]).toEqual(['until', paying.canStopOn, undefined]);
        // Only a stop can be taken back (BAR-210).
        expect([paying.canKeep, until.canKeep]).toEqual([undefined, true]);
        await ok(e.call('PUT', `${at(org)}/payer/keep`, { uid: owner.uid }));
        expect((await view(a)).unpaid).toBeUndefined();
        await e.setCard(a, 'declines');
        await e.advanceTo('2027-04-04');
        const failed = await view(a);
        expect(failed.paysFor[0].status).toBe('failed');
        expect(failed.unpaid).toEqual((await bill(org)).unpaid);
        summed(failed.unpaid);
      });

      it('previews a change of payer with the answer the change then gives, and changes nothing', async () => {
        const [x, y] = [await account(owner.uid), await account(owner.uid, 'ILS', null)];
        await e.advanceTo('2027-03-01');
        await ok(pay(org, owner.uid, x));
        await ok(add(org, SOLO, { interval: 'year' }));
        await e.advanceTo('2027-06-15');
        const before = await bill(org);
        // No card yet on the new account: the dates are told all the same.
        const preview = await ok(previewPayer(y));
        expect(preview).toEqual({ effectiveFrom: '2027-07-01', lines: [{ line: SOLO, from: '2028-03-01' }] });
        expect(await bill(org)).toEqual(before);
        await e.setCard(y, 'pays');
        const change = await ok(pay(org, owner.uid, y));
        expect([change.effectiveFrom, change.lines]).toEqual([preview.effectiveFrom, preview.lines]);
        expect((await bill(org)).nextPayer).toEqual({ accountId: y, name: expect.any(String), from: '2027-07-01', lines: preview.lines });
        const stranger = await e.seedPerson();
        await refused(previewPayer(await account(stranger.uid)), 404, 'ACCOUNT_NOT_FOUND');
      });

      it('previews what a new account would be charged at once when the month is unpaid', async () => {
        const [x, y] = [await account(owner.uid), await account(owner.uid)];
        await pastTrial(x);
        await e.setCard(x, 'declines');
        await e.advanceTo('2027-04-10');
        const { unpaid } = await bill(org);
        const preview = await ok(previewPayer(y));
        expect(preview).toEqual({ effectiveFrom: '2027-04-10', lines: [], now: { currency: 'ILS', amountMinor: unpaid.amountMinor, taxMinor: unpaid.taxMinor, totalMinor: unpaid.totalMinor } });
        expect(await bill(org)).toMatchObject({ status: 'past_due', payer: { accountId: x } });
      });

      it('prices a line for an organization nobody pays for, in the currency asked, before VAT and with no VAT beside it', async () => {
        await refused(e.call('POST', `${at(org)}/lines/${SOLO}/preview`, { uid: owner.uid, body: {} }), 409, 'NO_PAYER');
        const usd = await ok(e.call('POST', `${at(org)}/lines/${SOLO}/preview`, { uid: owner.uid, body: { currency: 'USD' } }));
        expect(Object.keys(usd).sort()).toEqual(['amountMinor', 'chargedOn', 'currency', 'nextFull']);
        expect(Object.keys(usd.nextFull).sort()).toEqual(['amountMinor', 'on']);
        expect([usd.currency, usd.nextFull.amountMinor > 0]).toEqual(['USD', true]);
        const ils = await ok(e.call('POST', `${at(org)}/lines/${SOLO}/preview`, { uid: owner.uid, body: { currency: 'ILS' } }));
        expect(ils.currency).toBe('ILS');
        await refused(e.call('POST', `${at(org)}/lines/${STARTER}/preview`, { uid: owner.uid, body: { currency: 'USD' } }), 409, 'NO_PRICE');
        expect(await bill(org)).toMatchObject({ status: 'none', lines: [] });
        // With a payer the currency asked is not read: the account's is.
        await ok(pay(org, owner.uid, await account(owner.uid)));
        const paid = await ok(e.call('POST', `${at(org)}/lines/${SOLO}/preview`, { uid: owner.uid, body: { currency: 'USD' } }));
        expect(paid.currency).toBe('ILS');
        summed(paid);
      });

      it('tells the asker how a request ended, until a payer is chosen or a new request is sent', async () => {
        const payer = await e.seedPerson();
        const ask = async () => (await ok(e.call('PUT', `${at(org)}/payer`, { uid: owner.uid, body: { email: payer.email } }), 202)).request.id as string;
        const last = async () => (await bill(org)).lastRequest;
        expect(await last()).toBeUndefined();
        const denied = await ask();
        expect(await last()).toBeUndefined();
        expect((await ok(e.call('GET', `/engine/v1/people/${payer.uid}/payer-requests`, { uid: payer.uid })))[0].askedBy).toBe(owner.uid);
        await ok(e.call('POST', `${at(org)}/payer/requests/${denied}/deny`, { uid: payer.uid, body: {} }));
        expect(await last()).toEqual({ status: 'denied', on: '2027-01-01' });
        expect((await ok(e.call('GET', `${at(org)}/payer`))).lastRequest).toEqual({ status: 'denied', on: '2027-01-01' });
        await ask();
        expect(await last()).toBeUndefined();
        await e.advanceTo('2027-01-20');
        expect(await last()).toEqual({ status: 'expired', on: '2027-01-15' });
        const withdrawn = await ask();
        await ok(e.call('DELETE', `${at(org)}/payer/requests/${withdrawn}`, { uid: owner.uid }));
        expect(await last()).toBeUndefined();
        await ask();
        await e.advanceTo('2027-02-10');
        expect((await last()).status).toBe('expired');
        await ok(pay(org, owner.uid, await account(owner.uid)));
        expect(await last()).toBeUndefined();
      });

      it('lists the months an account has a statement for, newest first, and says which are over', async () => {
        const a = await account(owner.uid);
        const months = async () => (await ok(e.call('GET', `/engine/v1/accounts/${a}/statements`, { uid: owner.uid }))).items;
        expect(await months()).toEqual([]);
        await pastTrial(a);
        const first = await months();
        expect(first[0]).toEqual({ month: '2027-03', final: false });
        expect(first.slice(1).every((m: any) => m.final && m.month < '2027-03')).toBe(true);
        expect(first.map((m: any) => m.month)).toEqual(first.map((m: any) => m.month).sort().reverse());
        expect((await charged(a, owner.uid, '2027-03')).final).toBe(false);
        await e.advanceTo('2027-04-04');
        expect((await months()).slice(0, 2)).toEqual([{ month: '2027-04', final: false }, { month: '2027-03', final: true }]);
        expect((await charged(a, owner.uid, '2027-03')).final).toBe(true);
        const stranger = await e.seedPerson();
        await refused(e.call('GET', `/engine/v1/accounts/${a}/statements`, { uid: stranger.uid }), 404, 'ACCOUNT_NOT_FOUND');
      });

      it('says on the firm\'s month the day a client claimed its organization', async () => {
        const firm = await account(owner.uid);
        await pastTrial(firm);
        await ok(add(org, EMPLOYEES));
        await e.advanceTo('2027-03-12');
        await ok(claim('2027-03-12'));
        expect((await charged(firm, owner.uid, '2027-03')).ended).toEqual([{ orgId: org, on: '2027-03-12' }]);
        await e.advanceTo('2027-04-04');
        await ok(count(org, '2027-03', 9, 'x', { through: '2027-03-12' }));
        expect((await charged(firm, owner.uid, '2027-04')).ended).toEqual([{ orgId: org, on: '2027-03-12' }]);
      });
    });

    describe('who may use an account', () => {
      it('shows a manager the account and lets only the owner change it', async () => {
        const [manager, stranger] = [await e.seedPerson(), await e.seedPerson()];
        const a = await account(owner.uid);
        const path = `/engine/v1/accounts/${a}`;
        await refused(e.call('POST', `${path}/owner`, { uid: owner.uid, body: { uid: manager.uid } }), 409, 'NOT_A_MANAGER');
        await ok(e.call('PUT', `${path}/managers/${manager.uid}`, { uid: owner.uid, body: {} }));
        expect(await ok(e.call('GET', path, { uid: manager.uid }))).toMatchObject({ id: a, role: 'manager' });
        await refused(e.call('GET', path, { uid: stranger.uid }), 404, 'ACCOUNT_NOT_FOUND');
        await refused(e.call('PATCH', path, { uid: manager.uid, body: { name: 'Mine' } }), 403, 'FORBIDDEN');
        await refused(e.call('PUT', `${path}/managers/${stranger.uid}`, { uid: manager.uid, body: {} }), 403, 'FORBIDDEN');
        await ok(e.call('POST', `${path}/owner`, { uid: owner.uid, body: { uid: manager.uid } }));
        expect(await ok(e.call('GET', path, { uid: manager.uid }))).toMatchObject({ role: 'owner', managers: [owner.uid] });
      });

      describe('a manager asked by email', () => {
        const people = (uid: string) => `/engine/v1/people/${uid}`;
        const takeUp = async (uid: string) => { expect(await ok(e.call('POST', `${people(uid)}/manager-invites/take-up`, { uid, body: {} }))).toEqual({ ok: true }); return ok(e.call('GET', `${people(uid)}/accounts`, { uid })); };
        const ask = async (id: string, email: string) => (await ok(e.call('PUT', `/engine/v1/accounts/${id}/managers`, { uid: owner.uid, body: { email } }), 202)).invite;
        const mine = (id: string) => ok(e.call('GET', `/engine/v1/accounts/${id}`, { uid: owner.uid }));

        it('gets the same answer for any address, and one invite however often it is asked', async () => {
          const [person, a] = [await e.seedPerson(), await account(owner.uid)];
          const [known, unknown] = [await ask(a, person.email), await ask(a, 'nobody@example.test')];
          expect(Object.keys(known).sort()).toEqual(['email', 'expiresOn', 'id']);
          expect(unknown).toEqual({ id: expect.any(String), email: 'nobody@example.test', expiresOn: known.expiresOn });
          expect(known.expiresOn).toBe('2027-01-15');
          expect(await mine(a)).toMatchObject({ managers: [], invites: [known, unknown] });
          await e.advanceTo('2027-01-05');
          expect(await ask(a, person.email.toUpperCase())).toEqual(known);
          expect((await mine(a)).invites).toHaveLength(2);
        });

        it('becomes one when they come with that address, on every account that asked, and nobody else does', async () => {
          const [person, stranger, a, b] = [await e.seedPerson(), await e.seedPerson(), await account(owner.uid), await account(owner.uid)];
          for (const id of [a, b]) await ask(id, person.email);
          expect(await ok(e.call('GET', `${people(person.uid)}/accounts`, { uid: person.uid }))).toEqual([]);
          expect(await takeUp(stranger.uid)).toEqual([]);
          await refused(e.call('POST', `${people(person.uid)}/manager-invites/take-up`, { uid: stranger.uid, body: {} }), 404, 'NOT_FOUND');
          const seen = await takeUp(person.uid);
          expect(seen).toMatchObject([{ id: a, role: 'manager', managers: [person.uid] }, { id: b, role: 'manager' }]);
          for (const view of seen) expect(view).not.toHaveProperty('invites');
          expect((await mine(a)).invites).toEqual([]);
        });

        it('can through the 14th day, and not after it', async () => {
          const [person, late, a] = [await e.seedPerson(), await e.seedPerson(), await account(owner.uid)];
          await ask(a, person.email);
          const old = await ask(a, late.email);
          await e.advanceTo('2027-01-15');
          expect(await takeUp(person.uid)).toHaveLength(1);
          await e.advanceTo('2027-01-16');
          expect(await takeUp(late.uid)).toEqual([]);
          expect((await mine(a)).invites).toEqual([]);
          await refused(e.call('DELETE', `/engine/v1/accounts/${a}/managers/invites/${old.id}`, { uid: owner.uid }), 404, 'REQUEST_NOT_FOUND');
          expect(await ask(a, late.email)).toMatchObject({ expiresOn: '2027-01-30' });
        });

        it('can\'t once the owner took it back; only the owner asks and takes back', async () => {
          const [person, manager, a, other] = [await e.seedPerson(), await e.seedPerson(), await account(owner.uid), await account(owner.uid)];
          await ask(a, manager.email);
          await takeUp(manager.uid);
          const { id } = await ask(a, person.email);
          await refused(e.call('PUT', `/engine/v1/accounts/${a}/managers`, { uid: manager.uid, body: { email: person.email } }), 403, 'FORBIDDEN');
          await refused(e.call('DELETE', `/engine/v1/accounts/${a}/managers/invites/${id}`, { uid: manager.uid }), 403, 'FORBIDDEN');
          await refused(e.call('DELETE', `/engine/v1/accounts/${a}/managers/invites/${id}`, { uid: person.uid }), 404, 'ACCOUNT_NOT_FOUND');
          await refused(e.call('DELETE', `/engine/v1/accounts/${other}/managers/invites/${id}`, { uid: owner.uid }), 404, 'REQUEST_NOT_FOUND');
          await ok(e.call('DELETE', `/engine/v1/accounts/${a}/managers/invites/${id}`, { uid: owner.uid }));
          expect(await takeUp(person.uid)).toEqual([]);
        });

        it('changes nothing for the owner\'s own address or a manager\'s, and answers the same', async () => {
          const [manager, a] = [await e.seedPerson(), await account(owner.uid)];
          await ask(a, manager.email);
          await takeUp(manager.uid);
          for (const { email } of [owner, manager]) expect(await ask(a, email.toUpperCase())).toEqual({ id: expect.any(String), email, expiresOn: '2027-01-15' });
          expect(await mine(a)).toMatchObject({ managers: [manager.uid], invites: [] });
        });
      });

      it('names the accounts a person owns that pay for something live, to the door alone', async () => {
        const manager = await e.seedPerson();
        const a = await account(owner.uid);
        await account(owner.uid);
        await ok(e.call('PUT', `/engine/v1/accounts/${a}/managers/${manager.uid}`, { uid: owner.uid, body: {} }));
        const holds = async (uid: string) => (await ok(e.call('GET', `/engine/v1/people/${uid}/holds`))).accounts;
        await ok(pay(org, owner.uid, a));
        expect(await holds(owner.uid)).toEqual([]);
        await ok(add(org, EMPLOYEES));
        expect(await holds(owner.uid)).toEqual([{ id: a, paysFor: 1 }]);
        expect(await holds(manager.uid)).toEqual([]);
      });

      it('gives a hosted page for the card, never a field for it', async () => {
        const a = await account(owner.uid, 'ILS', null);
        const s = await ok(e.call('POST', `/engine/v1/accounts/${a}/payment-method/session`, { uid: owner.uid, body: { returnTo: 'https://business.example.test/billing' } }));
        expect(s).toEqual({ url: expect.stringMatching(/^https:\/\//), expiresAt: expect.any(String) });
      });
    });
  });
}
