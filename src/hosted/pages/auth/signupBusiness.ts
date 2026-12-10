/** MUT-788: the business screen's fields and their required rule, pure so the screen and its tests agree. */
import type { HostedCurrency } from '../../format/currencies';

export type BusinessFieldError = 'name' | 'line1' | 'city' | 'country';

export interface BusinessForm {
  name: string;
  currency: HostedCurrency;
  line1: string;
  city: string;
  postalCode: string;
  country: string;
  /** MUT-1296: «I issue my invoices in another program», off unless chosen. */
  issuesElsewhere: boolean;
}

export const EMPTY_BUSINESS_FORM: BusinessForm = { name: '', currency: 'ILS', line1: '', city: '', postalCode: '', country: '', issuesElsewhere: false };

/** The fields that must be filled, in screen order. The postal code is optional. */
export function businessFieldErrors(form: BusinessForm): BusinessFieldError[] {
  const missing: BusinessFieldError[] = [];
  if (!form.name.trim()) missing.push('name');
  if (!form.line1.trim()) missing.push('line1');
  if (!form.city.trim()) missing.push('city');
  if (!form.country) missing.push('country');
  return missing;
}
