import type { App, Interval, Unit } from '../catalog.schema.js';
import type { Day, Month } from '../calendar.js';

/** The engine port's answers (`engine.openapi.yaml`). Amounts are integer minor units before VAT, with the VAT and their sum beside them. */
export interface Money { amountMinor: number; taxMinor: number; /** With VAT: the engine adds them, nobody else does. */ totalMinor: number }

/**
 * An account's invoice address. It is the bill-to only of an organization that has no sold-to of its own (0.15.0): its
 * `address.country` then picks the jurisdiction row. `email` is where the documents go, whoever they are made out to.
 */
export interface BillTo { legalName: string; taxNumber?: string; email: string; address: { country: string; line1?: string; city?: string; postalCode?: string } }
/** Who an organization is, for a bill (0.15.0, BAR-219). Its country is the organization's jurisdiction. */
export type SoldTo = Omit<BillTo, 'email'>;
export interface NewOrg { soldTo: SoldTo; accountId: string; group?: string | undefined }
/** `lockedOn`: the day its first document was issued. The country can't change from then on. */
export interface OrgDetails { orgId: string; soldTo: SoldTo | null; lockedOn?: Day }
/** `confirmed` exactly when `country` is known. `version` grows with every change of the two, and is its own count. */
export interface OrgJurisdiction { orgId: string; version: number; country: string | null; confirmed: boolean }
export interface PaymentMethod { brand: string; last4: string; expMonth: number; expYear: number }

/** A payer: a person's, not an organization's. */
export interface BillingAccount {
  id: string;
  name: string;
  billTo: BillTo;
  currency: string;
  ownerUid: string;
  managers: string[];
  paymentMethod: PaymentMethod | null;
}
export type AccountRole = 'owner' | 'manager';
/** Somebody asked by email to be a manager, until they sign in with it. `expiresOn`: the last day they can. */
export interface ManagerInvite { id: string; email: string; expiresOn: Day }
/** An account as the person asking sees it. */
export interface AccountView extends BillingAccount {
  role: AccountRole;
  /** As on `Subscription`: the same setting for everything (BAR-341). */
  salesOpen?: boolean;
  /** Those still waiting. For the account's owner only: a manager's view has none. */
  invites?: ManagerInvite[];
  paysFor: PaidOrg[];
  /** Everything charged to the account that isn't paid, over all it pays for. */
  unpaid?: { currency: string; since: Day; carriedMinor?: number } & Money;
}
/** `failed`: a charge for it is open. `until`: `to` is set. `canKeep`, once it is: the end is the owner's stop, which `keepPaying` takes back. `canStopOn`: the last day it would pay for if its owner stopped today. */
export interface PaidOrg { orgId: string; from: Day; to?: Day; live: boolean; status: 'paying' | 'until' | 'failed'; canStopOn?: Day; canKeep?: boolean }

/** The accounts a person owns that pay for organizations with a line. While there is one, the person can't be deleted. */
export interface Holds { accounts: { id: string; paysFor: number }[] }

/** Which account pays for an organization, from a day to a day (both included). */
export interface PayerLink {
  accountId: string;
  from: Day;
  to?: Day;
  /** The paying firm's own organization: its clients share one document. */
  group?: string;
  /** Why `to` is set. */
  ending?: 'changed' | 'stopped' | 'handover';
}

export interface WantedLine { line: string; plan?: string; interval?: Interval; /** A pack that can be bought more than once (0.12.0). */ quantity?: number }
/** The organization's owner asks the person behind an email to pay. */
export interface PayerRequest { id: string; orgId: string; email: string; lines: WantedLine[]; askedBy: string; expiresAt: string }
/** The same request as the person asked sees it. */
export interface PayerRequestView {
  id: string;
  orgId: string;
  /** Who asked: the organization's owner then. A uid and nothing else. */
  askedBy: string;
  expiresAt: string;
  /** As on `Subscription`: the same setting for everything (BAR-341). */
  salesOpen?: boolean;
  lines: { line: string; plan?: string; kind: 'flat' | 'per_unit'; quantity?: number }[];
  /** What approving would charge at once, for each of their accounts that could pay. */
  first: ({ accountId: string; currency: string; carriedMinor?: number } & Money)[];
}
export interface PayerChange {
  effectiveFrom: Day;
  /** Only lines that change on another day (a yearly line, at its renewal). */
  lines?: LineStart[];
}
export interface LineStart { line: string; from: Day }
/** What choosing an account would do, asked without doing it. `now`: what it would be charged at once. */
export interface PayerPreview { effectiveFrom: Day; lines: LineStart[]; now?: { currency: string; carriedMinor?: number } & Money }
/** The account that takes over. `lines`: only those it pays for from another day than `from`. */
export interface NextPayer { accountId: string; name: string; from: Day; lines: LineStart[] }
/** How the last request ended when nobody approved it. Gone once a payer is chosen or a new request is sent. */
export interface LastRequest { status: 'denied' | 'expired'; on: Day }
export interface PayerAnswer {
  payer?: { accountId: string; name: string; from: Day; endsOn?: Day; group?: string };
  nextPayer?: NextPayer;
  handover?: { claimedOn: Day; graceEndsOn: Day };
  request?: { id: string; expiresAt: string; lines: WantedLine[] };
  lastRequest?: LastRequest;
}

