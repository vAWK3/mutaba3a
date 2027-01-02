import { randomUUID } from 'node:crypto';
import { createRoute, OpenAPIHono } from '@hono/zod-openapi';
import type { Context } from 'hono';
import { hasAmount } from '../accountant-messages/amount-guard.js';
import { fill } from '../accountant-messages/fill.js';
import { STARTERS, starterByKey } from '../accountant-messages/starters.js';
import { MESSAGE_LOCALES, unknownTokensOf, valuesFor, type MessageLocale } from '../accountant-messages/variables.js';
import { assertClientReadable, type AppEnv } from '../auth/middleware.js';
import type { AccountantPlanConfig } from '../billing/accountant-plan.js';
import { ACCOUNTANT_PLAN_OFF } from '../billing/accountant-plan.js';
import { ApiError } from '../errors.js';
import { ifMatch } from '../if-match.js';
import { profileOwnerOf } from '../personal-profile.js';
import type { AccountantMessageBodies, AccountantMessageTemplateRecord, LedgerStore } from '../repositories/ports.js';
import {
  CopyMessageStarterRequestSchema,
  CreateMessageTemplateRequestSchema,
  ErrorEnvelopeSchema,
  IfMatchHeaderSchema,
  MessageSettingsSchema,
  MessageStarterKeyParamSchema,
  MessageStarterListResponseSchema,
  MessageTemplateIdParamSchema,
  MessageTemplateListResponseSchema,
  MessageTemplateSchema,
  MessageTemplateVersionQuerySchema,
  PreviewMessageRequestSchema,
  PreviewMessageResponseSchema,
  SetMessageSettingsRequestSchema,
  UpdateMessageTemplateRequestSchema,
} from '../schemas.js';
import { effectiveKind } from './vat-periods.js';
import type { z } from '@hono/zod-openapi';
import { businessName } from '../business-brand/names.js';

/**
 * MUT-980 (epic MUT-977, ADR-343 d1): an accountant's message templates, the office name, the starters and the
 * preview of one message as one client would read it. Session-only, under /v1/clients. Nobody else's template is
 * ever shown: someone else's id is a 404, never a 403.
 *
 *   GET  /v1/clients/message-templates                    mine, not archived
 *   POST /v1/clients/message-templates                    new template (version 1)
 *   GET  /v1/clients/message-templates/starters           the ready-made ones (MUT-979)
 *   POST /v1/clients/message-templates/starters/{key}/copy
 *   GET|PATCH /v1/clients/message-templates/{id}          PATCH needs If-Match: every edit adds a version
 *   POST /v1/clients/message-templates/{id}/archive
 *   GET|PUT /v1/clients/message-settings                  the office name
 *   POST /v1/clients/messages/preview                     the filled text for one client
 *
 * Template text is never logged: this file logs nothing.
 */

export const ACCOUNTANT_MESSAGE_ORGANIZATION_INDEPENDENT_ROUTES: ReadonlySet<string> = new Set([
  'GET /v1/clients/message-templates',
  'POST /v1/clients/message-templates',
  'GET /v1/clients/message-templates/starters',
  'POST /v1/clients/message-templates/starters/:key/copy',
  'GET /v1/clients/message-templates/:id',
  'PATCH /v1/clients/message-templates/:id',
  'POST /v1/clients/message-templates/:id/archive',
  'GET /v1/clients/message-settings',
  'PUT /v1/clients/message-settings',
  'POST /v1/clients/messages/preview',
]);

/** Every endpoint this file adds: the dark-launch switch (ACCOUNTANT_MESSAGES off) answers 404 for each. */
export const ACCOUNTANT_MESSAGE_ENDPOINTS: ReadonlySet<string> = ACCOUNTANT_MESSAGE_ORGANIZATION_INDEPENDENT_ROUTES;

const SESSION_ONLY = [{ session: [] }, { deviceSession: [] }];
const errorResponse = (description: string) => ({ description, content: { 'application/json': { schema: ErrorEnvelopeSchema } } });
const NOT_FOUND = () => new ApiError('NOT_FOUND', 'Not found');

