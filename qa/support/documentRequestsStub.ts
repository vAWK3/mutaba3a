/**
 * MUT-1850: a stand-in for MTB3A's document request routes (MUT-2398) over an in-memory Makhzan, for portal specs.
 * Plug into ClientBooksApi with `extend: stub.handle`; nothing reaches a server, and Makhzan is never called.
 */
export const MAKHZAN_LINK = 'https://makhzan.example.test/r#qa-link';
export const MAKHZAN_CODE = '482913';
export const MAKHZAN_PLAN = 'https://makhzan.example.test/app/o/1/plan';

type Status = 'PENDING' | 'IN_PROGRESS' | 'COMPLETED' | 'CANCELLED';
export interface StubDocument {
  id: string;
  documentType: string;
  name: string | null;
  status: 'PENDING' | 'SUBMITTED' | 'REJECTED';
  /** The paper in its place: an id when one is there. */
  current: string | null;
  added: boolean;
  rejectReason?: string | null;
}
export interface StubRequest {
  id: string;
  status: Status;
  delivery: 'EMAIL' | 'LINK';
  dueOn: string | null;
  overdue?: boolean;
  documents: StubDocument[];
}

const LABELS: Record<string, { ar: string; en: string; he: string }> = {
  id_card: { ar: 'هوية صاحب المصلحة', en: "Owner's ID", he: 'תעודת זהות של הבעלים' },
  company_registration: { ar: 'شهادة تسجيل الشركة', en: 'Certificate of incorporation', he: 'תעודת התאגדות' },
  bank_confirmation: { ar: 'تأكيد الحساب البنكي', en: 'Bank account confirmation', he: 'אישור ניהול חשבון בנק' },
};
const KIND: Record<string, string> = { id_card: 'owner_id', company_registration: 'incorporation_certificate', bank_confirmation: 'bank_account_approval' };
const uid = (n: number) => `d0c00000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const json = (body: unknown, status = 200) => ({ status, contentType: 'application/json', body: JSON.stringify(body) });

export class DocumentRequestsStub {
  readonly requests: StubRequest[];
  /** MUT-2591: Makhzan's month. Null: nobody is limited. */
  month: { used: number; limit: number; mayChange: boolean } | null = null;
  #next = 100;
  constructor(private readonly clientId: string, seeded: StubRequest[] = [], private readonly canSend = true) {
    this.requests = seeded;
  }

  private view(r: StubRequest) {
    return {
      id: r.id, status: r.status, overdue: r.overdue ?? false, dueOn: r.dueOn, delivery: r.delivery, notDelivered: false, emailWaiting: false, createdAt: '2026-12-20T09:00:00.000Z', sentAt: null, remindedAt: null, linkExpiresAt: null, linkExpired: false, declineReason: null, declineNote: null, canWrite: true, fresh: true,
      documents: r.documents.map((d) => ({
        id: d.id, documentType: d.documentType, name: d.name, status: d.status, submission: 1, rejectReason: d.rejectReason ?? null, problem: null, receivedAt: d.status === 'PENDING' ? null : '2026-12-24T10:00:00.000Z',
        file: d.status === 'PENDING' ? null : { state: 'READY', mimeType: 'application/pdf', sizeBytes: 1000 },
        paper: KIND[d.documentType] ? { kind: KIND[d.documentType], current: d.current ? { id: d.current, savedAt: '2025-03-14T08:00:00.000Z' } : null, added: d.added } : null,
      })),
    };
  }

  private summary(r: StubRequest) {
    const view = this.view(r);
    return { ...view, documents: view.documents.map(({ id, documentType, name, status }) => ({ id, documentType, name, status })) };
  }

  handle = (method: string, path: string, _url: URL, body: Record<string, unknown> | null) => {
    if (path === '/v1/clients/document-requests') {
      const open = this.requests.filter((r) => r.status === 'PENDING' || r.status === 'IN_PROGRESS');
      return json({ clients: this.requests.length ? [{ profileId: this.clientId, open: open.length, overdue: open.filter((r) => r.overdue).length, completed: this.requests.filter((r) => r.status === 'COMPLETED').length, declined: 0, notDelivered: 0 }] : [] });
    }
    const base = `/v1/clients/${this.clientId}/document-requests`;
    if (!path.startsWith(base)) return null;
    const rest = path.slice(base.length).split('/').filter(Boolean);
    if (rest.length === 0 && method === 'GET') return json({ requests: this.requests.map((r) => this.summary(r)) });
    if (rest.length === 0) {
      if (this.month && this.month.used >= this.month.limit) return json({ error: { code: 'CONFLICT', message: 'Used up', details: { reason: 'MONTHLY_LIMIT', used: this.month.used, limit: this.month.limit, nextMonthStartsOn: '2027-01-01' }, requestId: 'qa' } }, 409);
      if (this.month) this.month.used += 1;
      const input = body as { documents: { documentType?: string; typeId?: string; name?: string }[]; recipient: { email?: string }; dueOn?: string };
      const made: StubRequest = { id: uid(this.#next++), status: 'PENDING', delivery: input.recipient.email ? 'EMAIL' : 'LINK', dueOn: input.dueOn ?? null, documents: input.documents.map((d) => ({ id: uid(this.#next++), documentType: d.documentType ?? 'custom', name: d.name ?? (d.typeId ? 'Lease' : null), status: 'PENDING', current: null, added: false })) };
      this.requests.unshift(made);
      return json(this.view(made), 201);
    }
    if (rest[0] === 'usage') return this.month ? json({ ...this.month, nextMonthStartsOn: '2027-01-01', planUrl: this.month.mayChange ? MAKHZAN_PLAN : null }) : { status: 204, contentType: 'application/json', body: '' };
    if (rest[0] === 'options') {
      return json({
        canSend: this.canSend, language: 'ar', manageUrl: null, types: [{ id: uid(1), name: 'Lease' }],
        recipient: { name: 'Rana Haddad', email: 'rana@studio.example', phone: '+972 52-123-4567' },
        documents: Object.entries(LABELS).map(([documentType, labels]) => ({ documentType, labels })),
      });
    }
    const request = this.requests.find((r) => r.id === rest[0]);
    if (!request) return json({ error: { code: 'NOT_FOUND', message: 'Not found', details: null, requestId: 'qa' } }, 404);
    if (rest.length === 1) return json(this.view(request));
    if (rest[1] === 'link') return json({ url: MAKHZAN_LINK, code: request.delivery === 'LINK' ? MAKHZAN_CODE : null, expiresAt: '2027-01-24T10:00:00.000Z' });
    if (rest[1] === 'cancel') {
      request.status = 'CANCELLED';
      return json(this.view(request));
    }
    if (rest[1] === 'remind') return json(this.view(request));
    if (rest[1] === 'add-to-papers') {
      const added = request.documents.filter((d) => d.status === 'SUBMITTED' && KIND[d.documentType] && !d.current);
      for (const d of added) Object.assign(d, { added: true, current: uid(this.#next++) });
      return json({ added: added.map((d) => ({ documentId: d.id, paperId: d.current, kind: KIND[d.documentType] })), skipped: [] });
    }
    const document = request.documents.find((d) => d.id === rest[2]);
    if (!document) return json({ error: { code: 'NOT_FOUND', message: 'Not found', details: null, requestId: 'qa' } }, 404);
    if (rest[3] === 'file') return json({ url: 'https://files.example.test/document.pdf', expiresAt: '2027-01-01T00:00:00.000Z' });
    if (rest[3] === 'send-back') {
      Object.assign(document, { status: 'REJECTED', rejectReason: String(body?.reason) });
      request.status = 'IN_PROGRESS';
      return json(this.view(request));
    }
    const replaced = document.current !== null;
    Object.assign(document, { added: true, current: uid(this.#next++) });
    return json({ paperId: document.current, kind: KIND[document.documentType], replaced }, 201);
  };
}

/** One request that has arrived: two empty places, one taken, one still awaited. */
export const arrived = (): StubRequest => ({
  id: uid(2), status: 'IN_PROGRESS', delivery: 'EMAIL', dueOn: '2026-12-31',
  documents: [
    { id: uid(3), documentType: 'id_card', name: null, status: 'SUBMITTED', current: null, added: false },
    { id: uid(4), documentType: 'company_registration', name: null, status: 'SUBMITTED', current: uid(9), added: false },
    { id: uid(5), documentType: 'custom', name: 'Lease', status: 'SUBMITTED', current: null, added: false },
    { id: uid(6), documentType: 'bank_confirmation', name: null, status: 'SUBMITTED', current: null, added: false },
  ],
});

/**
 * MUT-2690: the client's side (server routes own-document-requests.ts): the same stand-in seen by the business that was
 * asked. The first answer to the office is refused until the emailed code (MAKHZAN_CODE) is given; a sending can be
 * made to fail once. Plug into ClientBooksApi with `businessProfile`, `features: ['document_requests']`.
 */
export class AskedStub {
  confirmed = false;
  failNext = false;
  declined = false;
  readonly sent: string[] = [];
  constructor(readonly documents: { id: string; documentType: string; status: 'PENDING' | 'SUBMITTED' | 'REJECTED'; rejectReason?: string }[], readonly id = uid(2)) {}

  private view() {
    const left = this.documents.filter((d) => d.status !== 'SUBMITTED').length;
    return {
      id: this.id, officeName: 'Hanna Accounting', status: this.declined ? 'DECLINED' : left === 0 ? 'COMPLETED' : 'PENDING', dueOn: '2099-01-15', overdue: false, createdAt: '2026-12-20T09:00:00.000Z', toSign: false, signer: null, signerIsYou: false, fresh: true,
      documents: this.documents.map((d) => ({ id: d.id, kind: 'UPLOAD', documentType: d.documentType, name: null, status: d.status, rejectReason: d.rejectReason ?? null, problem: null, checking: d.status === 'SUBMITTED', submission: 1, tooLate: false })),
    };
  }

  handle = (method: string, path: string, _url: URL, body: Record<string, unknown> | null) => {
    if (path === '/v1/document-requests') return json({ requests: [this.view()] });
    const base = `/v1/document-requests/${this.id}`;
    if (!path.startsWith(base)) return null;
    const rest = path.slice(base.length).split('/').filter(Boolean);
    const refused = (status: number, details: unknown, code = 'CONFLICT') => json({ error: { code, message: code, details, requestId: 'qa' } }, status);
    if (rest.length === 0) return json(this.view());
    if (rest.join('/') === 'confirmation/code') return json({ confirmed: false, email: 'r•••@example.test', minutes: 10 });
    if (rest[0] === 'confirmation') {
      if (body?.code !== MAKHZAN_CODE) return refused(422, { reason: 'CODE_WRONG', triesLeft: 4 }, 'VALIDATION_FAILED');
      this.confirmed = true;
      return json({ confirmed: true });
    }
    if (method !== 'POST') return null;
    if (!this.confirmed) return refused(409, { reason: 'CONFIRM_FIRST', ways: ['EMAIL_CODE'], email: 'r•••@example.test' });
    if (rest[0] === 'decline') {
      this.declined = true;
      return json(this.view());
    }
    if (this.failNext) {
      this.failNext = false;
      return refused(503, { reason: 'MAKHZAN_BUSY' }, 'SERVICE_UNAVAILABLE');
    }
    const document = this.documents.find((d) => d.id === rest[1])!;
    document.status = 'SUBMITTED';
    delete document.rejectReason;
    this.sent.push(document.id);
    return json(this.view());
  };
}

export const askedDocuments = () => [
  { id: uid(21), documentType: 'id_card', status: 'PENDING' as const },
  { id: uid(22), documentType: 'bank_confirmation', status: 'REJECTED' as const, rejectReason: 'Not readable' },
];
