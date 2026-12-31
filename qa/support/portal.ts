import type { Page, Request, Route } from '@playwright/test';
import { isPageOfItems } from './contractShapes';
import { waitingBody } from './waitingStub';
import { countryLayers } from '../../server/src/billing-details/view';

/**
 * A signed-in hosted portal with every /v1 call stubbed (MUT-191), so a portal
 * spec needs no server. `/v1/me` answers with the given profiles; lists answer
 * with the given customers or empty pages; writes are recorded for the spec.
 */

/** PORTAL_LANGUAGE_KEY in src/hosted/i18n/HostedLanguageProvider.tsx */
export const PORTAL_LANGUAGE_KEY = 'mutaba3a-portal-language';

const STAMP = '2026-10-01T09:00:00.000Z';
export const OFFICE_A = '11111111-1111-4111-8111-111111111111';
export const OFFICE_B = '22222222-2222-4222-8222-222222222222';
export const FIRM = '33333333-3333-4333-8333-333333333333';
export const NEW_PROFILE = '44444444-4444-4444-8444-444444444444';

/** The signed-in person's id in meBody (MUT-373: owners name them). */
export const QA_USER_ID = '99999999-9999-4999-8999-999999999999';

/** MUT-373: one owner of an owned profile, as /v1/me lists it. */
/** MUT-1099 (MUT-1098, MUT-834): one row of a profile's `ownerInvites`. */
export interface StubOwnerInvite {
  id: string;
  email: string;
  kind: 'CO_OWNER' | 'HANDOVER';
  state: 'pending' | 'declined' | 'ended';
  invitedAt: string;
  expiresAt: string;
  targetUserId: string | null;
}

export interface StubOwner {
  userId: string;
  name: string | null;
  email: string;
  creator: boolean;
}

export interface StubProfile {
  /** MUT-2706: the server says this person can open the business's bill. */
  barmajiyatBill?: boolean;
  id: string;
  name: string;
  type: 'BUSINESS' | 'PERSONAL' | null;
  owned: boolean;
  writerOfRecord: 'MALAFAT' | null;
  /** MUT-2028: `income.owedVatDefault` (null = the profile charges no VAT, the choice is hidden) and the rate it splits at. */
  owedVat?: { owedVatDefault: boolean | null; owedVatRateBasisPoints: number | null };
  /** MUT-300, MUT-960: a team (the caller is OWNER unless `role` says otherwise); off when absent. */
  firm?: boolean;
  /** MUT-1551: the profile is an accountant office (`accountantOffice` on the profile). */
  accountantOffice?: boolean;
  role?: 'OWNER' | 'BOOKKEEPER' | 'SUBMITTER';
  /** MUT-727: Malafat names the firm's members (`managedInMalafat` on the profile); with FakeApi's `malafatIssuing`, its invoicing setup is managed there. */
  managedInMalafat?: boolean;
  /** MUT-1894: MTB3A owns this connected firm's money (the per-firm switch is on). */
  moneyInMtb3a?: boolean;
  /** MUT-712: the person's money role on a Malafat firm: what /v1/me publishes. Default SUBMITTER (expenses only). */
  moneyRole?: 'PARTNER' | 'BOOKKEEPER' | 'SUBMITTER';
  /** MUT-373: who owns it, creator first; an owned profile defaults to the signed-in person alone. */
  owners?: StubOwner[];
  /** MUT-1099: the profile's owner invitations (OWNER_INVITES on); absent = off (`ownerInvites: null`). */
  ownerInvites?: StubOwnerInvite[];
  /** MUT-704: the plan's owner seats, creator included (Solo 1, Business and Firm 3); default 3. */
  ownerLimit?: number;
  /** MUT-373: the person's built-in personal profile. */
  personalDefault?: boolean;
  /** MUT-846: the creator's plan is ending (a co-owned profile, /v1/me `coverageEnding`); absent while covered. */
  coverageEnding?: { reason: 'closing' | 'cancelling' | 'lapsing'; endsAt: string };
  /** MUT-358/362: the profile's billing entitlement as /v1/me reports it; absent = the field is left out. */
  billing?: { state: 'ACTIVE' | 'GRACE' | 'READ_ONLY' | 'LOCKED'; source: 'MALAFAT' | 'OPERATOR' | 'STRIPE' | 'TRIAL' | 'NONE'; tier: 'SOLO' | 'BUSINESS' | 'FIRM' | 'FREELANCER' | null; until: string | null };
  /** MUT-646/MUT-788: the profile has an issuer logo (/v1/me `hasLogo`); FakeApi (`invoicing` on) serves the picture. */
  hasLogo?: boolean;
  /** MUT-307: the firm requires approval of submitters' expenses. */
  requireApproval?: boolean;
  /** MUT-312: the firm's months are closed through this one (YYYY-MM). */
  closedThroughMonth?: string | null;
  /** MUT-2767: the person only reads this profile (an accountant with read access). */
  readOnly?: boolean;
  /** MUT-1423: bills on a business profile that is not a firm (the server publishes access.bills on every business profile). */
  bills?: boolean;
  /** A role that reads bills and offers nothing (`access.bills: read`); read-write when absent. */
  billsAccess?: 'read' | 'read-write';
  /** MUT-1296: «I issue my invoices in another program» (a Business profile only); off when absent. */
  issuesInvoicesElsewhere?: boolean;
  /** MUT-1468: "Bills due after N days"; 30 when absent. */
  billTermDays?: number;
  /** MUT-1578 (BUSINESS_DETAILS on): «Do customers pay you by transfer?» as answered; null = not asked; left out when absent. */
  customersPayByTransfer?: boolean | null;
}