export type SubscriptionStatus = 'none' | 'trialing' | 'active' | 'past_due' | 'paused' | 'ended';
export interface Line {
  line: string;
  app: App;
  plan?: string;
  kind: 'flat' | 'per_unit';
  unit?: Unit;
  interval: Interval;
  status: 'trialing' | 'active' | 'scheduled';
  since: Day;
  trialEndsOn?: Day;
  /** The last day it is on. */
  endsAt?: Day;
  /** The last day it would be on if it were ended today. Absent when it hasn't started, or is ending already, unless by a given plan's day and today would be sooner. */
  canEndOn?: Day;
  /** While something is unpaid: the first day the line is off if that isn't paid (0.22.0, BAR-371). Absent: what is unpaid doesn't turn it off. */
  offFrom?: Day;
  /** A per-unit line: the last closed month's count. A pack that can be bought more than once: how many are on. */
  quantity?: number;
  /** A pack bought fewer of: how many there are from `from`, the first of next month (0.12.0). */
  next?: { quantity: number; from: Day };
  /** The price: of the interval for a flat line, of one unit for a per-unit line. */
  amountMinor: number;
  taxMinor: number;
  totalMinor: number;
  currency: string;
  /** A per-unit line whose price has one: the least a month with any unit costs (0.10.0). */
  minimum?: Money;
  /** The first charge at the full price, while the line is at its first-year price. */
  later?: { on: Day } & Money;
}
/** A per-unit line in one month: the days of it the line was on, both included. */
export interface CountedLine {
  orgId: string;
  line: string;
  from: Day;
  to: Day;
  /** Count only up to this day: a firm pays for the employees present until its client claimed the organization. */
  through?: Day;
}
/** An app that is on with nothing to pay here: in a person's own plan, or an app's grant (0.9.0, BAR-201). */
export interface Covered {
  app: App;
  plan: string;
  coveredBy: 'person-plan' | 'grant';
  /** The last day it is covered. Absent: it has no end. */
  until?: Day;
  /** The line that starts the day after `until`, while the engine has one planned. Never in `lines` as well. */
  next?: ComingLine;
}
/** `taxMinor` and `payer` are absent while nobody pays on `from`: there is no invoice address, so no VAT. */
export interface ComingLine {
  line: string;
  plan: string;
  /** Only for a year: `amountMinor` is then a year's (0.18.0). */
  interval?: 'year';
  amountMinor: number;
  taxMinor?: number;
  currency: string;
  from: Day;
  payer?: { accountId: string; name: string };
}
/** The operator's discount on a business (0.14.0, BAR-338): a whole percent off every charge made up to `until`, that day included. */
export interface Discount { percent: number; until: Day }
/** What a discount took off one amount, before VAT. The amount beside it is what is left. */
export interface DiscountTaken { percent: number; amountMinor: number }
export interface Subscription {
  orgId: string;
  status: SubscriptionStatus;
  /** BAR-341, 0.18.0: whether the engine takes purchases at all, the same for every organization. Absent, as from an older engine: it doesn't. */
  salesOpen?: boolean;
  /** Trialing because the client has claimed the organization and has no payer yet. */
  reason?: 'handover';
  payer?: { accountId: string; name: string; endsOn?: Day; group?: string };
  nextPayer?: NextPayer;
  graceEndsOn?: Day;
  /** The first day paid features are off if nothing is paid. */
  readOnlyFrom?: Day;
  unpaid?: { currency: string; since: Day; carriedMinor?: number } & Money;
  lines: Line[];
  covered: Covered[];
  /** While it has one that hasn't ended. The lines' prices are the full ones, whatever it is. */
  discount?: Discount;
  /** `countedLines`: per-unit lines come on top, counted after the month ends. `discount`: what the organization's discount takes off it, already out of the amounts. */
  nextCharge?: { on: Day; currency: string; countedLines: boolean; discount?: DiscountTaken; carriedMinor?: number } & Money;
  /** One-time setup fees still to be charged, inside `nextCharge` when it is the same day (0.10.0). Absent while nothing says the day: nobody pays then, paused or unpaid. */
  setupFees?: ComingFee[];
  request?: { id: string; expiresAt: string; lines: WantedLine[] };
  lastRequest?: LastRequest;
}
export interface ComingFee extends Money { app: App; /** `<app>.setup_fee`: what its charge is called. */ line: string; on: Day; currency: string }
/** What an operator gives: nothing here has a default. `month`: on its charge day at the earliest. */
export interface NewSetupFee { amountMinor: number; currency: string; month: Month }
/** An app's one setup fee for an organization, as the operator sees it. `month`, once charged: the month it was charged in. */
export interface SetupFee extends Money { app: App; line: string; month: Month; currency: string; charged: boolean }
/** With nobody paying there is no bill-to country, so no VAT and no total: `taxMinor` and `totalMinor` are absent, here and in `nextFull`. */
export interface LinePreview extends Price {
  currency: string;
  /**
   * 0.17.0, MUT-2827: what the account owes from earlier bills too small for the card (about 0.50 USD), on top of every amount here and
   * not in any of them. The card is charged `totalMinor + carriedMinor` on the first charge above zero (now, or `nextFull`). Absent when none.
   */
  carriedMinor?: number;
  /** An add-on beside a given plan that nothing follows: its last day. `nextFull` is charged only when it is on or before it (0.18.0). */
  endsOn?: Day;
  /** Today, or the day after the trial. */
  chargedOn: Day;
  /** The first charge of a whole period. */
  nextFull: { on: Day } & Price;
  /** The first charge at the full price, when what is charged before it is a first-year price. */
  later?: { on: Day } & Price;
  /** A per-unit line whose price has one: the least a month with any unit costs (0.10.0). `nextFull` is the price of one. */
  minimum?: Price;
}
export interface Price { amountMinor: number; taxMinor?: number; totalMinor?: number }

