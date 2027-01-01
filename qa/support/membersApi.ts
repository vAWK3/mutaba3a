import type { Page, Request, Route } from '@playwright/test';
import { OFFICE_A, OFFICE_B, QA_TERMS_VERSION, meBody, openSignedInPortal, type StubProfile } from './portal';

/**
 * MUT-1130 (MUT-306's routes): an in-memory API for a firm's members and for the invitee's side: GET /v1/members,
 * invite, resend, revoke, role change, remove, the invitation's check, redeem, accept and decline, and /v1/me with the
 * invitations waiting. It answers the way the server does (5 staff seats, the last owner kept) and logs every /v1 call.
 * Nothing reaches a real server.
 */

export const FIRM = OFFICE_A;
export const INVITEE_FIRM = OFFICE_B;
export const INVITE_TOKEN = 'k'.repeat(43);
export const INVITATION_ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
export const SEATS = 5;

const DAY = 86_400_000;
type Role = 'OWNER' | 'BOOKKEEPER' | 'SUBMITTER';

export interface Row {
  name: string;
  role: Role;
  you?: boolean;
  userId?: string;
  invitationId?: string;
  expiresAt?: string;
  expired?: boolean;
  /** MUT-1893: on the Barmajiyat team with no role here; no userId = hasn't signed in yet. */
  noAccess?: boolean;
}

export const RANA: Row = { name: 'Rana Haddad', role: 'OWNER', you: true, userId: 'u-rana' };
export const SAMI: Row = { name: 'Sami Khoury', role: 'SUBMITTER', userId: 'u-sami' };
export const LINA: Row = { name: 'Lina Nasser', role: 'BOOKKEEPER', userId: 'u-lina' };
export const OMAR: Row = { name: 'Omar Saleh', role: 'SUBMITTER', userId: 'u-omar' };
export const NADA: Row = { name: 'Nada Awad', role: 'SUBMITTER', userId: 'u-nada' };

const seat = (name: string, role: Role | null, malafatRole: string, you = false) => ({ name, role, malafatRole, pending: role === null, you, kind: 'member', userId: role ? `u-${malafatRole}` : null, invitationId: null, expiresAt: null });
const MALAFAT_TEAM = { managedInMalafat: true, items: [seat('Rana Haddad', 'OWNER', 'PARTNER', true), seat('omar@haddad.law', null, 'INTERN')] };

export interface MembersOptions {
  /** Who is signed in: the firm's owner or bookkeeper, or a person invited to the firm. */
  viewer?: 'OWNER' | 'BOOKKEEPER' | 'invitee';
  rows?: Row[];
  signedIn?: boolean;
  /** The invitee has no account yet (the check says `new`): redeem makes it. */
  newAccount?: boolean;
  /** What a dead link says: its `state`. */
  dead?: 'expired' | 'used' | 'revoked';
  role?: Role;
  /** MUT-2618: Malafat names this team: its seats, one not signed in yet, and nothing to change. */
  managed?: boolean;
  /** MUT-2781: addresses that had access before: an `earlierAccess: ASK` invite answers with what they had, and sends nothing. */
  former?: Record<string, { role: string; from: string; until: string }>;
}

export interface Logged {
  method: string;
  path: string;
  body: Record<string, unknown> | null;
}

const json = (body: unknown, status = 200) => ({ status, contentType: 'application/json', body: JSON.stringify(body) });
const error = (status: number, code: string, details: unknown = null) => json({ error: { code, message: code, details, requestId: 'qa' } }, status);

export class MembersApi {
  readonly log: Logged[] = [];
  rows: Row[];
  signedIn: boolean;
  joined = false;
  declined = false;
  private nextInvitation = 1;
  private readonly givenFromTeam = new Set<string>();

  constructor(private readonly options: MembersOptions = {}) {
    this.rows = (options.rows ?? [RANA, SAMI]).map((row) => ({ ...row }));
    this.signedIn = options.signedIn ?? true;
  }