/** MUT-787: the account roles /v1/me carries: `business` is the person's own choice, `accountant` is the operator's. */
export interface StubRoles {
  business: boolean;
  accountant: boolean;
  /** MUT-787 (ADR-363): the signup choice was made; a stub person has made it unless a spec says otherwise. */
  choiceMade?: boolean;
}

export const office = (id: string, name: string): StubProfile => ({ id, name, type: 'BUSINESS', owned: true, writerOfRecord: null });
export const malafatFirm = (): StubProfile => ({ id: FIRM, name: 'Haddad & Partners', type: null, owned: false, writerOfRecord: 'MALAFAT' });

/** MUT-1894: the same firm once MTB3A owns its money: the role decides, and nothing is read-only. */
export const malafatFirmOn = (role: 'OWNER' | 'BOOKKEEPER' = 'OWNER'): StubProfile => ({ id: FIRM, name: 'Haddad & Partners', type: 'BUSINESS', owned: role === 'OWNER', writerOfRecord: null, firm: true, role, managedInMalafat: true, moneyInMtb3a: true });

/** MUT-305: what /v1/me's `access` and `income` say for a firm SUBMITTER (firm-books.md §4.2). */
const SUBMITTER_ACCESS = { payments: 'none', expenses: 'read-write', capture: 'none', customers: 'read', projects: 'read', summaries: 'none', conversions: 'none', issuing: 'none', attachments: 'none', agreements: 'none' };

