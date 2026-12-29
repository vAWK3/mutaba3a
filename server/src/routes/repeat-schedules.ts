import { createRoute, z, type OpenAPIHono } from '@hono/zod-openapi';
import { featureOn } from '../feature-grants.js';
import { randomUUID } from 'node:crypto';
import type { Context } from 'hono';
import { parseAmount, todayFor, validationError } from '../agreements/compose.js';
import { requireScope, sessionAuth, type AppEnv } from '../auth/middleware.js';
import type { IsoDate } from '../dates.js';
import { ApiError } from '../errors.js';
import { ifMatch } from '../if-match.js';
import { copiedRate } from '../issuing/own-tax.js';
import { dueOccurrences, finished, isOccurrence, LAST_DAY, REPEAT_DOC_TYPES, REPEAT_INTERVALS, timingError, type RepeatEnd, type RepeatTiming } from '../issuing/repeat.js';
import { formatMoney, type Currency } from '../money.js';
import type { IssuedDocumentRecord, JsonObject, LedgerStore, Organization, RepeatOccurrenceRecord, RepeatScheduleRecord } from '../repositories/ports.js';
import { IsoDateSchema, IssuedDocumentIdParamSchema } from '../schemas.js';
import type { IssuingAccess } from './issuing.js';
import { conflictResponse, errorResponses, notFoundResponse, validationResponse } from './shared.js';

/**
 * MUT-2008 (epic MUT-2005, ADR-657): documents repeated on a schedule, behind REPEAT_DOCUMENTS (404 while off). A
 * schedule keeps a document's lines and makes a To issue item on each date (GET /v1/documents-due, `origin: REPEAT`);
 * a person issues it through the normal issue (`fromRepeat`) or skips it. It never issues, numbers, asks for an
 * allocation, posts an Owed or sends. Registered inside the issuing routes (the same gate, signed out too).
 */
export interface RepeatRouteDeps {
  store: LedgerStore;
  issuingProfile: (c: Context<AppEnv>, access: IssuingAccess) => Promise<Organization>;
  audit: (c: Context<AppEnv>, action: string, entityType: string, entityId: string, metadata?: JsonObject) => Promise<unknown>;
}

const SINCE = 'Since 1.477.0-mut2005.';
const SESSION = [{ session: [] }, { deviceSession: [] }];
const jsonBody = <T>(schema: T) => ({ required: true as const, content: { 'application/json': { schema } } });
const json = <T>(description: string, schema: T) => ({ description, content: { 'application/json': { schema } } });

const LineSchema = z.object({
  description: z.string().max(300),
  kind: z.enum(['GOODS', 'SERVICE']),
  quantity: z.string().max(20),
  unitPrice: z.string().max(24),
  discount: z.string().max(24).optional(),
  pricesIncludeVat: z.boolean().optional(),
  vatExempt: z.boolean().optional(),
  taxRateBasisPoints: z.number().int().min(0).max(10_000).optional(),
});
/** The issue body's repeated part, as POST /v1/issued-documents takes it. */
const RepeatBodySchema = z
  .object({ lines: z.array(LineSchema).min(1).max(200), pricesIncludeVat: z.boolean().optional(), discount: z.string().max(24).optional(), notes: z.string().max(2000).nullable().optional() })
  .openapi('RepeatBody');
const EndSchema = z
  .discriminatedUnion('kind', [z.object({ kind: z.literal('none') }), z.object({ kind: z.literal('date'), date: IsoDateSchema }), z.object({ kind: z.literal('count'), count: z.number().int().min(1).max(600) })])
  .openapi('RepeatEnd');
const DaySchema = z.number().int().min(0).max(28).openapi({ description: '1 to 28, or 0 for the last day of the month.' });
const IntervalSchema = z.union([z.literal(1), z.literal(2), z.literal(3), z.literal(12)]).openapi({ description: 'Months between dates: 1, 2, 3 or 12 (3 since MUT-2219).' });

