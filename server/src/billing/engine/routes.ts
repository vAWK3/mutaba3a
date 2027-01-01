import { createHash, timingSafeEqual } from 'node:crypto';
import { Hono, type Context } from 'hono';
import { z } from 'zod';
import type { IdentityVerifier } from '../../identity/token.js';
import { IdentityUnavailable } from '../../identity/token.js';
import type { Logger } from '../../logger.js';
import { APPS } from './contract/catalog.schema.js';
import { askSomeone, editAccount, editSoldTo, inviteManager, lineBuy, lineChoice, newAccount, newOrg, shown } from './contract/engine/bodies.js';
import { StripeGatewayError } from '../stripe/errors.js';
import { ENGINE_ERRORS, EngineError, type EnginePerson, type Ledger } from './ledger.js';
import { EngineBusy, type BillingEngine, type Write } from './service.js';
import type { Scope } from './store.js';

/**
 * MUT-2571: the billing engine's port, exactly `contract/engine.openapi.yaml`. Only Barmajiyat's billing service calls it, with
 * its own key and, for a person's accounts, that person's Identity token. It is not part of MTB3A's own API (`openapi.yaml`).
 */
export interface EngineRoutesOptions {
  engine: BillingEngine;
  /** The billing service's key. */
  token: string;
  /** The operator's own key: the list of organizations, a person's move plan, the move and its undo, setup fees and discounts. Absent, they are closed to it. */
  operatorToken?: string;
  verifier: IdentityVerifier;
  logger: Pick<Logger, 'error' | 'warn'>;
}

const day = z.iso.date();
const ownAccount = z.strictObject({ accountId: z.string().min(1).max(128), group: z.string().min(1).max(128).optional() });
const payerBody = z.union([ownAccount.extend({ carriedMinor: shown }), askSomeone]);
const previewBody = lineChoice.extend({ currency: z.string().regex(/^[A-Z]{3}$/).optional() });
const quantityBody = z.strictObject({ quantity: z.int().min(0).max(1_000_000), digest: z.string().min(1).max(128), through: day.optional() });
const claimBody = z.strictObject({ claimedOn: day.optional(), previousOwner: z.string().min(1).max(128) });
const refBody = z.strictObject({ grantRef: z.string().min(1).max(128) });
const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;
const feeBody = z.strictObject({ amountMinor: z.int().min(1).max(100_000_000), currency: z.string().regex(/^[A-Z]{3}$/), month: z.string().regex(MONTH) });
/** BAR-350: a plan an operator gives, or a change of one. */
const addOns = z.array(z.string().min(1).max(80)).max(20).optional();
const why = { reason: z.string().min(1).max(200), by: z.string().min(1).max(80) };
const giftBody = z.strictObject({ app: z.string().min(1), plan: z.string().min(1), until: day.optional(), addOns, ...why });
const giftChange = z.strictObject({ until: day.optional(), addOns, ...why }).refine((b) => b.until !== undefined || b.addOns !== undefined);
const discountBody = z.strictObject({ percent: z.int().min(1).max(100), until: day });
/** The operator's key opens these and the door's doesn't; `SHARED`, either. Pilot invoices aren't issued here yet: 404 (BAR-326). */
const OPERATORS = /^\/engine\/v1\/orgs(\/[^/]+\/(cover\/move(\/undo)?|gift(\/[^/]+)?|trials|setup-fees(\/[^/]+)?|discount|pilot-invoices\/[^/]+))?$|^\/engine\/v1\/pilot-invoices\/[^/]+$/, SHARED = /^\/engine\/v1\/people\/[^/]+\/move-plan$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MAX_KEY = 255;

const digest = (v: string) => createHash('sha256').update(v, 'utf8').digest();
const same = (given: string | undefined, expected: string | undefined) => given !== undefined && expected !== undefined && timingSafeEqual(digest(given), digest(expected));
const invalid = (field: string) => new EngineError('VALIDATION_FAILED', { fields: [field] });

interface Call<B> { p: Record<string, string>; q: Record<string, string>; body: B; who: EnginePerson }
type Method = 'get' | 'post' | 'put' | 'patch' | 'delete';

