import { createRoute, OpenAPIHono } from '@hono/zod-openapi';
import type { Context } from 'hono';
import { requireScope, sessionAuth, type AppEnv } from '../auth/middleware.js';
import { ApiError } from '../errors.js';
import { CATEGORY_GROUPS, resolveGroupAndIcon } from '../expenses/category-groups.js';
import { categoryNameKey } from '../expenses/names.js';
import { displayCategoryNames, presetEntry, presetFor, presetInput, presetKeyForName } from '../expenses/presets.js';
import { OFFERABLE_KEYS, offersFor, TEMPLATES } from '../expenses/templates.js';
import { profileTypeOf } from '../personal-profile.js';
import { idempotent } from '../idempotency.js';
import { ifMatch } from '../if-match.js';
import { UniqueViolation } from '../repositories/memory.js';
import type { ExpenseCategoryChanges, ExpenseCategoryChangesResult, ExpenseCategoryRecord, JsonObject, LedgerStore, Organization, UpdateExpenseCategoryPatch, UserLocale } from '../repositories/ports.js';
import {
  ApplyCategoryOffersRequestSchema,
  CategoryChangesSchema,
  CategoryOffersSchema,
  CreateExpenseCategoryRequestSchema,
  ExpenseCategoryIdParamSchema,
  ExpenseCategoryListSchema,
  ExpenseCategorySchema,
  IfMatchHeaderSchema,
  ListExpenseCategoriesQuerySchema,
  ReviewCategoriesRequestSchema,
  UpdateExpenseCategoryRequestSchema,
} from '../schemas.js';
import { serializeExpenseCategory } from '../serializers.js';
import { conflictResponse, errorResponses, IdempotencyHeaderSchema, notFoundResponse, requestLanguage, validationResponse, versionMismatch } from './shared.js';
import { PERSON_OR_MALAFAT } from './security.js';

const jsonBody = <T>(schema: T) => ({ required: true as const, content: { 'application/json': { schema } } });
const categoryJson = { content: { 'application/json': { schema: ExpenseCategorySchema } } };

/**
 * /v1/expense-categories — a hosted profile's categories (MUT-42 D2), as the
 * offline ExpenseCategory. The first list on a profile with none seeds a
 * preset in the user's language, as SYSTEM: law-firm where Malafat is the
 * writer of record, personal on a PERSONAL profile, general on a BUSINESS one
 * or any other firm. Archived, never deleted — except that changing a profile's
 * type replaces them all (MUT-182, PATCH /v1/profiles/{id}).
 *
 * MUT-464: every answer shows a seeded category in the request's language (`requestLanguage`), whatever language
 * it was seeded in; the stored name never changes.
 */