/** An app of an organization that a person's own plan pays for. */
export interface PersonCover {
  app: App;
  plan: string;
  /** Names the person's plan and not the person: every organization it covers has the same one. */
  planRef: string;
  interval: Interval;
  currency: string;
  /** The last day the plan is paid for, or on trial. */
  paidThrough: Day;
  /** False when it ends on `paidThrough`. */
  renews: boolean;
}
/** An app's plan that is on without anyone paying. No `until`: it has no end. */
export interface PlanGrant { app: App; plan: string; /** The last day it is on. */ until?: Day }
/** BAR-350: a plan an operator gave an organization, with why and by whom. */
export interface GivenPlan extends PlanGrant { orgId: string; /** Add-ons given with it, as lines. Absent when none. */ addOns?: string[]; reason: string; by: string }
/** The grant an organization has of its own after the move, and the person's it came from. */
export interface MovedGrant extends PlanGrant { orgId: string; until: Day; grantRef: string }
/**
 * What a person's grant covers and what of it has moved (BAR-195). `has_paid_plan`: the person has a plan of their own or was
 * ever charged, or one of these businesses pays already. Nobody moves them.
 */
export interface PersonMovePlan { uid: string; check: 'ok' | 'has_paid_plan'; lines: MovePlanLine[] }
/** `moved`: the business has its own grant. `until` is then that grant's; before, the person's own, if it ends. */
export interface MovePlanLine extends PlanGrant { orgId: string; /** Names the person's grant and not the person. */ grantRef: string; moved: boolean }
/** A business as the operator's pilot invoice list needs it (0.16.0, BAR-326). No email: `address` says if there is one. */
export interface PilotBusiness {
  orgId: string; name: string; /** Connected to it. */ apps: App[];
  language: 'ar' | 'he' | 'en'; currency: string;
  /** The owner's. `bounced`: the last mail to it came back. */
  address: 'ok' | 'missing' | 'bounced';
  /** Barmajiyat's own, or made for a test. */
  test: boolean;
  /** The month's, once issued. */
  invoice: PilotInvoice | null;
}
export interface PilotInvoice { number: string; issuedOn: Day; delivery: 'pending' | 'sent' | 'delivered' | 'bounced' | 'no_address' }
/** A payment request with every line at 100% off, so its total is 0. `listMinor` is a month's price before VAT, of one unit when there is a `unit`. */
export interface NewPilotInvoice {
  currency: string; language: 'ar' | 'he' | 'en'; note: string;
  lines: { app: App; line: string; listMinor: number; unit?: string; freeThrough?: Day; /** On the app's last pilot invoice (BAR-327). */ offer?: { until: Day; text: string } }[];
  /** The business's bill page, printed as a link and a QR code. Exactly when a line has an offer. */
  link?: string;
}
/** Who pays for one organization today, for the operator's move report (BAR-152). Ids only, no person's name or email. */
export interface OrgToday {
  orgId: string;
  status: SubscriptionStatus;
  payerAccountId?: string;
  lines: Line[];
  nextCharge?: { on: Day; currency: string; countedLines: boolean } & Money;
  covers: PersonCover[];
  /** Keys that are on without anyone paying. */
  grants: string[];
  /** The last day of each key in `grants` that ends (0.8.0). */
  grantsUntil?: Record<string, Day>;
  /** The plans that are on without anyone paying: the organization's own, or a person's that covers it (0.8.0). */
  planGrants?: PlanGrant[];
  /** Apps whose plan starts with no trial here. */
  trialsUsed: App[];
}

