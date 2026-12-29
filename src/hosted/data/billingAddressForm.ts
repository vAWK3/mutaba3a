import { ApiError, apiErrorField, apiErrorReason, type BillingDetails, type CreateProfileRequest, type SaveBillingDetailsRequest } from '../api/client';

/** MUT-2420: the billing address's fields and their required rule, pure, shared by New profile, signup and the drawer. */
export interface BillingAddressDraft {
  country: string;
  legalName: string;
  line1: string;
  city: string;
  postalCode: string;
  taxNumber: string;
}
export type BillingAddressField = keyof BillingAddressDraft;

export const EMPTY_BILLING_ADDRESS: BillingAddressDraft = { country: '', legalName: '', line1: '', city: '', postalCode: '', taxNumber: '' };

/** The server's limits (SaveBillingDetailsRequest). */
export const BILLING_ADDRESS_MAX: Readonly<Record<Exclude<BillingAddressField, 'country'>, number>> = { legalName: 200, line1: 200, city: 100, postalCode: 20, taxNumber: 32 };

const REQUIRED = ['country', 'legalName', 'line1', 'city'] as const satisfies readonly BillingAddressField[];

/** The fields still to fill, in screen order. */
export const missingBillingFields = (draft: BillingAddressDraft): BillingAddressField[] => REQUIRED.filter((field) => !draft[field].trim());

export const billingDetailsBody = (draft: BillingAddressDraft): SaveBillingDetailsRequest => ({
  legalName: draft.legalName.trim(),
  line1: draft.line1.trim(),
  city: draft.city.trim(),
  country: draft.country,
  ...(draft.postalCode.trim() ? { postalCode: draft.postalCode.trim() } : {}),
  ...(draft.taxNumber.trim() ? { taxNumber: draft.taxNumber.trim() } : {}),
});

/** A new business's own address too: its documents and Business details read it there. */
export function newBusinessAddress(draft: BillingAddressDraft): Pick<CreateProfileRequest, 'address' | 'billingDetails'> {
  const billingDetails = billingDetailsBody(draft);
  const { line1, city, country, postalCode } = billingDetails;
  return { address: { line1, city, country, ...(postalCode ? { postalCode } : {}) }, billingDetails };
}

/** What is saved or prepared, as the inputs hold it; an unknown country stays unchosen. */
export const billingDraftOf = (details: BillingDetails): BillingAddressDraft => ({
  country: details.country ?? '',
  legalName: details.legalName ?? '',
  line1: details.line1 ?? '',
  city: details.city ?? '',
  postalCode: details.postalCode ?? '',
  taxNumber: details.taxNumber ?? '',
});

export type BillingSaveProblem = 'conflict' | 'countryLocked' | 'countryInvalid' | 'failed';

export function billingSaveProblemOf(error: unknown): BillingSaveProblem {
  if (!(error instanceof ApiError)) return 'failed';
  const reason = apiErrorReason(error);
  if (reason === 'VERSION_MISMATCH') return 'conflict';
  if (reason === 'COUNTRY_LOCKED') return 'countryLocked';
  if (reason === 'COUNTRY_INVALID' || apiErrorField(error) === 'country') return 'countryInvalid';
  return 'failed';
}
