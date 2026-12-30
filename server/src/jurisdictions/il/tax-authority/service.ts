import { createHash, createHmac, timingSafeEqual } from 'node:crypto';
import { convertMinor } from '../../../issuing/fx.js';
import { legalAmountsOfComposed } from '../../../issuing/legal-amounts.js';
import type { ComposedDocument } from '../../../issuing/compose.js';
import type { IssuedDocType } from '../../../issuing/types.js';
import type { AllocationOutcome, LedgerStore, TaxAuthorityConnectionRecord } from '../../../repositories/ports.js';
import { aboveAllocationThreshold, ALLOCATION_NUMBER_DIGITS } from '../allocation-number.js';
import { TaxAuthorityError, type ApprovalItem, type ApprovalRequest, type TaxAuthorityClient, type TaxAuthorityTokens } from './client.js';
import { authLog, type AuthLogSink } from '../../../observability/auth-log.js';
import type { SecurityAlerts } from '../../../security/attack-alerts.js';
import type { TokenBox } from './token-box.js';

/**
 * MUT-571/572 (ADR-264): a profile's connection and its allocation numbers, over the injected client.
 *
 * - The connect `state` is an HMAC over (profile, person, expiry, and where the person started from: a
 *   portal origin, a Malafat page or the phone app): the unauthenticated callback trusts nothing else.
 * - An access token lives about 10 minutes. It is refreshed under the connection's lock, so the single-use refresh
 *   token is sent once even when two issues need a token at the same moment.
 * - The consent lasts 90 days from `consented_on`. After that the connection is expired and the owner connects again.
 */
const STATE_TTL_MS = 10 * 60_000;
/** MUT-2413: where a connect started in the phone app returns. A constant: no request can name an app address. */
export const TAX_AUTHORITY_APP_RETURN = 'mutaba3a://auth/tax-authority';
export const CONSENT_DAYS = 90;
/** Refresh a little before the access token ends, so a request never leaves with one about to lapse. */
const EXPIRY_MARGIN_MS = 60_000;

export interface TaxAuthorityDeps {
  store: LedgerStore;
  client: TaxAuthorityClient;
  box: TokenBox;
  /** The key the connect `state` is signed with (derived from the session pepper). */
  stateSecret: string;
  /** The registration number of the software (the sandbox's test one until MUT-567). */
  accountingSoftwareNumber: number;
  /** MUT-710 (ADR-274 D12): token issue, refresh and disconnects go to the 12-month authentication log. Absent = nowhere. */
  authLog?: AuthLogSink;
  /** MUT-1151 (ADR-420): connects, disconnects and refused refreshes told to the profile's owners. Absent = nobody. */
  alerts?: SecurityAlerts;
}

/** MUT-710 (D12): one auth_event line for a Tax Authority event (never a token). */
export function logTaxAuthority(deps: Pick<TaxAuthorityDeps, 'authLog'>, kind: 'tax_authority.connected' | 'tax_authority.connect_failed' | 'tax_authority.disconnected' | 'tax_authority.token_refreshed' | 'tax_authority.token_refresh_failed', entry: { userId: string | null; organizationId: string; outcome?: string; requestId?: string | null }): void {
  if (deps.authLog) authLog(deps.authLog, { kind, ...entry });
}

/** The signed connect claim. `returnOrigin`: the portal the person pressed Connect on, checked by the route before signing. */
export interface StateClaim {
  profileId: string;
  userId: string;
  returnOrigin: string | null;
  /** MUT-726: a connect started from Malafat returns to this address (an allowed Malafat origin), not the portal. */
  returnTo: string | null;
  /** MUT-2413: a connect started in the phone app returns to TAX_AUTHORITY_APP_RETURN. */
  app: boolean;
}

/** What a connect signs into its state. The optional fields say where the callback sends the browser. */
export interface StateInput {
  profileId: string;
  userId: string;
  returnOrigin?: string | null;
  returnTo?: string | null;
  app?: boolean;
}

export function signState(secret: string, payload: StateInput & { expiresAt: number }): string {
  const body = Buffer.from(JSON.stringify(payload)).toString('base64url');
  const mac = createHmac('sha256', `tax-authority-state:${secret}`).update(body).digest('base64url');
  return `${body}.${mac}`;
}

