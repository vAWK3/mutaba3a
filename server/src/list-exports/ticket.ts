import { randomBytes, timingSafeEqual } from 'node:crypto';
import { z } from 'zod';
import { sessionDigest } from '../auth/sessions.js';

/**
 * MUT-2211: the ticket of a list export, the period downloads' shape: base64url JSON, a dot and an HMAC under the session
 * pepper (its own domain), 120 seconds, naming one stored file of one profile. Holding it proves nothing beyond that file:
 * the file is read once and removed.
 */
export const LIST_EXPORT_TICKET_TTL_MS = 120_000;

const ClaimsSchema = z.object({
  v: z.literal(1),
  org: z.string().uuid(),
  exp: z.number().int(),
  /** The stored file's id. */
  id: z.string().uuid(),
  format: z.enum(['csv', 'xlsx']),
  name: z.string().min(1).max(120),
  n: z.string(),
});
export type ListExportClaims = z.infer<typeof ClaimsSchema>;

const SIGNATURE = /^[0-9a-f]{64}$/;
const sign = (pepper: string, payload: string) => sessionDigest(pepper, `list-export:${payload}`);

export function mintListExportTicket(pepper: string, claims: Omit<ListExportClaims, 'v' | 'exp' | 'n'>, now: Date): { ticket: string; expiresAt: Date } {
  const expiresAt = new Date(now.getTime() + LIST_EXPORT_TICKET_TTL_MS);
  const payload = Buffer.from(JSON.stringify({ v: 1, ...claims, exp: expiresAt.getTime(), n: randomBytes(9).toString('base64url') })).toString('base64url');
  return { ticket: `${payload}.${sign(pepper, payload)}`, expiresAt };
}

export function verifyListExportTicket(pepper: string, ticket: string, now: Date): ListExportClaims | null {
  const parts = ticket.split('.');
  if (parts.length !== 2 || !parts[0] || !parts[1] || !SIGNATURE.test(parts[1])) return null;
  const expected = Buffer.from(sign(pepper, parts[0]), 'hex');
  const given = Buffer.from(parts[1], 'hex');
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) return null;
  try {
    const parsed = ClaimsSchema.safeParse(JSON.parse(Buffer.from(parts[0], 'base64url').toString('utf8')));
    return parsed.success && parsed.data.exp > now.getTime() ? parsed.data : null;
  } catch {
    return null;
  }
}
