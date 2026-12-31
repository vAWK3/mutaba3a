import { ApiError } from '../errors.js';
import type { LedgerStore } from '../repositories/ports.js';
import type { MembershipRole } from '../repositories/ports.js';
import { narrowByRole, roleCell, type FirmRole } from './firm-roles.js';
import { mayWriteAgreements, mayWritePayments } from './money-roles.js';
import { isScope, type Scope } from './scopes.js';
import { ownsProfile } from '../personal-profile.js';

/**
 * The writability matrix (hosted-portal.md §5, ADR-037 decision 7) — the one
 * table that says what each principal may do per domain on a hosted profile.
 * The brief's table between the `writability-matrix` markers and this const
 * must stay identical (MUT-39 drift test).
 *
 * MUT-38 derives a session's effective scopes and the `access` map of
 * GET /v1/me from it; MUT-39 maps a refused write to READ_ONLY_PROFILE in
 * authenticate() and requireScope(), and drives the store guard
 * (store-guard.ts) from the same rows.
 */
export type Domain = 'integration' | 'customers' | 'projects' | 'agreements' | 'payments' | 'attachments' | 'summaries' | 'audit' | 'expenses' | 'capture' | 'identity' | 'conversions' | 'issuing' | 'bills' | 'people' | 'ledger' | 'entitlements' | 'budgets';
export type Access = 'read-write' | 'read' | 'none';
export type WriterOfRecord = 'MALAFAT' | 'USER' | null;
/** The two columns of the matrix that are enforced on the server. */
export type Principal = 'apiKey' | 'session';
/**
 * Whose ledger a hosted profile is: Malafat's when its integration is CONNECTED,
 * otherwise null (a personal profile in MUT-65's sense). Null also covers a firm
 * with no Malafat link; a person's own profile (MUT-120) is
 * `organization.personalOwnerUserId`, not this.
 */
export type ProfileWriter = 'MALAFAT' | null;

export interface MatrixRow {
  domain: Domain;
  /** As published in the brief; `expenses:*` are session-only scopes (MUT-42 D4), never issuable to a key. */
  scopes: readonly string[];
  /** The brief's "Routes covered" cell, verbatim. */
  routes: string;
  apiKey: Access;
  session: Access;
  writerOfRecord: WriterOfRecord;
}