export function hostedProfile(p: StubProfile) {
  const fed = p.writerOfRecord === 'MALAFAT';
  const submitter = p.firm === true && p.role === 'SUBMITTER';
  return {
    id: p.id,
    name: p.name,
    ...(p.coverageEnding ? { coverageEnding: p.coverageEnding } : {}),
    ...(p.barmajiyatBill ? { barmajiyatBill: true as const } : {}),
    source: 'hosted',
    defaultCurrency: 'ILS',
    timezone: 'Asia/Jerusalem',
    writerOfRecord: p.writerOfRecord,
    access: submitter
      ? { ...SUBMITTER_ACCESS, bills: 'none' }
      : {
          // MUT-712: a Malafat firm's money is the person's role's (default SUBMITTER: expenses only).
          ...(p.readOnly
            ? { payments: 'read', expenses: 'read', capture: 'read' }
            : fed && (p.moneyRole ?? 'SUBMITTER') === 'SUBMITTER'
            ? { payments: 'read', expenses: 'read-write', capture: 'read' }
            : { payments: 'read-write', expenses: 'read-write', capture: 'read-write' }),
          // MUT-308/309 (ADR-360): bills on a firm; MUT-305's SUBMITTER has none.
          ...(p.firm || p.bills ? { bills: p.billsAccess ?? 'read-write' } : {}),
        },
    income: submitter
      ? { received: false, owed: false, customer: 'optional', owedNeedsMatter: false }
      : fed
        ? { received: (p.moneyRole ?? 'SUBMITTER') !== 'SUBMITTER', owed: p.moneyRole === 'PARTNER', customer: 'linked-or-none', owedNeedsMatter: true }
        : { received: true, owed: true, customer: 'optional', owedNeedsMatter: false, ...(p.owedVat ?? {}) },
    isPersonalDefault: p.personalDefault ?? false,
    owned: p.owned,
    owners: p.owned ? (p.owners ?? [{ userId: QA_USER_ID, name: 'Nour Haddad', email: 'nour@office.ps', creator: true }]) : null,
    firmRequestedBy: null,
    // MUT-1099: owner invites are off in the stub unless a spec seeds them (an array, even empty, turns them on).
    ownerInvites: p.ownerInvites ?? null,
    ownerLimit: p.ownerLimit ?? 3,
    type: p.type,
    version: 1,
    // MUT-960: `firm` repeats `team`; the books-grade fields follow the type (`business`), as the server says.
    firm: p.firm ?? false,
    managedInMalafat: p.managedInMalafat ?? false,
    ...(p.moneyInMtb3a ? { moneyInMtb3a: true } : {}),
    team: p.firm ?? false,
    business: !(p.personalDefault ?? false) && p.type !== 'PERSONAL',
    ...(p.accountantOffice ? { accountantOffice: true } : {}),
    role: p.firm ? (p.role ?? 'OWNER') : null,
    requireApproval: Boolean(p.firm && p.requireApproval),
    closedThroughMonth: p.closedThroughMonth ?? null,
    firmRequestedAt: null,
    ...(p.billing ? { billing: p.billing } : {}),
    ...(p.hasLogo ? { hasLogo: true } : {}),
    issuesInvoicesElsewhere: p.type === 'BUSINESS' && p.issuesInvoicesElsewhere === true,
    ...(p.customersPayByTransfer !== undefined ? { customersPayByTransfer: p.customersPayByTransfer } : {}),
    billTermDays: p.billTermDays ?? 30,
  };
}

export function customer(i: number) {
  return {
    id: `0000${String(i).padStart(4, '0')}-0000-4000-8000-000000000000`,
    name: `Client ${i + 1}`,
    email: null,
    phone: null,
    notes: null,
    vatTreatment: 'STANDARD_RATED',
    status: 'ACTIVE',
    archivedAt: null,
    taxId: null as string | null,
    // MUT-1899: the server's derived flag; the fake keeps it in step with taxId on PATCH.
    noTaxId: true as boolean,
    address: null as string | null,
    documentsPreference: null as string | null,
    country: null as string | null,
    externalReference: null,
    version: 1,
    createdAt: STAMP,
    updatedAt: STAMP,
  };
}

export interface PortalStub {
  /** Bodies of every PATCH /v1/me/malafat-suggestions, in order. */
  malafatChanges: unknown[];
}

/** The signed-in person's `/v1/me` answer for these profiles (the shape openSignedInPortal serves). */
/** MUT-324: the terms version the QA fake reports, and the one the setup page is asked to accept. */
export const QA_TERMS_VERSION = '2026-12-30';
/**
 * MUT-354: the release each portal acceptance sends, `web-v<the version the build reports>`. A pattern, not a
 * value: a QA build may run as another version (MUTABA3A_APP_VERSION).
 */
export const QA_CLIENT_RELEASE = /^web-v\d+\.\d+\.\d+$/;

