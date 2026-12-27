/**
 * MUT-2598: what must still be there when the person comes back from the Barmajiyat page, for this tab only: the setup
 * link's token (it left the address bar at once) and the partner code of a `/join` link.
 */
const SETUP_TOKEN_KEY = 'mtb3a.identity.setup-token';
const PARTNER_CODE_KEY = 'mtb3a.identity.partner-code';

export const keepSetupToken = (token: string): void => sessionStorage.setItem(SETUP_TOKEN_KEY, token);
export const keptSetupToken = (): string | null => sessionStorage.getItem(SETUP_TOKEN_KEY);
export const forgetSetupToken = (): void => sessionStorage.removeItem(SETUP_TOKEN_KEY);

export const keepPartnerCode = (code: string): void => sessionStorage.setItem(PARTNER_CODE_KEY, code);
export const keptPartnerCode = (): string | null => sessionStorage.getItem(PARTNER_CODE_KEY);
export const forgetPartnerCode = (): void => sessionStorage.removeItem(PARTNER_CODE_KEY);