export function engineRoutes(o: EngineRoutesOptions): Hono {
  const app = new Hono();
  const { engine } = o;
  const fail = (c: Context, status: number, code: string, extra: object = {}) => c.json({ error: { ...extra, code, message: code } }, status as 400);
  app.onError((err, c) => {
    if (err instanceof EngineError) return fail(c, ENGINE_ERRORS[err.code], err.code, err.extra);
    if (err instanceof EngineBusy || err instanceof IdentityUnavailable || err instanceof StripeGatewayError) return fail(c, 503, 'UNAVAILABLE');
    o.logger.error({ err, path: c.req.routePath }, 'billing engine call failed');
    return fail(c, 500, 'INTERNAL');
  });
  app.notFound((c) => fail(c, 404, 'NOT_FOUND'));
  app.use('*', async (c, next) => {
    const { path } = c.req, keys = OPERATORS.test(path) ? [o.operatorToken] : SHARED.test(path) ? [o.token, o.operatorToken] : [o.token];
    return keys.some((k) => same(c.req.header('x-service-key'), k)) ? next() : fail(c, 401, 'UNAUTHENTICATED');
  });

  const personOf = async (c: Context): Promise<EnginePerson | null> => {
    const token = /^Bearer (.+)$/.exec(c.req.header('authorization') ?? '')?.[1];
    const claims = token === undefined ? null : await o.verifier.verify(token);
    return claims && { uid: claims.uid, ...(claims.email !== null && claims.emailVerified ? { email: claims.email } : {}) };
  };
  /** `person`: the call needs somebody signed in. */
  const route = <B>(method: Method, path: string, person: boolean, schema: z.ZodType<B> | null, run: (call: Call<B>, c: Context) => Promise<Response>) =>
    app.on(method.toUpperCase(), `/engine/v1${path}`, async (c) => {
      const who = await personOf(c);
      if (person && !who) return fail(c, 401, 'UNAUTHENTICATED');
      const p = c.req.param() as Record<string, string>;
      if (p.orgId !== undefined && !UUID.test(p.orgId)) throw invalid('/path/orgId');
      if (person && p.uid !== undefined && path.startsWith('/people/') && p.uid !== who!.uid) return fail(c, 404, 'NOT_FOUND');
      let body = {} as B;
      if (schema) {
        let raw: unknown;
        try { const text = await c.req.text(); raw = text ? JSON.parse(text) : {}; } catch { throw invalid('/body'); }
        const parsed = schema.safeParse(raw);
        if (!parsed.success) throw new EngineError('VALIDATION_FAILED', { fields: parsed.error.issues.map((i) => `/body/${i.path.join('/')}`) });
        body = parsed.data;
      }
      return run({ p, q: c.req.query(), body, who: who ?? { uid: '' } }, c);
    });
  const read = (path: string, person: boolean, scope: (call: Call<object>) => Scope, ask: (l: Ledger, call: Call<object>) => unknown) =>
    route<object>('get', path, person, null, async (call, c) => c.json((await engine.look(scope(call), (l) => ask(l, call))) as object));
  type Step = Pick<Write, 'op' | 'args'> & Partial<Pick<Write, 'orgId' | 'accountId' | 'status' | 'shownCarriedMinor'>>;
  /** Every write takes an Idempotency-Key; the same key and request get the first answer again. */
  const write = <B>(method: Method, path: string, person: boolean, schema: z.ZodType<B> | null, step: (call: Call<B>) => Step) =>
    route(method, path, person, schema, async (call, c) => {
      const key = c.req.header('idempotency-key');
      if (!key || key.length > MAX_KEY) throw invalid('/headers/idempotency-key');
      const { status, body } = await engine.write({ ...step(call), person: call.who, key, request: { method, url: c.req.path, uid: call.who.uid || null, body: call.body } });
      return c.json(body as object, status as 200);
    });
  const month = (m: string | undefined, field: string) => { if (!m || !MONTH.test(m)) throw invalid(field); return m; };
  const org = ({ p }: { p: Record<string, string> }) => p.orgId!.toLowerCase();
  /** A firm is looked up by its organization's id, which is kept in lower case. */
  const firm = <B extends { group?: string | undefined }>(b: B): B => (b.group !== undefined && UUID.test(b.group) ? { ...b, group: b.group.toLowerCase() } : b);

  // ─── People and accounts ──────────────────────────────────────────────────
  read('/people/:uid/accounts', true, ({ who }) => ({ uid: who.uid }), (l, { who }) => l.accounts(who.uid));
  read('/people/:uid/payer-requests', true, ({ who }) => ({ uid: who.uid, ...(who.email !== undefined ? { email: who.email } : {}) }), (l, { who }) => l.payerRequests(who));
  read('/people/:uid/holds', false, ({ p }) => ({ uid: p.uid! }), (l, { p }) => l.holds(p.uid!));
  route('get', '/people/:uid/move-plan', false, null, async ({ p }, c) => c.json(await engine.movePlan(p.uid!)));
  write('post', '/people/:uid/manager-invites/take-up', true, null, ({ who }) => ({ op: 'takeUpManagerInvites', args: [who] }));
  write('post', '/accounts', true, newAccount, ({ who, body }) => ({ op: 'createAccount', args: [who.uid, body], status: 201 }));
  read('/accounts/:id', true, ({ p }) => ({ accountIds: [p.id!] }), (l, { p, who }) => l.accountFor(p.id!, who.uid));
  const account = <B>(method: Method, path: string, schema: z.ZodType<B> | null, step: (call: Call<B>, id: string) => Step) => write(method, `/accounts/:id${path}`, true, schema, (call) => ({ accountId: call.p.id!, ...step(call, call.p.id!) }));
  account('patch', '', editAccount, ({ who, body }, id) => ({ op: 'editAccount', args: [id, who.uid, body] }));
  account('put', '/managers', inviteManager, ({ who, body }, id) => ({ op: 'inviteManager', args: [id, who.uid, body], status: 202 }));
  account('delete', '/managers/invites/:inviteId', null, ({ p, who }, id) => ({ op: 'withdrawManagerInvite', args: [id, who.uid, p.inviteId] }));
  account('put', '/managers/:uid', null, ({ p, who }, id) => ({ op: 'setManager', args: [id, who.uid, p.uid, true] }));
  account('delete', '/managers/:uid', null, ({ p, who }, id) => ({ op: 'setManager', args: [id, who.uid, p.uid, false] }));
  account('post', '/owner', z.strictObject({ uid: z.string().min(1).max(128) }), ({ who, body }, id) => ({ op: 'giveAccount', args: [id, who.uid, body.uid] }));
  // A page, not a change: each call may give another one.
  route('post', '/accounts/:id/payment-method/session', true, z.strictObject({ returnTo: z.url({ protocol: /^https?$/ }) }), async ({ p, who, body }, c) => c.json(await engine.cardSession(p.id!, who.uid, body.returnTo)));
  read('/accounts/:id/invoices', true, ({ p }) => ({ accountIds: [p.id!], documents: 'all' }), (l, { p, q, who }) => l.accountInvoices(p.id!, who.uid, q.cursor));
  read('/accounts/:id/statements', true, ({ p }) => ({ accountIds: [p.id!], documents: 'all' }), (l, { p, who }) => l.statementMonths(p.id!, who.uid));
  read('/accounts/:id/charges', true, ({ p, q }) => ({ accountIds: [p.id!], documents: month(q.month, '/query/month') }), (l, { p, q, who }) => l.accountCharges(p.id!, who.uid, q.month!));

  // ─── Who pays ─────────────────────────────────────────────────────────────
  const ofOrg = <B>(method: Method, path: string, person: boolean, schema: z.ZodType<B> | null, step: (call: Call<B>, orgId: string) => Step) => write(method, `/orgs/:orgId${path}`, person, schema, (call) => ({ orgId: org(call), ...step(call, org(call)) }));
  const orgScope = (call: { p: Record<string, string> }): Scope => ({ orgIds: [org(call)] });
  route('get', '/orgs', false, null, async ({ q }, c) => { if (q.cursor !== undefined && !UUID.test(q.cursor)) throw invalid('/query/cursor'); return c.json(await engine.orgsToday(q.cursor)); });
  ofOrg('post', '/cover/move', false, refBody.extend({ until: day }), ({ body }, id) => ({ op: 'moveCover', args: [id, body] }));
  ofOrg('post', '/cover/move/undo', false, refBody, ({ body }, id) => ({ op: 'undoMove', args: [id, body] }));
  ofOrg('post', '/gift', false, giftBody, ({ body }, id) => ({ op: 'givePlan', args: [id, body] }));
  ofOrg('put', '/gift/:app', false, giftChange, ({ p, body }, id) => ({ op: 'changeGift', args: [id, p.app, body] }));
  ofOrg('post', '/trials', false, z.strictObject({ app: z.string().min(1), endsOn: day.optional() }), ({ body }, id) => ({ op: 'markTrialUsed', args: [id, body.app, body.endsOn] }));
  ofOrg('post', '', true, newOrg, ({ who, body }, id) => ({ op: 'createOrg', args: [id, who.uid, firm(body)], accountId: body.accountId, status: 201 }));
  read('/orgs/:orgId/sold-to', false, orgScope, (l, call) => l.orgDetails(org(call)));
  ofOrg('put', '/sold-to', false, editSoldTo, ({ body }, id) => ({ op: 'setSoldTo', args: [id, body.soldTo] }));
  ofOrg('post', '/document-issued', false, null, (_, id) => ({ op: 'documentIssued', args: [id] }));
  read('/orgs/:orgId/jurisdiction', false, orgScope, (l, call) => l.jurisdiction(org(call)));
  const feeApp = (v: string | undefined) => { const a = z.enum(APPS).safeParse(v); if (!a.success) throw invalid('/path/app'); return a.data; };
  read('/orgs/:orgId/setup-fees', false, orgScope, (l, call) => l.setupFees(org(call)));
  ofOrg('put', '/setup-fees/:app', false, feeBody, ({ p, body }, id) => ({ op: 'putSetupFee', args: [id, feeApp(p.app), body] }));
  ofOrg('delete', '/setup-fees/:app', false, null, ({ p }, id) => ({ op: 'dropSetupFee', args: [id, feeApp(p.app)] }));
  read('/orgs/:orgId/discount', false, orgScope, (l, call) => l.discountOf(org(call)));
  ofOrg('put', '/discount', false, discountBody, ({ body }, id) => ({ op: 'putDiscount', args: [id, body] }));
  ofOrg('delete', '/discount', false, null, (_, id) => ({ op: 'dropDiscount', args: [id] }));
  read('/orgs/:orgId/payer', false, orgScope, (l, call) => l.payer(org(call)));
  /** What was shown as carried is checked and isn't part of the step. */
  const seen = (carriedMinor: number | undefined) => (carriedMinor !== undefined ? { shownCarriedMinor: carriedMinor } : {});
  ofOrg('put', '/payer', true, payerBody, ({ who, body }, id) => {
    if ('email' in body) return { op: 'askPayer', args: [id, who.uid, body], status: 202 };
    const { carriedMinor, ...choice } = body;
    return { op: 'setPayer', args: [id, who.uid, firm(choice)], accountId: choice.accountId, ...seen(carriedMinor) };
  });
  route('post', '/orgs/:orgId/payer/preview', true, ownAccount, async (call, c) => c.json(await engine.offer({ ...orgScope(call), accountIds: [call.body.accountId], ...(call.body.group !== undefined ? { groupIds: [call.body.group] } : {}) }, (l) => l.previewPayer(org(call), call.who.uid, firm(call.body)))));
  ofOrg('delete', '/payer', true, null, ({ who }, id) => ({ op: 'stopPaying', args: [id, who.uid] }));
  ofOrg('put', '/payer/keep', true, null, ({ who }, id) => ({ op: 'keepPaying', args: [id, who.uid] }));
  ofOrg('post', '/payer/requests/:id/approve', true, z.strictObject({ accountId: z.string().min(1).max(128), carriedMinor: shown }), ({ p, who, body }, id) => ({ op: 'approve', args: [id, p.id, who, body.accountId], accountId: body.accountId, ...seen(body.carriedMinor) }));
  ofOrg('post', '/payer/requests/:id/deny', true, null, ({ p, who }, id) => ({ op: 'deny', args: [id, p.id, who] }));
  ofOrg('delete', '/payer/requests/:id', true, null, ({ p }, id) => ({ op: 'withdraw', args: [id, p.id] }));
  ofOrg('post', '/payer/handover', false, claimBody, ({ body }, id) => ({ op: 'handover', args: [id, body] }));

  // ─── Lines and the bill ───────────────────────────────────────────────────
  read('/orgs/:orgId/subscription', false, orgScope, (l, call) => l.subscription(org(call)));
  ofOrg('delete', '/subscription/next/:line', true, null, ({ p }, id) => ({ op: 'endPlanned', args: [id, p.line] }));
  ofOrg('put', '/lines/:line', true, lineBuy, ({ p, body: { carriedMinor, ...choice } }, id) => ({ op: 'putLine', args: [id, { line: p.line, ...choice }], ...seen(carriedMinor) }));
  ofOrg('delete', '/lines/:line', true, null, ({ p }, id) => ({ op: 'endLine', args: [id, p.line] }));
  route('post', '/orgs/:orgId/lines/:line/preview', true, previewBody, async (call, c) => { const { currency, ...choice } = call.body; return c.json(await engine.offer(orgScope(call), (l) => l.preview(org(call), { line: call.p.line!, ...choice } as Parameters<Ledger['preview']>[1], currency))); });
  route('get', '/lines', false, null, async ({ q }, c) => c.json(await engine.countedLines(q.unit, month(q.month, '/query/month'))));
  ofOrg('put', '/lines/:line/quantity/:month', false, quantityBody, ({ p, body }, id) => ({ op: 'setQuantity', args: [id, p.line, month(p.month, '/path/month'), body] }));
  route('get', '/orgs/:orgId/entitlements', false, null, async (call, c) => c.json(await engine.entitlements(org(call))));
  read('/orgs/:orgId/charges', false, orgScope, (l, call) => l.charges(org(call), month(call.q.month, '/query/month')));
  read('/orgs/:orgId/invoices', true, (call) => ({ ...orgScope(call), documents: 'all' }), (l, call) => l.orgInvoices(org(call), call.who.uid, call.q.cursor));
  route('get', '/invoices/:id/file', true, null, async ({ p, who }, c) => c.json(await engine.invoiceFile(p.id!, who.uid)));
  return app;
}
