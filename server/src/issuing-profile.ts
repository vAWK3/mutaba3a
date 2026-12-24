import { invoicingOn } from './issuing/invoicing-on.js';
import { isMalafatFirm, profileOwnerOf, profileTypeOf } from './personal-profile.js';
import type { LedgerStore, Organization } from './repositories/ports.js';

/**
 * Whether a profile has issued documents to read at all: where this is false, every issuing route answers 404
 * (`issuingProfileOf`, routes/issuing.ts) and MUT-1837's search across client books leaves the profile out. A profile
 * Malafat syncs or writes (`malafatWrites`: its writer of record) needs MALAFAT_FIRM_ISSUING (MUT-725, ADR-513 d1); any
 * other needs an owner and a type other than Personal; then `invoicingOn`.
 */
export async function readsIssuedDocuments(
  store: Pick<LedgerStore, 'features'>,
  organization: Organization,
  flags: { malafatWrites: boolean; invoicingForAll: boolean; malafatFirmIssuing: boolean },
): Promise<boolean> {
  const malafat = flags.malafatWrites || isMalafatFirm(organization);
  if (malafat && !flags.malafatFirmIssuing) return false;
  if (!malafat && (!profileOwnerOf(organization) || profileTypeOf(organization) === 'PERSONAL')) return false;
  return invoicingOn(store, organization, flags.invoicingForAll, flags.malafatFirmIssuing);
}