export function readState(secret: string, state: string, now: Date): StateClaim | null {
  const [body, mac] = state.split('.');
  if (!body || !mac) return null;
  const expected = createHmac('sha256', `tax-authority-state:${secret}`).update(body).digest();
  const given = Buffer.from(mac, 'base64url');
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) return null;
  try {
    const payload = JSON.parse(Buffer.from(body, 'base64url').toString('utf8')) as { profileId?: unknown; userId?: unknown; expiresAt?: unknown; returnOrigin?: unknown; returnTo?: unknown; app?: unknown };
    if (typeof payload.profileId !== 'string' || typeof payload.userId !== 'string' || typeof payload.expiresAt !== 'number' || payload.expiresAt < now.getTime()) return null;
    return { profileId: payload.profileId, userId: payload.userId, returnOrigin: typeof payload.returnOrigin === 'string' ? payload.returnOrigin : null, returnTo: typeof payload.returnTo === 'string' ? payload.returnTo : null, app: payload.app === true };
  } catch {
    return null;
  }
}

export function newState(secret: string, now: Date, { profileId, userId, returnOrigin, returnTo, app }: StateInput): string {
  return signState(secret, { profileId, userId, expiresAt: now.getTime() + STATE_TTL_MS, ...(returnOrigin ? { returnOrigin } : {}), ...(returnTo ? { returnTo } : {}), ...(app ? { app } : {}) });
}

/** The record a fresh consent (or a refresh) stores: tokens sealed, the consent's end kept from the first consent. */
export function connectionFrom(
  deps: Pick<TaxAuthorityDeps, 'box' | 'client'>,
  tokens: TaxAuthorityTokens,
  base: { organizationId: string; connectedByUserId: string; connectedAt: Date; refreshExpiresAt: Date | null },
  now: Date,
): Omit<TaxAuthorityConnectionRecord, 'version'> {
  const consentEnds = tokens.consentedOn ? new Date(tokens.consentedOn.getTime() + CONSENT_DAYS * 86_400_000) : base.refreshExpiresAt;
  return {
    organizationId: base.organizationId,
    environment: deps.client.environment,
    accessTokenSealed: deps.box.seal(tokens.accessToken),
    accessExpiresAt: new Date(now.getTime() + tokens.expiresIn * 1000),
    refreshTokenSealed: tokens.refreshToken ? deps.box.seal(tokens.refreshToken) : null,
    refreshExpiresAt: consentEnds ?? new Date(base.connectedAt.getTime() + CONSENT_DAYS * 86_400_000),
    connectedByUserId: base.connectedByUserId,
    connectedAt: base.connectedAt,
  };
}

export type ConnectionStatus = { state: 'none' } | { state: 'connected' | 'expired'; connectedAt: Date; until: Date | null; environment: string };

export function statusOf(connection: TaxAuthorityConnectionRecord | null, environment: string, now: Date): ConnectionStatus {
  if (!connection || connection.environment !== environment) return { state: 'none' };
  const until = connection.refreshExpiresAt;
  const usable = connection.refreshTokenSealed !== null ? until === null || until > now : connection.accessExpiresAt > now;
  return { state: usable ? 'connected' : 'expired', connectedAt: connection.connectedAt, until, environment: connection.environment };
}

