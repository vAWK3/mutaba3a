import { assertIsoDate, loadAgreementContext, parseAmount, todayFor, validationError } from '../agreements/compose.js';
import { generateCharges, type PostingActor } from '../agreements/posting.js';
import { deskGrantsOf, officeClientGrant } from '../accountants/office.js';
import { officeBalancesOf, type OfficeOwed } from '../accountants/grants.js';
import { deskKey } from '../client-records/records.js';
import { addMonths, type IsoDate, type IsoMonth } from '../dates.js';
import { ApiError } from '../errors.js';
import type { Logger } from '../logger.js';
import { formatMoney, type Currency } from '../money.js';
import type { AgreementRecord, LedgerStore, Organization, ReceivableRecord } from '../repositories/ports.js';
import { composeRetainerPreview, createRetainerFromPreview, type RetainerBody } from '../retainers/create.js';
import { chargeDate } from '../retainers/schedule.js';
import { latestTerms, termsFor, termsTimeline, type RetainerTerms } from '../retainers/terms.js';
import { computeVat } from '../vat.js';

/**
 * MUT-1727 (epic MUT-1368, ADR-512, design §17.2): an accountant office bills its client books from its own books. A
 * client's fee is a RECURRING agreement on the office's books (marked with the client book, `officeClientId`), charged
 * every month, every two months or once a year to the client's linked customer (MUT-1726); a one-off service is an
 * owed income on the same customer. Both post owed income only: never a document, which the office issues itself.
 *
 * A charge already posted is never edited. A new amount, billing day or pricing basis appends a version to the same
 * agreement from the next uncharged period (MUT-1785). Another cadence, start month or currency (or another linked
 * customer) stops the fee at its last charged month and starts a new one on the month asked for, which must be after what
 * the old fee already covered. Charges are unique per (agreement, service month), so posting twice never charges twice.
 */
export type FeeCadence = 'MONTHLY' | 'BIMONTHLY' | 'YEARLY';
export type PricingBasis = 'VAT_EXCLUSIVE' | 'VAT_INCLUSIVE';

const INTERVAL_OF: Record<FeeCadence, number> = { MONTHLY: 1, BIMONTHLY: 2, YEARLY: 12 };

export function cadenceOf(intervalMonths: number): FeeCadence {
  if (intervalMonths === 12) return 'YEARLY';
  return intervalMonths === 2 ? 'BIMONTHLY' : 'MONTHLY';
}

/** The office's matter for its fees and charges to one client, one per currency (a project has one currency). */
export const FEE_MATTER_NAME = 'خدمات محاسبة';
const PAGE = { limit: 200, cursor: null } as const;

/** `serverEvents.client_fee_set`, `client_fee_billed`, `client_charge_added` (contract 2.113.0): codes only. */
export type EventCadence = 'monthly' | 'bimonthly' | 'yearly';
export interface ClientFeeEvents {
  feeSet(event: { cadence: EventCadence | 'none' }): void;
  feeBilled(event: { cadence: EventCadence }): void;
  chargeAdded(): void;
}

const eventCadence = (cadence: FeeCadence): EventCadence => cadence.toLowerCase() as EventCadence;

export function loggedClientFeeEvents(logger: Pick<Logger, 'info'>): ClientFeeEvents {
  return {
    feeSet: (e) => logger.info({ event: 'client_fee_set', ...e }, 'client_fee_set'),
    feeBilled: (e) => logger.info({ event: 'client_fee_billed', ...e }, 'client_fee_billed'),
    chargeAdded: () => logger.info({ event: 'client_charge_added' }, 'client_charge_added'),
  };
}

export const SILENT_CLIENT_FEE_EVENTS: ClientFeeEvents = { feeSet: () => {}, feeBilled: () => {}, chargeAdded: () => {} };

/** What billing needs: the store beneath the guard (it writes on the office's books, not the client's) and the events. */
export interface ClientFees {
  store: LedgerStore;
  events: ClientFeeEvents;
}

