/**
 * MUT-571/572 (ADR-264): the Tax Authority's Open API (SHAAM), as the server uses it. OAuth 2.0 authorization code
 * (the `longtimetoken` family), then the Invoices v2 Approval service for allocation numbers and the InvoiceDecision
 * service for a held one. The port is what routes and tests see; `HttpTaxAuthorityClient` is the real one.
 *
 * Sources: the Open API guide (OpenApiUserGuide.pdf: authorize, then a token POST with Basic client credentials), the
 * Tax Authority's NodeJsExample (a refresh posts client_id and client_secret in the form; API calls carry a Bearer
 * token), and the services' OpenAPI specs (invoices_v2.json, invoicedecisionapi_v1.json).
 */

import { chunkPlan, maxBytesOf } from './upload-plan.js';

export interface TaxAuthorityTokens {
  accessToken: string;
  /** Seconds the access token lives (about 10 minutes). */
  expiresIn: number;
  /** Single-use; null when the service grants none. */
  refreshToken: string | null;
  /** When the person consented (the 90-day clock), when the answer says. */
  consentedOn: Date | null;
}

/** One line of an allocation request, in the Approval service's terms (amounts in shekels). */
export interface ApprovalItem {
  index: number;
  /** 1 goods, 2 service (3 and 4 are credits, not used here). */
  category: 1 | 2;
  description: string;
  quantity: number;
  pricePerUnit: number;
  discount: number;
  totalAmount: number;
  vatRate: number;
  vatAmount: number;
}

export interface ApprovalRequest {
  /** Who issues it (the service requires user_id or user_name). */
  userName: string;
  /** Our unique id for this request; the same id asked again returns the same answer. */
  invoiceId: string;
  /** 305 tax invoice, 320 tax invoice-receipt. */
  invoiceType: 305 | 320;
  vatNumber: number;
  invoiceReferenceNumber: string;
  customerVatNumber: number;
  customerName: string;
  invoiceDate: string;
  invoiceIssuanceDate: string;
  accountingSoftwareNumber: number;
  amountBeforeDiscount: number;
  discount: number;
  paymentAmount: number;
  vatAmount: number;
  paymentAmountIncludingVat: number;
  items: ApprovalItem[];
  /** MUT-1866: a client abroad (ISO 3166-1 alpha-2); absent for a client in Israel. */
  customerCountryCode?: string;
}

export type ApprovalAnswer =
  | { kind: 'approved'; confirmationNumber: string }
  | { kind: 'held'; message: string | null }
  | { kind: 'refused'; errors: { code: number | null; message: string | null; param: string | null }[] }
  | { kind: 'unauthorized' }
  | { kind: 'unavailable' };

export type DecisionChoice = 'CANCEL' | 'CONTINUE' | 'FURTHER_OBJECTION';

/** MUT-1321: the unified-structure file services (guide "שידור קובץ במבנה אחיד"). */
export interface UploadLinksRequest {
  /** מספר תיק העוסק (the business's file number). */
  caseNumber: number;
  startPeriod: string;
  endPeriod: string;
  /** Only when an accountant acts for the business. */
  representatorCompanyId?: number;
}

/** One file the Tax Authority will take. The signed link is a bearer secret: it never leaves the server and is never logged. */
export interface UploadLink {
  fileName: string;
  signUrl: string;
  fileUniqueId: string;
  headers: Record<string, string>;
}

export type UploadLinksAnswer =
  | { kind: 'links'; uniqueId: string; files: UploadLink[] }
  | { kind: 'no_requirement' }
  | { kind: 'no_permission' }
  | { kind: 'unauthorized' }
  | { kind: 'refused'; message: string | null }
  | { kind: 'unavailable' };

export type UploadAnswer = { kind: 'done' } | { kind: 'too_large' } | { kind: 'failed'; status: number | null };

export type FileState = 'Uploaded' | 'Approved' | 'Rejected';