export function meBody(
  profiles: StubProfile[],
  language: 'en' | 'ar' | 'he' = 'en',
  suggestions = { off: false, dismissed: [] as string[] },
  terms: { version: string; accepted: boolean } | null = { version: QA_TERMS_VERSION, accepted: true },
  /** MUT-787: a plain business owner by default; the accountant surfaces need `accountant: true` (the operator's flag). */
  roles: StubRoles = { business: true, accountant: false },
) {
  return {
    user: {
      id: QA_USER_ID,
      email: 'nour@office.ps',
      displayName: 'Nour Haddad',
      locale: language,
      malafatSuggestions: suggestions,
      // MUT-418: this person answered the first-run trial step long ago (the portal-live app covers it).
      trialPrompt: { welcomedAt: '2026-10-01T09:00:00.000Z', welcomeAnswer: 'skipped', bannerSnoozedUntil: null },
      status: 'ACTIVE',
      // MUT-333: not closing (FakeApi tracks a closing of its own).
      closure: null as { requestedAt: string; deleteAfter: string } | null,
      // MUT-433: no operator-granted features.
      features: [] as string[],
      roles: { choiceMade: true, ...roles },
    },
    profiles: profiles.map(hostedProfile),
    limits: { ownedProfiles: profiles.filter((p) => p.owned).length, maxOwnedProfiles: 6 },
    terms,
    // MUT-2420: what each country brings, as the server sends it with CORE_INVOICING on; Add a business reads it.
    countryLayers: countryLayers(),
  };
}

/**
 * A spec's own answer for a /v1 call, asked before the defaults below: return
 * true once it has fulfilled (or aborted) the route, false to fall through.
 */
export type PortalHandler = (route: Route, request: Request, url: URL) => Promise<boolean> | boolean;

export async function openSignedInPortal(
  page: Page,
  {
    profiles,
    clients = 0,
    language = 'en',
    path,
    handle,
    chooseLanguage = true,
    beforeGoto,
  }: {
    profiles: StubProfile[];
    clients?: number;
    language?: 'en' | 'ar' | 'he';
    path: string;
    handle?: PortalHandler;
    /** false: store no language choice, so the portal's own default and the account's locale apply (MUT-209, MUT-236). */
    chooseLanguage?: boolean;
    /** Runs after the portal's own catch-all /v1 route is registered and before the first navigation: a route added here wins over it. */
    beforeGoto?: () => Promise<void>;
  },
): Promise<PortalStub> {
  const stub: PortalStub = { malafatChanges: [] };
  let list = profiles;
  let suggestions = { off: false, dismissed: [] as string[] };
  const json = (body: unknown, status = 200) => ({ status, contentType: 'application/json', body: JSON.stringify(body) });

  await page.route('**/v1/**', async (route) => {
    const request = route.request();
    const { pathname } = new URL(request.url());
    const method = request.method();
    if (handle && (await handle(route, request, new URL(request.url())))) return;
    if (method === 'GET' && pathname === '/v1/me') return route.fulfill(json(meBody(list, language, suggestions)));
    if (method === 'PATCH' && pathname === '/v1/me/malafat-suggestions') {
      const change = request.postDataJSON() as { off?: boolean; dismiss?: string[] };
      stub.malafatChanges.push(change);
      suggestions = {
        off: change.off ?? suggestions.off,
        dismissed: [...new Set([...suggestions.dismissed, ...(change.dismiss ?? [])])],
      };
      return route.fulfill(json(suggestions));
    }
    if (method === 'POST' && pathname === '/v1/profiles') {
      const body = request.postDataJSON() as { name: string; type: 'BUSINESS' | 'PERSONAL' };
      const created: StubProfile = { id: NEW_PROFILE, name: body.name, type: body.type, owned: true, writerOfRecord: null };
      list = [created, ...list];
      return route.fulfill(json(hostedProfile(created), 201));
    }
    if (method === 'GET' && pathname === '/v1/summaries/organization') return route.fulfill(json({ asOf: '2026-10-15', currencies: [] }));
    // MUT-774: the clients list's Balance column; an empty list of balances, not a page of items.
    if (method === 'GET' && pathname === '/v1/customer-balances') return route.fulfill(json({ asOf: '2026-10-15', balances: [] }));
    if (method === 'GET' && pathname === '/v1/customers') {
      return route.fulfill(json({ items: Array.from({ length: clients }, (_, i) => customer(i)), nextCursor: null }));
    }
    // MUT-676: no Get started steps (the shape of GET /v1/me/get-started, not a page of items: You reads steps.length).
    if (method === 'GET' && pathname === '/v1/me/get-started') return route.fulfill(json({ steps: [], dismissed: false }));
    // MUT-260: no receipts library unless a spec turns it on (FakeApi `receipts`), as on a server with it off.
    if (pathname.startsWith('/v1/receipts')) return route.fulfill(json({ error: { code: 'NOT_FOUND', message: 'Not stubbed' } }, 404));
    // MUT-794: Home reads needs-receipt as {groups, needsInvoice}; the empty list below crashed it (a spec landing on Home); unstubbed is a 404.
    if (method === 'GET' && pathname === '/v1/expenses/needs-receipt') return route.fulfill(json({ error: { code: 'NOT_FOUND', message: 'Not stubbed' } }, 404));
    // MUT-1575: the owner's Business details row reads the issuing setup ({missing: []}); unstubbed it is a 404, as on a server with issuing off (the page-shaped fallback below crashed it).
    if (method === 'GET' && pathname === '/v1/issuing/setup') return route.fulfill(json({ error: { code: 'NOT_FOUND', message: 'Not stubbed' } }, 404));
    if (method === 'GET' && (pathname === '/v1/waiting' || pathname === '/v1/clients/waiting')) return route.fulfill(json(waitingBody([])));
    // A read the contract calls a page of rows is empty; any other shape is a 404, as an empty list there breaks the page.
    if (method === 'GET' && isPageOfItems(pathname)) {
      console.warn(`[qa] nothing answers GET ${pathname}: sent an empty list`);
      return route.fulfill(json({ items: [], nextCursor: null }));
    }
    if (method === 'GET') console.warn(`[qa] nothing answers GET ${pathname}: sent a 404`);
    return route.fulfill(json({ error: { code: 'NOT_FOUND', message: 'Not stubbed' } }, 404));
  });
  if (chooseLanguage) await page.addInitScript(
    ([key, value]) => {
      try {
        localStorage.setItem(key, value);
      } catch {
        // storage blocked: the default language applies
      }
    },
    [PORTAL_LANGUAGE_KEY, language] as const,
  );
  await beforeGoto?.();
  await page.goto(path);
  return stub;
}