export interface FeeInput {
  amount: string;
  currency?: Currency | undefined;
  cadence: FeeCadence;
  startMonth: IsoMonth;
  billingDay: number;
  pricingBasis?: PricingBasis | undefined;
}

export interface ChargeInput {
  amount: string;
  currency?: Currency | undefined;
  label: string;
  date?: IsoDate | undefined;
  pricingBasis?: PricingBasis | undefined;
}

export interface FeeView {
  agreementId: string;
  amount: string;
  currency: Currency;
  cadence: FeeCadence;
  startMonth: IsoMonth;
  billingDay: number;
  pricingBasis: PricingBasis;
  nextBillingDate: IsoDate | null;
}

interface OfficeClient {
  office: Organization;
  profileId: string;
  customerId: string;
}

/** The office client the person opens, with its linked customer: 404 when not theirs to open, 422 CLIENT_NOT_LINKED when unlinked. */
export async function officeClientOf(store: LedgerStore, userId: string, profileId: string): Promise<OfficeClient> {
  const grant = await officeClientGrant(store, userId, profileId);
  const officeId = grant?.officeOrganizationId ?? null;
  const office = officeId ? await store.organizations.getById(officeId) : null;
  if (!office) throw new ApiError('NOT_FOUND', 'Not one of the office’s clients');
  const record = await store.clientRecords.get(deskKey(userId, office.id, true), profileId);
  if (!record?.customerId) throw validationError('CLIENT_NOT_LINKED', 'Link the client to a customer first', { field: 'profileId' });
  return { office, profileId, customerId: record.customerId };
}

function actorOf(userId: string, requestId: string | null): PostingActor {
  return { actorType: 'USER', actorId: userId, requestId };
}

/** The client's running fee: the newest ACTIVE fee agreement for the client book. */
export async function currentFee(store: LedgerStore, officeId: string, profileId: string): Promise<AgreementRecord | null> {
  const page = await store.agreements.list(officeId, { officeClientId: profileId, type: 'RECURRING', status: 'ACTIVE' }, PAGE);
  return page.items.at(-1) ?? null;
}

/** Posts the fee's due charges and reports each new one; returns how many were posted. */
async function billDue(fees: ClientFees, office: Organization, fee: AgreementRecord, today: IsoDate, now: Date, actor: PostingActor): Promise<number> {
  const posted = await generateCharges(fees.store, office, fee, today, now, actor);
  for (let i = 0; i < posted; i += 1) fees.events.feeBilled({ cadence: eventCadence(cadenceOf(fee.intervalMonths)) });
  return posted;
}

/**
 * MUT-1779: posts what these clients' fees have due, before the desk reads what they owe, as GET billing does. One read
 * of the office's fees, then `billDue` (two reads) for each of these clients' running ones; writes only when due.
 */
export async function billClientsDue(fees: ClientFees, officeId: string, profileIds: ReadonlySet<string>, userId: string, now: Date, requestId: string | null): Promise<void> {
  const office = await fees.store.organizations.getById(officeId);
  if (!office) return;
  const today = todayFor(office, now);
  for (const fee of await fees.store.agreements.listRetainers(officeId)) {
    if (fee.status !== 'ACTIVE' || !fee.officeClientId || !profileIds.has(fee.officeClientId)) continue;
    await billDue(fees, office, fee, today, now, actorOf(userId, requestId));
  }
}

async function lastChargedMonth(store: LedgerStore, fee: AgreementRecord): Promise<IsoMonth | null> {
  const charges = await store.agreements.listCharges(fee.organizationId, fee.id);
  return charges.map((c) => c.serviceMonth).sort().at(-1) ?? null;
}

async function timelineOf(store: LedgerStore, fee: AgreementRecord): Promise<RetainerTerms[]> {
  return termsTimeline(fee, await store.agreements.listVersions(fee.organizationId, fee.id));
}