/** One file's turn in a status answer. The API answers 200 even when an item failed, so each carries its own error. */
export interface FileStatusItem {
  fileUniqueId: string;
  status: FileState | null;
  description: string | null;
  errorCode: number | null;
  errorMessage: string | null;
}

export type FileStatusAnswer = { kind: 'statuses'; items: FileStatusItem[] } | { kind: 'unauthorized' } | { kind: 'unavailable' };

/** A held invoice's choice (InvoiceDecisionApi): who decides is required, as on the Approval (sandbox error 446). */
export interface DecisionRequest {
  invoiceId: string;
  vatNumber: number;
  accountingSoftwareNumber: number;
  userName: string;
}

/** `message` is the plain text it answers with; `errors` are its coded refusals (empty when accepted). */
export interface DecisionAnswer {
  ok: boolean;
  message: string | null;
  errors: Extract<ApprovalAnswer, { kind: 'refused' }>['errors'];
}

/** MUT-574: ask the Invoice Information service about an allocation number. The profile is the customer. */
export interface InvoiceDetailsRequest {
  customerVatNumber: number;
  /** The full number or its 9 rightmost digits. */
  confirmationNumber: string;
  /** The supplier's VAT number: v1 wants it only when it asks again; v2 always. */
  vatNumber?: number;
}

/** What the Tax Authority reports for an allocation number (shekels; null where it said nothing). */
export interface ReportedInvoice {
  invoiceType: number | null;
  vatNumber: number | null;
  referenceNumber: string | null;
  customerVatNumber: number | null;
  customerName: string | null;
  invoiceDate: string | null;
  amountBeforeDiscount: number | null;
  discount: number | null;
  paymentAmount: number | null;
  vatAmount: number | null;
  paymentAmountIncludingVat: number | null;
}

/** `message` is the service's own short text (never a token), kept for the log and the live check. */
export type InvoiceDetailsAnswer =
  | { kind: 'found'; invoice: ReportedInvoice }
  | { kind: 'needs_supplier' }
  | { kind: 'not_found'; status: number; message: string | null }
  | { kind: 'unauthorized' }
  | { kind: 'unavailable'; status: number | null; message: string | null };

export interface ConfirmationNumberRequest {
  customerVatNumber: number;
  vatNumber: number;
  paymentAmount: number;
  vatAmount: number;
  invoiceDate: string;
  invoiceReferenceNumber: string;
}

export type ConfirmationNumberAnswer =
  | { kind: 'found'; confirmationNumber: string }
  | { kind: 'not_found'; status: number; message: string | null }
  | { kind: 'unauthorized' }
  | { kind: 'unavailable'; status: number | null; message: string | null };

export interface TaxAuthorityClient {
  readonly environment: string;
  authorizeUrl(state: string): string;
  exchangeCode(code: string): Promise<TaxAuthorityTokens>;
  refresh(refreshToken: string): Promise<TaxAuthorityTokens>;
  approve(accessToken: string, request: ApprovalRequest): Promise<ApprovalAnswer>;
  decide(accessToken: string, choice: DecisionChoice, request: DecisionRequest): Promise<DecisionAnswer>;
  /** MUT-1321: the links to upload a period's INI and BKM files. */
  uploadLinks(accessToken: string, request: UploadLinksRequest): Promise<UploadLinksAnswer>;
  /** MUT-1321: start the resumable upload for one link and send the bytes in the guide's chunks. */
  uploadFile(link: UploadLink, bytes: Uint8Array): Promise<UploadAnswer>;
  /** MUT-1321: where each uploaded file stands. */
  fileStatus(accessToken: string, fileUniqueIds: readonly string[]): Promise<FileStatusAnswer>;
  /** MUT-574: an allocation number's invoice (Invoice Information, `/details`). */
  invoiceDetails(accessToken: string, request: InvoiceDetailsRequest): Promise<InvoiceDetailsAnswer>;
  /** MUT-574: the allocation number of an invoice given its details (`/confirmationNumber`). */
  confirmationNumberFor(accessToken: string, request: ConfirmationNumberRequest): Promise<ConfirmationNumberAnswer>;
}

