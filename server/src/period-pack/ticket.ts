import { randomBytes, timingSafeEqual } from 'node:crypto';
import { z } from 'zod';
import { sessionDigest } from '../auth/sessions.js';

/**
 * MUT-314 (ADR-248, D3, D5, D22): the download ticket. Stateless: base64url JSON, a dot, and an HMAC-SHA256 of the
 * payload under the session pepper (domain-separated from every other digest), compared in constant time. It lives
 * 120 s and names one download (`type`) for one caller (`kind` and `sub`) on one profile, over one range, as of one
 * moment. Holding it proves nothing by itself: the stream checks the caller's access again (access.ts).
 */
export const TICKET_TTL_MS = 120_000;

/** MUT-1170: `documents` = the receipts plus the issued documents, in one zip. */
export const DOWNLOAD_TYPES = ['report', 'receipts', 'documents'] as const;
export type DownloadType = (typeof DOWNLOAD_TYPES)[number];
/** MUT-1336 (ADR-248 addendum): the receipts library's selection zip. Not a period type: it has no months. */
export const SELECTION_TYPE = 'receipts-selection';
/** MUT-1636: the issued documents' selection zip (the documents list's Download), by id or by the list's filter. */
export const ISSUED_SELECTION_TYPE = 'issued-selection';
/** MUT-1323: the detailed VAT report (PCN874) of one VAT period. Not a `DownloadType`: it is a file of one period, never a link's. */
export const VAT_DETAILED_TYPE = 'vat-detailed';
/** MUT-1336: most receipts one selection zip may hold; a ticket's `ids` never exceed it. */
export const SELECTION_MAX_FILES = 200;
export type DownloadKind = 'member' | 'accountant' | 'link';

const IsoDay = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

/** MUT-1336: the library's filter as the store takes it (receipts/library-filter.ts), checked at the mint. */
const SelectionFilterSchema = z
  .object({
    filingStatus: z.enum(['TO_REVIEW', 'FILED']).optional(),
    from: IsoDay.optional(),
    to: IsoDay.optional(),
    invoiceFrom: IsoDay.optional(),
    invoiceTo: IsoDay.optional(),
    invoiceNone: z.literal(true).optional(),
  })
  .strict();
export type SelectionFilterClaim = z.infer<typeof SelectionFilterSchema>;

/** MUT-1636: the documents list's filter as the zip takes it (the same keys as a bulk send's), checked at the mint. */
const IssuedFilterSchema = z
  .object({
    state: z.enum(['unpaid', 'overdue', 'paid', 'cancelled']).optional(),
    notSent: z.literal(true).optional(),
    q: z.string().min(1).max(100).optional(),
    from: IsoDay.optional(),
    to: IsoDay.optional(),
    docType: z.string().max(40).optional(),
    customerId: z.string().uuid().optional(),
    currency: z.string().length(3).optional(),
  })
  .strict();
export type IssuedFilterClaim = z.infer<typeof IssuedFilterSchema>;

const ClaimsSchema = z.object({
  type: z.enum([...DOWNLOAD_TYPES, SELECTION_TYPE, ISSUED_SELECTION_TYPE, VAT_DETAILED_TYPE]),
  kind: z.enum(['member', 'accountant', 'link']),
  org: z.string().uuid(),
  /** The user id (member, accountant) or the share-link viewer id (link). */
  sub: z.string().uuid(),
  from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable(),
  to: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  asOf: z.string().datetime(),
  lang: z.enum(['ar', 'en', 'he']),
  /** The session that minted a member's or accountant's ticket (its id: no credential); null for a link. */
  sid: z.string().uuid().nullable(),
  /** MUT-593: the delegated grant that minted a member's ticket in place of a session (Malafat acting as the person). */
  gid: z.string().uuid().nullable().optional(),
  /** MUT-1170: a `documents` ticket whose minter could read the profile's issued documents; the stream checks again. */
  iss: z.boolean().optional(),
  /** MUT-1336: a `receipts-selection` ticket names its receipts by id (unique, at most 200) or by the library's filter, never both. */
  ids: z.array(z.string().uuid()).min(1).max(SELECTION_MAX_FILES).optional(),
  filter: SelectionFilterSchema.optional(),
  /** MUT-1636: an `issued-selection` ticket names its documents by id (the `ids` above) or by this filter, never both. */
  issuedFilter: IssuedFilterSchema.optional(),
  /** MUT-2800: an `issued-selection` ticket's one choice for every document whose original already went out. */
  mark: z.enum(['COPY', 'CERTIFIED_COPY']).optional(),
  /** MUT-1323: a `vat-detailed` ticket's VAT period key (`2026-B5`); its `from`/`to` are the period's first and last days. */
  vatPeriod: z.string().regex(/^\d{4}-(?:M(?:[1-9]|1[0-2])|B[1-6]|Y)$/).optional(),
});
export type TicketClaims = z.infer<typeof ClaimsSchema>;

