/**
 * MUT-2651 (ADR-792): whether `POST /admin/v1/organizations` refuses a firm with no owner. Required everywhere the
 * server runs; no environment variable turns it off. Only the test runner (vitest `setupFiles`) does, for the suites
 * that make a bare firm as a fixture; the owner tests pass `requireFirmOwner: true`.
 */
export const firmOwnerPolicy = { required: true };
