/**
 * MUT-741 (ADR-287): the jurisdiction packs' one door. Core code reaches a country's rules only through this module;
 * `jurisdictions/il/**` is imported directly by nothing else except the files named in `boundary.test.ts` (Israel-only
 * endpoints and stores that model Israel's database rules), and that list only shrinks.
 */
export type { ComposePack, DatedTable, JurisdictionPack } from './pack.js';
export type { ChequeReturnReason, ChequeReturnReasonList } from './il/cheque-return-reasons.js';
export { assertPacksFor, countryRules, hasPack, BEFORE_COUNTRY_KNOWN, organizationRules, packFor, registeredCountries, registerPackForTests } from './registry.js';
export { CORE_RETENTION_YEARS, coreRules, coreVersionOf, issuedUnderCore, type CountryRules } from './core.js';
export { capabilitiesOf, JURISDICTION_CAPABILITIES, type CountryLayer, type JurisdictionCapability } from './capabilities.js';
export { confirmedCountryOf, rulesFrom, rulesOf, rulesOfMany, type OrganizationRulesFacts } from './organization.js';
export { UNIFORM_FILE_HOUSE_PLACEHOLDER } from './il/uniform-file/export.js';
export { UNIFORM_FILE_MIME } from './il/uniform-file/zip.js';
export { normalizeTaxId as normalizeRegistryNumber } from './il/tax-id.js';
export { HttpTaxAuthorityClient } from './il/tax-authority/client.js';
export { TokenBox } from './il/tax-authority/token-box.js';
export { WALK_IN_NAME } from './il/uniform-file/accounts.js';
export { RegistryLookup } from './il/registry.js';
export { BOI_RATES_DEFAULT_URL } from './il/representative-rate.js';
export type { UniformFile, UniformFileBooks, UniformFileHouse } from './il/uniform-file/export.js';
export type { UniformFilePage, UniformFileSource, UniformFileLedger, UniformFileStreamBooks } from './il/uniform-file/stream.js';
export type { StatutoryFileBuild } from './pack.js';
export type { UniformFileExpense } from './il/uniform-file/journal.js';
export type { ExpenseForPcn874, IssuedForPcn874, Pcn874File, VatDetailedRefusal } from './il/pcn874/index.js';
export type { TaxAuthorityDeps } from './il/tax-authority/service.js';
