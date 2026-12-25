import { createRoute, OpenAPIHono, z } from '@hono/zod-openapi';
import type { Context } from 'hono';
import { personSession, type AppEnv } from '../auth/middleware.js';
import { ApiError } from '../errors.js';
import { listNotifications, markNotificationRead, type NotificationContext } from '../notifications/index.js';
import { clientNotices } from '../notifications/context.js';
import type { LedgerStore } from '../repositories/ports.js';
import { ErrorEnvelopeSchema } from '../schemas.js';

/**
 * MUT-2083 (epic MUT-2041, ADR-631): the bell's list and its read mark.
 *
 *   GET  /v1/me/notifications            what is new for the person, newest first, at most 50
 *   POST /v1/me/notifications/{id}/read  an item opened; `notificationsUnread` on /v1/me turns false when none is left
 *
 * BUSINESS_HOME only (404 off). The person's own items only; never an amount or a message's text.
 */
export const NOTIFICATION_ORGANIZATION_INDEPENDENT_ROUTES: ReadonlySet<string> = new Set(['GET /v1/me/notifications', 'POST /v1/me/notifications/:id/read']);

const SESSION_ONLY = [{ session: [] }, { deviceSession: [] }];
const errorResponse = (description: string) => ({ description, content: { 'application/json': { schema: ErrorEnvelopeSchema } } });

const TargetSchema = z
  .object({
    type: z.enum(['thread', 'request', 'receipts', 'period', 'accountant', 'document', 'business_papers', 'budget', 'quote', 'expense', 'expense_queue', 'people', 'payroll']).openapi({ description: 'MUT-2575: `payroll` (with `profileId` and `month`) for `payroll_hours_filed`, since 1.615.0-mut2575: that month of the client’s Payroll. MUT-2528: `people` (with `profileId`) for `member_joined`, since 1.606.0-mut2528: the business’s people. MUT-2572: `quote` (with `profileId` and `documentId`) for `quote_changes_asked`, since 1.604.0-mut2572; a type of its own so an installed app that does not know it leaves the row out. MUT-2010: `document` (with `profileId` and `documentId`) for `quote_accepted`, since 1.477.0-mut2005. MUT-2012: `business_papers` (with `profileId`) for `business_paper_expiring`, since 1.477.0-mut2005. MUT-2525: `expense` (with `profileId`, and `expenseId` when the row is one expense) for `expense_decided`, `expense_queue` (with `profileId`) for `approvals_waiting`, since 1.605.0-mut2525.' }),
    threadId: z.string().uuid().optional(),
    requestId: z.string().uuid().optional(),
    profileId: z.string().uuid().optional(),
    periodKey: z.string().optional(),
    documentId: z.string().uuid().optional(),
    expenseId: z.string().uuid().optional(),
    month: z.string().optional().openapi({ example: '2026-11' }),
  })
  .openapi('NotificationTarget');