const CLOSED_DOORS = { signup: false, recovery: false, malafatSignIn: false, signInCode: false, starterPlan: false, openSignup: false };

export interface SignedOutServer {
  /** Every /v1 request that reached the "server", as "METHOD /path". */
  requests: string[];
}

/** A browser with nobody signed in: the server answers 401 to everything and counts what it was asked (MUT-286). */
export async function signedOutServer(page: Page, language: 'en' | 'ar' | 'he' | null = 'en'): Promise<SignedOutServer> {
  const server: SignedOutServer = { requests: [] };
  await page.context().route('**/v1/**', async (route) => {
    const request = route.request();
    // MUT-368 D1 / MUT-737: the sign-in page's public doors check is answered like the real server, which never answers it
    // 401. It carries no record, so it is not counted.
    if (request.method() === 'GET' && new URL(request.url()).pathname === '/v1/self-service') {
      await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(CLOSED_DOORS) });
      return;
    }
    server.requests.push(`${request.method()} ${new URL(request.url()).pathname}`);
    await route.fulfill({ status: 401, contentType: 'application/json', body: JSON.stringify({ error: { code: 'UNAUTHENTICATED', message: 'Sign in' } }) });
  });
  if (language) await page.context().addInitScript(([key, value]) => localStorage.setItem(key, value), [PORTAL_LANGUAGE_KEY, language] as const);
  return server;
}

/** MUT-1334: the Receipts page is a list from 1024 px and the grid of cards below it; a spec about its cards sets this first. */
export const GRID_VIEWPORT = { width: 820, height: 1100 };

/** MUT-2420 (ADR-785, CORE_INVOICING): a new business's first step, its billing address, filled for Israel; then Next. */
export async function passBillingAddress(page: Page): Promise<void> {
  const drawer = page.getByRole('dialog', { name: 'Add a business' });
  await drawer.getByRole('combobox', { name: /Country/ }).selectOption('IL');
  await drawer.getByLabel(/^Legal name/).fill('QA business');
  await drawer.getByLabel(/^Address/).fill('1 Test Street');
  await drawer.getByLabel(/^City/).fill('Nazareth');
  await drawer.getByRole('button', { name: 'Next' }).click();
}
