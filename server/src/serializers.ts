import type { MattersView } from './matters/view.js';
import { isWalkInSalesCustomer } from './customers/walk-in.js';
import type { RankedVendorSuggestion } from './vendors/suggest.js';
import { outstandingMinorOf } from './money/outstanding.js';
import { percentText } from './issuing/withholding.js';
import { isForeignCustomer } from './issuing/export.js';
import { billTermDaysOf } from './bills/term-days.js';
import { approvalRequired } from './expenses/approval.js';
import { maskApiKey } from './auth/api-key.js';
import { addressOf } from './organization-address.js';
import { sessionAccessFor, WRITABILITY_MATRIX, type Access, type ProfileWriter } from './auth/writability.js';
import { firmRoleOf } from './auth/firm-roles.js';
import type { MoneyStanding } from './auth/money-rights.js';
import { teamFeaturesOn } from './firm.js';
import { incomeCaptureRulesFor } from './income/compose.js';
import { profileOwnersOf } from './co-owners.js';
import { ownerCapOf, ownerInvitesOf } from './co-owner-invites.js';
import { canCoOwn, isBusinessProfile, ownsProfile, profileOwnerOf, profileTypeOf } from './personal-profile.js';
import type { IsoDate } from './dates.js';
import { changeMinorOf } from './issuing/payment-lines.js';
import { formatMoney, SUPPORTED_CURRENCIES, type Currency } from './money.js';
import { windowEnd } from './expenses/groups.js';
import { resolveGroupAndIcon } from './expenses/category-groups.js';
import { presetNamesOf } from './expenses/presets.js';
import { itemStatus, type ItemStatus } from './agreements/status.js';
import { countsOn } from './summaries/compute.js';
import type { RetainerTerms } from './retainers/terms.js';
import type { MadeIn, StoredCaptureSource } from './schemas.js';
import { DELEGATED_CAPTURE_SOURCE } from './auth/delegation.js';
import { allocationStateOf, incomeStatusOf } from './payments/allocation-state.js';
import { countryRules, coreVersionOf, type CountryRules } from './jurisdictions/index.js';
import { documentNumberLabel } from './issuing/labels.js';
import type { PaymentRequestFacts } from './issuing/payment-request.js';
import type { QuoteFacts } from './issuing/quote.js';
import type { DocumentState } from './issuing/settlement.js';
import type { DocumentFlow } from './issuing/document-flow-load.js';
import type { FlowStep } from './issuing/document-flow.js';
import type { Delivery } from './issuing/delivery.js';
import type { DocumentEvent } from './issuing/document-events.js';
import { copyKindOf } from './issuing/copies.js';
import type { CreditReasonCode } from './payments/credit.js';
import { billOutstanding, billPaymentState, daysOverdue } from './bills/state.js';
import type { PayablesCurrency } from './bills/aging.js';
import { scanReporting } from './attachments/scan/flag.js';
import { isAccentKey } from './issuing/types.js';
import type { BusinessNames,
  QuoteConversionView,
  FromQuoteView,
  PaymentAccountRecord,
  PaymentAccountSummary,
  OwnerInviteRecord,
  IssuedDocumentCancellationRecord,
  IssuedDocumentLineRecord,
  IssuedDocumentRecord,
  IssuedPaymentLine,
  IssuerDetailsRecord,
  BillingAccountRecord,
  EntitlementGrantRecord,
  ConversionRecord,
  ExpenseCurrencyTotal,
  ExpenseGroupOverrideRecord,
  ExpenseGroupRecord,
  EntryRow,
  ExpenseCategoryRecord,
  UserLocale,
  ExpenseReceiptRecord,
  ExpenseRecord,
  InboxEntryRecord,
  FeeProposalRecord,
  AttachmentRecord,
  AgreementRecord,
  AllocationRecord,
  ApiKeyRecord,
  CreditRecord,
  IdempotencyRecord,
  PaymentOrigin,
  PaymentRecord,
  ReceivableOrigin,
  AuditEventRecord,
  CustomerRecord,
  ExternalReferenceRecord,
  InstallmentRecord,
  IntegrationRecord,
  MembershipRecord,
  Organization,
  ProfileOwnerEntry,
  ProjectRecord,
  ReceiptLibraryItem,
  ReceiptReadStatus,
  ReceivableRecord,
  RetainerChargeRecord,
  SupplementRecord,
  UserRecord,
  VatRateRecord,
  VendorRecord,
  BillAllocationRecord,
  SupplierCreditOnTarget,
  SupplierCreditView,
  BillPaymentRecord,
  BillPaymentView,
  BillRecord,
} from './repositories/ports.js';

const iso = (d: Date | null): string | null => (d ? d.toISOString() : null);

export function serializeOrganization(o: Organization) {
  return {
    id: o.id,
    name: o.name,
    slug: o.slug,
    defaultCurrency: o.defaultCurrency as Currency,
    timezone: o.timezone,
    personalOwnerUserId: o.personalOwnerUserId,
    ownerUserId: o.ownerUserId,
    profileType: o.profileType,
    createdAt: o.createdAt.toISOString(),
  };
}

/** MUT-300: the operator's view of an organization. MUT-960 retired its firm switch (ADR-512), so it is the plain one. */
export function serializeAdminOrganization(o: Organization) {
  return { ...serializeOrganization(o), firmOwnerUserId: o.firmOwnerUserId ?? null };
}

/**
 * One hosted profile as GET /v1/me lists it, and as POST and PATCH
 * /v1/profiles return it (MUT-182, eng review D1: one builder, so the three
 * can never drift). `writerOfRecord` is MALAFAT when a CONNECTED Malafat
 * integration feeds the organization; an owned profile never has one. `hasLogo` says whether its issuer logo is set.
 */
export function hostedProfileFor(
  organization: Organization,
  writerOfRecord: ProfileWriter,
  userId: string,
  membership: Pick<MembershipRecord, 'role'> | null,
  /** MUT-373: `memberships.listOwnersOf` for this profile (or more); read for owned profiles only. */
  ownerEntries: readonly ProfileOwnerEntry[],
  /** MUT-646: the profile has a current issuer logo (`issuing.logoOrganizationIds`, batched by the caller). */
  hasLogo: boolean,
  /** MUT-1098: `ownerInvites.listFor` for this profile (or more), read for owned profiles only; null while OWNER_INVITES is off. */
  invites: { rows: readonly OwnerInviteRecord[]; at: Date } | null = null,
  /** MUT-704: the caller's own plan cap on owners (`ownerCapForPlan`); null = the legacy cap. Used for profiles the caller created. */
  planOwnerCap: number | null = null,
  /** MUT-2856: what the caller's money right makes of their role (`moneyStandingOf`); null = the role alone. */
  money: MoneyStanding | null = null,
  /** MUT-2861: `businessBrand.names` for this profile. */
  names: BusinessNames | undefined = undefined,
) {
  const owned = ownsProfile(organization, userId, membership?.role ?? null);
  // MUT-305 (R1): the role that applies here (firm features on, or members synced by Malafat), else null.
  const role = firmRoleOf(organization, money?.role ?? membership?.role ?? null);
  const moneyRole = money?.moneyRole ?? membership?.role ?? null;
  const sees = (access: Access): Access => (money?.readOnly && access === 'read-write' ? 'read' : access);
  const owners = owned ? profileOwnersOf(organization, ownerEntries.filter((e) => e.organizationId === organization.id), userId) : null;
  return {
    id: organization.id,
    name: organization.name,
    ...(names ? { names } : {}),
    source: 'hosted' as const,
    defaultCurrency: organization.defaultCurrency as Currency,
    currencies: (organization.currencies ?? []) as Currency[],
    timezone: organization.timezone,
    writerOfRecord,
    // MUT-65: per-organization, not a constant — three rows' access depend on whether a Malafat writer of record feeds this profile (not on isPersonalDefault).
    // MUT-305 (ADR-099 D1): and on the caller's firm role, through the same derivation requireScope and the store guard use.
    // MUT-712: money on a Malafat firm follows the membership role.
    // MUT-1448 (ADR-480): bills are on business profiles only, so a Personal profile publishes `bills: none` (its routes answer 409 NOT_A_BUSINESS).
    access: Object.fromEntries(WRITABILITY_MATRIX.map((row) => [row.domain, row.domain === 'bills' && !isBusinessProfile(organization) ? 'none' : sees(sessionAccessFor(row.domain, writerOfRecord, role, moneyRole))])),
    // MUT-61: the same rules POST /v1/income enforces, so the app reads them instead of inferring them.
    // MUT-305: a role without capture (a firm SUBMITTER) records no income, so the app offers none.
    income: incomeRulesFor(writerOfRecord, role, moneyRole, money?.readOnly),
    // MUT-120: explicit, from the row already loaded; another user's personal profile is never this user's default.
    isPersonalDefault: organization.personalOwnerUserId === userId,
    // MUT-182: the caller's own (theirs to rename and retype), its type, and the If-Match for doing so.
    // ownsProfile / profileTypeOf: an unstamped MUT-120 profile the old revision wrote is still the caller's, PERSONAL (qa-reconcile D1).
    owned,
    owners,
    // MUT-2651: nobody created this firm, so closing the owner's account passes it on or leaves it, never deletes it.
    ...(owned && profileOwnerOf(organization) === null && organization.firmOwnerUserId ? { keptOnAccountClose: true as const } : {}),
    // MUT-1098 (ux A1): every owner sees the invites (the main owner acts on them); null off a profile you own, on one
    // that can't be co-owned, and while OWNER_INVITES is off (clients hide Invite then).
    ownerInvites: owned && invites && canCoOwn(organization) ? ownerInvitesOf(organization.id, invites.rows, invites.at) : null,
    // MUT-704: the creator's plan decides how many owners their business may have; a profile someone else created keeps the legacy value (only its creator invites).
    ownerLimit: ownerCapOf(organization, profileOwnerOf(organization) === userId ? planOwnerCap : null),
    type: profileTypeOf(organization),
    version: organization.version,
    // MUT-960 (ADR-512, contract step 1): the firm flag is retired; `firm` is still sent for older phone builds, as
    // `team` (the owner's `team_access`, Malafat's roster, or an operator firm). Step 2 removes it.
    firm: teamFeaturesOn(organization),
    team: teamFeaturesOn(organization),
    // MUT-960: the books-grade fields follow the profile's type, as `expenseContextOf` does on the server.
    business: isBusinessProfile(organization),
    managedInMalafat: organization.memberSyncAt !== null,
    moneyInMtb3a: organization.memberSyncAt !== null && organization.moneyOwnerMtb3aAt !== null,
    // MUT-2612: set by the caller, which has the Malafat connection at hand (matters/view.ts).
    matters: null as MattersView | null,
    // MUT-305 (R1): wherever roles apply, a Malafat-synced firm included (MUT-300 published it on firms only).
    role,
    // MUT-307: whether a submitter's expense waits for approval here.
    requireApproval: approvalRequired(organization),
    // MUT-312: months up to and including this one are closed (the portal marks them and names a refusal's month).
    closedThroughMonth: organization.closedThroughMonth ?? null,
    // MUT-960: the firm request is retired; both stay null until contract step 2 removes them.
    firmRequestedAt: null,
    firmRequestedBy: null,
    // MUT-788: when the profile was created (the portal's Get-started card runs 14 days from it), and the business address.
    createdAt: organization.createdAt.toISOString(),
    address: addressOf(organization),
    hasLogo,
    // MUT-1296 (ADR-457): one fact for every member and accountant view; only ever true on a BUSINESS profile.
    issuesInvoicesElsewhere: profileTypeOf(organization) === 'BUSINESS' && organization.issuesInvoicesElsewhere === true,
    // MUT-1468: the default "due in" days of a new bill.
    billTermDays: billTermDaysOf(organization),
  };
}