const ItemSchema = z
  .object({
    id: z.string().openapi({ description: '`<kind>:<sourceId>`; the id the read route takes.' }),
    kind: z.enum(['message', 'inquiry', 'request', 'reminder']),
    reminderKind: z.enum(['receipts_ready', 'receipts_asked', 'period_ready', 'accountant_accepted', 'quote_accepted', 'quote_changes_asked', 'business_paper_expiring', 'budget_ready', 'approvals_waiting', 'expense_decided', 'member_joined', 'period_taken', 'invoices_arrived', 'payroll_hours_filed']).nullable().openapi({ description: 'MUT-2575: `payroll_hours_filed` (subject: the month, YYYY-MM; `profileName` is the client; target `payroll`) since 1.615.0-mut2575, to an accountant who may read that month’s hours; left out for a phone that does not send `X-Mutaba3a-Notices: hours`. MUT-2523: `invoices_arrived` (subject null; `count`; target `receipts`) since 1.614.0-mut2523, left out for a phone that does not send `X-Mutaba3a-Notices: invoices`. MUT-2519: `period_taken` (subject: the period key; target `period`) since 1.609.0-mut2519, left out for a phone that does not send `X-Mutaba3a-Notices: taken`. MUT-2528: `member_joined` (subject null; `profileName` is the business) since 1.606.0-mut2528, left out for a phone that does not send `X-Mutaba3a-Notices: joined`. For `reminder`: the push it came from, so the client words it. MUT-2010: `quote_accepted` (subject: the quote\'s number, QT-0012) since 1.477.0-mut2005; clients skip a kind they don\'t know. MUT-2572: `quote_changes_asked` (same subject) since 1.604.0-mut2572. MUT-2012: `business_paper_expiring` (subject: the paper\'s kind, e.g. withholding_certificate) since 1.477.0-mut2005. MUT-2525: `approvals_waiting` and `expense_decided` (subject null; `count`, `decision`) since 1.605.0-mut2525, left out for a phone (X-App-Platform) that does not send `X-Mutaba3a-Notices: approvals`.' }),
    profileId: z.string().uuid().nullable(),
    profileName: z.string().nullable(),
    subject: z.string().nullable().openapi({ description: 'An accountant’s name (message, inquiry, request, and since MUT-2084 the `accountant_accepted` reminder) or a period key (`period_ready`, `receipts_asked`). Never an amount or a document’s text.' }),
    count: z.number().int().positive().optional().openapi({ description: 'MUT-2525: how many expenses (`approvals_waiting`, `expense_decided`). Since 1.605.0-mut2525. MUT-2523: how many invoices (`invoices_arrived`), since 1.614.0-mut2523.' }),
    decision: z.enum(['APPROVED', 'REJECTED']).optional().openapi({ description: 'MUT-2525: `expense_decided` only. Since 1.605.0-mut2525.' }),
    at: z.string().datetime(),
    read: z.boolean(),
    target: TargetSchema,
  })
  .openapi('NotificationItem');

const ListSchema = z.object({ items: z.array(ItemSchema).max(50) }).openapi('NotificationList');
const IdParamSchema = z.object({ id: z.string().min(3).max(120).openapi({ param: { name: 'id', in: 'path' } }) });

export function notificationRoutes(options: { store: LedgerStore }): OpenAPIHono<AppEnv> {
  const { store } = options;
  const app = new OpenAPIHono<AppEnv>();

  function contextOf(c: Context<AppEnv>): NotificationContext {
    if (!c.get('businessHome')) throw new ApiError('NOT_FOUND', 'Not found');
    const { user } = personSession(c);
    return { store, userId: user.id, userEmail: user.email, now: c.get('now')(), accountantRequests: c.get('accountantRequests'), ...clientNotices((name) => c.req.header(name)), hoursDesk: c.get('payrollHoursDesk') };
  }

  app.openapi(
    createRoute({
      method: 'get',
      path: '/v1/me/notifications',
      tags: ['Notifications'],
      summary: 'What is new for you: messages, inquiries, requests and reminders (MUT-2083)',
      description:
        'BUSINESS_HOME only (404 off). Newest first, at most 50 from the last 30 days: an accountant’s messages and unread document inquiries on profiles you own or co-own, accountants’ requests waiting for your answer (ACCOUNTANT_REQUESTS), and the reminders the server pushed to you. Your own items only. Never an amount or a message’s text. `Cache-Control: private, no-store`.',
      security: SESSION_ONLY,
      responses: {
        200: { description: 'The list', content: { 'application/json': { schema: ListSchema } } },
        401: errorResponse('No valid session'),
        404: errorResponse('BUSINESS_HOME off'),
      },
    }),
    async (c) => {
      const items = await listNotifications(contextOf(c));
      c.header('Cache-Control', 'private, no-store');
      return c.json({ items }, 200);
    },
  );

  app.openapi(
    createRoute({
      method: 'post',
      path: '/v1/me/notifications/{id}/read',
      tags: ['Notifications'],
      summary: 'An item opened (MUT-2083)',
      description: 'BUSINESS_HOME only (404 off). Marks a reminder, a request, or a thread’s messages read (the same mark Messages writes). 404 for an item that is not yours or has gone. Idempotent.',
      security: SESSION_ONLY,
      request: { params: IdParamSchema },
      responses: {
        204: { description: 'Read' },
        401: errorResponse('No valid session'),
        404: errorResponse('BUSINESS_HOME off, or no such item for you'),
      },
    }),
    async (c) => {
      const ctx = contextOf(c);
      if (!(await markNotificationRead(ctx, c.req.valid('param').id))) throw new ApiError('NOT_FOUND', 'No such item');
      return c.body(null, 204);
    },
  );

  // The dot on /v1/me asks the same question as the list; kept beside it so the two cannot drift.
  return app;
}