type Template = z.infer<typeof MessageTemplateSchema>;

const view = (t: AccountantMessageTemplateRecord): Template => ({
  id: t.id,
  name: t.name,
  currentVersion: t.currentVersion,
  version: t.version,
  bodies: { ...t.bodies },
  copiedFromStarter: t.copiedFromStarter,
  createdAt: t.createdAt.toISOString(),
  updatedAt: t.updatedAt.toISOString(),
});

/**
 * What save accepts: blank languages are dropped, at least one body remains, only the fixed variables, no amount.
 * (Preview skips the amount check: the accountant is still typing.)
 */
export function checkedBodies(input: { [L in MessageLocale]?: string | undefined }, options: { amounts: boolean }): AccountantMessageBodies {
  const out: AccountantMessageBodies = {};
  for (const locale of MESSAGE_LOCALES) {
    const body = input[locale]?.trim();
    if (body) out[locale] = body;
  }
  if (Object.keys(out).length === 0) throw new ApiError('EMPTY_BODY', 'A message needs text in at least one language');
  for (const locale of MESSAGE_LOCALES) {
    const body = out[locale];
    if (body === undefined) continue;
    const unknown = unknownTokensOf(body);
    if (unknown.length > 0) throw new ApiError('UNKNOWN_VARIABLE', 'The message uses a variable that does not exist', { locale, names: unknown });
    if (options.amounts && hasAmount(body)) throw new ApiError('AMOUNT_NOT_ALLOWED', 'A message may not carry an amount', { locale });
  }
  return out;
}

/** The language a message reads in: the wanted one if it has a body, else the first of ar, en, he that does. */
export function pickLocale(bodies: AccountantMessageBodies, wanted: MessageLocale): MessageLocale {
  if (bodies[wanted]) return wanted;
  return MESSAGE_LOCALES.find((l) => bodies[l]) ?? wanted;
}

/**
 * `store` is the one routes get (beneath the principal guard); `baseStore` is the store under every guard, which the
 * plan check and the people reads use once the grant has been checked.
 */
