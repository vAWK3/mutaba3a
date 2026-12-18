import { createRoute, OpenAPIHono, z } from '@hono/zod-openapi';
import { featureOn } from '../feature-grants.js';
import type { Context } from 'hono';
import { parseAmount } from '../agreements/compose.js';
import { requireScope, sessionAuth, type AppEnv } from '../auth/middleware.js';
import { nextPlanFor, planLimitError } from '../billing/plan-limit.js';
import { ApiError } from '../errors.js';
import { ifMatch } from '../if-match.js';
import { MAX_UNIT_LENGTH } from '../issuing/types.js';
import { formatMoney, type Currency } from '../money.js';
import type { LedgerStore, NewSavedItem, SavedItemRecord } from '../repositories/ports.js';
import { AmountSchema, CurrencySchema, ErrorEnvelopeSchema, IfMatchHeaderSchema } from '../schemas.js';
import { nameKeysOf, SAVED_ITEM_LANGUAGES, SAVED_ITEM_NAME_MAX, savedItemSearchTerm, searchTextOf } from '../saved-items/keys.js';
import { stockLimitOf } from '../usage/caps.js';
import { usageStampFor } from '../usage/plan-of.js';
import { issuingProfileOf } from './issuing.js';
import { conflictResponse, errorResponses, notFoundResponse, validationResponse } from './shared.js';

/**
 * MUT-2007 (epic MUT-2005): a profile's saved items for document lines. A copy, never a reference: an issued line keeps its
 * own text and prices (the issue route copies; the item only counts its use). Archived, never deleted. The VAT rate is not
 * stored here: it stays dated and is read on the document's date. Dark behind SAVED_ITEMS (404 off).
 */
const SESSION_OR_KEY = [{ session: [] }, { deviceSession: [] }];
const jsonBody = <T>(schema: T) => ({ required: true as const, content: { 'application/json': { schema } } });
const nameText = z.string().trim().min(1).max(SAVED_ITEM_NAME_MAX);

const NamesSchema = z
  .object({ ar: nameText.optional(), en: nameText.optional(), he: nameText.optional() })
  .strict()
  .refine((n) => SAVED_ITEM_LANGUAGES.some((l) => n[l] !== undefined), { message: 'At least one name' })
  .openapi('SavedItemNames', { description: 'The item’s name in each document language it has; at least one, up to 200 characters each. A line shows the document’s language, else any name the item has.' });

const ItemFieldsShape = {
  kind: z.enum(['GOODS', 'SERVICE']),
  unitPrice: AmountSchema,
  currency: CurrencySchema,
  pricesIncludeVat: z.boolean().optional().openapi({ description: 'Whether the price includes VAT. Default false.' }),
  vatExempt: z.boolean().optional().openapi({ description: 'The line is VAT-exempt. Default false; the rate itself is never stored on the item.' }),
  unit: z.string().trim().min(1).max(MAX_UNIT_LENGTH).nullable().optional(),
};

const SavedItemSchema = z
  .object({
    id: z.string().uuid(),
    names: NamesSchema,
    kind: z.enum(['GOODS', 'SERVICE']),
    unitPrice: AmountSchema,
    currency: CurrencySchema,
    pricesIncludeVat: z.boolean(),
    vatExempt: z.boolean(),
    unit: z.string().nullable(),
    archivedAt: z.string().datetime().nullable(),
    useCount: z.number().int(),
    lastUsedAt: z.string().datetime().nullable(),
    version: z.number().int(),
  })
  .openapi('SavedItem');

const CreateSavedItemSchema = z
  .union([
    z.object({ names: NamesSchema, ...ItemFieldsShape }).strict(),
    z
      .object({
        fromLine: z
          .object({ description: z.string().trim().min(1).max(SAVED_ITEM_NAME_MAX), language: z.enum(SAVED_ITEM_LANGUAGES), ...ItemFieldsShape })
          .strict()
          .openapi({ description: '"Save this line": the typed description becomes the name in the document’s language; price, currency, kind, unit and VAT setting come with it.' }),
      })
      .strict(),
  ])
  .openapi('CreateSavedItemRequest');

const UpdateSavedItemSchema = z
  .object({ names: NamesSchema.optional(), kind: ItemFieldsShape.kind.optional(), unitPrice: AmountSchema.optional(), currency: CurrencySchema.optional(), pricesIncludeVat: z.boolean().optional(), vatExempt: z.boolean().optional(), unit: ItemFieldsShape.unit })
  .strict()
  .openapi('UpdateSavedItemRequest');

const ListQuerySchema = z.object({
  q: z.string().trim().max(100).optional(),
  currency: CurrencySchema.optional(),
  includeArchived: z.enum(['true', 'false']).optional(),
  limit: z.coerce.number().int().min(1).max(200).optional(),
});
const IdParamSchema = z.object({ itemId: z.string().uuid() });

