import { isForeignCustomer } from '../issuing/export.js';
import { isNoMoneyDocType, isStatutoryDocType } from '../issuing/types.js';
import { todayIn, type IsoDate } from '../dates.js';
import { COUNTED } from '../expenses/approval.js';
import { hasPack, packFor, type ExpenseForPcn874, type Pcn874File, type VatDetailedRefusal } from '../jurisdictions/index.js';
import type { IssuerDetailsRecord, LedgerStore, Organization } from '../repositories/ports.js';
import { effectiveKind, vatPackFor } from './pack.js';
import type { VatPeriod, VatPeriodKind } from './types.js';
import type { AbroadExpense } from './redownload.js';

/**
 * MUT-1323: the detailed VAT report (Israel: PCN874) as the core sees it: which VAT period a download names, whether the
 * profile may have it (AC2), and the file, built by the issuer's jurisdiction pack from the period's issued documents and
 * approved expenses. The period download's ticket and stream (routes/period-downloads.ts) and the rows the portal offers
 * it on (period status, the accountant's desk) all go through here, so the rule is one.
 */

/** Why the file isn't offered: the pack's reasons, or months that are not one VAT period of the profile. */
export type VatDetailedReason = VatDetailedRefusal | 'NOT_A_VAT_PERIOD';

/** What the rule reads of a profile: loaded once by `vatDetailedProfileOf`. */
export interface VatDetailedProfile {
  organization: Pick<Organization, 'id' | 'timezone' | 'issuesInvoicesElsewhere'>;
  /** The issuer details' country and business type (the desk reads them from its VAT view); `vatId` only where the file is built. */
  issuer: (Pick<IssuerDetailsRecord, 'country' | 'dealerType'> & Partial<Pick<IssuerDetailsRecord, 'vatId'>>) | null;
  /** How often the profile files VAT (the accountant's choice, else the business type's default). */
  kind: VatPeriodKind;
}

/** The months a period covers, as the period downloads name them (YYYY-MM). */
export interface VatDetailedMonths {
  key: string;
  from: string;
  to: string;
}

const MONTH = /^(\d{4})-(\d{2})$/;
const BIMONTHLY_SPAN = 2;
/** A period that has ended for any `today`: lets the pack's dealer checks run before the months are known. */
const ALWAYS_ENDED: VatPeriod = { key: '0000-Y', kind: 'YEARLY', year: 0, firstMonth: 1, lastMonth: 12, startDate: '0000-01-01', endDate: '0000-12-31' };

export async function vatDetailedProfileOf(store: LedgerStore, organization: VatDetailedProfile['organization']): Promise<VatDetailedProfile> {
  const [issuer, views] = await Promise.all([store.issuing.getIssuer(organization.id), store.vatPeriods.viewsOf([organization.id])]);
  const view = views.get(organization.id);
  return { organization, issuer, kind: view ? effectiveKind(view) : 'NONE' };
}

/** The period of `kind` whose months are exactly `from`…`to` (YYYY-MM), or null: the ticket names a period by its months. */
export function vatPeriodOfMonths(kind: VatPeriodKind, country: string | null, from: string, to: string): VatPeriod | null {
  const a = MONTH.exec(from);
  const b = MONTH.exec(to);
  if (kind === 'NONE' || !a || !b || a[1] !== b[1]) return null;
  const year = a[1]!;
  const last = Number(b[2]);
  const key = kind === 'MONTHLY' ? `${year}-M${last}` : kind === 'BIMONTHLY' ? (last % BIMONTHLY_SPAN === 0 ? `${year}-B${last / BIMONTHLY_SPAN}` : null) : `${year}-Y`;
  const period = key ? vatPackFor(country).vat.periods.fromKey(key) : null;
  return period && period.firstMonth === Number(a[2]) && period.lastMonth === last ? period : null;
}

/** AC2: whether the profile may have the file for `period` (null: the months are not one of its VAT periods). */
export function vatDetailedOffer(profile: VatDetailedProfile, period: VatPeriod | null, today: IsoDate): { ok: true; period: VatPeriod } | { ok: false; reason: VatDetailedReason } {
  const report = profile.issuer && hasPack(profile.issuer.country) ? packFor(profile.issuer.country).vatDetailedReport : undefined;
  if (!profile.issuer || !report) return { ok: false, reason: 'NOT_LICENSED_DEALER' };
  const facts = { country: profile.issuer.country, dealerType: profile.issuer.dealerType, issuesHereThroughout: profile.organization.issuesInvoicesElsewhere !== true };
  const verdict = report.availability(facts, period ?? ALWAYS_ENDED, today);
  if (!verdict.ok) return verdict;
  return period ? { ok: true, period } : { ok: false, reason: 'NOT_A_VAT_PERIOD' };
}

const months = (period: VatPeriod): VatDetailedMonths => ({ key: period.key, from: period.startDate.slice(0, 7), to: period.endDate.slice(0, 7) });

