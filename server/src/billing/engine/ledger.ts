import { addDays, addMonths, dayOf, daysBetween, firstOf, firstOfNextMonth, lastOf, monthOf, periodOf, startOfDay, type Day, type Month } from './contract/calendar.js';
import { SUITE_JURISDICTIONS } from './catalog.js';
import { rowFor, type JurisdictionTable } from './contract/jurisdictions.js';
import { setupFeeLine, UNITS, type App, type Catalog, type CatalogLine, type Interval, type Price } from './contract/catalog.schema.js';
import type { AccountCharges, AccountRole, AccountView, BillingAccount, BillTo, Charge, Claim, ComingFee, ComingLine, CountedLine, Covered, Discount, DiscountTaken, EngineEvent, EntitlementItem, EntitlementState, Entitlements, EntitlementSource, GivenPlan, Handover, Invoice, LastRequest, Line, LinePreview, LineStart, ManagerInvite, Money, MovedGrant, NewOrg, NewSetupFee, OrgDetails, OrgJurisdiction, OrgToday, Page, PaidOrg, PayerAnswer, PayerChange, PayerLink, PayerPreview, PayerRequest, PayerRequestView, PersonCover, PersonMovePlan, PlanGrant, SetupFee, SoldTo, StatementMonths, Subscription, SubscriptionStatus, WantedLine } from './contract/engine/types.js';

/**
 * MUT-2571: the billing rules (barmajiyat-platform docs/bar-123/plan.md §3 and §10), ported from the platform's reference
 * engine and checked by the same conformance suite. Pure: a part of the state in, the changed state out; no clock, no
 * store, no Stripe (`service.ts` has those). When anything throws, the caller drops the state.
 *
 * Every charge goes through `charge()`, which refuses a second row for one organization, line and month; Postgres refuses it again.
 *
 * Two modes. `schedule`: what a day or a count brings is written as `due` on a document, and the card is tried later
 * (`collected`). `step`: a person is waiting, so the card is assumed to pay and `taken` says what it must pay before any
 * of it is written.
 */
export const ENGINE_ERRORS = {
  VALIDATION_FAILED: 400, FORBIDDEN: 403,
  ACCOUNT_NOT_FOUND: 404, REQUEST_NOT_FOUND: 404, GRANT_NOT_FOUND: 404, FEE_NOT_FOUND: 404, DISCOUNT_NOT_FOUND: 404, PAYER_NOT_FOUND: 404, LINE_UNKNOWN: 404, LINE_NOT_FOUND: 404, INVOICE_NOT_FOUND: 404,
  PRICE_CHANGED: 409, ALREADY_GIVEN: 409, NO_PAYER: 409, NO_PAYMENT_METHOD: 409, NO_PRICE: 409, LINE_REQUIRES: 409, LINE_COVERED: 409, INTERVAL_KEPT: 409, PAUSED: 409,
  PAYMENT_FAILED: 409, PAYER_ENDING: 409, PAYER_NOT_PREVIOUS_OWNER: 409, NOTHING_TO_KEEP: 409, NOT_A_MANAGER: 409, PERIOD_OPEN: 409, ALREADY_CHARGED: 409,
  ORG_NOT_FOUND: 404, ORG_EXISTS: 409, SOLD_TO_MISSING: 409, JURISDICTION_LOCKED: 409, HAS_PAID_PLAN: 409, ALREADY_MOVED: 409, IDEMPOTENCY_CONFLICT: 409,
} as const;
export type EngineCode = keyof typeof ENGINE_ERRORS;
export class EngineError extends Error {
  constructor(readonly code: EngineCode, readonly extra: Record<string, string | string[]> = {}) { super(code); }
}

export interface EnginePerson { uid: string; email?: string }
export interface EngineRules {
  /** Day of the month the bill is charged: this month's flat lines and last month's counts. */
  chargeDay: number;
  /** Days after a failed charge until paid features go off (MTB3A's BILLING_RETRY_WINDOW_DAYS). */
  retryDays: number;
  /** The same before the business has had, and paid for, one whole calendar month: through the end of the next day (BAR-348). */
  firstRetryDays: number;
  /** Days after the claim month in which the client may choose a payer. */
  graceDays: number;
  requestDays: number;
  /** Days a person asked by email to be a manager has to sign in. */
  inviteDays: number;
  stopNoticeDays: number;
  /** Percent by bill-to country: the taxes that are live (MUT-2740: `startBillingEngine` gives them). None by default. Only a country whose row says we add the tax gets it. */
  vat: Record<string, number>;
  /** What a price is said in while nobody pays and the organization has no sold-to. */
  currency: string;
}
export const RULES: EngineRules = { chargeDay: 4, retryDays: 14, firstRetryDays: 2, graceDays: 14, requestDays: 14, inviteDays: 14, stopNoticeDays: 30, vat: {}, currency: 'ILS' };
const PAGE = 24;

export interface OwnLine {
  line: string;
  plan?: string;
  kind: 'flat' | 'per_unit';
  interval: Interval;
  since: Day;
  trialEndsOn?: Day;
  endsAt?: Day;
  /** What gave it its last day, when that wasn't its owner: the plan it needs, a plan that includes it, a given plan, or `next`, the plan that follows it. */
  endedWith?: string;
  /** Bought by the year, and charged by the month for the days between its trial and a new payer's plan. Kept after all, it goes by the year again. */
  yearly?: true;
  /** What is charged ahead, both days included. `monthly`: a yearly line charged at the month's price, because another account pays from the next. */
  paid?: Paid;
  /** Its owner had ended it for this day. It stays on, and is paid, until the plan of a new payer starts (BAR-350). */
  ownerEnd?: Day;
  /** Starts later, with the account that said yes to it: if that account doesn't become the payer after all, neither does this. */
  approvedBy?: string;
  /** Its owner had ended it for `endsAt`, and it goes on because that account, which pays later, said yes to it. */
  keptBy?: { accountId: string; endsAt: Day };
  /** A pack: how many are on, how many from next month, and what is charged ahead for them (`paid` is not used). */
  quantity?: number;
  /** How many from a later day: fewer from next month, or what a payer who starts then said yes to. */
  lower?: { quantity: number; from: Day; approvedBy?: string; /** What waited before they did. */ before?: { quantity: number; from: Day } };
  tranches?: Tranche[];
  /** Its owner ended it while it was stopped for want of payment: it is off from then, whatever is paid (BAR-371). */
  stopped?: true;
}
/** `n` of a pack, charged ahead to `to`. */
interface Tranche { n: number; to: Day }
/** `as`: the smaller plan whose price these days were paid at, its first day and the day they were charged from, which its price goes by, when it isn't the line's own (MUT-2886). */
interface Paid { from: Day; to: Day; monthly?: true; as?: { line: string; since: Day; on: Day } }
/** `kept`: by app that a bill keeps on (BAR-371), the day another bill turns it off, or null while none does. */
interface Unpaid { since: Day; readOnlyFrom: Day; kept?: Record<string, Day | null> }
/**
 * One unpaid bill's own days (BAR-369). `first`: no whole month was paid for yet. It isn't tried again by itself then, and a card that
 * is refused again turns everything off at once. `again`: another card was saved, and its answer isn't known yet.
 */
interface BillDays {
  since: Day; readOnlyFrom: Day; first?: true; again?: true;
  /** BAR-371: add-ons on the bill beside a plan paid by the year. Each stops alone. */
  alone?: string[];
  /** Something else is on it, so the organization's apps are off from its day, but for these: their plan is paid by the year. Absent with `alone`: nothing else is on it. Absent without: from before, and it turns everything off. */
  keeps?: string[];
}
const turnsAppsOff = (b: BillDays): boolean => b.keeps !== undefined || b.alone === undefined;
/** What nobody pays has no document: its days are kept under '', or `+` and the line or app they are for. */
const isNobodys = (bill: string): boolean => bill === '' || bill.startsWith('+');
/** What an add-on that goes was charged for, this month or later: bought again in those days, they aren't charged twice. */
const keepAhead = (org: OrgState, l: OwnLine, day: Day): void => {
  if ([...(l.paid ? [l.paid.to] : []), ...(l.tranches ?? []).map((t) => t.to)].some((to) => to >= firstOf(monthOf(day)))) (org.ahead ??= {})[l.line] = { ...(l.paid ? { paid: l.paid } : {}), ...(l.tranches ? { tranches: l.tranches } : {}) };
};
/** The first `n` of what is charged ahead, keeping what is paid furthest. */
const keep = (tranches: readonly Tranche[], n: number): Tranche[] => [...tranches].sort((a, b) => (a.to < b.to ? 1 : -1)).flatMap((t) => {
  const some = Math.min(t.n, n);
  n -= some;
  return some ? [{ ...t, n: some }] : [];
});
const bought = (tranches: readonly Tranche[] | undefined, day: Day): number => sum((tranches ?? []).filter((t) => t.to >= day).map((t) => t.n));
/** When and how the person's plan is paid. */
export type CoverTerms = Omit<PersonCover, 'app' | 'plan' | 'paidThrough'> & { /** Absent: the end of this month. */ paidThrough?: Day; /** Its last day, once it was ended. Not set because a payment failed. Never told. */ endsOn?: Day };
/** A plan the organization was given itself, moved from a person's grant. `charged`: its charges of this app when it moved. One more, and the move can't be undone. */
export interface OwnGrant extends PlanGrant { grantRef: string; charged: number; /** A plan an operator gave (BAR-350), one for each app: why, who, and the add-ons given with it. */ gift?: { reason: string; by: string; addOns: string[] } }
/** A plan somebody was given, over these organizations of the state. From today's facts on every load; never stored here. */
export interface GivenGrant extends PlanGrant {
  /** Whose it is, by their Barmajiyat uid. Absent: they have none, or the grant is the organization's own. Then nothing moves. */
  uid?: string;
  /** The person has, or had, a paid plan of MTB3A's own. */
  paid?: boolean;
  orgs: string[];
}
export interface OrgState {
  /** The last day whose work is done. */
  day: Day;
  links: PayerLink[];
  lines: OwnLine[];
  /** Per-unit lines that have ended: their last month is counted after it. */
  counted: OwnLine[];
  /** Apps whose trial this organization has used. */
  trials: string[];
  /** By app, the first day of its first plan with a first-year price. Ending and starting again keeps it. */
  began: Record<string, Day>;
  /** From today's person plans and grants on every load; never stored here. */
  covered: ({ app: string; plan: string } & CoverTerms)[];
  granted: { key: string; limits?: Record<string, number> }[];
  /** Kept after its last day: the person's grant doesn't come back over the organization. */
  planGrants: OwnGrant[];
  /** By app: a line that starts when its cover ends (BAR-201). `free`: ending it first leaves the business on a free plan. */
  planned: Record<string, { line: string; from: Day; free: boolean; /** Absent: a month. */ interval?: Interval; /** Bought beside a given plan, not planned by an operator (BAR-350). */ bought?: true; /** As on a line. */ approvedBy?: string; /** It waits for its payer's first day, so nothing is on between the cover and it. */ late?: true }>;
  /** By app, the last day of a trial the organization has elsewhere: a plan bought by then is free through it (MAL-1943). */
  trialLeft?: Record<string, Day>;
  /** By app, the operator's one-time setup fee. `month`: the earliest, then the one it was charged in. Kept: there is no second. */
  fees: Record<string, NewSetupFee & { charged: boolean }>;
  /** The first day paid features are off, after a planned line of an organization that isn't free was ended. */
  lapses?: Day;
  /** By app, the last day a person's own plan or grant was seen over it. Gone once what was beside it has its last day (BAR-417). */
  personOn?: Record<string, Day>;
  /** The plans its owner pays for that something else hides today, a grant or Malafat: only how long what is beside one goes on is read from them. From today's facts; never stored. */
  behind?: { app: string; plan: string; endsOn?: Day }[];
  handover?: { claimedOn: Day; graceEndsOn: Day };
  /** The day of each month it was claimed in. Kept: the month is counted after the handover is over. */
  claims: Record<Month, Day>;
  /**
   * From `bills`: the first refusal of what is open, and the day everything is off from. `paidOn`: what it was off for was paid that day,
   * before its days could pass. It is on again from that day, once they do. `next`: what is still unpaid, which counts from then.
   */
  pastDue?: Unpaid & { paidOn?: Day; next?: Unpaid };
  /** By open bill (its document, or '' for what nobody pays), its own days: set when it is first refused, never moved by another bill. */
  bills?: Record<string, BillDays>;
  /** By line that was off alone, or while another app stayed on, and was paid on a day that couldn't pass yet: that day. It is on from it, and charged for it once it does. */
  linesOn?: Record<string, Day>;
  /** By counted line and month, one it was off all through for want of payment and came back after: its count is free (BAR-372). Gone once it is counted. */
  closed?: Record<string, true>;
  /** By counted line that is off, the day it went off, where a bill that is now paid turned it off before the one that keeps it off (BAR-372). */
  wentOff?: Record<string, Day>;
  /** By charge that isn't paid yet, the day after the first whole calendar month it pays for (BAR-348). */
  whole?: Record<string, Day>;
  /** The day after the first whole calendar month that was paid for. */
  paidMonth?: Day;
  /** By add-on, what was charged ahead past the day it ended with its plan. Bought again in those days, they aren't charged twice. */
  ahead?: Record<string, Pick<OwnLine, 'paid' | 'tranches'>>;
  /** BAR-338: the operator's. Kept after its last day until it is taken back or replaced. */
  discount?: Discount;
  /** BAR-219: whose country is its jurisdiction, and who it is invoiced as unless a firm pays for it. Absent: from before. */
  soldTo?: SoldTo;
  /** Its first document was issued: the country can't change. */
  lockedOn?: Day;
  /** Changes of the jurisdiction so far. */
  jurisdiction?: number;
  /** By account and month (`billedKey`): who a bill of that month is made out to, where the country changed inside it. */
  billed?: Record<string, Named>;
  /** By app: the plan that ended while a bill was open. Until it is paid, ending a plan doesn't leave a free one. */
  unpaidPlans?: Record<string, string>;
  /** The last request was denied. One that ran out is still among the requests. */
  denied?: Day;
  paused: boolean;
  /** The day the operator paused it, for the entitlements' `since`. */
  pausedOn?: Day;
  /** By app, the last day of the plan or line that ran out last, kept after the line is gone (BAR-348). */
  ended?: Record<string, { lastDay: Day; lines: string[] }>;
  hadLines: boolean;
  quantities: Record<string, { quantity: number; digest: string; charged: boolean }>;
  version: number;
  /** The last entitlements answer, to notice a change. */
  seen: string;
}
/** `due`: written, and no card tried for it yet. Only `open` is a failed payment. The port knows `open` alone. */
export type DueStatus = 'due' | 'open' | 'paid';
/** `part`: 2 and up for a pack bought again in a month it was charged in. Every other line has one charge a month. */
export type OwnCharge = Omit<Charge, 'status'> & { status: DueStatus; part?: number };
export type OwnDocument = Omit<Invoice, 'status' | 'providerRef'> & {
  status: DueStatus | 'void';
  /** The payment that is trying it: nothing is added to it any more. */
  paymentId?: string;
  /** Open: try the card again, from this day. */
  tryOn?: Day;
  stripeInvoiceId?: string;
  /** The organization whose details `billTo` is. */
  billToOf?: string;
  /** MUT-2827: charged with it, from earlier bills too small to charge. Not in its total: each of those is its own bill. */
  carriedMinor?: number;
};
/** `carriedMinor` (MUT-2827): owed from bills too small to charge, and added to the next charge. */
export interface Account extends BillingAccount { stripeCustomerId: string | null; carriedMinor?: number }
/** On what is charged next: this much is added to it. The engine's contract doesn't have it yet; whoever doesn't know it drops it. */
export interface Carried { carriedMinor?: number }
const carriedOn = (account: Account | undefined): Carried => (account?.carriedMinor ? { carriedMinor: account.carriedMinor } : {});
export type OwnInvite = ManagerInvite & { accountId: string };
export interface State {
  accounts: Record<string, Account>;
  orgs: Record<string, OrgState>;
  requests: Record<string, PayerRequest>;
  invites: Record<string, OwnInvite>;
  /** The verified email each person last came with, lower case. */
  emails: Record<string, string>;
  /** By `grantRef`. */
  given: Record<string, GivenGrant>;
  charges: Record<string, OwnCharge>;
  invoices: Record<string, OwnDocument>;
  /** Written with the change that made them; sent after it. */
  events: EngineEvent[];
}
interface NewCharge { line: Pick<OwnLine, 'line'>; month: Month; amountMinor: number; currency: string; /** A pack that can be bought more than once. */ quantity?: number; counted?: { quantity: number; unitMinor: number; minimumMinor?: number; from: Day; to: Day; through?: Day }; /** The days it pays for. */ covers?: { from: Day; to: Day }; /** The rest of a month that was charged only to an earlier day. */ rest?: boolean }

const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);
export const emptyState = (): State => ({ accounts: {}, orgs: {}, requests: {}, invites: {}, emails: {}, given: {}, charges: {}, invoices: {}, events: [] });
export const emptyOrg = (day: Day): OrgState => ({ day, links: [], lines: [], counted: [], trials: [], began: {}, covered: [], granted: [], planGrants: [], planned: {}, fees: {}, paused: false, hadLines: false, claims: {}, quantities: {}, version: 0, seen: '[]' });
export const chargeKey = (c: Pick<Charge, 'orgId' | 'line' | 'month'> & { part?: number }): string => `${c.orgId}|${c.line}|${c.month}${(c.part ?? 1) > 1 ? `|${c.part}` : ''}`;

const lineOf = (c: Catalog, line: string): CatalogLine | null => c.apps.flatMap((a) => a.lines).find((l) => l.line === line) ?? null;
export const appOf = (line: string): App => line.slice(0, line.indexOf('.')) as App;
/** The price on offer on `day`, or null: the line isn't sold in that currency and interval. */
const priceAt = (c: Catalog, line: string, currency: string, interval: Interval, day: Day): Price | null =>
  lineOf(c, line)?.prices.find((p) => p.currency === currency && p.interval === interval && p.from <= day && day <= (p.to ?? '9999')) ?? null;
/** A bill-to, and the organization whose details it is (`of`): none for an account's own address. Closing either clears it. */
export interface Named { to: SoldTo; of?: string }
export const sameParty = (a: SoldTo, b: SoldTo): boolean =>
  a.legalName === b.legalName && a.taxNumber === b.taxNumber && a.address.country === b.address.country && a.address.line1 === b.address.line1 && a.address.city === b.address.city && a.address.postalCode === b.address.postalCode;
export const billedKey = (accountId: string, month: Month): string => `${accountId}|${month}`;
/** An account's own address without where the mail goes. */
export const addressOf = ({ email: _, ...to }: BillTo): SoldTo => to;
/** Nothing is owed on it, so it is paid whatever the card says: `due` only until its document is closed. */
const nothingOwed = (x: { totalMinor: number; status: string }) => x.status === 'due' && x.totalMinor === 0;
const portCharge = ({ part: _part, ...c }: OwnCharge): Charge => ({ ...c, status: c.status === 'paid' || nothingOwed(c) ? 'paid' : 'open' });
const portInvoice = ({ billToOf: _of, paymentId: _p, tryOn: _t, stripeInvoiceId, ...i }: OwnDocument): Invoice => ({ ...i, ...(stripeInvoiceId !== undefined ? { providerRef: stripeInvoiceId } : {}), status: nothingOwed(i) ? 'paid' : i.status === 'due' ? 'open' : i.status });
/** The only place an amount and its VAT are added. */
const withTotal = (amountMinor: number, taxMinor: number): Money => ({ amountMinor, taxMinor, totalMinor: amountMinor + taxMinor });
const sumOf = (xs: readonly { amountMinor: number; taxMinor: number }[]): Money => withTotal(sum(xs.map((x) => x.amountMinor)), sum(xs.map((x) => x.taxMinor)));
/** BAR-338: the only place a discount is taken off an amount. */
const lessBy = (amountMinor: number, percent: number): { amountMinor: number; discount: DiscountTaken } => {
  const off = Math.round((amountMinor * percent) / 100);
  return { amountMinor: amountMinor - off, discount: { percent, amountMinor: off } };
};
/** All that discounts took off a document's lines. */
export const discountOn = (lines: Invoice['lines']): number => sum(lines.map((l) => l.discount?.amountMinor ?? 0));
/** A stand-in card, so a dry run fails only for what a card wouldn't fix. */
const ANY_CARD = { brand: 'visa', last4: '0000', expMonth: 1, expYear: 2099 };
const share = (from: Day, period: { from: Day; to: Day }) => (daysBetween(from, period.to) + 1) / (daysBetween(period.from, period.to) + 1);
/** What a month with units costs: each at the price of one, or the month's minimum when that is more. `minimumMinor` only then. */
const countedAmount = (units: number, unitMinor: number, minimum = 0): { amountMinor: number; minimumMinor?: number } => (minimum > units * unitMinor ? { amountMinor: minimum, minimumMinor: minimum } : { amountMinor: units * unitMinor });
/** The day after the first whole calendar month in these days, if there is one. */
const afterWholeMonth = (d: { from: Day; to: Day }): Day | undefined => {
  const last = lastOf(monthOf(d.from.endsWith('-01') ? d.from : firstOfNextMonth(d.from)));
  return last <= d.to ? addDays(last, 1) : undefined;
};
const monthsIn = (from: Month, to: Month): number => (Number(to.slice(0, 4)) - Number(from.slice(0, 4))) * 12 + Number(to.slice(5)) - Number(from.slice(5)) + 1;
export const alive = (l: OwnLine, day: Day) => l.since <= day && (l.endsAt === undefined || l.endsAt >= day);
/** Days ahead a trial elsewhere may still run: a mistyped year would be free for ever. */
const MAX_TRIAL_LEFT = 90;
const boughtBy = (l: OwnLine): Interval => (l.yearly ? 'year' : l.interval);
/** Its last day comes from a given plan's (BAR-350) or a person's own (BAR-417), not from somebody ending it. */
const byGift = (l: OwnLine): boolean => /^(gift|person):/.test(l.endedWith ?? '');
/** An add-on whose last day comes from a plan's, not from its owner taking it off: until then it goes on, and is charged (BAR-375). */
const withAPlan = (l: OwnLine): boolean => !l.plan && l.endedWith !== undefined;
const trialing = (l: OwnLine, day: Day) => l.trialEndsOn !== undefined && day <= l.trialEndsOn;

/** What the organization still has to pay for on `day`. Once it paid, that is only what was left unpaid since, though its days wait (BAR-354). */
const owed = (org: OrgState, day: Day): Unpaid | undefined => (org.pastDue?.paidOn !== undefined && day >= org.pastDue.paidOn ? org.pastDue.next : org.pastDue);
/** The first day an app is off if nothing is paid: none for one whose plan is paid by the year, while nothing of its own is refused (BAR-371). */
const appFrom = (o: Unpaid | undefined, app: string): Day | undefined => { const kept = o?.kept?.[app]; return kept === undefined ? o?.readOnlyFrom : kept ?? undefined; };
/** The day the organization went off, or one app of it. */
const offSince = (org: OrgState, day: Day, app?: string): Day | undefined => { const o = owed(org, day), from = app === undefined ? o?.readOnlyFrom : appFrom(o, app); return from !== undefined && day >= from ? from : undefined; };
const aloneFrom = (org: OrgState, line: string): Day | undefined => Object.values(org.bills ?? {}).filter((b) => b.alone?.includes(line)).map((b) => b.readOnlyFrom).sort()[0];
/** A line that is off by itself, though its app isn't (BAR-371). */
export const aloneOff = (org: OrgState, line: string, day: Day): boolean => {
  const from = aloneFrom(org, line);
  return (from !== undefined && day >= from) || (org.linesOn?.[line] !== undefined && day < org.linesOn[line]) || org.lines.some((l) => l.line === line && l.stopped === true);
};
/** The day a line went off for want of payment, while it is off on `day`. None while it waits for its days to pass after it was paid (`linesOn`): that stretch is over. */
const lineSince = (org: OrgState, line: string, day: Day): Day | undefined => {
  const from = [offSince(org, day, appOf(line)), aloneFrom(org, line)].filter((d) => d !== undefined && d <= day).sort()[0];
  return from === undefined ? undefined : [from, org.wentOff?.[line] ?? from].sort()[0];
};
const lineOff = (org: OrgState, line: string, day: Day): boolean => offSince(org, day, appOf(line)) !== undefined || aloneOff(org, line, day);
const billOf = (org: OrgState, c: Pick<OwnCharge, 'invoiceId' | 'line'>): string => c.invoiceId ?? [`+${c.line}`, `+${appOf(c.line)}`].find((k) => org.bills?.[k]) ?? '';
/** Off for a bill nobody paid in time. A trial isn't on the bill yet, so it runs to its last day. */
const offBill = (org: OrgState, l: OwnLine, day: Day): boolean => offSince(org, day, appOf(l.line)) !== undefined && !trialing(l, day);

