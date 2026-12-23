import { ApiError } from '../errors.js';
import type { McpContext } from './context.js';

/** MUT-2236: one row per write an agent actually made, on the grant. Counted by `audit.countSince`; carries the tool only, no record content. */
export const MCP_WRITE_COUNTED = 'mcp.write';

/** The default cap: writes one OAuth grant may make in any 24 hours. A person confirming each entry stays far below it. */
export const DEFAULT_MCP_WRITE_CAP = 50;
export const MCP_WRITE_WINDOW_MS = 24 * 3_600_000;

export const WRITE_CAP_MESSAGE = 'This connection has reached its daily limit for writing to MTB3A. Tell the person, and do not retry before tomorrow.';

export interface WriteCapOptions {
  /** MCP_WRITES_PER_GRANT_PER_DAY; 0 refuses every write. */
  writeCap: number;
}

const grantFilter = (ctx: McpContext) => ({ entityType: 'oauth_grant', entityId: ctx.agent.grant.id, action: MCP_WRITE_COUNTED });

/** Refuses (429, audited as `rejected` by the route) once the grant has made `cap` writes in the last 24 hours. Fails closed: a count that cannot be read refuses the write. */
export async function assertUnderWriteCap(ctx: McpContext, cap: number): Promise<void> {
  const since = new Date(ctx.now().getTime() - MCP_WRITE_WINDOW_MS);
  const made = await ctx.store.audit.countSince(grantFilter(ctx), since);
  if (made >= cap) throw new ApiError('RATE_LIMITED', WRITE_CAP_MESSAGE, { cap, windowHours: 24 });
}

/** The row that counts one write. Written right after the record exists, on the profile the write touched (or the person's first profile for the inbox). */
export async function recordWrite(ctx: McpContext, tool: string, organizationId?: string): Promise<void> {
  const anchor = organizationId ?? (await ctx.store.memberships.listByUser(ctx.agent.user.id))[0]?.organizationId;
  // No profile means no row to hang the count on, and a write needs one anyway: refuse rather than write uncounted.
  if (!anchor) throw new ApiError('NOT_FOUND', 'Profile not found. Call list_profiles for the profiles you can use.');
  await ctx.store.audit.append({
    organizationId: anchor,
    actorType: 'USER',
    actorId: ctx.agent.user.id,
    action: MCP_WRITE_COUNTED,
    entityType: 'oauth_grant',
    entityId: ctx.agent.grant.id,
    metadata: { tool },
    requestId: ctx.requestId,
  });
}
