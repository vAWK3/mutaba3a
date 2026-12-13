import type { ApprovalAnswer, ApprovalRequest, DecisionAnswer, DecisionChoice, FileStatusAnswer, TaxAuthorityClient, TaxAuthorityTokens, UploadAnswer, UploadLink, UploadLinksAnswer, UploadLinksRequest } from '../client.js';

/**
 * MUT-571/572: a Tax Authority that answers from a script. Each token it hands out is unique and recorded, so a test can
 * prove a refresh token is spent once and that no token reaches an answer or a log.
 */
export class FakeTaxAuthority implements TaxAuthorityClient {
  readonly environment = 'sandbox';
  readonly approvals: { token: string; request: ApprovalRequest }[] = [];
  readonly decisions: { choice: DecisionChoice; invoiceId: string; userName: string }[] = [];
  readonly refreshesSent: string[] = [];
  readonly issuedTokens: string[] = [];
  /** What the next Approval calls answer, in order; then `approved` with a 26-digit confirmation. */
  answers: (ApprovalAnswer | 'throw')[] = [];
  /** What the next decision answers, instead of accepting it. */
  decisionRefusal: DecisionAnswer | null = null;
  /** Seconds a new access token lives. */
  accessSeconds = 600;
  private serial = 0;

  authorizeUrl(state: string): string {
    return `https://openapi.example.test/shaam/tsandbox/longtimetoken/oauth2/authorize?response_type=code&state=${encodeURIComponent(state)}`;
  }

  async exchangeCode(code: string): Promise<TaxAuthorityTokens> {
    if (code !== 'good-code') throw new Error('refused');
    return this.tokens();
  }

  async refresh(refreshToken: string): Promise<TaxAuthorityTokens> {
    if (this.refreshesSent.includes(refreshToken)) throw new Error('refresh token reused');
    this.refreshesSent.push(refreshToken);
    // A round trip, so two callers would overlap without the lock.
    await new Promise((resolve) => setTimeout(resolve, 5));
    return this.tokens();
  }

  async approve(token: string, request: ApprovalRequest): Promise<ApprovalAnswer> {
    this.approvals.push({ token, request });
    const next = this.answers.shift();
    if (next === 'throw') throw new Error('socket hang up');
    return next ?? { kind: 'approved', confirmationNumber: `2026112212000000000${String(100000 + this.approvals.length).padStart(7, '0')}` };
  }

  async decide(_token: string, choice: DecisionChoice, request: { invoiceId: string; userName: string }) {
    this.decisions.push({ choice, invoiceId: request.invoiceId, userName: request.userName });
    const refusal = this.decisionRefusal;
    this.decisionRefusal = null;
    return refusal ?? { ok: true, message: null, errors: [] };
  }

  /** MUT-1321: what the next calls answer, in order; the defaults are a happy path. */
  readonly linkRequests: { token: string; request: UploadLinksRequest }[] = [];
  readonly uploads: { link: UploadLink; size: number }[] = [];
  readonly statusRequests: string[][] = [];
  linkAnswers: UploadLinksAnswer[] = [];
  uploadAnswers: UploadAnswer[] = [];
  statusAnswers: FileStatusAnswer[] = [];
  /** The largest file the fake's signed links accept (the sandbox's 1 MB). */
  maxBytes = 1_048_576;

  async uploadLinks(token: string, request: UploadLinksRequest): Promise<UploadLinksAnswer> {
    this.linkRequests.push({ token, request });
    return (
      this.linkAnswers.shift() ?? {
        kind: 'links',
        uniqueId: `unique-${this.linkRequests.length}`,
        files: ['INI', 'BKM'].map((name) => ({ fileName: `${name}_${request.caseNumber}.txt`, signUrl: `https://storage.example.test/${name}?sig=SECRET-SIGNED-LINK`, fileUniqueId: `${name.toLowerCase()}-${this.linkRequests.length}`, headers: { 'x-goog-content-length-range': `0,${this.maxBytes}`, 'x-goog-resumable': 'start' } })),
      }
    );
  }

  async uploadFile(link: UploadLink, bytes: Uint8Array): Promise<UploadAnswer> {
    this.uploads.push({ link, size: bytes.length });
    return this.uploadAnswers.shift() ?? (bytes.length > this.maxBytes ? { kind: 'too_large' } : { kind: 'done' });
  }

  async fileStatus(_token: string, ids: readonly string[]): Promise<FileStatusAnswer> {
    this.statusRequests.push([...ids]);
    return this.statusAnswers.shift() ?? { kind: 'statuses', items: ids.map((fileUniqueId) => ({ fileUniqueId, status: 'Uploaded' as const, description: null, errorCode: null, errorMessage: null })) };
  }

  private tokens(): TaxAuthorityTokens {
    this.serial += 1;
    const accessToken = `access-${this.serial}-secret-value`;
    const refreshToken = `refresh-${this.serial}-secret-value`;
    this.issuedTokens.push(accessToken, refreshToken);
    return { accessToken, expiresIn: this.accessSeconds, refreshToken, consentedOn: new Date('2026-11-01T08:00:00Z') };
  }
}