  calls(method: string, path: string): Logged[] {
    return this.log.filter((call) => call.method === method && call.path === path);
  }

  private get invitee() {
    return this.options.viewer === 'invitee';
  }

  private staff(): number {
    return this.rows.filter((row) => row.role !== 'OWNER' && !row.noAccess).length;
  }

  private profiles(): StubProfile[] {
    if (!this.invitee) return [{ id: FIRM, name: 'Haddad & Partners', type: 'BUSINESS', owned: false, writerOfRecord: null, firm: true, role: this.options.viewer === 'BOOKKEEPER' ? 'BOOKKEEPER' : 'OWNER', ...(this.options.managed ? { managedInMalafat: true } : {}) }];
    const own: StubProfile = { id: '33333333-3333-4333-8333-333333333333', name: 'Own books', type: 'PERSONAL', owned: true, writerOfRecord: null, personalDefault: true };
    const joined: StubProfile[] = this.joined ? [{ id: INVITEE_FIRM, name: 'Haddad & Partners', type: 'BUSINESS', owned: false, writerOfRecord: null, firm: true, role: this.options.role ?? 'SUBMITTER' }] : [];
    return [own, ...joined];
  }

  private invitation() {
    return { id: INVITATION_ID, firmName: 'Haddad & Partners', role: this.options.role ?? 'SUBMITTER', invitedByName: 'Rana Haddad', expiresAt: new Date(Date.now() + 5 * DAY).toISOString() };
  }

  private me(language: 'en' | 'ar') {
    const pending = this.invitee && !this.joined && !this.declined && !this.options.dead;
    return { ...meBody(this.profiles(), language), invitations: pending ? [this.invitation()] : [] };
  }

  async open(page: Page, path: string, language: 'en' | 'ar' = 'en') {
    return openSignedInPortal(page, { profiles: this.profiles(), language, path, mode: this.signedIn ? 'remote' : null, handle: (route, request, url) => this.handle(route, request, url, language) });
  }

  private async handle(route: Route, request: Request, url: URL, language: 'en' | 'ar'): Promise<boolean> {
    let body: Record<string, unknown> | null = null;
    try {
      body = request.postDataJSON() as Record<string, unknown> | null;
    } catch {
      body = null;
    }
    const method = request.method();
    const path = url.pathname;
    this.log.push({ method, path, body });
    const answer = this.answer(method, path, body, language);
    if (!answer) return false;
    await route.fulfill(answer);
    return true;
  }

  private list() {
    if (this.options.managed) return MALAFAT_TEAM;
    return {
      managedInMalafat: false,
      items: this.rows.map((row) =>
        row.invitationId
          ? { name: row.name, role: row.role, malafatRole: null, pending: true, you: false, kind: 'invitation', userId: null, invitationId: row.invitationId, expiresAt: row.expiresAt ?? null, expired: row.expired ?? false }
          : { name: row.name, role: row.noAccess ? null : row.role, malafatRole: null, pending: row.noAccess === true && !row.userId, you: row.you ?? false, kind: 'member', userId: row.userId ?? null, invitationId: null, expiresAt: null, ...(row.noAccess ? { onTeam: true } : {}) },
      ),
    };
  }