export function serializeApiKey(k: ApiKeyRecord) {
  return {
    id: k.id,
    name: k.name,
    environment: k.environment,
    masked: maskApiKey(k.environment, k.prefix, k.keyHash),
    scopes: k.scopes,
    createdAt: k.createdAt.toISOString(),
    lastUsedAt: iso(k.lastUsedAt),
    expiresAt: iso(k.expiresAt),
    revokedAt: iso(k.revokedAt),
  };
}

/** MUT-1750: the operator's view of a key, with its partner app. */
export function serializeAdminApiKey(k: ApiKeyRecord) {
  return { ...serializeApiKey(k), provider: k.provider };
}

export function serializeIntegration(i: IntegrationRecord) {
  return {
    id: i.id,
    provider: i.provider,
    externalTenantId: i.externalTenantId,
    displayName: i.displayName,
    status: i.status,
    connectedAt: i.connectedAt.toISOString(),
    disconnectedAt: iso(i.disconnectedAt),
  };
}

/** Never includes the password hash. */
export function serializeUser(u: UserRecord) {
  return {
    id: u.id,
    email: u.email,
    displayName: u.displayName,
    locale: u.locale,
    status: u.status,
    passwordChangedAt: u.passwordChangedAt.toISOString(),
    lastSignInAt: iso(u.lastSignInAt),
    createdAt: u.createdAt.toISOString(),
  };
}

export function serializeMembership(m: MembershipRecord) {
  return { organizationId: m.organizationId, role: m.role, createdAt: m.createdAt.toISOString() };
}

export function serializeAuditEvent(e: AuditEventRecord) {
  return {
    id: e.id,
    actorType: e.actorType,
    actorId: e.actorId,
    action: e.action,
    entityType: e.entityType,
    entityId: e.entityId,
    // Widened at the wire: the schema's z.unknown() record, compared with the recursive JsonValue, exhausts the route type checker.
    ...(e.metadata ? { metadata: e.metadata as Record<string, unknown> } : {}),
    requestId: e.requestId,
    createdAt: e.createdAt.toISOString(),
  };
}

function serializeReference(r: ExternalReferenceRecord | null | undefined) {
  return r ? { provider: r.provider, externalId: r.externalId } : null;
}

export function serializeCustomer(c: CustomerRecord, reference?: ExternalReferenceRecord | null) {
  return {
    id: c.id,
    name: c.name,
    email: c.email,
    phone: c.phone,
    notes: c.notes,
    vatTreatment: c.vatTreatment,
    taxId: c.taxId,
    // MUT-1899 (ADR-662 d6): derived, never blocking: the client has no tax ID yet.
    noTaxId: !c.taxId,
    address: c.address,
    country: c.country ?? null,
    taxIdScheme: isForeignCustomer(c) ? ('FOREIGN' as const) : ('IL_TAX_ID' as const),
    documentsPreference: c.documentsPreference,
    kind: c.kind,
    contactName: c.contactName,
    status: c.status,
    archivedAt: iso(c.archivedAt),
    externalReference: serializeReference(reference),
    version: c.version,
    createdAt: c.createdAt.toISOString(),
    updatedAt: c.updatedAt.toISOString(),
  };
}

export function serializeProject(p: ProjectRecord, reference?: ExternalReferenceRecord | null) {
  return {
    id: p.id,
    customerId: p.customerId,
    name: p.name,
    currency: p.currency as Currency | null,
    vatTreatment: p.vatTreatment,
    status: p.status,
    archivedAt: iso(p.archivedAt),
    startOn: p.startOn,
    endOn: p.endOn,
    notes: p.notes,
    isMatter: p.isMatter,
    externalReference: serializeReference(reference),
    version: p.version,
    createdAt: p.createdAt.toISOString(),
    updatedAt: p.updatedAt.toISOString(),
  };
}

// ---- Milestone 3 ----------------------------------------------------------

const amt = (minor: bigint, currency: string) => formatMoney({ minor, currency: currency as Currency });

export function serializeVatRate(r: VatRateRecord) {
  return { id: r.id, rateBasisPoints: r.rateBasisPoints, effectiveFrom: r.effectiveFrom, createdAt: r.createdAt.toISOString() };
}

export function serializeAgreement(a: AgreementRecord) {
  return {
    id: a.id,
    projectId: a.projectId,
    customerId: a.customerId,
    type: a.type,
    status: a.status,
    currency: a.currency as Currency,
    pricingBasis: a.pricingBasis,
    vatTreatment: a.vatTreatment,
    vatRateBasisPoints: a.vatRateBasisPoints,
    amount: amt(a.amountMinor, a.currency),
    net: amt(a.netMinor, a.currency),
    vat: amt(a.vatMinor, a.currency),
    gross: amt(a.grossMinor, a.currency),
    agreementDate: a.agreementDate,
    description: a.description,
    paymentTerms: a.paymentTerms,
    retainer:
      a.type === 'RECURRING' && a.startMonth && a.billingDay
        ? { startMonth: a.startMonth, billingDay: a.billingDay, endMonth: a.endMonth, cancelEffectiveMonth: a.cancelEffectiveMonth, cancelEffectiveDate: a.cancelEffectiveDate, finalMonth: a.finalMonth }
        : null,
    contingency:
      a.type === 'CONTINGENCY' && a.commissionRateBasisPoints !== null && a.upfrontTreatment !== null
        ? {
            commissionRateBasisPoints: a.commissionRateBasisPoints,
            upfrontTreatment: a.upfrontTreatment,
            outcome: a.outcome ?? ('AWAITING' as const),
            outcomeDate: a.outcomeDate,
            awarded: a.awardedAmountMinor === null ? null : amt(a.awardedAmountMinor, a.currency),
            note: a.outcomeNote,
            outcomeRecordedAt: iso(a.outcomeRecordedAt),
          }
        : null,
    cancelledAt: iso(a.cancelledAt),
    version: a.version,
    createdAt: a.createdAt.toISOString(),
    updatedAt: a.updatedAt.toISOString(),
  };
}

export interface InstallmentView {
  installment: InstallmentRecord;
  currency: string;
  /** Due date (posted) or the date it would get if posted today. */
  dueDate: IsoDate;
  dueDateOverride: IsoDate | null;
  status: ItemStatus;
}

export function serializeInstallment(v: InstallmentView) {
  const i = v.installment;
  return {
    id: i.id,
    position: i.position,
    label: i.label,
    amount: amt(i.amountMinor, v.currency),
    net: amt(i.netMinor, v.currency),
    vat: amt(i.vatMinor, v.currency),
    gross: amt(i.grossMinor, v.currency),
    vatTreatment: i.vatTreatment,
    rateBasisPoints: i.rateBasisPoints,
    trigger: { type: i.triggerType, ...(i.triggerDate ? { date: i.triggerDate } : {}) },
    paymentTerms: i.paymentTerms,
    dueDate: v.dueDate,
    dueDateOverride: v.dueDateOverride,
    status: v.status,
    postedAt: iso(i.postedAt),
    receivableId: i.receivableId,
    isCommission: i.isCommission,
    version: i.version,
  };
}