export function expenseCategoryRoutes(store: LedgerStore): OpenAPIHono<AppEnv> {
  const app = new OpenAPIHono<AppEnv>();

  function audit(c: Context<AppEnv>, action: string, entityId: string | null, metadata: JsonObject) {
    const auth = sessionAuth(c);
    return store.audit.append({ organizationId: auth.organization.id, actorType: 'USER', actorId: auth.user.id, action, entityType: 'expense_category', entityId, metadata, requestId: c.get('requestId') });
  }

  /** One category as the viewer reads it: whether it follows the language depends on the rest of the profile's list. */
  async function displayed(organizationId: string, record: ExpenseCategoryRecord, lang: UserLocale) {
    if (presetKeyForName(record.name) === null) return { ...record, presetKey: null };
    const all = await store.expenseCategories.list(organizationId, { includeArchived: true });
    return displayCategoryNames(all.map((r) => (r.id === record.id ? record : r)), lang).find((r) => r.id === record.id)!;
  }

  app.openapi(
    createRoute({
      method: 'get',
      path: '/v1/expense-categories',
      tags: ['Expenses'],
      summary: 'The profile’s expense categories, in creation order',
      description: 'Names of seeded categories follow Accept-Language (ar or en, else the signed-in user’s language); names people typed show as typed. The first call on a profile with no categories seeds a preset in the signed-in user’s language: the law-firm preset when Malafat records the profile’s income, the personal preset on a PERSONAL profile, the general one on a BUSINESS profile or any other organization. Archived categories only with includeArchived=true.',
      security: PERSON_OR_MALAFAT,
      middleware: [requireScope('expenses:read')] as const,
      request: { query: ListExpenseCategoriesQuerySchema },
      responses: { 200: { description: 'Categories', content: { 'application/json': { schema: ExpenseCategoryListSchema } } }, ...validationResponse, ...errorResponses },
    }),
    async (c) => {
      const { organization, access } = sessionAuth(c);
      // MUT-559: an accountant only reads; the preset is seeded on the owner's first read, in the owner's language.
      if (access !== 'accountant') await seedIfEmpty(c);
      // The whole list, archived too, decides which row of a cross-language pair follows the language.
      const all = await displayedAll(organization.id, requestLanguage(c));
      const items = c.req.valid('query').includeArchived === 'true' ? all : all.filter((r) => r.archivedAt === null);
      const counts = await store.expenses.countsByCategory(organization.id, {});
      const lang = requestLanguage(c);
      return c.json({ items: items.map((r) => serializeExpenseCategory(r, lang, counts[r.id] ?? 0)) }, 200);
    },
  );

  app.openapi(
    createRoute({
      method: 'post',
      path: '/v1/expense-categories',
      tags: ['Expenses'],
      summary: 'Add an expense category',
      description: '409 CATEGORY_NAME_TAKEN when the profile already has the name in any letter case, or has the seeded category it names in the other language; `details.existingId` is that category (MUT-2136, since 1.475.0-mut2136), so a picker selects it instead. `groupKey` puts it under a group (else its preset entry\'s, else Other).',
      security: PERSON_OR_MALAFAT,
      middleware: [requireScope('expenses:write'), idempotent(store, 'expense-categories.create')] as const,
      request: { headers: IdempotencyHeaderSchema, body: jsonBody(CreateExpenseCategoryRequestSchema) },
      responses: { 201: { description: 'Added', ...categoryJson }, ...conflictResponse, ...validationResponse, ...errorResponses },
    }),
    async (c) => {
      const { organization } = sessionAuth(c);
      const body = c.req.valid('json');
      const category = await nameTaken(organization.id, body.name, () => store.expenseCategories.create(organization.id, { name: body.name, color: body.color ?? null, groupKey: body.groupKey ?? null }, c.get('now')()));
      await audit(c, 'expense_category.created', category.id, { name: category.name, ...(body.groupKey ? { groupKey: body.groupKey } : {}) });
      const lang = requestLanguage(c);
      return c.json(serializeExpenseCategory(await displayed(organization.id, category, lang), lang), 201);
    },
  );

  app.openapi(
    createRoute({
      method: 'patch',
      path: '/v1/expense-categories/{categoryId}',
      tags: ['Expenses'],
      summary: 'Rename, recolour, archive or restore a category (optimistic, If-Match)',
      description: 'An archived category stays on the expenses that have it but cannot be newly chosen.',
      security: PERSON_OR_MALAFAT,
      middleware: [requireScope('expenses:write'), ifMatch()] as const,
      request: { params: ExpenseCategoryIdParamSchema, headers: IfMatchHeaderSchema, body: jsonBody(UpdateExpenseCategoryRequestSchema) },
      responses: { 200: { description: 'Changed', ...categoryJson }, ...notFoundResponse, ...conflictResponse, ...validationResponse, ...errorResponses },
    }),
    async (c) => {
      const { organization } = sessionAuth(c);
      const body = c.req.valid('json');
      const patch: UpdateExpenseCategoryPatch = {};
      if (body.name !== undefined) patch.name = body.name;
      if (body.color !== undefined) patch.color = body.color;
      if (body.archived !== undefined) patch.archived = body.archived;
      const result = await nameTaken(organization.id, body.name ?? null, () => store.expenseCategories.update(organization.id, c.req.valid('param').categoryId, c.get('expectedVersion'), patch, c.get('now')()));
      if (result.kind === 'not_found') throw new ApiError('NOT_FOUND', 'No such category');
      if (result.kind === 'stale') throw versionMismatch(result.record.version);
      await audit(c, 'expense_category.updated', result.record.id, { fields: Object.keys(patch), version: result.record.version });
      const lang = requestLanguage(c);
      return c.json(serializeExpenseCategory(await displayed(organization.id, result.record, lang), lang), 200);
    },
  );

  // ---- MUT-2136 (ADR-647): templates, offers and the categories review ---------------------------------------------

  app.openapi(
    createRoute({
      method: 'get',
      path: '/v1/expense-categories/offers',
      tags: ['Expenses'],
      summary: 'What each template would add, restore or switch off on this business profile',
      description:
        'Per template (general, wholesale, services, farm_livestock): `add` the entries the profile has in no language or wording, `restore` those it has only archived, `off` the live entries that don\'t fit the template and no expense uses. An existing business sees Employee expenses under general. Business profiles only (404 on a personal one); 403 READ_ONLY_PROFILE for an accountant. Since 1.475.0-mut2136.',
      security: PERSON_OR_MALAFAT,
      middleware: [requireScope('expenses:write')] as const,
      responses: { 200: { description: 'Offers', content: { 'application/json': { schema: CategoryOffersSchema } } }, ...notFoundResponse, ...errorResponses },
    }),
    async (c) => {
      const organization = businessProfileWriter(c);
      await seedIfEmpty(c);
      const lang = requestLanguage(c);
      const [categories, counts] = await Promise.all([store.expenseCategories.list(organization.id, { includeArchived: true }), store.expenses.countsByCategory(organization.id, {})]);
      const entry = (presetKey: string, categoryId: string | null) => ({ presetKey, name: categoryNameIn(presetKey, lang), categoryId, group: resolveGroupAndIcon({ name: presetEntry(presetKey)!.name, groupKey: null, iconKey: null }, lang).group });
      const templates = offersFor(categories, counts).map((offer) => ({
        key: offer.key,
        name: TEMPLATES.find((t) => t.key === offer.key)!.name[lang],
        add: offer.add.map((k) => entry(k, null)),
        restore: offer.restore.map((r) => entry(r.presetKey, r.categoryId)),
        off: offer.off.map((r) => entry(r.presetKey, r.categoryId)),
      }));
      const groups = CATEGORY_GROUPS.map((g) => ({ key: g.key, kind: g.kind, order: g.order, name: g.name[lang], icon: g.icon }));
      return c.json({ groups, templates, reviewedAt: organization.categoriesReviewedAt?.toISOString() ?? null }, 200);
    },
  );

  app.openapi(
    createRoute({
      method: 'post',
      path: '/v1/expense-categories/offers/apply',
      tags: ['Expenses'],
      summary: 'Add or restore the offered entries the person tapped',
      description:
        'One transaction: each preset key is added in the request language, restored when the profile has it archived, and skipped when it now has it in any language (no 409). Keys outside every template answer 422. Audited as expense_category.offer_applied. Business profiles only. Since 1.475.0-mut2136.',
      security: PERSON_OR_MALAFAT,
      middleware: [requireScope('expenses:write'), idempotent(store, 'expense-categories.offers-apply')] as const,
      request: { headers: IdempotencyHeaderSchema, body: jsonBody(ApplyCategoryOffersRequestSchema) },
      responses: { 200: { description: 'Applied', content: { 'application/json': { schema: CategoryChangesSchema } } }, ...notFoundResponse, ...validationResponse, ...errorResponses },
    }),
    async (c) => {
      const organization = businessProfileWriter(c);
      await seedIfEmpty(c);
      const lang = requestLanguage(c);
      const { entries } = c.req.valid('json');
      const result = await store.expenseCategories.applyChanges(organization.id, { add: offeredInputs(entries, lang), archive: [], restore: [] }, c.get('now')());
      await audit(c, 'expense_category.offer_applied', null, { entries: [...entries], added: result.added.length, restored: result.restored.length });
      return c.json(await changesBody(organization.id, result, organization.categoriesReviewedAt ?? null, lang), 200);
    },
  );

  app.openapi(
    createRoute({
      method: 'post',
      path: '/v1/expense-categories/review',
      tags: ['Expenses'],
      summary: 'Finish or skip the categories review (setup or Get started)',
      description:
        'One transaction: `add` preset keys (as offers/apply), `archive` and `restore` category ids of this profile (archive never deletes; expenses keep the category). `done` stamps the profile reviewed, which ticks the Get started `categories` step; `skipped` changes nothing else and leaves the step open. Audited as expense_category.reviewed. Business profiles only. Since 1.475.0-mut2136.',
      security: PERSON_OR_MALAFAT,
      middleware: [requireScope('expenses:write'), idempotent(store, 'expense-categories.review')] as const,
      request: { headers: IdempotencyHeaderSchema, body: jsonBody(ReviewCategoriesRequestSchema) },
      responses: { 200: { description: 'Reviewed', content: { 'application/json': { schema: CategoryChangesSchema } } }, ...notFoundResponse, ...validationResponse, ...errorResponses },
    }),
    async (c) => {
      const organization = businessProfileWriter(c);
      await seedIfEmpty(c);
      const lang = requestLanguage(c);
      const body = c.req.valid('json');
      const now = c.get('now')();
      const changes: ExpenseCategoryChanges = { add: offeredInputs(body.add, lang), archive: body.archive, restore: body.restore, ...(body.outcome === 'done' ? { reviewedAt: now } : {}) };
      const result = await store.expenseCategories.applyChanges(organization.id, changes, now);
      await audit(c, 'expense_category.reviewed', null, { outcome: body.outcome, added: result.added.length, restored: result.restored.length, archived: result.archived.length });
      return c.json(await changesBody(organization.id, result, body.outcome === 'done' ? now : (organization.categoriesReviewedAt ?? null), lang), 200);
    },
  );

  /**
   * The first read or write of a profile with no categories seeds its preset in the person's language, as SYSTEM. MUT-2136:
   * the offers and the review run it too, so a setup review on a brand-new profile adds to the preset, never replaces it.
   */
  async function seedIfEmpty(c: Context<AppEnv>) {
    const { organization, user, writerOfRecord } = sessionAuth(c);
    if ((await store.expenseCategories.list(organization.id, { includeArchived: true })).length > 0) return;
    // profileTypeOf: a MUT-120 profile the old revision wrote unstamped is still PERSONAL (qa-reconcile D1); it seeds once, so it must be right.
    const { preset, categories } = presetFor({ writerOfRecord, profileType: profileTypeOf(organization) }, user.locale);
    if (await store.expenseCategories.seed(organization.id, categories, c.get('now')())) {
      await store.audit.append({ organizationId: organization.id, actorType: 'SYSTEM', actorId: null, action: 'expense_category.seeded', entityType: 'expense_category', entityId: null, metadata: { preset, count: categories.length, locale: user.locale }, requestId: c.get('requestId') });
    }
  }

  /** Every category, archived too: the whole list decides which row of a cross-language pair follows the language. */
  async function displayedAll(organizationId: string, lang: UserLocale) {
    return displayCategoryNames(await store.expenseCategories.list(organizationId, { includeArchived: true }), lang);
  }

  async function changesBody(organizationId: string, result: ExpenseCategoryChangesResult, reviewedAt: Date | null, lang: UserLocale) {
    const shown = new Map((await displayedAll(organizationId, lang)).map((r) => [r.id, r]));
    const rows = (records: ExpenseCategoryRecord[]) => records.map((r) => serializeExpenseCategory(shown.get(r.id) ?? { ...r, presetKey: null }, lang));
    return { added: rows(result.added), restored: rows(result.restored), archived: rows(result.archived), reviewedAt: reviewedAt?.toISOString() ?? null };
  }

  /** 409 CATEGORY_NAME_TAKEN with the category already holding the name, so a picker selects it (MUT-2138 AC3). */
  async function nameTaken<T>(organizationId: string, name: string | null, op: () => Promise<T>): Promise<T> {
    try {
      return await op();
    } catch (err) {
      if (!(err instanceof UniqueViolation)) throw err;
      const existingId = name === null ? null : await holderOf(organizationId, name);
      throw new ApiError('CONFLICT', 'This profile already has a category with that name', { reason: 'CATEGORY_NAME_TAKEN', ...(existingId ? { existingId } : {}) });
    }
  }

  async function holderOf(organizationId: string, name: string): Promise<string | null> {
    const key = presetKeyForName(name);
    const rows = await store.expenseCategories.list(organizationId, { includeArchived: true });
    const same = rows.filter((r) => (key !== null && presetKeyForName(r.name) === key) || categoryNameKey(r.name) === categoryNameKey(name));
    return (same.find((r) => r.archivedAt === null) ?? same[0])?.id ?? null;
  }

  return app;
}