const CreateSchema = z
  .object({
    fromDocumentId: z.string().uuid().optional().openapi({ description: 'Copy the lines, customer, type, currency, language and order number of an issued document.' }),
    draft: z
      .object({ customerId: z.string().uuid(), docType: z.enum(REPEAT_DOC_TYPES), currency: z.string().length(3), language: z.enum(['he', 'ar', 'en']), customerOrderRef: z.string().trim().max(40).nullable().optional(), body: RepeatBodySchema })
      .optional()
      .openapi({ description: 'Or a draft: the drawer\'s body.' }),
    interval: IntervalSchema,
    day: DaySchema,
    firstDate: IsoDateSchema,
    end: EndSchema,
  })
  .strict()
  .openapi('CreateRepeatScheduleRequest');
const PatchSchema = z.object({ body: RepeatBodySchema.optional(), interval: IntervalSchema.optional(), day: DaySchema.optional(), end: EndSchema.optional() }).strict().openapi('PatchRepeatScheduleRequest');

const ScheduleSchema = z
  .object({
    id: z.string().uuid(),
    customerId: z.string().uuid(),
    docType: z.enum(REPEAT_DOC_TYPES),
    currency: z.string(),
    language: z.enum(['he', 'ar', 'en']),
    customerOrderRef: z.string().nullable(),
    body: RepeatBodySchema,
    interval: z.number().int(),
    day: z.number().int(),
    firstDate: IsoDateSchema,
    end: EndSchema,
    state: z.enum(['ACTIVE', 'PAUSED', 'ENDED']),
    pausedReason: z.enum(['PERSON', 'CUSTOMER_ARCHIVED', 'CANNOT_ISSUE']).nullable(),
    due: z.array(IsoDateSchema).openapi({ description: 'Dates due now (at most 3, newest last).' }),
    overflow: z.number().int().openapi({ description: 'Older due dates left out of `due`.' }),
    next: IsoDateSchema.nullable(),
    version: z.number().int(),
    createdAt: z.string().datetime(),
  })
  .openapi('RepeatSchedule', { description: `MUT-2008 (ADR-657): a document repeated on a schedule; it only proposes. ${SINCE}` });

const DocumentRepeatSchema = z
  .object({
    schedule: ScheduleSchema.nullable().openapi({ description: 'The schedule set from this document (newest first: a live one, else with `withEnded=true` an ended one); null when none.' }),
    issuedFrom: z.object({ schedule: ScheduleSchema, date: IsoDateSchema }).nullable().openapi({ description: 'The schedule and date this document was issued for, when it came from a repeat; null otherwise.' }),
  })
  .openapi('DocumentRepeat', { description: `MUT-2219 (gaps): a document's repeat, both ways. ${SINCE}` });

const IdParamSchema = z.object({ scheduleId: z.string().uuid() });

export const timingOf = (s: RepeatScheduleRecord): RepeatTiming => ({
  interval: s.interval,
  day: s.day,
  firstDate: s.firstDate,
  end: endOf(s),
  dueFrom: s.dueFrom,
  pausedAt: s.pausedAt,
  endedAt: s.endedAt,
});
const endOf = (s: Pick<RepeatScheduleRecord, 'endKind' | 'endDate' | 'endCount'>): RepeatEnd => (s.endKind === 'DATE' && s.endDate ? { kind: 'date', date: s.endDate } : s.endKind === 'COUNT' && s.endCount ? { kind: 'count', count: s.endCount } : { kind: 'none' });
const endColumns = (end: RepeatEnd) => ({ endKind: end.kind === 'date' ? ('DATE' as const) : end.kind === 'count' ? ('COUNT' as const) : ('NONE' as const), endDate: end.kind === 'date' ? end.date : null, endCount: end.kind === 'count' ? end.count : null });
const doneOf = (rows: readonly RepeatOccurrenceRecord[] | undefined) => new Set((rows ?? []).map((o) => o.date));

/** One schedule date due in To issue (`origin: REPEAT`). */
export interface RepeatDueItem {
  schedule: RepeatScheduleRecord;
  date: IsoDate;
  overflow: number;
  /** The lines as typed (before VAT where they are), in the schedule's currency: the list's figure; the issue computes VAT at its date. */
  amountMinor: bigint;
}