/** The profile's latest ended VAT period when the file is offered for it, else null: the row the portal shows it on. */
export function latestVatDetailed(profile: VatDetailedProfile, today: IsoDate): VatDetailedMonths | null {
  if (profile.kind === 'NONE') return null;
  const period = vatPackFor(profile.issuer?.country ?? null).vat.periods.latestEnded(profile.kind, today);
  const offer = vatDetailedOffer(profile, period, today);
  return offer.ok ? months(offer.period) : null;
}

const EXPENSES_PAGE = 500;

/**
 * The period's approved, live expenses with a receipt on them, every page (MUT-307: approved only, as the books). Only
 * those with a document behind them: input VAT needs the supplier's invoice, and it is the set an accountant sees
 * (accountantExpenseView), so the owner's file and the accountant's are the same file.
 */
async function expensesIn(store: LedgerStore, organizationId: string, period: VatPeriod): Promise<Array<ExpenseForPcn874 & { createdAt: Date }>> {
  const out: Array<ExpenseForPcn874 & { createdAt: Date }> = [];
  let cursor = null as Parameters<LedgerStore['expenses']['list']>[2]['cursor'];
  do {
    const page = await store.expenses.list(organizationId, { from: period.startDate, to: period.endDate, withReceipt: true, ...COUNTED }, { limit: EXPENSES_PAGE, cursor });
    for (const e of page.items) out.push({ id: e.id, occurredOn: e.occurredOn, currency: e.currency, amountMinor: e.amountMinor, netMinor: e.netMinor, vatMinor: e.vatMinor, vendorId: e.vendorId, allocationNumber: e.allocationNumber, approval: e.approval, deletedAt: e.deletedAt, createdAt: e.createdAt });
    cursor = page.nextCursor;
  } while (cursor);
  return out;
}

type Issued = Awaited<ReturnType<LedgerStore['issuing']['inRange']>>[number];

/**
 * MUT-2799: a number added after issuing is on the document's record only, and the file reports it like one given at
 * issue. The authority gave it for a named buyer, so where the document prints no tax id the line takes the customer
 * card's, as the rule that asked for the number did (issuing/after-issue.ts).
 */
async function withLateNumbers(store: LedgerStore, organizationId: string, country: string, documents: Issued[]): Promise<Issued[]> {
  const kind = packFor(country).clearance?.kind;
  const without = documents.filter((d) => !d.allocationNumber).map((d) => d.id);
  if (!kind || without.length === 0) return documents;
  const late = await store.issuing.clearanceReferences(organizationId, without, kind);
  const out: Issued[] = [];
  for (const d of documents) {
    const allocationNumber = d.allocationNumber ? undefined : late.get(d.id);
    if (!allocationNumber) {
      out.push(d);
      continue;
    }
    const card = !d.customer.taxId && d.customerId ? await store.customers.getById(organizationId, d.customerId) : null;
    // MUT-2874: a card since marked abroad holds no Israeli number to lend.
    out.push({ ...d, allocationNumber, customer: card?.taxId && !isForeignCustomer(card, country) ? { ...d.customer, taxId: card.taxId } : d.customer });
  }
  return out;
}

/** The file for an offered period: the issuer's pack builds it from the period's documents, expenses and suppliers. */
export async function buildVatDetailed(store: LedgerStore, profile: VatDetailedProfile, period: VatPeriod, now: Date): Promise<Pcn874File & { abroad: AbroadExpense[] }> {
  const issuer = profile.issuer;
  const report = issuer ? packFor(issuer.country).vatDetailedReport : undefined;
  if (!issuer?.vatId || !report) throw new Error('vat-detailed: built for a profile it is not offered to');
  const organizationId = profile.organization.id;
  // MUT-1975: a quote is never in a VAT report (PCN874 also reads its own types only).
  const [issued, expenses] = await Promise.all([store.issuing.inRange(organizationId, period.startDate, period.endDate).then((docs) => docs.filter((d) => isStatutoryDocType(d.docType) && !isNoMoneyDocType(d.docType))), expensesIn(store, organizationId, period)]);
  const vendorIds = [...new Set(expenses.flatMap((e) => (e.vendorId ? [e.vendorId] : [])))];
  const vendors = vendorIds.length > 0 ? await store.vendors.listByIds(organizationId, vendorIds) : [];
  const file = report.build({
    dealer: issuer.vatId,
    period,
    generatedOn: todayIn(profile.organization.timezone, now),
    issued: await withLateNumbers(store, organizationId, issuer.country, issued),
    expenses,
    vendorRegistrations: new Map(vendors.map((v) => [v.id, v.registrationNo])),
    vendorCountries: new Map(vendors.map((v) => [v.id, v.country])),
  });
  const createdAt = new Map(expenses.map((e) => [e.id, e.createdAt]));
  return { ...file, abroad: file.abroadExpenses.map(({ id, numbered }) => ({ id, numbered, createdAt: createdAt.get(id)! })) };
}