export const WRITABILITY_MATRIX: readonly MatrixRow[] = [
  { domain: 'integration', scopes: ['integration:read', 'integration:write'], routes: '/v1/integration*, /v1/api-keys/self/revoke', apiKey: 'read-write', session: 'none', writerOfRecord: null },
  { domain: 'customers', scopes: ['customers:read', 'customers:write'], routes: '/v1/customers*, /v1/import/*', apiKey: 'read-write', session: 'read', writerOfRecord: 'MALAFAT' },
  { domain: 'projects', scopes: ['projects:read', 'projects:write'], routes: '/v1/projects*, /v1/import/*', apiKey: 'read-write', session: 'read', writerOfRecord: 'MALAFAT' },
  { domain: 'agreements', scopes: ['agreements:read', 'agreements:write'], routes: '/v1/agreements*, /v1/installments/*, /v1/retainers* (except charges), /v1/fee-proposals*, /v1/vat-rates, /v1/settings/vat', apiKey: 'read-write', session: 'read', writerOfRecord: 'MALAFAT' },
  { domain: 'payments', scopes: ['payments:read', 'payments:write'], routes: '/v1/receivables*, /v1/payments*, /v1/allocations/*, /v1/retainers/{id}/charges, /v1/operations/*, /v1/income-invoices*', apiKey: 'read-write', session: 'read', writerOfRecord: 'MALAFAT' },
  { domain: 'attachments', scopes: ['attachments:read', 'attachments:write'], routes: '/v1/attachments*', apiKey: 'read-write', session: 'read', writerOfRecord: 'MALAFAT' },
  { domain: 'summaries', scopes: ['summaries:read'], routes: '/v1/summaries/* (except expenses, payables)', apiKey: 'read', session: 'read', writerOfRecord: null },
  { domain: 'audit', scopes: ['audit:read'], routes: '/v1/audit', apiKey: 'read', session: 'none', writerOfRecord: null },
  { domain: 'expenses', scopes: ['expenses:read', 'expenses:write'], routes: '/v1/expenses*, /v1/expense-categories*, /v1/expense-groups*, /v1/vendors*, /v1/suppliers*, /v1/payment-accounts*, /v1/summaries/expenses', apiKey: 'read', session: 'read-write', writerOfRecord: 'USER' },
  // MUT-61: a person recording money they were handed, on any hosted profile — a Malafat-fed one included. Its own
  // row so it never widens `payments`: Owed, settle, credits and allocations stay the payments row's business.
  { domain: 'capture', scopes: ['capture:write'], routes: '/v1/income*', apiKey: 'none', session: 'read-write', writerOfRecord: 'USER' },
  // MUT-182: a person's own standalone profiles are part of who they are on the server, not of any one profile's books.
  { domain: 'identity', scopes: [], routes: '/v1/me, /v1/me/*, /v1/sessions/current, /v1/profiles*', apiKey: 'none', session: 'read-write', writerOfRecord: 'USER' },
  // MUT-161: logged currency conversions. Session-only, same shape as `expenses` (full CRUD since MUT-194), no API key access.
  { domain: 'conversions', scopes: ['conversions:read', 'conversions:write'], routes: '/v1/conversions*', apiKey: 'none', session: 'read-write', writerOfRecord: 'USER' },
  // MUT-568 (ADR-260): issued documents. Session-only; the routes also need the owner's `invoicing` feature and refuse a Malafat-connected profile.
  { domain: 'issuing', scopes: ['issuing:read', 'issuing:write'], routes: '/v1/issuer*, /v1/issuing/*, /v1/issued-documents*', apiKey: 'none', session: 'read-write', writerOfRecord: 'USER' },
  // MUT-308 (ADR-360): a firm's vendor bills and what it paid on them. Session-only; the routes also need firm features
  // on (409 NOT_A_FIRM). MUT-305 narrows it by role (firm-books §4.2: SUBMITTER none).
  { domain: 'bills', scopes: ['bills:read', 'bills:write'], routes: '/v1/bills*, /v1/bill-payments*, /v1/summaries/payables', apiKey: 'none', session: 'read-write', writerOfRecord: 'USER' },
  // MUT-1882 (ADR-543): the people directory, who works where. A partner app's key only; the owner edits employees through payroll's door.
  { domain: 'people', scopes: ['people:read', 'people:write'], routes: '/v1/people/*', apiKey: 'read-write', session: 'none', writerOfRecord: null },
  // MUT-1280 (ADR-564 d7): the books. No session holds it by default: a firm's Bookkeeper does (LEDGER_ROLE), and a writing
  // accountant through /v1/clients. Owners never (G3).
  { domain: 'ledger', scopes: ['ledger:read', 'ledger:write'], routes: '/v1/ledger/*', apiKey: 'none', session: 'none', writerOfRecord: null },
  // MUT-1515 (ADR-743): a profile's budgets. Session-only; approving is the owners' (the route checks), a submitter sees none.
  { domain: 'budgets', scopes: ['budgets:read', 'budgets:write'], routes: '/v1/budgets*, /v1/budget-lines*, /v1/profile/fiscal-year', apiKey: 'none', session: 'read-write', writerOfRecord: 'USER' },
  // MUT-1751 (ADR-519): what the profile has switched on. Every member reads it; only an app grants (MUT-1782), never a session.
  { domain: 'entitlements', scopes: ['entitlements:read', 'entitlements:grant'], routes: '/v1/entitlements*', apiKey: 'read-write', session: 'read', writerOfRecord: null },
];

function granted(access: Access, scope: string): boolean {
  if (access === 'none') return false;
  return access === 'read-write' || scope.endsWith(':read');
}

export function matrixRow(domain: Domain): MatrixRow {
  const row = WRITABILITY_MATRIX.find((r) => r.domain === domain);
  if (!row) throw new Error(`No writability row for ${domain}`);
  return row;
}

/** The row a scope belongs to, e.g. `payments:write` → payments. */
export function domainOfScope(scope: string): Domain | undefined {
  return WRITABILITY_MATRIX.find((r) => r.scopes.includes(scope))?.domain;
}

export function mayRead(principal: Principal, domain: Domain): boolean {
  return matrixRow(domain)[principal] !== 'none';
}

export function mayWrite(principal: Principal, domain: Domain): boolean {
  return matrixRow(domain)[principal] === 'read-write';
}

/**
 * MUT-65: the three rows whose session column is a function of the profile,
 * not a constant (hosted-portal.md §5a amendment, ADR-037 decision 7). A
 * personal profile (profileWriter === null) may write customers, projects
 * and payments through its own session; a Malafat-fed one still cannot —
 * the matrix's static `session` value for these rows keeps meaning exactly
 * that case. Every other row is unaffected and stays driven by the static
 * `WRITABILITY_MATRIX` alone.
 */
