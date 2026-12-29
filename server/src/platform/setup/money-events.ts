import type { LedgerStore } from '../../repositories/ports.js';

/**
 * MUT-2506: a change of a business's Money setup, from whichever screen or job made it, reaches each connected app's
 * event feed as `money_setup.changed` (no values: the app re-reads). Listed here are the writes of what GET …/setup/money
 * answers; signature and stamp already move the business identity. Recorded after the write, as `customer.changed` is
 * (MUT-1899): a lost event is repaired by the app's next read. Wired only while BUSINESS_SETUP is on, so no app is sent
 * a type before it can read the setup.
 */
export const MONEY_WRITES = {
  paymentAccounts: ['create', 'update'],
  issuing: ['putIssuer', 'markSetup', 'putTaxConnection'],
  accountantGrants: ['invite', 'accept', 'signupAndAccept', 'revoke', 'leave', 'setCanWrite', 'declineInvite'],
} as const satisfies { [K in keyof LedgerStore]?: readonly (keyof LedgerStore[K])[] };

const REFUSED = new Set(['already_invited', 'limit', 'account_exists', 'unusable', 'cap_reached', 'stale', 'not_found']);

interface Written {
  kind?: string;
  organizationId?: string;
  grant?: { organizationId: string };
  record?: { organizationId: string };
}

/** The business the write changed, or null when it changed none. */
function changedBusiness(args: readonly unknown[], result: Written | null | undefined): string | null {
  // setCanWrite, revoke, leave and declineInvite answer null when there was no such grant.
  if (result === null || (result?.kind !== undefined && REFUSED.has(result.kind))) return null;
  const [first] = args;
  return result?.grant?.organizationId ?? result?.record?.organizationId ?? result?.organizationId
    ?? (typeof first === 'string' ? first : ((first as { organizationId?: string } | undefined)?.organizationId ?? null));
}

export function withMoneySetupEvents(store: LedgerStore, now: () => Date): LedgerStore {
  const wrapped: Record<string, unknown> = {};
  for (const [repository, methods] of Object.entries(MONEY_WRITES)) {
    const inner = store[repository as keyof typeof MONEY_WRITES] as unknown as Record<string, (...args: unknown[]) => Promise<unknown>>;
    wrapped[repository] = new Proxy(inner, {
      get(target, property) {
        const value = (target as Record<string | symbol, unknown>)[property];
        if (typeof value !== 'function') return value;
        if (!(methods as readonly string[]).includes(property as string)) return value.bind(target);
        return async (...args: unknown[]) => {
          const result = (await value.apply(target, args)) as Written | null | undefined;
          const organizationId = changedBusiness(args, result);
          if (organizationId) await store.partnerEvents.moneySetupChanged(organizationId, now());
          return result;
        };
      },
    });
  }
  // Not a copy: `{ ...store }` loses the methods of the store's class (`ping`, which /ready asks).
  return new Proxy(store, {
    get(target, property) {
      if (typeof property === 'string' && Object.hasOwn(wrapped, property)) return wrapped[property];
      const value: unknown = Reflect.get(target, property, target);
      return typeof value === 'function' ? value.bind(target) : value;
    },
  });
}
