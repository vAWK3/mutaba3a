import { trackPortal } from './portalAnalytics';

/** MUT-1552 (contract 2.110.0): an office partner's manager changes, when the server confirms. Counts and booleans only. */
export const trackClientManagerSet = (cleared: boolean): void => void trackPortal('client_manager_set', { cleared });
export const trackClientManagerReassigned = (moved: number): void => void trackPortal('client_manager_reassigned', { moved });

/** MUT-1551: an accountant set up their office (a new profile, or one they own). */
export const trackOfficeSetUp = (source: 'new' | 'existing'): void => void trackPortal('office_set_up', { source });
/** MUT-1551: an office owner invited a member (`role` lower case), and an invitee joined an office. */
export const trackOfficeMemberInvited = (role: string): void => void trackPortal('office_member_invited', { role });
export const trackOfficeMemberJoined = (role: string): void => void trackPortal('office_member_joined', { role });