export class TaxAuthorityError extends Error {
  constructor(
    message: string,
    readonly status: number | null,
    /** MUT-1151: the OAuth `error` code of a refused token request (`invalid_grant`…), when it sent a plain one. */
    readonly oauthError: string | null = null,
  ) {
    super(message);
  }
}

export interface TaxAuthorityClientOptions {
  environment: string;
  /** e.g. https://openapi.taxes.gov.il/shaam/tsandbox */
  baseUrl: string;
  /** MUT-1321: the file services live on another host, e.g. https://ita-api.taxes.gov.il/shaam/tsandbox */
  filesBaseUrl: string;
  clientId: string;
  clientSecret: string;
  redirectUri: string;
  scope: string;
  timeoutMs: number;
  fetch?: typeof fetch;
  /** MUT-574: the Invoice Information service's path under `baseUrl`; v1 is what the sandbox app is subscribed to. */
  invoiceInformationPath?: string;
}

/** MUT-574: v1 is the sandbox app's subscription (Basel, 2026-12-13); v2 is a path change, the client reads both shapes. */
export const DEFAULT_INVOICE_INFORMATION_PATH = '/invoice-information/v1';

/**
 * The Tax Authority holds an invoice by answering without a number; its codes for "held" are not in the published
 * spec, so the sandbox's held test dealer (777777723) is how they are learned. Until then a 400 whose only errors carry
 * these codes is read as held; anything else as refused (fix and send again).
 */
// 460 "Invoice not approved" (param vat_number): the sandbox's held dealer 777777723 answers it (live check, 2026-11-22).
// 461 "The unapproved invoice exists. No decision was sent" (param invoice_id): the sandbox's dealer 777777731 answers it on the first
// request and on a retry, so it is the same held state with the choices offered (live check, 2026-12-13).
export const HELD_ERROR_CODES: ReadonlySet<number> = new Set<number>([460, 461]);

const DECISION_PATH: Record<DecisionChoice, string> = { CANCEL: 'Cancel', CONTINUE: 'Continue', FURTHER_OBJECTION: 'FurtherObjection' };

export class HttpTaxAuthorityClient implements TaxAuthorityClient {
  readonly environment: string;
  private readonly fetcher: typeof fetch;

  constructor(private readonly options: TaxAuthorityClientOptions) {
    this.environment = options.environment;
    this.fetcher = options.fetch ?? fetch;
  }

  authorizeUrl(state: string): string {
    const url = new URL(`${this.options.baseUrl}/longtimetoken/oauth2/authorize`);
    url.searchParams.set('response_type', 'code');
    url.searchParams.set('client_id', this.options.clientId);
    url.searchParams.set('scope', this.options.scope);
    url.searchParams.set('redirect_uri', this.options.redirectUri);
    url.searchParams.set('state', state);
    return url.toString();
  }

  async exchangeCode(code: string): Promise<TaxAuthorityTokens> {
    const body = new URLSearchParams({ grant_type: 'authorization_code', code, redirect_uri: this.options.redirectUri, scope: this.options.scope });
    const basic = Buffer.from(`${this.options.clientId}:${this.options.clientSecret}`).toString('base64');
    return this.token(body, { Authorization: `Basic ${basic}` });
  }

  async refresh(refreshToken: string): Promise<TaxAuthorityTokens> {
    const body = new URLSearchParams({ grant_type: 'refresh_token', refresh_token: refreshToken, scope: this.options.scope, client_id: this.options.clientId, client_secret: this.options.clientSecret });
    return this.token(body, {});
  }

