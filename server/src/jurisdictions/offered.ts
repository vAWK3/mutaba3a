import { ApiError } from '../errors.js';
import { assertWithholdingAvailable } from '../issuing/withholding.js';
import type { LedgerStore } from '../repositories/ports.js';
import { rulesOf } from './organization.js';

/**
 * MUT-2754 (ADR-785): refusing what a business's country doesn't bring, with the answers the clients already read as "not
 * here": the Tax Authority as on a server without one, withholding as while WITHHOLDING_TAX is off.
 */
type RulesStore = { issuing: Pick<LedgerStore['issuing'], 'rulesFactsOf'> };

export const taxAuthorityOff = () => new ApiError('NOT_FOUND', 'Not found', { reason: 'TAX_AUTHORITY_OFF' });

/** The business's country gives allocation numbers, so it has a Tax Authority to connect to. */
export const hasClearance = async (store: RulesStore, organizationId: string): Promise<boolean> => (await rulesOf(store, organizationId)).clearance !== undefined;

export async function assertClearance(store: RulesStore, organizationId: string): Promise<void> {
  if (!(await hasClearance(store, organizationId))) throw taxAuthorityOff();
}

/** The business's country has registration numbers, so a client without one is worth pointing out (Home's suggestion). */
export const hasRegistrationNumbers = async (store: RulesStore, organizationId: string): Promise<boolean> => (await rulesOf(store, organizationId)).taxIdentity.registrationNumbers;

export const offersWithholding = async (store: RulesStore, organizationId: string): Promise<boolean> => (await rulesOf(store, organizationId)).offers.withholding;

/** `withholding` on a recorded payment: refused while the switch is off, and where the country has none. */
export async function assertWithholdingOn(store: RulesStore, organizationId: string, on: boolean, input: unknown): Promise<void> {
  if (input === undefined || input === null) return;
  assertWithholdingAvailable(on && (await offersWithholding(store, organizationId)), input);
}