/** The fee as it is set now: the latest terms, which the next uncharged period takes. */
export async function feeViewOf(store: LedgerStore, fee: AgreementRecord): Promise<FeeView> {
  const timeline = await timelineOf(store, fee);
  const terms = latestTerms(timeline);
  const last = await lastChargedMonth(store, fee);
  const next = last ? addMonths(last, fee.intervalMonths) : fee.startMonth!;
  const ended = (fee.endMonth !== null && next > fee.endMonth) || fee.status !== 'ACTIVE';
  return {
    agreementId: fee.id,
    amount: formatMoney({ minor: terms.monthlyAmountMinor, currency: fee.currency as Currency }),
    currency: fee.currency as Currency,
    cadence: cadenceOf(fee.intervalMonths),
    startMonth: fee.startMonth!,
    billingDay: terms.billingDay,
    pricingBasis: terms.pricingBasis,
    nextBillingDate: ended ? null : chargeDate(next, termsFor(timeline, next).billingDay),
  };
}

/** The office's matter for this client in this currency, made on first use. */
async function matterFor(store: LedgerStore, office: Organization, customerId: string, currency: Currency, now: Date): Promise<string> {
  const page = await store.projects.list(office.id, { customerId, currency, kind: 'all' }, PAGE);
  const found = page.items.find((p) => p.name === FEE_MATTER_NAME && p.status === 'ACTIVE');
  if (found) return found.id;
  const created = await store.projects.create({ organizationId: office.id, customerId, name: FEE_MATTER_NAME, currency }, now);
  return created.id;
}

/** GET: the client's fee, with due charges posted first. */
export async function readFee(fees: ClientFees, userId: string, profileId: string, now: Date, requestId: string | null): Promise<FeeView | null> {
  const client = await officeClientOf(fees.store, userId, profileId);
  const fee = await currentFee(fees.store, client.office.id, profileId);
  if (!fee) return null;
  await billDue(fees, client.office, fee, todayFor(client.office, now), now, actorOf(userId, requestId));
  return feeViewOf(fees.store, fee);
}

/** PUT: sets, replaces or (null) stops the client's fee. The same terms again change nothing. */
export async function setFee(fees: ClientFees, userId: string, profileId: string, input: FeeInput | null, now: Date, requestId: string | null): Promise<FeeView | null> {
  const { store } = fees;
  const client = await officeClientOf(store, userId, profileId);
  const { office } = client;
  const today = todayFor(office, now);
  const actor = actorOf(userId, requestId);
  const existing = await currentFee(store, office.id, profileId);
  if (existing) await billDue(fees, office, existing, today, now, actor);
  if (input === null) {
    if (existing) {
      await stopFee(store, existing, userId, requestId, now);
      fees.events.feeSet({ cadence: 'none' });
    }
    return null;
  }
  const currency = input.currency ?? (office.defaultCurrency as Currency);
  const body: RetainerBody = {
    projectId: await matterFor(store, office, client.customerId, currency, now),
    monthlyAmount: input.amount,
    currency,
    pricingBasis: input.pricingBasis ?? 'VAT_EXCLUSIVE',
    startMonth: input.startMonth,
    billingDay: input.billingDay,
    paymentTerms: 'IMMEDIATE',
    intervalMonths: INTERVAL_OF[input.cadence],
    officeClientId: profileId,
  };
  const preview = await composeRetainerPreview(store, office, body, today);
  if (existing && sameSchedule(existing, body)) {
    const latest = latestTerms(await timelineOf(store, existing));
    if (latest.monthlyAmountMinor === preview.amountMinor && latest.billingDay === body.billingDay && latest.pricingBasis === body.pricingBasis) return feeViewOf(store, existing);
    if (existing.customerId === client.customerId) {
      const changed = await repriceFee(fees, office, existing, latest, { amountMinor: preview.amountMinor, billingDay: body.billingDay, pricingBasis: body.pricingBasis }, userId, requestId, now);
      fees.events.feeSet({ cadence: eventCadence(input.cadence) });
      await billDue(fees, office, changed, today, now, actor);
      return feeViewOf(store, changed);
    }
  }
  if (existing) {
    const last = await lastChargedMonth(store, existing);
    const from = last ? addMonths(last, existing.intervalMonths) : null;
    if (from && input.startMonth < from) throw validationError('START_MONTH_COVERED', `The current fee is charged up to ${from}; start the new fee from ${from}`, { field: 'startMonth', from });
    await stopFee(store, existing, userId, requestId, now);
  }
  const created = await createRetainerFromPreview(store, office, actor, body, preview, today, now);
  fees.events.feeSet({ cadence: eventCadence(input.cadence) });
  const posted = (await store.agreements.listCharges(office.id, created.id)).length;
  for (let i = 0; i < posted; i += 1) fees.events.feeBilled({ cadence: eventCadence(input.cadence) });
  return feeViewOf(store, created);
}

