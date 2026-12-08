import { assertIsoDate, assertNotAbsurdDate, assertNotTooOld, todayFor, validationError, type DateBound } from '../agreements/compose.js';
import type { ProfileWriter } from '../auth/writability.js';
import { compareIsoDates, dueDateFor, type IsoDate } from '../dates.js';
import { mayRecordMoney, moneyRulesOf } from '../auth/money-roles.js';
import { ownsProfile } from '../personal-profile.js';
import type { LedgerStore, MembershipRole, Organization, PaymentRecord } from '../repositories/ports.js';
import type { VatTreatment } from '../vat.js';

/**
 * Income capture rules shared by routes/income.ts and routes/receivables.ts's
 * settle route (MUT-65 brief §4). Pure except for the lookups that check a
 * link belongs to the profile — mirrors expenses/compose.ts's shape.
 */

export type IncomeKind = 'received' | 'owed';

export interface IncomeLinks {
  customerId: string | null;
  projectId: string | null;
}

/** Which client a capture may name: any (or none), or only one Malafat knows. */
export type CaptureCustomerRule = 'optional' | 'linked-required' | 'linked-or-none';

/** What a person may capture on a profile — published per profile by GET /v1/me, enforced by POST /v1/income. */
export interface IncomeCaptureRules {
  received: boolean;
  owed: boolean;
  /** For Received; Owed always needs a client wherever it is allowed. */
  customer: CaptureCustomerRule;
  /** MUT-712: Owed must name a matter (a Malafat firm); the client then comes from the matter. */
  owedNeedsMatter: boolean;
}

/**
 * MUT-61, MUT-712 (ADR-367). On a Malafat firm what a person may capture is their role's (`moneyRulesOf`): Received
 * for a Partner or Bookkeeper, Owed for a Partner, and only against a matter. Received may name no client (it is
 * saved unsorted and linked later); a client it names must be one Malafat has linked. A personal profile keeps
 * MUT-65's rules. The one source for the route and /v1/me, so the app never has to hardcode either.
 */
export function incomeCaptureRulesFor(writer: ProfileWriter, role: MembershipRole | null = null): IncomeCaptureRules {
  if (writer !== 'MALAFAT') return { received: true, owed: true, customer: 'optional', owedNeedsMatter: false };
  const money = moneyRulesOf(role);
  return { received: money.received, owed: money.owed, customer: 'linked-or-none', owedNeedsMatter: true };
}

/**
 * A client and matter link inside the profile (expenses/compose.ts's
 * resolveLinks rule verbatim: a project alone brings its customer; both must
 * agree; archived ones may be linked), plus: Owed requires a customer,
 * explicit or resolved from a project (MUT-65), and under `linked-required`
 * (MUT-61) Received does too — one Malafat has an ExternalReference for, so
 * Malafat can find and allocate the payment — in the matter's currency, when a
 * matter is named (`currency` is only checked under `linked-required`).
 * MUT-1456 (ADR-475): an Owed needs a project with a customer.
 */
export async function resolveIncomeLinks(store: LedgerStore, organizationId: string, kind: IncomeKind, requested: IncomeLinks, currency: string, rules: IncomeCaptureRules): Promise<IncomeLinks> {
  const resolved = await resolveLinks(store, organizationId, requested);
  // MUT-1456 (ADR-475): an Owed sits only on a project with its own customer; a Received may sit on one with none.
  if (kind === 'owed' && resolved.projectId) {
    const project = await store.projects.getById(organizationId, resolved.projectId);
    if (project && project.customerId === null) throw validationError('PROJECT_CUSTOMER_MISMATCH', 'An Owed needs a project with a customer', { field: 'projectId' });
  }
  if (kind === 'owed' && rules.owedNeedsMatter && !resolved.projectId) {
    throw validationError('PROJECT_REQUIRED_FOR_OWED', 'Owed requires a matter', { field: 'projectId' });
  }
  if (kind === 'owed' && !resolved.customerId) {
    throw validationError('CUSTOMER_REQUIRED_FOR_OWED', 'Owed requires a client', { field: 'customerId' });
  }
  if (kind === 'received' && rules.customer === 'linked-required' && !resolved.customerId) throw validationError('CUSTOMER_REQUIRED', 'A client is required on this profile', { field: 'customerId' });
  if (((kind === 'received' && rules.customer !== 'optional') || (kind === 'owed' && rules.owedNeedsMatter)) && resolved.customerId) {
    const references = await store.externalReferences.findByEntities(organizationId, 'CUSTOMER', [resolved.customerId]);
    if (!references.some((r) => r.provider === 'MALAFAT')) throw validationError('CUSTOMER_NOT_LINKED', 'This client is not linked to Malafat', { field: 'customerId' });
    // Malafat allocates only within a payment's currency, and a matter's receivables are in its currency: a capture in
    // another currency could never be allocated to them. (A client-only capture is not checked — a client has no one
    // currency — and a matter's currency can still change until it has an agreement; both accepted in the review.)
    // MUT-1456 (ADR-475 decision 4): kept, as it only ever applied here; a person's own projects never had it.
    const project = resolved.projectId ? await store.projects.getById(organizationId, resolved.projectId) : null;
    if (project && project.currency !== null && project.currency !== currency) throw validationError('CURRENCY_MISMATCH', `This matter is in ${project.currency}`, { field: 'currency', projectCurrency: project.currency });
  }
  return resolved;
}