/** MUT-2136: templates are a business's (a firm's too), never a personal profile's; an accountant only reads categories. */
function businessProfileWriter(c: Context<AppEnv>): Organization {
  const { organization, access } = sessionAuth(c);
  if (profileTypeOf(organization) === 'PERSONAL') throw new ApiError('NOT_FOUND', 'Not found');
  if (access === 'accountant') throw new ApiError('READ_ONLY_PROFILE', 'An accountant reads this profile’s categories; its people change them', { domain: 'expenses' });
  return organization;
}

/** Preset keys from an offer as new categories in `lang`; a key no template offers is refused. */
function offeredInputs(keys: readonly string[], lang: UserLocale) {
  const unknown = keys.filter((k) => !OFFERABLE_KEYS.has(k));
  if (unknown.length > 0) throw new ApiError('VALIDATION_FAILED', 'Not an offered category', { reason: 'UNKNOWN_PRESET_KEY', keys: unknown });
  return [...new Set(keys)].map((k) => presetInput(presetEntry(k)!, lang));
}

/** A preset key's name in `lang`. */
function categoryNameIn(presetKey: string, lang: UserLocale): string {
  const t = presetEntry(presetKey)!;
  return lang === 'ar' ? t.nameAr : lang === 'he' ? t.nameHe : t.name;
}
