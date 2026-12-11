import { trackPortal } from './portalAnalytics';

/**
 * MUT-1412 (epic MUT-1400, contract 2.69.0): the accountant's client drawer and Full details. Counts and enums only: never a
 * value, a name or a number.
 */
export type CopiedField = 'company_number' | 'id_number' | 'withholding_file' | 'vat_file' | 'phone' | 'email';

export const trackClientDrawerOpened = (): void => void trackPortal('client_drawer_opened', {});
export const trackClientDetailsOpened = (): void => void trackPortal('client_details_opened', {});
export const trackClientNumberSet = (source: 'proposed' | 'typed'): void => void trackPortal('client_number_set', { source });
export const trackTaxIdentityEditedByAccountant = (): void => void trackPortal('tax_identity_edited', { by: 'accountant' });
export const trackValueCopied = (field: CopiedField): void => void trackPortal('value_copied', { field });
