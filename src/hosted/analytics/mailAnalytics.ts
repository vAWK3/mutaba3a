import { countPublicPage, trackPortal } from './portalAnalytics';

/**
 * MUT-2054 (contract 2.246.0): the Weekly guide switch turned on or off. In settings it leaves through `trackPortal`
 * (opted-in people only); from a mail's page through the cookieless instance, as the contract says for that page.
 */
export const trackMailPrefChanged = (on: boolean) => void trackPortal('mail_prefs_changed', { category: 'weekly_guide', state: on ? 'on' : 'off', place: 'portal_settings' });

export const countMailLinkPref = (on: boolean) => countPublicPage({ event: 'mail_prefs_changed', properties: { category: 'weekly_guide', state: on ? 'on' : 'off', place: 'mail_link' } });
