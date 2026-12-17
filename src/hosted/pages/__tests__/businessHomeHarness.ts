import { ORG_A, emptyProfileRoutes, me, ok, profile, renderPortal, stubApi, type Handler } from '../../__tests__/harness';
import type { HostedProfile, IssuingSetup, ProfileHome } from '../../api/client';
import { CUSTOMERS } from './fixtures';

/** MUT-2145 / MUT-2146: the business Home's portal harness, shared by its two test files. */

export const HOME = `/p/${ORG_A}`;
const SETUP: IssuingSetup = {
  steps: {
    details: 'done',
    logo: 'later',
    defaults: 'done',
    numbering: 'done',
    taxAuthority: 'later',
  },
  canIssue: true,
  missing: [],
  introSeen: true,
  hasLogo: false,
  hasSignature: false,
  hasStamp: false,
  country: 'IL',
  countryLocked: false,
  liveJurisdictions: ['IL'],
};
const issuer = {
  legalName: 'Studio',
  vatId: '516123452',
  country: 'IL',
  dealerType: 'LICENSED',
  address: null,
  city: null,
  phone: null,
  email: null,
  website: null,
  ink: 'BLACK',
  documentStyle: 'PROFESSIONAL',
  pricesIncludeVat: false,
  defaultLanguage: 'en',
  paymentTermsDays: 30,
  bankDetails: null,
  footerNote: null,
  version: 1,
};
const RULES = {
  country: 'IL',
  live: true,
  rulesVersion: '1',
  rules: {
    currency: { base: 'ILS', issuing: ['ILS'], foreign: [], rateSource: 'BOI' },
    languages: { available: ['he', 'ar', 'en'], default: 'he' },
    taxId: { scheme: 'IL_TAX_ID', pattern: '^\\d{9}$', maxLength: 9 },
    vat: { perLineExemption: true },
    documentTypes: [],
    dealerTypes: [
      {
        value: 'LICENSED',
        labelKey: 'IL.LICENSED',
        issues: ['TAX_INVOICE', 'RECEIPT'],
        exemptFromVat: false,
        defaultType: 'TAX_INVOICE',
        entryTypes: { owed: [], received: [] },
        quoteTargets: [],
      },
    ],
    clearance: null,
    vatTreatments: [{ value: 'STANDARD', legendKey: null }],
  },
};

export const D = (n: number) => `d000000${n}-0000-4000-8000-000000000000`;
export const R = (n: number) => `e000000${n}-0000-4000-8000-000000000000`;
export const issued = (n: number, issuedOn: string, over: Partial<ProfileHome['documents']['items'][number]> = {}) => ({
  id: D(n),
  kind: 'TAX_INVOICE' as const,
  number: `INV-${n}`,
  customerName: `Customer ${n}`,
  issuedOn,
  problem: null,
  ...over,
});
export const received = (n: number, receivedOn: string) => ({
  id: R(n),
  kind: 'BILL' as const,
  party: `Supplier ${n}`,
  receivedOn,
});

export function homeRead(over: Partial<ProfileHome> = {}): ProfileHome {
  return {
    profileId: ORG_A,
    generatedAt: '2026-12-17T10:00:00.000Z',
    needsYou: { status: 'ok', cards: [], overflow: {} },
    documents: { status: 'ok', items: [] },
    received: { status: 'ok', items: [] },
    customers: { status: 'ok', items: [] },
    accountant: null,
    statements: null,
    ...over,
  } as ProfileHome;
}

export function portal(
  options: {
    features?: string[];
    read?: Handler;
    routes?: Record<string, Handler>;
    path?: string;
    business?: boolean;
    access?: Partial<HostedProfile['access']>;
  } = {},
) {
  const shop = profile({
    writerOfRecord: null,
    owned: true,
    type: options.business === false ? 'PERSONAL' : 'BUSINESS',
    issuesInvoicesElsewhere: false,
    income: {
      received: true,
      owed: true,
      customer: 'linked-or-none',
      owedNeedsMatter: false,
    },
    access: {
      payments: 'read-write',
      expenses: 'read-write',
      capture: 'read-write',
      ...options.access,
    },
  });
  const account = me([shop]);
  account.user.features = [...account.user.features, 'invoicing', ...(options.features ?? ['business_home', 'issue_first', 'review_inbox'])];
  const api = stubApi({
    'GET /v1/me': () => ok(account),
    ...emptyProfileRoutes(),
    'GET /v1/customers': () => ok({ items: CUSTOMERS, nextCursor: null }),
    'GET /v1/receipts/counts': () => ok({ toReview: 0, filed: 0 }),
    'GET /v1/review/counts': () => ok({ total: 0, unknownDirection: 0, byDirection: { IN: 0, OUT: 0 } }),
    'GET /v1/issuing/setup': () => ok(SETUP),
    'GET /v1/issuer': () => ok(issuer),
    'GET /v1/issuing/rules': () => ok(RULES),
    [`GET ${HOME}/home`.replace('/p/', '/v1/profiles/')]: options.read ?? (() => ok(homeRead())),
    ...options.routes,
  });
  return { ...renderPortal(options.path ?? HOME), api };
}

