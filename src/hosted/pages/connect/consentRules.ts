import type { Schemas } from '../../api/client';

/**
 * MUT-2237 (wireframe B, decisions D3): who sees the extra "did you start this?" step, which access the choice starts
 * on, and what the decision request carries. Mirrors the server's rule in `server/src/oauth/service.ts` `decide`:
 * an UNVERIFIED redirect needs `acknowledgeUnverified` unless MTB3A registered the app itself (CONFIDENTIAL, Malafat).
 */
type Client = Schemas['OAuthAuthorizationRequest']['client'];
type Scope = Schemas['OAuthAuthorizationRequest']['scopes'][number];
export type ConsentAccess = 'read' | 'write';
export type ConsentDecisionBody = Schemas['OAuthDecisionRequest'];

export function needsUnverifiedStep(client: Client): boolean {
  return client.trust === 'UNVERIFIED' && client.kind !== 'CONFIDENTIAL';
}

/** The choice is offered only when the app asked to read and to add. */
export function offersAccessChoice(scopes: readonly Scope[]): boolean {
  return scopes.includes('read') && scopes.includes('write');
}

/** Read and add for Claude and apps on this computer (ADR-197 D5 kept), Read only for an unverified app. */
export function defaultAccess(client: Client): ConsentAccess {
  return needsUnverifiedStep(client) ? 'read' : 'write';
}

export function decisionBody(input: { decision: 'approve' | 'deny'; client: Client; scopes: readonly Scope[]; access: ConsentAccess }): ConsentDecisionBody {
  if (input.decision === 'deny') return { decision: 'deny' };
  const scopes = offersAccessChoice(input.scopes) ? (input.access === 'read' ? ['read'] : ['read', 'write']) : [...input.scopes];
  return { decision: 'approve', scopes, ...(needsUnverifiedStep(input.client) ? { acknowledgeUnverified: true } : {}) };
}