export function serializeSupplement(s: SupplementRecord, currency: string) {
  return {
    id: s.id,
    amount: amt(s.amountMinor, currency),
    description: s.description,
    effectiveDate: s.effectiveDate,
    distribution: s.distribution,
    resultingAmount: amt(s.resultingAmountMinor, currency),
    reasonCode: s.reasonCode as CreditReasonCode | null,
    appliedGross: s.appliedGrossMinor === null ? null : amt(s.appliedGrossMinor, currency),
    credited: amt(s.creditedMinor, currency),
    createdAt: s.createdAt.toISOString(),
  };
}

/**
 * MUT-409: an open Owed dated ahead with no money on it isn't owed yet, so it reads PENDING by the summaries' own rule
 * (`countsOn`): the list and the totals agree. A closed one (written off) keeps its closed status.
 */
export function receivableStatus(r: ReceivableRecord, today: IsoDate): ItemStatus {
  return itemStatus({ voided: false, posted: r.status !== 'OPEN' || countsOn(r, today), dueDate: r.dueDate, grossMinor: r.grossMinor, paidMinor: r.paidMinor, creditedMinor: r.creditedMinor, writtenOffMinor: r.writtenOffMinor ?? 0n, today });
}

/** MUT-964: where a record was made, from what each record already keeps: Malafat posts installments and retainer charges, records payments through its key, and acts as the person under capture source 'malafat'. */
export function madeInOf(record: { kind: 'receivable'; origin: ReceivableOrigin } | { kind: 'payment'; origin: PaymentOrigin; captureSource: string | null } | { kind: 'expense'; captureSource: string | null }): MadeIn {
  switch (record.kind) {
    case 'receivable':
      return record.origin === 'INSTALLMENT' || record.origin === 'RETAINER_CHARGE' ? 'MALAFAT' : 'MTB3A';
    case 'payment':
      return record.origin === 'INTEGRATION' || record.captureSource === DELEGATED_CAPTURE_SOURCE ? 'MALAFAT' : 'MTB3A';
    case 'expense':
      return record.captureSource === DELEGATED_CAPTURE_SOURCE ? 'MALAFAT' : 'MTB3A';
  }
}

export function serializeReceivable(r: ReceivableRecord, today: IsoDate) {
  return {
    id: r.id,
    customerId: r.customerId,
    ...(isWalkInSalesCustomer(r.organizationId, r.customerId) ? { walkIn: true } : {}),
    projectId: r.projectId,
    agreementId: r.agreementId,
    origin: r.origin,
    madeIn: madeInOf({ kind: 'receivable', origin: r.origin }),
    originId: r.originId,
    currency: r.currency as Currency,
    net: amt(r.netMinor, r.currency),
    vat: amt(r.vatMinor, r.currency),
    gross: amt(r.grossMinor, r.currency),
    paid: amt(r.paidMinor, r.currency),
    credited: amt(r.creditedMinor, r.currency),
    outstanding: amt(outstandingMinor(r), r.currency),
    writtenOff: writtenOffOf(r),
    vatTreatment: r.vatTreatment,
    vatRateBasisPoints: r.vatRateBasisPoints,
    notForInvoice: r.notForInvoice,
    dueDate: r.dueDate,
    postingDate: r.postingDate,
    postedAt: r.postedAt.toISOString(),
    status: receivableStatus(r, today),
    title: r.title,
    capturedByUserId: r.origin === 'ADJUSTMENT' ? r.createdByUserId : null,
    number: r.number,
    bouncedChequeId: r.bouncedChequeId ?? null,
    // MUT-2028: how an Owed recorded with a VAT choice was typed; null on every other row.
    pricesIncludeVat: r.pricesIncludeVat ?? null,
    version: r.version,
  };
}

export function serializeCharge(c: RetainerChargeRecord, receivable: ReceivableRecord | null, currency: string, today: IsoDate) {
  return {
    id: c.id,
    version: c.version,
    serviceMonth: c.serviceMonth,
    chargeDate: c.chargeDate,
    amount: amt(c.amountMinor, currency),
    net: amt(c.netMinor, currency),
    vat: amt(c.vatMinor, currency),
    gross: amt(c.grossMinor, currency),
    vatTreatment: c.vatTreatment,
    rateBasisPoints: c.rateBasisPoints,
    receivableId: c.receivableId,
    status: receivable ? receivableStatus(receivable, today) : ('DUE' as ItemStatus),
    dueDate: receivable?.dueDate ?? c.chargeDate,
    postedAt: c.postedAt.toISOString(),
  };
}

// ---- Milestone 4 ------------------------------------------------------------

/** What is still owed on a receivable; what statuses and allocations are checked against. */
export function outstandingMinor(r: Pick<ReceivableRecord, 'grossMinor' | 'paidMinor' | 'creditedMinor' | 'writtenOffMinor'>): bigint {
  return outstandingMinorOf(r);
}

/** MUT-1662: the write-off a receivable carries, or null. */
export function writtenOffOf(r: Pick<ReceivableRecord, 'currency' | 'writtenOffMinor' | 'writtenOffOn' | 'writeOffReason'>) {
  if (!r.writtenOffMinor || r.writtenOffMinor <= 0n) return null;
  return { amount: amt(r.writtenOffMinor, r.currency), date: r.writtenOffOn ?? null, reason: r.writeOffReason ?? null };
}

export function serializeAllocation(a: AllocationRecord, receivable: ReceivableRecord | null, currency: string, today: IsoDate) {
  return {
    id: a.id,
    receivableId: a.receivableId,
    projectId: receivable?.projectId ?? '',
    origin: receivable?.origin ?? ('INSTALLMENT' as const),
    amount: amt(a.amountMinor, currency),
    receivableOutstanding: receivable ? amt(outstandingMinor(receivable), currency) : amt(0n, currency),
    receivableStatus: receivable ? receivableStatus(receivable, today) : ('DUE' as ItemStatus),
    createdAt: a.createdAt.toISOString(),
  };
}

/** MUT-61: the person behind a captured payment, as Malafat shows them. */
export interface CapturedBy {
  userId: string;
  displayName: string;
}

export type PaymentOriginWire = 'capture' | 'integration' | 'issued_document';

/** A payment's origin on the wire. MUT-568: a document's Received is 'issued_document' (no edit, undo or reversal). */
export function paymentOriginWire(origin: PaymentOrigin): PaymentOriginWire {
  return origin === 'CAPTURE' ? 'capture' : origin === 'ISSUED_DOCUMENT' ? 'issued_document' : 'integration';
}

export function serializePayment(p: PaymentRecord, allocations: Array<ReturnType<typeof serializeAllocation>>, replacedByPaymentId: string | null, capturedBy: CapturedBy | null, refundedMinor = 0n, hasDocument?: boolean, accounts?: ReadonlyMap<string, PaymentAccountSummary>) {
  return {
    id: p.id,
    number: p.number,
    customerId: p.customerId,
    ...(isWalkInSalesCustomer(p.organizationId, p.customerId) ? { walkIn: true } : {}),
    projectId: p.projectId,
    origin: paymentOriginWire(p.origin),
    madeIn: madeInOf({ kind: 'payment', origin: p.origin, captureSource: p.captureSource ?? null }),
    captureSource: p.captureSource as StoredCaptureSource | null,
    capturedBy,
    currency: p.currency as Currency,
    amount: amt(p.amountMinor, p.currency),
    // MUT-1322 (ADR-705): the part withheld at source; money in = amount − withheld.
    withheld: amt(p.withheldMinor ?? 0n, p.currency),
    withholdingPercent: percentText(p.withholdingRateBp),
    allocated: amt(p.allocatedMinor, p.currency),
    // MUT-643: refunded money counts in allocated (it is used); this says how much of it went back to the client.
    refunded: amt(refundedMinor, p.currency),
    unallocated: amt(p.status === 'REVERSED' ? 0n : p.amountMinor - p.allocatedMinor, p.currency),
    allocationState: allocationStateOf(p),
    receivedOn: p.receivedOn,
    method: p.method,
    // MUT-1472: the bank account it went into; the summary only where the route loaded the profile's accounts.
    paymentAccountId: p.paymentAccountId ?? null,
    ...(accounts ? { paymentAccount: namedAccount(p.paymentAccountId, accounts) } : {}),
    reference: p.reference,
    receiptNumber: p.receiptNumber,
    notForInvoice: p.notForInvoice,
    // MUT-412: only the payments reads know it (one lookup each); an embedded payment leaves it out.
    ...(hasDocument === undefined ? {} : { hasDocument }),
    notes: p.notes,
    status: p.status,
    reversedAt: iso(p.reversedAt),
    reversalReason: p.reversalReason,
    reversalReasonCode: p.reversalReasonCode as CreditReasonCode | null,
    replacesPaymentId: p.replacesPaymentId,
    replacedByPaymentId,
    allocations,
    version: p.version,
    createdAt: p.createdAt.toISOString(),
    updatedAt: p.updatedAt.toISOString(),
  };
}

export function serializeCredit(c: CreditRecord, currency: string) {
  return { id: c.id, receivableId: c.receivableId, amount: amt(c.amountMinor, currency), net: amt(c.netMinor, currency), vat: amt(c.vatMinor, currency), reason: c.reason, reasonCode: c.reasonCode as CreditReasonCode | null, effectiveDate: c.effectiveDate, createdAt: c.createdAt.toISOString() };
}

