import raw from '../../../config/hosts.json';
import { parseHostsConfig, resolveHosts } from '../../../config/hosts';
import { useMediaQuery } from '../../lib/motion/mediaQuery';
import { isReceiptEmailOff, useReceiptEmail } from '../data/receiptEmailQueries';

/** MUT-1419: what decides which ways to log are offered; the cards are `WaysToLog.tsx`. */
/** The landing's get-the-app page, on the host config/hosts.json names (ADR-155). */
export const GET_APP_URL = `${resolveHosts(parseHostsConfig(raw)).landingOrigin}/get`;
/** The width from which a phone is a second device and the QR card shows (the help pattern's desktop, MUT-1445). */
export const WAYS_WIDE_QUERY = '(min-width: 760px)';

export interface WaysToLogFacts {
  wide: boolean;
  /** The receipts address, or null where the feature is off for the person (Starter, 404, a failed read). */
  address: string | null;
}

/** What the chooser offers beyond Type it: it is worth showing as a first step only when something else applies. */
export function waysBeyondTyping(facts: WaysToLogFacts): { scan: boolean; email: boolean } {
  return { scan: facts.wide, email: facts.address !== null };
}

export function useWaysToLog(): WaysToLogFacts {
  const wide = useMediaQuery(WAYS_WIDE_QUERY);
  const state = useReceiptEmail();
  const off = state.isError && isReceiptEmailOff(state.error);
  return { wide, address: !off && state.data?.available ? state.data.address : null };
}
