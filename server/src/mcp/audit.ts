import type { AgentIdentity } from '../auth/middleware.js';
import type { LedgerStore } from '../repositories/ports.js';
import type { McpCallOutcome } from './context.js';

/** MUT-2235: one audit row per /mcp tool call, hidden from API keys on /v1/audit (SESSION_ONLY_ACTIONS). */
export const MCP_TOOL_CALLED = 'mcp.tool_called';

export interface McpCallAudit {
  agent: AgentIdentity;
  tool: string;
  /** The profile id the call named; written only when the person belongs to it, so an agent's guess leaves no foreign id behind. */
  requestedProfileId: string | undefined;
  outcome: McpCallOutcome;
  requestId: string;
}

/**
 * The row lands on the named profile when the person is a member, else on their first profile (a call with no profile,
 * a foreign or unknown id). No record content: the tool name, the outcome and who asked. A person with no profile
 * gets no row.
 */
export async function auditMcpCall(store: Pick<LedgerStore, 'memberships' | 'audit'>, call: McpCallAudit): Promise<void> {
  const { user, grant } = call.agent;
  const named = call.requestedProfileId ? await store.memberships.find(user.id, call.requestedProfileId) : null;
  const anchor = named ?? (await store.memberships.listByUser(user.id))[0];
  if (!anchor) return;
  await store.audit.append({
    organizationId: anchor.organizationId,
    actorType: 'USER',
    actorId: user.id,
    action: MCP_TOOL_CALLED,
    entityType: 'oauth_grant',
    entityId: grant.id,
    metadata: { tool: call.tool, outcome: call.outcome, oauthClientId: grant.clientId, ...(named ? { profileId: named.organizationId } : {}) },
    requestId: call.requestId,
  });
}
