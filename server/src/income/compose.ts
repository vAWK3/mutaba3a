import { actsThroughMalafat } from '../auth/delegation.js';
import { assertIsoDate, assertNotAbsurdDate, assertNotTooOld, todayFor, validationError, type DateBound } from '../agreements/compose.js';
import type { SessionAuth } from '../auth/middleware.js';
import type { ProfileWriter } from '../auth/writability.js';
import { compareIsoDates, dueDateFor, type IsoDate } from '../dates.js';
import { mayRecordMoney, moneyRulesOf } from '../auth/money-roles.js';
import { ownsProfile } from '../personal-profile.js';
import type { LedgerStore, MembershipRole, Organization, PaymentRecord, ReceivableRecord } from '../repositories/ports.js';
import { roundHalfUpDiv, type VatTreatment } from '../vat.js';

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
 * MUT-2028 (epic MUT-2025, ADR-621): what the Owed capture knows about the profile's VAT. `vatRateBasisPoints` is the
 * profile's standard rate on the posting date (its jurisdiction pack); null when the profile charges no VAT (a personal
 * profile, an exempt dealer, a business with no dealer type yet).
 */
export interface OwedVatContext {
  vatRateBasisPoints: number | null;
  /** The person's choice; absent = not asked (an older client), which keeps today's behaviour. */
  pricesIncludeVat?: boolean;
}

const BP = 10_000n;

/**
 * A captured "Owed" is OUT_OF_SCOPE at a zero rate, net = gross = the typed amount (brief §4.1), unless the person
 * chose VAT included or Plus VAT on a profile that charges VAT (MUT-2028). Then it is STANDARD_RATED at the profile's
 * rate: included → gross = typed, net and VAT split out with the issuing rounding (`toNet`, issuing/compose.ts), so the
 * tax invoice issued from it lands on the same agorot; plus → net = typed, VAT = net × rate (half up), gross = net + VAT.
 * Old clients send nothing and get today's answer.
 */
export function owedVatFields(amountMinor: bigint, ctx: OwedVatContext = { vatRateBasisPoints: null }): OwedVatFields & { pricesIncludeVat: boolean | null } {
  const rate = ctx.vatRateBasisPoints;
  if (ctx.pricesIncludeVat === undefined || rate === null || rate <= 0) {
    return { vatTreatment: 'OUT_OF_SCOPE', vatRateBasisPoints: 0, netMinor: amountMinor, vatMinor: 0n, grossMinor: amountMinor, pricesIncludeVat: null };
  }
  const r = BigInt(rate);
  if (ctx.pricesIncludeVat) {
    const netMinor = roundHalfUpDiv(amountMinor * BP, BP + r);
    return { vatTreatment: 'STANDARD_RATED', vatRateBasisPoints: rate, netMinor, vatMinor: amountMinor - netMinor, grossMinor: amountMinor, pricesIncludeVat: true };
  }
  const vatMinor = roundHalfUpDiv(amountMinor * r, BP);
  return { vatTreatment: 'STANDARD_RATED', vatRateBasisPoints: rate, netMinor: amountMinor, vatMinor, grossMinor: amountMinor + vatMinor, pricesIncludeVat: false };
}

/**
 * MUT-2028 (ADR-621): the one line a document issued from an Owed carries for `amountMinor` of it (its gross less
 * credits). An Owed typed Plus VAT sends its net share with VAT on top, so the document's gross equals the Owed's (the
 * $4,250 + VAT case); every other Owed sends the amount VAT included, as before (an Owed typed VAT included was split
 * with the same rounding, so its document lands on the same net and VAT). A partly credited Owed sends its net pro rata.
 */
export function owedIssueLine(owed: { vatTreatment: VatTreatment; pricesIncludeVat?: boolean | null; netMinor: bigint; grossMinor: bigint }, amountMinor: bigint): { unitPriceMinor: bigint; pricesIncludeVat: boolean } {
  if (owed.vatTreatment !== 'STANDARD_RATED' || owed.pricesIncludeVat !== false || owed.grossMinor <= 0n) return { unitPriceMinor: amountMinor, pricesIncludeVat: true };
  if (amountMinor === owed.grossMinor) return { unitPriceMinor: owed.netMinor, pricesIncludeVat: false };
  return { unitPriceMinor: roundHalfUpDiv(owed.netMinor * amountMinor, owed.grossMinor), pricesIncludeVat: false };
}