/** A usable access token for the profile, refreshing it once under the lock when it is about to lapse; null when none. */
export async function accessTokenFor(deps: TaxAuthorityDeps, organizationId: string, now: Date): Promise<string | null> {
  const quick = await deps.store.issuing.getTaxConnection(organizationId);
  if (statusOf(quick, deps.client.environment, now).state !== 'connected') return null;
  if (quick && quick.accessExpiresAt.getTime() - EXPIRY_MARGIN_MS > now.getTime()) return deps.box.open(quick.accessTokenSealed);
  let refreshed: 'ok' | 'failed' | null = null;
  let refusedOutcome = 'network';
  let refused = false;
  let lastTokenExpiry = now;
  const token = await deps.store.issuing.withTaxConnectionLock(organizationId, async (current) => {
    if (!current || statusOf(current, deps.client.environment, now).state !== 'connected') return { update: null, result: null };
    // Another caller may have refreshed while this one waited: its token is good, and the old refresh token is spent.
    if (current.accessExpiresAt.getTime() - EXPIRY_MARGIN_MS > now.getTime()) return { update: null, result: deps.box.open(current.accessTokenSealed) };
    const refreshToken = current.refreshTokenSealed ? deps.box.open(current.refreshTokenSealed) : null;
    if (!refreshToken) return { update: null, result: null };
    try {
      const tokens = await deps.client.refresh(refreshToken);
      const update = connectionFrom(deps, tokens, current, now);
      logTaxAuthority(deps, 'tax_authority.token_refreshed', { userId: null, organizationId });
      refreshed = 'ok';
      return { update, result: tokens.accessToken };
    } catch (err) {
      refusedOutcome = refreshOutcomeOf(err);
      refused = isRefreshRefusal(err);
      lastTokenExpiry = current.accessExpiresAt;
      logTaxAuthority(deps, 'tax_authority.token_refresh_failed', { userId: null, organizationId, outcome: refusedOutcome });
      refreshed = 'failed';
      return { update: null, result: null };
    }
  });
  // MUT-858 (TD-327): every refresh and refused refresh is audited too, after the lock (SYSTEM actor). MUT-1151: a
  // refusal is told to the profile's owners at once; an outage is not a refusal, and tells nobody. Neither may cost the caller its answer.
  if (refreshed !== null) {
    try {
      await deps.store.audit.append({
        organizationId,
        actorType: 'SYSTEM',
        actorId: null,
        action: refreshed === 'ok' ? 'tax_authority.token_refreshed' : 'tax_authority.token_refresh_failed',
        entityType: 'issuer_details',
        entityId: organizationId,
        requestId: null,
        ...(refreshed === 'failed' ? { metadata: { outcome: refusedOutcome } } : {}),
      });
    } catch {
      // The authentication log above already has the line; the audit row is the second record.
    }
    if (refused) await deps.alerts?.taxAuthority(null, 'refresh_refused', organizationId, { outcome: refusedOutcome, lastTokenExpiry, at: now });
  }
  return token;
}

/**
 * MUT-1151 (MUT-710 a): what the Tax Authority answered a refresh with, for the log and the alert: its OAuth error
 * (`invalid_grant`: the consent is gone or the token was misused), else its HTTP status, else `network`.
 */
export function refreshOutcomeOf(err: unknown): string {
  if (err instanceof TaxAuthorityError) return err.oauthError ?? (err.status === null ? 'network' : String(err.status));
  return 'error';
}

/** The Tax Authority said no: the consent is gone, or it no longer takes this token or us. An outage, whatever word comes with it, is not a refusal. */
export function isRefreshRefusal(err: unknown): boolean {
  return err instanceof TaxAuthorityError && err.status !== null && [400, 401, 403].includes(err.status) && err.oauthError !== 'temporarily_unavailable' && err.oauthError !== 'server_error';
}

/**
 * MUT-1966 (ADR-555): the type and amount half of `needsAllocation`, whoever the customer is: a 305/320 with VAT, at or
 * over the threshold on its date. The preview uses it to say a number would be needed but none will be requested.
 */
export function allocationAmountsQualify(doc: { docType: IssuedDocType; currency: string; documentDate: string; composed: ComposedDocument }): boolean {
  if (doc.docType !== 'TAX_INVOICE' && doc.docType !== 'TAX_INVOICE_RECEIPT') return false;
  // MUT-667 (ADR-544): a foreign-currency document is measured by its frozen shekel figures (whichever rate they took).
  const legal = legalAmountsOfComposed(doc.currency, doc.composed);
  return aboveAllocationThreshold({ currency: legal.currency, occurredOn: doc.documentDate, netMinor: legal.netMinor, vatMinor: legal.vatMinor });
}

/** MUT-572: does this document need an allocation number? A 305/320 to a customer with a VAT number, at or over the threshold. */
export function needsAllocation(doc: { docType: IssuedDocType; currency: string; documentDate: string; composed: ComposedDocument; customerTaxId: string | null }): boolean {
  // MUT-1866: only an Israeli tax number (nine digits) claims the VAT back; a client abroad's free-text number never does.
  if (!doc.customerTaxId || !/^\d{9}$/.test(doc.customerTaxId)) return false;
  return allocationAmountsQualify(doc);
}

/** Our id for one issue request, the same on every retry of it (the Idempotency-Key), so the Tax Authority answers it once. */
export function allocationInvoiceId(organizationId: string, requestKey: string): string {
  return createHash('sha256').update(`${organizationId}:${requestKey}`).digest('hex').slice(0, 40);
}

const shekels = (minor: bigint) => Number(minor) / 100;

