import type { Page, Route } from '@playwright/test';
import { MODE_KEY, PORTAL_LANGUAGE_KEY } from './portal';

/**
 * MUT-1904 (story MUT-1887): an in-memory API for an employee's Form 101 link: the public `/v1/form-101/*` routes the way
 * MUT-1902 answers them (one 404 LINK_NOT_USABLE for a dead link; the session in `X-Form101-Session`; 401 F101_CODE_WRONG
 * and 429 F101_LOCKED at the door), and a stub storage host for the signed PUT. It keeps what the page saves, so a spec
 * can read it back. Nobody is signed in: every other route answers 401.
 */
export const TOKEN = 'f'.repeat(43);
export const STORAGE = 'https://files.qa.test';
export const CODE = '123456';
export const PASSWORD = 'correct horse battery';

export interface Logged {
  method: string;
  path: string;
  body: Record<string, unknown> | null;
}

type Status = 'DRAFT' | 'EMPLOYEE_SIGNED' | 'ACCEPTED' | 'REJECTED';

const STAMP = '2027-01-05T12:32:00.000Z';
const json = (body: unknown, status = 200, headers: Record<string, string> = {}) => ({ status, contentType: 'application/json', headers, body: JSON.stringify(body) });
const error = (status: number, code: string, details: unknown = null) => json({ error: { code, message: code, details, requestId: 'qa' } }, status);

/** Valid Israeli ID (check digit) and the part ב fields the table asks of a holder. */
export const B_HOLDER = {
  hasIlId: true, idNumber: '123456782', lastName: 'Haddad', firstName: 'Samer', birthDate: '1990-05-01', street: 'Main', houseNumber: '4', city: 'Haifa',
  phone: '0491234567', mobile: '0501234567', sex: 'M', maritalStatus: 'SINGLE', ilResident: true, kibbutzMember: 'NO',
};

export interface Options {
  dead?: boolean;
  /** A return visit: the passcode is already set. */
  returning?: boolean;
  carriedParts?: string[];
  data?: Record<string, unknown>;
  attachments?: Array<{ kind: string; row: number | null }>;
  reusableKinds?: string[];
  status?: Status;
  rejectedReason?: string;
}

export class Form101GuestApi {
  readonly log: Logged[] = [];
  readonly puts: string[] = [];
  dead: boolean;
  passcodeSet: boolean;
  lockedUntil: string | null = null;
  data: Record<string, unknown>;
  attachments: Array<{ kind: string; row: number | null }>;
  reusableKinds: string[];
  carriedParts: string[];
  confirmedParts: string[] = [];
  status: Status;
  rejectedReason: string | null;
  wrongCodes = 0;
  private serial = 0;

  constructor(options: Options = {}) {
    this.dead = options.dead ?? false;
    this.passcodeSet = options.returning ?? false;
    this.data = structuredClone(options.data ?? {});
    this.attachments = [...(options.attachments ?? [])];
    this.reusableKinds = options.reusableKinds ?? [];
    this.carriedParts = options.carriedParts ?? [];
    this.status = options.status ?? 'DRAFT';
    this.rejectedReason = options.rejectedReason ?? null;
  }

  calls(path: string): Logged[] {
    return this.log.filter((call) => call.path === path);
  }

  async open(page: Page, path = `/101#${TOKEN}`, language: 'en' | 'ar' | 'he' = 'ar') {
    await page.context().route(`${STORAGE}/**`, (route) => {
      this.puts.push(route.request().url());
      return route.fulfill({ status: 200, headers: { 'Access-Control-Allow-Origin': '*' }, body: '' });
    });
    await page.route('**/v1/**', (route) => this.handle(route));
    await page.addInitScript(([key, value]) => localStorage.setItem(key, value), [PORTAL_LANGUAGE_KEY, language] as const);
    await page.addInitScript(([key, value]) => localStorage.getItem(key) === null && localStorage.setItem(key, value), [MODE_KEY, 'remote'] as const);
    await page.goto(path);
  }

  private view() {
    return {
      version: {
        id: '11111111-1111-4111-8111-111111111111', versionNo: 1, status: this.status, taxYear: 2027, carriedParts: this.carriedParts, confirmedParts: this.confirmedParts,
        lockedAt: this.status === 'DRAFT' ? null : STAMP, acceptedAt: this.status === 'ACCEPTED' ? '2027-01-12T07:15:00.000Z' : null,
        rejectedAt: this.status === 'REJECTED' ? '2027-01-08T08:00:00.000Z' : null, rejectedReason: this.rejectedReason, hasEmployeeCopy: this.status !== 'DRAFT',
      },
      data: this.data,
      applicableParts: ['B'],
      attachments: this.attachments,
      reusableKinds: this.reusableKinds,
      validation: { missing: [], forbidden: [], invalid: [], attachmentsMissing: [] },
    };
  }

  private session() {
    this.serial += 1;
    return { 'X-Form101-Session': `session-${this.serial}` };
  }