/** MUT-201: `key` is the caller's own key; a session's claim is stored under a hashed one (`sessionClaimKey`). */
export function serializeOperation(r: Omit<IdempotencyRecord, 'organizationId'>, key: string = r.key) {
  return {
    key,
    operation: r.operation,
    status: r.status === 'COMPLETED' ? ('COMPLETED' as const) : ('PENDING' as const),
    responseStatus: r.responseStatus,
    response: r.responseBody ?? null,
    createdAt: r.createdAt.toISOString(),
    completedAt: iso(r.completedAt),
  };
}

// ---- Milestone 5 ------------------------------------------------------------

/** A retainer's terms as in force from a month (version 1 = the agreement's own terms). */
export function serializeRetainerTerms(t: RetainerTerms, currency: string) {
  return {
    version: t.version,
    effectiveMonth: t.effectiveMonth,
    monthlyAmount: amt(t.monthlyAmountMinor, currency),
    net: amt(t.netMinor, currency),
    vat: amt(t.vatMinor, currency),
    gross: amt(t.grossMinor, currency),
    pricingBasis: t.pricingBasis,
    vatTreatment: t.vatTreatment,
    rateBasisPoints: t.rateBasisPoints,
    billingDay: t.billingDay,
    paymentTerms: t.paymentTerms,
    endMonth: t.endMonth,
    reason: t.reason,
  };
}

// ---- Milestone 6 ------------------------------------------------------------

export function serializeAttachment(a: AttachmentRecord) {
  return {
    id: a.id,
    kind: a.kind,
    filename: a.filename,
    mimeType: a.mimeType as 'application/pdf' | 'image/jpeg' | 'image/png',
    sizeBytes: a.sizeBytes,
    status: a.status,
    customerId: a.customerId,
    projectId: a.projectId,
    paymentId: a.paymentId,
    invoiceNumber: a.invoiceNumber,
    invoiceDate: a.invoiceDate,
    uploadedByKeyId: a.uploadedByKeyId,
    createdAt: a.createdAt.toISOString(),
    completedAt: iso(a.completedAt),
    ...(a.scanStatus && scanReporting() ? { scanStatus: a.scanStatus } : {}),
  };
}

/** MUT-107: null for a FIXED proposal; the proposed terms for a contingency one. */
function proposalContingency(p: FeeProposalRecord) {
  return p.commissionRateBasisPoints === null ? null : { commissionRateBasisPoints: p.commissionRateBasisPoints, upfrontTreatment: p.upfrontTreatment! };
}

/** M7: minor units → canonical decimals in the proposal's currency. */
export function serializeFeeProposal(p: FeeProposalRecord) {
  return {
    id: p.id,
    projectId: p.projectId,
    customerId: p.customerId,
    currency: p.currency as Currency,
    status: p.status,
    pricingBasis: p.pricingBasis,
    proposedAmount: amt(p.proposedAmountMinor, p.currency),
    proposedOn: p.proposedOn,
    note: p.note,
    clientApprovedOn: p.clientApprovedOn,
    clientApprovalNote: p.clientApprovalNote,
    agreedAmount: p.agreedAmountMinor === null ? null : amt(p.agreedAmountMinor, p.currency),
    withdrawnAt: iso(p.withdrawnAt),
    withdrawnReason: p.withdrawnReason,
    agreementId: p.agreementId,
    contingency: proposalContingency(p),
    agreementType: p.agreementType,
    // MUT-479 (R3): stored as written, never re-parsed; typed as the wire's tolerant StoredAgreementDraft.
    draft: p.draft as { schemaVersion: number; kind: 'FIXED' | 'CONTINGENCY' | 'RETAINER'; [key: string]: unknown } | null,
    version: p.version,
    createdAt: p.createdAt.toISOString(),
    updatedAt: p.updatedAt.toISOString(),
  };
}

export function serializeFeeProposalSummary(p: FeeProposalRecord | null) {
  if (!p) return null;
  return { id: p.id, status: p.status, pricingBasis: p.pricingBasis, proposedAmount: amt(p.proposedAmountMinor, p.currency), agreedAmount: p.agreedAmountMinor === null ? null : amt(p.agreedAmountMinor, p.currency), proposedOn: p.proposedOn, agreementId: p.agreementId, contingency: proposalContingency(p), agreementType: p.agreementType };
}

/** MUT-161: both legs formatted in their own currency — never converted. */
export function serializeConversion(c: ConversionRecord) {
  return {
    id: c.id,
    occurredOn: c.occurredOn,
    amount: formatMoney({ minor: c.amountMinor, currency: c.currency as Currency }),
    currency: c.currency as Currency,
    toAmount: formatMoney({ minor: c.toAmountMinor, currency: c.toCurrency as Currency }),
    toCurrency: c.toCurrency as Currency,
    notes: c.notes,
    createdByUserId: c.createdByUserId,
    version: c.version,
    createdAt: c.createdAt.toISOString(),
    updatedAt: c.updatedAt.toISOString(),
  };
}

/** MUT-267: a group with its members' totals per currency (never summed across currencies) and its window end. */
export function serializeExpenseGroup(g: ExpenseGroupRecord, totals: readonly ExpenseCurrencyTotal[]) {
  return {
    id: g.id,
    name: g.name,
    startOn: g.startOn,
    endOn: g.endOn,
    windowEnd: windowEnd(g),
    notes: g.notes,
    currencies: totals.map((x) => ({ currency: x.currency as Currency, total: formatMoney({ minor: x.totalMinor, currency: x.currency as Currency }), count: x.count })),
    memberCount: totals.reduce((n, x) => n + x.count, 0),
    createdByUserId: g.createdByUserId,
    version: g.version,
    createdAt: g.createdAt.toISOString(),
    updatedAt: g.updatedAt.toISOString(),
  };
}

export function serializeExpenseGroupOverride(m: ExpenseGroupOverrideRecord) {
  return { groupId: m.groupId, expenseId: m.expenseId, mode: m.mode, updatedAt: m.updatedAt.toISOString() };
}

/** MUT-254: a typeahead hit; the registration key is an index column and never leaves the server. */
/** MUT-303 (R10): `withVat` false off firm profiles, which never see VAT. */
/** MUT-1029: plus the suggested category and the usual amount (null in a currency the API no longer offers). */
export function serializeVendorSuggestion(s: RankedVendorSuggestion, withVat = true) {
  const usual = s.usualAmount && (SUPPORTED_CURRENCIES as readonly string[]).includes(s.usualAmount.currency) ? s.usualAmount : null;
  return {
    id: s.vendor.id,
    name: s.vendor.canonicalName,
    matchedName: s.matchedName,
    exact: s.exact,
    registrationNo: s.vendor.registrationNo,
    phone: s.vendor.phone,
    email: s.vendor.email,
    lastCategoryId: s.vendor.lastCategoryId,
    ...vendorDefaults(s.vendor, withVat),
    suggestedCategoryId: s.suggestedCategoryId,
    usualAmount: usual ? { amount: amt(usual.amountMinor, usual.currency), amountMinor: usual.amountMinor.toString(), currency: usual.currency as Currency } : null,
  };
}

/** MUT-303: a vendor's currency and VAT as a client may prefill them; a currency the API no longer offers reads null. */
export function vendorDefaults(v: VendorRecord, withVat: boolean) {
  const lastCurrency = (SUPPORTED_CURRENCIES as readonly string[]).includes(v.lastCurrency ?? '') ? (v.lastCurrency as Currency) : null;
  const lastVat = withVat && v.lastVatTreatment && v.lastVatRateBasisPoints !== null ? { treatment: v.lastVatTreatment, rateBasisPoints: v.lastVatRateBasisPoints } : null;
  return { lastCurrency, lastVat };
}

/** MUT-557 (A1): what an expense's flags need of its profile. Required, so a caller that forgets it fails to compile. */
export interface ExpenseContext {
  /**
   * MUT-960 (ADR-512): a business profile (`isBusinessProfile`): the books-grade fields (VAT, the allocation number)
   * are theirs. Named `firm` from when the firm flag decided it.
   */
  firm: boolean;
  /** MUT-911 (ADR-785): the profile's rules, for the allocation-number flag. Read only where `firm` is true. */
  rules: Pick<CountryRules, 'expense'>;
  /** MUT-1472: the profile's payment accounts (archived too); when present, each expense carries its account's summary. */
  accounts?: ReadonlyMap<string, PaymentAccountSummary>;
}

export function expenseContextOf(organization: Pick<Organization, 'personalOwnerUserId' | 'profileType'>, rules: ExpenseContext['rules']): ExpenseContext {
  return { firm: isBusinessProfile(organization), rules };
}

/** MUT-42: the original amount, formatted in its own currency — never converted. */
export function serializeExpense(e: ExpenseRecord, context: ExpenseContext) {
  return {
    id: e.id,
    occurredOn: e.occurredOn,
    occurredTime: e.occurredTime ?? null,
    amount: formatMoney({ minor: e.amountMinor, currency: e.currency as Currency }),
    currency: e.currency as Currency,
    title: e.title,
    vendor: e.vendor,
    vendorId: e.vendorId,
    categoryId: e.categoryId,
    customerId: e.customerId,
    projectId: e.projectId,
    notes: e.notes,
    createdByUserId: e.createdByUserId,
    madeIn: madeInOf({ kind: 'expense', captureSource: e.captureSource ?? null }),
    captureSource: (e.captureSource ?? null) as StoredCaptureSource | null,
    vat: serializeExpenseVat(e),
    allocationNumber: e.allocationNumber ?? null,
    allocationNumberMissing: context.rules.expense.allocationNumberRequired({ ...e, firm: context.firm }) && !e.allocationNumber,
    // MUT-574 phase 2 (ADR-629): the last check; a device's records never carry one.
    allocationCheck: storedAllocationCheck(e),
    // MUT-307: a device's record (and every row from before approval) is APPROVED.
    approval: e.approval ?? 'APPROVED',
    rejectionReason: e.rejectionReason ?? null,
    decidedAt: iso(e.decidedAt ?? null),
    // MUT-308 (D7): "From bill …"; a device's records never carry the link (B308-16).
    postedBy: e.billPaymentId && e.billId ? { billId: e.billId, billPaymentId: e.billPaymentId } : null,
    // MUT-1468: null = not answered; a bill posting carries its payment's method (bills/posting.ts).
    paidWith: e.paidWith ?? null,
    // MUT-1472: the card or bank account that paid; the summary only where the route loaded the profile's accounts.
    paymentAccountId: e.paymentAccountId ?? null,
    ...(context.accounts ? { paymentAccount: namedAccount(e.paymentAccountId, context.accounts) } : {}),
    version: e.version,
    createdAt: e.createdAt.toISOString(),
    updatedAt: e.updatedAt.toISOString(),
  };
}