/** The lines' total as typed: Σ quantity × price − line discounts − the document discount. */
function typedTotalMinor(s: RepeatScheduleRecord): bigint {
  const body = s.body as unknown as z.infer<typeof RepeatBodySchema>;
  const currency = s.currency as Currency;
  try {
    const lines = body.lines.reduce((sum, l) => {
      const [whole = '0', fraction = ''] = l.quantity.split('.');
      const milli = BigInt(whole) * 1000n + BigInt(fraction.padEnd(3, '0').slice(0, 3) || '0');
      return sum + (milli * parseAmount(l.unitPrice, currency, 'unitPrice')) / 1000n - (l.discount ? parseAmount(l.discount, currency, 'discount') : 0n);
    }, 0n);
    return lines - (body.discount ? parseAmount(body.discount, currency, 'discount') : 0n);
  } catch {
    return 0n;
  }
}

/**
 * MUT-2008: what the profile's schedules make due today, for To issue and Home. A schedule whose customer was archived
 * pauses itself (reason stored) and lists nothing. Off (REPEAT_DOCUMENTS) or issuing elsewhere: nothing.
 */
export async function repeatDueOf(store: LedgerStore, organization: Organization, now: Date): Promise<RepeatDueItem[]> {
  if (organization.issuesInvoicesElsewhere === true) return [];
  const schedules = (await store.repeatSchedules.list(organization.id, {})).filter((s) => !s.pausedAt);
  if (schedules.length === 0) return [];
  const today = todayFor(organization, now);
  const facts = await store.repeatSchedules.occurrencesOf(organization.id, schedules.map((s) => s.id));
  const out: RepeatDueItem[] = [];
  for (const s of schedules) {
    const customer = await store.customers.getById(organization.id, s.customerId);
    if (!customer || customer.status !== 'ACTIVE') {
      await store.repeatSchedules.update(organization.id, s.id, { pausedAt: now, pausedReason: 'CUSTOMER_ARCHIVED' }, now, null);
      continue;
    }
    const due = dueOccurrences(timingOf(s), doneOf(facts.get(s.id)), today);
    const amountMinor = typedTotalMinor(s);
    due.dates.forEach((date, i) => out.push({ schedule: s, date, overflow: i === 0 ? due.overflow : 0, amountMinor }));
  }
  return out.sort((a, b) => a.schedule.customerId.localeCompare(b.schedule.customerId) || a.date.localeCompare(b.date));
}

/** The To issue row of a repeat date, in the DueItem shape the list already sends (`entry.kind` repeat). */
export function serializeRepeatDue(i: RepeatDueItem) {
  return {
    kind: i.schedule.docType as 'TAX_INVOICE' | 'PAYMENT_REQUEST' | 'TAX_INVOICE_RECEIPT',
    entry: { kind: 'repeat' as const, id: i.schedule.id, number: '' },
    customerId: i.schedule.customerId,
    amount: formatMoney({ minor: i.amountMinor, currency: i.schedule.currency as Currency }),
    currency: i.schedule.currency as Currency,
    date: i.date,
    issuable: true,
    action: 'ISSUE' as const,
    reason: null,
    appliesToDocumentId: null,
    shareOf: null,
    hold: null,
    origin: 'REPEAT' as const,
    repeat: { scheduleId: i.schedule.id, date: i.date, overflow: i.overflow },
  };
}

/** The lines and settings of an issued document, as a repeat body. */
function bodyFromDocument(doc: IssuedDocumentRecord): z.infer<typeof RepeatBodySchema> {
  const currency = doc.currency as Currency;
  const money = (minor: bigint) => formatMoney({ minor, currency });
  const quantity = (milli: bigint) => {
    const fraction = (milli % 1000n).toString().padStart(3, '0').replace(/0+$/, '');
    return fraction ? `${milli / 1000n}.${fraction}` : String(milli / 1000n);
  };
  return {
    lines: doc.lines.map((l) => ({ description: l.description, kind: l.kind === 'GOODS' ? ('GOODS' as const) : ('SERVICE' as const), quantity: quantity(l.quantityMilli), unitPrice: money(l.unitPriceMinor), ...(l.discountMinor > 0n ? { discount: money(l.discountMinor) } : {}), pricesIncludeVat: l.pricesIncludeVat, ...(doc.vatRateBasisPoints > 0 && l.vatRateBasisPoints === 0 ? { vatExempt: true } : {}), ...copiedRate(doc, l) })),
    pricesIncludeVat: doc.pricesIncludeVat,
    ...(doc.discountMinor > 0n ? { discount: money(doc.discountMinor) } : {}),
    notes: doc.notes,
  };
}

