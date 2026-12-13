import { PayrollApi, SAMER, type PayrollOptions } from './payrollApi';

/**
 * MUT-1905 (story MUT-1887): the employer's Form 101 on the payroll stub: invitations, the queue, the archive, the review,
 * the two ways to accept (U: the signed file; A: in the app) and reject, both doors (`/profiles/..` and `/clients/..`),
 * the way MUT-1902/1903 answer them. The signed file's checks are the server's; here `signedOutcome` says what a signed
 * upload gets (accepted, or one of the refusal reasons).
 */
const json = (body: unknown, status = 200) => ({ status, contentType: 'application/json', body: JSON.stringify(body) });
export const VERSION_ID = 'a0000000-0000-4000-8000-000000000001';
const YEAR = new Date().getFullYear();

export interface VersionRow {
  id: string;
  taxYear: number;
  versionNo: number;
  status: 'DRAFT' | 'EMPLOYEE_SIGNED' | 'ACCEPTED' | 'REJECTED';
  lockedAt: string | null;
  acceptedAt: string | null;
  rejectedAt: string | null;
  rejectedReason: string | null;
  signedAt: string | null;
  signatureMethod: 'UPLOAD' | 'IN_APP' | null;
}

export const waiting = (over: Partial<VersionRow> = {}): VersionRow => ({ id: VERSION_ID, taxYear: YEAR, versionNo: 1, status: 'EMPLOYEE_SIGNED', lockedAt: `${YEAR}-01-05T12:32:00.000Z`, acceptedAt: null, rejectedAt: null, rejectedReason: null, signedAt: null, signatureMethod: null, ...over });

export class Form101EmployerApi extends PayrollApi {
  versions: VersionRow[];
  signing: 'upload' | 'inApp' = 'upload';
  /** What a signed upload gets: `ok`, or a refusal reason (F101_WRONG_FILE, F101_NO_SIGNATURE, F101_CERT_EXPIRED, F101_MODIFIED). */
  signedOutcome = 'ok';
  invitation: { createdAt: string } | null = null;
  readonly token = 'inv'.repeat(15);

  constructor(options: PayrollOptions & { versions?: VersionRow[]; signing?: 'upload' | 'inApp' } = {}) {
    super({ employees: [SAMER], features: ['payroll', 'form_101'], ...options });
    this.versions = options.versions ?? [waiting()];
    this.signing = options.signing ?? 'upload';
  }

  override respond(method: string, path: string, url: URL, body: Record<string, unknown> | null) {
    // The shell asks the issuing setup; the payroll stub never answered it (a business with nothing missing).
    if (path === '/v1/issuing/setup') return json({ missing: [], taxIdentityFields: [], introSeen: true });
    const m = /^\/v1\/(?:profiles|clients)\/[^/]+\/payroll\/(?:employees\/([^/]+)\/)?form-101(.*)$/.exec(path);
    if (!m) return super.respond(method, path, url, body);
    const tail = m[2] ?? '';
    if (!m[1] && tail === '/queue') {
      return json({ items: this.versions.filter((v) => v.status === 'EMPLOYEE_SIGNED').map((v) => ({ versionId: v.id, employeeId: SAMER.id, firstName: 'Samer', lastName: 'Haddad', taxYear: v.taxYear, versionNo: v.versionNo, lockedAt: v.lockedAt })), next: null });
    }
    if (tail === '') return json({ versions: [...this.versions].reverse(), missing: this.versions.some((v) => v.status === 'ACCEPTED') ? false : true });
    if (tail === '/invitations') {
      if (method === 'GET') return json({ invitation: this.invitation ? { taxYear: YEAR, contactKind: 'MOBILE', contactMasked: '•• 1234', createdAt: this.invitation.createdAt, expiresAt: this.invitation.createdAt, passcodeSet: false, lockedUntil: null } : null });
      if (method === 'DELETE') {
        this.invitation = null;
        return { status: 204, body: '' };
      }
      this.invitation = { createdAt: new Date().toISOString() };
      return json({ taxYear: YEAR, contactKind: 'MOBILE', contactMasked: '•• 1234', createdAt: this.invitation.createdAt, expiresAt: this.invitation.createdAt, passcodeSet: false, lockedUntil: null, token: this.token }, 201);
    }
    const one = /^\/versions\/([^/]+)(\/.*)?$/.exec(tail);
    if (!one) return null;
    const version = this.versions.find((v) => v.id === one[1]);
    if (!version) return json({ error: { code: 'NOT_FOUND', message: 'x', details: null, requestId: 'qa' } }, 404);
    const rest = one[2] ?? '';
    if (rest === '' && method === 'GET') {
      return json({ version, data: { employee: { firstName: 'Samer', lastName: 'Haddad', hasIlId: true, idNumber: '•••••0018', maritalStatus: 'SINGLE' }, income: { startDate: `${YEAR}-01-02`, salaryType: 'MONTHLY' } }, attachments: [{ id: 'att-1', kind: 'ID_CARD', row: null }], declaration: { text: 't', hash: 'h', locale: 'he' }, signing: this.signing });
    }
    if (rest.startsWith('/attachments/') || rest === '/pdf') return json({ url: 'https://files.qa.test/get/file.pdf', expiresAt: new Date(Date.now() + 60_000).toISOString(), filename: 'file.pdf' });
    if (rest === '/signed') {
      if (this.signedOutcome !== 'ok') return json({ error: { code: 'VALIDATION_FAILED', message: 'x', details: { reason: this.signedOutcome }, requestId: 'qa' } }, 422);
      return this.accept(version, 'UPLOAD');
    }
    if (rest === '/accept') return this.accept(version, 'IN_APP');
    if (rest === '/reject') {
      Object.assign(version, { status: 'REJECTED', rejectedAt: new Date().toISOString(), rejectedReason: String(body?.reason ?? '') });
      return json(version);
    }
    return null;
  }

  private accept(version: VersionRow, method: 'UPLOAD' | 'IN_APP') {
    const at = `${YEAR}-01-12T07:15:00.000Z`;
    Object.assign(version, { status: 'ACCEPTED', acceptedAt: at, signedAt: at, signatureMethod: method });
    return json(version);
  }
}