/** One line of one month, charged to one account. `orgId`, `line` and `month` name it: there is never a second. */
export interface Charge extends Money {
  orgId: string;
  line: string;
  month: Month;
  accountId: string | null;
  currency: string;
  /** A per-unit line: units charged, the price of one, and the days of the month the line was on, both included. */
  quantity?: number;
  unitMinor?: number;
  /** The month's minimum, only when it was charged instead of `quantity` × `unitMinor`: `amountMinor` is then the same (0.10.0). */
  minimumMinor?: number;
  from?: Day;
  to?: Day;
  /** Units counted only up to this day (a claimed organization's last month with the firm). */
  through?: Day;
  /** What the organization's discount took off: `amountMinor` is what is left, and `quantity` × `unitMinor` or `minimumMinor` the sum before it (0.14.0). */
  discount?: DiscountTaken;
  status: 'paid' | 'open';
  invoiceId: string | null;
}
/** A charge on an account's documents. `group`: the document's, when it is shared by a firm's clients. */
export interface AccountCharge extends Charge { group?: string }
/** What an account was charged in one month, whichever month each line is for. The amounts are the documents' own sums. */
export interface AccountCharges extends Money {
  currency: string;
  items: AccountCharge[];
  /** False while the month can still get a charge. */
  final: boolean;
  /** Organizations here that a client claimed from this account, with the claim day: its part ends there. */
  ended: { orgId: string; on: Day }[];
}
/** The months an account has something to show for, newest first. */
export interface StatementMonths { items: { month: Month; final: boolean }[] }
/** The client has claimed the organization from `previousOwner`, who must own the account that pays. */
export interface Claim { claimedOn?: Day | undefined; previousOwner: string }
export interface Handover { payerEndsOn: Day; graceEndsOn: Day }
export interface Invoice extends Money {
  id: string;
  accountId: string;
  group?: string;
  period: Month;
  issuedOn: Day;
  currency: string;
  /** With VAT. */
  totalMinor: number;
  status: 'paid' | 'open' | 'void';
  /** @deprecated 0.15.0: `issuedBy` and `provider`. */
  issuer: string;
  /** Who it is made out to: the organization's sold-to, or the paying firm's while it pays for a client. */
  billTo: SoldTo;
  /** The jurisdiction row it was made under, which it keeps. */
  provider: string;
  seller: string;
  issuedBy: 'provider' | 'mtb3a';
  /** The provider's own id for the payment, once there is one. */
  providerRef?: string;
  /** All that discounts took off its lines, before VAT. Absent when none did (0.14.0). */
  discountMinor?: number;
  /** 0.17.0, MUT-2827: what the card was charged with this document besides `totalMinor`, from earlier bills too small to charge. Only on a document the card was charged for. */
  carriedMinor?: number;
  lines: ({ orgId: string; line: string; month: Month; quantity?: number; discount?: DiscountTaken } & Money)[];
}
export interface Page<T> { items: T[]; nextCursor?: string }

export type EntitlementSource = { type: 'person-plan'; plan: string } | { type: 'line'; line: string } | { type: 'grant'; plan?: string };
export interface EntitlementItem { key: string; on: boolean; limits: Record<string, number>; sources: EntitlementSource[] }
/**
 * Why an app's keys are off (0.17.0, BAR-348): apart from "never bought", which has no entry. `unpaid`: the bill is past its
 * retries, so every paid app on it is read-only together, from `since`. `paused`: the operator paused the organization.
 * `ended`: the last plan or line of the app ran out on `lastDay`, and `since` is the day after. `lines`: what it applies to, plan and add-ons.
 */
export interface EntitlementState { app: App; state: 'unpaid' | 'ended' | 'paused'; since: Day; lastDay?: Day; lines: string[] }
export interface Entitlements { orgId: string; version: number; items: EntitlementItem[]; /** Absent while no app is in a state. */ states?: EntitlementState[]; nextChangeAt?: string }

/** Sent to the door after the engine commits; signed by the sender. */
export interface EngineEvent { id: string; type: 'entitlements.changed' | 'jurisdiction.changed'; orgId: string; version: number; at: string }
