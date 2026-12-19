import type { Schemas } from '../../api/client';

/** MUT-2276: pure rules of the statement page's Ways to pay. */
export type PayEvent = Schemas['StatementPayEventRequest'];
export type PayMethodName = NonNullable<PayEvent['method']>;
export type PayAction = NonNullable<PayEvent['action']>;

const MAPS_SEARCH = 'https://www.google.com/maps/search/?api=1&query=';

/** The statement page only opens links the server also checked: https, nothing else (a javascript: URL never becomes a button). */
export function isHttps(url: string): boolean {
  try {
    return new URL(url).protocol === 'https:';
  } catch {
    return false;
  }
}

export const telHref = (phone: string): string => `tel:${phone.replace(/[^\d+]/g, '')}`;
export const mapsHref = (address: string, city: string | null): string => `${MAPS_SEARCH}${encodeURIComponent(city ? `${address}, ${city}` : address)}`;