export function accountantMessageRoutes(options: { store: LedgerStore; baseStore: LedgerStore; accountantPlan?: AccountantPlanConfig }): OpenAPIHono<AppEnv> {
  const { store, baseStore } = options;
  const planConfig = options.accountantPlan ?? ACCOUNTANT_PLAN_OFF;
  const app = new OpenAPIHono<AppEnv>();

  /** The caller must be an accountant: at least one ACTIVE grant. Anyone else gets one 404, as if the routes did not exist. */
  async function accountantId(c: Context<AppEnv>): Promise<string> {
    const { user } = c.get('identity');
    const grants = await store.accountantGrants.listForAccountant(user.id);
    if (!grants.some((g) => g.status === 'ACTIVE')) throw NOT_FOUND();
    return user.id;
  }

  app.openapi(
    createRoute({
      method: 'get',
      path: '/v1/clients/message-templates',
      tags: ['Accountant messages'],
      summary: 'Your message templates',
      description: 'MUT-980 (epic MUT-977). The templates you own that are not archived, most recently edited first, each with its current version in every language it has. Additive since 1.264.0-mut980.',
      security: SESSION_ONLY,
      responses: {
        200: { description: 'Your templates', content: { 'application/json': { schema: MessageTemplateListResponseSchema } } },
        404: errorResponse('Not an accountant with an active client, or accountant messages are off on this server'),
      },
    }),
    async (c) => {
      const userId = await accountantId(c);
      return c.json({ items: (await store.accountantMessageTemplates.list(userId)).map(view) }, 200);
    },
  );

  app.openapi(
    createRoute({
      method: 'post',
      path: '/v1/clients/message-templates',
      tags: ['Accountant messages'],
      summary: 'Write a message template',
      description: 'MUT-980. Version 1. Variables are the six fixed ones; any other `{{name}}` is 422 UNKNOWN_VARIABLE; a currency beside a number is 422 AMOUNT_NOT_ALLOWED; no text in any language is 422 EMPTY_BODY. Additive since 1.264.0-mut980.',
      security: SESSION_ONLY,
      request: { body: { required: true, content: { 'application/json': { schema: CreateMessageTemplateRequestSchema } } } },
      responses: {
        201: { description: 'The new template', content: { 'application/json': { schema: MessageTemplateSchema } } },
        404: errorResponse('Not an accountant with an active client, or accountant messages are off on this server'),
        422: errorResponse('VALIDATION_FAILED, EMPTY_BODY, UNKNOWN_VARIABLE or AMOUNT_NOT_ALLOWED'),
      },
    }),
    async (c) => {
      const userId = await accountantId(c);
      const { name, bodies } = c.req.valid('json');
      const created = await store.accountantMessageTemplates.create({ id: randomUUID(), accountantUserId: userId, name, bodies: checkedBodies(bodies, { amounts: true }), copiedFromStarter: null, at: c.get('now')() });
      return c.json(view(created), 201);
    },
  );

  // The starters before `{id}`, so the literal path is matched first.
  app.openapi(
    createRoute({
      method: 'get',
      path: '/v1/clients/message-templates/starters',
      tags: ['Accountant messages'],
      summary: 'The ready-made templates',
      description: 'MUT-980 (the copy is MUT-979). The same for every accountant, in Arabic, English and Hebrew. Use one as it is by copying it into your own templates. Additive since 1.264.0-mut980.',
      security: SESSION_ONLY,
      responses: {
        200: { description: 'The starters', content: { 'application/json': { schema: MessageStarterListResponseSchema } } },
        404: errorResponse('Not an accountant with an active client, or accountant messages are off on this server'),
      },
    }),
    async (c) => {
      await accountantId(c);
      return c.json({ items: STARTERS.map((s) => ({ key: s.key, name: { ...s.name }, bodies: { ...s.bodies } })) }, 200);
    },
  );

  app.openapi(
    createRoute({
      method: 'post',
      path: '/v1/clients/message-templates/starters/{key}/copy',
      tags: ['Accountant messages'],
      summary: 'Copy a ready-made template into your own',
      description: 'MUT-980. A new template owned by you, with the starter\'s three languages, named as the starter in your language unless you give a name. Additive since 1.264.0-mut980.',
      security: SESSION_ONLY,
      request: { params: MessageStarterKeyParamSchema, body: { required: false, content: { 'application/json': { schema: CopyMessageStarterRequestSchema } } } },
      responses: {
        201: { description: 'Your new template', content: { 'application/json': { schema: MessageTemplateSchema } } },
        404: errorResponse('No such starter, not an accountant with an active client, or accountant messages are off on this server'),
      },
    }),
    async (c) => {
      const userId = await accountantId(c);
      const starter = starterByKey(c.req.valid('param').key);
      if (!starter) throw NOT_FOUND();
      const given = c.req.valid('json')?.name;
      const { user } = c.get('identity');
      const name = given ?? starter.name[user.locale];
      const created = await store.accountantMessageTemplates.create({ id: randomUUID(), accountantUserId: userId, name, bodies: { ...starter.bodies }, copiedFromStarter: starter.key, at: c.get('now')() });
      return c.json(view(created), 201);
    },
  );

  app.openapi(
    createRoute({
      method: 'get',
      path: '/v1/clients/message-templates/{id}',
      tags: ['Accountant messages'],
      summary: 'One of your templates, at a version',
      description: 'MUT-980. The current version, or the one asked for with `?version=`. Archived templates are readable. Someone else\'s template is 404. Additive since 1.264.0-mut980.',
      security: SESSION_ONLY,
      request: { params: MessageTemplateIdParamSchema, query: MessageTemplateVersionQuerySchema },
      responses: {
        200: { description: 'The template', content: { 'application/json': { schema: MessageTemplateSchema } } },
        404: errorResponse('Not your template, no such version, or accountant messages are off on this server'),
      },
    }),
    async (c) => {
      const userId = await accountantId(c);
      const found = await store.accountantMessageTemplates.get(userId, c.req.valid('param').id, c.req.valid('query').version);
      if (!found) throw NOT_FOUND();
      return c.json(view(found), 200);
    },
  );

  app.openapi(
    createRoute({
      method: 'patch',
      path: '/v1/clients/message-templates/{id}',
      tags: ['Accountant messages'],
      summary: 'Edit a template (adds a version)',
      description: 'MUT-980. `If-Match` is the `currentVersion` you read; the write adds version+1 (409 CONFLICT, details.reason VERSION_MISMATCH when it moved). `bodies`, when given, replaces every language. Messages already sent keep the text they were sent with. An archived template is 404. Additive since 1.264.0-mut980.',
      security: SESSION_ONLY,
      middleware: [ifMatch()] as const,
      request: { params: MessageTemplateIdParamSchema, headers: IfMatchHeaderSchema, body: { required: true, content: { 'application/json': { schema: UpdateMessageTemplateRequestSchema } } } },
      responses: {
        200: { description: 'The template at its new version', content: { 'application/json': { schema: MessageTemplateSchema } } },
        404: errorResponse('Not your template (or archived), or accountant messages are off on this server'),
        409: errorResponse('CONFLICT, details.reason VERSION_MISMATCH, details.currentVersion'),
        422: errorResponse('VALIDATION_FAILED, EMPTY_BODY, UNKNOWN_VARIABLE or AMOUNT_NOT_ALLOWED'),
      },
    }),
    async (c) => {
      const userId = await accountantId(c);
      const { name, bodies } = c.req.valid('json');
      if (name === undefined && bodies === undefined) throw new ApiError('VALIDATION_FAILED', 'Nothing to change');
      const result = await store.accountantMessageTemplates.update({
        accountantUserId: userId,
        id: c.req.valid('param').id,
        expectedVersion: c.get('expectedVersion'),
        ...(name !== undefined ? { name } : {}),
        ...(bodies !== undefined ? { bodies: checkedBodies(bodies, { amounts: true }) } : {}),
        at: c.get('now')(),
      });
      if (result.kind === 'not_found') throw NOT_FOUND();
      if (result.kind === 'version_mismatch') throw new ApiError('CONFLICT', 'The template changed; read it again and retry', { reason: 'VERSION_MISMATCH', currentVersion: result.currentVersion });
      return c.json(view(result.template), 200);
    },
  );

  app.openapi(
    createRoute({
      method: 'post',
      path: '/v1/clients/message-templates/{id}/archive',
      tags: ['Accountant messages'],
      summary: 'Archive a template',
      description: 'MUT-980. Hides it from the list; nothing is deleted. A repeat answers 204 too. Additive since 1.264.0-mut980.',
      security: SESSION_ONLY,
      request: { params: MessageTemplateIdParamSchema },
      responses: {
        204: { description: 'Archived' },
        404: errorResponse('Not your template, or accountant messages are off on this server'),
      },
    }),
    async (c) => {
      const userId = await accountantId(c);
      if (!(await store.accountantMessageTemplates.archive({ accountantUserId: userId, id: c.req.valid('param').id, at: c.get('now')() }))) throw NOT_FOUND();
      return c.body(null, 204);
    },
  );

  app.openapi(
    createRoute({
      method: 'get',
      path: '/v1/clients/message-settings',
      tags: ['Accountant messages'],
      summary: 'Your office name',
      description: 'MUT-980. The value of the {{officeName}} variable. Additive since 1.264.0-mut980.',
      security: SESSION_ONLY,
      responses: {
        200: { description: 'The settings', content: { 'application/json': { schema: MessageSettingsSchema } } },
        404: errorResponse('Not an accountant with an active client, or accountant messages are off on this server'),
      },
    }),
    async (c) => {
      const userId = await accountantId(c);
      return c.json({ officeName: await store.accountantMessageTemplates.getOfficeName(userId) }, 200);
    },
  );

  app.openapi(
    createRoute({
      method: 'put',
      path: '/v1/clients/message-settings',
      tags: ['Accountant messages'],
      summary: 'Set your office name',
      description: 'MUT-980. At most 80 characters; empty or null clears it. Additive since 1.264.0-mut980.',
      security: SESSION_ONLY,
      request: { body: { required: true, content: { 'application/json': { schema: SetMessageSettingsRequestSchema } } } },
      responses: {
        200: { description: 'The settings now', content: { 'application/json': { schema: MessageSettingsSchema } } },
        404: errorResponse('Not an accountant with an active client, or accountant messages are off on this server'),
      },
    }),
    async (c) => {
      const userId = await accountantId(c);
      const { officeName } = c.req.valid('json');
      const value = officeName && officeName.length > 0 ? officeName : null;
      await store.accountantMessageTemplates.setOfficeName({ accountantUserId: userId, officeName: value, at: c.get('now')() });
      return c.json({ officeName: value }, 200);
    },
  );

  app.openapi(
    createRoute({
      method: 'post',
      path: '/v1/clients/messages/preview',
      tags: ['Accountant messages'],
      summary: 'The message as one of your clients would read it',
      description: 'MUT-980. Give `bodies` (what the editor holds) or `templateId` (+ `version`), and the client\'s `profileId`. `text` is exactly what the send will produce for that client (the same fill): known variables filled (Latin names isolated for right-to-left text), the rest dropped and listed in `missing`. Never an amount; never a `{{`. The client must have an ACTIVE grant to you, else 404; past the free client books of a lapsed Accountant plan, 402. Additive since 1.264.0-mut980.',
      security: SESSION_ONLY,
      request: { body: { required: true, content: { 'application/json': { schema: PreviewMessageRequestSchema } } } },
      responses: {
        200: { description: 'The preview', content: { 'application/json': { schema: PreviewMessageResponseSchema } } },
        402: errorResponse('ACCOUNTANT_PLAN_REQUIRED: this client is past the free client books'),
        404: errorResponse('Not one of your clients, not your template, or accountant messages are off on this server'),
        422: errorResponse('VALIDATION_FAILED (neither or both of bodies and templateId), EMPTY_BODY or UNKNOWN_VARIABLE'),
      },
    }),
    async (c) => {
      const { user } = c.get('identity');
      const input = c.req.valid('json');
      if ((input.bodies === undefined) === (input.templateId === undefined)) throw new ApiError('VALIDATION_FAILED', 'Give bodies or templateId, not both and not neither');
      const grant = await store.accountantGrants.findActive(user.id, input.profileId);
      if (!grant) throw NOT_FOUND();
      const now = c.get('now')();
      await assertClientReadable(baseStore, planConfig, grant, user.id, now);

      let bodies: AccountantMessageBodies;
      if (input.templateId !== undefined) {
        const found = await store.accountantMessageTemplates.get(user.id, input.templateId, input.version);
        if (!found) throw NOT_FOUND();
        bodies = found.bodies;
      } else {
        bodies = checkedBodies(input.bodies ?? {}, { amounts: false });
      }

      const organization = await baseStore.organizations.getById(input.profileId);
      if (!organization) throw NOT_FOUND();
      const ownerId = profileOwnerOf(organization);
      const [owner, accountant, officeName, vatView] = await Promise.all([
        ownerId ? baseStore.users.getById(ownerId) : Promise.resolve(null),
        baseStore.users.getById(user.id),
        store.accountantMessageTemplates.getOfficeName(user.id),
        baseStore.vatPeriods.viewsOf([input.profileId]),
      ]);
      const vat = vatView.get(input.profileId);
      const locale = pickLocale(bodies, input.locale ?? owner?.locale ?? 'ar');
      const values = valuesFor({
        locale,
        clientName: owner?.displayName ?? null,
        businessName: await businessName(baseStore, organization, locale),
        accountantName: accountant?.displayName ?? user.displayName,
        officeName,
        vat: {
          kind: vat ? effectiveKind(vat) : 'NONE',
          country: vat?.country ?? null,
          latest: vat?.latest ? { periodKey: vat.latest.periodKey, state: vat.latest.state } : null,
        },
        timezone: organization.timezone,
        now,
      });
      const filled = fill(bodies[locale]!, values);
      return c.json({ locale, text: filled.text, missing: filled.missing }, 200);
    },
  );

  return app;
}
