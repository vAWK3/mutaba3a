import { randomUUID } from 'node:crypto';
import { createRoute, OpenAPIHono, z } from '@hono/zod-openapi';
import type { AppEnv } from '../auth/middleware.js';
import { entitlementsFor } from '../billing/coverage.js';
import { SUITE_CATALOG } from '../billing/engine/catalog.js';
import { dayOf } from '../billing/engine/contract/calendar.js';
import { EngineError, ENGINE_ERRORS, type Ledger } from '../billing/engine/ledger.js';
import { EngineBusy, PriceChanged, type BillingEngine } from '../billing/engine/service.js';
import { waitsForItsBill } from '../billing/business-cap.js';
import { billedPerBusiness } from '../billing/per-business.js';
import { FREE_PLAN } from '../billing/plans.js';
import { limitsOf } from '../billing/plan-limits-store.js';
import { ApiError } from '../errors.js';
import { billPagesOf } from '../identity/bill-page.js';
import { ownedProfilesOf } from '../personal-profile.js';
import type { LedgerStore, Organization, UserRecord } from '../repositories/ports.js';
import { ErrorEnvelopeSchema } from '../schemas.js';
import { errorResponses } from './shared.js';
import { capOf, stockLimitOf } from '../usage/caps.js';
import { usageMonthOf } from '../usage/month.js';
import { ownLineMeterOf, payerPlanOf } from '../usage/plan-of.js';
import { subjectKeyOf } from '../usage/subject.js';
import { SESSION_ONLY } from './billing.js';

/**
 * MUT-2630 / MUT-2634 (Basel, wireframe A): Billing as a card per business, with its plan, its meters and its pack
 * switches. The plan itself is bought and changed on the business's bill page; the packs are switched here, on the same
 * engine. 404 where businesses aren't billed one by one (BILLING_ENGINE off, or no Barmajiyat account).
 */
export const BILLING_BUSINESSES_ORGANIZATION_INDEPENDENT_ROUTES: ReadonlySet<string> = new Set([
  'GET /v1/billing/businesses',
  'POST /v1/billing/businesses/:profileId/packs/:pack/preview',
  'PUT /v1/billing/businesses/:profileId/packs/:pack',
  'DELETE /v1/billing/businesses/:profileId/packs/:pack',
]);

/** MUT-2634 (Basel, 2026-12-31): no Seat pack; MTB3A isn't sold per person. */
const PACKS = ['documents', 'receipts'] as const;
type Pack = (typeof PACKS)[number];
const lineOfPack = (pack: Pack): string => `mtb3a.pack_${pack}`;

const Money = { amountMinor: z.number().int(), totalMinor: z.number().int(), currency: z.string() };
const PackSchema = z
  .object({
    pack: z.enum(PACKS),
    /** 0: off. */
    quantity: z.number().int().min(0),
    nextQuantity: z.number().int().optional().openapi({ description: 'Fewer from next month.' }),
    endsOn: z.string().optional().openapi({ description: 'Removed: on until this day.' }),
    priceMinor: z.number().int().openapi({ description: 'For one, before VAT, by the plan’s interval.' }),
    currency: z.string(),
    interval: z.enum(['month', 'year']),
    many: z.boolean().openapi({ description: 'Can be bought more than once.' }),
  })
  .openapi('BusinessPack');
const BusinessBillSchema = z
  .object({
    profileId: z.string().uuid(),
    name: z.string(),
    plan: z.enum(['starter', 'solo', 'business', 'firm']),
    readOnly: z.boolean(),
    billPage: z.boolean().openapi({ description: 'Its bill page on business.brmajiyat.com opens.' }),
    line: z.object({ interval: z.enum(['month', 'year']), ...Money, renewsOn: z.string().optional(), endsOn: z.string().optional() }).optional(),
    meters: z.array(z.object({ meter: z.enum(['documents', 'receipts', 'aiReads']), used: z.number().int(), limit: z.number().int().nullable() })),
    staffLimit: z.number().int().nullable().openapi({ description: 'Null: people aren’t counted (every paid plan, MUT-2634).' }),
    /** Empty without a plan of its own: a pack needs one. */
    packs: z.array(PackSchema),
  })
  .openapi('BusinessBill');