/** The plan of an app an organization has by its own line on `day`, and the last day of it when that is known. */
export function planByLine(org: OrgState, app: App, day: Day): { plan: string; lastDay: Day | null } | null {
  const l = org.lines.find((x) => x.plan !== undefined && appOf(x.line) === app && alive(x, day));
  if (!l || org.paused || offBill(org, l, day)) return null;
  const from = appFrom(owed(org, day), app), off = from && addDays(from, -1);
  return { plan: l.plan!, lastDay: [l.endsAt, off && l.trialEndsOn !== undefined && l.trialEndsOn > off ? l.trialEndsOn : off].filter((d) => d !== undefined).sort()[0] ?? null };
}

/** MUT-2813: the plan of an app on a bill nobody paid in time (`readOnlyFrom`): the organization has it still, read-only until it is paid. */
export function unpaidPlan(org: OrgState, app: App, day: Day): string | null {
  if (org.paused || offSince(org, day, app) === undefined) return null;
  const l = org.lines.find((x) => x.plan !== undefined && appOf(x.line) === app && alive(x, day));
  if (l) return offBill(org, l, day) ? l.plan! : null;
  return org.unpaidPlans?.[app] ?? null;
}

export interface LedgerOptions { state: State; now: Date; catalog: Catalog; newId: (prefix: string) => string; rules?: Partial<EngineRules>; jurisdictions?: JurisdictionTable;
  /** The organizations whose person plans and grants are in the state: only they can be compared with what was told last. */
  known?: ReadonlySet<string>;
  /** MUT-2860: organizations that are never charged and never off for a bill, whatever lines they have. */
  exempt?: (orgId: string) => boolean }

export class Ledger {
  private s: State;
  private readonly at: Date;
  private readonly catalog: Catalog;
  private readonly newId: (prefix: string) => string;
  private readonly rules: EngineRules;
  private readonly table: JurisdictionTable;
  private readonly known: ReadonlySet<string>;
  private readonly exempt: (orgId: string) => boolean;
  mode: 'schedule' | 'step' = 'schedule';
  /** Payments are closed: a month's count is kept and nothing is charged for it, then or later. */
  free = false;
  /** What the card must pay for this step, by charge key. Always on one document. */
  readonly taken = new Set<string>();
  /** MUT-2885: of `taken`, the last month a charge pays for, when it pays past its own. */
  readonly takenTo = new Map<string, Month>();
  /** The document this step's charges are on. */
  private stepDocument: string | undefined;

  constructor(o: LedgerOptions) {
    this.s = o.state;
    this.at = o.now;
    this.catalog = o.catalog;
    this.newId = o.newId;
    this.rules = { ...RULES, ...o.rules };
    this.table = o.jurisdictions ?? SUITE_JURISDICTIONS;
    this.known = o.known ?? new Set();
    this.exempt = o.exempt ?? (() => false);
    for (const id of Object.keys(this.s.orgs)) if (this.exempt(id)) this.forgive(id);
  }
  get state(): State { return this.s; }

  // ─── Days ─────────────────────────────────────────────────────────────────

  private now(): Date { return this.at; }
  private today(): Day { return dayOf(this.at); }

  /** Does the work of every day since the last one done. */
  catchUp(ids: readonly string[]): void {
    for (const [id, org] of ids.flatMap((i) => (this.s.orgs[i] ? [[i, this.s.orgs[i]] as const] : [])))
      while (org.day < this.today()) {
        org.day = addDays(org.day, 1);
        this.runDay(id, org, org.day);
      }
    this.notice();
  }

  private runDay(id: string, org: OrgState, day: Day): void {
    for (const key of Object.keys(org.billed ?? {})) if (key.slice(key.indexOf('|') + 1) < monthOf(day)) delete org.billed![key];
    this.arrived(org, day);
    for (const app of Object.keys(org.planned)) {
      this.follow(id, org, app);
      // The cover is over and its payer starts later: from now on it is a line that waits for them, as any other.
      const late = org.planned[app]!;
      if (late.late && late.from > day && this.coverEnd(id, org, app, day) === null && this.priced(org, late)) {
        this.startPlanned(org, app, late);
        this.endBesideGift(org, app);
        continue;
      }
      // On its day it starts, unless the app is covered with no end, or nothing says what it costs: one business never holds up the rest.
      if (org.planned[app]!.from > day || (this.coverEnd(id, org, app, day) !== 'open' && this.priced(org, org.planned[app]!))) continue;
      delete org.planned[app];
      this.endBesideGift(org, app);
    }
    const started = Object.entries(org.planned).filter(([, p]) => p.from <= day).flatMap(([app, p]) => this.startPlanned(org, app, p));
    // A person's plan that is gone was on until yesterday: what was beside it isn't charged today.
    for (const app of new Set([...Object.keys(org.personOn ?? {}), ...org.covered.map((c) => c.app), ...org.lines.map((l) => appOf(l.line))])) {
      this.endBesidePerson(id, org, app, addDays(day, -1));
      // Kept while an add-on waits for its first day: that is looked at then.
      const waits = org.lines.some((l) => appOf(l.line) === app && !l.plan && l.since > day && this.cat(l.line).requires && !this.comesWithAPlan(l.line));
      if (org.personOn?.[app] !== undefined && org.personOn[app] < day && !waits) delete org.personOn[app];
    }
    org.counted.push(...org.lines.filter((l) => l.kind === 'per_unit' && l.endsAt !== undefined && l.endsAt < day));
    for (const l of org.lines.filter((x) => x.endsAt !== undefined && x.endsAt < day && x.since <= x.endsAt)) {
      const app = appOf(l.line), known = (org.ended ??= {})[app];
      if (!known || l.endsAt! > known.lastDay) org.ended[app] = { lastDay: l.endsAt!, lines: [l.line] };
      else if (l.endsAt === known.lastDay && !known.lines.includes(l.line)) known.lines.push(l.line);
    }
    if (org.pastDue) for (const l of org.lines) if (l.plan !== undefined && l.endsAt !== undefined && l.endsAt < day) (org.unpaidPlans ??= {})[appOf(l.line)] = l.plan;
    for (const l of org.lines) if (!l.plan && l.endsAt !== undefined && l.endsAt < day) {
      keepAhead(org, l, day);
    }
    org.lines = org.lines.filter((l) => l.endsAt === undefined || l.endsAt >= day);
    for (const l of org.lines) if (l.lower && l.lower.from <= day) {
      l.quantity = l.lower.quantity;
      l.tranches = keep(l.tranches ?? [], l.quantity);
      delete l.lower;
    }
    this.ownDays(id);
    for (const c of this.openCharges(id)) {
      const bill = c.invoiceId === null ? undefined : org.bills?.[c.invoiceId];
      if (bill && !bill.first && day <= bill.readOnlyFrom) this.s.invoices[c.invoiceId!]!.tryOn = day;
    }
    const on = Object.keys(org.linesOn ?? {}).filter((l) => org.linesOn![l]! <= day);
    if (on.length) {
      for (const l of on) delete org.linesOn![l];
      if (!Object.keys(org.linesOn!).length) delete org.linesOn;
      this.chargeDue(id, org, day, day, on);
    }
    if (org.pastDue?.paidOn === day) {
      delete org.pastDue.paidOn;
      this.paidUp(id, day);
      return;
    }
    if (org.paused || this.allOff(org, day)) return;
    const h = org.handover;
    if (h && day > h.graceEndsOn && !this.payerFor(org, monthOf(day))) {
      delete org.handover;
      this.chargeDue(id, org, day);
      // What nobody pays is off today. A bill an account was refused for before keeps its own day.
      for (const [bill, b] of Object.entries(org.bills ?? {})) if (isNobodys(bill) && b.readOnlyFrom > day) b.readOnlyFrom = day;
      this.daysToPay(id, day);
      return;
    }
    // Between a claim and the day its new owner must have chosen a payer, nothing is charged to nobody: that day, or the payer's first, it is.
    if (!this.inGrace(org, day)) {
      for (const l of started) if (l.kind === 'flat' && !lineOff(org, l.line, day)) this.chargeFlat(id, l, day, day);
      for (const l of org.lines) if (l.kind === 'flat' && !started.includes(l) && !lineOff(org, l.line, day)) {
        const pack = this.cat(l.line).pack, last = addDays(day, -1), paidTo = pack ? (l.tranches ?? []).map((t) => t.to).sort().at(-1) : l.paid?.to;
        // Its trial ended yesterday, or what it was charged to, inside a month, did: the plan was to end that day and goes on.
        if (paidTo === undefined ? l.trialEndsOn === last : paidTo === last && !day.endsWith('-01')) { if (pack) this.chargePack(id, l, day, day); else this.chargeFlat(id, l, day, day); }
      }
    }
    if (Number(day.slice(8)) === this.rules.chargeDay) this.chargeDue(id, org, day);
  }

  // ─── Charging ─────────────────────────────────────────────────────────────

  private org(id: string): OrgState {
    return (this.s.orgs[id] ??= emptyOrg(this.today()));
  }
  private linkOn(org: OrgState, day: Day): PayerLink | undefined { return org.links.find((l) => l.from <= day && (l.to === undefined || l.to >= day)); }
  private nextLink(org: OrgState, day: Day): PayerLink | undefined { return org.links.find((l) => l.from > day); }
  /** Who pays for a month: the last account whose link touches it (a link only starts inside a month nobody has paid). */
  private payerFor(org: OrgState, month: Month): PayerLink | undefined {
    return org.links.filter((l) => l.from <= lastOf(month) && (l.to === undefined || l.to >= firstOf(month))).at(-1);
  }
  private inGrace(org: OrgState, day: Day): boolean { return org.handover !== undefined && day <= org.handover.graceEndsOn && !this.payerFor(org, monthOf(day)); }
  private isOff(org: OrgState, day: Day): boolean { return offSince(org, day) !== undefined; }
  /** Off, and no app stays on. */
  private allOff(org: OrgState, day: Day): boolean { return this.isOff(org, day) && !Object.keys(owed(org, day)?.kept ?? {}).some((app) => offSince(org, day, app) === undefined); }
  /** What is off of its lines and setup fees. */
  private offLines(org: OrgState, day: Day): string[] { return [...org.lines.map((l) => l.line), ...Object.keys(org.fees).map((a) => setupFeeLine(a as App))].filter((l) => lineOff(org, l, day)); }
  private openCharges(orgId: string): OwnCharge[] { return Object.values(this.s.charges).filter((c) => c.orgId === orgId && c.status === 'open'); }

  private cat(line: string): CatalogLine {
    const l = lineOf(this.catalog, line);
    if (!l) throw new EngineError('LINE_UNKNOWN');
    return l;
  }
  /** A line keeps the price row of the day it started. */
  private row(l: Pick<OwnLine, 'line' | 'interval' | 'since'>, currency: string): Price {
    const p = priceAt(this.catalog, l.line, currency, l.interval, l.since);
    if (!p) throw new EngineError('NO_PRICE', { line: l.line });
    return p;
  }
  /** What a period of the line that starts on `on` costs. */
  private price(org: OrgState, l: Pick<OwnLine, 'line' | 'interval' | 'since'>, currency: string, on: Day): number {
    const p = this.row(l, currency);
    return p.firstYearMinor !== undefined && on < this.fullFrom(org, l) ? p.firstYearMinor : p.amountMinor;
  }
  /** The first period at the full price starts here: the first month that begins after twelve whole months, or a year's renewal. */
  private fullFrom(org: OrgState, l: Pick<OwnLine, 'line' | 'interval' | 'since'>): Day {
    const began = org.began[appOf(l.line)] ?? l.since;
    return firstOf(addMonths(monthOf(began), l.interval === 'year' || began.endsWith('-01') ? 12 : 13));
  }
  /** The first charge at the full price, for a line that is at its first-year price in the period from `on`. */
  private later(org: OrgState, l: OwnLine, currency: string, on: Day): { on: Day; amountMinor: number } | null {
    const p = this.row(l, currency);
    if (this.price(org, l, currency, on) === p.amountMinor) return null;
    const from = l.interval === 'month' ? this.fullFrom(org, l) : firstOf(addMonths(monthOf((l.paid ?? this.coverage(org, l, on).period).to), 1));
    return l.endsAt !== undefined && l.endsAt < from ? null : { on: this.chargeDayOf(monthOf(from)), amountMinor: p.amountMinor };
  }
  /** The tax we add ourselves, where the bill-to country's row says so and that tax is live. */
  private taxOf(amountMinor: number, to: SoldTo | undefined, day: Day): number {
    const row = to && rowFor(this.table, to.address.country, day);
    return row?.tax.addedBy === 'us' ? Math.round((amountMinor * (this.rules.vat[row.country] ?? 0)) / 100) : 0;
  }
  private currencyOf(org: OrgState): string {
    const link = org.links.at(-1);
    return (link && this.s.accounts[link.accountId]?.currency) ?? this.ownCurrency(org);
  }
  private ownCurrency(org: OrgState): string { return org.soldTo ? rowFor(this.table, org.soldTo.address.country, this.today()).currency : this.rules.currency; }

  // ─── Who is invoiced (port 0.15.0, BAR-219) ───────────────────────────────

  /** The organization itself; the paying firm while it pays for a client. One from before, with no sold-to: the account's address. */
  private billsTo(org: OrgState, link: PayerLink): SoldTo | undefined {
    const named = link.group !== undefined ? this.s.orgs[link.group.toLowerCase()] : org, account = this.s.accounts[link.accountId];
    // Without a name its owner was deleted: nobody is billed in a blank name.
    return named?.soldTo?.legalName ? named.soldTo : account && addressOf(account.billTo);
  }
  /** Who a bill made in `month` is for. */
  private billTo(org: OrgState, link: PayerLink | undefined, month: Month): SoldTo | undefined {
    return link && (this.kept(org, link, month)?.to ?? this.billsTo(org, link));
  }
  private kept(org: OrgState, link: PayerLink, month: Month): Named | undefined {
    const kept = org.billed?.[billedKey(link.accountId, month)];
    return kept?.to.legalName ? kept : undefined;
  }
  private named(orgId: string, link: PayerLink, month: Month): Named | undefined {
    const org = this.org(orgId), kept = this.kept(org, link, month), to = this.billsTo(org, link);
    if (kept || !to) return kept;
    const of = link.group?.toLowerCase() ?? orgId;
    return this.s.orgs[of]?.soldTo?.legalName ? { to, of } : { to };
  }
  /** A change of bill-to country, whatever causes it, holds from next month: what is still billed this month is billed as it was. */
  private fromNextMonth<T>(change: () => T): T {
    const month = monthOf(this.today());
    // Whoever pays for this month, and last month's payer, who still gets its count. On one account it is this month's that holds.
    const was = Object.entries(this.s.orgs).flatMap(([orgId, org]) => {
      const now = this.payerFor(org, month), before = this.payerFor(org, addMonths(month, -1));
      return [now, before?.accountId === now?.accountId ? undefined : before].flatMap((link) => { const named = link && this.named(orgId, link, month); return link && named ? [{ org, link, named }] : []; });
    });
    const out = change();
    for (const { org, link, named } of was) if (this.billTo(org, link, month)?.address.country !== named.to.address.country) (org.billed ??= {})[billedKey(link.accountId, month)] = named;
    return out;
  }

  /** BAR-338: an amount charged on `day`, less the organization's discount when that day is within it. */
  private less(org: OrgState, amountMinor: number, day: Day): { amountMinor: number; discount?: DiscountTaken } {
    if (this.isExempt(org)) return lessBy(amountMinor, 100);
    const d = org.discount;
    return d && day <= d.until ? lessBy(amountMinor, d.percent) : { amountMinor };
  }

  private isExempt(org: OrgState): boolean { return Object.entries(this.s.orgs).some(([id, o]) => o === org && this.exempt(id)); }
  /** What was still to be paid, from before it was exempt, costs nothing. What a card is being asked for now waits for its answer. */
  private forgive(orgId: string): void {
    const org = this.s.orgs[orgId]!;
    for (const c of Object.values(this.s.charges)) {
      const doc = c.invoiceId === null ? undefined : this.s.invoices[c.invoiceId];
      if (c.orgId !== orgId || c.status === 'paid' || doc?.paymentId !== undefined) continue;
      this.costsNothing(c);
      if (doc) this.total(doc);
    }
    delete org.pastDue;
    delete org.bills;
    delete org.linesOn;
    delete org.wentOff;
    delete org.unpaidPlans;
  }
  private costsNothing(c: OwnCharge): void {
    const full = c.amountMinor + (c.discount?.amountMinor ?? 0);
    Object.assign(c, lessBy(full, 100), { taxMinor: 0, totalMinor: 0, status: 'paid' });
  }

  /** The only way a charge is made. */
  private charge(orgId: string, c: NewCharge, day: Day): OwnCharge {
    const at = { orgId, line: c.line.line, month: c.month };
    let part = 1;
    // A pack bought again in a month it was charged in is a second row, and so is the rest of a month that was charged to an earlier day; any other line has one.
    if (this.s.charges[chargeKey(at)] && !c.rest && !lineOf(this.catalog, c.line.line)?.pack) throw new EngineError('ALREADY_CHARGED');
    while (this.s.charges[chargeKey({ ...at, part })]) part++;
    const key = chargeKey({ ...at, part });
    const org = this.org(orgId);
    const link = this.payerFor(org, c.month);
    const account = link && this.s.accounts[link.accountId];
    const { amountMinor, discount } = this.less(org, c.amountMinor, day);
    const to = this.billTo(org, link, monthOf(day));
    // What a discount leaves nothing of needs no card, and nobody to pay it.
    const status: DueStatus = discount && amountMinor === 0 && (account === undefined || this.mode === 'step') ? 'paid' : account === undefined ? 'open' : this.mode === 'schedule' ? 'due' : account.paymentMethod !== null ? 'paid' : 'open';
    const made: OwnCharge = {
      orgId, line: c.line.line, month: c.month, accountId: account?.id ?? null, currency: c.currency,
      ...withTotal(amountMinor, this.taxOf(amountMinor, to, day)),
      ...(c.quantity !== undefined ? { quantity: c.quantity } : {}), ...c.counted, ...(discount ? { discount } : {}), status, invoiceId: null, ...(part > 1 ? { part } : {}),
    };
    this.s.charges[key] = made;
    if (link) this.invoice(made, link, day);
    if (status === 'paid' && account !== undefined) {
      this.taken.add(key);
      if (c.covers && monthOf(c.covers.to) > c.month) this.takenTo.set(key, monthOf(c.covers.to));
    }
    const whole = c.covers && afterWholeMonth(c.covers);
    if (whole) (org.whole ??= {})[key] = whole;
    if (status === 'paid') this.paidCharge(made);
    if (status === 'open') this.unpaid(orgId, made.invoiceId, day, made.line);
    return made;
  }

  /** A bill is refused on `day`: its days to pay, unless it has them. BAR-348: 14 once one whole month was paid for, and before that to the end of the next day. */
  private unpaid(orgId: string, invoiceId: string | null, day: Day, line = ''): void {
    const org = this.org(orgId), app = appOf(line), alone = invoiceId === null && this.besidePaidYear(orgId, org, line, day);
    // What nobody pays has no document. What stops alone has its own days then, and so has an app that was kept on.
    const bill = invoiceId ?? [`+${line}`, ...(alone ? [] : [`+${app}`])].find((k) => org.bills?.[k]) ?? (alone ? `+${line}` : org.bills?.['']?.keeps?.includes(app) ? `+${app}` : '');
    const known = org.bills?.[bill], mine = ((org.bills ??= {})[bill] ??= org.paidMonth !== undefined && org.paidMonth <= day ? { since: day, readOnlyFrom: addDays(day, this.rules.retryDays) } : { since: day, readOnlyFrom: addDays(day, this.rules.firstRetryDays), first: true });
    // BAR-371: what it turns off is known on the day it is first refused, and stays.
    if (invoiceId !== null && mine.since === day) {
      const lines = [...new Set(this.openCharges(orgId).filter((c) => c.invoiceId === invoiceId).map((c) => c.line))];
      const stop = lines.filter((l) => this.besidePaidYear(orgId, org, l, day)), rest = lines.filter((l) => !stop.includes(l)).map(appOf);
      if (stop.length) mine.alone = stop; else delete mine.alone;
      if (rest.length) mine.keeps = this.paidByTheYear(orgId, org, day).filter((a) => !rest.includes(a as App)); else delete mine.keeps;
    } else if (invoiceId === null) {
      if (alone) mine.alone = [...new Set([...(mine.alone ?? []), line])];
      else if (!mine.alone?.includes(line) && (!known || turnsAppsOff(known))) mine.keeps = (known ? known.keeps ?? [] : this.paidByTheYear(orgId, org, day)).filter((a) => a !== app);
    }
    this.daysToPay(orgId, day);
  }
  /** An add-on, and the plan it is beside is paid by the year, past `day`. */
  private besidePaidYear(orgId: string, org: OrgState, line: string, day: Day): boolean {
    const c = lineOf(this.catalog, line);
    return c?.plan === undefined && c?.requires !== undefined && this.paidByTheYear(orgId, org, day, c.requires).includes(appOf(line));
  }
  /** The apps whose plan (one of `plans`) is paid by the year, past `day` or to the month whose charge day is still to come, with nothing of theirs unpaid but add-ons. What a card is still being asked for isn't paid. */
  private paidByTheYear(orgId: string, org: OrgState, day: Day, plans?: readonly string[]): string[] {
    const unpaid = new Set(Object.values(this.s.charges).filter((c) => { const l = lineOf(this.catalog, c.line); return c.orgId === orgId && c.status !== 'paid' && (!l || l.plan !== undefined || l.requires === undefined); }).map((c) => appOf(c.line)));
    return org.lines.filter((p) => p.plan !== undefined && (!plans || plans.includes(p.line)) && alive(p, day) && p.interval === 'year' && p.paid !== undefined && !p.paid.monthly
      && (p.paid.to >= day || (addDays(p.paid.to, 1) === firstOf(monthOf(day)) && day < this.chargeDayOf(monthOf(day)))) && !unpaid.has(appOf(p.line))).map((p) => appOf(p.line));
  }
  /** What was unpaid before each bill had its own days (BAR-369) has those the organization had. */
  private ownDays(orgId: string): void {
    const org = this.org(orgId);
    if (!org.pastDue) return;
    const { since, readOnlyFrom } = org.pastDue.next ?? org.pastDue;
    for (const c of this.openCharges(orgId)) (org.bills ??= {})[billOf(org, c)] ??= { since, readOnlyFrom };
  }
  /** Something was paid: a plan that is now paid by the year stays on, and an add-on still unpaid beside it stops alone. It only ever turns off less (BAR-371). */
  private ease(orgId: string, day: Day): boolean {
    const org = this.org(orgId), paid = this.paidByTheYear(orgId, org, day), before = JSON.stringify(org.bills);
    for (const [bill, b] of Object.entries(org.bills ?? {})) {
      if (!b.keeps) continue;
      const lines = [...new Set(this.openCharges(orgId).filter((c) => billOf(org, c) === bill).map((c) => c.line))];
      const alone = lines.filter((l) => b.alone?.includes(l) || this.besidePaidYear(orgId, org, l, day)), rest = lines.filter((l) => !alone.includes(l)).map((l) => appOf(l) as string);
      if (alone.length) b.alone = alone;
      if (rest.length) b.keeps = [...new Set([...b.keeps, ...paid.filter((a) => !rest.includes(a))])];
      else if (alone.length) delete b.keeps;
    }
    return JSON.stringify(org.bills) !== before;
  }
  /** BAR-369: each bill still open has its own days, and the first read-only day of them counts, for each app (BAR-371). While an app stays off, it has been since the day it went off. It isn't on again while a new card's answer for another bill is awaited: a refusal may turn it off at once. */
  private daysToPay(orgId: string, day: Day): void {
    this.ownDays(orgId);
    const org = this.org(orgId), open = new Set(this.openCharges(orgId).map((c) => billOf(org, c)));
    for (const bill of Object.keys(org.bills ?? {})) if (!open.has(bill)) delete org.bills![bill];
    const bills = Object.values(org.bills ?? {}).filter(turnsAppsOff), since = bills.map((b) => b.since).sort()[0];
    if (!open.size) delete org.bills;
    const now = org.pastDue, waits = now?.paidOn !== undefined, before = waits ? now!.next : now;
    const firstOfThem = (of: BillDays[], was: Day | undefined): Day | undefined => { const first = of.map((b) => b.readOnlyFrom).sort()[0]; return first !== undefined && was !== undefined && was <= day && (first <= day || of.some((b) => b.again)) ? was : first; };
    // An app that was kept on has a day of its own for as long as something is unpaid: never the day another app went off.
    const first = firstOfThem(bills, before?.readOnlyFrom), apps = [...new Set([...bills.flatMap((b) => b.keeps ?? []), ...Object.keys(before?.kept ?? {})])];
    const kept = Object.fromEntries(apps.map((a) => [a, firstOfThem(bills.filter((b) => !b.keeps?.includes(a)), appFrom(before, a)) ?? null]));
    const left: Unpaid | undefined = since === undefined || first === undefined ? undefined : { since, readOnlyFrom: first, ...(apps.length ? { kept } : {}) };
    // Paid, and waiting for its days to pass: these are the days to pay from then on.
    if (waits) { if (left) now!.next = left; else delete now!.next; }
    else if (left) org.pastDue = left;
    else delete org.pastDue;
  }
  /** A charge was paid. Written on the organization: its older charges aren't in every call's state. A month that cost nothing doesn't count. */
  private paidCharge(c: OwnCharge): void {
    const org = this.org(c.orgId), key = chargeKey(c), from = org.whole?.[key];
    if (from === undefined) return;
    delete org.whole![key];
    if (c.amountMinor > 0 && (org.paidMonth === undefined || from < org.paidMonth)) org.paidMonth = from;
  }

