import type { HostedProfile } from '../api/client';
import { useIssuerLogoUrl } from '../data/issuingQueries';
import { useIsLocalMode } from '../session/mode';

/**
 * A profile's logo in its row (MUT-646 issuer logo, set in invoicing setup). Shown only where a server holds it: never
 * signed out. `hasLogo` on the profile says whether one is set; without it nothing is shown.
 */
export function ProfileLogo({ profile }: { profile: HostedProfile }) {
  const local = useIsLocalMode();
  const src = useIssuerLogoUrl(profile.id, !local && profile.hasLogo === true);
  if (!src) return null;
  return <img className="hp-profile-logo" src={src} alt="" />;
}