const BusinessBillsSchema = z.object({ items: z.array(BusinessBillSchema) }).openapi('BusinessBills');
const PackPreviewSchema = z
  .object({ chargedOn: z.string(), ...Money, /** MUT-2827: in the first charge above zero, from earlier bills too small to charge. */ carriedMinor: z.number().int().optional(), next: z.object({ on: z.string(), totalMinor: z.number().int() }) })
  .openapi('BusinessPackPreview');
const PackRequestSchema = z.object({ quantity: z.number().int().min(1).max(100).optional() }).strict().openapi('BusinessPackRequest');
/** `carriedMinor`: the preview's, as it was shown. When more is owed by now, nothing is charged (409, PRICE_CHANGED). */
const PackChangeSchema = PackRequestSchema.extend({ carriedMinor: z.number().int().min(0).optional() }).strict().openapi('BusinessPackChange');
const Params = z.object({ profileId: z.string().uuid(), pack: z.enum(PACKS) });

const refused = { description: 'CONFLICT, details.reason: the billing engine’s code (NO_PAYER, NO_PAYMENT_METHOD, PAYMENT_FAILED, PAUSED, LINE_REQUIRES), or PRICE_CHANGED: preview again', content: { 'application/json': { schema: ErrorEnvelopeSchema } } };

