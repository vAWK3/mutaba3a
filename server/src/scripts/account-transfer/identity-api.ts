/**
 * Account transfer: the Identity-side helpers, written to be copied. NO imports from mini-crm: the Malafat transfer
 * (or barmajiyat-platform, later) can take this file as is. It speaks Identity Toolkit over REST with a bearer token
 * the operator passes in (`gcloud auth print-access-token`); nothing is stored and nothing is logged.
 *
 *   lookup by email or by uid, batch create (no password: argon2 and every other unsupported hash never leave the
 *   source database), batch delete (rollback), and a manifest of what a run created.
 *
 * Errors carry the HTTP status and Identity's error code only, never a body that may echo an address.
 */
export interface IdentityUser {
  uid: string;
  email: string | null;
  emailVerified: boolean;
  /** Epoch milliseconds of the last sign-in; null = never signed in. */
  lastLoginAt: number | null;
}

export interface NewIdentityUser {
  uid: string;
  email: string;
  emailVerified: boolean;
  displayName?: string;
}

export interface BatchFailure { uid: string; code: string }

export interface IdentityApi {
  byEmails(emails: readonly string[]): Promise<Map<string, IdentityUser>>;
  byUids(uids: readonly string[]): Promise<Map<string, IdentityUser>>;
  create(users: readonly NewIdentityUser[]): Promise<{ created: string[]; failed: BatchFailure[] }>;
  remove(uids: readonly string[]): Promise<{ removed: string[]; failed: BatchFailure[] }>;
}

export class IdentityApiError extends Error {
  constructor(readonly status: number, readonly code: string) {
    super(`identity: ${status} ${code}`);
  }
}

export interface IdentityApiConfig {
  project: string;
  accessToken: string;
  fetch?: typeof globalThis.fetch;
  baseUrl?: string;
  /** Identity Toolkit takes up to 1000 users per batch; lookups are kept small. */
  batchSize?: number;
}

export const normaliseAddress = (email: string): string => email.normalize('NFKC').trim().toLowerCase();

/** An Identity error code is an UPPER_SNAKE word; anything else (a message with an address in it) becomes OTHER. */
export function safeCode(message: unknown): string {
  const m = typeof message === 'string' ? message.split(/[ :]/)[0] ?? '' : '';
  return /^[A-Z][A-Z0-9_]{2,60}$/.test(m) ? m : 'OTHER';
}

function chunk<T>(items: readonly T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}

export function createIdentityApi(config: IdentityApiConfig): IdentityApi {
  const fetchImpl = config.fetch ?? globalThis.fetch;
  const base = config.baseUrl ?? 'https://identitytoolkit.googleapis.com';
  const size = config.batchSize ?? 100;
  const root = `${base}/v1/projects/${encodeURIComponent(config.project)}`;

  async function post(path: string, body: unknown): Promise<Record<string, unknown>> {
    const res = await fetchImpl(`${root}${path}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${config.accessToken}`, 'x-goog-user-project': config.project },
      body: JSON.stringify(body),
    });
    const json = (await res.json().catch(() => ({}))) as { error?: { message?: unknown } } & Record<string, unknown>;
    if (!res.ok) throw new IdentityApiError(res.status, safeCode(json.error?.message));
    return json;
  }

  const toUser = (u: Record<string, unknown>): IdentityUser => ({
    uid: String(u.localId),
    email: typeof u.email === 'string' ? normaliseAddress(u.email) : null,
    emailVerified: u.emailVerified === true,
    lastLoginAt: typeof u.lastLoginAt === 'string' && /^\d+$/.test(u.lastLoginAt) && Number(u.lastLoginAt) > 0 ? Number(u.lastLoginAt) : null,
  });

  async function lookup(field: 'email' | 'localId', values: readonly string[]): Promise<Map<string, IdentityUser>> {
    const out = new Map<string, IdentityUser>();
    for (const part of chunk(values, size)) {
      const json = await post('/accounts:lookup', { [field]: part });
      for (const raw of (json.users as Array<Record<string, unknown>> | undefined) ?? []) {
        const u = toUser(raw);
        out.set(field === 'email' ? (u.email ?? '') : u.uid, u);
      }
    }
    return out;
  }

  return {
    byEmails: (emails) => lookup('email', emails.map(normaliseAddress)),
    byUids: (uids) => lookup('localId', uids),
    async create(users) {
      const created: string[] = [];
      const failed: BatchFailure[] = [];
      for (const part of chunk(users, size)) {
        const json = await post('/accounts:batchCreate', {
          users: part.map((u) => ({ localId: u.uid, email: normaliseAddress(u.email), emailVerified: u.emailVerified, ...(u.displayName ? { displayName: u.displayName } : {}) })),
        });
        const bad = new Map<number, string>();
        for (const e of (json.error as Array<{ index?: number; message?: unknown }> | undefined) ?? []) bad.set(Number(e.index), safeCode(e.message));
        part.forEach((u, i) => (bad.has(i) ? failed.push({ uid: u.uid, code: bad.get(i) as string }) : created.push(u.uid)));
      }
      return { created, failed };
    },
    async remove(uids) {
      const removed: string[] = [];
      const failed: BatchFailure[] = [];
      for (const part of chunk(uids, size)) {
        const json = await post('/accounts:batchDelete', { localIds: part, force: true });
        const bad = new Map<string, string>();
        for (const e of (json.errors as Array<{ localId?: string; message?: unknown }> | undefined) ?? []) bad.set(String(e.localId), safeCode(e.message));
        for (const uid of part) {
          if (bad.has(uid)) failed.push({ uid, code: bad.get(uid) as string });
          else removed.push(uid);
        }
      }
      return { removed, failed };
    },
  };
}

/** What a run created and linked: opaque ids only, no address. Rollback acts on this and on nothing else. */
export interface TransferManifest {
  project: string;
  createdAt: string;
  created: Array<{ userId: string; uid: string }>;
  linked: Array<{ userId: string; uid: string }>;
}

export const emptyManifest = (project: string, now: Date): TransferManifest => ({ project, createdAt: now.toISOString(), created: [], linked: [] });
