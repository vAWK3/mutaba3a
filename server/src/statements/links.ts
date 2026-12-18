import { createHmac, randomUUID } from 'node:crypto';
import { sessionDigest } from '../auth/sessions.js';
import { ApiError } from '../errors.js';
import type { LedgerStore, StatementLinkRecord } from '../repositories/ports.js';

/**
 * MUT-665: the rules of a live statement link. One live link per client and currency (the partial unique index); the
 * token is derived from the link's id with the session pepper and never stored, so the owner can copy the same link
 * again while a database leak reveals no URL; the row keeps its digest only. Rotating the pepper turns every
 * statement link off, as it signs everyone out (INFRA.md).
 */

/** Links one owner may create per hour, across their profiles (the share links' budget, MUT-560). */
export const STATEMENT_LINK_CREATE_POLICY = { perUserPerHour: 20 } as const;

/** Requests one client address may make per minute on the public page and its PDF (the share links' view budget). */
export const STATEMENT_LINK_VIEW_IP_POLICY = { perIpPerMinute: 120 } as const;

/** How long after turning a link off its Undo can bring it back. */
export const STATEMENT_LINK_RESTORE_MS = 10 * 60 * 1000;

/** The longest statement a PDF prints; longer answers 422 STATEMENT_TOO_LONG ("pick a shorter period"). */
export const MAX_STATEMENT_PDF_LINES = 3000;

/** The live page shows the latest this many lines; the opening balance carries what came before (never re-summed). */
export const LIVE_PAGE_MAX_LINES = 500;

const TOKEN_LENGTH = 22;

/** The link's token: base64url(HMAC-SHA256(pepper, "statement-link:" + id)), 22 characters (132 bits). */
export function statementLinkToken(pepper: string, linkId: string): string {
  return createHmac('sha256', pepper).update(`statement-link:${linkId}`).digest('base64url').slice(0, TOKEN_LENGTH);
}

/** The token travels in the fragment, so it never reaches a server log; the page posts it to the API. */
export function statementLinkUrl(origin: string, token: string): string {
  return `${origin.replace(/\/+$/, '')}/s#${token}`;
}

/** A link's token is 22 base64url characters; anything else is answered as unknown without a lookup. */
export function isStatementLinkToken(token: string): boolean {
  return /^[A-Za-z0-9_-]{22}$/.test(token);
}

/** Unknown token, archived client, closed or closing account: the visitor's one calm page (D23). */
export function statementLinkUnavailable(): ApiError {
  return new ApiError('NOT_FOUND', 'This statement link is no longer active', { reason: 'STATEMENT_LINK_UNAVAILABLE' });
}

/** Turned off by its owner (D23): 410, though the visitor's page reads the same as for an unknown link. */
export function statementLinkOff(): ApiError {
  return new ApiError('STATEMENT_LINK_OFF', 'This statement link is no longer active');
}

/** Whether a turned-off link is still within its Undo window at `now`. */
export function canRestore(link: Pick<StatementLinkRecord, 'revokedAt'>, now: Date): boolean {
  return link.revokedAt !== null && now.getTime() - link.revokedAt.getTime() <= STATEMENT_LINK_RESTORE_MS;
}

/**
 * MUT-665 / MUT-2006: the customer's live link in one currency: the one that exists, else a new one (the store keeps one
 * live link per client and currency). The statement route and the customer reminder both come here, so the rule lives once.
 */
export async function ensureLiveLink(
  store: Pick<LedgerStore, 'statementLinks'>,
  pepper: string,
  input: { organizationId: string; customerId: string; currency: string; language: string; userId: string; at: Date },
): Promise<{ kind: 'created' | 'existing'; link: StatementLinkRecord }> {
  const id = randomUUID();
  return store.statementLinks.create({
    id,
    organizationId: input.organizationId,
    customerId: input.customerId,
    currency: input.currency,
    language: input.language,
    tokenDigest: sessionDigest(pepper, statementLinkToken(pepper, id)),
    createdByUserId: input.userId,
    at: input.at,
  });
}
