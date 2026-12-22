import { packFor, registeredCountries } from '../jurisdictions/index.js';

/**
 * MUT-2322 (plan T2, the MUT-2326 gate in code): the countries whose collection rules and wording are not yet reviewed
 * and approved (`collections.reviewed.on` empty). Production refuses to start with COLLECTIONS on while any is listed.
 */
export function unreviewedCollectionCountries(): string[] {
  return registeredCountries().filter((country) => {
    const rules = packFor(country).collections;
    return rules !== undefined && rules.reviewed.on === null;
  });
}
