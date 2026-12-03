import { createRoute, OpenAPIHono, z } from '@hono/zod-openapi';
import type { AppEnv } from '../auth/middleware.js';
import { ApiError } from '../errors.js';
import type { Logger } from '../logger.js';
import type { LedgerStore, SecurityIncidentRecord } from '../repositories/ports.js';
import { ErrorEnvelopeSchema } from '../schemas.js';

/**
 * MUT-1151 (ADR-420, SHAAM security appendix §9–11): the incident register the attack detector opens automatically,
 * read and closed by the operator (`npm run security:incidents`), and the list of issuers still without two-step
 * sign-in (MUT-710 d, before TWO_FACTOR_ISSUING_GATE_ENABLED goes on). Behind MUTABA3A_ADMIN_TOKEN like every /admin route.
 */
export interface AdminSecurityOptions {
  store: LedgerStore;
  logger: Logger;
}

const SecurityIncidentSchema = z
  .object({
    id: z.string().uuid(),
    kind: z.string(),
    severity: z.enum(['low', 'medium', 'high']),
    subjectUserId: z.string().uuid().nullable(),
    profileId: z.string().uuid().nullable(),
    details: z.record(z.string(), z.unknown()),
    openedAt: z.string().datetime(),
    closedAt: z.string().datetime().nullable(),
    closedNote: z.string().nullable(),
  })
  .openapi('SecurityIncident');

const adminErrors = {
  401: { description: 'Missing or invalid admin token', content: { 'application/json': { schema: ErrorEnvelopeSchema } } },
} as const;

const view = (i: SecurityIncidentRecord) => ({
  id: i.id,
  kind: i.kind,
  severity: i.severity,
  subjectUserId: i.subjectUserId,
  profileId: i.profileId,
  details: i.details as Record<string, unknown>,
  openedAt: i.openedAt.toISOString(),
  closedAt: i.closedAt?.toISOString() ?? null,
  closedNote: i.closedNote,
});

export function adminSecurityRoutes({ store, logger }: AdminSecurityOptions): OpenAPIHono<AppEnv> {
  const app = new OpenAPIHono<AppEnv>();

  app.openapi(
    createRoute({
      method: 'get',
      path: '/admin/v1/security-incidents',
      tags: ['Admin'],
      summary: 'The security incident register, newest first (MUT-1151)',
      security: [{ adminToken: [] }],
      request: { query: z.object({ open: z.enum(['true', 'false']).optional(), limit: z.coerce.number().int().min(1).max(500).optional() }) },
      responses: {
        200: { description: 'Incidents', content: { 'application/json': { schema: z.object({ incidents: z.array(SecurityIncidentSchema) }).openapi('SecurityIncidentList') } } },
        ...adminErrors,
      },
    }),
    async (c) => {
      const { open, limit } = c.req.valid('query');
      const incidents = await store.security.listIncidents({ open: open === 'true', limit: limit ?? 100 });
      return c.json({ incidents: incidents.map(view) }, 200);
    },
  );

  app.openapi(
    createRoute({
      method: 'post',
      path: '/admin/v1/security-incidents/{incidentId}/close',
      tags: ['Admin'],
      summary: 'Close a security incident with what was done (MUT-1151)',
      description: 'Closing an already closed incident answers it as it stands. The note is what was found and done; it names no person.',
      security: [{ adminToken: [] }],
      request: {
        params: z.object({ incidentId: z.string().uuid() }),
        body: { content: { 'application/json': { schema: z.object({ note: z.string().trim().min(1).max(500) }).openapi('SecurityIncidentCloseRequest') } }, required: true },
      },
      responses: {
        200: { description: 'Closed', content: { 'application/json': { schema: SecurityIncidentSchema } } },
        404: { description: 'Unknown incident', content: { 'application/json': { schema: ErrorEnvelopeSchema } } },
        ...adminErrors,
      },
    }),
    async (c) => {
      const closed = await store.security.closeIncident(c.req.valid('param').incidentId, c.req.valid('json').note, c.get('now')());
      if (!closed) throw new ApiError('NOT_FOUND', 'Unknown incident');
      logger.info({ event: 'security_incident', incidentId: closed.id, kind: closed.kind, closed: true }, 'security incident closed');
      return c.json(view(closed), 200);
    },
  );

  app.openapi(
    createRoute({
      method: 'get',
      path: '/admin/v1/two-factor/coverage',
      tags: ['Admin'],
      summary: 'Owners of issuing profiles who have two-step sign-in off (MUT-1151, MUT-710)',
      description: 'Must be empty before TWO_FACTOR_ISSUING_GATE_ENABLED goes on: each one listed would get 403 TWO_FACTOR_SETUP_REQUIRED on their next issue.',
      security: [{ adminToken: [] }],
      responses: {
        200: { description: 'People', content: { 'application/json': { schema: z.object({ people: z.array(z.object({ userId: z.string().uuid(), email: z.string() })) }).openapi('TwoFactorCoverage') } } },
        ...adminErrors,
      },
    }),
    async (c) => c.json({ people: await store.twoFactor.issuingOwnersWithoutTwoFactor() }, 200),
  );

  return app;
}