type CheckStatus = 'checked' | 'mismatch' | 'couldnt_check';
type CheckReason = 'unknown' | 'unavailable' | 'reconnect' | 'needs_supplier';
type CheckField = 'issuer' | 'amount' | 'vat' | 'date';

/** MUT-574 phase 2 (ADR-629): the stored columns as the API's `allocationCheck`; null when never checked. */
function storedAllocationCheck(e: ExpenseRecord) {
  if (!e.allocationCheckStatus || !e.allocationCheckedAt) return null;
  return {
    status: e.allocationCheckStatus as CheckStatus,
    reason: (e.allocationCheckReason ?? null) as CheckReason | null,
    fields: (e.allocationCheckFields ?? []) as CheckField[],
    checkedAt: e.allocationCheckedAt.toISOString(),
  };
}

/** MUT-302 (ADR-231): net, VAT and gross in the expense's own currency; null = no VAT recorded. */
function serializeExpenseVat(e: ExpenseRecord) {
  if (e.vatTreatment == null || e.netMinor == null || e.vatMinor == null) return null;
  const currency = e.currency as Currency;
  return {
    treatment: e.vatTreatment,
    rateBasisPoints: e.vatRateBasisPoints ?? 0,
    net: formatMoney({ minor: e.netMinor, currency }),
    vat: formatMoney({ minor: e.vatMinor, currency }),
    gross: formatMoney({ minor: e.amountMinor, currency }),
  };
}

/** MUT-258: a library row, with its FILED expense's summary. */
export function serializeReceiptLibraryItem(r: ReceiptLibraryItem) {
  const { expense, invoiceOn, ...receipt } = r;
  return {
    ...serializeExpenseReceipt(receipt),
    expense: expense
      ? { vendor: expense.vendor, title: expense.title, amount: formatMoney({ minor: expense.amountMinor, currency: expense.currency as Currency }), currency: expense.currency as Currency, occurredOn: expense.occurredOn, categoryId: expense.categoryId }
      : null,
    invoiceOn,
    hasThumbnail: r.thumbnailStatus === 'READY',
  };
}

export function serializeExpenseReceipt(r: ExpenseReceiptRecord) {
  return {
    id: r.id,
    expenseId: r.expenseId,
    billId: r.billId ?? null,
    filename: r.filename,
    mimeType: r.mimeType as 'application/pdf' | 'image/jpeg' | 'image/png',
    sizeBytes: r.sizeBytes,
    status: r.status,
    ...(r.scanStatus && scanReporting() ? { scanStatus: r.scanStatus } : {}),
    filingStatus: r.filingStatus,
    ...(r.filingStatus === 'TO_REVIEW' && r.unknownAt ? { unassigned: true as const } : {}),
    receivedOn: r.receivedOn,
    suggested: r.suggested,
    approved: r.approved,
    approvedAt: iso(r.approvedAt),
    version: r.version,
    uploadedByUserId: r.uploadedByUserId,
    createdAt: r.createdAt.toISOString(),
    completedAt: iso(r.completedAt),
    uploadBatchId: r.uploadBatchId ?? null,
    source: r.source === 'EMAIL' ? ('email' as const) : r.source === 'PHONE' ? ('phone' as const) : ('upload' as const),
    aiSkipped: r.aiReadStatus === 'SKIPPED' && r.aiReadFailReason === 'cap' ? ('limit' as const) : null,
    reading: readingOf(r.readStatus, r.aiReadStatus),
    documentKind: r.documentKind ?? null,
    documentKindSource: r.documentKindSource ?? null,
    draft: r.draft ?? null,
  };
}

/**
 * MUT-441: the wire's `reading`: the states a client acts on; NONE, SKIPPED and a local-mode record (no state) are null.
 * MUT-1009: `pending` while the AI fallback reads it too, so a client keeps polling until its fields are in.
 */
function readingOf(status: ReceiptReadStatus | undefined, aiStatus: ReceiptReadStatus | undefined): 'pending' | 'done' | 'failed' | null {
  if (status === 'PENDING' || aiStatus === 'PENDING') return 'pending';
  if (status === 'DONE') return 'done';
  if (status === 'FAILED') return 'failed';
  return null;
}

/** MUT-464: `c` as `displayCategoryNames` gives it — the name in the viewer's language, and the preset entry it is. */
/** MUT-2136: `lang` names the category's group (`resolveGroupAndIcon`). */
export function serializeExpenseCategory(c: ExpenseCategoryRecord & { presetKey: string | null }, lang: UserLocale, expenseCount?: number) {
  const { group, icon } = resolveGroupAndIcon(c, lang);
  const otherNames = presetNamesOf(c.name).filter((n) => n !== c.name);
  return { ...(expenseCount === undefined ? {} : { expenseCount }), id: c.id, name: c.name, presetKey: c.presetKey, otherNames, color: c.color, archived: c.archivedAt !== null, group, icon, version: c.version, createdAt: c.createdAt.toISOString(), updatedAt: c.updatedAt.toISOString() };
}

// ---- MUT-1472 (ADR-482): payment accounts ----------------------------------------

/**
 * MUT-1606 (ADR-488 d4/d7): what a reader sees of an account's transfer details. `none` while BUSINESS_DETAILS is off
 * (ADR-482's shape exactly); `summary` (accountants, firm submitters) adds the bank's name and the print mark; `full`
 * (owners, co-owners, bookkeepers) adds the branch, the number, the holder and the IBAN.
 */
export type PaymentAccountView = 'none' | 'summary' | 'full';

export function serializePaymentAccount(a: PaymentAccountRecord, view: PaymentAccountView = 'none') {
  return {
    id: a.id,
    kind: a.kind,
    label: a.label,
    tail: a.tail,
    bankCode: a.bankCode,
    currency: a.currency as Currency | null,
    isDefault: a.isDefault,
    archived: a.archivedAt !== null,
    version: a.version,
    createdAt: a.createdAt.toISOString(),
    updatedAt: a.updatedAt.toISOString(),
    ...(a.kind === 'CARD' ? { issuer: a.issuer ?? null } : {}),
    statementDay: a.statementDay ?? null,
    ...(view === 'none' ? {} : { bankName: a.bankName, onDocuments: a.onDocuments }),
    ...(view === 'full' ? { branchCode: a.branchCode, accountNumber: a.accountNumber, holderName: a.holderName, iban: a.iban } : {}),
  };
}

/** MUT-1606 (ADR-488 d6): customers pay by transfer: true, false, or null (not asked yet; always null off a BUSINESS profile). */
export function customersPayByTransferOf(organization: Pick<Organization, 'customersPayByTransfer' | 'profileType' | 'personalOwnerUserId'>): boolean | null {
  return profileTypeOf(organization) === 'BUSINESS' ? (organization.customersPayByTransfer ?? null) : null;
}

/** What a row that names an account shows of it. */
export function paymentAccountSummaryOf(a: Pick<PaymentAccountRecord, 'id' | 'kind' | 'tail' | 'label'>): PaymentAccountSummary {
  return { id: a.id, kind: a.kind, tail: a.tail, label: a.label };
}

/** The account a row names, from the profile's accounts (archived too); null when it names none. */
export function namedAccount(id: string | null | undefined, accounts: ReadonlyMap<string, PaymentAccountSummary> | undefined): PaymentAccountSummary | null {
  if (!id) return null;
  return accounts?.get(id) ?? null;
}

// ---- MUT-65: personal profile income capture --------------------------------

/** POST /v1/income's response envelope: one shape for Received (a Payment) or Owed (a Receivable). */
export function serializeIncomeEntry(entry: { kind: 'received'; payment: PaymentRecord } | { kind: 'owed'; receivable: ReceivableRecord }) {
  if (entry.kind === 'received') {
    const p = entry.payment;
    return {
      id: p.id,
      kind: 'received' as const,
      amount: amt(p.amountMinor, p.currency),
      currency: p.currency as Currency,
      occurredOn: p.receivedOn,
      customerId: p.customerId,
      projectId: p.projectId,
      title: null,
      notes: p.notes,
      dueDate: null,
      // MUT-270 (D5): read from the record. A fresh capture is unallocated; the entries feed also shows payments
      // Malafat has since allocated or reversed.
      status: incomeStatusOf(p),
      version: p.version,
      // MUT-453: why it was reversed (a person's or Malafat's reason), so a history can say so; null while POSTED.
      reversalReason: p.reversalReason,
      reversalReasonCode: p.reversalReasonCode as CreditReasonCode | null,
      credited: null,
      // MUT-1472: the bank account it went into.
      paymentAccountId: p.paymentAccountId ?? null,
    };
  }
  const r = entry.receivable;
  return {
    id: r.id,
    kind: 'owed' as const,
    amount: amt(r.grossMinor, r.currency),
    currency: r.currency as Currency,
    occurredOn: r.postingDate,
    customerId: r.customerId,
    projectId: r.projectId,
    title: r.title,
    notes: null,
    dueDate: r.dueDate,
    status: r.status === 'SETTLED' ? ('settled' as const) : ('open' as const),
    version: r.version,
    reversalReason: null,
    reversalReasonCode: null,
    // MUT-453: what was credited off it (reduced or cancelled); fully credited with nothing paid reads "Cancelled".
    credited: amt(r.creditedMinor, r.currency),
    // MUT-2028: an Owed with a VAT split says how it was typed and its split; absent on every other Owed.
    ...owedVatField(r),
  };
}