  /**
   * The flat period starting on `from`: the rest of its month, and for a yearly line the eleven months after it. A yearly add-on
   * goes to the end of its plan's year. By the month, never past a last day that is known.
   */
  private coverage(org: OrgState, l: OwnLine, from: Day): { period: { from: Day; to: Day }; share: number } {
    const month = periodOf(from);
    // A pack is charged in full whatever the day, but for the rest of a month that was charged to an earlier day.
    const part = this.cat(l.line).pack && !(l.tranches ?? []).some((t) => t.to < from && monthOf(t.to) === monthOf(from)) ? 1 : share(from, month);
    if (l.interval === 'year') {
      const to = this.planYearEnd(org, l, from) ?? lastOf(addMonths(monthOf(from), 11));
      return { period: { from, to }, share: (monthsIn(monthOf(from), monthOf(to)) - 1 + part) / 12 };
    }
    if (l.endsAt === undefined || l.endsAt < from || l.endsAt >= month.to) return { period: { from, to: month.to }, share: part };
    return { period: { from, to: l.endsAt }, share: part - share(addDays(l.endsAt, 1), month) };
  }
  /** The last day of the year its plan is paid for, when that is a yearly plan paid past `from`. Otherwise both start a year together. */
  private planYearEnd(org: OrgState, l: OwnLine, from: Day): Day | undefined {
    const needs = l.plan ? undefined : this.cat(l.line).requires;
    if (!needs) return undefined;
    const ends = [
      ...org.lines.filter((p) => needs.includes(p.line) && p.interval === 'year' && !p.paid?.monthly).map((p) => p.paid?.to),
      ...org.covered.filter((c) => c.interval === 'year' && needs.includes(`${c.app}.${c.plan}`)).map((c) => c.paidThrough && lastOf(monthOf(c.paidThrough))),
    ].filter((to): to is Day => to !== undefined && to >= from && monthsIn(monthOf(from), monthOf(to)) <= 12);
    return ends.sort().at(-1);
  }
  /**
   * How the period from `from` is charged. A yearly line whose payer pays for that month and no later one, with the next payer
   * known, is charged by the month for it: the new account pays for the year from its first day (BAR-350).
   */
  private due(org: OrgState, l: OwnLine, from: Day): OwnLine {
    const link = this.payerFor(org, monthOf(from));
    // A yearly pack that ends with its plan before the year is over goes by the month, unless the year costs less (BAR-375).
    if (l.interval === 'year' && this.cat(l.line).pack && l.endsAt !== undefined && this.coverage(org, l, from).period.to > l.endsAt) {
      const currency = (link && this.s.accounts[link.accountId]?.currency) ?? this.currencyOf(org), month: OwnLine = { ...l, interval: 'month' };
      if (priceAt(this.catalog, l.line, currency, 'month', l.since) && this.price(org, month, currency, from) * monthsIn(monthOf(from), monthOf(l.endsAt)) <= this.price(org, l, currency, from)) return month;
    }
    if (l.interval !== 'year' || link?.to === undefined || monthOf(link.to) !== monthOf(from) || !org.links.some((k) => k.from > link.to!)) return l;
    const currency = this.s.accounts[link.accountId]!.currency;
    return priceAt(this.catalog, l.line, currency, 'month', l.since) ? { ...l, interval: 'month' } : l;
  }
  private chargeFlat(orgId: string, l: OwnLine, from: Day, day: Day): void {
    const org = this.org(orgId);
    if (l.plan && org.covered.some((c) => c.app === appOf(l.line))) return;
    const as = this.due(org, l, from), { period, share: part } = this.coverage(org, as, from);
    const link = this.payerFor(org, monthOf(from));
    const currency = (link && this.s.accounts[link.accountId]?.currency) ?? this.currencyOf(org);
    this.charge(orgId, { line: l, month: monthOf(from), amountMinor: Math.round(this.price(org, as, currency, from) * part), currency, covers: period, rest: l.paid !== undefined && l.paid.to < from }, day);
    l.paid = { ...period, ...(as !== l ? { monthly: true as const } : {}) };
  }
  /** What is on of a pack and not charged ahead on `from`: all of it in full. */
  private chargePack(orgId: string, l: OwnLine, from: Day, day: Day): void {
    const org = this.org(orgId);
    const have = bought(l.tranches, from), n = (l.quantity ?? 1) - have;
    if (n <= 0) return;
    const as = this.due(org, l, from), { period, share: part } = this.coverage(org, as, from);
    const link = this.payerFor(org, monthOf(from));
    const currency = (link && this.s.accounts[link.accountId]?.currency) ?? this.currencyOf(org);
    this.charge(orgId, { line: l, month: monthOf(from), amountMinor: Math.round(this.price(org, as, currency, from) * part) * n, currency, covers: period, ...(this.cat(l.line).many ? { quantity: n } : {}) }, day);
    l.tranches = [...(l.tranches ?? []).filter((t) => t.to >= from), { n, to: period.to }];
  }
  /** Every flat line whose paid days have run out, for this month. `from`: only the days from it (service was off before). `only`: these lines and nothing else. */
  private chargeDue(orgId: string, org: OrgState, day: Day, from?: Day, only?: readonly string[]): void {
    if (org.paused || this.inGrace(org, day)) return;
    const first = periodOf(day).from;
    for (const l of org.lines) {
      if (l.kind !== 'flat' || !alive(l, day) || trialing(l, day) || (l.paid && l.paid.to >= day) || lineOff(org, l.line, day) || (only && !only.includes(l.line))) continue;
      const starts = [first, l.since, l.trialEndsOn ? addDays(l.trialEndsOn, 1) : first, from ?? first, l.paid ? addDays(l.paid.to, 1) : first].sort().at(-1)!;
      // A pack that was taken off isn't renewed. One that will end with its plan is, until then.
      if (this.cat(l.line).pack) { if (l.endsAt === undefined || this.runsWithPlan(org, l, day)) this.chargePack(orgId, l, starts, day); continue; }
      this.chargeFlat(orgId, l, starts, day);
    }
    // A setup fee waits for a day somebody pays: on its own it never makes an organization unpaid for want of a payer.
    for (const [app, f] of Object.entries(org.fees)) {
      if (f.charged || day < this.chargeDayOf(f.month) || !this.payerFor(org, monthOf(day)) || lineOff(org, setupFeeLine(app as App), day) || (only && !only.includes(setupFeeLine(app as App)))) continue;
      Object.assign(f, { month: monthOf(day), charged: true });
      this.charge(orgId, { line: { line: setupFeeLine(app as App) }, month: f.month, amountMinor: f.amountMinor, currency: f.currency }, day);
    }
  }

  /** One document for each account and day; a firm's clients share the firm's, unless one is still billed to somebody else this month. A step has its own: it is paid at once. */
  private invoice(c: OwnCharge, link: PayerLink, day: Day): void {
    const account = this.s.accounts[link.accountId]!;
    const { to, of } = this.named(c.orgId, link, monthOf(day))!, row = rowFor(this.table, to.address.country, day);
    const joins = (i: OwnDocument) => i.accountId === account.id && i.issuedOn === day && i.status === 'due' && i.paymentId === undefined && i.currency === c.currency && sameParty(i.billTo, to) && (link.group !== undefined ? i.group === link.group : i.group === undefined && i.lines.some((l) => l.orgId === c.orgId));
    let inv = this.mode === 'step' ? this.s.invoices[this.stepDocument ?? ''] : Object.values(this.s.invoices).find(joins);
    if (!inv) {
      const id = this.id('inv');
      inv = this.s.invoices[id] = { id, accountId: account.id, ...(link.group !== undefined ? { group: link.group } : {}), period: monthOf(day), issuedOn: day, currency: c.currency, amountMinor: 0, taxMinor: 0, totalMinor: 0, status: 'due', issuer: row.issuedBy === 'mtb3a' ? 'mtb3a' : row.provider, billTo: to, ...(of !== undefined ? { billToOf: of } : {}), provider: row.provider, seller: row.seller, issuedBy: row.issuedBy, lines: [] };
      if (this.mode === 'step') this.stepDocument = id;
    }
    c.invoiceId = inv.id;
    this.total(inv);
  }
  private total(inv: OwnDocument): void {
    const rows = Object.values(this.s.charges).filter((c) => c.invoiceId === inv.id);
    if (!rows.length) { inv.status = 'void'; return; }
    inv.lines = rows.map((c) => ({ orgId: c.orgId, line: c.line, month: c.month, ...(c.quantity !== undefined ? { quantity: c.quantity } : {}), ...withTotal(c.amountMinor, c.taxMinor), ...(c.discount ? { discount: c.discount } : {}) }));
    Object.assign(inv, sumOf(rows));
    const off = discountOn(inv.lines);
    if (off > 0) inv.discountMinor = off;
    else delete inv.discountMinor;
    inv.status = rows.some((c) => c.status === 'due') ? 'due' : rows.some((c) => c.status === 'open') ? 'open' : 'paid';
  }

  /** A step: the card is taken to pay the organization's open charges, and the service is on again. */
  private settle(orgId: string, accountId: string, day: Day): boolean {
    if (this.s.accounts[accountId]!.paymentMethod === null) return false;
    const mine = this.openCharges(orgId).filter((c) => c.accountId === accountId);
    for (const c of mine) { c.status = 'paid'; this.paidCharge(c); this.taken.add(chargeKey(c)); }
    for (const id of new Set(mine.map((c) => c.invoiceId))) if (id) this.total(this.s.invoices[id]!);

    if (this.openCharges(orgId).length) return false;
    this.paidUp(orgId, day);
    return true;
  }
  private paidUp(orgId: string, day: Day): void { this.keepingClosed(orgId, day, () => this.takeUp(orgId, day)); }
  /**
   * BAR-372: what was off until `day` and is on again after `pay`: each month it was off all through is free, also when its count
   * comes later. Written the day it is paid, so it holds for days that can't pass yet too.
   */
  private keepingClosed(orgId: string, day: Day, pay: () => void): void {
    const counted = (): Map<string, Day | undefined> => { const org = this.org(orgId); return new Map([...org.lines, ...org.counted].filter((l) => l.kind === 'per_unit').map((l) => [l.line, lineSince(org, l.line, day)])); };
    const was = counted();
    pay();
    const org = this.org(orgId), now = counted();
    for (const [line, since] of was) {
      if (since === undefined) continue;
      const still = now.get(line);
      if (still !== undefined) { if (since < still) (org.wentOff ??= {})[line] = since; continue; }
      if (org.wentOff) delete org.wentOff[line];
      for (let m = since.endsWith('-01') ? monthOf(since) : addMonths(monthOf(since), 1); lastOf(m) < day; m = addMonths(m, 1)) (org.closed ??= {})[`${line}|${m}`] = true;
    }
  }
  private takeUp(orgId: string, day: Day): void {
    const org = this.org(orgId);
    const was = this.offLines(org, day);
    this.daysToPay(orgId, day);
    if (!org.pastDue) delete org.unpaidPlans;
    const still = this.offLines(org, day), back = was.filter((l) => !still.includes(l));
    if (back.length) this.chargeDue(orgId, org, day, day, back);
  }
  /** The card was tried for a document. Refused: its charges are open, and the days to pay start with the first refusal. */
  collected(documentId: string, paid: boolean): void { this.answered(documentId, paid, true); }
  /** `asked`: false when the operator closed the payment, so this is no answer of the card. */
  private answered(documentId: string, paid: boolean, asked: boolean): void {
    this.write(() => {
      const doc = this.s.invoices[documentId]!;
      const today = this.today();
      const rows = Object.values(this.s.charges).filter((c) => c.invoiceId === documentId);
      for (const orgId of new Set(rows.map((c) => c.orgId))) this.ownDays(orgId);
      // Nothing is owed for what a discount took all of, whatever the card says to the rest of the document.
      for (const c of rows) {
        c.status = paid || c.totalMinor === 0 ? 'paid' : 'open';
        if (c.status === 'open' && this.exempt(c.orgId)) this.costsNothing(c);
        if (c.status === 'paid') this.paidCharge(c);
      }
      delete doc.paymentId;
      delete doc.tryOn;
      this.total(doc);
      for (const orgId of new Set(rows.map((c) => c.orgId))) {
        if (rows.some((c) => c.orgId === orgId && c.status === 'open')) {
          this.unpaid(orgId, documentId, today);
          const bill = this.org(orgId).bills![documentId]!;
          // BAR-348: tried again before a whole month was ever paid for, and refused again: off at once.
          if (asked && bill.again && bill.readOnlyFrom > today) bill.readOnlyFrom = today;
          delete bill.again;
          // Off only for this answer, and it turned nothing off: as when a bill is paid.
          if (this.org(orgId).pastDue?.kept) this.partPaid(orgId, today);
          else if (this.org(orgId).pastDue && this.org(orgId).pastDue!.paidOn === undefined) this.paidNow(orgId, today);
          else this.keepingClosed(orgId, today, () => this.daysToPay(orgId, today));
        }
        else {
          const less = this.ease(orgId, today), { bills, pastDue } = this.org(orgId), bill = bills?.[documentId];
          if (less || pastDue?.kept || (bill && !turnsAppsOff(bill))) this.partPaid(orgId, today);
          else if (pastDue) this.paidNow(orgId, today);
        }
      }
    });
  }
  /**
   * MUT-2878: nothing is kept for a payment the operator closed. Its document is unpaid as after a refusal, but that wasn't
   * the card's answer: the card is asked once more from tomorrow, also where nothing else is tried again by itself (`first`, or off).
   */
  closed(documentId: string): void {
    // Nor was it the answer to another card that was saved meanwhile: only a refusal of that one turns everything off at once.
    this.answered(documentId, false, false);
    const doc = this.s.invoices[documentId]!;
    if (doc.status === 'open') doc.tryOn = addDays(this.today(), 1);
  }
  /**
   * A bill is paid. Another past its own day keeps everything off. Else, off until now, it is charged for today at once: not before the days until today have passed, and where today can't
   * be charged (one of its lines has no price, say) the payment holds and today waits with them (BAR-354).
   */
  private paidNow(orgId: string, today: Day): void { this.keepingClosed(orgId, today, () => this.paidToday(orgId, today)); }
  private paidToday(orgId: string, today: Day): void {
    const org = this.org(orgId);
    const left = this.openCharges(orgId).map((c) => org.bills?.[billOf(org, c)]).filter((b) => !b || turnsAppsOff(b));
    if (org.pastDue!.paidOn === undefined) {
      if (!this.isOff(org, today) || left.some((b) => !b || b.again || b.readOnlyFrom <= today)) { this.daysToPay(orgId, today); if (!org.pastDue) delete org.unpaidPlans; return; }
      if (org.day >= today) {
        const before = structuredClone(this.s);
        try { this.paidUp(orgId, today); return; }
        catch (err) { if (!(err instanceof EngineError)) throw err; this.s = before; }
      }
    }
    const waits = this.org(orgId);
    waits.pastDue!.paidOn ??= today;
    this.daysToPay(orgId, today);
    if (waits.day >= today) waits.day = addDays(today, -1);
  }
  /** A bill is paid, and not everything was off for it (BAR-371): what had stopped is on again, and charged for today as in `paidNow`. What stayed on goes on by its own days. */
  private partPaid(orgId: string, today: Day): void { this.keepingClosed(orgId, today, () => this.partPaidToday(orgId, today)); }
  private partPaidToday(orgId: string, today: Day): void {
    const org = this.org(orgId), before = structuredClone(this.s), was = this.offLines(org, today);
    if (org.day >= today) {
      try { this.paidUp(orgId, today); return; }
      catch (err) { if (!(err instanceof EngineError)) throw err; this.s = before; }
    }
    const waits = this.org(orgId);
    this.daysToPay(orgId, today);
    if (!waits.pastDue) delete waits.unpaidPlans;
    const still = this.offLines(waits, today), back = was.filter((l) => !still.includes(l));
    if (!back.length) return;
    waits.linesOn = { ...waits.linesOn, ...Object.fromEntries(back.map((l) => [l, today])) };
    if (waits.day >= today) waits.day = addDays(today, -1);
  }
  /** Another card: every open document of the account is tried again today. */
  cardSaved(accountId: string, method: BillingAccount['paymentMethod']): void {
    this.write(() => {
      this.s.accounts[accountId]!.paymentMethod = method;
      for (const i of Object.values(this.s.invoices)) if (i.accountId === accountId && i.status === 'open') i.tryOn = this.today();
      for (const c of Object.values(this.s.charges)) {
        if (c.accountId !== accountId || c.status !== 'open' || !this.s.orgs[c.orgId]) continue;
        this.ownDays(c.orgId);
        const bill = this.s.orgs[c.orgId]!.bills?.[billOf(this.s.orgs[c.orgId]!, c)];
        if (bill?.first) bill.again = true;
      }
    });
  }
  /** The new payer takes the open charges: same line and month, another account, another document. */
  private takeOver(orgId: string, link: PayerLink, day: Day): void {
    const account = this.s.accounts[link.accountId]!;
    for (const c of this.openCharges(orgId)) {
      const old = c.invoiceId ? this.s.invoices[c.invoiceId] : undefined;
      if (c.currency !== account.currency) {
        const org = this.org(orgId), l = org.lines.find((x) => x.line === c.line), on = firstOf(c.month);
        if (!l) throw new EngineError('NO_PRICE', { line: c.line });
        if (c.quantity !== undefined && c.unitMinor !== undefined) {
          c.unitMinor = this.price(org, l, account.currency, on);
          delete c.minimumMinor;
          Object.assign(c, countedAmount(c.quantity, c.unitMinor, this.row(l, account.currency).minimumMinor));
        } else c.amountMinor = Math.round(((c.amountMinor + (c.discount?.amountMinor ?? 0)) * this.price(org, l, account.currency, on)) / this.price(org, l, c.currency, on));
        // Above, the full amount in the new currency: the charge keeps the percent it was made with.
        if (c.discount) Object.assign(c, lessBy(c.amountMinor, c.discount.percent));
        c.currency = account.currency;
      }
      c.accountId = account.id;
      Object.assign(c, withTotal(c.amountMinor, this.taxOf(c.amountMinor, this.billTo(this.org(orgId), link, monthOf(day)), day)));
      this.invoice(c, link, day);
      if (old) this.total(old);
    }
  }

  // ─── Writes ───────────────────────────────────────────────────────────────

  private id(prefix: string): string { return this.newId(prefix); }

  /** One change, then the news of what it turned on or off. */
  private write<T>(fn: () => T): T {
    const out = fn();
    this.notice();
    return structuredClone(out);
  }
  private read<T>(fn: () => T): T { return structuredClone(fn()); }

  // ─── Accounts ─────────────────────────────────────────────────────────────

  private roleOn(a: Account | undefined, uid: string): AccountRole | null {
    return !a ? null : a.ownerUid === uid ? 'owner' : a.managers.includes(uid) ? 'manager' : null;
  }
  private account(id: string, uid: string, need: AccountRole = 'manager'): Account {
    const a = Object.hasOwn(this.s.accounts, id) ? this.s.accounts[id] : undefined;
    const role = this.roleOn(a, uid);
    if (!a || !role) throw new EngineError('ACCOUNT_NOT_FOUND');
    if (need === 'owner' && role !== 'owner') throw new EngineError('FORBIDDEN');
    return a;
  }
  private view(a: Account, uid: string): AccountView {
    const { stripeCustomerId: _, carriedMinor: _carried, ...account } = a;
    const today = this.today();
    const open = Object.values(this.s.charges).filter((c) => c.accountId === a.id && c.status === 'open');
    const paysFor = Object.entries(this.s.orgs).flatMap(([orgId, o]) =>
      o.links.filter((l) => l.accountId === a.id && (l.to === undefined || l.to >= today)).map((l): PaidOrg => ({
        orgId, from: l.from, ...(l.to !== undefined ? { to: l.to } : {}), live: o.lines.length > 0,
        status: open.some((c) => c.orgId === orgId) ? 'failed' : l.to !== undefined ? 'until' : 'paying',
        ...(l.to === undefined && l.from <= today ? { canStopOn: this.lastDayIfStopped(today) } : {}),
        ...(l.to !== undefined ? { canKeep: l.ending === 'stopped' } : {}),
      })));
    const since = open.flatMap((c) => { const org = this.s.orgs[c.orgId]; return (org && (org.bills?.[billOf(org, c)]?.since ?? owed(org, today)?.since)) ?? []; }).sort()[0];
    const role = this.roleOn(a, uid)!;
    const invites = Object.values(this.s.invites).filter((i) => i.accountId === a.id && this.waits(i)).map(({ id, email, expiresOn }) => ({ id, email, expiresOn }));
    return { ...account, role, ...this.sales(), ...(role === 'owner' ? { invites } : {}), paysFor, ...(open.length && since ? { unpaid: { currency: open[0]!.currency, since, ...sumOf(open), ...this.carriedOf(a.id) } } : {}) };
  }

