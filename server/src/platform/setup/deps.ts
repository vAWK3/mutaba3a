import type { IdentityVerifier } from '../../identity/token.js';
import type { TeamMembershipChecker } from '../../identity/team-membership.js';

/** MUT-2505: what the setup routes run on. Built only with BUSINESS_SETUP on. */
export interface BusinessSetupDeps {
  /** `SETUP_SERVICE_TOKEN`: the setup page's own; null = its calls answer 503. */
  pageToken: string | null;
  /** Null = Sign in with Barmajiyat is off on this server, so no person can be checked (503). */
  verifier: IdentityVerifier | null;
  /** Null = no Team service here: nobody is a team Admin. */
  team: Pick<TeamMembershipChecker, 'check' | 'fresh'> | null;
}
