import { hasFeature } from '../features.js';
import { isMalafatFirm, profileOwnerOf, profileTypeOf } from '../personal-profile.js';
import type { LedgerStore, Organization } from '../repositories/ports.js';

/**
 * Whether issuing is on for the profile: a business profile with an owner that isn't a Malafat firm, and then
 * MUT-736 (ADR-282): everyone while INVOICING_FOR_ALL is on. Off, it is the kill switch: the owner's operator
 * `invoicing` grant decides again, as before. The same rule as the issuing routes' gate (`issuingProfileOf`), and for
 * the readers without a session (summaries, the monthly mail, exports), which pass the server's flags.
 *
 * MUT-725 (ADR-513 d1): a Malafat firm issues only while MALAFAT_FIRM_ISSUING (`malafatFirmIssuing`) is on. It is keyed on
 * `isMalafatFirm` (memberSyncAt), never on the profile type, so MUT-1368 (firms become Business profiles) merges either
 * side. An operator-made firm has no owner: INVOICING_FOR_ALL decides, else the creator's grant when there is one.
 */
export async function invoicingOn(store: Pick<LedgerStore, 'features'>, organization: Organization, forAll: boolean, malafatFirmIssuing = false): Promise<boolean> {
  const owner = profileOwnerOf(organization);
  if (isMalafatFirm(organization)) {
    if (!malafatFirmIssuing) return false;
    return forAll || (owner !== null && hasFeature(store, owner, 'invoicing'));
  }
  if (!owner || profileTypeOf(organization) === 'PERSONAL') return false;
  return forAll || hasFeature(store, owner, 'invoicing');
}
