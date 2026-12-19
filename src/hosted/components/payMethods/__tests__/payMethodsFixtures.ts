import { ORG_A, emptyProfileRoutes, fail, me, ok, profile, stubApi, type Handler } from '../../../__tests__/harness';

/** MUT-2277: shared fixtures for the ways-to-pay screens (server contract MUT-2274/2275). */
export const ACCOUNT_ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
export const M = {
  link: 'b0000000-0000-4000-8000-000000000001',
  bank: 'b0000000-0000-4000-8000-000000000002',
  phone: 'b0000000-0000-4000-8000-000000000003',
  office: 'b0000000-0000-4000-8000-000000000004',
  cheque: 'b0000000-0000-4000-8000-000000000005',
};

export const method = (kind: string, id: string, over: Record<string, unknown> = {}, shows: Record<string, unknown> = {}) => ({
  id,
  kind,
  onByDefault: true,
  paymentAccountId: null,
  url: null,
  chequePayee: null,
  officeHours: null,
  bankSharedAt: null,
  complete: true,
  shows: { kind: kind === 'BANK_TRANSFER' ? 'BANK_TRANSFER' : kind, ...shows },
  ...over,
});

export const BANK = method('BANK_TRANSFER', M.bank, { paymentAccountId: ACCOUNT_ID, bankSharedAt: '2026-12-18T10:00:00.000Z' }, { bankCode: '12', bankName: null, branchCode: '600', accountNumber: '123456785678', holderName: 'Nour Studio', iban: null });
export const PHONE = method('PHONE', M.phone, {}, { phone: '052-123 4567' });
export const OFFICE = method('OFFICE', M.office, {}, { address: '12 HaKarmel St', city: 'Haifa', hours: null });

export const payList = (methods: unknown[], over: Record<string, unknown> = {}) => ({
  version: 3,
  printedAccount: { id: ACCOUNT_ID, tail: '5678', bankCode: '12', bankName: null },
  methods,
  ...over,
});

export const printedAccount = {
  id: ACCOUNT_ID,
  kind: 'BANK',
  label: null,
  tail: '5678',
  bankCode: '12',
  currency: 'ILS',
  isDefault: true,
  archived: false,
  version: 1,
  createdAt: '2026-12-01T00:00:00.000Z',
  updatedAt: '2026-12-01T00:00:00.000Z',
  onDocuments: true,
  branchCode: '600',
  accountNumber: '123456785678',
  holderName: 'Nour Studio',
  iban: null,
};

export interface PortalOptions {
  owned?: boolean;
  features?: string[];
  list?: unknown;
  listStatus?: number;
  accounts?: unknown[];
  routes?: Record<string, Handler>;
  type?: 'BUSINESS' | 'PERSONAL';
}

/** The /v1/me person and the stub API every ways-to-pay screen test starts from. */
export function waysPortal(options: PortalOptions = {}) {
  const person = me([{ ...profile({ writerOfRecord: null, owned: options.owned ?? true, type: options.type ?? 'BUSINESS', access: { payments: 'read-write', expenses: 'read-write', capture: 'read-write' }, income: { received: true, owed: true, customer: 'required', owedNeedsMatter: false } }), taxIdentityState: 'ANSWERED' }]);
  person.user.features = options.features ?? ['how_to_pay', 'customer_reminders', 'client_identity', 'business_details'];
  return stubApi({
    'GET /v1/me': () => ok(person),
    ...emptyProfileRoutes(),
    'GET /v1/pay-methods': () => (options.listStatus ? fail(options.listStatus, 'NOT_FOUND') : ok(options.list ?? payList([]))),
    'GET /v1/payment-accounts': () => ok({ items: options.accounts ?? [printedAccount] }),
    [`GET /v1/profiles/${ORG_A}/tax-identity`]: () => fail(404, 'NOT_FOUND'),
    ...options.routes,
  });
}
