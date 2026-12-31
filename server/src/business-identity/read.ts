import { rulesFrom, type CountryRules, type OrganizationRulesFacts } from '../jurisdictions/index.js';
import type { SealedIdVault } from '../pii/sealed-id.js';
import type { LedgerStore, Organization } from '../repositories/ports.js';
import { issuingFactsOf, taxIdentityGaps } from '../tax-identity/required.js';
import type { TaxIdentityRecord } from '../tax-identity/records.js';
import { openIdNumber } from '../tax-identity/service.js';
import { printedNumberOf } from './compose.js';

/**
 * MUT-1962 (ADR-554): what Business details and the profile hold, as the Invoicing step shows it (the setup read's
 * `identity`). The ID number is never here: a dealer's printed ID shows as its last 4.
 * MUT-1970 (ADR-557): one builder for the setup read and the partner read, so both say the same thing.
 */
export function identityBlockOf(record: TaxIdentityRecord | null, organization: Organization, rules: Pick<CountryRules, 'taxIdentity'>) {
  const gaps = taxIdentityGaps(issuingFactsOf(record), rules.taxIdentity.requiredForIssuing);
  const number = printedNumberOf(record, record?.idNumberSealed ? (record.idNumberLast4 ?? '') : null);
  const address = organization.addressLine1 && organization.city ? { line1: organization.addressLine1, city: organization.city } : null;
  return {
    legalName: record?.legalName ?? null,
    businessType: record?.businessType ?? null,
    number: number ? { kind: number.kind, value: number.kind === 'idNumber' ? null : number.value, last4: number.kind === 'idNumber' ? (record?.idNumberLast4 ?? '') : number.value.slice(-4) } : null,
    address,
    gaps,
    addressMissing: address === null,
    complete: gaps.length === 0 && address !== null,
  };
}

/** MUT-2438: the one country MTB3A's own rules use, for a partner app. Null = not known, never a default. */
export const countryViewOf = (facts: Pick<OrganizationRulesFacts, 'country' | 'confirmed'> | undefined) => ({ country: facts?.country ?? null, countryConfirmed: facts?.confirmed === true });

/**
 * MUT-1970 (ADR-557): a profile's business identity for a partner app: the setup read's block, its version, the rest of
 * Business details an app prints (trade name, track, the company, VAT-file and withholding numbers) and the full
 * address. The printed number is given whole, an ID included: it is what every document prints (ADR-554 d2), and the
 * app prints documents. The ID number itself is never given apart from that.
 */
export async function partnerBusinessIdentityOf(store: Pick<LedgerStore, 'taxIdentities' | 'issuing' | 'partnerEvents'>, vault: SealedIdVault, organization: Organization) {
  const [record, facts, version] = await Promise.all([store.taxIdentities.get(organization.id), store.issuing.rulesFactsOf([organization.id]), store.partnerEvents.businessIdentityVersion(organization.id)]);
  const rules = rulesFrom(facts.get(organization.id));
  const block = identityBlockOf(record, organization, rules);
  const printed = block.number?.kind === 'idNumber' ? openIdNumber(vault, record) : (block.number?.value ?? null);
  return {
    profileId: organization.id,
    version,
    ...block,
    ...countryViewOf(facts.get(organization.id)),
    number: block.number ? { ...block.number, value: printed } : null,
    address: block.address ? { ...block.address, postalCode: organization.postalCode ?? null, country: organization.addressCountry ?? null } : null,
    tradeName: record?.tradeName ?? null,
    incomeTaxTrack: record?.incomeTaxTrack ?? null,
    companyNumber: record?.companyNumber ?? null,
    vatFileNumber: record?.vatFileNumber ?? null,
    withholdingFileNumber: record?.withholdingFileNumber ?? null,
  };
}