  accounts(uid: string): AccountView[] { return this.read(() => Object.values(this.s.accounts).filter((a) => this.roleOn(a, uid)).map((a) => this.view(a, uid))); }
  accountFor(id: string, uid: string): AccountView { return this.read(() => this.view(this.account(id, uid), uid)); }
  /** How many organizations with a line each of the person's own accounts pays for. */
  holds(uid: string): { accounts: { id: string; paysFor: number }[] } {
    return this.read(() => ({ accounts: Object.values(this.s.accounts).filter((a) => a.ownerUid === uid).map((a) => ({ id: a.id, paysFor: this.view(a, uid).paysFor.filter((o) => o.live).length })).filter((a) => a.paysFor > 0) }));
  }
  createAccount(uid: string, b: { name: string; billTo: BillTo; currency: string }): AccountView {
    return this.write(() => {
      const id = this.id('ba');
      this.s.accounts[id] = { id, name: b.name, billTo: b.billTo, currency: b.currency, ownerUid: uid, managers: [], paymentMethod: null, stripeCustomerId: null };
      return this.view(this.s.accounts[id], uid);
    });
  }
  editAccount(id: string, uid: string, b: { name?: string | undefined; billTo?: BillTo | undefined }): AccountView {
    return this.write(() => {
      const a = this.account(id, uid, 'owner');
      if (b.name !== undefined) a.name = b.name;
      if (b.billTo !== undefined) this.fromNextMonth(() => { a.billTo = b.billTo!; });
      return this.view(a, uid);
    });
  }
  setManager(id: string, uid: string, manager: string, on: boolean): AccountView {
    return this.write(() => {
      const a = this.account(id, uid, 'owner');
      a.managers = a.managers.filter((m) => m !== manager);
      if (on && manager !== a.ownerUid) a.managers.push(manager);
      return this.view(a, uid);
    });
  }
  private waits(i: ManagerInvite): boolean { return i.expiresOn >= this.today(); }
  /** Who came, by their token: how the engine knows the email of the people on an account. An address has one person. */
  met(p: EnginePerson): void {
    const email = p.email?.toLowerCase();
    if (email === undefined) return;
    for (const [uid, e] of Object.entries(this.s.emails)) if (e === email) delete this.s.emails[uid];
    this.s.emails[p.uid] = email;
  }
  /** The same answer for any address, and nobody is a manager yet. Asked again while one waits, it is that one. */
  inviteManager(id: string, uid: string, b: { email: string }): { invite: ManagerInvite } {
    return this.write(() => {
      const a = this.account(id, uid, 'owner'), email = b.email.toLowerCase();
      const waiting = Object.values(this.s.invites).find((i) => i.accountId === id && i.email === email && this.waits(i));
      const invite = { id: waiting?.id ?? this.id('mi'), email, expiresOn: waiting?.expiresOn ?? addDays(this.today(), this.rules.inviteDays) };
      // Somebody on the account already: answered like anyone, and nothing is kept.
      if (![a.ownerUid, ...a.managers].some((on) => this.s.emails[on] === email)) this.s.invites[invite.id] = { ...invite, accountId: id };
      return { invite };
    });
  }
  withdrawManagerInvite(id: string, uid: string, inviteId: string): void {
    this.write(() => {
      this.account(id, uid, 'owner');
      const i = Object.hasOwn(this.s.invites, inviteId) ? this.s.invites[inviteId] : undefined;
      if (!i || i.accountId !== id || !this.waits(i)) throw new EngineError('REQUEST_NOT_FOUND');
      delete this.s.invites[inviteId];
    });
  }
  /** Every invite waiting for the person's verified email makes them a manager. Says nothing about which. */
  takeUpManagerInvites(p: EnginePerson): void {
    this.write(() => {
      for (const i of Object.values(this.s.invites)) {
        if (p.email === undefined || i.email !== p.email.toLowerCase() || !this.waits(i)) continue;
        const a = this.s.accounts[i.accountId]!;
        if (!this.roleOn(a, p.uid)) a.managers.push(p.uid);
        delete this.s.invites[i.id];
      }
    });
  }
  /** Only a manager can receive an account; the old owner stays on it as a manager. */
  giveAccount(id: string, uid: string, to: string): AccountView {
    return this.write(() => {
      const a = this.account(id, uid, 'owner');
      if (!a.managers.includes(to)) throw new EngineError('NOT_A_MANAGER');
      a.managers = [...a.managers.filter((m) => m !== to), uid];
      a.ownerUid = to;
      return this.view(a, uid);
    });
  }
  /** The account, for somebody who may save a card on it. */
  forCard(id: string, uid: string): Account { return this.read(() => this.account(id, uid)); }

  // ─── An organization's own details (port 0.15.0, BAR-219) ─────────────────

  /** The one way an organization starts: with who it is and who pays. */
  createOrg(orgId: string, uid: string, b: NewOrg): OrgDetails {
    return this.write(() => {
      const org = this.org(orgId);
      if (org.soldTo || org.links.length) throw new EngineError('ORG_EXISTS');
      // A firm may have paid for clients before it had details of its own: their bills change with it.
      this.fromNextMonth(() => this.keepSoldTo(orgId, org, b.soldTo));
      this.changePayer(orgId, uid, b.accountId, b.group);
      return this.details(orgId);
    });
  }
  /** Its owner's correction, or the first confirmation for an organization from before. */
  setSoldTo(orgId: string, soldTo: SoldTo): OrgDetails {
    return this.write(() => {
      const org = this.org(orgId);
      if (org.lockedOn && org.soldTo?.address.country !== soldTo.address.country) throw new EngineError('JURISDICTION_LOCKED');
      this.fromNextMonth(() => this.keepSoldTo(orgId, org, soldTo));
      return this.details(orgId);
    });
  }
  private keepSoldTo(orgId: string, org: OrgState, soldTo: SoldTo): void {
    const was = org.soldTo?.address.country;
    org.soldTo = soldTo;
    if (was === soldTo.address.country) return;
    org.jurisdiction = (org.jurisdiction ?? 0) + 1;
    this.s.events.push({ id: this.id('ev'), type: 'jurisdiction.changed', orgId, version: org.jurisdiction, at: this.now().toISOString() });
  }
  /** The app that issued the organization's first document says so. Said again, nothing changes. */
  documentIssued(orgId: string): OrgDetails {
    return this.write(() => {
      const org = this.org(orgId);
      if (!org.soldTo) throw new EngineError('SOLD_TO_MISSING');
      org.lockedOn ??= this.today();
      return this.details(orgId);
    });
  }
  orgDetails(orgId: string): OrgDetails { return this.read(() => this.details(orgId)); }
  private details(orgId: string): OrgDetails {
    const org = this.s.orgs[orgId];
    return { orgId, soldTo: org?.soldTo ?? null, ...(org?.lockedOn ? { lockedOn: org.lockedOn } : {}) };
  }
  /** The country of its own address. Whoever pays, or is invoiced, is not in it. */
  jurisdiction(orgId: string): OrgJurisdiction {
    return this.read(() => { const org = this.s.orgs[orgId]; return { orgId, version: org?.jurisdiction ?? 0, country: org?.soldTo?.address.country ?? null, confirmed: org?.soldTo !== undefined }; });
  }

  // ─── Who pays ─────────────────────────────────────────────────────────────

  payer(orgId: string): PayerAnswer {
    return this.read(() => {
      const s = this.subscriptionOf(orgId);
      const org = this.org(orgId);
      const link = this.linkOn(org, this.today());
      return { ...(s.payer && link ? { payer: { ...s.payer, from: link.from } } : {}), ...(s.nextPayer ? { nextPayer: s.nextPayer } : {}), ...(org.handover ? { handover: org.handover } : {}), ...(s.request ? { request: s.request } : {}), ...(s.lastRequest ? { lastRequest: s.lastRequest } : {}) };
    });
  }

  setPayer(orgId: string, uid: string, b: { accountId: string; group?: string | undefined }): PayerChange {
    return this.write(() => this.changePayer(orgId, uid, b.accountId, b.group));
  }
  private changePayer(orgId: string, uid: string, accountId: string, group?: string): PayerChange {
    const today = this.today();
    const account = this.account(accountId, uid);
    const org = this.org(orgId);
    const current = this.linkOn(org, today);
    this.callOffUnagreed(org, today, accountId);
    const open = this.openCharges(orgId);
    const coming = Object.values(org.planned);
    if ((org.lines.length || coming.some((p) => p.bought)) && account.paymentMethod === null) throw new EngineError('NO_PAYMENT_METHOD');
    for (const l of [...org.lines, ...coming.map((p) => this.plannedLine(p))]) this.row(l, account.currency);
    // The operator gave a setup fee in one currency, and nothing converts it.
    for (const [app, f] of Object.entries(org.fees)) if (!f.charged && f.currency !== account.currency) throw new EngineError('NO_PRICE', { line: setupFeeLine(app as App) });
    // A payer is chosen: how the last request ended is no longer news.
    delete org.denied;
    for (const r of Object.values(this.s.requests)) if (r.orgId === orgId && this.ranOut(r)) delete this.s.requests[r.id];

    if (current?.accountId === accountId) {
      if (current.ending === 'stopped' && account.ownerUid !== uid) throw new EngineError('PAYER_ENDING');
      org.links = org.links.filter((l) => l.from <= today);
      delete current.to;
      delete current.ending;
      this.fromNextMonth(() => { if (group !== undefined) current.group = group; else delete current.group; });
      delete org.handover;
      return { effectiveFrom: current.from };
    }

    org.links = org.links.filter((l) => l.from <= today);
    if (current && !open.length) {
      const last = periodOf(today).to;
      const from = addDays(last, 1);
      if (current.ending !== 'handover') Object.assign(current, { to: last, ending: 'changed' });
      org.links.push({ accountId, from, ...(group !== undefined ? { group } : {}) });
      delete org.handover;
      const later = this.startsLater(org, from);
      return { effectiveFrom: from, ...(later.length ? { lines: later } : {}) };
    }

    // Nobody pays, or this period is unpaid: the new account starts now and takes what is open.
    const wasOff = this.isOff(org, today);
    const wasGrace = this.inGrace(org, today);
    if (current) {
      // Replaced on their first day: what they said yes to stays, and is the new payer's.
      if (current.from === today) { org.links = org.links.filter((l) => l !== current); this.agreed(org, current.accountId); }
      else Object.assign(current, { to: addDays(today, -1), ending: 'changed' });
    }
    const link: PayerLink = { accountId, from: today, ...(group !== undefined ? { group } : {}) };
    org.links.push(link);
    delete org.handover;
    if (open.length) {
      this.takeOver(orgId, link, today);
      if (!this.settle(orgId, accountId, today)) throw new EngineError('PAYMENT_FAILED');
    } else if (wasGrace) this.chargeDue(orgId, org, today);
    if ((wasOff || wasGrace) && this.openCharges(orgId).length) throw new EngineError('PAYMENT_FAILED');
    return { effectiveFrom: today };
  }

  /** Lines paid ahead past `from` (a yearly line): the new account pays for each from the day after. */
  private startsLater(org: OrgState, from: Day): LineStart[] {
    return org.lines.flatMap((l) => (l.paid && l.paid.to >= from ? [{ line: l.line, from: addDays(l.paid.to, 1) }] : []));
  }
  /** What `setPayer` would answer and charge at once. Changes nothing; a missing card doesn't refuse it. */
  previewPayer(orgId: string, uid: string, b: { accountId: string; group?: string | undefined }): PayerPreview {
    return this.read(() => {
      const before = structuredClone(this.s);
      try {
        const a = this.account(b.accountId, uid);
        a.paymentMethod ??= ANY_CARD;
        this.mode = 'step';
        const had = new Set(Object.entries(this.s.charges).filter(([, c]) => c.status === 'paid' && c.accountId === a.id).map(([k]) => k));
        const change = this.changePayer(orgId, uid, b.accountId, b.group);
        const made = Object.entries(this.s.charges).filter(([k, c]) => c.orgId === orgId && c.accountId === a.id && c.status === 'paid' && !had.has(k)).map(([, c]) => c);
        return { effectiveFrom: change.effectiveFrom, lines: change.lines ?? [], ...(made.length ? { now: { currency: a.currency, ...sumOf(made), ...this.carriedOf(a.id) } } : {}) };
      } finally {
        this.s = before;
      }
    });
  }

  askPayer(orgId: string, uid: string, b: { email: string; lines?: WantedLine[] | undefined }): { request: { id: string; expiresAt: string } } {
    return this.write(() => {
      for (const l of b.lines ?? []) this.cat(l.line);
      delete this.org(orgId).denied;
      for (const r of Object.values(this.s.requests)) if (r.orgId === orgId) delete this.s.requests[r.id];
      const id = this.id('pr');
      const expiresAt = new Date(this.now().getTime() + this.rules.requestDays * 86_400_000).toISOString();
      this.s.requests[id] = { id, orgId, email: b.email.trim().toLowerCase(), lines: b.lines ?? [], askedBy: uid, expiresAt };
      return { request: { id, expiresAt } };
    });
  }
  private ranOut(r: PayerRequest): boolean { return r.expiresAt <= this.now().toISOString(); }
  private pending(r: PayerRequest | undefined): r is PayerRequest { return r !== undefined && r.expiresAt > this.now().toISOString(); }
  private request(orgId: string, id: string, email?: string): PayerRequest {
    const r = Object.hasOwn(this.s.requests, id) ? this.s.requests[id] : undefined;
    if (!this.pending(r) || r.orgId !== orgId || (email !== undefined && r.email !== email.toLowerCase())) throw new EngineError('REQUEST_NOT_FOUND');
    return r;
  }
  payerRequests(p: EnginePerson): PayerRequestView[] {
    return this.read(() => Object.values(this.s.requests).filter((r) => this.pending(r) && r.email === p.email?.toLowerCase()).map((r) => {
      const org = this.org(r.orgId);
      const waiting = r.lines.filter((w) => !org.lines.some((l) => l.line === w.line));
      const mine = Object.values(this.s.accounts).filter((a) => a.ownerUid === p.uid);
      return {
        id: r.id, orgId: r.orgId, askedBy: r.askedBy, expiresAt: r.expiresAt, ...this.sales(),
        lines: [...org.lines, ...waiting].map((l) => { const c = this.cat(l.line); const n = this.lastCount(org, l.line); return { line: l.line, ...(c.plan ? { plan: c.plan } : {}), kind: c.kind, ...(n !== undefined ? { quantity: n } : {}) }; }),
        first: mine.flatMap((a) => { const m = this.dryRun(p.uid, r, a.id); return m ? [{ accountId: a.id, currency: a.currency, ...m, ...this.carriedOf(a.id) }] : []; }),
      };
    }));
  }
  /** What approving would charge today; null when it would be refused for a reason other than a missing card. */
  private dryRun(uid: string, r: PayerRequest, accountId: string): Money | null {
    const before = structuredClone(this.s);
    try {
      const a = this.s.accounts[accountId]!;
      a.paymentMethod ??= ANY_CARD;
      this.mode = 'step';
      const had = new Set(Object.entries(this.s.charges).filter(([, c]) => c.status === 'paid').map(([k]) => k));
      this.accept(uid, r, accountId);
      const made = Object.entries(this.s.charges).filter(([k, c]) => c.orgId === r.orgId && c.accountId === accountId && !had.has(k)).map(([, c]) => c);
      return { ...sumOf(made), ...(sumOf(made).totalMinor > 0 ? carriedOn(a) : {}) };
    } catch (e) {
      if (e instanceof EngineError) return null;
      throw e;
    } finally {
      this.s = before;
    }
  }
  private accept(uid: string, r: PayerRequest, accountId: string): PayerChange {
    this.account(accountId, uid, 'owner');
    const change = this.changePayer(r.orgId, uid, accountId);
    // A payer who starts next month pays for nothing before it, so the waiting lines start with them.
    const today = this.today(), waits = change.effectiveFrom > today, org = this.org(r.orgId);
    // What whoever pays now said yes to is theirs, also on their first day.
    const payer = this.linkOn(org, today)?.accountId, theirs = (id: string | undefined): boolean => id === undefined || id === payer;
    for (const w of r.lines) {
      const app = appOf(w.line), was = org.lines.find((l) => l.line === w.line), booked = was && was.since > today && theirs(was.approvedBy);
      // Kept for whoever pays by now, it is kept.
      const kept = was?.keptBy && was.keptBy.accountId !== payer ? was.keptBy.endsAt : undefined;
      const end = kept ?? (was && was.since <= today && was.endedWith === undefined ? was.endsAt : was?.ownerEnd), planned = org.planned[app], lower = was?.lower;
      this.addLine(r.orgId, w, waits ? change.effectiveFrom : undefined);
      if (!waits) continue;
      for (const l of org.lines) if (l.line === w.line) {
        if (l.lower && l.lower !== lower) l.lower.approvedBy = accountId;
        if (l.since > today) { if (!booked) l.approvedBy = accountId; } else if (end !== undefined && (l.endsAt === undefined || (byGift(l) && l.endsAt > end))) l.keptBy = { accountId, endsAt: end };
      }
      const next = org.planned[app];
      if (next?.line === w.line && (planned?.line !== w.line || !theirs(planned.approvedBy))) next.approvedBy = accountId;
    }
    delete this.s.requests[r.id];
    return change;
  }
  approve(orgId: string, id: string, p: EnginePerson, accountId: string): PayerChange {
    return this.write(() => this.accept(p.uid, this.request(orgId, id, p.email ?? ''), accountId));
  }
  deny(orgId: string, id: string, p: EnginePerson): void { this.write(() => { delete this.s.requests[this.request(orgId, id, p.email ?? '').id]; this.org(orgId).denied = this.today(); }); }
  /** Denied, or run out with nobody answering. A request taken back by its asker leaves nothing. */
  private lastRequest(orgId: string, org: OrgState): LastRequest | undefined {
    if (org.denied) return { status: 'denied', on: org.denied };
    const old = Object.values(this.s.requests).find((r) => r.orgId === orgId && this.ranOut(r));
    return old && { status: 'expired', on: dayOf(new Date(old.expiresAt)) };
  }
  withdraw(orgId: string, id: string): void { this.write(() => { delete this.s.requests[this.request(orgId, id).id]; }); }

  private paidBy(orgId: string, uid: string): PayerLink {
    const link = this.linkOn(this.org(orgId), this.today());
    const role = link && this.roleOn(this.s.accounts[link.accountId], uid);
    if (!link || !role) throw new EngineError('PAYER_NOT_FOUND');
    if (role !== 'owner') throw new EngineError('FORBIDDEN');
    return link;
  }
  stopPaying(orgId: string, uid: string): PayerChange {
    return this.write(() => {
      const link = this.paidBy(orgId, uid);
      if (link.to === undefined) Object.assign(link, { to: this.lastDayIfStopped(this.today()), ending: 'stopped' });
      return { effectiveFrom: addDays(link.to!, 1) };
    });
  }
  /** The notice, then to the end of that month. */
  private lastDayIfStopped(today: Day): Day {
    const earliest = addDays(today, this.rules.stopNoticeDays);
    return addDays(earliest === firstOf(monthOf(earliest)) ? earliest : firstOfNextMonth(earliest), -1);
  }
  keepPaying(orgId: string, uid: string): PayerChange {
    return this.write(() => {
      const link = this.paidBy(orgId, uid);
      if (link.ending !== 'stopped') throw new EngineError('NOTHING_TO_KEEP');
      delete link.to;
      delete link.ending;
      return { effectiveFrom: link.from };
    });
  }
  /**
   * The account that paid on the claim day pays that month and no later one. Asked again for the same claim, also after the
   * month or after the client chose a payer, it gives the same answer.
   */
  handover(orgId: string, b: Claim): Handover {
    return this.write(() => {
      const org = this.org(orgId);
      const today = this.today();
      const day = b.claimedOn ?? today;
      // Yesterday: a claim late on a month's last day is told after midnight.
      if (day > today || (monthOf(day) !== monthOf(today) && day !== addDays(today, -1))) throw new EngineError('VALIDATION_FAILED', { fields: ['/body/claimedOn'] });
      const last = periodOf(day).to;
      const answer = { payerEndsOn: last, graceEndsOn: addDays(last, this.rules.graceDays) };
      const link = this.linkOn(org, day);
      const done = org.claims[monthOf(day)] === day && org.links.some((l) => l.ending === 'handover' && l.to === last && this.s.accounts[l.accountId]!.ownerUid === b.previousOwner);
      if (done) return answer;
      if (!link) throw new EngineError('NO_PAYER');
      if (this.s.accounts[link.accountId]!.ownerUid !== b.previousOwner) throw new EngineError('PAYER_NOT_PREVIOUS_OWNER');
      this.callOffUnagreed(org, day);
      org.links = org.links.filter((l) => l.from <= day);
      Object.assign(link, { to: last, ending: 'handover' });
      org.claims[monthOf(day)] = day;
      org.handover = { claimedOn: day, graceEndsOn: answer.graceEndsOn };
      return answer;
    });
  }

  // ─── Lines ────────────────────────────────────────────────────────────────

