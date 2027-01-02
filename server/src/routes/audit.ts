import { createRoute, OpenAPIHono } from '@hono/zod-openapi';
import { VAT_DOWNLOAD_LINES } from '../vat-periods/redownload.js';
import { requireScope, type AppEnv } from '../auth/middleware.js';
import type { LedgerStore } from '../repositories/ports.js';
import { EXPENSE_ENTITY_TYPES } from '../expenses/compose.js';
import { INCOME_INVOICE_ACTIONS, INVOICE_COPY_ADDRESS_ENTITY } from '../income-invoices/audit.js';
import { MCP_TOOL_CALLED } from '../mcp/audit.js';
import { MCP_WRITE_COUNTED } from '../mcp/write-cap.js';
import { AGENT_ACCESS_OFF,AGENT_ACCESS_ON, AGENT_CONNECTED, AGENT_DISCONNECTED } from '../oauth/audit.js';
import { AuditPageSchema, ListAuditQuerySchema } from '../schemas.js';
import { serializeAuditEvent } from '../serializers.js';
import { encodeNextCursor, errorResponses, toPageRequest, validationResponse } from './shared.js';

/**
 * Audit entity types of a hosted profile's own session-only activity: expenses (MUT-42) and
 * conversions (MUT-161; closed by MUT-194 — `conversion.created` used to leak here).
 */
export const SESSION_ONLY_ENTITY_TYPES = [...EXPENSE_ENTITY_TYPES, 'conversion', 'issued_document', 'issuer_details', INVOICE_COPY_ADDRESS_ENTITY, /* MUT-1407: an accountant's private client record */ 'client_record', /* MUT-2431: months of hours on the accountant's desk */ 'payroll_hours'] as const;

/**
 * MUT-223: a person's own edits on rows whose entity types Malafat does read (receivable, payment). Excluded by action,
 * since excluding the entity type would hide every receivable and payment event from Malafat.
 */
export const OWED_REDATED = 'income.owed.redated';
export const PAYMENT_REDATED = 'payment.redated';
/** MUT-433 (review D3): a person's operator-granted features aren't financial history; the admin audit keeps them. */
export const FEATURE_GRANTED = 'user.feature_granted';
export const FEATURE_REVOKED = 'user.feature_revoked';
/** MUT-2621: a feature the operator turned off for a person, and back on. */
export const FEATURE_TURNED_OFF = 'user.feature_turned_off';
export const FEATURE_TURNED_ON = 'user.feature_turned_on';
/** MUT-461 (/qa-reconcile D1): an operator signing a person out everywhere is a security event about them, not the profile's. */
export const SESSIONS_REVOKED = 'user.sessions_revoked';
/** MUT-1251: the operator's test push to a person's phones is about the person, not the profile. */
export const PUSH_TESTED = 'user.push_tested';
/** MUT-434: which agents a person connected is theirs, not the profile's financial history. MUT-507: nor is their invoice inbox. */
export const SESSION_ONLY_ACTIONS = [OWED_REDATED, PAYMENT_REDATED, FEATURE_GRANTED, FEATURE_REVOKED, FEATURE_TURNED_OFF, FEATURE_TURNED_ON, AGENT_CONNECTED, AGENT_DISCONNECTED, AGENT_ACCESS_OFF, AGENT_ACCESS_ON, MCP_TOOL_CALLED, MCP_WRITE_COUNTED, SESSIONS_REVOKED, PUSH_TESTED, VAT_DOWNLOAD_LINES, ...INCOME_INVOICE_ACTIONS] as const;

/** /v1/audit — the organization's financial history for API keys (M6 brief §2). */
export function auditRoutes(store: LedgerStore): OpenAPIHono<AppEnv> {
  const app = new OpenAPIHono<AppEnv>();

  app.openapi(
    createRoute({
      method: 'get',
      path: '/v1/audit',
      tags: ['Audit'],
      summary: 'List audit events, oldest first, filtered by entity or action',
      description: 'entityType is the API’s entity name (payment, receivable, agreement, installment, retainer_charge, customer, project, attachment, …); entityId its id. Keyset pagination like every list.',
      security: [{ apiKey: [] }],
      middleware: [requireScope('audit:read')] as const,
      request: { query: ListAuditQuerySchema },
      responses: { 200: { description: 'A page', content: { 'application/json': { schema: AuditPageSchema } } }, ...validationResponse, ...errorResponses },
    }),
    async (c) => {
      const { organization } = c.get('auth');
      const q = c.req.valid('query');
      // MUT-42, MUT-194: expense and conversion activity is a hosted profile's own; Malafat's key never lists it,
      // not even when it asks for that entity type by name. MUT-223: nor a person's own re-dates, excluded by action.
      const page = await store.audit.list(organization.id, { ...(q.entityType ? { entityType: q.entityType } : {}), ...(q.entityId ? { entityId: q.entityId } : {}), ...(q.action ? { action: q.action } : {}), excludeEntityTypes: SESSION_ONLY_ENTITY_TYPES, excludeActions: SESSION_ONLY_ACTIONS }, toPageRequest(q));
      return c.json({ items: page.items.map(serializeAuditEvent), nextCursor: encodeNextCursor(page.nextCursor) }, 200);
    },
  );

  return app;
}
