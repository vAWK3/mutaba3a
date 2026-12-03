import { createHmac, randomBytes } from 'node:crypto';
import { ApiError } from '../errors.js';
import type { EmployeeRecord, EmployeeUploadLinkRecord } from '../repositories/ports.js';

/**
 * MUT-993 (ADR-396): an employee's upload link. The token is 32 random bytes (base64url), shown once; only its keyed
 * digest is stored (HMAC-SHA256 under the session pepper, context `upload-link`), so a database copy can't be turned
 * back into working links (unlike Malafat's `GuestUploadLink`, which keeps the token). Pure, apart from the crypto.
 */
export const UPLOAD_LINK_TTL_DAYS = 14;
const DAY_MS = 86_400_000;
const TOKEN_BYTES = 32;

/** Rate limits on the public routes (ticket: 30 an hour per link, 60 an hour per client address). */
export const UPLOAD_LINK_POLICY = { perLinkPerHour: 30, perIpPerHour: 60 } as const;

export function newUploadToken(): string {
  return randomBytes(TOKEN_BYTES).toString('base64url');
}

export function uploadTokenDigest(pepper: string, token: string): string {
  return createHmac('sha256', pepper).update(`upload-link\u0000${token}`).digest('hex');
}

export const uploadLinkExpiry = (at: Date): Date => new Date(at.getTime() + UPLOAD_LINK_TTL_DAYS * DAY_MS);

/** One answer for every refusal of a token (unknown, expired, revoked, employee gone): no oracle (AC1). */
export function linkNotUsable(): ApiError {
  return new ApiError('NOT_FOUND', 'This link can no longer be used', { reason: 'LINK_NOT_USABLE' });
}

/** Whether the link opens now: not revoked, not expired, and its employee still there. */
export function isUsable(link: EmployeeUploadLinkRecord | null, employee: EmployeeRecord | null, now: Date): boolean {
  return link !== null && employee !== null && link.revokedAt === null && link.expiresAt.getTime() > now.getTime() && employee.id === link.employeeId;
}