  private async handle(route: Route) {
    const request = route.request();
    const path = new URL(request.url()).pathname;
    let body: Record<string, unknown> | null = null;
    try {
      body = request.postDataJSON() as Record<string, unknown> | null;
    } catch {
      body = null;
    }
    this.log.push({ method: request.method(), path, body });
    if (!path.startsWith('/v1/form-101/')) return route.fulfill(error(401, 'UNAUTHENTICATED'));
    const door = path.replace('/v1/form-101/', '');
    if (['hello', 'code', 'sign-in'].includes(door) && (this.dead || body?.token !== TOKEN)) return route.fulfill(error(404, 'NOT_FOUND', { reason: 'LINK_NOT_USABLE' }));
    if (door === 'hello') {
      return route.fulfill(json({ employerName: 'Acme Ltd', firstName: 'Samer', taxYear: 2027, contactKind: 'MOBILE', contactMasked: '•• ••• 1234', step: this.passcodeSet ? 'PASSWORD' : 'SEND_CODE', lockedUntil: this.lockedUntil }));
    }
    if (door === 'code') {
      if (this.passcodeSet && body?.password !== PASSWORD) return route.fulfill(error(401, 'INVALID_CREDENTIALS', { reason: 'F101_PASSWORD_WRONG', triesLeft: 4 }));
      return route.fulfill(json({ sentTo: '•• ••• 1234', resendAfterSeconds: 30 }));
    }
    if (door === 'sign-in') {
      if (body?.code !== CODE) {
        this.wrongCodes += 1;
        if (this.wrongCodes >= 3) {
          this.lockedUntil = new Date(Date.now() + 15 * 60_000).toISOString();
          return route.fulfill(error(429, 'RATE_LIMITED', { reason: 'F101_LOCKED', lockedUntil: this.lockedUntil }));
        }
        return route.fulfill(error(401, 'INVALID_CREDENTIALS', { reason: 'F101_CODE_WRONG', triesLeft: 3 - this.wrongCodes }));
      }
      return route.fulfill(json({ stage: this.passcodeSet ? 'FULL' : 'SETUP', session: 'setup-session' }, 200, this.session()));
    }
    if (door === 'passcode') {
      this.passcodeSet = true;
      return route.fulfill(json({ stage: 'FULL', session: 'full-session' }, 200, this.session()));
    }
    return this.signedIn(route, door, body, request.method());
  }

  private async signedIn(route: Route, door: string, body: Record<string, unknown> | null, method: string) {
    const headers = this.session();
    if (method === 'PUT' && door.startsWith('parts/')) {
      const part = door.split('/')[1]!;
      const key = ({ B: 'employee', C: 'children', D: 'income', E: 'otherIncome', F: 'spouse', H: 'reliefs', I: 'taxCoordination' } as Record<string, string>)[part]!;
      const before = JSON.stringify(this.data[key] ?? null);
      this.data[key] = body?.value;
      // A change takes the part's confirmation away (rule ב.2.ב).
      if (before !== JSON.stringify(body?.value ?? null)) this.confirmedParts = this.confirmedParts.filter((p) => ({ B: 'employee', C: 'children', F: 'spouse' } as Record<string, string>)[p] !== key);
      return route.fulfill(json(this.view(), 200, headers));
    }
    if (door.startsWith('parts/') && door.endsWith('/confirm')) {
      const part = door.split('/')[1]!;
      if (!this.confirmedParts.includes(part)) this.confirmedParts = [...this.confirmedParts, part];
      return route.fulfill(json(this.view(), 200, headers));
    }
    switch (door) {
      case 'draft':
        return route.fulfill(json(this.view(), 200, headers));
      case 'new-version':
        this.status = 'DRAFT';
        this.rejectedReason = null;
        this.confirmedParts = [];
        return route.fulfill(json(this.view(), 200, headers));
      case 'attachments':
        return route.fulfill(json({ fileId: `f0000000-0000-4000-8000-${String(this.log.length).padStart(12, '0')}`, upload: { url: `${STORAGE}/put/${String(body?.kind)}`, method: 'PUT', headers: { 'Content-Type': String(body?.mimeType) }, expiresAt: new Date(Date.now() + 600_000).toISOString() } }, 201, headers));
      case 'attachments/complete':
        this.attachments = [...this.attachments.filter((a) => !(a.kind === body?.kind && a.row === (body?.row ?? null))), { kind: String(body?.kind), row: (body?.row as number | null | undefined) ?? null }];
        return route.fulfill(json(this.view(), 200, headers));
      case 'attachments/reuse':
        this.attachments = [...this.attachments, { kind: String(body?.kind), row: null }];
        return route.fulfill(json(this.view(), 200, headers));
      case 'lock':
        if (body?.password !== PASSWORD) return route.fulfill(error(401, 'INVALID_CREDENTIALS', { reason: 'F101_PASSWORD_WRONG', triesLeft: 4 }));
        this.status = 'EMPLOYEE_SIGNED';
        return route.fulfill(json(this.view(), 200, headers));
      case 'versions':
        return route.fulfill(json({ versions: [{ id: this.view().version.id, versionNo: 1, status: this.status, lockedAt: this.status === 'DRAFT' ? null : STAMP, acceptedAt: this.view().version.acceptedAt, rejectedAt: this.view().version.rejectedAt, rejectedReason: this.rejectedReason }] }, 200, headers));
      case 'download':
        return route.fulfill(json({ url: `${STORAGE}/form-101.pdf`, expiresAt: new Date(Date.now() + 60_000).toISOString(), filename: 'form-101.pdf' }, 200, headers));
      default:
        return route.fulfill(error(404, 'NOT_FOUND'));
    }
  }
}
