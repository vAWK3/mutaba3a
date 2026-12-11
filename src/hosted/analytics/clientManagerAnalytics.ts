import { trackPortal } from './portalAnalytics';

/** MUT-1552 (contract 2.110.0): an office partner's manager changes, when the server confirms. Counts and booleans only. */
export const trackClientManagerSet = (cleared: boolean): void => void trackPortal('client_manager_set', { cleared });
export const trackClientManagerReassigned = (moved: number): void => void trackPortal('client_manager_reassigned', { moved });