/** MUT-2028: `vat` on an Owed captured VAT included or Plus VAT (STANDARD_RATED); absent otherwise, so older answers are unchanged. */
export function owedVatField(r: ReceivableRecord): { vat: { pricesIncludeVat: boolean; rateBasisPoints: number; net: string; vat: string; gross: string } } | Record<string, never> {
  if (r.origin !== 'ADJUSTMENT' || r.vatTreatment !== 'STANDARD_RATED' || r.pricesIncludeVat == null) return {};
  return { vat: { pricesIncludeVat: r.pricesIncludeVat, rateBasisPoints: r.vatRateBasisPoints, net: amt(r.netMinor, r.currency), vat: amt(r.vatMinor, r.currency), gross: amt(r.grossMinor, r.currency) } };
}

// ---- MUT-270: the entries feed ----------------------------------------------

/** A new PaymentOrigin fails to compile here until the feed says what it is. */
const FEED_PAYMENT_ORIGIN: Record<PaymentOrigin, PaymentOriginWire> = { CAPTURE: 'capture', INTEGRATION: 'integration', ISSUED_DOCUMENT: 'issued_document' };

/** MUT-270: the one Owed a settle paid; null for a lump sum (MUT-85: `settlesOwedIds` lists them) or none. */
function onlyOwed(ids: readonly string[] | undefined): string | null {
  return ids?.length === 1 ? ids[0]! : null;
}

/** One feed item: the existing Expense / IncomeResponse / Conversion shape inside a small envelope. */
export interface EntryContext {
  /** READY receipts per expense id. */
  receiptCounts: ReadonlyMap<string, number>;
  /** The Owed a settle or lump-sum payment paid, per payment id (`entries.settledOwedIds`). */
  settledOwed: ReadonlyMap<string, readonly string[]>;
  /** MUT-557 (A1): each expense row's profile, for its flags; the feed mixes profiles. */
  expenseContexts: ReadonlyMap<string, ExpenseContext>;
}

/** A profile the feed did not resolve flags nothing (it never happens: the route resolves every expense's profile). */
const UNRESOLVED_CONTEXT: ExpenseContext = { firm: false, rules: countryRules(null) };

export function serializeEntry(row: EntryRow, context: EntryContext) {
  const envelope = { profileId: row.record.organizationId, createdAt: row.record.createdAt.toISOString() };
  switch (row.kind) {
    case 'expense':
      return { kind: 'expense' as const, ...envelope, createdByUserId: row.record.createdByUserId, expense: { ...serializeExpense(row.record, context.expenseContexts.get(row.record.organizationId) ?? UNRESOLVED_CONTEXT), receiptCount: context.receiptCounts.get(row.record.id) ?? 0 } };
    case 'payment':
      return {
        kind: 'received' as const,
        ...envelope,
        createdByUserId: row.record.createdByUserId,
        origin: FEED_PAYMENT_ORIGIN[row.record.origin],
        settlesOwedId: onlyOwed(context.settledOwed.get(row.record.id)),
        settlesOwedIds: [...(context.settledOwed.get(row.record.id) ?? [])],
        replacesPaymentId: row.record.replacesPaymentId,
        income: serializeIncomeEntry({ kind: 'received', payment: row.record }),
      };
    case 'receivable':
      return { kind: 'owed' as const, ...envelope, createdByUserId: row.record.createdByUserId, income: serializeIncomeEntry({ kind: 'owed', receivable: row.record }) };
    case 'conversion':
      return { kind: 'conversion' as const, ...envelope, createdByUserId: row.record.createdByUserId, conversion: serializeConversion(row.record) };
  }
}

// ---- MUT-66: the unsorted inbox ---------------------------------------------

export function serializeInboxEntry(e: InboxEntryRecord) {
  return {
    id: e.id,
    kind: e.kind.toLowerCase() as 'income' | 'expense',
    amount: amt(e.amountMinor, e.currency),
    currency: e.currency as Currency,
    occurredOn: e.occurredOn,
    note: e.note,
    captureSource: e.captureSource as StoredCaptureSource | null,
    version: e.version,
    createdAt: e.createdAt.toISOString(),
    updatedAt: e.updatedAt.toISOString(),
  };
}

/** MUT-358: an operator grant on the admin API. */
export function serializeGrant(g: EntitlementGrantRecord) {
  return {
    id: g.id,
    userId: g.userId,
    organizationId: g.organizationId,
    tier: g.tier,
    reason: g.reason,
    expiresAt: g.expiresAt?.toISOString() ?? null,
    grantedBy: g.grantedBy,
    createdAt: g.createdAt.toISOString(),
    revokedAt: g.revokedAt?.toISOString() ?? null,
    cohort: g.cohort,
    referredByUserId: g.referredByUserId,
    givenByUserId: g.givenByUserId,
    documentsPerMonth: g.documentsPerMonth,
  };
}

/** MUT-358: a Stripe customer on the admin API. */
export function serializeBillingAccount(a: BillingAccountRecord) {
  return {
    id: a.id,
    userId: a.userId,
    stripeCustomerId: a.stripeCustomerId,
    country: a.country,
    currency: a.currency,
    createdAt: a.createdAt.toISOString(),
    updatedAt: a.updatedAt.toISOString(),
  };
}

// ---- MUT-568 (ADR-260): the issuing core ----------------------------------------------------------------------------

/** A quantity in thousandths as the shortest decimal ("40", "1.5"). */
export function formatQuantity(milli: bigint): string {
  const whole = milli / 1000n;
  const fraction = (milli % 1000n).toString().padStart(3, '0').replace(/0+$/, '');
  return fraction ? `${whole}.${fraction}` : `${whole}`;
}

export function serializeComposedTotals(d: { currency: string; subtotalMinor: bigint; discountMinor: bigint; netMinor: bigint; vatRateBasisPoints: number; vatMinor: bigint; grossMinor: bigint; pricesIncludeVat: boolean; lines: IssuedDocumentLineRecord[] }) {
  return {
    subtotal: amt(d.subtotalMinor, d.currency),
    discount: amt(d.discountMinor, d.currency),
    net: amt(d.netMinor, d.currency),
    vatRateBasisPoints: d.vatRateBasisPoints,
    vat: amt(d.vatMinor, d.currency),
    gross: amt(d.grossMinor, d.currency),
    pricesIncludeVat: d.pricesIncludeVat,
    lines: d.lines.map((l) => ({
      index: l.index,
      description: l.description,
      kind: l.kind,
      quantity: formatQuantity(l.quantityMilli),
      unitPrice: amt(l.unitPriceMinor, d.currency),
      discount: amt(l.discountMinor, d.currency),
      net: amt(l.netMinor, d.currency),
      pricesIncludeVat: l.pricesIncludeVat,
      vatRateBasisPoints: l.vatRateBasisPoints,
      vat: amt(l.vatMinor, d.currency),
      // MUT-2143 (ADR-639): a delivery-note line's unit; null on every other line.
      unit: l.unit ?? null,
    })),
  };
}

/** MUT-667 (ADR-544): a foreign-currency document's shekel equivalent and the rate it was taken at; null otherwise. */
export interface FxFigures {
  baseCurrency: string;
  rate: string;
  rateDate: string;
  source: string;
  proposed: { rate: string; rateDate: string; source: string } | null;
  netBaseMinor: bigint;
  vatBaseMinor: bigint;
  grossBaseMinor: bigint;
}

export function serializeFx(fx: FxFigures | null | undefined) {
  if (!fx) return null;
  return {
    baseCurrency: fx.baseCurrency,
    rate: fx.rate,
    rateDate: fx.rateDate,
    source: fx.source,
    proposed: fx.proposed ? { ...fx.proposed } : null,
    netBase: amt(fx.netBaseMinor, fx.baseCurrency),
    vatBase: amt(fx.vatBaseMinor, fx.baseCurrency),
    grossBase: amt(fx.grossBaseMinor, fx.baseCurrency),
  };
}

/** A stored document's figures as `FxFigures`; null on a base-currency document. */
export function fxOfDocument(d: Pick<IssuedDocumentRecord, 'baseCurrency' | 'fxRate' | 'fxRateDate' | 'fxRateSource' | 'fxRateProposed' | 'fxRateProposedSource' | 'fxRateProposedDate' | 'netBaseMinor' | 'vatBaseMinor' | 'grossBaseMinor'>): FxFigures | null {
  if (!d.baseCurrency || !d.fxRate || !d.fxRateDate || !d.fxRateSource || d.netBaseMinor == null || d.vatBaseMinor == null || d.grossBaseMinor == null) return null;
  const proposed = d.fxRateProposed && d.fxRateProposedDate && d.fxRateProposedSource ? { rate: d.fxRateProposed, rateDate: d.fxRateProposedDate, source: d.fxRateProposedSource } : null;
  return { baseCurrency: d.baseCurrency, rate: d.fxRate, rateDate: d.fxRateDate, source: d.fxRateSource, proposed, netBaseMinor: d.netBaseMinor, vatBaseMinor: d.vatBaseMinor, grossBaseMinor: d.grossBaseMinor };
}