  putLine(orgId: string, w: WantedLine): Subscription {
    return this.write(() => { this.addLine(orgId, w); return this.subscriptionOf(orgId); });
  }
  private has(org: OrgState, line: string): boolean {
    const gift = this.giftOn(org, appOf(line), org.day);
    return (gift !== undefined && `${gift.app}.${gift.plan}` === line) || this.hasOwn(org, line);
  }
  /** Without what an operator gave. */
  private hasOwn(org: OrgState, line: string): boolean {
    return org.lines.some((l) => l.line === line && l.endsAt === undefined) || org.covered.some((c) => `${c.app}.${c.plan}` === line);
  }
  private missing(org: OrgState, c: CatalogLine): boolean { return c.requires !== undefined && !c.requires.some((r) => this.has(org, r)); }
  /** BAR-360: nothing it needs is on today, though a plan that starts later is: bought now, it would be charged and end tonight. Not beside another bought plan of the app that is on today (BAR-374). */
  private tooEarly(org: OrgState, c: CatalogLine): boolean {
    const today = this.today();
    return c.requires !== undefined && !c.requires.some((r) => {
      const gift = this.giftOn(org, appOf(r), today);
      return (gift !== undefined && `${gift.app}.${gift.plan}` === r) || org.covered.some((x) => `${x.app}.${x.plan}` === r) || org.lines.some((l) => alive(l, today) && (l.line === r || (l.plan && appOf(l.line) === appOf(r) && !trialing(l, today))));
    });
  }
  /** MUT-2827: what the account owes from small bills, or nothing. */
  owes(accountId: string | undefined): number { return (accountId !== undefined && this.s.accounts[accountId]?.carriedMinor) || 0; }
  private carriedOf(accountId: string | undefined): { carriedMinor?: number } { const n = this.owes(accountId); return n > 0 ? { carriedMinor: n } : {}; }
  /** The account a purchase of `line` is charged to: today's, or for a plan that waits for a given one, its first day's. */
  payingAccountId(orgId: string, line: string): string | undefined { return this.read(() => { const org = this.org(orgId); return this.linkOn(org, this.paysOn(orgId, org, line))?.accountId; }); }
  private paysOn(orgId: string, org: OrgState, line: string): Day {
    const app = appOf(line), today = this.today();
    const end = this.cat(line).plan && this.giftOn(org, app, today) ? this.coverEnd(orgId, org, app, today) : null;
    return end && end !== 'open' ? addDays(end.last, 1) : today;
  }
  private salesOpen: boolean | undefined;
  /** What the engine says of sales (BAR-341). `undefined`: nothing, as an older one. It only says it: the calls are the same. */
  setSales(open: boolean | undefined): void { this.salesOpen = open; }
  private sales(): { salesOpen?: boolean } { return this.salesOpen !== undefined ? { salesOpen: this.salesOpen } : {}; }
  /** What an organization may not add, whoever pays. */
  private checkLine(orgId: string, org: OrgState, w: WantedLine, day: Day): CatalogLine {
    const c = this.cat(w.line);
    if (w.plan !== undefined && w.plan !== c.plan) throw new EngineError('VALIDATION_FAILED', { fields: ['/body/plan'] });
    // A plan an operator gave to a last day can be bought beside it: it starts the day after (BAR-350).
    const gift = this.giftOn(org, appOf(c.line), day);
    if (c.plan && (gift ? typeof this.coverEnd(orgId, org, gift.app, day) !== 'object' : [...org.covered, ...this.grantsOn(orgId, org, day)].some((x) => x.app === appOf(c.line)))) throw new EngineError('LINE_COVERED');
    if (gift && [...(this.cat(`${gift.app}.${gift.plan}`).includes ?? []), ...gift.gift!.addOns].includes(c.line)) throw new EngineError('LINE_COVERED');
    if (org.lines.some((l) => l.endsAt === undefined && this.cat(l.line).includes?.includes(c.line))) throw new EngineError('LINE_COVERED');
    return c;
  }
  private giftOn(org: OrgState, app: string, day: Day): OwnGrant | undefined { return org.planGrants.find((g) => g.gift && g.app === app && (g.until === undefined || g.until >= day)); }
  /** When nothing covers the app any more, from `day` on: the last day of the grant that lasts longest. `open`: one has no end, or a person's plan pays. */
  private coverEnd(orgId: string, org: OrgState, app: string, day: Day): { last: Day } | 'open' | null {
    const ends = this.grantsOn(orgId, org, day).filter((g) => g.app === app).map((g) => g.until);
    if (ends.includes(undefined) || org.covered.some((c) => c.app === app)) return 'open';
    const last = (ends as Day[]).sort().at(-1);
    return last === undefined ? null : { last };
  }
  /**
   * What waits for the cover to end starts the day after the last of it, whichever grant that is, looked at again on the day. While
   * the app is covered with no end it keeps its day, and is dropped only if that is still so then. Then the add-ons beside a given
   * plan follow.
   */
  private follow(orgId: string, org: OrgState, app: string): void {
    const end = this.coverEnd(orgId, org, app, org.day);
    const p = org.planned[app];
    if (end && end !== 'open' && p) {
      const after = addDays(end.last, 1), first = p.approvedBy === undefined ? undefined : org.links.find((l) => l.accountId === p.approvedBy && l.from > org.day)?.from;
      p.from = first !== undefined && first > after ? first : after;
      if (p.from > after) p.late = true; else delete p.late;
    }
    this.endBesidePerson(orgId, org, app, org.day);
    this.endBesideGift(org, app);
    this.byMonth(org);
  }
  /** Whether the line that waits has a price for whoever pays on its day, and for a payer already chosen for later. */
  private priced(org: OrgState, p: { line: string; from: Day; interval?: Interval }): boolean {
    const payers = this.payersFrom(org, p.from).map((a) => a.currency);
    // Only the stand-in of a price asked for with nobody paying: its currency is that price's, not this line's.
    if (!payers.length && this.s.accounts[org.links.at(-1)?.accountId ?? '']?.ownerUid === '') return true;
    return (payers.length ? payers : [this.currencyOf(org)]).every((c) => priceAt(this.catalog, p.line, c, p.interval ?? 'month', p.from));
  }
  /** An operator moved what covers the app: the line that waits must have a price on its new day too. */
  private followPriced(orgId: string, org: OrgState, app: string): void {
    const was = org.planned[app]?.from;
    this.follow(orgId, org, app);
    const p = org.planned[app];
    if (p && p.from !== was && !this.priced(org, p)) throw new EngineError('NO_PRICE', { line: p.line });
  }
  /** BAR-350: a plan bought while one is given starts the day after the given one's last, and is charged then. Another takes its place. */
  private planAfterGift(orgId: string, org: OrgState, c: CatalogLine, w: WantedLine, day: Day): void {
    const app = appOf(c.line), end = this.coverEnd(orgId, org, app, day);
    if (!end || end === 'open') throw new EngineError('LINE_COVERED');
    const from = addDays(end.last, 1), was = org.planned[app];
    const interval = c.kind === 'per_unit' ? 'month' : w.interval ?? (was?.line === c.line ? was.interval : undefined) ?? 'month';
    // Booked already by whoever pays before: a later payer keeps its interval, as on a plan that is on.
    if (day > this.today() && was?.line === c.line && (was.approvedBy === undefined || was.approvedBy === this.linkOn(org, this.today())?.accountId) && interval !== (was.interval ?? 'month')) throw new EngineError('INTERVAL_KEPT');
    if (org.paused) throw new EngineError('PAUSED');
    // Whoever pays on that day.
    const account = this.payingAccount(org, from);
    if (account.paymentMethod === null) throw new EngineError('NO_PAYMENT_METHOD');
    if (this.openCharges(orgId).length) throw new EngineError('PAYMENT_FAILED');
    this.row({ line: c.line, interval, since: from }, account.currency);
    // One plan of an app waits at most: it takes the place of one that was to start with a new payer.
    org.lines = org.lines.filter((l) => !(l.plan && appOf(l.line) === app && l.since > this.today()));
    this.dropOrphans(org);
    org.planned[app] = { line: c.line, from, free: true, interval, bought: true };
  }
  /** BAR-349: a per-unit line that comes with a plan starts and ends with it and is neither bought nor ended alone. */
  private comesWithAPlan(line: string): boolean { return this.catalog.apps.some((a) => a.lines.some((l) => l.comesWith?.includes(line))); }
  /** The plan's own per-unit lines start the first day it is paid for (after a trial), unless they already run. */
  private attach(org: OrgState, c: CatalogLine, plan: OwnLine, notBefore?: Day): void {
    const first = plan.trialEndsOn ? addDays(plan.trialEndsOn, 1) : plan.since;
    // A plan kept after it was ended brings its line back from today (`notBefore`), never for days that have passed.
    const since = notBefore !== undefined && first < notBefore ? notBefore : first;
    for (const w of c.comesWith ?? []) if (!org.lines.some((l) => l.line === w && l.endsAt === undefined)) org.lines.push({ line: w, kind: 'per_unit', interval: 'month', since });
  }
  /** A per-unit line that hasn't started goes with the plan it was to come with. */
  private dropOrphans(org: OrgState): void {
    org.lines = org.lines.filter((l) => !(l.since > this.today() && this.comesWithAPlan(l.line) && !this.cat(l.line).requires!.some((r) => this.hasOwn(org, r))));
  }
  /** An add-on paid for alone that a plan just added includes isn't paid for twice: it ends with what is charged, or the day before the plan. */
  private endIncluded(org: OrgState, c: CatalogLine, plan: OwnLine): void {
    const today = this.today();
    // One that starts while the plan before still carries it runs until this one.
    org.lines = org.lines.filter((l) => !(c.includes?.includes(l.line) && l.since > today && l.since >= plan.since));
    // By what the plan includes, not by what is still on: an add-on its owner had ended may be gone by the time a held payment is finished.
    for (const line of c.includes ?? []) this.dropUnasked(org, line, today);
    for (const l of org.lines) if (c.includes?.includes(l.line)) {
      // Not charged yet this month: it ends today, before it is.
      const paidTo = this.cat(l.line).pack ? this.periodEnd(l, today) : l.paid && l.paid.to >= today ? l.paid.to : today;
      const before = addDays(plan.since, -1), to = paidTo > before ? paidTo : before;
      if (l.endsAt === undefined || byGift(l)) Object.assign(l, { endsAt: to, endedWith: `in:${c.line}` });
      // It was ending later, by its owner or with another plan: only the day changes.
      else if (l.endsAt > to) l.endsAt = to;
    }
  }
  /**
   * MUT-2885: a held payment is finished as of the day it was taken. What was charged for the add-on after that day, and waited
   * for the payment, was never asked and is in the plan: it goes. (A step taken today has nothing charged after it.)
   */
  private dropUnasked(org: OrgState, line: string, today: Day): void {
    for (const key of this.unasked(org, line, today)) {
      this.takeBack(org, key);
      for (const l of org.lines) if (l.line === line) delete l.paid;
    }
  }
  /** Charges of a line written after `today`, which only a step that is finished late can see, and whose card was never asked. */
  private unasked(org: OrgState, line: string, today: Day): string[] {
    return Object.entries(this.s.charges).filter(([, c]) => {
      const doc = c.invoiceId === null ? undefined : this.s.invoices[c.invoiceId];
      return c.status === 'due' && doc !== undefined && doc.paymentId === undefined && doc.issuedOn > today && c.line === line && this.s.orgs[c.orgId] === org;
    }).map(([key]) => key);
  }
  /**
   * MUT-2886: what was charged for this month under the app's other plans while the payment of `plan` was held, also a plan that is over by
   * now. `plan` pays for the month. Extra users already charged under another plan can't be put right here: it stays held, and is refunded.
   */
  private waitedFor(org: OrgState, plan: CatalogLine, today: Day): string[] {
    const app = appOf(plan.line), month = monthOf(today);
    const counted = Object.entries(org.quantities).some(([key, q]) => {
      const [line, of] = key.split('|') as [string, Month];
      return q.charged && of >= month && appOf(line) === app && !(plan.comesWith ?? []).includes(line);
    });
    if (counted) throw new Error('extra users of this month were charged under the plan before');
    return this.catalog.apps.flatMap((a) => a.lines).filter((l) => l.plan && appOf(l.line) === app && l.line !== plan.line)
      .flatMap((l) => this.unasked(org, l.line, today)).filter((key) => this.s.charges[key]!.month === month);
  }
  private takeBack(org: OrgState, key: string): void {
    const doc = this.s.invoices[this.s.charges[key]!.invoiceId!]!;
    delete this.s.charges[key];
    delete org.whole?.[key];
    this.total(doc);
  }
  /** `plan`, which was to include it, was called off or another took its place. A plan that ran and ended brings nothing back. */
  private freeIncluded(org: OrgState, plan: string): void {
    for (const l of org.lines) if (l.endedWith === `in:${plan}`) { delete l.endsAt; delete l.endedWith; }
  }
  /** What ended with a plan goes on. */
  private freeDependents(org: OrgState, plan: string): void {
    for (const l of org.lines) if (l.endedWith === plan) { delete l.endsAt; delete l.endedWith; }
  }
  /**
   * A yearly line that is charged again before its last day, and would be charged past it, is charged by the month until then: never
   * a year for what is about to end, unless the year costs less. Kept after all, it goes by the year again.
   */
  private byMonth(org: OrgState): void {
    for (const l of org.lines) {
      if (l.kind !== 'flat' || this.cat(l.line).pack) continue;
      if (l.endsAt === undefined) {
        if (l.yearly) { l.interval = 'year'; delete l.yearly; }
        continue;
      }
      // Decided again until a month of it is charged: a discount may have been given or taken back.
      if (l.yearly && !(l.paid && monthOf(l.paid.from) === monthOf(l.paid.to))) { l.interval = 'year'; delete l.yearly; }
      if (l.interval !== 'year') continue;
      const from = l.paid ? addDays(l.paid.to, 1) : l.trialEndsOn ? addDays(l.trialEndsOn, 1) : [l.since, periodOf(org.day).from].sort().at(-1)!;
      if (from > l.endsAt || this.coverage(org, l, from).period.to <= l.endsAt) continue;
      const currency = this.s.accounts[this.payerFor(org, monthOf(from))?.accountId ?? '']?.currency ?? this.currencyOf(org), month: OwnLine = { ...l, interval: 'month' };
      if (![currency, ...this.payersFrom(org, from, l.endsAt).map((a) => a.currency)].every((c) => priceAt(this.catalog, l.line, c, 'month', l.since))) continue;
      // What each way comes to, each charge less the discount of the day it is made.
      const cost = (x: OwnLine, d: Day) => this.less(org, Math.round(this.price(org, x, currency, d) * this.coverage(org, x, d).share), !l.paid && l.trialEndsOn && d === from ? d : [this.chargeDayOf(monthOf(d)), org.day].sort().at(-1)!).amountMinor;
      let months = 0;
      for (let d = from; d <= l.endsAt; d = firstOf(addMonths(monthOf(d), 1))) months += cost(month, d);
      if (months < cost(l, from)) Object.assign(l, { interval: 'month', yearly: true });
    }
  }
  /** Every line has a price for whoever pays while it runs, a payer already chosen for later too: found out now, not on the day it is charged. */
  private pricedForAll(org: OrgState): void {
    for (const l of org.lines) for (const a of this.payersFrom(org, l.since, l.endsAt)) this.row(l, a.currency);
    for (const p of Object.values(org.planned)) if (!this.priced(org, p)) throw new EngineError('NO_PRICE', { line: p.line });
  }
  /** Who pays from `from` to `to`, today or later. The stand-in of a price asked for with nobody paying buys nothing else. */
  private payersFrom(org: OrgState, from: Day, to?: Day): Account[] {
    const first = [from, this.today()].sort().at(-1)!;
    return org.links.filter((k) => (k.to === undefined || k.to >= first) && (to === undefined || k.from <= to)).map((k) => this.s.accounts[k.accountId]!).filter((a) => a.ownerUid !== '');
  }
  private payingAccount(org: OrgState, day: Day): Account {
    const link = this.linkOn(org, day);
    if (!link) throw new EngineError('NO_PAYER');
    return this.s.accounts[link.accountId]!;
  }

