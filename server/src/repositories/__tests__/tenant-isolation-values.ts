/** MUT-2161: the dates and the marker every part of the tenant isolation world shares. */

export const at = (minute: number) => new Date(Date.UTC(2026, 11, 10, 9, minute));
export const TODAY = '2026-12-10';
export const FROM = '2026-01-01';
export const TO = '2027-12-31';
export const PAGE = { limit: 50, cursor: null };
export const noAudit = () => [];
/** In every name A's records carry, so a leak that drops the id still shows. */
export const MARK = 'TENANT-A-SECRET';