/** MUT-1605: the document plus its state (settlement, what is owed, overdue) and delivery, as every read returns it. */
export function serializeIssuedDocumentWithState(d: IssuedDocumentRecord, facts: PaymentRequestFacts | null, state: DocumentState, delivery: Delivery, sendCount: number, quote: QuoteFacts<QuoteConversionView> | null = null, fromQuote: FromQuoteView | null = null, cancellation: IssuedDocumentCancellationRecord | null = null) {
  const currency = d.currency as Currency;
  return {
    ...serializeIssuedDocument(d, facts, quote, fromQuote, cancellation),
    settled: state.settledMinor === null ? null : formatMoney({ minor: state.settledMinor, currency }),
    settlement: state.settlement,
    outstanding: state.outstandingMinor === null ? null : formatMoney({ minor: state.outstandingMinor, currency }),
    dueDate: state.dueDate,
    overdue: state.overdue,
    delivery: { state: delivery.state, at: delivery.at ? delivery.at.toISOString() : null, channel: delivery.channel, to: delivery.to, emailState: delivery.emailState, sendCount },
  };
}

function serializeFlowStep(s: FlowStep) {
  return { action: s.action, docType: s.docType, appliesToDocumentId: s.appliesToDocumentId, quoteId: s.quoteId, fromEntry: s.fromEntry, amount: formatMoney({ minor: s.amountMinor, currency: s.currency as Currency }), currency: s.currency };
}

/** MUT-2152 (ADR-637): a document's next steps and chain, as `nextSteps` and `chain` on its read. */
export function serializeDocumentFlow(flow: DocumentFlow) {
  return {
    nextSteps: { main: flow.nextSteps.main ? serializeFlowStep(flow.nextSteps.main) : null, others: flow.nextSteps.others.map(serializeFlowStep) },
    chain: flow.chain.map((i) => ({ id: i.id, docType: i.docType, number: i.number, displayNumber: documentNumberLabel(i.docType, i.number), issuedAt: i.issuedAt.toISOString(), state: i.state, relation: i.relation, current: i.current })),
  };
}

/** MUT-1598: who did an entry, as the viewer is shown it. */
export interface DocumentEventViewer {
  /** The calling person; an entry of theirs is `isSelf` (the clients print "You"). */
  userId: string;
  /** Display names by user id, one batched read per request; a missing id is an account that is gone. */
  names: ReadonlyMap<string, string>;
}

/** MUT-1641 (M5), MUT-1598: one entry of a document's log; `to` is null for an accountant (M6). */
export function serializeDocumentEvent(e: DocumentEvent, currency: string, hideRecipients: boolean, viewer: DocumentEventViewer, originalCopyIndex: number | null = null) {
  const kind = e.copyIndex === undefined ? null : copyKindOf({ copyIndex: e.copyIndex, mark: e.mark }, originalCopyIndex);
  const name = e.actorUserId ? viewer.names.get(e.actorUserId) : undefined;
  return {
    at: e.at.toISOString(),
    kind: e.kind,
    actorUserId: e.actorUserId,
    actor: e.actorUserId && name !== undefined ? { id: e.actorUserId, name } : null,
    isSelf: e.actorUserId !== null && e.actorUserId === viewer.userId,
    channel: e.channel ?? null,
    to: hideRecipients ? null : (e.to ?? null),
    copyIndex: e.copyIndex ?? null,
    copyMark: kind === null ? null : kind === 'ORIGINAL' ? ('ORIGINAL' as const) : ('COPY' as const),
    certifiedCopy: kind === 'CERTIFIED_COPY',
    source: e.source ?? null,
    amount: e.amountMinor === undefined ? null : formatMoney({ minor: e.amountMinor, currency: (e.currency ?? currency) as Currency }),
    number: e.number ?? null,
    docType: e.docType ?? null,
    ...(e.kind === 'ACCEPTED' ? { acceptedName: e.acceptedName ?? null } : {}),
  };
}

/** MUT-1481 (ADR-534): one payment line; `change` only on a cash line with what was tendered. */
export function serializeIssuedPaymentLine(l: IssuedPaymentLine, currency: Currency) {
  const money = (minor: bigint) => formatMoney({ minor, currency });
  return {
    index: l.index,
    method: l.method,
    amount: money(l.amountMinor),
    receivedOn: l.receivedOn,
    reference: l.reference,
    cheque: l.cheque ? { ...l.cheque } : null,
    cardLast4: l.cardLast4,
    cardIssuer: l.cardIssuer,
    tendered: l.tenderedMinor === null ? null : money(l.tenderedMinor),
    change: l.method === 'CASH' && l.tenderedMinor !== null ? money(changeMinorOf(l)) : null,
    paymentId: l.paymentId,
    chequeId: l.chequeId,
  };
}

/** MUT-1975: a share in percent from basis points ("50", "12.5"); null when the share was not a percent. */
export function percentOfBasisPoints(bp: number | null): string | null {
  if (bp === null) return null;
  return String(bp / 100);
}

/** MUT-1975: the quote a document was converted from, and the share it covers, in the quote's currency. */
export function serializeFromQuote(f: FromQuoteView) {
  const c = f.conversion;
  return { id: c.quoteId, number: f.quoteNumber, displayNumber: documentNumberLabel('QUOTE', f.quoteNumber), mode: c.mode, percent: percentOfBasisPoints(c.percentBasisPoints), covers: formatMoney({ minor: c.coversMinor, currency: c.currency as Currency }), outcome: c.outcome, note: c.note };
}

/** MUT-1975 (ADR-627): a quote's facts as the API answers them, in the quote's currency (ADR-4). */
export function serializeQuoteFacts(f: QuoteFacts<QuoteConversionView>, currency: string) {
  const money = (minor: bigint) => formatMoney({ minor, currency: currency as Currency });
  return {
    status: f.status,
    expired: f.expired,
    validUntil: f.validUntil,
    quoted: money(f.quotedGrossMinor),
    converted: money(f.convertedMinor),
    remaining: money(f.remainingMinor),
    conversions: f.conversions.map((x) => ({
      documentId: x.documentId,
      docType: x.docType,
      number: x.number,
      displayNumber: documentNumberLabel(x.docType, x.number),
      mode: x.mode,
      percent: percentOfBasisPoints(x.percentBasisPoints),
      covers: money(x.coversMinor),
      issued: money(x.issuedGrossMinor),
      amended: x.amended,
      outcome: x.outcome,
      note: x.note,
      live: x.live,
      at: x.createdAt.toISOString(),
    })),
    cancellation: f.cancellation ? { number: f.cancellation.number, displayNumber: documentNumberLabel('CANCELLATION', f.cancellation.number), cancelledAt: f.cancellation.cancelledAt.toISOString(), reason: f.cancellation.reason } : null,
  };
}

/** MUT-662: a payment request's facts ride along when the caller read them (`paymentRequestFacts`). MUT-1975: a quote's too. */
/** MUT-2143 (ADR-639): a delivery note's facts; its cancellation only where the caller read it (a document read back). */
function serializeDeliveryNote(d: IssuedDocumentRecord, cancellation: IssuedDocumentCancellationRecord | null) {
  return {
    pricesShown: d.grossMinor > 0n,
    status: cancellation ? ('CANCELLED' as const) : ('ISSUED' as const),
    cancellation: cancellation ? { number: cancellation.number, displayNumber: documentNumberLabel('CANCELLATION', cancellation.number), cancelledAt: cancellation.cancelledAt.toISOString(), reason: cancellation.reason } : null,
  };
}

