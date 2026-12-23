import type { Context } from 'hono';
import type { AppEnv } from '../auth/middleware.js';
import { doorOf } from '../usage/kinds.js';

/**
 * MUT-1337: how a receipt a person starts arrives. A device session (the phone app) is `PHONE`; the portal, Malafat,
 * MCP and agents are `UPLOAD`. (`EMAIL` is set by the forwarding intake, never here.)
 */
export function receiptSourceOf(c: Context<AppEnv>): 'UPLOAD' | 'PHONE' {
  const { session, via } = c.get('identity');
  return doorOf({ kind: 'session', sessionKind: session?.kind ?? null, delegated: via != null }) === 'PHONE' ? 'PHONE' : 'UPLOAD';
}