export function serializeSavedItem(r: SavedItemRecord) {
  return {
    id: r.id,
    names: r.names,
    kind: r.kind,
    unitPrice: formatMoney({ minor: r.unitPriceMinor, currency: r.currency as Currency }),
    currency: r.currency as Currency,
    pricesIncludeVat: r.pricesIncludeVat,
    vatExempt: r.vatExempt,
    unit: r.unit,
    archivedAt: r.archivedAt?.toISOString() ?? null,
    useCount: r.useCount,
    lastUsedAt: r.lastUsedAt?.toISOString() ?? null,
    version: r.version,
  };
}

export function savedItemRoutes(store: LedgerStore): OpenAPIHono<AppEnv> {
  const app = new OpenAPIHono<AppEnv>();
  const exists = (item: SavedItemRecord) => new ApiError('CONFLICT', 'This item is already saved', { reason: 'SAVED_ITEM_EXISTS', id: item.id });

  async function gate(c: Context<AppEnv>, access: 'read' | 'issue') {
    if (!(await featureOn(c, store, 'saved_items'))) throw new ApiError('NOT_FOUND', 'Not found');
    return issuingProfileOf(store, c, access);
  }

  /** The profile's `savedItemsMax` (plan data), refused before writing when full. */
  async function capOf(c: Context<AppEnv>, organization: Awaited<ReturnType<typeof gate>>, now: Date) {
    const { user } = sessionAuth(c);
    const stamp = await usageStampFor(store, { organization, principal: { kind: 'session', sessionKind: null, delegated: false }, actorUserId: user.id }, now);
    return { cap: stockLimitOf(stamp.plan, 'savedItemsMax', stamp.limits), stamp };
  }

  function itemOf(body: z.infer<typeof CreateSavedItemSchema>): NewSavedItem {
    const fields = 'fromLine' in body ? body.fromLine : body;
    const names = 'fromLine' in body ? { [body.fromLine.language]: body.fromLine.description } : body.names;
    const unit = fields.unit ?? null;
    return {
      names,
      nameKeys: nameKeysOf(names),
      searchText: searchTextOf(names, unit),
      kind: fields.kind,
      unitPriceMinor: parseAmount(fields.unitPrice, fields.currency as Currency, 'unitPrice'),
      currency: fields.currency,
      pricesIncludeVat: fields.pricesIncludeVat ?? false,
      vatExempt: fields.vatExempt ?? false,
      unit,
    };
  }

  app.openapi(
    createRoute({
      method: 'get',
      path: '/v1/saved-items',
      tags: ['Issuing'],
      summary: 'The profile’s saved items (MUT-2007)',
      description: 'Live items, ranked by last used, then use count; `q` searches every name and the unit (accents, alef forms and taa marbuta folded), `currency` narrows, `includeArchived=true` adds archived ones. Accountants with issuing access read. 404 while SAVED_ITEMS is off.',
      security: SESSION_OR_KEY,
      middleware: [requireScope('issuing:read')] as const,
      request: { query: ListQuerySchema },
      responses: { 200: { description: 'The items', content: { 'application/json': { schema: z.object({ items: z.array(SavedItemSchema) }) } } }, ...notFoundResponse, ...validationResponse, ...errorResponses },
    }),
    async (c) => {
      const organization = await gate(c, 'read');
      const q = c.req.valid('query');
      const search = q.q ? savedItemSearchTerm(q.q) : undefined;
      const rows = await store.savedItems.list(organization.id, { ...(search ? { search } : {}), ...(q.currency ? { currency: q.currency } : {}), includeArchived: q.includeArchived === 'true' }, q.limit ?? 100);
      return c.json({ items: rows.map(serializeSavedItem) }, 200);
    },
  );

  app.openapi(
    createRoute({
      method: 'post',
      path: '/v1/saved-items',
      tags: ['Issuing'],
      summary: 'Save an item, or save a typed line (MUT-2007)',
      description: 'Either the item’s fields or `fromLine`. The same normalised name, currency and price as a live item answers 409 SAVED_ITEM_EXISTS with its id (the client offers to use it). Over the plan’s `savedItemsMax`: 409 PLAN_LIMIT (limit savedItems). Who may issue may save.',
      security: SESSION_OR_KEY,
      middleware: [requireScope('issuing:write')] as const,
      request: { body: jsonBody(CreateSavedItemSchema) },
      responses: { 201: { description: 'Saved', content: { 'application/json': { schema: SavedItemSchema } } }, ...conflictResponse, ...notFoundResponse, ...validationResponse, ...errorResponses },
    }),
    async (c) => {
      const organization = await gate(c, 'issue');
      const now = c.get('now')();
      const { user } = sessionAuth(c);
      const { cap, stamp } = await capOf(c, organization, now);
      const result = await store.savedItems.create(organization.id, itemOf(c.req.valid('json')), user.id, cap, now);
      if (result.kind === 'exists') throw exists(result.item);
      if (result.kind === 'cap') throw planLimitError({ limit: 'savedItems', plan: stamp.plan, nextPlan: nextPlanFor(stamp.plan), canUpgrade: c.get('planCheckout') ?? false, used: result.used, cap: cap ?? result.used });
      return c.json(serializeSavedItem(result.item), 201);
    },
  );

  app.openapi(
    createRoute({
      method: 'patch',
      path: '/v1/saved-items/{itemId}',
      tags: ['Issuing'],
      summary: 'Change a saved item (MUT-2007, If-Match)',
      description: 'Changes the item only, never a document already issued. 409 CONFLICT / VERSION_MISMATCH when the version is stale; 409 SAVED_ITEM_EXISTS when the change makes it the same as another live item.',
      security: SESSION_OR_KEY,
      middleware: [requireScope('issuing:write'), ifMatch()] as const,
      request: { params: IdParamSchema, headers: IfMatchHeaderSchema, body: jsonBody(UpdateSavedItemSchema) },
      responses: { 200: { description: 'Changed', content: { 'application/json': { schema: SavedItemSchema } } }, ...conflictResponse, ...notFoundResponse, ...validationResponse, ...errorResponses },
    }),
    async (c) => {
      const organization = await gate(c, 'issue');
      const body = c.req.valid('json');
      const current = await store.savedItems.getById(organization.id, c.req.valid('param').itemId);
      if (!current) throw new ApiError('NOT_FOUND', 'No such item');
      const currency = body.currency ?? current.currency;
      const names = body.names ?? current.names;
      const unit = body.unit === undefined ? current.unit : body.unit;
      const patch: Partial<NewSavedItem> = {
        names,
        nameKeys: nameKeysOf(names),
        searchText: searchTextOf(names, unit),
        currency,
        unit,
        ...(body.kind ? { kind: body.kind } : {}),
        ...(body.unitPrice !== undefined || body.currency ? { unitPriceMinor: parseAmount(body.unitPrice ?? formatMoney({ minor: current.unitPriceMinor, currency: current.currency as Currency }), currency as Currency, 'unitPrice') } : {}),
        ...(body.pricesIncludeVat !== undefined ? { pricesIncludeVat: body.pricesIncludeVat } : {}),
        ...(body.vatExempt !== undefined ? { vatExempt: body.vatExempt } : {}),
      };
      const result = await store.savedItems.update(organization.id, current.id, c.get('expectedVersion'), patch, c.get('now')());
      if (result.kind === 'not_found') throw new ApiError('NOT_FOUND', 'No such item');
      if (result.kind === 'conflict') throw new ApiError('CONFLICT', 'This item changed since you read it', { reason: 'VERSION_MISMATCH', version: result.item.version });
      if (result.kind === 'exists') throw exists(result.item);
      return c.json(serializeSavedItem(result.item), 200);
    },
  );

  for (const action of ['archive', 'restore'] as const) {
    app.openapi(
      createRoute({
        method: 'post',
        path: `/v1/saved-items/{itemId}/${action}`,
        tags: ['Issuing'],
        summary: action === 'archive' ? 'Archive a saved item (MUT-2007): never deleted' : 'Bring an archived item back (MUT-2007)',
        description: action === 'archive' ? 'Leaves the picker; documents already issued are untouched. A repeat answers the item as it is.' : 'Back in the picker. Over the plan’s `savedItemsMax`: 409 PLAN_LIMIT.',
        security: SESSION_OR_KEY,
        middleware: [requireScope('issuing:write')] as const,
        request: { params: IdParamSchema },
        responses: { 200: { description: 'The item', content: { 'application/json': { schema: SavedItemSchema } } }, 409: { description: 'PLAN_LIMIT', content: { 'application/json': { schema: ErrorEnvelopeSchema } } }, ...notFoundResponse, ...errorResponses },
      }),
      async (c) => {
        const organization = await gate(c, 'issue');
        const now = c.get('now')();
        const current = await store.savedItems.getById(organization.id, c.req.valid('param').itemId);
        if (!current) throw new ApiError('NOT_FOUND', 'No such item');
        if (action === 'restore' && current.archivedAt) {
          const { cap, stamp } = await capOf(c, organization, now);
          const used = await store.savedItems.countLive(organization.id);
          if (cap !== null && used >= cap) throw planLimitError({ limit: 'savedItems', plan: stamp.plan, nextPlan: nextPlanFor(stamp.plan), canUpgrade: c.get('planCheckout') ?? false, used, cap });
        }
        const item = await store.savedItems.setArchived(organization.id, current.id, action === 'archive', now);
        if (!item) throw new ApiError('NOT_FOUND', 'No such item');
        return c.json(serializeSavedItem(item), 200);
      },
    );
  }

  return app;
}