  private addLine(orgId: string, w: WantedLine, startOn?: Day): void {
    const org = this.org(orgId), app = appOf(w.line), today = this.today();
    const plans = () => org.lines.filter((l) => l.plan && appOf(l.line) === app && l.endsAt === undefined);
    const before = plans();
    this.addLineAlone(orgId, w, startOn);
    // Plans this one took the place of: an add-on that was ending only because one of them includes it goes on, if the new one doesn't.
    const gone = before.filter((l) => !org.lines.includes(l));
    for (const l of gone) this.freeIncluded(org, l.line);
    if (gone.length) for (const l of plans()) { this.endIncluded(org, this.cat(l.line), l); this.endDependents(org, l.line, today, today); }
    this.follow(orgId, org, app);
    this.pricedForAll(org);
  }
  /**
   * BAR-417: an add-on or a pack bought beside a person's own plan ends with it, unless a plan that follows needs it. A plan that is
   * gone with no day known before leaves it on for what is charged. Worked out again every day, and when something is bought.
   * One that waits for its first day is looked at that day, and never starts when nothing carries it.
   * `seen`: the last day it was on for sure when nothing carries it any more.
   */
  private endBesidePerson(orgId: string, org: OrgState, app: string, seen: Day): void {
    const day = org.day, mark = `person:${app}`, grants = this.grantsOn(orgId, org, day).filter((g) => g.app === app && !('gift' in g && g.gift));
    if (grants.length || [...org.covered, ...(org.behind ?? [])].some((c) => c.app === app && (c.endsOn === undefined || c.endsOn >= day))) (org.personOn ??= {})[app] = day;
    const was = org.personOn?.[app];
    for (const l of org.lines) {
      const needs = this.cat(l.line).requires;
      // What ended yesterday has ended: nothing gives it another period.
      if (l.endedWith === mark && l.endsAt! >= day) { delete l.endsAt; delete l.endedWith; }
      else if (was === undefined) continue;
      if (appOf(l.line) !== app || l.plan || !needs || l.endsAt !== undefined || l.since > day || this.comesWithAPlan(l.line) || this.giftOn(org, app, day)) continue;
      const last = this.carriedTo(org, app, needs, grants, day);
      if (last === 'open') continue;
      const paid = this.cat(l.line).pack ? (l.tranches ?? []).map((t) => t.to) : l.paid ? [l.paid.to] : [];
      Object.assign(l, { endsAt: last ?? [seen, ...paid].sort().at(-1)!, endedWith: mark });
    }
  }
  /** The last day one of these plans is on, each starting by the day after the one before it: a person's, a grant's or its own. `null`: none is on `day`. */
  private carriedTo(org: OrgState, app: string, needs: readonly string[], grants: readonly PlanGrant[], day: Day): Day | 'open' | null {
    const p = org.planned[app];
    const spans: { needed: boolean; from?: Day; to?: Day }[] = [
      ...[...org.covered, ...(org.behind ?? [])].filter((c) => c.app === app).map((c) => ({ needed: needs.includes(`${c.app}.${c.plan}`), ...(c.endsOn ? { to: c.endsOn } : {}) })),
      ...grants.map((g) => ({ needed: needs.includes(`${g.app}.${g.plan}`), ...(g.until ? { to: g.until } : {}) })),
      ...org.lines.filter((x) => x.plan && appOf(x.line) === app).map((x) => ({ needed: needs.includes(x.line), from: x.since, ...(x.endsAt ? { to: x.endsAt } : {}) })),
      ...(p ? [{ needed: needs.includes(p.line), from: p.from }] : []),
    ];
    let last: Day | null = null;
    for (let at = day; ;) {
      const on = spans.filter((x) => (x.from === undefined || x.from <= at) && (x.to === undefined || x.to >= at)), good = on.filter((x) => x.needed);
      if (good.some((x) => x.to === undefined)) return 'open';
      // Another plan of the app carries it only up to one that needs it (BAR-374).
      const ends = (good.length ? good : on).flatMap((x) => x.to ?? []);
      if (!ends.length) return last;
      const to = ends.sort().at(-1)!;
      if (good.length) last = to;
      at = addDays(to, 1);
    }
  }
  /**
   * BAR-350: an add-on or a pack bought beside a given plan goes on when a plan that follows needs it bought. Without one, or when
   * that plan includes it, it ends with the given plan, that same day, also when it was charged past it. Said as soon as it is known,
   * so the last month is charged only to that day. Worked out again whenever the plan's end or what follows changes.
   */
  private endBesideGift(org: OrgState, app: string): void {
    const gift = org.planGrants.find((g) => g.gift && g.app === app);
    if (!gift) return;
    const mark = `gift:${app}`;
    // What ended yesterday has ended: nothing gives it another period.
    for (const l of org.lines) if (l.endedWith === mark && l.endsAt! >= org.day) { delete l.endsAt; delete l.endedWith; }
    if (gift.until === undefined) return;
    const p = org.planned[app], after = addDays(gift.until, 1);
    const never = new Set<OwnLine>();
    for (const l of org.lines) {
      const needs = this.cat(l.line).requires;
      if (appOf(l.line) !== app || l.plan || !needs || l.endsAt !== undefined || this.comesWithAPlan(l.line)) continue;
      // A plan that is on and includes it is what it ended for: a smaller one booked after that brings nothing back.
      const waits = l.since > org.day, on = waits ? l.since : org.day;
      const inOne = org.lines.find((x) => x.plan && (alive(x, on) || x.endsAt === undefined) && this.cat(x.line).includes?.includes(l.line));
      // A plan that follows later than that, with a payer who starts then, leaves days with none: only what starts with it goes on.
      const first = waits ? l.since : after > org.day ? after : org.day;
      // Of two plans that follow each other, the one before carries it up to the next: long after the given plan, any bought one does (BAR-374).
      const upTo = (x: OwnLine) => org.lines.some((y) => y.plan && y !== x && (needs.includes(y.line) || (gift.until! < org.day && appOf(y.line) === app)) && alive(y, first) && y.endsAt !== undefined && addDays(y.endsAt, 1) >= x.since);
      const carries = (r: string) => (p?.line === r && (!p.late || p.from <= first)) || (this.hasOwn(org, r) && !org.lines.some((x) => x.line === r && x.since > first && !upTo(x)));
      if (!inOne && needs.some((r) => carries(r) && !this.cat(r).includes?.includes(l.line))) continue;
      // Nothing carries it on its first day, or what does includes it: it never starts.
      if (waits && (inOne || gift.until < l.since)) { never.add(l); continue; }
      const to = gift.until > org.day ? gift.until : org.day;
      Object.assign(l, { endsAt: to, endedWith: inOne ? `in:${inOne.line}` : mark });
    }
    org.lines = org.lines.filter((l) => !never.has(l));
  }
  private addLineAlone(orgId: string, w: WantedLine, startOn?: Day): void {
    const org = this.org(orgId);
    const today = this.today();
    const day = startOn ?? today;
    const c = this.checkLine(orgId, org, w, day);
    const app = appOf(c.line);

    if (w.quantity !== undefined && !c.many) throw new EngineError('VALIDATION_FAILED', { fields: ['/body/quantity'] });
    if (this.comesWithAPlan(c.line) && !org.lines.some((l) => l.line === c.line && l.endsAt === undefined)) {
      if (this.missing(org, c)) throw new EngineError('LINE_REQUIRES', { line: c.requires![0]!, lines: c.requires! });
      throw new EngineError('LINE_COVERED');
    }
    const gift = c.plan ? this.giftOn(org, app, day) : undefined;
    if (gift) return this.planAfterGift(orgId, org, c, w, day);
    // One plan of an app: this one takes the place of one that waits for the cover to end.
    if (c.plan) delete org.planned[app];
    // One that ended today, stopped for want of payment, is over: for a later day it is bought new (BAR-371).
    if (day > today) for (const l of org.lines.filter((x) => x.line === c.line && x.stopped)) { keepAhead(org, l, today); org.lines = org.lines.filter((x) => x !== l); }
    if (c.pack) return this.addPack(orgId, org, c, w, day);
    const mine = org.lines.find((l) => l.line === c.line);
    if (mine && w.interval !== undefined && w.interval !== boughtBy(mine)) throw new EngineError('INTERVAL_KEPT');
    if (mine && mine.endsAt === undefined) { delete mine.keptBy; return; }
    if (!c.plan && w.interval === 'year' && !mine && !this.missing(org, c) && !this.byTheYear(org, c)) throw new EngineError('INTERVAL_KEPT');
    // A plan that is on and includes it, also one with a last day: it isn't paid for twice.
    if (!c.plan && org.lines.some((l) => alive(l, day) && this.cat(l.line).includes?.includes(c.line))) throw new EngineError('LINE_COVERED');
    // An add-on whose plan is ending can't be kept past it.
    if (mine && this.missing(org, c)) throw new EngineError('LINE_REQUIRES', { line: c.requires![0]!, lines: c.requires! });
    if (mine) {
      const again = mine.stopped === true;
      // Ended while it was stopped for want of payment, it is over: wanted again the same day, it is bought again and charged from today (BAR-371).
      if (again) {
        if (org.paused) throw new EngineError('PAUSED');
        if (this.payingAccount(org, today).paymentMethod === null) throw new EngineError('NO_PAYMENT_METHOD');
        if (this.openCharges(orgId).length) throw new EngineError('PAYMENT_FAILED');
      }
      this.goesOn(org, c, mine);
      if (again) {
        this.chargeDue(orgId, org, today, today, [c.line]);
        if (this.openCharges(orgId).length) throw new EngineError('PAYMENT_FAILED');
      }
      return;
    }

    if (org.paused) throw new EngineError('PAUSED');
    const account = this.payingAccount(org, day);
    if (account.paymentMethod === null) throw new EngineError('NO_PAYMENT_METHOD');
    if (this.openCharges(orgId).length) throw new EngineError('PAYMENT_FAILED');
    const plans = org.lines.filter((l) => l.plan && appOf(l.line) === app);
    const current = c.plan ? plans.find((l) => alive(l, today)) : undefined;
    const interval = c.kind === 'per_unit' ? 'month' : ((current && boughtBy(current)) ?? w.interval ?? 'month');
    if (current && w.interval !== undefined && w.interval !== interval) throw new EngineError('INTERVAL_KEPT');
    const line: OwnLine = { line: c.line, ...(c.plan ? { plan: c.plan } : {}), kind: c.kind, interval, since: day };
    // Whoever already has a plan began on its first day; a plan that was dropped before its first day began nothing.
    if (c.plan && this.row(line, account.currency).firstYearMinor !== undefined && !(org.began[app]! <= today) && !(current && org.began[app])) {
      org.began[app] = current?.since ?? (c.trialDays && !org.trials.includes(app) ? addDays(day, c.trialDays) : c.trialDays && org.trialLeft?.[app]! >= day ? addDays(org.trialLeft![app]!, 1) : day);
    }
    const price = this.price(org, line, account.currency, day);
    if (this.missing(org, c) || (!c.plan && day <= today && this.tooEarly(org, c))) throw new EngineError('LINE_REQUIRES', { line: c.requires![0]!, lines: c.requires! });
    org.hadLines = true;

    if (current) {
      // One change waits at most: a second replaces the first.
      org.lines = org.lines.filter((l) => l === current || !plans.includes(l));
      this.giveBackEnd(org, current);
      this.wholeTrial(org, current);
      // It was ending only for the change this one replaces: so was what ended with it.
      if (current.endedWith === 'next') this.freeDependents(org, current.line);
      // A yearly plan charged by the month for now is compared and changed at the month's prices. The new one goes by the year from the next month.
      // MUT-2886: written since for this month. When the upgrade was paid, nothing was.
      const waited = startOn === undefined ? this.waitedFor(org, c, today) : [];
      const by = !waited.length && current.paid?.monthly && current.paid.to >= today ? { ...current, interval: 'month' as const } : current;
      const now = by.interval === interval ? price : this.price(org, { ...line, interval: by.interval }, account.currency, day);
      if (trialing(current, today) && day <= today) {
        if (current.trialEndsOn) line.trialEndsOn = current.trialEndsOn;
        org.lines = org.lines.filter((l) => l !== current);
      } else if (startOn === undefined && now > this.price(org, by, account.currency, day)) {
        this.upgrade(orgId, org, by, line, now, account, today, waited);
        org.lines = org.lines.filter((l) => l !== current);
      } else {
        // One that starts with a new payer never starts before them. The plan before it stays until then, unless its owner ended it.
        const last = this.periodEnd(current, today), before = addDays(day, -1), ended = current.endsAt !== undefined && current.endedWith === undefined;
        if (startOn !== undefined && trialing(current, day)) {
          // The rest of the trial is the new plan's, and it is charged the day after, as any trial is.
          current.endsAt = before;
          line.trialEndsOn = current.trialEndsOn!;
        } else {
          if (!ended) current.endsAt = startOn !== undefined && before > last ? before : last;
          const next = addDays(current.endsAt!, 1);
          line.since = startOn !== undefined && startOn > next ? startOn : next;
        }
        if (!ended) current.endedWith = 'next';
        else if (startOn !== undefined) this.stayUntil(org, current, before);
      }
      const replaced = !org.lines.includes(current), last = replaced ? addDays(line.since, -1) : current.endsAt!;
      org.lines.push(line);
      // Its per-unit line stops with it, also when its owner had ended it for later.
      for (const l of org.lines) if (this.cat(current.line).comesWith?.includes(l.line) && l.endsAt !== undefined && l.endsAt > last) l.endsAt = last;
      this.endDependents(org, current.line, last, replaced ? today : undefined);
      this.endIncluded(org, c, line);
      this.attach(org, c, line);
      return;
    }

    // One plan of an app: it takes the place of one that hasn't started.
    if (c.plan) { org.lines = org.lines.filter((l) => !plans.includes(l) || l.since <= today); this.dropOrphans(org); }
    org.lines.push(line);
    const trial = c.plan ? undefined : this.planTrial(org, c, day), ahead = c.plan ? undefined : org.ahead?.[c.line]?.paid;
    // Kept for the days it was paid for when this one starts after them.
    if (ahead && ahead.to >= firstOf(monthOf(day))) { line.paid = ahead; delete org.ahead![c.line]; }
    if (trial !== undefined && !line.paid) line.trialEndsOn = trial;
    else if (line.paid && line.paid.to >= day) { /* Charged for these days already. */ }
    else if (c.trialDays && !org.trials.includes(app)) {
      org.trials.push(app);
      line.trialEndsOn = addDays(day, c.trialDays - 1);
    } else if (c.trialDays && org.trialLeft?.[app]! >= day) line.trialEndsOn = org.trialLeft![app]!;
    else if (c.kind === 'flat' && day <= today) {
      // Beside a given plan whose last day is known, only up to that.
      if (c.plan) for (const key of this.waitedFor(org, c, today)) this.takeBack(org, key);
      if (!c.plan) this.endBesideGift(org, app);
      this.chargeFlat(orgId, line, day, today);
      if (this.openCharges(orgId).length) throw new EngineError('PAYMENT_FAILED');
    }
    this.endIncluded(org, c, line);
    this.attach(org, c, line);
  }
  /** BAR-350: an add-on is bought by the year only with a plan that is: beside one by the month, or one that was given, it goes by the month. */
  private byTheYear(org: OrgState, c: CatalogLine): boolean {
    return org.lines.some((l) => c.requires!.includes(l.line) && l.endsAt === undefined && boughtBy(l) === 'year') || org.covered.some((x) => x.interval === 'year' && c.requires!.includes(`${x.app}.${x.plan}`));
  }
  /** BAR-350: while its plan is on trial on `day`, an add-on is too, to the same last day. */
  private planTrial(org: OrgState, c: CatalogLine, day: Day): Day | undefined {
    return org.lines.find((l) => c.requires?.includes(l.line) && alive(l, day) && trialing(l, day))?.trialEndsOn;
  }
  /** BAR-350: a plan its owner ended stays on until the plan of a new payer starts, and is paid for, with what was to end with it. */
  private stayUntil(org: OrgState, plan: OwnLine, last: Day): void {
    const was = plan.endsAt!;
    if (was >= last) return;
    Object.assign(plan, { ownerEnd: was, endsAt: last, endedWith: 'next' });
    for (const l of org.lines) if (l.endedWith === plan.line && l.endsAt === was) l.endsAt = last;
    for (const w of this.cat(plan.line).comesWith ?? []) if (!org.lines.some((l) => l.line === w)) {
      org.lines.push({ line: w, kind: 'per_unit', interval: 'month', since: plan.trialEndsOn ? addDays(plan.trialEndsOn, 1) : plan.since, endsAt: last, endedWith: plan.line });
    }
  }
  /** The new payer's plan is called off or another takes its place: the plan before it ends when its owner had ended it, or with what is charged since. */
  private giveBackEnd(org: OrgState, plan: OwnLine): void {
    if (plan.ownerEnd === undefined) return;
    const was = plan.endsAt!, today = this.today();
    plan.endsAt = plan.ownerEnd >= today ? plan.ownerEnd : this.periodEnd(plan, today);
    delete plan.ownerEnd;
    delete plan.endedWith;
    for (const l of org.lines) if (l.endedWith === plan.line && l.endsAt === was) l.endsAt = plan.endsAt;
    org.lines = org.lines.filter((l) => l.endsAt === undefined || l.endsAt >= l.since);
  }
  /**
   * A pack goes by its plan's interval unless it is asked for by the month. More of it starts now and is charged now, each one in full; fewer, from next month.
   * Asked for again after it was ended and before its last day, it stays, and what is charged ahead isn't charged twice.
   */
  private addPack(orgId: string, org: OrgState, c: CatalogLine, w: WantedLine, day: Day): void {
    const today = this.today();
    const mine = org.lines.find((l) => l.line === c.line);
    const plan = org.lines.find((l) => c.requires!.includes(l.line) && l.endsAt === undefined);
    const interval = mine?.interval ?? w.interval ?? (plan && boughtBy(plan)) ?? org.covered.find((x) => c.requires!.includes(`${x.app}.${x.plan}`))?.interval ?? 'month';
    if (w.interval !== undefined && w.interval !== interval) throw new EngineError('INTERVAL_KEPT');
    if (!mine && interval === 'year' && !this.missing(org, c) && !this.byTheYear(org, c)) throw new EngineError('INTERVAL_KEPT');
    if (this.missing(org, c)) throw new EngineError('LINE_REQUIRES', { line: c.requires![0]!, lines: c.requires! });
    if (!mine && day <= today && this.tooEarly(org, c)) throw new EngineError('LINE_REQUIRES', { line: c.requires![0]!, lines: c.requires! });
    const quantity = w.quantity ?? mine?.quantity ?? 1;
    if (mine) {
      delete mine.endsAt;
      delete mine.stopped;
      delete mine.endedWith;
      delete mine.keptBy;
      const on = mine.quantity ?? 1;
      // Another payer's number is from the day they start: they pay for it, and nobody before.
      if (day > today && mine.since <= today) {
        if (quantity === on && !mine.lower) return;
        if (org.paused) throw new EngineError('PAUSED');
        const account = this.payingAccount(org, day);
        if (account.paymentMethod === null) throw new EngineError('NO_PAYMENT_METHOD');
        this.row(mine, account.currency);
        const before = mine.lower?.approvedBy !== undefined ? mine.lower.before : mine.lower;
        mine.lower = { quantity, from: day, ...(before ? { before } : {}) };
        return;
      }
      if (quantity < on && mine.since <= today && !trialing(mine, today)) { mine.lower = { quantity, from: firstOfNextMonth(today) }; return; }
      delete mine.lower;
      mine.quantity = quantity;
      if (quantity <= bought(mine.tranches, today) || mine.since > today || (trialing(mine, today) && quantity <= on)) return;
    }
    if (org.paused) throw new EngineError('PAUSED');
    const account = this.payingAccount(org, day);
    if (account.paymentMethod === null) throw new EngineError('NO_PAYMENT_METHOD');
    if (this.openCharges(orgId).length) throw new EngineError('PAYMENT_FAILED');
    const line: OwnLine = mine ?? { line: c.line, kind: c.kind, interval, since: day, quantity };
    this.row(line, account.currency);
    if (!mine) {
      const trial = this.planTrial(org, c, day), ahead = org.ahead?.[c.line]?.tranches;
      if (trial !== undefined) line.trialEndsOn = trial;
      if (ahead?.some((t) => t.to >= firstOf(monthOf(day)))) { line.tranches = ahead; delete org.ahead![c.line]; }
      org.lines.push(line);
    }
    if (day <= today && !trialing(line, today)) {
      this.chargePack(orgId, line, today, today);
      if (this.openCharges(orgId).length) throw new EngineError('PAYMENT_FAILED');
    }
  }
  /** A bigger plan starts now: the new price for the days left, less the old one's for the same days. The renewal day stays. */
  private upgrade(orgId: string, org: OrgState, from: OwnLine, to: OwnLine, price: number, account: Account, today: Day, waited: readonly string[]): void {
    for (const key of waited) this.takeBack(org, key);
    const paid: Paid | null = !waited.length && from.paid && from.paid.to >= today ? from.paid : null;
    // Nothing is paid ahead: it is charged as one that starts today, by the year for a whole year.
    // Another account pays from next month: this one pays the month's price, and never the year (BAR-350).
    const whole = { ...to, interval: from.interval }, as = this.due(org, whole, today), byMonth = !paid && as !== whole;
    const fresh = this.coverage(org, as, today), full = byMonth ? this.price(org, as, account.currency, today) : price;
    const left = paid ? this.leftOf(from, paid, today) : fresh.share;
    const credit = paid ? Math.round(this.price(org, { ...from, ...(paid.as ? { line: paid.as.line, since: paid.as.since } : {}) }, account.currency, paid.as?.on ?? paid.from) * left) : 0;
    this.charge(orgId, { line: to, month: monthOf(today), amountMinor: Math.max(0, Math.round(full * left) - credit), currency: account.currency, covers: { from: today, to: paid?.to ?? fresh.period.to } }, today);
    to.paid = { from: today, to: paid?.to ?? fresh.period.to, ...(paid?.monthly || byMonth ? { monthly: true as const } : {}) };
    // MUT-2886: a later month was charged under the smaller plan while this was held. It isn't charged again, and is worth what was paid for it.
    const later = from.paid && from.paid.from > today ? from.paid : undefined;
    // A year of the smaller plan isn't a year of the bigger one: it stays held, and is refunded.
    if (later && monthOf(later.from) !== monthOf(later.to)) throw new Error('a year was charged under the plan before');
    if (later) to.paid = { ...later, from: today, as: later.as ?? { line: from.line, since: from.since, on: later.from } };
    if (this.openCharges(orgId).length) throw new EngineError('PAYMENT_FAILED');
  }
  /** The part of an interval's price that the days from `day` on stand for. */
  private leftOf(l: OwnLine, paid: Paid, day: Day): number {
    if (l.interval === 'month') return share(day, periodOf(day));
    return share(day, { from: firstOf(addMonths(monthOf(paid.to), -11)), to: paid.to });
  }
  private periodEnd(l: OwnLine, today: Day): Day {
    if (trialing(l, today)) return l.trialEndsOn!;
    // A pack is taken off from the next month, however far ahead it is charged.
    if (this.cat(l.line).pack) return periodOf(today).to;
    return l.paid && l.paid.to >= today ? l.paid.to : periodOf(today).to;
  }
  /** An add-on that stopped alone for want of payment (BAR-371). */
  private stoppedAlone(org: OrgState, l: OwnLine, day: Day): boolean { const from = aloneFrom(org, l.line); return from !== undefined && day >= from; }
  /** One that is stopped ends the day its owner ends it, and doesn't come back when what is unpaid is paid (BAR-371). */
  private lastDayIfEnded(org: OrgState, l: OwnLine, today: Day): Day { return this.stoppedAlone(org, l, today) ? today : this.periodEnd(l, today); }
  /** BAR-375: its last day is its plan's, and that plan is still on. What is left over from a plan that was replaced isn't charged again. */
  private runsWithPlan(org: OrgState, l: OwnLine, day: Day): boolean { return byGift(l) || (withAPlan(l) && org.lines.some((p) => p.plan && p.line === l.endedWith && alive(p, day))); }
  /** An add-on that ends with its plan and whose owner can still end it sooner, or before this month of it is charged. */
  private canEndSooner(org: OrgState, l: OwnLine, today: Day): boolean {
    if (l.endsAt === undefined || l.since > today || this.comesWithAPlan(l.line) || !this.runsWithPlan(org, l, today)) return false;
    return this.lastDayIfEnded(org, l, today) < l.endsAt || (this.cat(l.line).pack === true && !trialing(l, today) && bought(l.tranches, today) < (l.quantity ?? 1));
  }
  /** What needs a plan that is going ends `on` that day with it. An add-on that is charged ahead past it stays for what is paid (`paidOn`: today, when the plan changes now). */
  private endDependents(org: OrgState, plan: string, on: Day, paidOn?: Day): void {
    const gone = paidOn !== undefined && !org.lines.some((l) => l.plan && l.line === plan && alive(l, paidOn));
    for (const l of org.lines) {
      // A given plan carries an add-on, never the per-unit line of a bought one.
      const c = this.cat(l.line);
      // BAR-375: its plan had been ended for later and is replaced today. Nothing charges the pack after that, so it isn't on after what is charged.
      if (gone && c.pack && l.endedWith === plan) l.endsAt = [l.endsAt!, [on, ...(l.since <= paidOn! ? [this.periodEnd(l, paidOn!)] : []), ...(l.tranches ?? []).map((t) => t.to)].sort().at(-1)!].sort()[0]!;
      if (l.endsAt !== undefined || !(this.comesWithAPlan(l.line) ? !c.requires!.some((r) => this.hasOwn(org, r)) : this.missing(org, c))) continue;
      const paidTo = paidOn !== undefined && l.since <= paidOn && !this.comesWithAPlan(l.line) ? this.periodEnd(l, paidOn) : on;
      Object.assign(l, { endsAt: paidTo > on ? paidTo : on, endedWith: plan });
    }
    // A line that would end before it began never was.
    org.lines = org.lines.filter((l) => l.endsAt === undefined || l.endsAt >= l.since);
  }

  /** The plan after it, which was to take over the rest of its trial, is called off: the trial is its own again, to its last day. */
  private wholeTrial(org: OrgState, plan: OwnLine): void {
    if (plan.trialEndsOn === undefined || plan.endsAt === undefined || plan.endsAt >= plan.trialEndsOn) return;
    const was = plan.endsAt;
    plan.endsAt = plan.trialEndsOn;
    for (const l of org.lines) if (l.endedWith === plan.line && l.endsAt === was) l.endsAt = plan.endsAt;
  }
  /** A plan's last day came forward: what ends with it does too, but for what is charged ahead. */
  private moveDependents(org: OrgState, plan: OwnLine): void {
    for (const l of org.lines) if (l.endedWith === plan.line && l.endsAt! > plan.endsAt!) {
      const to = [plan.endsAt!, ...(l.paid ? [l.paid.to] : [])].sort().at(-1)!;
      if (to < l.endsAt!) l.endsAt = to;
    }
  }

  // ─── A line that waits for the cover to end (port 0.9.0) ──────────────────

  private plannedLine(p: { line: string; from: Day; interval?: Interval }): OwnLine {
    const c = this.cat(p.line);
    return { line: c.line, ...(c.plan ? { plan: c.plan } : {}), kind: c.kind, interval: p.interval ?? 'month', since: p.from };
  }
  private startPlanned(org: OrgState, app: string, p: { line: string; from: Day; interval?: Interval; approvedBy?: string }): OwnLine[] {
    const c = this.cat(p.line);
    delete org.planned[app];
    if (org.lines.some((l) => l.plan && appOf(l.line) === app && (l.endsAt === undefined || l.endsAt >= p.from))) return [];
    const line = this.plannedLine(p);
    if (p.approvedBy !== undefined && p.from > org.day) line.approvedBy = p.approvedBy;
    org.lines.push(line);
    // From here on what it includes ended for it, no longer for the given plan: nothing bought later brings that back.
    for (const l of org.lines) if (l.endedWith === `gift:${app}` && c.includes?.includes(l.line)) l.endedWith = `in:${c.line}`;
    this.attach(org, c, line);
    org.hadLines = true;
    return [line];
  }
  /** Ends a planned line before its day. The cover stays to its last day, and nothing starts after it. */
  endPlanned(orgId: string, id: string): Subscription {
    return this.write(() => {
      const org = this.org(orgId);
      this.cat(id);
      const app = appOf(id), p = org.planned[app];
      if (p?.line !== id) throw new EngineError('LINE_NOT_FOUND');
      delete org.planned[app];
      if (!p.free) org.lapses = p.from;
      this.endBesideGift(org, app);
      this.byMonth(org);
      return this.subscriptionOf(orgId);
    });
  }
  private coveredOf(orgId: string, org: OrgState, today: Day, currency: string): Covered[] {
    const own = org.covered.map((c): Covered => ({ app: appOf(`${c.app}.`), plan: c.plan, coveredBy: 'person-plan' }));
    // Of two grants of one app, the one that lasts longest is what the page says.
    const given = new Map<string, PlanGrant>();
    for (const g of this.grantsOn(orgId, org, today)) {
      const was = given.get(g.app);
      if (!own.some((c) => c.app === g.app) && (!was || (was.until !== undefined && (g.until === undefined || g.until > was.until)))) given.set(g.app, g);
    }
    return [...own, ...[...given.values()].map((g): Covered => {
      // While the cover has no end, nothing is about to start.
      const next = g.until ? this.comingLine(org, g.app, currency) : undefined;
      return { app: g.app, plan: g.plan, coveredBy: 'grant', ...(g.until ? { until: g.until } : {}), ...(next ? { next } : {}) };
    })];
  }
  private comingLine(org: OrgState, app: string, fallback: string): ComingLine | undefined {
    const p = org.planned[app];
    if (!p) return undefined;
    const link = this.linkOn(org, p.from), account = link && this.s.accounts[link.accountId];
    const currency = account?.currency ?? fallback;
    const amountMinor = this.price(org, this.plannedLine(p), currency, p.from);
    return {
      line: p.line, plan: this.cat(p.line).plan!, ...(p.interval === 'year' ? { interval: p.interval } : {}), amountMinor, currency, from: p.from,
      ...(account ? { taxMinor: this.taxOf(amountMinor, this.billTo(org, link, monthOf(p.from)), p.from), payer: { accountId: account.id, name: account.name } } : {}),
    };
  }

  /** A line that was to end, kept after all. */
  private goesOn(org: OrgState, c: CatalogLine, mine: OwnLine): void {
    const today = this.today(), app = appOf(c.line);
    delete mine.endsAt;
    delete mine.stopped;
    delete mine.endedWith;
    delete mine.ownerEnd;
    delete mine.keptBy;
    mine.interval = boughtBy(mine);
    delete mine.yearly;
    if (c.plan) org.lines = org.lines.filter((l) => !(l.plan && l !== mine && appOf(l.line) === app));
    for (const l of org.lines) if (l.endedWith === c.line) { delete l.endsAt; delete l.endedWith; }
    if (c.plan) { this.endDependents(org, c.line, today, today); this.attach(org, c, mine, today); }
  }
  /**
   * What an account that was to pay later said yes to goes with it when it doesn't come: nobody else agreed to pay for it (BAR-350).
   * The plan before it goes on, or ends on the day its owner had chosen. Called before the links after `day` are dropped;
   * `staying` is who pays from now on.
   */
  private callOffUnagreed(org: OrgState, day: Day, staying?: string): void {
    const today = this.today();
    const gone = (id: string | undefined): boolean => id !== undefined && id !== staying && (org.links.some((l) => l.from > day && l.accountId === id) || !org.links.some((l) => l.accountId === id));
    for (const l of org.lines.filter((x) => x.since > today && gone(x.approvedBy))) {
      if (!org.lines.includes(l)) continue;
      const before = l.plan ? org.lines.find((x) => x.plan && x !== l && appOf(x.line) === appOf(l.line) && x.endedWith === 'next' && x.ownerEnd === undefined) : undefined;
      this.callOff(org, l);
      if (!before) continue;
      const { keptBy } = before;
      this.goesOn(org, this.cat(before.line), before);
      if (keptBy) before.keptBy = keptBy;
    }
    for (const l of [...org.lines]) if (l.keptBy && gone(l.keptBy.accountId)) {
      const { endsAt } = l.keptBy;
      delete l.keptBy;
      if ((l.endsAt !== undefined && !(withAPlan(l) && l.endsAt >= endsAt)) || !org.lines.includes(l)) continue;
      const given = withAPlan(l) ? l.endsAt! : undefined, on = endsAt >= today ? endsAt : this.periodEnd(l, today);
      delete l.endedWith;
      l.endsAt = given !== undefined && given < on ? given : on;
      this.endDependents(org, l.line, l.endsAt);
    }
    for (const l of org.lines) if (gone(l.lower?.approvedBy)) { const { before } = l.lower!; if (before) l.lower = before; else delete l.lower; }
    for (const [app, p] of Object.entries(org.planned)) if (gone(p.approvedBy)) { delete org.planned[app]; this.endBesideGift(org, app); }
    this.byMonth(org);
  }
  /**
   * What whoever pays now said yes to before is theirs, like anything a payer bought. From their second day: a claim of the day
   * before is told on the first, and takes them off.
   */
  private arrived(org: OrgState, day: Day): void {
    const payer = org.links.find((l) => l.from < day && (l.to === undefined || l.to >= day))?.accountId;
    if (payer !== undefined) this.agreed(org, payer);
  }
  private agreed(org: OrgState, payer: string): void {
    for (const l of org.lines) {
      if (l.approvedBy === payer) delete l.approvedBy;
      if (l.keptBy?.accountId === payer) delete l.keptBy;
      if (l.lower?.approvedBy === payer) delete l.lower.approvedBy;
    }
    for (const p of Object.values(org.planned)) if (p.approvedBy === payer) delete p.approvedBy;
  }
  /** A line that hasn't started never does. */
  private callOff(org: OrgState, l: OwnLine): void {
    const today = this.today();
    org.lines = org.lines.filter((x) => x !== l);
    // The plan before it has its last day already: what was to go on beside this one ends with that.
    const before = l.plan ? org.lines.find((x) => x.plan && appOf(x.line) === appOf(l.line) && x.endsAt !== undefined) : undefined;
    this.freeIncluded(org, l.line);
    if (before) {
      this.giveBackEnd(org, before);
      this.wholeTrial(org, before);
      this.endDependents(org, before.line, before.endsAt!);
    }
    else if (l.plan) {
      this.endBesideGift(org, appOf(l.line));
      this.endDependents(org, l.line, today, today);
    }
  }
  endLine(orgId: string, id: string): Subscription {
    return this.write(() => {
      const org = this.org(orgId);
      const today = this.today();
      this.cat(id);
      if (this.comesWithAPlan(id)) throw new EngineError('LINE_COVERED');
      const l = org.lines.find((x) => x.line === id);
      if (!l) throw new EngineError('LINE_NOT_FOUND');
      const stopped = this.stoppedAlone(org, l, today);
      if (l.since > today) this.callOff(org, l);
      else if (l.endsAt === undefined || l.endedWith !== undefined) {
        // Ended by its owner now: what had given it a last day no longer brings it back, and it is never later than that day.
        const on = this.lastDayIfEnded(org, l, today);
        if (l.endsAt === undefined || on < l.endsAt) l.endsAt = on;
        if (stopped) l.stopped = true;
        delete l.endedWith;
        delete l.ownerEnd;
        this.moveDependents(org, l);
        this.endDependents(org, l.line, l.endsAt);
        // Another account's plan starts later this way: until then this one is kept and paid for.
        const next = l.plan ? org.lines.find((x) => x.plan && x !== l && appOf(x.line) === appOf(l.line) && x.since > today) : undefined;
        if (next) this.stayUntil(org, l, addDays(next.since, -1));
      }
      this.byMonth(org);
      return this.subscriptionOf(orgId);
    });
  }