async function resolveLinks(store: LedgerStore, organizationId: string, requested: IncomeLinks): Promise<IncomeLinks> {
  if (requested.projectId) {
    const project = await store.projects.getById(organizationId, requested.projectId);
    if (!project) throw validationError('PROJECT_NOT_FOUND', 'No such project in this profile', { field: 'projectId' });
    // MUT-1456 (ADR-475): a project with no customer keeps the capture's own customer, if it names one.
    if (project.customerId === null) {
      if (!requested.customerId) return { customerId: null, projectId: project.id };
      const customer = await store.customers.getById(organizationId, requested.customerId);
      if (!customer) throw validationError('CUSTOMER_NOT_FOUND', 'No such client in this profile', { field: 'customerId' });
      return { customerId: customer.id, projectId: project.id };
    }
    if (requested.customerId && requested.customerId !== project.customerId) {
      throw validationError('PROJECT_CUSTOMER_MISMATCH', 'The project belongs to another client', { field: 'customerId' });
    }
    return { customerId: project.customerId, projectId: project.id };
  }
  if (requested.customerId) {
    const customer = await store.customers.getById(organizationId, requested.customerId);
    if (!customer) throw validationError('CUSTOMER_NOT_FOUND', 'No such client in this profile', { field: 'customerId' });
    return { customerId: customer.id, projectId: null };
  }
  return { customerId: null, projectId: null };
}

/** Owed's due date: the explicit one, or EOM_15 of occurredOn (ticket owner's resolved decision) — the existing dueDateFor helper, not a reimplementation. */
export function dueDateForOwed(occurredOn: IsoDate, explicit: IsoDate | undefined): IsoDate {
  return explicit ?? dueDateFor(occurredOn, 'EOM_15');
}

/**
 * MUT-392 (D3): the due date an Owed gets when it is re-dated. MUT-223 keeps the stored one, unless the new date has
 * passed it (only possible since an Owed may move forward): then the default for the new date, so an entry is never
 * due before its own date. `undefined` = keep it.
 */
export function dueDateAfterRedate(dueDate: IsoDate, occurredOn: IsoDate): IsoDate | undefined {
  return compareIsoDates(dueDate, occurredOn) < 0 ? dueDateForOwed(occurredOn, undefined) : undefined;
}

/**
 * MUT-392 review: an explicit Owed due date on create or file-as-income. Never before the entry's own date (an entry
 * hidden until its day must not read overdue on it, the rule D3 keeps for re-dates) and not more than ten years
 * ahead. Absent → EOM_15 of occurredOn.
 */
export function owedDueDate(raw: string | undefined, occurredOn: IsoDate, today: IsoDate): IsoDate {
  if (!raw) return dueDateForOwed(occurredOn, undefined);
  const dueDate = assertIsoDate(raw, 'dueDate');
  if (compareIsoDates(dueDate, occurredOn) < 0) throw validationError('DATE_INVALID', 'dueDate may not be before occurredOn', { field: 'dueDate' });
  assertNotAbsurdDate(dueDate, today, 'dueDate');
  return dueDate;
}

export interface OwedVatFields {
  vatTreatment: VatTreatment;
  vatRateBasisPoints: number;
  netMinor: bigint;
  vatMinor: bigint;
  grossMinor: bigint;
}