export function registerRepeatRoutes(app: OpenAPIHono<AppEnv>, deps: RepeatRouteDeps): void {
  const { store, issuingProfile, audit } = deps;
  const off = () => new ApiError('NOT_FOUND', 'Not found');

  async function profile(c: Context<AppEnv>, access: 'read' | 'issue') {
    if (!(await featureOn(c, store, 'repeat_documents'))) throw off();
    return issuingProfile(c, access);
  }

  async function view(organization: Organization, s: RepeatScheduleRecord, now: Date) {
    const facts = await store.repeatSchedules.occurrencesOf(organization.id, [s.id]);
    const due = dueOccurrences(timingOf(s), doneOf(facts.get(s.id)), todayFor(organization, now));
    return {
      id: s.id,
      customerId: s.customerId,
      docType: s.docType as (typeof REPEAT_DOC_TYPES)[number],
      currency: s.currency,
      language: s.language as 'he' | 'ar' | 'en',
      customerOrderRef: s.customerOrderRef,
      body: s.body as unknown as z.infer<typeof RepeatBodySchema>,
      interval: s.interval,
      day: s.day,
      firstDate: s.firstDate,
      end: endOf(s),
      state: s.endedAt ? ('ENDED' as const) : s.pausedAt ? ('PAUSED' as const) : ('ACTIVE' as const),
      pausedReason: (s.pausedReason as 'PERSON' | 'CUSTOMER_ARCHIVED' | 'CANNOT_ISSUE' | null) ?? null,
      due: due.dates,
      overflow: due.overflow,
      next: due.next,
      version: s.version,
      createdAt: s.createdAt.toISOString(),
    };
  }

  async function scheduleOf(organization: Organization, id: string) {
    const s = await store.repeatSchedules.get(organization.id, id);
    if (!s) throw new ApiError('NOT_FOUND', 'No such schedule');
    return s;
  }

  const timingRefused = (error: string) => validationError(error, 'Check the repeat\'s dates', { field: error === 'END_INVALID' ? 'end' : error === 'DAY_INVALID' ? 'day' : error === 'INTERVAL_INVALID' ? 'interval' : 'firstDate' });

  app.openapi(
    createRoute({
      method: 'post',
      path: '/v1/repeat-schedules',
      tags: ['Issuing'],
      summary: 'Repeat a document on a schedule',
      description: `MUT-2008 (flag REPEAT_DOCUMENTS). From an issued document (\`fromDocumentId\`: a tax invoice, payment request or invoice-receipt with a customer) or a draft. Every ${REPEAT_INTERVALS.join(', ')} months on day 1-28 or the last (0), from \`firstDate\`, until a date, a count or never. It only proposes: each date shows in To issue; nothing is issued, numbered or sent by it. 422 NOT_REPEATABLE (a quote, receipt, credit note or a document without a customer), INTERVAL_INVALID, DAY_INVALID, FIRST_DATE_INVALID, END_INVALID. Who may issue. Audited as repeat_schedule.created. ${SINCE}`,
      security: SESSION,
      middleware: [requireScope('issuing:write')] as const,
      request: { body: jsonBody(CreateSchema) },
      responses: { 201: json('Made', ScheduleSchema), ...notFoundResponse, ...validationResponse, ...errorResponses },
    }),
    async (c) => {
      const organization = await profile(c, 'issue');
      const req = c.req.valid('json');
      if (!req.fromDocumentId === !req.draft) throw validationError('SOURCE_REQUIRED', 'Send fromDocumentId or a draft', { field: 'fromDocumentId' });
      const error = timingError(req);
      if (error) throw timingRefused(error);
      let source: Pick<RepeatScheduleRecord, 'customerId' | 'docType' | 'currency' | 'language' | 'customerOrderRef' | 'body'> & { fromDocumentId: string | null };
      if (req.fromDocumentId) {
        const doc = await store.issuing.getById(organization.id, req.fromDocumentId);
        if (!doc) throw new ApiError('NOT_FOUND', 'No such document', { field: 'fromDocumentId' });
        if (!(REPEAT_DOC_TYPES as readonly string[]).includes(doc.docType) || !doc.customerId) throw validationError('NOT_REPEATABLE', 'This document can\'t be repeated', { field: 'fromDocumentId' });
        source = { customerId: doc.customerId, docType: doc.docType, currency: doc.currency, language: doc.language, customerOrderRef: doc.customerOrderRef ?? null, body: bodyFromDocument(doc) as unknown as JsonObject, fromDocumentId: doc.id };
      } else {
        const d = req.draft!;
        const customer = await store.customers.getById(organization.id, d.customerId);
        if (!customer || customer.status !== 'ACTIVE') throw new ApiError('NOT_FOUND', 'No such customer', { field: 'draft.customerId' });
        source = { customerId: d.customerId, docType: d.docType, currency: d.currency, language: d.language, customerOrderRef: d.customerOrderRef || null, body: d.body as unknown as JsonObject, fromDocumentId: null };
      }
      const now = c.get('now')();
      const created = await store.repeatSchedules.create({ id: randomUUID(), organizationId: organization.id, ...source, interval: req.interval, day: req.day, firstDate: req.firstDate, ...endColumns(req.end), dueFrom: null, pausedAt: null, pausedReason: null, endedAt: null, createdByUserId: sessionAuth(c).user.id, createdAt: now });
      await audit(c, 'repeat_schedule.created', 'repeat_schedule', created.id, { docType: created.docType, interval: created.interval, end: req.end.kind });
      return c.json(await view(organization, created, now), 201);
    },
  );

  app.openapi(
    createRoute({
      method: 'get',
      path: '/v1/repeat-schedules',
      tags: ['Issuing'],
      summary: 'The profile\'s repeat schedules',
      description: `MUT-2008. Newest first, with what is due and the next date; \`customerId\` narrows; ended ones with \`withEnded=true\`. Accountants read. ${SINCE}`,
      security: SESSION,
      middleware: [requireScope('issuing:read')] as const,
      request: { query: z.object({ customerId: z.string().uuid().optional(), withEnded: z.enum(['true']).optional() }) },
      responses: { 200: json('The schedules', z.object({ items: z.array(ScheduleSchema) })), ...notFoundResponse, ...errorResponses },
    }),
    async (c) => {
      const organization = await profile(c, 'read');
      const q = c.req.valid('query');
      const rows = await store.repeatSchedules.list(organization.id, { ...(q.customerId ? { customerId: q.customerId } : {}), withEnded: q.withEnded === 'true' });
      const now = c.get('now')();
      return c.json({ items: await Promise.all(rows.map((s) => view(organization, s, now))) }, 200);
    },
  );

  app.openapi(
    createRoute({
      method: 'get',
      path: '/v1/issued-documents/{documentId}/repeat',
      tags: ['Issuing'],
      summary: "A document's repeat schedule",
      description: `MUT-2219 (gaps, flag REPEAT_DOCUMENTS). The schedule of THIS document: \`schedule\` is the one set from it (null when none; ended ones only with \`withEnded=true\`), \`issuedFrom\` the schedule and date it was issued for when it came from a repeat. 404 for an unknown document. Accountants read. ${SINCE}`,
      security: SESSION,
      middleware: [requireScope('issuing:read')] as const,
      request: { params: IssuedDocumentIdParamSchema, query: z.object({ withEnded: z.enum(['true']).optional() }) },
      responses: { 200: json("The document's repeat", DocumentRepeatSchema), ...notFoundResponse, ...errorResponses },
    }),
    async (c) => {
      const organization = await profile(c, 'read');
      const { documentId } = c.req.valid('param');
      if (!(await store.issuing.getById(organization.id, documentId))) throw new ApiError('NOT_FOUND', 'No such document');
      const withEnded = c.req.valid('query').withEnded === 'true';
      const all = await store.repeatSchedules.list(organization.id, { withEnded: true });
      const now = c.get('now')();
      const own = all.find((s) => s.fromDocumentId === documentId && (withEnded || s.endedAt === null)) ?? null;
      const facts = await store.repeatSchedules.occurrencesOf(organization.id, all.map((s) => s.id));
      const hit = all.flatMap((s) => (facts.get(s.id) ?? []).filter((o) => o.documentId === documentId).map((o) => ({ s, date: o.date })))[0];
      return c.json({ schedule: own ? await view(organization, own, now) : null, issuedFrom: hit ? { schedule: await view(organization, hit.s, now), date: hit.date } : null }, 200);
    },
  );

  app.openapi(
    createRoute({
      method: 'get',
      path: '/v1/repeat-schedules/{scheduleId}',
      tags: ['Issuing'],
      summary: 'One repeat schedule',
      description: `MUT-2008. ETag carries its version (PATCH takes If-Match). ${SINCE}`,
      security: SESSION,
      middleware: [requireScope('issuing:read')] as const,
      request: { params: IdParamSchema },
      responses: { 200: json('The schedule', ScheduleSchema), ...notFoundResponse, ...errorResponses },
    }),
    async (c) => {
      const organization = await profile(c, 'read');
      const s = await scheduleOf(organization, c.req.valid('param').scheduleId);
      c.header('ETag', `"${s.version}"`);
      return c.json(await view(organization, s, c.get('now')()), 200);
    },
  );

  app.openapi(
    createRoute({
      method: 'patch',
      path: '/v1/repeat-schedules/{scheduleId}',
      tags: ['Issuing'],
      summary: 'Change a repeat schedule',
      description: `MUT-2008. The lines (body), interval, day or end. If-Match with its version (409 VERSION_MISMATCH otherwise). Dates already issued or skipped stay as they are. Audited as repeat_schedule.changed. ${SINCE}`,
      security: SESSION,
      middleware: [requireScope('issuing:write'), ifMatch()] as const,
      request: { params: IdParamSchema, body: jsonBody(PatchSchema) },
      responses: { 200: json('Changed', ScheduleSchema), ...notFoundResponse, ...validationResponse, ...conflictResponse, ...errorResponses },
    }),
    async (c) => {
      const organization = await profile(c, 'issue');
      const s = await scheduleOf(organization, c.req.valid('param').scheduleId);
      const p = c.req.valid('json');
      const timing = { interval: p.interval ?? s.interval, day: p.day ?? s.day, firstDate: s.firstDate, end: p.end ?? endOf(s) };
      const error = timingError(timing);
      if (error) throw timingRefused(error);
      const now = c.get('now')();
      const result = await store.repeatSchedules.update(organization.id, s.id, { ...(p.body ? { body: p.body as unknown as JsonObject } : {}), ...(p.interval !== undefined ? { interval: p.interval } : {}), ...(p.day !== undefined ? { day: p.day } : {}), ...(p.end ? endColumns(p.end) : {}) }, now, c.get('expectedVersion') ?? null);
      if (result.kind === 'not_found') throw new ApiError('NOT_FOUND', 'No such schedule');
      if (result.kind === 'version_mismatch') throw new ApiError('CONFLICT', 'The schedule changed since you read it', { reason: 'VERSION_MISMATCH', currentVersion: result.schedule.version });
      const change = p.body ? 'lines' : p.end ? 'end' : p.interval !== undefined ? 'interval' : 'day';
      await audit(c, 'repeat_schedule.changed', 'repeat_schedule', s.id, { change });
      return c.json(await view(organization, result.schedule, now), 200);
    },
  );

  for (const action of ['pause', 'resume', 'end'] as const) {
    app.openapi(
      createRoute({
        method: 'post',
        path: `/v1/repeat-schedules/{scheduleId}/${action}`,
        tags: ['Issuing'],
        summary: action === 'pause' ? 'Pause a repeat schedule' : action === 'resume' ? 'Resume a repeat schedule' : 'End a repeat schedule',
        description:
          action === 'pause'
            ? `MUT-2008. Nothing is due while paused. ${SINCE}`
            : action === 'resume'
              ? `MUT-2008. Due again from today: the dates of the pause are not owed afterwards. ${SINCE}`
              : `MUT-2008. For good; its issued documents stay. ${SINCE}`,
        security: SESSION,
        middleware: [requireScope('issuing:write')] as const,
        request: { params: IdParamSchema },
        responses: { 200: json('Done', ScheduleSchema), ...notFoundResponse, ...conflictResponse, ...errorResponses },
      }),
      async (c) => {
        const organization = await profile(c, 'issue');
        const s = await scheduleOf(organization, c.req.valid('param').scheduleId);
        if (s.endedAt) throw new ApiError('CONFLICT', 'This schedule has ended', { reason: 'REPEAT_ENDED' });
        const now = c.get('now')();
        const patch = action === 'pause' ? { pausedAt: now, pausedReason: 'PERSON' } : action === 'resume' ? { pausedAt: null, pausedReason: null, dueFrom: todayFor(organization, now) } : { endedAt: now };
        const result = await store.repeatSchedules.update(organization.id, s.id, patch, now, null);
        if (result.kind !== 'updated') throw new ApiError('NOT_FOUND', 'No such schedule');
        await audit(c, `repeat_schedule.${action === 'end' ? 'ended' : action === 'pause' ? 'paused' : 'resumed'}`, 'repeat_schedule', s.id);
        return c.json(await view(organization, result.schedule, now), 200);
      },
    );
  }

  app.openapi(
    createRoute({
      method: 'post',
      path: '/v1/repeat-schedules/{scheduleId}/skip',
      tags: ['Issuing'],
      summary: 'Skip one date of a repeat schedule',
      description: `MUT-2008. The date leaves To issue and the next one follows (a skip advances like an issue). 422 REPEAT_DATE_INVALID for a date that is not one of its dates or is after today; 409 REPEAT_ALREADY_ISSUED (\`documentId\`) when it has its document. ${SINCE}`,
      security: SESSION,
      middleware: [requireScope('issuing:write')] as const,
      request: { params: IdParamSchema, body: jsonBody(z.object({ date: IsoDateSchema }).strict().openapi('SkipRepeatRequest')) },
      responses: { 200: json('Skipped', ScheduleSchema), ...notFoundResponse, ...validationResponse, ...conflictResponse, ...errorResponses },
    }),
    async (c) => {
      const organization = await profile(c, 'issue');
      const s = await scheduleOf(organization, c.req.valid('param').scheduleId);
      const { date } = c.req.valid('json');
      const now = c.get('now')();
      if (!isOccurrence(timingOf(s), date) || date > todayFor(organization, now)) throw validationError('REPEAT_DATE_INVALID', 'Not one of this schedule\'s dates', { field: 'date' });
      const result = await store.repeatSchedules.skip({ organizationId: organization.id, scheduleId: s.id, date, at: now });
      if (result.kind === 'issued') throw new ApiError('CONFLICT', 'This date was already issued', { reason: 'REPEAT_ALREADY_ISSUED', documentId: result.documentId });
      await endIfFinished(organization, s, now);
      await audit(c, 'repeat_schedule.skipped', 'repeat_schedule', s.id, { date });
      return c.json(await view(organization, (await store.repeatSchedules.get(organization.id, s.id))!, now), 200);
    },
  );

  /** A schedule with an end whose every date is done ends itself. */
  async function endIfFinished(organization: Organization, s: RepeatScheduleRecord, now: Date) {
    const facts = await store.repeatSchedules.occurrencesOf(organization.id, [s.id]);
    if (finished(timingOf(s), doneOf(facts.get(s.id)))) await store.repeatSchedules.update(organization.id, s.id, { endedAt: now }, now, null);
  }

  app.openapi(
    createRoute({
      method: 'get',
      path: '/v1/repeat-schedules/{scheduleId}/issue-start',
      tags: ['Issuing'],
      summary: 'What the issue drawer starts with for one date',
      description: `MUT-2008. The body for POST /v1/issued-documents: the schedule's type, customer, currency, language, order number and lines, \`documentDate\` the date (or today when \`late=today\`), and \`fromRepeat\`. The VAT rate and the allocation rules are those of the issue date, applied by the issue. 422 REPEAT_DATE_INVALID; 422 REPEAT_BODY_INVALID when the stored lines no longer pass the issue's checks. Writes nothing. ${SINCE}`,
      security: SESSION,
      middleware: [requireScope('issuing:write')] as const,
      request: { params: IdParamSchema, query: z.object({ date: IsoDateSchema, late: z.enum(['date', 'today']).optional().openapi({ description: 'A date in the past: date (default) keeps it, today dates the document today.' }) }) },
      responses: { 200: json('The starting body', z.object({}).passthrough().openapi('RepeatIssueStart')), ...notFoundResponse, ...validationResponse, ...errorResponses },
    }),
    async (c) => {
      const organization = await profile(c, 'issue');
      const s = await scheduleOf(organization, c.req.valid('param').scheduleId);
      const q = c.req.valid('query');
      if (!isOccurrence(timingOf(s), q.date)) throw validationError('REPEAT_DATE_INVALID', 'Not one of this schedule\'s dates', { field: 'date' });
      const body = RepeatBodySchema.safeParse(s.body);
      if (!body.success) throw validationError('REPEAT_BODY_INVALID', 'The repeated lines need a fix before issuing', { field: 'body' });
      const today = todayFor(organization, c.get('now')());
      const start = {
        docType: s.docType,
        documentDate: q.late === 'today' && q.date < today ? today : q.date,
        currency: s.currency,
        language: s.language,
        customerId: s.customerId,
        ...(s.customerOrderRef ? { customerOrderRef: s.customerOrderRef } : {}),
        ...body.data,
        fromRepeat: { scheduleId: s.id, date: q.date },
      };
      // Plain JSON (no undefined members), as POST /v1/issued-documents takes it.
      return c.json(JSON.parse(JSON.stringify(start)) as Record<string, string>, 200);
    },
  );
}