  private answer(method: string, path: string, body: Record<string, unknown> | null, language: 'en' | 'ar') {
    const key = `${method} ${path}`;
    if (key === 'GET /v1/me') return this.signedIn ? json(this.me(language)) : error(401, 'UNAUTHENTICATED');
    if (key === 'POST /v1/sessions') {
      this.signedIn = true;
      return json(this.me(language));
    }
    if (key === 'GET /v1/billing') return json({ configured: true, plans: [{ plan: 'firm', catalog: { ILS: { month: 24900, year: 249000 }, USD: { month: 7500, year: 75000 } }, limits: { businesses: 6, partners: 2, documentsPerMonth: 1000, scansPerMonth: 2000, members: SEATS } }] });
    if (key === 'GET /v1/members') return json(this.list());
    if (key === 'POST /v1/members') {
      const row = this.rows.find((r) => r.noAccess && r.userId === body?.userId);
      if (!row) return error(404, 'NOT_FOUND');
      this.givenFromTeam.add(row.userId!);
      row.noAccess = false;
      row.role = body?.role as Role;
      return json({ userId: row.userId, role: row.role }, 201);
    }
    if (key === 'POST /v1/members/invitations') {
      if (this.staff() >= SEATS) return error(409, 'PLAN_LIMIT', { limit: 'members', used: this.staff(), cap: SEATS, nextPlan: null, canUpgrade: false });
      const email = String(body?.email ?? '');
      const had = this.options.former?.[email];
      if (had && body?.earlierAccess === 'ASK') return error(409, 'CONFLICT', { reason: 'EARLIER_ACCESS', ...had });
      const expiresAt = new Date(Date.now() + 7 * DAY).toISOString();
      this.rows.push({ name: email, role: (body?.role as Role) ?? 'SUBMITTER', invitationId: `i-${this.nextInvitation++}`, expiresAt });
      return json({ status: 'sent', expiresAt }, 202);
    }
    const resend = /^\/v1\/members\/invitations\/([^/]+)\/(resend|revoke)$/.exec(path);
    if (method === 'POST' && resend) {
      const row = this.rows.find((r) => r.invitationId === resend[1]);
      if (!row) return error(404, 'NOT_FOUND');
      if (resend[2] === 'revoke') {
        this.rows = this.rows.filter((r) => r !== row);
        return { status: 204, body: '' };
      }
      row.expiresAt = new Date(Date.now() + 7 * DAY).toISOString();
      row.expired = false;
      return json({ status: 'sent', expiresAt: row.expiresAt }, 202);
    }
    const member = /^\/v1\/members\/([^/]+)$/.exec(path);
    if (member && (method === 'PATCH' || method === 'DELETE')) {
      const row = this.rows.find((r) => r.userId === member[1]);
      if (!row) return error(404, 'NOT_FOUND');
      const lastOwner = row.role === 'OWNER' && this.rows.filter((r) => r.role === 'OWNER' && r.userId).length <= 1;
      if (method === 'DELETE') {
        if (lastOwner) return error(409, 'CONFLICT', { reason: 'LAST_OWNER' });
        // Somebody on the team stays listed, without a role.
        if (this.givenFromTeam.has(row.userId!)) row.noAccess = true;
        else this.rows = this.rows.filter((r) => r !== row);
        return { status: 204, body: '' };
      }
      if (lastOwner && body?.role !== 'OWNER') return error(409, 'CONFLICT', { reason: 'LAST_OWNER' });
      row.role = body?.role as Role;
      return json({ userId: row.userId, role: row.role });
    }
    // The invitee
    if (key === 'POST /v1/invitations/check') {
      if (this.options.dead) return error(410, 'SETUP_LINK_UNUSABLE', { state: this.options.dead });
      return json({ invitationId: INVITATION_ID, firmName: 'Haddad & Partners', inviterName: 'Rana Haddad', role: this.options.role ?? 'SUBMITTER', maskedEmail: 's•••@khoury-cpa.com', account: this.options.newAccount ? 'new' : 'existing', expiresAt: this.invitation().expiresAt, termsVersion: QA_TERMS_VERSION });
    }
    if (key === 'POST /v1/invitations/redeem') return json({ email: 'sami@khoury-cpa.com', status: 'ACTIVE', invitationId: INVITATION_ID }, 201);
    if (key === `POST /v1/invitations/${INVITATION_ID}/accept`) {
      this.joined = true;
      return json({ profileId: INVITEE_FIRM, role: this.options.role ?? 'SUBMITTER' });
    }
    if (key === `POST /v1/invitations/${INVITATION_ID}/decline`) {
      this.declined = true;
      return { status: 204, body: '' };
    }
    return null;
  }
}