/**
 * A captured "Owed" is always OUT_OF_SCOPE VAT at a zero rate (deliberate
 * simplification, brief §4.1) — regardless of any VatRate configured on the
 * organization. A future, VAT-aware capture is an explicit follow-up, not
 * this ticket; this function exists so that never happens by accident.
 */
export function owedVatFields(amountMinor: bigint): OwedVatFields {
  return { vatTreatment: 'OUT_OF_SCOPE', vatRateBasisPoints: 0, netMinor: amountMinor, vatMinor: 0n, grossMinor: amountMinor };
}

/**
 * ADR-038's rule — a payment date is never later than today; backdating is
 * accepted — ported to the server (MUT-65 addendum to ADR-038; see
 * DECISIONS.md). Since MUT-392 (ADR-169) it binds money that has moved
 * (Received, settle, conversions); an Owed may be dated ahead, see
 * `incomeMoneyDate`. Distinct from `assertNotAbsurdDate` (agreements/compose.ts),
 * which only rejects a date more than ten years ahead: `POST /v1/payments`'s
 * `receivedOn` applies that ten-year ceiling and MUT-227's floor, but no
 * same-day cutoff, so this is a stricter check for the income-like dates
 * (`occurredOn`, settle's `paidAt`), not a verbatim reuse of an existing one.
 */
export function assertNotFuture(date: IsoDate, today: IsoDate, field: string): void {
  if (compareIsoDates(date, today) > 0) throw validationError('DATE_INVALID', `${field} cannot be later than today`, { field, bound: 'future' satisfies DateBound });
}

/**
 * MUT-227: a money date that has already happened — a valid date, not later than today, not more than ten years
 * back. One call for every income-like date (create, settle, re-date, conversions, filing) so the three checks
 * cannot drift apart again.
 */
export function pastMoneyDate(raw: string, today: IsoDate, field: string): IsoDate {
  const date = assertIsoDate(raw, field);
  assertNotFuture(date, today, field);
  assertNotTooOld(date, today, field);
  return date;
}

/**
 * MUT-392 (ADR-169): an income date by kind. Received money has moved, so it keeps `pastMoneyDate`; an Owed is work
 * you may log before it is dated, so it may be up to ten years ahead (the ceiling payments and agreements already
 * use) and not more than ten years back.
 */
export function incomeMoneyDate(raw: string, kind: IncomeKind, today: IsoDate, field: string): IsoDate {
  if (kind === 'received') return pastMoneyDate(raw, today, field);
  const date = assertIsoDate(raw, field);
  assertNotAbsurdDate(date, today, field);
  assertNotTooOld(date, today, field);
  return date;
}

/**
 * MUT-223: a date may be changed only on a profile the person owns (personal or self-service, MUT-182, or co-owned,
 * MUT-373). A Malafat-fed or firm profile is never theirs: Malafat owns allocations there, and a moved date would
 * change its books.
 */
export function isOwnProfile(organization: Pick<Organization, 'ownerUserId' | 'personalOwnerUserId' | 'profileType' | 'memberSyncAt'>, userId: string, role: MembershipRole | null): boolean {
  return ownsProfile(organization, userId, role);
}

/**
 * MUT-712 (ADR-367): whether a person may correct (re-date, credit, reverse) a money record of `kind`. On a Malafat firm
 * the role decides, whichever app made the record (Partner Owed and Received, Bookkeeper Received); anywhere else it is
 * the owner rule of MUT-453 as before.
 */
export function mayCorrectMoney(organization: Pick<Organization, 'ownerUserId' | 'personalOwnerUserId' | 'profileType' | 'memberSyncAt'>, userId: string, role: MembershipRole | null, writer: ProfileWriter, kind: IncomeKind): boolean {
  if (writer === 'MALAFAT') return mayRecordMoney(role, kind);
  return isOwnProfile(organization, userId, role);
}

/** MUT-223: a payment a person may re-date — their own capture (settle's included), still POSTED. */
export function isOwnCapture(payment: Pick<PaymentRecord, 'origin' | 'createdByUserId' | 'status'>, userId: string): boolean {
  return payment.origin === 'CAPTURE' && payment.createdByUserId === userId && payment.status === 'POSTED';
}

/** MUT-223: the new date of a re-date — the same rules as create for that kind (MUT-227's floor, MUT-392's Owed ceiling), in the organization's timezone. */
export function redateTo(raw: string, kind: IncomeKind, organization: Organization, now: Date, field: string): IsoDate {
  return incomeMoneyDate(raw, kind, todayFor(organization, now), field);
}