/** The issue route's check of `fromRepeat` (before anything is numbered): the flag, the schedule, its date, and the body matches. */
export async function assertRepeatIssue(c: Context<AppEnv>, store: LedgerStore, organization: Organization, body: { docType: string; customerId?: string | null | undefined; currency: string; fromRepeat?: { scheduleId: string; date: string } | undefined; fromEntry?: unknown; fromQuote?: unknown; originalId?: unknown }): Promise<void> {
  const from = body.fromRepeat;
  if (!from) return;
  if (!(await featureOn(c, store, 'repeat_documents'))) throw validationError('FEATURE_OFF', 'Repeating documents is not available yet', { field: 'fromRepeat' });
  if (body.fromEntry || body.fromQuote || body.originalId) throw validationError('FIELD_NOT_ALLOWED_FOR_TYPE', 'A repeat date is issued on its own', { field: 'fromRepeat' });
  const s = await store.repeatSchedules.get(organization.id, from.scheduleId);
  if (!s) throw new ApiError('NOT_FOUND', 'No such schedule', { field: 'fromRepeat.scheduleId' });
  if (s.endedAt) throw new ApiError('CONFLICT', 'This schedule has ended', { reason: 'REPEAT_ENDED' });
  if (!isOccurrence(timingOf(s), from.date)) throw validationError('REPEAT_DATE_INVALID', 'Not one of this schedule\'s dates', { field: 'fromRepeat.date' });
  const field = s.docType !== body.docType ? 'docType' : s.customerId !== (body.customerId ?? null) ? 'customerId' : s.currency !== body.currency ? 'currency' : null;
  if (field) throw validationError('REPEAT_MISMATCH', 'The document must be the schedule\'s type, customer and currency', { field });
}

/** After an issue from a schedule: a schedule whose every date is done ends itself. */
export async function afterRepeatIssue(store: LedgerStore, organization: Organization, scheduleId: string, now: Date): Promise<void> {
  const s = await store.repeatSchedules.get(organization.id, scheduleId);
  if (!s || s.endedAt) return;
  const facts = await store.repeatSchedules.occurrencesOf(organization.id, [s.id]);
  if (finished(timingOf(s), doneOf(facts.get(s.id)))) await store.repeatSchedules.update(organization.id, s.id, { endedAt: now }, now, null);
}

export { LAST_DAY };
