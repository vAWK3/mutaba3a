import { countPublicPage } from '../analytics/portalAnalytics';

/** Where a dismissal is kept: this tab's session only, so the bar is back next session (MUT-289). */
export const LOCAL_MARKER_DISMISSED_KEY = 'mtb3a.localMarker.dismissed';

type MarkerAction = 'signup' | 'app' | 'sign_in' | 'dismiss';
type MarkerPlace = 'bar' | 'settings';

/** Signed out there is no consent to ask, so the count goes the welcome's cookieless way (ADR-230, ADR-511). */
export function countLocalMarker(action: MarkerAction, place: MarkerPlace): void {
  countPublicPage({ event: 'local_marker_clicked', properties: { action, place } });
}
