import { createRoute, z, type OpenAPIHono } from '@hono/zod-openapi';
import type { Context } from 'hono';
import { requireScope, type AppEnv } from '../auth/middleware.js';
import type { BooksMonths } from '../books/months.js';
import { PERSON } from './security.js';
import { errorResponses, validationResponse } from './shared.js';

/** MUT-2817: GET /v1/books/months, one page per month with the five steps. Mounted with Waiting for you, whose context it reads. */
const count = z.number().int().nonnegative();
const month = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/);

const BooksMonthSchema = z
  .object({
    month,
    current: z.boolean(),
    closed: z.boolean(),
    closable: z.boolean().openapi({ description: 'POST /v1/close takes this month now (waiting approvals still refuse it).' }),
    steps: z.object({
      review: count.nullable(),
      statements: count.nullable(),
      needsReceipt: count.nullable(),
      booksCheck: count.nullable(),
      close: z.enum(['OPEN', 'CLOSED']).nullable(),
    }),
    left: count.openapi({ description: 'The counted steps added.' }),
    missingStatements: z.array(z.object({ accountId: z.string().uuid(), kind: z.string(), label: z.string().nullable(), tail: z.string().nullable() })).openapi({ description: 'Named, never counted.' }),
  })
  .openapi('BooksMonth');

export const BooksMonthsSchema = z
  .object({
    year: z.number().int(),
    closedThrough: month.nullable(),
    check: z
      .object({
        lastRunAt: z.string().datetime().nullable(),
        changed: z.boolean().openapi({ description: 'Something changed since the last check, or none ran: start one (POST /v1/books-check/runs).' }),
      })
      .nullable(),
    months: z.array(BooksMonthSchema),
    undated: z.object({ review: count, statements: count, booksCheck: count }).openapi({ description: 'Things with no date, in no month.' }),
    otherYears: count.openapi({ description: 'Things dated in another year.' }),
  })
  .openapi('BooksMonths');

export function booksMonthsRoute(app: OpenAPIHono<AppEnv>, read: (c: Context<AppEnv>, year: number | undefined) => Promise<BooksMonths>): void {
  app.openapi(
    createRoute({
      method: 'get',
      path: '/v1/books/months',
      tags: ['Books check'],
      summary: 'Each month’s five steps and what is left in each (MUT-2817)',
      description:
        'A step that does not apply to this profile is null (a personal profile has no Needs receipt and no close). Each thing is counted in one step. The year’s months up to this one. 403 for a firm’s submitter and for an accountant. Since 1.672.0-mut2817.',
      security: PERSON,
      middleware: [requireScope('expenses:read')] as const,
      request: { query: z.object({ year: z.coerce.number().int().min(2000).max(2100).optional().openapi({ description: 'Absent: this year.' }) }) },
      responses: { 200: { description: 'The months', content: { 'application/json': { schema: BooksMonthsSchema } } }, ...validationResponse, ...errorResponses },
    }),
    async (c) => {
      const body = await read(c, c.req.valid('query').year);
      c.header('Cache-Control', 'private, no-store');
      return c.json(body, 200);
    },
  );
}