export const PROFILE_DEPENDENT_DOMAINS: ReadonlySet<Domain> = new Set(['customers', 'projects', 'payments']);

/**
 * MUT-712 (ADR-367): on a Malafat firm the `payments` and `capture` rows follow the person's membership role (`moneyRole`),
 * not a writer of record. `moneyRole` undefined is the legacy question (no role known): payments stay read, capture
 * stays open. A moneyRole of null (an accountant) or SUBMITTER holds neither. MUT-305's firm role then narrows the result.
 */
export const ROLE_GATED_DOMAINS: ReadonlySet<Domain> = new Set(['payments', 'capture']);

function malafatMoneyAccess(domain: Domain, moneyRole: MembershipRole | null | undefined): Access {
  if (moneyRole === undefined) return domain === 'capture' ? 'read-write' : 'read';
  return mayWritePayments(moneyRole) ? 'read-write' : 'read';
}

/**
 * The session column for `domain`, as a function of the profile rather than the static matrix, for the profile-dependent
 * rows; on a Malafat firm, money (`payments`, `capture`) follows `moneyRole` (MUT-712). MUT-305 (ADR-099 D1): narrowed by
 * the member's firm role (`firmRoleOf`; null where roles don't apply, which is exactly the answer before MUT-305). The
 * route check, the store guard and GET /v1/me all ask here. `viaMalafat`: Malafat itself acts as the person on a firm it
 * is connected to (`actsThroughMalafat`), never another partner app.
 */
export function sessionAccessFor(domain: Domain, profileWriter: ProfileWriter, role: FirmRole | null = null, moneyRole?: MembershipRole | null, viaMalafat = false): Access {
  // MUT-1280: only the Bookkeeper's membership opens the books, whatever the profile or the writer of record.
  if (domain === 'ledger') return role === 'BOOKKEEPER' || moneyRole === 'BOOKKEEPER' ? 'read-write' : 'none';
  const base: Access =
    profileWriter === 'MALAFAT' && ROLE_GATED_DOMAINS.has(domain)
      ? malafatMoneyAccess(domain, moneyRole)
      : viaMalafat && domain === 'agreements'
        ? // MUT-718 (ADR-369): Malafat acting as a Partner writes agreements and retainers; a cookie or device session never does.
          // MUT-2785: whoever owns the firm's money, so the switch (MUT-1899) never takes them from Malafat.
          mayWriteAgreements(moneyRole ?? null)
          ? 'read-write'
          : 'read'
        : PROFILE_DEPENDENT_DOMAINS.has(domain)
        ? profileWriter === null
          ? 'read-write'
          : 'read'
        : matrixRow(domain).session;
  return role ? narrowByRole(base, roleCell(domain, role)) : base;
}

/** The scopes a session holds on a specific profile, narrowed by (MUT-305) the member's firm role. */
export function sessionScopesFor(profileWriter: ProfileWriter, role: FirmRole | null = null, moneyRole?: MembershipRole | null, viaMalafat = false): readonly Scope[] {
  return WRITABILITY_MATRIX.flatMap((row) => row.scopes.filter((s) => granted(sessionAccessFor(row.domain, profileWriter, role, moneyRole, viaMalafat), s))).filter(isScope);
}

/** `mayWrite`, but correct for a session on a specific profile; unchanged for every other case. */
export function mayWriteFor(principal: Principal, domain: Domain, profileWriter: ProfileWriter, role: FirmRole | null = null, moneyRole?: MembershipRole | null, viaMalafat = false): boolean {
  if (principal === 'session') return sessionAccessFor(domain, profileWriter, role, moneyRole, viaMalafat) === 'read-write';
  return mayWrite(principal, domain);
}

/**
 * MUT-870 (TD-177): who may write the clients and matters (`customers`, `projects`) of a profile no writer of record
 * holds. The matrix gives every session on such a profile `customers:write` and `projects:write` (MUT-65), and
 * FIRM_ROLE_MATRIX takes them from a SUBMITTER; but a member who neither owns the profile nor holds a firm role that
 * writes them (a membership on a profile with no team features that isn't a co-owner's, ADR-066: a writer-null firm is
 * nobody's own) must not create, edit or archive them through the API either; the portal already hides the Add rows.
 * Allowed: its owners (`ownsProfile`: the creator, co-owners, a Malafat-synced partner) and a member whose firm role is
 * OWNER (a partner) or BOOKKEEPER (FIRM_ROLE_MATRIX: customers and projects "as session"). API keys, accountants (their
 * own allowlist, MUT-1725) and Malafat acting as the person (`via`) are outside this rule.
 */