/** What the agreement row itself holds: a change here needs another agreement. */
function sameSchedule(fee: AgreementRecord, body: RetainerBody): boolean {
  return fee.currency === body.currency && fee.intervalMonths === body.intervalMonths && fee.startMonth === body.startMonth;
}

/**
 * MUT-1785: a new version of the same fee from the next uncharged period (the start month when nothing is charged yet),
 * at the VAT rate in force on that month's first day, as a retainer change is priced. The caller has posted what is due.
 */
async function repriceFee(fees: ClientFees, office: Organization, fee: AgreementRecord, latest: RetainerTerms, next: { amountMinor: bigint; billingDay: number; pricingBasis: PricingBasis }, userId: string, requestId: string | null, now: Date): Promise<AgreementRecord> {
  const { store } = fees;
  const last = await lastChargedMonth(store, fee);
  const effectiveMonth = last ? addMonths(last, fee.intervalMonths) : fee.startMonth!;
  const context = await loadAgreementContext(store, office, { projectId: fee.projectId, currency: fee.currency, vatTreatment: latest.vatTreatment, agreementDate: `${effectiveMonth}-01` });
  const vat = computeVat({ amountMinor: next.amountMinor, pricingBasis: next.pricingBasis, treatment: latest.vatTreatment, rateBasisPoints: context.rateBasisPoints });
  const version = latest.version + 1;
  const result = await store.agreements.appendVersion(
    {
      organizationId: office.id,
      agreementId: fee.id,
      version,
      effectiveMonth,
      monthlyAmountMinor: next.amountMinor,
      netMinor: vat.netMinor,
      vatMinor: vat.vatMinor,
      grossMinor: vat.grossMinor,
      pricingBasis: next.pricingBasis,
      vatTreatment: latest.vatTreatment,
      rateBasisPoints: vat.rateBasisPoints,
      billingDay: next.billingDay,
      paymentTerms: latest.paymentTerms,
      endMonth: latest.endMonth,
      reason: '',
      requestId,
      expectedAgreementVersion: fee.version,
    },
    now,
  );
  if (result.kind !== 'updated') throw new ApiError('CONFLICT', 'The fee changed meanwhile; try again');
  await store.audit.append({ organizationId: office.id, actorType: 'USER', actorId: userId, action: 'retainer.changed', entityType: 'agreement', entityId: fee.id, metadata: { version, effectiveMonth, monthlyGross: formatMoney({ minor: vat.grossMinor, currency: fee.currency as Currency }), via: 'client_fee', clientProfileId: fee.officeClientId }, requestId });
  return result.record.agreement;
}

/** Stops a fee after its last charged month (before its start when nothing was charged); every charge already posted stays. */
async function stopFee(store: LedgerStore, fee: AgreementRecord, userId: string, requestId: string | null, now: Date): Promise<void> {
  const last = await lastChargedMonth(store, fee);
  const cancelEffectiveMonth = last ?? addMonths(fee.startMonth!, -1);
  await store.agreements.cancel(fee.organizationId, fee.id, { cancelEffectiveMonth, cancelEffectiveDate: null, finalMonth: 'FULL' }, now);
  await store.audit.append({ organizationId: fee.organizationId, actorType: 'USER', actorId: userId, action: 'retainer.cancelled', entityType: 'agreement', entityId: fee.id, metadata: { cancelEffectiveMonth, finalMonth: 'FULL', via: 'client_fee', clientProfileId: fee.officeClientId }, requestId });
}

