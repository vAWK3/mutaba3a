/**
 * The address people forward receipts to (epic MUT-1067, ADR-390, MUT-1257): its own domain, because the apex
 * domain's mail is Microsoft 365's. The website names it before anyone is signed in, so it cannot ask the API;
 * `src/pages/landing/__tests__/forwardSection.test.tsx` keeps it equal to the server's `RECEIPTS_ADDRESS`.
 */
export const RECEIPTS_ADDRESS = 'receipts@mtb3a.cloud';