export function approvalRequest(input: {
  invoiceId: string;
  docType: 'TAX_INVOICE' | 'TAX_INVOICE_RECEIPT';
  number: number;
  vatNumber: string;
  customerTaxId: string;
  customerName: string;
  documentDate: string;
  issuedOn: string;
  composed: ComposedDocument;
  accountingSoftwareNumber: number;
  userName: string;
  /** MUT-667: the document's currency; a foreign one is sent in shekels at its frozen rate (the API has no currency field). */
  currency?: string;
  /** MUT-1866: a client abroad (ISO 3166-1 alpha-2), sent as customer_country_code. */
  customerCountryCode?: string;
}): ApprovalRequest {
  const c = input.composed;
  const fx = c.fx ?? null;
  const currency = input.currency ?? 'ILS';
  const inShekels = (minor: bigint) => (fx ? convertMinor(minor, fx.rate, currency, fx.baseCurrency) : minor);
  const legal = legalAmountsOfComposed(currency, c);
  const items: ApprovalItem[] = c.lines.map((l, i) => ({
    index: l.index,
    category: l.kind === 'GOODS' ? 1 : 2,
    description: l.description,
    quantity: Number(l.quantityMilli) / 1000,
    pricePerUnit: shekels(inShekels(l.unitPriceMinor)),
    discount: shekels(inShekels(l.discountMinor)),
    totalAmount: shekels(fx ? fx.lines[i]!.netBaseMinor : l.netMinor),
    vatRate: l.vatRateBasisPoints / 100,
    vatAmount: shekels(fx ? fx.lines[i]!.vatBaseMinor : l.vatMinor),
  }));
  return {
    invoiceId: input.invoiceId,
    invoiceType: input.docType === 'TAX_INVOICE' ? 305 : 320,
    vatNumber: Number(input.vatNumber),
    invoiceReferenceNumber: String(input.number),
    customerVatNumber: Number(input.customerTaxId),
    customerName: input.customerName,
    invoiceDate: input.documentDate,
    invoiceIssuanceDate: input.issuedOn,
    accountingSoftwareNumber: input.accountingSoftwareNumber,
    userName: input.userName,
    amountBeforeDiscount: shekels(legal.subtotalMinor),
    discount: shekels(legal.discountMinor),
    paymentAmount: shekels(legal.netMinor),
    vatAmount: shekels(legal.vatMinor),
    paymentAmountIncludingVat: shekels(legal.grossMinor),
    ...(input.customerCountryCode ? { customerCountryCode: input.customerCountryCode } : {}),
    items,
  };
}

/**
 * The `allocate` hook the issue runs once its number is known: a token, then the Approval call, then the outcome the
 * store turns into a refusal or the number on the document (the last nine digits, as printed and as MUT-574 reads).
 */
export function allocator(deps: TaxAuthorityDeps, organizationId: string, now: Date, build: (number: number) => ApprovalRequest): (number: number) => Promise<AllocationOutcome> {
  return async (number) => {
    const token = await accessTokenFor(deps, organizationId, now);
    if (!token) return { kind: 'not_connected' };
    let answer: Awaited<ReturnType<TaxAuthorityClient['approve']>>;
    try {
      answer = await deps.client.approve(token, build(number));
    } catch {
      return { kind: 'unavailable' };
    }
    switch (answer.kind) {
      case 'approved':
        return { kind: 'allocated', number: answer.confirmationNumber.slice(-ALLOCATION_NUMBER_DIGITS), source: 'API' };
      case 'held':
        return { kind: 'held', message: answer.message };
      case 'refused':
        return { kind: 'refused', errors: answer.errors };
      case 'unauthorized':
        return { kind: 'not_connected' };
      case 'unavailable':
        return { kind: 'unavailable' };
    }
  };
}

/**
 * MUT-711 (ADR-273): where a business requests an allocation number by hand when MTB3A can't. The Tax Authority's own
 * site until the exact page is confirmed; TAX_AUTHORITY_MANUAL_ALLOCATION_URL overrides it.
 */
export const DEFAULT_MANUAL_ALLOCATION_URL = 'https://www.gov.il/he/departments/israel_tax_authority/govil-landing-page';

/**
 * MUT-711: the `allocate` hook for a number requested by hand. The document number it was requested for is only what
 * the preview showed (never reserved, so the numbering has no gaps): the issue goes ahead only if that is still the
 * number this document takes, under the counter's lock; otherwise nothing is written and the person asks again.
 */
export function manualAllocator(allocationNumber: string, forNumber: number): (number: number) => Promise<AllocationOutcome> {
  return async (number) => (number === forNumber ? { kind: 'allocated', number: allocationNumber, source: 'MANUAL' } : { kind: 'number_moved', requestedFor: forNumber, next: number });
}