/** POST charges: a one-off service, owed by the client's customer on the office's books. */
export async function addCharge(fees: ClientFees, userId: string, profileId: string, input: ChargeInput, now: Date, requestId: string | null): Promise<ReceivableRecord> {
  const { store } = fees;
  const client = await officeClientOf(store, userId, profileId);
  const { office } = client;
  const date = input.date ?? todayFor(office, now);
  assertIsoDate(date, 'date');
  const fee = await currentFee(store, office.id, profileId);
  const currency = input.currency ?? (fee?.currency as Currency | undefined) ?? (office.defaultCurrency as Currency);
  const projectId = await matterFor(store, office, client.customerId, currency, now);
  const context = await loadAgreementContext(store, office, { projectId, currency, agreementDate: date });
  const amountMinor = parseAmount(input.amount, context.currency, 'amount');
  if (amountMinor <= 0n) throw validationError('AMOUNT_INVALID', 'amount must be positive', { field: 'amount' });
  const vat = computeVat({ amountMinor, pricingBasis: input.pricingBasis ?? 'VAT_EXCLUSIVE', treatment: context.defaultTreatment, rateBasisPoints: context.rateBasisPoints });
  const receivable = await store.receivables.createAdjustment(
    {
      organizationId: office.id,
      customerId: client.customerId,
      projectId,
      currency: context.currency,
      netMinor: vat.netMinor,
      vatMinor: vat.vatMinor,
      grossMinor: vat.grossMinor,
      vatTreatment: context.defaultTreatment,
      vatRateBasisPoints: vat.rateBasisPoints,
      title: input.label,
      dueDate: date,
      postingDate: date,
      postedAt: now,
      createdByUserId: userId,
      requestId,
    },
    now,
  );
  await store.audit.append({ organizationId: office.id, actorType: 'USER', actorId: userId, action: 'income.owed', entityType: 'receivable', entityId: receivable.id, metadata: { via: 'client_charge', clientProfileId: profileId }, requestId });
  fees.events.chargeAdded();
  return receivable;
}

export interface BillingRow {
  profileId: string;
  name: string;
  customerId: string | null;
  fee: FeeView | null;
  owed: OfficeOwed[] | null;
}

/** GET billing: every client on the person's office desk, its fee and what it owes the office; due fees are posted first. */
export async function billingOf(fees: ClientFees, userId: string, now: Date, requestId: string | null): Promise<BillingRow[]> {
  const { store } = fees;
  const seat = await store.accountantGrants.officeMembershipOf(userId);
  const office = seat ? await store.organizations.getById(seat.officeId) : null;
  if (!office) throw new ApiError('NOT_FOUND', 'No office');
  const today = todayFor(office, now);
  const actor = actorOf(userId, requestId);
  const grants = (await deskGrantsOf(store, userId, true)).filter((g) => g.officeOrganizationId === office.id && g.status === 'ACTIVE');
  const clients = [];
  for (const grant of grants) {
    const record = await store.clientRecords.get(deskKey(userId, office.id, true), grant.organizationId);
    const fee = await currentFee(store, office.id, grant.organizationId);
    if (fee) await billDue(fees, office, fee, today, now, actor);
    const profile = await store.organizations.getById(grant.organizationId);
    clients.push({ profileId: grant.organizationId, name: profile?.name ?? '', customerId: record?.customerId ?? null, fee });
  }
  const owed = await officeBalancesOf(store, office.id, clients.map((c) => c.customerId), now);
  const rows: BillingRow[] = [];
  for (const c of clients) {
    rows.push({ profileId: c.profileId, name: c.name, customerId: c.customerId, fee: c.fee ? await feeViewOf(store, c.fee) : null, owed: c.customerId ? (owed.get(c.customerId) ?? []) : null });
  }
  return rows;
}
