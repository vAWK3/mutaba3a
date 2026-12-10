import type { HelpFeature } from '../../content/guides/features';
import { trackPortal } from '../analytics/portalAnalytics';
import type { ResultsBucket } from '../../content/guides/topics';

/**
 * MUT-1243 (contract: `help_opened`, `help_topic_opened`, `help_search_used`, `help_topic_gap`): the Help drawer's
 * events. Feature and guide ids go with their dashes as underscores (the contract's enum values); never the words typed.
 */
const contractId = (id: string) => id.replaceAll('-', '_');

export const trackHelpOpened = (feature: HelpFeature) => void trackPortal('help_opened', { feature: contractId(feature) });
export const trackHelpTopicOpened = (feature: HelpFeature, guide: string) => void trackPortal('help_topic_opened', { feature: contractId(feature), guide: contractId(guide) });
export const trackHelpSearchUsed = (feature: HelpFeature, bucket: ResultsBucket) => void trackPortal('help_search_used', { feature: contractId(feature), results_bucket: bucket });

const GAP_KEY = (feature: HelpFeature) => `help.gap.${feature}`;

/** A feature with no guide is reported once per tab session; storage that is blocked reports it again, never throws. */
export function trackHelpTopicGap(feature: HelpFeature): void {
  try {
    if (window.sessionStorage.getItem(GAP_KEY(feature))) return;
    window.sessionStorage.setItem(GAP_KEY(feature), '1');
  } catch {
    // Storage blocked: report it anyway.
  }
  void trackPortal('help_topic_gap', { feature: contractId(feature) });
}
