import { vendorNameKey } from '../vendors/keys.js';

/**
 * MUT-1390: which profile a person would file a vendor's expense in, from their own history. One rule, shared by the
 * MCP `suggest_profiles` tool and the statements' per-row suggestion (MUT-1358). No LLM, no scoring.
 */
export interface VendorFilingFact {
  profileId: string;
  vendorKey: string;
}

/** The comparison key for a typed vendor (vendors/keys.ts); '' when nothing usable was typed. */
export function vendorKeyOf(vendor: string | null | undefined): string {
  return vendor ? vendorNameKey(vendor) : '';
}

/**
 * Suggest profile P when this vendor was filed by this person only in P. Filed in two or more profiles, or never,
 * or no vendor: no suggestion. `filings` are the person's own filings (the store port narrows them to the person).
 */
export function suggestProfileForVendor(filings: readonly VendorFilingFact[], vendorKey: string): string | null {
  if (!vendorKey) return null;
  const profiles = new Set(filings.filter((f) => f.vendorKey === vendorKey).map((f) => f.profileId));
  return profiles.size === 1 ? [...profiles][0]! : null;
}