  async approve(accessToken: string, request: ApprovalRequest): Promise<ApprovalAnswer> {
    let response: Response;
    try {
      response = await this.send(`${this.options.baseUrl}/Invoices/v2/Approval`, accessToken, approvalBody(request));
    } catch {
      return { kind: 'unavailable' };
    }
    if (response.status === 401 || response.status === 403) return { kind: 'unauthorized' };
    if (response.status >= 500 || response.status === 406) return { kind: 'unavailable' };
    const answer = (await response.json().catch(() => null)) as { approved?: unknown; confirmation_number?: unknown; message?: unknown } | null;
    if (response.ok && answer?.approved === true && typeof answer.confirmation_number === 'string' && answer.confirmation_number.length >= 9) {
      return { kind: 'approved', confirmationNumber: answer.confirmation_number };
    }
    const errors = errorsOf(answer?.message);
    if (errors.length > 0 && errors.every((e) => e.code !== null && HELD_ERROR_CODES.has(e.code))) return { kind: 'held', message: errors[0]?.message ?? null };
    if (errors.length === 0 && response.ok) return { kind: 'held', message: typeof answer?.message === 'string' ? answer.message : null };
    return { kind: 'refused', errors };
  }

  async decide(accessToken: string, choice: DecisionChoice, request: DecisionRequest): Promise<DecisionAnswer> {
    const response = await this.send(`${this.options.baseUrl}/InvoiceDecisionApi/v1/${DECISION_PATH[choice]}`, accessToken, {
      invoice_id: request.invoiceId.slice(0, 50),
      vat_number: request.vatNumber,
      accounting_software_number: request.accountingSoftwareNumber,
      // Error 446 (sandbox, 2026-12-13): one of user_id or user_name is required, as on the Approval.
      user_name: request.userName.slice(0, 25),
    });
    const answer = (await response.json().catch(() => null)) as { message?: unknown } | null;
    return { ok: response.ok, message: typeof answer?.message === 'string' ? answer.message : null, errors: errorsOf(answer?.message) };
  }

  async uploadLinks(accessToken: string, request: UploadLinksRequest): Promise<UploadLinksAnswer> {
    let response: Response;
    try {
      response = await this.send(`${this.options.filesBaseUrl}/UniStructFileUploadLinksApi/v1/UploadingFile/GetUrlsForUplodingFiles`, accessToken, request);
    } catch {
      return { kind: 'unavailable' };
    }
    if (response.status === 401 || response.status === 403) return { kind: 'unauthorized' };
    if (response.status === 406) return { kind: 'no_permission' };
    if (response.status >= 500) return { kind: 'unavailable' };
    const answer = (await response.json().catch(() => null)) as { success?: unknown; data?: { uniqueId?: unknown; files?: unknown } | null; error?: { errorCode?: unknown; message?: unknown } | null } | null;
    if (response.ok && answer?.success === true && typeof answer.data?.uniqueId === 'string' && Array.isArray(answer.data.files)) {
      return { kind: 'links', uniqueId: answer.data.uniqueId, files: answer.data.files.flatMap(uploadLinkOf) };
    }
    const message = typeof answer?.error?.message === 'string' ? answer.error.message : null;
    if (answer?.error?.errorCode === 502 || response.status === 502) return { kind: 'unavailable' };
    if (message && /no requirement/i.test(message)) return { kind: 'no_requirement' };
    return { kind: 'refused', message };
  }

  async uploadFile(link: UploadLink, bytes: Uint8Array): Promise<UploadAnswer> {
    const max = maxBytesOf(link.headers);
    if (max !== null && bytes.length > max) return { kind: 'too_large' };
    // The signed link and its answers are never logged or returned: only the kind and the status number leave this method.
    const patient = Math.max(this.options.timeoutMs, 60_000);
    try {
      const start = await this.fetcher(link.signUrl, { method: 'POST', headers: link.headers, signal: AbortSignal.timeout(this.options.timeoutMs) });
      const location = start.headers.get('location');
      if (start.status !== 201 || !location) return { kind: 'failed', status: start.status };
      const plan = chunkPlan(bytes.length);
      for (const [index, chunk] of plan.entries()) {
        const last = index === plan.length - 1;
        const put = await this.fetcher(location, {
          method: 'PUT',
          headers: { 'Content-Range': `bytes ${chunk.start}-${chunk.end}/${bytes.length}` },
          body: bytes.slice(chunk.start, chunk.end + 1),
          signal: AbortSignal.timeout(patient),
        });
        // A finished chunk answers 308 (send the next); the last one answers 200 or 201.
        if (last ? put.status !== 200 && put.status !== 201 : put.status !== 308) return { kind: 'failed', status: put.status };
      }
      return { kind: 'done' };
    } catch {
      return { kind: 'failed', status: null };
    }
  }

