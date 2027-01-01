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
  cover(orgId: string, app: string, plan: string, uid?: string): Promise<void>;
  /** The person has `plan` of `app` as a gift, with no end, and it covers these organizations. Answers its `grantRef`. */
  grantPerson(uid: string, app: string, plan: string, orgIds: string[]): Promise<string>;
  /** Has `line` start the day after the organization's grant of that app ends, as a move plans it (0.9.0). */
  planLine(orgId: string, line: string): Promise<void>;
  /** The account's card, as the hosted page would leave it: one that pays, or one that is refused. */
  setCard(accountId: string, card: 'pays' | 'declines'): Promise<void>;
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
      const SEAT = 'mtb3a.pack_seat';
      const max = async (key: string): Promise<number | undefined> => (await ok(e.call('GET', `${at(org)}/entitlements`))).items.find((i: any) => i.key === key)?.limits.max;
      const packLine = async (line: string): Promise<any> => (await bill(org)).lines.find((l: any) => l.line === line);
      const sums = async (...months: string[]) => (await charges(org, ...months)).filter((c) => c.line === SEAT).map((c) => [c.month, c.amountMinor]);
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
        expect((await charges(org, '2027-03', '2027-04', '2028-01')).filter((c) => c.line === DOCS)).toMatchObject([{ month: '2027-03', amountMinor: price }]);
      });

      it('takes any number of seats, and charges each one added in full', async () => {
        await paying();
        await ok(add(org, SEAT, { quantity: 2 }));
        const one = await priceOf(org, SEAT);
        await e.advanceTo('2027-01-20');
        await ok(add(org, SEAT, { quantity: 5 }));
        await ok(add(org, SEAT, { quantity: 5 }));
        expect(await sums('2027-01')).toEqual([['2027-01', 2 * one], ['2027-01', 3 * one]]);
        expect(await max('mtb3a.extra_seats')).toBe(5);
        await e.advanceTo('2027-02-04');
        expect(await sums('2027-02')).toEqual([['2027-02', 5 * one]]);
      });

      it('applies fewer seats from the next month', async () => {
        await paying();
        await ok(add(org, SEAT, { quantity: 3 }));
        const one = await priceOf(org, SEAT);
        await ok(add(org, SEAT, { quantity: 1 }));
        expect(await packLine(SEAT)).toMatchObject({ quantity: 3, next: { quantity: 1, from: '2027-02-01' } });
        expect(await max('mtb3a.extra_seats')).toBe(3);
        // Back up to what is paid for: nothing to charge.
        await ok(add(org, SEAT, { quantity: 3 }));
        expect((await packLine(SEAT)).next).toBeUndefined();
        await ok(add(org, SEAT, { quantity: 1 }));
        await e.advanceTo('2027-02-04');
        expect(await max('mtb3a.extra_seats')).toBe(1);
        expect(await sums('2027-01', '2027-02')).toEqual([['2027-01', 3 * one], ['2027-02', one]]);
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
        expect((await bill(org)).lines).toMatchObject([{ line: PROFESSIONAL, endsAt: '2027-03-31' }, { line: STARTER, status: 'scheduled', since: '2027-04-01' }]);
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
