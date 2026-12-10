/*
 * MUT-1213 (epic MUT-566, ADR-433): where the privacy policy says the records live.
 *
 * Until the move to me-west1 (MUT-1212) the live policy names europe-west1 (Belgium). The wording for Israel is staged
 * beside it (`landing.privacyPolicy.hostedAccountsIsrael`, `abroadIsrael`, `updatedIsrael`) and stays unseen until the switch flips.
 * The web release that goes out right before the cutover flips LIVE_HOSTING_PLACE to 'israel' and sets the policy's
 * `updatedIsrael` to that release's date. A build or QA run can show the staged text early with
 * VITE_PRIVACY_HOSTING=israel, without touching what is live.
 */
export type HostingPlace = 'europe' | 'israel';

/** What the live site says. Flipped to 'israel' by the web release right before the cutover. */
export const LIVE_HOSTING_PLACE: HostingPlace = 'europe';

/** The place the policy names for this build: the live one, or the staged one when VITE_PRIVACY_HOSTING=israel. */
export function hostingPlaceOf(override: string | undefined = import.meta.env.VITE_PRIVACY_HOSTING): HostingPlace {
  return override === 'israel' ? 'israel' : LIVE_HOSTING_PLACE;
}