export function serializeIssuedDocument(d: IssuedDocumentRecord, facts: PaymentRequestFacts | null = null, quote: QuoteFacts<QuoteConversionView> | null = null, fromQuote: FromQuoteView | null = null, cancellation: IssuedDocumentCancellationRecord | null = null) {
  return {
    ...serializeComposedTotals(d),
    id: d.id,
    docType: d.docType,
    number: d.number,
    documentDate: d.documentDate,
    issuedAt: d.issuedAt.toISOString(),
    currency: d.currency,
    language: d.language,
    style: d.style,
    ink: d.ink,
    customerId: d.customerId,
    customer: d.customer as Record<string, unknown>,
    issuer: d.issuer as Record<string, unknown>,
    notes: d.notes,
    originalId: d.originalId,
    paymentDetails: d.paymentDetails ? { method: d.paymentDetails.method, reference: d.paymentDetails.reference, receivedOn: d.paymentDetails.receivedOn, ...(d.paymentDetails.cheque ? { cheque: { ...d.paymentDetails.cheque } } : {}), ...(d.paymentDetails.card ? { card: { ...d.paymentDetails.card } } : {}) } : null,
    // MUT-1322 (ADR-705): what the client withheld at source; the lines hold the rest.
    withheld: amt(d.withheldMinor ?? 0n, d.currency),
    withholdingPercent: percentText(d.withholdingRateBp),
    paymentLines: d.paymentLines.map((l) => serializeIssuedPaymentLine(l, d.currency as Currency)),
    allocationNumber: d.allocationNumber,
    allocationSource: d.allocationSource,
    receivableId: d.receivableId,
    paymentId: d.paymentId,
    shareReceivableId: d.shareReceivableId ?? null,
    projectId: d.projectId ?? null,
    refundId: d.refundId,
    coreVersion: d.coreVersion,
    jurisdiction: d.jurisdiction,
    jurisdictionPackVersion: d.jurisdictionPackVersion,
    printedDueDate: d.dueDate ?? null,
    validUntil: d.validUntil ?? null,
    fx: serializeFx(fxOfDocument(d)),
    vatTreatment: d.vatTreatment === 'ZERO_RATED_EXPORT' ? ('ZERO_RATED_EXPORT' as const) : ('STANDARD' as const),
    displayNumber: documentNumberLabel(d.docType, d.number),
    paymentRequest:
      d.docType === 'PAYMENT_REQUEST' && facts
        ? {
            status: facts.status,
            covered: amt(facts.coveredMinor, d.currency),
            linked: facts.linked.map((l) => ({ id: l.id, docType: l.docType, number: l.number, gross: amt(l.grossMinor, d.currency) })),
            cancellation: facts.cancellation
              ? { number: facts.cancellation.number, displayNumber: documentNumberLabel('CANCELLATION', facts.cancellation.number), cancelledAt: facts.cancellation.cancelledAt.toISOString(), reason: facts.cancellation.reason }
              : null,
          }
        : null,
    quote: d.docType === 'QUOTE' && quote ? serializeQuoteFacts(quote, d.currency) : null,
    customerOrderRef: d.customerOrderRef ?? null,
    exitTime: d.exitTime ?? null,
    hasIqr: d.hasIqr === true,
    device: d.device ? { id: d.device.id, number: d.device.number, name: d.device.name } : null,
    deliveryNote: d.docType === 'DELIVERY_NOTE' ? serializeDeliveryNote(d, cancellation) : null,
    fromQuote: fromQuote ? serializeFromQuote(fromQuote) : null,
  };
}

export function serializeIssuer(r: IssuerDetailsRecord) {
  return { legalName: r.legalName, vatId: r.vatId, country: r.country, dealerType: r.dealerType, address: r.address, city: r.city, phone: r.phone, email: r.email, website: r.website, ink: r.ink, documentStyle: r.documentStyle, pricesIncludeVat: r.pricesIncludeVat, tax: coreVersionOf(r) && r.taxName ? { name: r.taxName, rateBasisPoints: r.taxRateBasisPoints ?? 0 } : null, defaultLanguage: r.defaultLanguage, paymentTermsDays: r.paymentTermsDays, bankDetails: r.bankDetails, footerNote: r.footerNote, offerAfterSave: r.offerAfterSave, defaultDocumentsPreference: r.defaultDocumentsPreference, offerSendAfterIssue: r.offerSendAfterIssue, accent: isAccentKey(r.accent) ? r.accent : null, signLine: r.signLine, signerName: r.signerName, version: r.version };
}


// ---- MUT-308 (ADR-360): bills and bill payments ---------------------------------------------------------------

/** A bill as GET /v1/bills reads it, with its payment state and overdue days as of the profile's `today`. */
export function serializeBill(b: BillRecord, today: IsoDate, receiptIds: readonly string[]) {
  const currency = b.currency as Currency;
  const money = (minor: bigint) => formatMoney({ minor, currency });
  const days = daysOverdue(b, today);
  return {
    id: b.id,
    vendorId: b.vendorId,
    vendor: b.vendor,
    currency,
    amount: money(b.grossMinor),
    vat: b.vatTreatment == null || b.netMinor == null || b.vatMinor == null ? null : { treatment: b.vatTreatment, rateBasisPoints: b.vatRateBasisPoints ?? 0, net: money(b.netMinor), vat: money(b.vatMinor), gross: money(b.grossMinor) },
    issueDate: b.issueDate,
    dueDate: b.dueDate,
    status: b.status,
    paymentState: billPaymentState(b),
    paid: money(b.paidMinor),
    credited: money(b.creditedMinor ?? 0n),
    outstanding: money(billOutstanding(b)),
    overdue: days > 0,
    daysOverdue: days,
    title: b.title,
    reference: b.reference,
    allocationNumber: b.allocationNumber ?? null,
    notes: b.notes,
    categoryId: b.categoryId,
    receiptIds: [...receiptIds],
    createdByUserId: b.createdByUserId,
    version: b.version,
    createdAt: b.createdAt.toISOString(),
    updatedAt: b.updatedAt.toISOString(),
  };
}

/** One payment's share of a bill, for the bill's detail. */
export function serializeBillPaymentOnBill(entry: { allocation: BillAllocationRecord; payment: BillPaymentRecord }) {
  const currency = entry.payment.currency as Currency;
  return {
    billPaymentId: entry.payment.id,
    number: entry.payment.number,
    paidOn: entry.payment.paidOn,
    method: entry.payment.method,
    status: entry.payment.status,
    amount: formatMoney({ minor: entry.allocation.amountMinor, currency }),
    vat: entry.allocation.vatMinor === null ? null : formatMoney({ minor: entry.allocation.vatMinor, currency }),
    postedExpenseId: entry.allocation.expenseId,
  };
}

/** A bill payment with its allocations. */
export function serializeBillPayment(view: BillPaymentView, accounts?: ReadonlyMap<string, PaymentAccountSummary>) {
  const { payment, allocations } = view;
  const currency = payment.currency as Currency;
  const money = (minor: bigint) => formatMoney({ minor, currency });
  return {
    id: payment.id,
    number: payment.number,
    vendorId: payment.vendorId,
    currency,
    amount: money(payment.amountMinor),
    paidOn: payment.paidOn,
    method: payment.method,
    // MUT-1472: the card or bank account it was paid from.
    paymentAccountId: payment.paymentAccountId ?? null,
    ...(accounts ? { paymentAccount: namedAccount(payment.paymentAccountId, accounts) } : {}),
    reference: payment.reference,
    notes: payment.notes,
    status: payment.status,
    reversedAt: iso(payment.reversedAt),
    reversalReason: payment.reversalReason,
    allocations: allocations.map((a) => ({ id: a.id, billId: a.billId, amount: money(a.amountMinor), vat: a.vatMinor === null ? null : money(a.vatMinor), postedExpenseId: a.expenseId })),
    createdByUserId: payment.createdByUserId,
    version: payment.version,
    createdAt: payment.createdAt.toISOString(),
    updatedAt: payment.updatedAt.toISOString(),
  };
}

/** The payables summary's money as strings, per currency (AC2). */
export function serializePayables(asOf: IsoDate, blocks: readonly PayablesCurrency[]) {
  return {
    asOf,
    currencies: blocks.map((b) => {
      const money = (minor: bigint) => formatMoney({ minor, currency: b.currency as Currency });
      return {
        currency: b.currency as Currency,
        outstanding: money(b.outstandingMinor),
        overdue: money(b.overdueMinor),
        openBills: b.openBills,
        overdueBills: b.overdueBills,
        aging: { notDue: money(b.aging.notDueMinor), days1To30: money(b.aging.days1To30Minor), days31To60: money(b.aging.days31To60Minor), days60Plus: money(b.aging.days60PlusMinor) },
      };
    }),
  };
}

/** MUT-305: the profile's income rules (MUT-61/65), with nothing to record where the member's role has no capture. */
function incomeRulesFor(writerOfRecord: ProfileWriter, role: ReturnType<typeof firmRoleOf>, moneyRole: MembershipRecord['role'] | null, readOnly = false) {
  const rules = incomeCaptureRulesFor(writerOfRecord, moneyRole);
  return !readOnly && sessionAccessFor('capture', writerOfRecord, role, moneyRole) === 'read-write' ? rules : { ...rules, received: false, owed: false };
}

// ---- MUT-1800 (ADR-529): supplier credits --------------------------------------------------------------------------

/** A credit with its applications, as the supplier-credit routes answer it. */
export function serializeSupplierCredit(view: SupplierCreditView) {
  const { credit } = view;
  const money = (minor: bigint) => formatMoney({ minor, currency: credit.currency as Currency });
  return {
    id: credit.id,
    vendorId: credit.vendorId,
    vendor: credit.vendor,
    currency: credit.currency as Currency,
    amount: money(credit.amountMinor),
    applied: money(credit.appliedMinor),
    left: money(credit.amountMinor - credit.appliedMinor),
    issueDate: credit.issueDate,
    reference: credit.reference,
    referencedNumber: credit.referencedNumber,
    status: credit.status,
    receiptId: view.receiptId,
    applications: view.applications.map((a) => ({
      id: a.id,
      target: a.billId ? { kind: 'bill' as const, id: a.billId } : { kind: 'expense' as const, id: a.expenseId! },
      amount: money(a.amountMinor),
      appliedOn: a.appliedOn,
      createdAt: a.createdAt.toISOString(),
      reversedAt: a.reversedAt?.toISOString() ?? null,
    })),
    version: credit.version,
    createdAt: credit.createdAt.toISOString(),
    updatedAt: credit.updatedAt.toISOString(),
  };
}

/** A live credit on a bill or an expense, as its detail lists it. */
export function serializeSupplierCreditLine(entry: SupplierCreditOnTarget) {
  return {
    id: entry.application.id,
    creditId: entry.credit.id,
    reference: entry.credit.reference,
    issueDate: entry.credit.issueDate,
    amount: formatMoney({ minor: entry.application.amountMinor, currency: entry.credit.currency as Currency }),
    receiptId: entry.receiptId,
  };
}