export function firmRecordsWriteAllowed(organization: Parameters<typeof ownsProfile>[0], userId: string, membershipRole: MembershipRole | null, firmRole: FirmRole | null): boolean {
  return ownsProfile(organization, userId, membershipRole) || firmRole === 'OWNER' || firmRole === 'BOOKKEEPER';
}

/** MUT-870: the refusal, as ROLE_NOT_PERMITTED (the role, not the profile, is what takes the write away) with `reason: FIRM_ROLE`. */
export function firmRecordsRefusal(domain: 'customers' | 'projects', membershipRole: MembershipRole | null): ApiError {
  return new ApiError('ROLE_NOT_PERMITTED', `Only the profile's owners and bookkeepers change its ${domain}`, { reason: 'FIRM_ROLE', domain, role: membershipRole });
}

/**
 * The refusal for a write the matrix does not grant (ADR-037 decision 7).
 * On a row Malafat writes it is READ_ONLY_PROFILE, carrying the profile's own
 * writer of record so the UI can explain; anywhere else the principal simply
 * has no business there. Neither names another organization.
 */
export function writeRefusal(domain: Domain, profileWriter: ProfileWriter, role?: MembershipRole | null): ApiError {
  // MUT-712: money on a Malafat firm is refused by role, and the refusal says so (the apps read details.role).
  if (profileWriter === 'MALAFAT' && ROLE_GATED_DOMAINS.has(domain) && role !== undefined) {
    return new ApiError('READ_ONLY_PROFILE', `Your role can't record this on a Malafat firm`, { domain, writerOfRecord: profileWriter, role });
  }
  if (matrixRow(domain).writerOfRecord !== 'MALAFAT') {
    return new ApiError('PRINCIPAL_NOT_ACCEPTED', 'This operation does not accept this kind of credential');
  }
  const message =
    profileWriter === 'MALAFAT'
      ? `Malafat is the writer of record for ${domain} on this profile; change them in Malafat`
      : `${domain} are read-only on this profile`;
  return new ApiError('READ_ONLY_PROFILE', message, { domain, writerOfRecord: profileWriter });
}

/**
 * MUT-559 (ADR-245): the domains an accountant reads on a profile shared with them. Customers and projects only so
 * income rows carry their client's and matter's names; agreements, audit, integration and identity are never theirs.
 * MUT-799 (TD-390, Basel 2026-12-03): `bills` too, so an accountant reads what a firm owes (its bills, bill payments and
 * payables summary); only the `bills:read` scope is theirs, so every bill write stays refused.
 */
export const ACCOUNTANT_DOMAINS: ReadonlySet<Domain> = new Set(['expenses', 'payments', 'attachments', 'summaries', 'conversions', 'customers', 'projects', 'issuing', 'bills', 'budgets']);

/**
 * MUT-1725 (ADR-512 d5): the domains an office with a writing grant writes in a client's books: expenses (with vendors,
 * categories, groups and receipts), budgets (MUT-1515, never approving one), money (`payments`: owed, settle, credits; `capture`: income), the receipts library's
 * attachments, customers, and (MUT-1280) the ledger. Never issuing, bills, conversions, projects, agreements, integration or identity.
 */
export const ACCOUNTANT_WRITE_DOMAINS: ReadonlySet<Domain> = new Set(['expenses', 'payments', 'capture', 'attachments', 'customers', 'ledger', 'budgets']);

/**
 * MUT-1725: the money role an office writes with: BOOKKEEPER-equivalent, never OWNER (ADR-512 d5). On a Malafat-fed
 * client the matrix still decides (Malafat stays the writer of record for customers and payments).
 */
export const OFFICE_MONEY_ROLE: MembershipRole = 'BOOKKEEPER';

/**
 * The scopes an accountant's session holds on a shared profile: the `:read` scopes of ACCOUNTANT_DOMAINS, and (MUT-1725,
 * a writing grant with ACCOUNTANT_WRITE on) the `:write` scopes of ACCOUNTANT_WRITE_DOMAINS the profile lets a
 * bookkeeper write (`sessionAccessFor`, so a Malafat-fed client keeps its own writer of record).
 */