/**
 * MUT-2028 (Basel, 2026-12-15): the VAT choice the Owed capture opens on. Null = don't ask (the profile charges no VAT:
 * personal, an exempt dealer, no dealer type). Else the profile's own setting, which starts as Before VAT (false) and
 * which an owner of a licensed dealer or a company changes in the profile's settings.
 */
export function owedVatDefaultOf(chargesVat: boolean, profileSetting: boolean): boolean | null {
  return chargesVat ? profileSetting : null;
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

/** What the money rules read from the request: who owns the firm's money, and whether it is connected to Malafat. */
export type FirmMoney = Pick<SessionAuth, 'writerOfRecord' | 'malafatConnected' | 'money'>;

/** MUT-2787: on a firm connected to Malafat the person's role decides who corrects money, whichever app made the record and whoever owns the money. */
export function roleDecidesMoney(auth: FirmMoney): boolean {
  return auth.writerOfRecord === 'MALAFAT' || auth.malafatConnected === true;
}

/** MUT-1894: a connected firm whose money MTB3A owns (the switch is on): its people also work Malafat's own charges here. */
export function mtb3aOwnsFirmMoney(auth: FirmMoney): boolean {
  return auth.malafatConnected === true && auth.writerOfRecord === null;
}

/**
 * MUT-2786, MUT-2787: a charge a person may work on (pay, credit, write off): one a person recorded, and Malafat's
 * installments and retainer charges on a firm whose money MTB3A owns. Everywhere else, a disconnected firm included,
 * those stay out of a person's reach. The agreement behind them is never changed by it.
 */
export function isWorkableCharge(auth: FirmMoney, charge: Pick<ReceivableRecord, 'origin'>): boolean {
  return charge.origin === 'ADJUSTMENT' || (mtb3aOwnsFirmMoney(auth) && (charge.origin === 'INSTALLMENT' || charge.origin === 'RETAINER_CHARGE'));
}

/** MUT-2684: while Malafat owns the firm's money, a Partner working in Malafat credits the charges Malafat posted, as its key did. */
export function isMalafatsOwnCredit(auth: Pick<SessionAuth, 'writerOfRecord' | 'via'>, charge: Pick<ReceivableRecord, 'origin'>): boolean {
  return auth.writerOfRecord === 'MALAFAT' && actsThroughMalafat(auth.via, true) && (charge.origin === 'INSTALLMENT' || charge.origin === 'RETAINER_CHARGE');
}

/** MUT-2786: whether the person applies money received to charges here: by role once MTB3A owns the firm's money, never while Malafat does, else the profile's owner. */
export function mayRecordReceived(auth: Pick<SessionAuth, 'organization' | 'user' | 'membershipRole'> & FirmMoney): boolean {
  if (auth.writerOfRecord === 'MALAFAT') return false;
  return mayCorrectMoney(auth.organization, auth.user.id, auth.membershipRole, auth, 'received');
}

/**
 * MUT-712 (ADR-367): whether a person may correct (re-date, credit, reverse) a money record of `kind`. On a Malafat firm
 * the role decides, whichever app made the record (Partner Owed and Received, Bookkeeper Received); anywhere else it is
 * the owner rule of MUT-453 as before. MUT-2787: a connected firm keeps the role rule once MTB3A owns its money.
 */
export function mayCorrectMoney(organization: Pick<Organization, 'ownerUserId' | 'personalOwnerUserId' | 'profileType' | 'memberSyncAt'>, userId: string, role: MembershipRole | null, firm: FirmMoney, kind: IncomeKind): boolean {
  // MUT-2856: somebody who manages the firm's money corrects owed amounts as a Partner does.
  if (roleDecidesMoney(firm)) return mayRecordMoney(firm.money?.moneyRole ?? role, kind);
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