/** Only a selection ticket carries `ids` or a filter, and it carries exactly one of them (unique ids); each type its own filter. */
function wellFormed(claims: TicketClaims): boolean {
  // MUT-1323: a VAT period key on the vat-detailed ticket, and only there.
  if ((claims.type === VAT_DETAILED_TYPE) !== (claims.vatPeriod !== undefined)) return false;
  const named = (claims.ids ? 1 : 0) + (claims.filter ? 1 : 0) + (claims.issuedFilter ? 1 : 0);
  if (claims.type !== SELECTION_TYPE && claims.type !== ISSUED_SELECTION_TYPE) return named === 0;
  if (claims.type === SELECTION_TYPE && claims.issuedFilter) return false;
  if (claims.type === ISSUED_SELECTION_TYPE && claims.filter) return false;
  return named === 1 && (!claims.ids || new Set(claims.ids).size === claims.ids.length);
}

const PayloadSchema = ClaimsSchema.extend({ v: z.literal(1), exp: z.number().int(), n: z.string() });

/** An HMAC-SHA256 digest as `sessionDigest` writes it. */
const SIGNATURE_PATTERN = /^[0-9a-f]{64}$/;

const sign = (pepper: string, payload: string) => sessionDigest(pepper, `period-download:${payload}`);

export function mintTicket(pepper: string, claims: TicketClaims, now: Date): { ticket: string; expiresAt: Date } {
  const expiresAt = new Date(now.getTime() + TICKET_TTL_MS);
  const payload = Buffer.from(JSON.stringify({ v: 1, ...claims, exp: expiresAt.getTime(), n: randomBytes(9).toString('base64url') })).toString('base64url');
  return { ticket: `${payload}.${sign(pepper, payload)}`, expiresAt };
}

/** A verified ticket: its claims, and its nonce and expiry (for single use). */
export type VerifiedTicket = TicketClaims & { n: string; exp: number };

/** The ticket's claims, or null when it is malformed, forged, of the wrong shape, or expired. */
export function verifyTicket(pepper: string, ticket: string, now: Date): VerifiedTicket | null {
  const parts = ticket.split('.');
  if (parts.length !== 2 || !parts[0] || !parts[1]) return null;
  const [payload, signature] = parts as [string, string];
  // MUT-955: only the canonical form (64 lowercase hex). Buffer.from(…, 'hex') is lenient: it reads uppercase, drops a
  // trailing odd character and stops at the first non-hex one, so other spellings of a valid signature would pass.
  if (!SIGNATURE_PATTERN.test(signature)) return null;
  const expected = Buffer.from(sign(pepper, payload), 'hex');
  const given = Buffer.from(signature, 'hex');
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) return null;
  let decoded: unknown;
  try {
    decoded = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
  } catch {
    return null;
  }
  const parsed = PayloadSchema.safeParse(decoded);
  if (!parsed.success || parsed.data.exp <= now.getTime() || !wellFormed(parsed.data)) return null;
  return { ...ClaimsSchema.parse(parsed.data), n: parsed.data.n, exp: parsed.data.exp };
}