  /** `currency`: read only when nobody pays. The answer is then the price in it, before VAT, with no VAT and no total: nobody's country is known. */
  preview(orgId: string, w: WantedLine, currency?: string): LinePreview {
    const p = this.previewRaw(orgId, w, currency);
    return { ...p, ...this.carriedOf(this.payingAccountId(orgId, w.line)) };
  }
  private previewRaw(orgId: string, w: WantedLine, currency?: string): LinePreview {
    return this.read(() => {
      const today = this.today();
      const before = structuredClone(this.s);
      try {
        const org = this.org(orgId);
        // A plan bought beside a given one is paid for by whoever pays on its first day.
        const payday = this.paysOn(orgId, org, w.line), nobody = this.linkOn(org, payday) === undefined;
        if (nobody) {
          if (currency === undefined) throw new EngineError('NO_PAYER');
          const id = this.id('ba');
          this.s.accounts[id] = { id, name: '', billTo: { legalName: '', email: '', address: { country: '' } }, currency, ownerUid: '', managers: [], paymentMethod: ANY_CARD, stripeCustomerId: null };
          org.links.push({ accountId: id, from: payday });
        }
        const account = this.payingAccount(org, payday);
        account.paymentMethod ??= ANY_CARD;
        this.mode = 'step';
        const had = new Set(Object.keys(this.s.charges));
        this.addLine(orgId, w);
        const c = this.cat(w.line);
        const planned = org.planned[appOf(w.line)], coming = planned?.line === w.line && !org.lines.some((l) => l.line === w.line) ? planned : undefined;
        const line = coming ? this.plannedLine(coming) : org.lines.find((l) => l.line === w.line)!;
        const price = this.price(org, line, account.currency, line.since);
        const payer = this.linkOn(org, payday);
        const money = (amountMinor: number, day: Day = payday) => (nobody ? { amountMinor } : withTotal(amountMinor, this.taxOf(amountMinor, this.billTo(org, payer, monthOf(day)), day)));
        const made = Object.entries(this.s.charges).find(([k]) => !had.has(k))?.[1], minimum = this.row(line, account.currency).minimumMinor;
        if (line.kind === 'per_unit') return { currency: account.currency, chargedOn: this.chargeDayOf(addMonths(monthOf(line.since), 1)), ...money(0), nextFull: { on: this.chargeDayOf(addMonths(monthOf(line.since), 1)), ...money(price, this.chargeDayOf(addMonths(monthOf(line.since), 1))) }, ...(minimum !== undefined ? { minimum: money(minimum, this.chargeDayOf(addMonths(monthOf(line.since), 1))) } : {}) };
        const endsOn = line.endsAt !== undefined && byGift(line) ? { endsOn: line.endsAt } : {};
        if (c.pack) {
          if (line.trialEndsOn && !line.tranches?.length) {
            const from = addDays(line.trialEndsOn, 1), as = this.due(org, line, from), n = line.quantity ?? 1, covers = this.coverage(org, as, from), full = this.chargeDayOf(addMonths(monthOf(covers.period.to), 1));
            return { currency: account.currency, ...endsOn, chargedOn: from, ...money(Math.round(this.price(org, as, account.currency, from) * covers.share) * n, from), nextFull: { on: full, ...money(price * n, full) } };
          }
          const ahead = (line.tranches ?? []).map((t) => t.to).sort()[0] ?? periodOf(line.since).to;
          const count = line.lower?.quantity ?? line.quantity ?? 1;
          return { currency: account.currency, ...endsOn, chargedOn: made ? today : line.since, ...money(made?.amountMinor ?? 0), nextFull: { on: this.chargeDayOf(addMonths(monthOf(ahead), 1)), ...money(price * count, this.chargeDayOf(addMonths(monthOf(ahead), 1))) } };
        }
        const starts = line.trialEndsOn ? addDays(line.trialEndsOn, 1) : line.since;
        const as = this.due(org, line, starts), covered = line.paid ?? this.coverage(org, as, starts).period;
        const later = this.later(org, line, account.currency, starts);
        const first = made?.amountMinor ?? (line.paid ? 0 : Math.round(this.price(org, as, account.currency, starts) * this.coverage(org, as, starts).share));
        const chargedOn = made ? today : coming ? starts : starts > today && line.trialEndsOn === undefined ? this.chargeDayOf(monthOf(starts)) : starts;
        return { currency: account.currency, ...endsOn, chargedOn, ...money(first, chargedOn), nextFull: { on: this.chargeDayOf(addMonths(monthOf(covered.to), 1)), ...money(this.price(org, line, account.currency, addDays(covered.to, 1)), this.chargeDayOf(addMonths(monthOf(covered.to), 1))) },
          ...(later ? { later: { on: later.on, ...money(later.amountMinor, later.on) } } : {}) };
      } finally {
        this.s = before;
      }
    });
  }

  private chargeDayOf(month: Month): Day { return addDays(firstOf(month), this.rules.chargeDay - 1); }

  /** The closed month's count. The digest names the days it was made from: the same one again changes nothing. */
  setQuantity(orgId: string, id: string, month: Month, b: { quantity: number; digest: string; through?: Day | undefined }): { line: string; month: Month; quantity: number; charged: boolean } {
    return this.write(() => {
      const org = this.org(orgId);
      const today = this.today();
      const c = this.cat(id);
      if (c.kind !== 'per_unit') throw new EngineError('VALIDATION_FAILED', { fields: ['/path/line'] });
      if (b.through !== undefined && monthOf(b.through) !== month) throw new EngineError('VALIDATION_FAILED', { fields: ['/body/through'] });
      if (today < this.chargeDayOf(addMonths(month, 1))) throw new EngineError('PERIOD_OPEN');
      const key = `${id}|${month}`;
      const known = org.quantities[key];
      if (known) {
        if (known.digest !== b.digest) throw new EngineError('ALREADY_CHARGED');
        return { line: id, month, quantity: known.quantity, charged: known.charged };
      }
      const window = this.unitWindow(org, id, month);
      if (!window || window.line.line !== id) throw new EngineError('LINE_NOT_FOUND');
      const l = window.line;
      const units = Math.max(0, b.quantity - (c.includedUnits ?? 0));
      const since = lineSince(org, id, today), offFrom = [appFrom(org.pastDue, appOf(id)), aloneFrom(org, id)].filter((d) => d !== undefined).sort()[0];
      const offAllMonth = org.closed?.[key] === true || (since !== undefined && since <= firstOf(month)) || (offFrom !== undefined && offFrom <= firstOf(month) && !(org.pastDue?.paidOn !== undefined && org.pastDue.paidOn <= lastOf(month)));
      const charged = units > 0 && !offAllMonth && !this.free;
      org.quantities[key] = { quantity: b.quantity, digest: b.digest, charged };
      if (org.closed) delete org.closed[key];
      if (charged) {
        const link = this.payerFor(org, month);
        const currency = (link && this.s.accounts[link.accountId]?.currency) ?? this.currencyOf(org);
        const unitMinor = this.price(org, l, currency, firstOf(month));
        const { amountMinor, ...minimum } = countedAmount(units, unitMinor, this.row(l, currency).minimumMinor);
        this.charge(orgId, { line: l, month, amountMinor, currency, counted: { quantity: units, unitMinor, ...minimum, from: window.from, to: window.to, ...(b.through !== undefined ? { through: b.through } : {}) }, covers: { from: window.from, to: window.to } }, today);
      }
      return { line: id, month, quantity: b.quantity, charged };
    });
  }
  /**
   * BAR-349: a plan that changed in the month has two per-unit lines of one app and unit in it. Whoever was present counts once
   * in the month, so the count is one: on the line that is on last, over the days of both, with the included units of that plan.
   */
  private unitWindow(org: OrgState, id: string, month: Month): { line: OwnLine; from: Day; to: Day } | undefined {
    const first = firstOf(month), last = lastOf(month), c = this.cat(id);
    const mine = [...org.lines, ...org.counted].filter((l) => this.cat(l.line).unit === c.unit && appOf(l.line) === appOf(id) && l.since <= last && (l.endsAt ?? last) >= first && l.since <= (l.endsAt ?? last));
    const same = mine.filter((l) => l.line === id);
    if (!same.length) return undefined;
    const days = mine.map((l) => this.daysOn(l, month));
    const line = [...mine].sort((a, b) => ((a.endsAt ?? '9999') < (b.endsAt ?? '9999') ? -1 : (a.endsAt ?? '9999') > (b.endsAt ?? '9999') ? 1 : a.since < b.since ? -1 : 1)).at(-1)!;
    return { line, from: days.map((d) => d.from).sort()[0]!, to: days.map((d) => d.to).sort().at(-1)! };
  }
  private daysOn(l: OwnLine, month: Month): { from: Day; to: Day } {
    const first = firstOf(month), last = lastOf(month);
    return { from: l.since > first ? l.since : first, to: l.endsAt !== undefined && l.endsAt < last ? l.endsAt : last };
  }
  /** Every organization with a line counted by `unit` that was on in `month`. */
  countedLines(unit: string | undefined, month: Month): Page<CountedLine> {
    if (!UNITS.some((u) => u === unit)) throw new EngineError('VALIDATION_FAILED', { fields: ['/query/unit'] });
    const first = firstOf(month), last = lastOf(month);
    return this.read(() => ({
      items: Object.entries(this.s.orgs).flatMap(([orgId, org]) =>
        [...new Set([...org.lines, ...org.counted].filter((l) => this.cat(l.line).unit === unit && l.since <= last && (l.endsAt ?? last) >= first).map((l) => l.line))]
          .flatMap((id) => { const w = this.unitWindow(org, id, month); return w && w.line.line === id ? [w] : []; })
          .map((w): CountedLine => ({ orgId, line: w.line.line, from: w.from, to: w.to, ...(org.claims[month] ? { through: org.claims[month] } : {}) }))),
    }));
  }
  /** The organizations of the state with a covered app, a line or a grant, by id. */
  orgsToday(only?: readonly string[]): OrgToday[] {
    const today = this.today();
    return this.read(() => Object.entries(this.s.orgs).filter(([id]) => !only || only.includes(id)).filter(([id, o]) => o.covered.length || o.lines.length || o.granted.length || this.grantsOn(id, o, today).length).sort(([a], [b]) => (a < b ? -1 : 1)).map(([orgId, org]): OrgToday => {
      const s = this.subscriptionOf(orgId);
      const given = this.grantsOn(orgId, org, today);
      // One entry for each key. A key ends when the last thing that turns it on does, if they all do.
      const keys = [...org.granted.map((g) => ({ key: g.key, until: undefined })), ...given.flatMap((g) => { const { own, adds } = this.grantsOf(g); return [...own, ...adds].map((x) => ({ key: x.key, until: g.until })); })];
      const ends = [...new Set(keys.map((k) => k.key))].map((key) => { const days = keys.filter((k) => k.key === key).map((k) => k.until); return [key, days.includes(undefined) ? undefined : days.sort().at(-1)] as const; });
      return {
        orgId, status: s.status, ...(s.payer ? { payerAccountId: s.payer.accountId } : {}), lines: s.lines, ...(s.nextCharge ? { nextCharge: s.nextCharge } : {}),
        covers: org.covered.map(({ app, paidThrough, endsOn: _e, ...c }) => ({ ...c, app: appOf(`${app}.`), paidThrough: paidThrough ?? periodOf(today).to })),
        grants: ends.map(([key]) => key), grantsUntil: Object.fromEntries(ends.flatMap(([key, until]) => (until ? [[key, until]] : []))),
        planGrants: given.map(({ app, plan, until }) => ({ app, plan, ...(until ? { until } : {}) })), trialsUsed: org.trials.map((a) => appOf(`${a}.`)),
      };
    }));
  }
  private lastCount(org: OrgState, line: string): number | undefined {
    const months = Object.keys(org.quantities).filter((k) => k.startsWith(`${line}|`)).sort();
    return months.length ? org.quantities[months.at(-1)!]!.quantity : undefined;
  }

  // ─── A one-time setup fee, given by an operator (port 0.10.0) ─────────────

  /** One for each app, ever. Given again before it is charged, the new one takes its place. */
  putSetupFee(orgId: string, app: App, b: NewSetupFee): SetupFee {
    return this.write(() => {
      const org = this.org(orgId);
      if (org.fees[app]?.charged) throw new EngineError('ALREADY_CHARGED');
      if (this.chargeDayOf(b.month) <= this.today()) throw new EngineError('VALIDATION_FAILED', { fields: ['/body/month'] });
      const link = this.payerFor(org, b.month);
      if (!link) throw new EngineError('NO_PAYER');
      const account = this.s.accounts[link.accountId]!;
      if (account.currency !== b.currency) throw new EngineError('VALIDATION_FAILED', { fields: ['/body/currency'] });
      if (account.paymentMethod === null) throw new EngineError('NO_PAYMENT_METHOD');
      org.fees[app] = { amountMinor: b.amountMinor, currency: b.currency, month: b.month, charged: false };
      return this.setupFee(orgId, org, app);
    });
  }
  dropSetupFee(orgId: string, app: App): void {
    this.write(() => {
      const org = this.org(orgId), f = org.fees[app];
      if (!f) throw new EngineError('FEE_NOT_FOUND');
      if (f.charged) throw new EngineError('ALREADY_CHARGED');
      delete org.fees[app];
    });
  }
  setupFees(orgId: string): { items: SetupFee[] } {
    return this.read(() => { const org = this.org(orgId); return { items: Object.keys(org.fees).sort().map((app) => this.setupFee(orgId, org, app as App)) }; });
  }
  private setupFee(orgId: string, org: OrgState, app: App): SetupFee {
    const f = org.fees[app]!, line = setupFeeLine(app), made = f.charged ? this.s.charges[chargeKey({ orgId, line, month: f.month })] : undefined;
    const link = this.payerFor(org, f.month);
    return { app, line, month: f.month, ...withTotal(f.amountMinor, made?.taxMinor ?? this.taxOf(f.amountMinor, this.billTo(org, link, f.month), this.chargeDayOf(f.month))), currency: f.currency, charged: f.charged };
  }
  /** Those still to be charged, with the day, while the engine knows it. */
  private comingFees(org: OrgState, today: Day): ComingFee[] {
    if (org.paused || org.pastDue) return [];
    const next = this.chargeDayOf(today < this.chargeDayOf(monthOf(today)) ? monthOf(today) : addMonths(monthOf(today), 1));
    return Object.entries(org.fees).flatMap(([app, f]): ComingFee[] => {
      const on = [this.chargeDayOf(f.month), next].sort().at(-1)!, link = this.payerFor(org, monthOf(on));
      if (f.charged || !link) return [];
      return [{ app: app as App, line: setupFeeLine(app as App), on, ...withTotal(f.amountMinor, this.taxOf(f.amountMinor, this.billTo(org, link, monthOf(on)), on)), currency: f.currency }];
    });
  }

  // ─── The operator's discount on a business (port 0.14.0, BAR-338) ─────────

  putDiscount(orgId: string, b: Discount): Discount {
    return this.write(() => {
      if (b.until < this.today()) throw new EngineError('VALIDATION_FAILED', { fields: ['/body/until'] });
      const org = this.org(orgId);
      org.discount = { percent: b.percent, until: b.until };
      this.byMonth(org);
      return org.discount;
    });
  }
  dropDiscount(orgId: string): void {
    this.write(() => {
      const org = this.org(orgId);
      if (!org.discount) throw new EngineError('DISCOUNT_NOT_FOUND');
      delete org.discount;
      this.byMonth(org);
    });
  }
  /** As the operator gave it, also after its last day. */
  discountOf(orgId: string): { discount: Discount | null } { return this.read(() => ({ discount: this.org(orgId).discount ?? null })); }

  // ─── A person's grant, moved to each organization (port 0.8.0) ────────────

  /** The plans somebody was given that are on for the organization on a day: its own, and those of today's facts that weren't moved. */
  private grantsOn(orgId: string, org: OrgState, day: Day): PlanGrant[] {
    return [...org.planGrants, ...Object.values(this.s.given).filter((g) => g.orgs.includes(orgId))].filter((g) => g.until === undefined || g.until >= day);
  }
  private givenTo(ref: string): GivenGrant & { uid: string } {
    const g = Object.hasOwn(this.s.given, ref) ? this.s.given[ref] : undefined;
    if (g?.uid === undefined) throw new EngineError('GRANT_NOT_FOUND');
    return g as GivenGrant & { uid: string };
  }
  private chargesOf(orgId: string, app: string): number { return Object.values(this.s.charges).filter((c) => c.orgId === orgId && appOf(c.line) === app).length; }
  /** The person has or had a plan of their own, or a charge on record. Needs a state with their accounts and all their documents. */
  private personPays(uid: string): boolean {
    const theirs = (accountId: string | null) => accountId !== null && this.s.accounts[accountId]?.ownerUid === uid;
    return Object.values(this.s.given).some((g) => g.uid === uid && g.paid) || Object.values(this.s.charges).some((c) => theirs(c.accountId)) || Object.values(this.s.invoices).some((i) => i.status !== 'void' && theirs(i.accountId));
  }
  /** Somebody already pays for this app of the organization. */
  private isPaidFor(org: OrgState, app: string): boolean { return org.covered.some((c) => c.app === app) || org.lines.some((l) => l.plan && appOf(l.line) === app); }

  /** `refs`: the person's grants, ended ones too: what was moved from them stays in the plan. */
  movePlan(uid: string, person: { refs: readonly string[]; paid: boolean } | null): PersonMovePlan {
    return this.read(() => {
      const moved = Object.entries(this.s.orgs).flatMap(([orgId, o]) => o.planGrants.filter((x) => person?.refs.includes(x.grantRef)).map((x) => ({ orgId, app: x.app, plan: x.plan, ...(x.until !== undefined ? { until: x.until } : {}), grantRef: x.grantRef, moved: true })));
      const left = Object.entries(this.s.given).filter(([, g]) => g.uid === uid).flatMap(([grantRef, g]) => g.orgs.map((orgId) => ({ orgId, app: g.app, plan: g.plan, ...(g.until !== undefined ? { until: g.until } : {}), grantRef, moved: false })));
      const paid = person?.paid === true || this.personPays(uid) || left.some((l) => this.isPaidFor(this.org(l.orgId), l.app));
      return { uid, check: paid ? 'has_paid_plan' : 'ok', lines: [...moved, ...left] };
    });
  }
  /** One write: the person's grant stops covering the organization, and the organization has the same plan itself, to `until`. */
  moveCover(orgId: string, b: { grantRef: string; until: Day }): MovedGrant {
    return this.write(() => {
      const org = this.org(orgId);
      const mine = org.planGrants.find((x) => x.grantRef === b.grantRef);
      if (mine) {
        if (mine.until !== b.until) throw new EngineError('ALREADY_MOVED');
        return { orgId, app: mine.app, plan: mine.plan, until: b.until, grantRef: b.grantRef };
      }
      const g = this.givenTo(b.grantRef);
      if (!g.orgs.includes(orgId)) throw new EngineError('GRANT_NOT_FOUND');
      if (b.until < this.today()) throw new EngineError('VALIDATION_FAILED', { fields: ['/body/until'] });
      if (this.personPays(g.uid) || this.isPaidFor(org, g.app)) throw new EngineError('HAS_PAID_PLAN');
      g.orgs = g.orgs.filter((o) => o !== orgId);
      org.planGrants.push({ app: g.app, plan: g.plan, until: b.until, grantRef: b.grantRef, charged: this.chargesOf(orgId, g.app) });
      if (!org.trials.includes(g.app)) org.trials.push(g.app);
      this.followPriced(orgId, org, g.app);
      return { orgId, app: g.app, plan: g.plan, until: b.until, grantRef: b.grantRef };
    });
  }
  /**
   * BAR-350: an operator gives an organization an app's plan for nothing, to a last day if it has one, with add-ons of the app
   * when it had any. One for each app. The same again is the same answer; another last day is `changeGift`'s to set, so a list
   * run twice never undoes a day somebody set since.
   */
  givePlan(orgId: string, b: { app: string; plan: string; until?: Day; addOns?: string[]; reason: string; by: string }): GivenPlan {
    return this.write(() => {
      const lines = this.catalog.apps.find((a) => a.app === b.app)?.lines ?? [], id = `${b.app}.${b.plan}`;
      if (!lines.some((l) => l.line === id && l.plan === b.plan)) throw new EngineError('LINE_UNKNOWN');
      const addOns = this.addOnsOf(id, b.addOns ?? []);
      if (b.until !== undefined && b.until < this.today()) throw new EngineError('VALIDATION_FAILED', { fields: ['/body/until'] });
      const org = this.org(orgId), mine = org.planGrants.find((x) => x.gift && x.app === b.app);
      if (mine) {
        if (mine.plan === b.plan && mine.until === b.until && mine.gift!.addOns.join() === addOns.join()) return this.given(orgId, mine);
        const over = mine.until !== undefined && mine.until < this.today();
        if (!over || mine.plan === b.plan) throw new EngineError('ALREADY_GIVEN');
      }
      if (this.isPaidFor(org, b.app) || this.paysForAny(org, [...(this.cat(id).includes ?? []), ...addOns])) throw new EngineError('HAS_PAID_PLAN');
      const made: OwnGrant = { app: b.app as App, plan: b.plan, ...(b.until ? { until: b.until } : {}), grantRef: `gift:${b.app}`, charged: this.chargesOf(orgId, b.app), gift: { reason: b.reason, by: b.by, addOns } };
      org.planGrants = [...org.planGrants.filter((x) => x !== mine), made];
      if (!org.trials.includes(b.app)) org.trials.push(b.app);
      this.followPriced(orgId, org, b.app);
      return this.given(orgId, made);
    });
  }
  /** Add-ons of a plan, each once. Off sale is fine: who has one keeps it. A pack or a per-unit line isn't one. */
  private addOnsOf(plan: string, ids: readonly string[]): string[] {
    const lines = this.catalog.apps.find((a) => a.app === appOf(plan))!.lines;
    if (!ids.every((x) => lines.some((l) => l.line === x && l.kind === 'flat' && !l.plan && !l.pack && l.requires?.includes(plan)))) throw new EngineError('LINE_UNKNOWN');
    return [...new Set(ids)].sort();
  }
  private paysForAny(org: OrgState, ids: readonly string[]): boolean { return org.lines.some((l) => ids.includes(l.line)); }
  private given(orgId: string, g: OwnGrant): GivenPlan {
    return { orgId, app: g.app, plan: g.plan, ...(g.until ? { until: g.until } : {}), ...(g.gift!.addOns.length ? { addOns: g.gift!.addOns } : {}), reason: g.gift!.reason, by: g.gift!.by };
  }
  /**
   * BAR-350: the given plan's last day, today or later, set or moved, and the add-ons given with it; what is left out stays. One
   * that has run out is on again. A plan bought to follow it follows the new day.
   */
  changeGift(orgId: string, app: string, b: { until?: Day; addOns?: string[]; reason: string; by: string }): GivenPlan {
    return this.write(() => {
      const org = this.org(orgId), mine = org.planGrants.find((x) => x.gift && x.app === app);
      if (!mine) throw new EngineError('GRANT_NOT_FOUND');
      const until = b.until ?? mine.until, addOns = b.addOns ? this.addOnsOf(`${app}.${mine.plan}`, b.addOns) : mine.gift!.addOns;
      if (until !== undefined && until < this.today()) throw new EngineError('VALIDATION_FAILED', { fields: ['/body/until'] });
      if (this.isPaidFor(org, app) || this.paysForAny(org, addOns)) throw new EngineError('HAS_PAID_PLAN');
      if (until !== undefined) mine.until = until;
      mine.gift = { reason: b.reason, by: b.by, addOns };
      this.followPriced(orgId, org, app);
      return this.given(orgId, mine);
    });
  }
  /** Everything a given plan turns on: its own, what it includes, and the add-ons given with it. `add` is a gift's alone: it is the plan as bought. */
  private grantsOf(g: PlanGrant & { gift?: OwnGrant['gift'] }): { own: CatalogLine['grants']; adds: CatalogLine['grants'] } {
    const c = this.cat(`${g.app}.${g.plan}`);
    const all = [c.line, ...(c.includes ?? []), ...(g.gift?.addOns ?? [])].flatMap((id) => this.cat(id).grants);
    return g.gift ? { own: all.filter((x) => !x.add), adds: all.filter((x) => x.add) } : { own: all, adds: [] };
  }
  /**
   * BAR-350: the organization has used the app's trial. Buying gives no second one. Said twice: the same answer. `endsOn`: it still
   * runs elsewhere through that day, so a plan bought by then is free until it ends. Said again, the day moves.
   */
  markTrialUsed(orgId: string, app: string, endsOn?: Day): { orgId: string; app: App } {
    return this.write(() => {
      if (!this.catalog.apps.some((a) => a.app === app && a.lines.some((l) => l.trialDays))) throw new EngineError('LINE_UNKNOWN');
      const org = this.org(orgId);
      if (endsOn !== undefined && (endsOn < this.today() || endsOn > addDays(this.today(), MAX_TRIAL_LEFT))) throw new EngineError('VALIDATION_FAILED', { fields: ['/body/endsOn'] });
      if (!org.trials.includes(app)) org.trials.push(app);
      if (endsOn !== undefined) (org.trialLeft ??= {})[app] = endsOn;
      return { orgId, app: app as App };
    });
  }
  undoMove(orgId: string, b: { grantRef: string }): void {
    this.write(() => {
      const g = this.givenTo(b.grantRef), org = this.org(orgId);
      const mine = org.planGrants.find((x) => x.grantRef === b.grantRef);
      if (!mine && !g.orgs.includes(orgId)) throw new EngineError('GRANT_NOT_FOUND');
      if (!mine) return;
      if (this.chargesOf(orgId, g.app) > mine.charged) throw new EngineError('ALREADY_CHARGED');
      org.planGrants = org.planGrants.filter((x) => x !== mine);
      // What the operator planned for after the move goes with it. What the business bought waits for the person's grant to end.
      if (!org.planned[g.app]?.bought) delete org.planned[g.app];
      g.orgs.push(orgId);
      this.followPriced(orgId, org, g.app);
    });
  }