export function billingBusinessesRoutes(store: LedgerStore, options: { engine: BillingEngine | null; paymentsOpen?: boolean }): OpenAPIHono<AppEnv> {
  const app = new OpenAPIHono<AppEnv>();
  const open = options.paymentsOpen === true;

  async function buyer(user: UserRecord): Promise<{ engine: BillingEngine; uid: string }> {
    const link = await billedPerBusiness(store, user.id);
    if (!link || !options.engine) throw new ApiError('NOT_FOUND', 'Not found');
    return { engine: options.engine, uid: link.uid };
  }

  const businessesOf = async (userId: string) => (await ownedProfilesOf(store, userId)).filter((o) => o.personalOwnerUserId === null && o.profileType === 'BUSINESS');

  async function own(userId: string, profileId: string): Promise<Organization> {
    const business = (await businessesOf(userId)).find((o) => o.id === profileId);
    if (!business) throw new ApiError('NOT_FOUND', 'No such business of yours');
    return business;
  }

  async function billOf(engine: BillingEngine, business: Organization, billPage: boolean, now: Date): Promise<z.infer<typeof BusinessBillSchema>> {
    const bill = await engine.look({ orgIds: [business.id] }, (l) => l.subscription(business.id));
    const connected = (await store.integrations.findByOrganizationAndProvider(business.id, 'MALAFAT'))?.status === 'CONNECTED';
    const entitlement = (await entitlementsFor(store, [{ organization: business, malafatConnected: connected }], now)).get(business.id)!;
    const meter = await ownLineMeterOf(store, business, now);
    // MUT-2855: one that waits for its plan has none yet, whatever its owner is on.
    const plan = meter?.plan ?? (waitsForItsBill(entitlement) ? FREE_PLAN : await payerPlanOf(store, business, now));
    const table = meter?.limits ?? (await limitsOf(store, now));
    const counters = await store.usage.countersFor(meter?.subjectKey ?? subjectKeyOf(business), [usageMonthOf(now)]);
    const used = (name: string) => counters.find((c) => c.meter === name)?.count ?? 0;
    const line = bill.lines.find((l) => l.app === 'mtb3a' && l.plan !== undefined && l.status !== 'scheduled');
    const today = dayOf(now);
    const priceOf = (id: string, interval: 'month' | 'year', currency: string) =>
      SUITE_CATALOG.apps.flatMap((a) => a.lines).find((l) => l.line === id)!.prices.find((p) => p.currency === currency && p.interval === interval && p.from <= today && today <= (p.to ?? '9999'));
    return {
      profileId: business.id,
      name: business.name,
      plan: plan === 'solo' || plan === 'business' || plan === 'firm' ? plan : 'starter',
      readOnly: entitlement.state !== 'ACTIVE' && entitlement.state !== 'GRACE',
      // ADR-811: closed, a bill page has nothing for a business that pays for no plan.
      billPage: billPage && (open || line !== undefined),
      ...(line
        ? { line: { interval: line.interval, amountMinor: line.amountMinor, totalMinor: line.totalMinor, currency: line.currency, ...(line.endsAt ? { endsOn: line.endsAt } : bill.nextCharge ? { renewsOn: bill.nextCharge.on } : {}) } }
        : {}),
      meters: ([['documents', 'DOCUMENTS'], ['receipts', 'SCANS'], ['aiReads', 'AI_READS']] as const).map(([name, key]) => ({ meter: name, used: used(key), limit: capOf(plan, key, table) })),
      staffLimit: stockLimitOf(plan, 'members', table),
      packs: line
        ? PACKS.flatMap((pack) => {
            const on = bill.lines.find((l) => l.line === lineOfPack(pack));
            const price = priceOf(lineOfPack(pack), on?.interval ?? line.interval, line.currency);
            // Closed, only what is on shows, to be taken off.
            if (!price || (!open && !on)) return [];
            return [{
              pack, quantity: on ? (on.quantity ?? 1) : 0, ...(on?.next ? { nextQuantity: on.next.quantity } : {}), ...(on?.endsAt ? { endsOn: on.endsAt } : {}),
              priceMinor: price.amountMinor, currency: price.currency, interval: price.interval, many: false,
            }];
          })
        : [],
    };
  }

  /** An engine refusal as this API says one. */
  async function viaEngine<T>(run: () => Promise<T>): Promise<T> {
    try {
      return await run();
    } catch (e) {
      if (e instanceof PriceChanged) throw new ApiError('CONFLICT', 'The price has changed; preview it again', { reason: 'PRICE_CHANGED' });
      if (e instanceof EngineBusy) throw new ApiError('CONFLICT', 'A payment is still being made; try again shortly', { reason: 'UNAVAILABLE' });
      if (e instanceof EngineError && ENGINE_ERRORS[e.code] !== 404) throw new ApiError('CONFLICT', 'This pack can’t change now', { reason: e.code });
      if (e instanceof EngineError) throw new ApiError('NOT_FOUND', 'Not found');
      throw e;
    }
  }

  app.openapi(
    createRoute({
      method: 'get',
      path: '/v1/billing/businesses',
      tags: ['Billing'],
      summary: 'Each business’s plan, meters and packs',
      description: 'MUT-2630 (wireframe A): one entry for each business the person created. 404 where businesses aren’t billed one by one. Additive since 1.653.0.',
      security: SESSION_ONLY,
      responses: { 200: { description: 'The businesses', content: { 'application/json': { schema: BusinessBillsSchema } } }, ...errorResponses },
    }),
    async (c) => {
      const { user } = c.get('identity');
      const now = c.get('now')();
      const { engine } = await buyer(user);
      const businesses = await businessesOf(user.id);
      const pages = await billPagesOf(store, user.id, businesses);
      const items = [];
      for (const business of businesses) items.push(await billOf(engine, business, pages.has(business.id), now));
      return c.json({ items }, 200);
    },
  );

  app.openapi(
    createRoute({
      method: 'post',
      path: '/v1/billing/businesses/{profileId}/packs/{pack}/preview',
      tags: ['Billing'],
      summary: 'What switching a pack on charges now',
      description: 'MUT-2634: charged in full, whatever the day. Additive since 1.653.0.',
      security: SESSION_ONLY,
      request: { params: Params, body: { required: true, content: { 'application/json': { schema: PackRequestSchema } } } },
      responses: { 200: { description: 'The charge', content: { 'application/json': { schema: PackPreviewSchema } } }, ...errorResponses, 409: refused },
    }),
    async (c) => {
      const { user } = c.get('identity');
      const { profileId, pack } = c.req.valid('param');
      const { engine } = await buyer(user);
      const business = await own(user.id, profileId);
      const { quantity } = c.req.valid('json');
      const p = await viaEngine(() => engine.offer({ orgIds: [business.id] }, (l: Ledger) => l.preview(business.id, { line: lineOfPack(pack), ...(quantity ? { quantity } : {}) })));
      const now = p.totalMinor ?? p.amountMinor, next = p.nextFull.totalMinor ?? p.nextFull.amountMinor, carried = p.carriedMinor ?? 0;
      // What the card is asked for, each time.
      return c.json({ chargedOn: p.chargedOn, amountMinor: p.amountMinor, totalMinor: now > 0 ? now + carried : 0, currency: p.currency, ...(carried > 0 ? { carriedMinor: carried } : {}), next: { on: p.nextFull.on, totalMinor: now > 0 ? next : next + carried } }, 200);
    },
  );

  async function write(user: UserRecord, profileId: string, pack: Pack, change: { op: 'putLine' | 'endLine'; quantity?: number | undefined; carriedMinor?: number | undefined }, requestId: string, now: Date) {
    const { engine, uid } = await buyer(user);
    const business = await own(user.id, profileId);
    const line = lineOfPack(pack);
    const args = change.op === 'putLine' ? [business.id, { line, ...(change.quantity ? { quantity: change.quantity } : {}) }] : [business.id, line];
    await viaEngine(() => engine.write({ op: change.op, args, orgId: business.id, person: { uid, ...(user.emailVerifiedAt ? { email: user.email } : {}) }, key: `mtb3a-${requestId}-${randomUUID()}`, request: { op: change.op, args }, shownCarriedMinor: change.carriedMinor ?? 0 }));
    return billOf(engine, business, (await billPagesOf(store, user.id, [business])).has(business.id), now);
  }

  app.openapi(
    createRoute({
      method: 'put',
      path: '/v1/billing/businesses/{profileId}/packs/{pack}',
      tags: ['Billing'],
      summary: 'Switch a pack on',
      description: 'MUT-2634: more starts now and is charged now in full; fewer applies from next month. Event `pack_added` or `pack_removed`. Additive since 1.653.0.',
      security: SESSION_ONLY,
      request: { params: Params, body: { required: true, content: { 'application/json': { schema: PackChangeSchema } } } },
      responses: { 200: { description: 'The business', content: { 'application/json': { schema: BusinessBillSchema } } }, ...errorResponses, 409: refused },
    }),
    async (c) => {
      const { user } = c.get('identity');
      const { profileId, pack } = c.req.valid('param');
      const bill = await write(user, profileId, pack, { op: 'putLine', ...c.req.valid('json') }, c.get('requestId'), c.get('now')());
      // Fewer of a pack is one taken off, from next month.
      c.get('serverEventSink').emit(bill.packs.find((p) => p.pack === pack)?.nextQuantity === undefined ? 'pack_added' : 'pack_removed', { pack });
      return c.json(bill, 200);
    },
  );

  app.openapi(
    createRoute({
      method: 'delete',
      path: '/v1/billing/businesses/{profileId}/packs/{pack}',
      tags: ['Billing'],
      summary: 'Remove a pack',
      description: 'MUT-2634: it stays until the end of the month; nothing is refunded, on a yearly plan either. Event `pack_removed`. Additive since 1.653.0.',
      security: SESSION_ONLY,
      request: { params: Params },
      responses: { 200: { description: 'The business', content: { 'application/json': { schema: BusinessBillSchema } } }, ...errorResponses, 409: refused },
    }),
    async (c) => {
      const { user } = c.get('identity');
      const { profileId, pack } = c.req.valid('param');
      const bill = await write(user, profileId, pack, { op: 'endLine' }, c.get('requestId'), c.get('now')());
      c.get('serverEventSink').emit('pack_removed', { pack });
      return c.json(bill, 200);
    },
  );

  return app;
}