  async fileStatus(accessToken: string, fileUniqueIds: readonly string[]): Promise<FileStatusAnswer> {
    let response: Response;
    try {
      response = await this.send(`${this.options.filesBaseUrl}/FilesStatusApi/v1/Files/get-file-status`, accessToken, fileUniqueIds.map((FileName) => ({ FileName })));
    } catch {
      return { kind: 'unavailable' };
    }
    if (response.status === 401 || response.status === 403) return { kind: 'unauthorized' };
    const answer = (await response.json().catch(() => null)) as unknown;
    if (!response.ok || !Array.isArray(answer)) return { kind: 'unavailable' };
    return { kind: 'statuses', items: answer.map(fileStatusOf) };
  }

  async invoiceDetails(accessToken: string, request: InvoiceDetailsRequest): Promise<InvoiceDetailsAnswer> {
    const v2 = this.invoiceInformationIsV2();
    const body = v2
      ? { customer_vat_number: request.customerVatNumber, confirmation_number: request.confirmationNumber.slice(0, 30), ...(request.vatNumber !== undefined ? { vat_number: request.vatNumber } : {}) }
      : { Customer_VAT_Number: request.customerVatNumber, Confirmation_Number: request.confirmationNumber.slice(0, 30), ...(request.vatNumber !== undefined ? { Vat_Number: request.vatNumber } : {}) };
    const reached = await this.invoiceInformation('/details', accessToken, body);
    if (reached.kind !== 'answered') return reached;
    const { status, answer } = reached;
    const message = field(answer, 'message');
    if (status === 200) {
      const list = Array.isArray(message) ? message : message && typeof message === 'object' ? [message] : [];
      if (list.length === 1) return { kind: 'found', invoice: reportedOf(list[0]) };
      // "OK / For correct information please send VAT number." (v1): ask again with the supplier's number.
      if (typeof message === 'string' && /vat number/i.test(message)) return { kind: 'needs_supplier' };
      return { kind: 'not_found', status, message: typeof message === 'string' ? message : null };
    }
    return { kind: 'not_found', status, message: typeof message === 'string' ? message : null };
  }

  async confirmationNumberFor(accessToken: string, request: ConfirmationNumberRequest): Promise<ConfirmationNumberAnswer> {
    const v2 = this.invoiceInformationIsV2();
    const r = request;
    const body = v2
      ? { customer_vat_number: r.customerVatNumber, vat_number: r.vatNumber, payment_amount: r.paymentAmount, vat_amount: r.vatAmount, invoice_date: r.invoiceDate, invoice_reference_number: r.invoiceReferenceNumber.slice(0, 20) }
      : { Customer_VAT_Number: r.customerVatNumber, Vat_Number: r.vatNumber, Payment_Amount: r.paymentAmount, VAT_Amount: r.vatAmount, Invoice_Date: r.invoiceDate, Invoice_Reference_Number: r.invoiceReferenceNumber.slice(0, 20) };
    const reached = await this.invoiceInformation('/confirmationNumber', accessToken, body);
    if (reached.kind !== 'answered') return reached;
    const { status, answer } = reached;
    const number = field(answer, 'confirmation_number');
    const message = field(answer, 'message');
    if (status === 200 && typeof number === 'string' && /^\d{9,}$/.test(number)) return { kind: 'found', confirmationNumber: number };
    return { kind: 'not_found', status, message: typeof message === 'string' ? message : null };
  }