export function accountantScopes(write: { profileWriter: ProfileWriter } | null = null): readonly Scope[] {
  const reads = WRITABILITY_MATRIX.filter((row) => ACCOUNTANT_DOMAINS.has(row.domain)).flatMap((row) => row.scopes.filter((s) => s.endsWith(':read')));
  const writes = write ? WRITABILITY_MATRIX.filter((row) => ACCOUNTANT_WRITE_DOMAINS.has(row.domain) && officeMayWrite(row.domain, write.profileWriter)).flatMap((row) => row.scopes.filter((s) => s.endsWith(':write'))) : [];
  return [...reads, ...writes].filter(isScope);
}

/** MUT-1725: whether a writing office writes `domain` on a client whose writer of record is `profileWriter`. */
export function officeMayWrite(domain: Domain, profileWriter: ProfileWriter): boolean {
  return ACCOUNTANT_WRITE_DOMAINS.has(domain) && sessionAccessFor(domain, profileWriter, null, OFFICE_MONEY_ROLE) === 'read-write';
}

/**
 * MUT-559 (ADR-245): GETs an accountant is refused although every scope they tag is the accountant's. Kept tiny and
 * explicit, keyed as the route-access index keys them (a test fails if one names no route):
 *  - the retainer charges: tagged payments:read (Malafat's key reads them as payments, and the matrix's agreements row
 *    says "except charges"), but they return the retainer's agreement terms and the charges its terms post.
 *  - MUT-589: an expense's move preview, tagged expenses:read: it is the first half of a move (a write), and it reads
 *    the person's other profiles.
 */
/**
 * MUT-665: reads that are a POST only because they carry a body (the statement's note and layout; nothing is stored).
 * MUT-1336: the receipts library's zip ticket is one too (the ids or filter ride in the body; a ticket is minted, nothing stored).
 * MUT-1640: starting a large documents zip is one too (a queued job is bookkeeping; the profile's records are only read).
 * MUT-2546: the search is one (what is typed rides in the body, so no request log keeps it).
 * They pass the accountant's method gate, then the same scope check a GET gets, and the store guard still refuses any write.
 */
export const ACCOUNTANT_READ_POSTS: ReadonlySet<string> = new Set(['POST /v1/customers/:customerId/statement/pdf', 'POST /v1/receipts/zip-ticket', 'POST /v1/issued-documents/zip-ticket', 'POST /v1/issued-documents/download-check', 'POST /v1/period-downloads/documents-job', 'POST /v1/search']);

/**
 * MUT-507 (ADR-448 decision 2): the invoice inbox is not offered to accountants in v1; tagged payments:read, its reads
 * would otherwise open to them.
 */
const INVOICE_INBOX_READS = ['GET /v1/income-invoices', 'GET /v1/income-invoices/counts', 'GET /v1/income-invoices/:invoiceId', 'GET /v1/income-invoices/:invoiceId/file', 'GET /v1/invoice-copies', 'GET /v1/invoice-copies/emails'];

// MUT-2545: a quote not sent yet is the business's own draft, never its accountant's.
export const ACCOUNTANT_EXCLUDED_ROUTES: ReadonlySet<string> = new Set(['GET /v1/quote-drafts/:draftId', 'GET /v1/retainers/:agreementId/charges', 'GET /v1/expenses/:expenseId/move-preview', 'GET /v1/expenses/without-receipt', 'GET /v1/business-lookup', ...INVOICE_INBOX_READS, 'GET /v1/review', 'GET /v1/review/counts', 'GET /v1/waiting', 'GET /v1/waiting/:source', 'GET /v1/books/months', 'GET /v1/unassigned', 'GET /v1/unassigned/count']);

/**
 * MUT-559 (D1): whether an accountant may call the GET `endpoint` (`METHOD /hono/:path`) whose `requireScope` tags are
 * `routeScopes` (the route-access index). Derived, not listed: at least one tag, every one of them the accountant's,
 * and not one of the few ACCOUNTANT_EXCLUDED_ROUTES. An untagged GET (the records export) is refused, as is one tagged
 * with a scope the accountant lacks, so a route added later is closed until it declares what it reads.
 */
export function accountantMayRead(endpoint: string, routeScopes: readonly Scope[]): boolean {
  if (ACCOUNTANT_EXCLUDED_ROUTES.has(endpoint)) return false;
  const held = new Set<Scope>(accountantScopes());
  return routeScopes.length > 0 && routeScopes.every((s) => held.has(s));
}