  // ─── The bill ─────────────────────────────────────────────────────────────

  subscription(orgId: string): Subscription { return this.read(() => this.subscriptionOf(orgId)); }
  private subscriptionOf(orgId: string): Subscription {
    const org = this.org(orgId);
    const today = this.today();
    const link = this.linkOn(org, today);
    const next = this.nextLink(org, today);
    const shown = link ?? next ?? org.links.at(-1), account = this.s.accounts[shown?.accountId ?? ''];
    const named = (l: PayerLink) => ({ accountId: l.accountId, name: this.s.accounts[l.accountId]!.name });
    const last = this.lastRequest(orgId, org);
    const open = this.openCharges(orgId);
    const currency = account?.currency ?? this.ownCurrency(org);
    const grace = this.inGrace(org, today);
    const lines = org.lines.map((l): Line => {
      const c = this.cat(l.line);
      const on = l.since > today ? l.since : l.paid?.from ?? today;
      const amountMinor = this.price(org, l, currency, on), later = this.later(org, l, currency, on), minimum = this.row(l, currency).minimumMinor;
      // The tax of the month it is charged in: a trial's or a later start's first bill, and a count's next one.
      const first = trialing(l, today) && l.trialEndsOn ? addDays(l.trialEndsOn, 1) : l.since > today ? l.since : today, billed = l.kind === 'per_unit' ? this.chargeDayOf(addMonths(monthOf(first), 1)) : first;
      const taxed = (amount: number) => withTotal(amount, this.taxOf(amount, this.billTo(org, shown, monthOf(billed)), billed));
      const n = l.kind === 'per_unit' ? this.lastCount(org, l.line) : c.many ? l.quantity : undefined, offFrom = [appFrom(owed(org, today), appOf(l.line)), aloneFrom(org, l.line)].filter((d) => d !== undefined).sort()[0];
      return {
        line: l.line, app: appOf(l.line), ...(l.plan ? { plan: l.plan } : {}), kind: l.kind, ...(c.unit ? { unit: c.unit } : {}), interval: l.interval,
        status: l.since > today ? 'scheduled' : trialing(l, today) ? 'trialing' : 'active', since: l.since,
        ...(l.trialEndsOn && trialing(l, today) ? { trialEndsOn: l.trialEndsOn } : {}), ...(l.endsAt ? { endsAt: l.endsAt, ...(this.canEndSooner(org, l, today) ? { canEndOn: [this.lastDayIfEnded(org, l, today), l.endsAt].sort()[0] } : {}) } : l.since <= today ? { canEndOn: this.lastDayIfEnded(org, l, today) } : {}), ...(offFrom !== undefined && l.since <= today ? { offFrom } : {}), ...(n !== undefined ? { quantity: n } : {}), ...(l.lower ? { next: { quantity: l.lower.quantity, from: l.lower.from } } : {}),
        ...taxed(amountMinor), currency,
        ...(minimum !== undefined ? { minimum: taxed(minimum) } : {}),
        ...(later ? { later: { on: later.on, ...withTotal(later.amountMinor, this.taxOf(later.amountMinor, this.billTo(org, shown, monthOf(later.on)), later.on)) } } : {}),
      };
    });
    const request = Object.values(this.s.requests).find((r) => r.orgId === orgId && this.pending(r));
    const nextCharge = this.nextCharge(org, today), setupFees = this.comingFees(org, today);
    const status = this.statusOf(org, lines, open.length > 0, grace), unpaid = owed(org, today);
    const since = [...Object.values(org.bills ?? {}).map((b) => b.since), ...(unpaid ? [unpaid.since] : [])].sort()[0];
    return {
      orgId, status, ...this.sales(), ...(grace && status === 'trialing' ? { reason: 'handover' as const } : {}),
      ...(link ? { payer: { ...named(link), ...(link.to ? { endsOn: link.to } : {}), ...(link.group !== undefined ? { group: link.group } : {}) } } : {}),
      ...(next ? { nextPayer: { ...named(next), from: next.from, lines: this.startsLater(org, next.from) } } : {}),
      ...(org.handover && !next ? { graceEndsOn: org.handover.graceEndsOn } : {}),
      ...(unpaid ? { readOnlyFrom: unpaid.readOnlyFrom } : org.lapses && !lines.length ? { readOnlyFrom: org.lapses } : {}),
      ...(open.length && since ? { unpaid: { currency: open[0]!.currency, since, ...sumOf(open), ...carriedOn(this.s.accounts[open[0]!.accountId ?? '']) } } : {}),
      ...(org.discount && today <= org.discount.until ? { discount: org.discount } : {}),
      lines, covered: this.coveredOf(orgId, org, today, currency),
      ...(nextCharge ? { nextCharge } : {}), ...(setupFees.length ? { setupFees } : {}), ...(request ? { request: { id: request.id, expiresAt: request.expiresAt, lines: request.lines } } : {}),
      ...(last && !request ? { lastRequest: last } : {}),
    };
  }
  private statusOf(org: OrgState, lines: Line[], unpaid: boolean, grace: boolean): SubscriptionStatus {
    if (unpaid) return 'past_due';
    if (!lines.length) return org.hadLines ? 'ended' : 'none';
    if (org.paused) return 'paused';
    return grace || lines.every((l) => l.status === 'trialing') ? 'trialing' : 'active';
  }
  private nextCharge(org: OrgState, today: Day): Subscription['nextCharge'] {
    if (org.paused || org.pastDue) return undefined;
    const due = org.lines.flatMap((l): { on: Day; amount: number; /** How many of a pack. */ times?: number; from?: Day; line?: OwnLine; fee?: ComingFee; counted: boolean; month: Month }[] => {
      if (lineOff(org, l.line, today)) return [];
      if (this.cat(l.line).pack) {
        const first = l.trialEndsOn !== undefined && !l.tranches?.length;
        if (l.endsAt !== undefined && !this.runsWithPlan(org, l, today) && !first) return [];
        const quantity = l.lower?.quantity ?? l.quantity ?? 1, paid = keep(l.tranches ?? [], quantity);
        // Each part charged ahead comes due on its own; what isn't charged ahead at all, at the start.
        const parts = [...paid.map((t) => ({ n: t.n, from: addDays(t.to, 1) })), { n: quantity - sum(paid.map((t) => t.n)), from: [l.since, periodOf(today).from, ...(l.trialEndsOn ? [addDays(l.trialEndsOn, 1)] : []), ...(l.lower && l.lower.quantity > (l.quantity ?? 1) ? [l.lower.from] : [])].sort().at(-1)! }];
        return parts.filter((x) => x.n > 0 && (l.endsAt === undefined || x.from <= l.endsAt)).map((x) => { const as = this.due(org, l, x.from); const own = first || (!x.from.endsWith('-01') && paid.some((t) => addDays(t.to, 1) === x.from)); return { on: [own ? x.from : this.chargeDayOf(monthOf(x.from)), today, x.from].sort().at(-1)!, amount: this.coverage(org, { ...as, tranches: paid }, x.from).share, times: x.n, from: x.from, line: as, counted: false, month: monthOf(x.from) }; });
      }
      if (l.kind === 'per_unit') {
        const last = addMonths(monthOf(today), -1);
        const month = today <= this.chargeDayOf(monthOf(today)) && l.since <= lastOf(last) && !org.quantities[`${l.line}|${last}`] ? monthOf(today) : addMonths([monthOf(today), monthOf(l.since)].sort().at(-1)!, 1);
        return [{ on: this.chargeDayOf(month), amount: 0, counted: true, month }];
      }
      const from = l.paid ? addDays(l.paid.to, 1) : l.trialEndsOn ? addDays(l.trialEndsOn, 1) : [l.since, periodOf(today).from].sort().at(-1)!;
      if (l.endsAt !== undefined && l.endsAt < from) return [];
      const month = monthOf(from);
      const on = !l.paid && l.trialEndsOn ? from : [l.paid && !from.endsWith('-01') ? from : this.chargeDayOf(month), today].sort().at(-1)!;
      // Over before the day it would be charged: it isn't.
      if (l.endsAt !== undefined && l.endsAt < on) return [];
      const as = this.due(org, l, from);
      return [{ on, amount: this.coverage(org, as, from).share, from, line: as, counted: false, month }];
    });
    due.push(...this.comingFees(org, today).map((fee) => ({ on: fee.on, amount: 0, fee, counted: false, month: monthOf(fee.on) })));
    if (!due.length) return undefined;
    const on = due.map((d) => d.on).sort()[0]!;
    const same = due.filter((d) => d.on === on);
    const link = this.payerFor(org, same[0]!.month) ?? org.links.at(-1);
    const account = this.s.accounts[link?.accountId ?? ''];
    const currency = account?.currency ?? this.ownCurrency(org);
    const amounts = same.flatMap((d) => (d.fee ? [d.fee.amountMinor] : d.line && d.from ? [Math.round(this.price(org, d.line, currency, d.from) * d.amount) * (d.times ?? 1)] : []));
    const left = amounts.map((a) => this.less(org, a, on)), off = sum(left.map((x) => x.discount?.amountMinor ?? 0));
    const total = withTotal(sum(left.map((x) => x.amountMinor)), sum(left.map((x) => this.taxOf(x.amountMinor, this.billTo(org, link, monthOf(on)), on)))), countedLines = same.some((d) => d.counted);
    return {
      // A bill of nothing isn't sent to Stripe, so it takes nothing from before.
      on, currency, ...total, countedLines, ...(total.totalMinor > 0 || countedLines ? carriedOn(account) : {}),
      ...(off > 0 && org.discount ? { discount: { percent: org.discount.percent, amountMinor: off } } : {}),
    };
  }

  charges(orgId: string, month: Month): Omit<Charge, 'orgId'>[] {
    return this.read(() => Object.values(this.s.charges).filter((c) => c.orgId === orgId && c.month === month).map((c) => { const { orgId: _, ...rest } = portCharge(c); return rest; }));
  }
  /** What the account's documents of a month are made of: its flat lines and the counts of the month before. */
  accountCharges(id: string, uid: string, month: Month): AccountCharges {
    return this.read(() => {
      const { currency } = this.account(id, uid);
      const docs = Object.values(this.s.invoices).filter((i) => i.accountId === id && i.period === month && i.status !== 'void');
      const items = docs.flatMap((i) => Object.values(this.s.charges).filter((c) => c.invoiceId === i.id).map((c) => ({ ...portCharge(c), ...(i.group !== undefined ? { group: i.group } : {}) })));
      const ended = [...new Set(items.map((c) => c.orgId))].flatMap((orgId) => {
        const org = this.org(orgId);
        // The claim month's own charges, or the month after, when the claim month's count is charged up to the claim day.
        const on = org.claims[month] ?? (items.some((c) => c.orgId === orgId && c.through !== undefined) ? org.claims[addMonths(month, -1)] : undefined);
        return on !== undefined && org.links.some((l) => l.accountId === id && l.ending === 'handover') ? [{ orgId, on }] : [];
      });
      return { currency, ...sumOf(docs), items, final: this.isFinal(month), ended };
    });
  }
  /** A month is final once it is over: nothing is charged into it later. */
  private isFinal(month: Month): boolean { return month < monthOf(this.today()); }
  /** The months the account has a document in, and this month while it pays for something with a line. Newest first. */
  statementMonths(id: string, uid: string): StatementMonths {
    return this.read(() => {
      const a = this.account(id, uid);
      const now = monthOf(this.today());
      const months = new Set(Object.values(this.s.invoices).filter((i) => i.accountId === id && i.status !== 'void').map((i) => i.period));
      if (this.view(a, uid).paysFor.some((o) => o.live && o.from <= this.today())) months.add(now);
      return { items: [...months].sort().reverse().map((month) => ({ month, final: this.isFinal(month) })) };
    });
  }
  private page(all: OwnDocument[], cursor?: string): Page<Invoice> {
    const sorted = all.map(portInvoice).sort((a, b) => (a.issuedOn + a.id < b.issuedOn + b.id ? 1 : -1));
    const start = cursor === undefined ? 0 : sorted.findIndex((i) => i.id === cursor) + 1;
    const items = sorted.slice(start, start + PAGE);
    return { items, ...(sorted.length > start + PAGE ? { nextCursor: items.at(-1)!.id } : {}) };
  }
  /** Only documents of accounts the person is on: a claimed organization's owner never sees the firm's. */
  orgInvoices(orgId: string, uid: string, cursor?: string): Page<Invoice> {
    return this.read(() => this.page(Object.values(this.s.invoices).filter((i) => i.lines.some((l) => l.orgId === orgId) && this.roleOn(this.s.accounts[i.accountId], uid)), cursor));
  }
  accountInvoices(id: string, uid: string, cursor?: string): Page<Invoice> {
    return this.read(() => { this.account(id, uid); return this.page(Object.values(this.s.invoices).filter((i) => i.accountId === id), cursor); });
  }
  /** The document, for somebody on its account. */
  forFile(id: string, uid: string): OwnDocument {
    return this.read(() => {
      const i = Object.hasOwn(this.s.invoices, id) ? this.s.invoices[id] : undefined;
      if (!i || !this.roleOn(this.s.accounts[i.accountId], uid)) throw new EngineError('INVOICE_NOT_FOUND');
      return i;
    });
  }

  // ─── What is on ───────────────────────────────────────────────────────────

  entitlements(orgId: string): Entitlements {
    return this.read(() => {
      if (!Object.hasOwn(this.s.orgs, orgId)) return { orgId, version: 0, items: [] };
      const org = this.org(orgId);
      const next = this.nextChange(orgId, org);
      const states = this.states(orgId, org);
      return { orgId, version: org.version, items: this.items(orgId, org), ...(states.length ? { states } : {}), ...(next ? { nextChangeAt: startOfDay(next).toISOString() } : {}) };
    });
  }
  /**
   * BAR-348: why an app's keys are off. All the paid apps on one bill enter `unpaid` on the same day and leave it with one
   * payment. Free allowances, covers and grants never do. An app that was never bought has no entry.
   */
  private states(orgId: string, org: OrgState): EntitlementState[] {
    const today = this.today();
    const free = (app: string) => org.covered.some((c) => c.app === app) || this.grantsOn(orgId, org, today).some((g) => g.app === app);
    const own = [...org.lines, ...org.counted];
    const apps = [...new Set(own.map((l) => appOf(l.line)))].sort();
    const out: EntitlementState[] = [];
    for (const app of apps) {
      const mine = own.filter((l) => appOf(l.line) === app);
      const live = mine.filter((l) => alive(l, today));
      if (live.length && org.paused) out.push({ app, state: 'paused', since: org.pausedOn ?? today, lines: live.map((l) => l.line).sort() });
      // While a grant keeps the app on, an unpaid add-on beside it doesn't say the app is off.
      else if (live.length && offSince(org, today, app) !== undefined && !this.grantsOn(orgId, org, today).some((g) => g.app === app)) out.push({ app, state: 'unpaid', since: offSince(org, today, app)!, lines: live.map((l) => l.line).sort() });
    }
    for (const [app, e] of Object.entries(org.ended ?? {}).sort(([a], [b]) => (a < b ? -1 : 1)))
      if (!own.some((l) => appOf(l.line) === app && alive(l, today)) && !free(app) && !out.some((x) => x.app === app)) out.push({ app: app as App, state: 'ended', since: addDays(e.lastDay, 1), lastDay: e.lastDay, lines: [...e.lines].sort() });
    return out.sort((a, b) => (a.app < b.app ? -1 : 1));
  }
  private items(orgId: string, org: OrgState): EntitlementItem[] {
    const today = this.today();
    const on = new Map<string, EntitlementItem>();
    const give = (grants: readonly { key: string; limits?: Record<string, number> | undefined }[], source: EntitlementSource) => {
      for (const g of grants) {
        const item = on.get(g.key) ?? { key: g.key, on: true, limits: {}, sources: [] };
        for (const [k, v] of Object.entries(g.limits ?? {})) item.limits[k] = Math.max(item.limits[k] ?? 0, v);
        item.sources.push(source);
        on.set(g.key, item);
      }
    };
    for (const c of org.covered) give(this.cat(`${c.app}.${c.plan}`).grants, { type: 'person-plan', plan: c.plan });
    const packs: OwnLine[] = [];
    const adds: { g: { key: string; limits?: Record<string, number> | undefined }; source: EntitlementSource }[] = [];
    if (!org.paused)
      for (const l of org.lines) {
        if (!alive(l, today) || lineOff(org, l.line, today)) continue;
        if (this.cat(l.line).pack) { packs.push(l); continue; }
        const c = this.cat(l.line);
        for (const from of [c, ...(c.includes ?? []).map((i) => this.cat(i))]) give(from.grants.filter((g) => !g.add), { type: 'line', line: l.line });
        adds.push(...[c, ...(c.includes ?? []).map((i) => this.cat(i))].flatMap((from) => from.grants.filter((g) => g.add).map((g) => ({ g, source: { type: 'line' as const, line: l.line } }))));
      }
    give(org.granted, { type: 'grant' });
    for (const g of this.grantsOn(orgId, org, today)) {
      const source: EntitlementSource = { type: 'grant', plan: g.plan }, of = this.grantsOf(g);
      give(of.own, source);
      adds.push(...of.adds.map((x) => ({ g: x, source })));
    }
    // Lines, and plans an operator gave, of other apps that add to a limit (BAR-347): Makhzan's monthly requests. The number of the plan of the app itself comes first.
    for (const { g, source } of adds) {
      const item = on.get(g.key) ?? { key: g.key, on: true, limits: {}, sources: [] };
      for (const [k, v] of Object.entries(g.limits ?? {})) item.limits[k] = (item.limits[k] ?? 0) + v;
      item.sources.push(source);
      on.set(g.key, item);
    }
    // After every source of the plan's own limits: a pack adds to them.
    for (const l of packs) {
      for (const g of this.cat(l.line).grants) {
        const item = on.get(g.key) ?? { key: g.key, on: true, limits: {}, sources: [] };
        for (const [k, v] of Object.entries(g.limits ?? {})) item.limits[k] = (item.limits[k] ?? 0) + v * (l.quantity ?? 1);
        item.sources.push({ type: 'line', line: l.line });
        on.set(g.key, item);
      }
    }
    return [...on.values()].sort((a, b) => (a.key < b.key ? -1 : 1));
  }
  /** The next day the answer is known to change if nobody does anything. */
  private nextChange(orgId: string, org: OrgState): Day | undefined {
    const today = this.today(), unpaid = owed(org, today);
    const days = [...org.lines.flatMap((l) => [...(l.endsAt ? [addDays(l.endsAt, 1)] : []), l.since]), ...(unpaid ? [unpaid.readOnlyFrom, ...org.lines.flatMap((l) => (l.trialEndsOn ? [addDays(l.trialEndsOn, 1)] : []))] : []), ...Object.values(org.bills ?? {}).map((b) => b.readOnlyFrom), ...(org.handover && !this.nextLink(org, today) ? [addDays(org.handover.graceEndsOn, 1)] : []), ...this.grantsOn(orgId, org, today).flatMap((g) => (g.until ? [addDays(g.until, 1)] : []))];
    return days.filter((d) => d > today).sort()[0];
  }
  /** An organization whose answer differs from the last one told gets a new version and an event. */
  notice(): void {
    for (const [orgId, org] of Object.entries(this.s.orgs)) {
      if (!this.known.has(orgId)) continue;
      const items = this.items(orgId, org), states = this.states(orgId, org), seen = JSON.stringify([items, states]);
      if (seen === org.seen) continue;
      // Kept before the unpaid states were in it (port 0.18.0): the same answer is no change.
      const same = !states.length && org.seen === JSON.stringify(items);
      org.seen = seen;
      if (same) continue;
      org.version++;
      this.s.events.push({ id: this.id('ev'), type: 'entitlements.changed', orgId, version: org.version, at: this.now().toISOString() });
    }
  }

  /** A line to start the day after the organization's grant of that app ends. `free`: see `OrgState.planned`. */
  planLine(orgId: string, line: string, free = true): void {
    this.write(() => {
      const org = this.org(orgId), app = appOf(line);
      const end = this.coverEnd(orgId, org, app, this.today());
      if (!end || end === 'open') throw new EngineError('GRANT_NOT_FOUND');
      if (org.planned[app]?.bought || this.isPaidFor(org, app)) throw new EngineError('HAS_PAID_PLAN');
      const from = addDays(end.last, 1);
      if (!this.checkLine(orgId, org, { line }, from).plan) throw new EngineError('VALIDATION_FAILED', { fields: ['/body/line'] });
      this.price(org, { line, interval: 'month', since: from }, this.currencyOf(org), from);
      org.planned[app] = { line, from, free };
      delete org.lapses;
      this.endBesideGift(org, app);
    });
  }
}