  private invoiceInformationIsV2(): boolean {
    return /\/v2\/?$/.test(this.options.invoiceInformationPath ?? DEFAULT_INVOICE_INFORMATION_PATH);
  }

  /** One Invoice Information call: the transport and auth outcomes here, the answer's meaning with the caller. */
  private async invoiceInformation(
    endpoint: string,
    accessToken: string,
    body: unknown,
  ): Promise<{ kind: 'answered'; status: number; answer: unknown } | { kind: 'unauthorized' } | { kind: 'unavailable'; status: number | null; message: string | null }> {
    const base = `${this.options.baseUrl}${(this.options.invoiceInformationPath ?? DEFAULT_INVOICE_INFORMATION_PATH).replace(/\/+$/, '')}`;
    let response: Response;
    try {
      response = await this.send(`${base}${endpoint}`, accessToken, body);
    } catch {
      return { kind: 'unavailable', status: null, message: null };
    }
    if (response.status === 401 || response.status === 403) return { kind: 'unauthorized' };
    const answer = (await response.json().catch(() => null)) as unknown;
    if (response.status === 406 || response.status >= 500) {
      const message = field(answer, 'message');
      return { kind: 'unavailable', status: response.status, message: typeof message === 'string' ? message.slice(0, 200) : null };
    }
    return { kind: 'answered', status: response.status, answer };
  }

  private async send(url: string, accessToken: string, body: unknown): Promise<Response> {
    return this.fetcher(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json', Authorization: `Bearer ${accessToken}` },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(this.options.timeoutMs),
    });
  }

  private async token(body: URLSearchParams, headers: Record<string, string>): Promise<TaxAuthorityTokens> {
    let response: Response;
    try {
      response = await this.fetcher(`${this.options.baseUrl}/longtimetoken/oauth2/token`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json', ...headers },
        body,
        signal: AbortSignal.timeout(this.options.timeoutMs),
      });
    } catch {
      throw new TaxAuthorityError('The Tax Authority did not answer the token request', null);
    }
    // The answer is never logged or echoed: it holds the tokens.
    const answer = (await response.json().catch(() => null)) as { access_token?: unknown; expires_in?: unknown; refresh_token?: unknown; consented_on?: unknown; error?: unknown } | null;
    if (!response.ok || typeof answer?.access_token !== 'string') {
      // Only the OAuth error code is kept (a fixed vocabulary), never the rest of the answer.
      const oauthError = typeof answer?.error === 'string' && /^[a-z_]{1,40}$/.test(answer.error) ? answer.error : null;
      throw new TaxAuthorityError('The Tax Authority refused the token request', response.status, oauthError);
    }
    const consented = typeof answer.consented_on === 'number' ? new Date(answer.consented_on * 1000) : typeof answer.consented_on === 'string' ? new Date(answer.consented_on) : null;
    return {
      accessToken: answer.access_token,
      expiresIn: typeof answer.expires_in === 'number' ? answer.expires_in : Number(answer.expires_in) || 600,
      refreshToken: typeof answer.refresh_token === 'string' ? answer.refresh_token : null,
      consentedOn: consented && !Number.isNaN(consented.getTime()) ? consented : null,
    };
  }
}

/** A field by its name in any casing (v1 PascalCase, v2 snake_case). */
function field(raw: unknown, name: string): unknown {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined;
  const wanted = name.toLowerCase();
  for (const [key, value] of Object.entries(raw as Record<string, unknown>)) if (key.toLowerCase() === wanted) return value;
  return undefined;
}