/**
 * MUT-1725 (ADR-512 d5): writes a writing office is refused although every scope they tag is the office's. Kept tiny and
 * explicit, keyed as the route-access index keys them (a test fails if one names no route):
 *  - moving an expense or a receipt to another profile: it reads and writes the person's other profiles, never the client's.
 */
export const ACCOUNTANT_EXCLUDED_WRITES: ReadonlySet<string> = new Set(['POST /v1/expenses/:expenseId/move', 'POST /v1/receipts/:receiptId/move']);

/**
 * MUT-1725: untagged writes a writing office may make. Month close (ADR-512 decision #8: the office closes and reopens a
 * client's month) is checked by its own route (month-close.ts `closer`). Listed, never derived.
 */
export const ACCOUNTANT_WRITE_ROUTES: ReadonlySet<string> = new Set(['GET /v1/close', 'POST /v1/close', 'POST /v1/close/reopen', 'POST /v1/business-papers/types']);

/**
 * MUT-1725: whether a writing office may call the write `endpoint` whose `requireScope` tags are `routeScopes`: at least
 * one tag, every one of them held (`held`, from accountantScopes), not one of ACCOUNTANT_EXCLUDED_WRITES; or a route
 * in ACCOUNTANT_WRITE_ROUTES. An untagged write stays refused, so a route added later is closed until it is tagged.
 */
export function accountantMayWrite(endpoint: string, routeScopes: readonly Scope[], held: readonly Scope[]): boolean {
  if (ACCOUNTANT_WRITE_ROUTES.has(endpoint)) return true;
  if (ACCOUNTANT_EXCLUDED_WRITES.has(endpoint)) return false;
  const holds = new Set<Scope>(held);
  return routeScopes.length > 0 && routeScopes.every((s) => holds.has(s));
}

/**
 * MUT-1599 (epic MUT-1586, Q1 recommended A): writes every accountant with a grant makes, read or write: internal notes on
 * the client's issued documents. Tagged `issuing:read` (a note never changes the document; whoever opens it may note it),
 * they pass the accountant's method gate and then the same scope check a GET gets; the store guard opens only the notes
 * writes (ACCOUNTANT_NOTE_WRITES) and the route keeps edits and deletes to the author. Listed, never derived.
 */
export const ACCOUNTANT_NOTE_ROUTES: ReadonlySet<string> = new Set([
  'POST /v1/issued-documents/:documentId/notes',
  'PATCH /v1/issued-documents/:documentId/notes/:noteId',
  'DELETE /v1/issued-documents/:documentId/notes/:noteId',
  'POST /v1/issued-documents/:documentId/notes/:noteId/restore',
]);

/** MUT-559: every refusal an accountant meets (any write, a GET outside their scopes, a write below the routes). */
export function accountantReadOnly(): ApiError {
  return new ApiError('READ_ONLY_PROFILE', 'This profile was shared with you to read; only its owner can change it', { reason: 'ACCOUNTANT_READ_ONLY' });
}

/** MUT-560 (ADR-247): a write attempted below a share link's view routes (shareLinkStoreGuard). Never expected. */
export function shareLinkReadOnly(): ApiError {
  return new ApiError('READ_ONLY_PROFILE', 'A shared link only reads', { reason: 'SHARE_LINK_READ_ONLY' });
}

/** hosted-portal.md §5 layer 1: MALAFAT when the organization has a CONNECTED Malafat integration (unless MTB3A owns its money, MUT-1899). */
export async function profileWriterOf(store: Pick<LedgerStore, 'integrations' | 'organizations'>, organizationId: string): Promise<ProfileWriter> {
  return (await malafatLinkOf(store, organizationId)).writer;
}

/** MUT-1894: a profile's tie to Malafat. `connected` whoever owns its money; `writer` is MALAFAT only while Malafat does. */
export interface MalafatLink {
  connected: boolean;
  writer: ProfileWriter;
}

export async function malafatLinkOf(store: Pick<LedgerStore, 'integrations' | 'organizations'>, organizationId: string): Promise<MalafatLink> {
  const malafat = await store.integrations.findByOrganizationAndProvider(organizationId, 'MALAFAT');
  if (malafat?.status !== 'CONNECTED') return { connected: false, writer: null };
  // MUT-1899 (ADR-662 d7): the operator switched "MTB3A owns the money" on: this profile is an ordinary Business for money.
  const organization = await store.organizations.getById(organizationId);
  return { connected: true, writer: organization?.moneyOwnerMtb3aAt ? null : 'MALAFAT' };
}