function reportedOf(raw: unknown): ReportedInvoice {
  const num = (name: string) => {
    const v = field(raw, name);
    return typeof v === 'number' && Number.isFinite(v) ? v : typeof v === 'string' && v.trim() !== '' && Number.isFinite(Number(v)) ? Number(v) : null;
  };
  const str = (name: string) => {
    const v = field(raw, name);
    return typeof v === 'string' && v.trim() !== '' ? v.trim() : typeof v === 'number' ? String(v) : null;
  };
  return {
    invoiceType: num('invoice_type'),
    vatNumber: num('vat_number'),
    referenceNumber: str('invoice_reference_number'),
    customerVatNumber: num('customer_vat_number'),
    customerName: str('customer_name'),
    invoiceDate: str('invoice_date')?.slice(0, 10) ?? null,
    amountBeforeDiscount: num('amount_before_discount'),
    discount: num('discount'),
    paymentAmount: num('payment_amount'),
    vatAmount: num('vat_amount'),
    paymentAmountIncludingVat: num('payment_amount_including_vat'),
  };
}

function uploadLinkOf(raw: unknown): UploadLink[] {
  const f = raw as { fileName?: unknown; signUrl?: unknown; fileUniqueId?: unknown; headers?: unknown } | null;
  if (typeof f?.fileName !== 'string' || typeof f.signUrl !== 'string' || typeof f.fileUniqueId !== 'string') return [];
  const headers: Record<string, string> = {};
  for (const [key, value] of Object.entries((f.headers ?? {}) as Record<string, unknown>)) if (typeof value === 'string') headers[key] = value;
  return [{ fileName: f.fileName, signUrl: f.signUrl, fileUniqueId: f.fileUniqueId, headers }];
}

const FILE_STATES: ReadonlySet<string> = new Set<FileState>(['Uploaded', 'Approved', 'Rejected']);

function fileStatusOf(raw: unknown): FileStatusItem {
  const i = raw as { fileName?: unknown; status?: unknown; description?: unknown; errorCode?: unknown; errorMessage?: unknown } | null;
  return {
    fileUniqueId: typeof i?.fileName === 'string' ? i.fileName : '',
    status: typeof i?.status === 'string' && FILE_STATES.has(i.status) ? (i.status as FileState) : null,
    description: typeof i?.description === 'string' && i.description !== '' ? i.description : null,
    errorCode: typeof i?.errorCode === 'number' ? i.errorCode : null,
    errorMessage: typeof i?.errorMessage === 'string' ? i.errorMessage : null,
  };
}

function errorsOf(message: unknown): { code: number | null; message: string | null; param: string | null }[] {
  const list = (message as { errors?: unknown } | null)?.errors;
  if (!Array.isArray(list)) return [];
  return list.map((e: { code?: unknown; message?: unknown; param?: unknown }) => ({
    code: typeof e.code === 'number' ? e.code : null,
    message: typeof e.message === 'string' ? e.message : null,
    param: typeof e.param === 'string' ? e.param : null,
  }));
}

/** The Approval service's body: snake_case, amounts in shekels, strings cut to the service's lengths. */
export function approvalBody(r: ApprovalRequest) {
  return {
    invoice_id: r.invoiceId.slice(0, 50),
    invoice_type: r.invoiceType,
    vat_number: r.vatNumber,
    invoice_reference_number: r.invoiceReferenceNumber.slice(0, 20),
    customer_vat_number: r.customerVatNumber,
    customer_name: r.customerName.slice(0, 25),
    invoice_date: r.invoiceDate,
    invoice_issuance_date: r.invoiceIssuanceDate,
    accounting_software_number: r.accountingSoftwareNumber,
    // Error 446 (sandbox, 2026-11-22): one of user_id or user_name is required.
    user_name: r.userName.slice(0, 25),
    amount_before_discount: r.amountBeforeDiscount,
    discount: r.discount,
    payment_amount: r.paymentAmount,
    vat_amount: r.vatAmount,
    payment_amount_including_vat: r.paymentAmountIncludingVat,
    ...(r.customerCountryCode ? { customer_country_code: r.customerCountryCode } : {}),
    items: r.items.map((i) => ({
      index: i.index,
      category: i.category,
      description: i.description.slice(0, 30),
      quantity: i.quantity,
      price_per_unit: i.pricePerUnit,
      discount: i.discount,
      total_amount: i.totalAmount,
      vat_rate: i.vatRate,
      vat_amount: i.vatAmount,
    })),
  };
}
