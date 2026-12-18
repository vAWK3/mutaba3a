import type { BusinessPaperKind } from '../api/client';
import type { LinkDays, ShareChannel } from '../data/paperRules';
import { trackPortal } from './portalAnalytics';

/**
 * MUT-2224 (contract 2.204.0, epic MUT-2005, server MUT-2012): the two portal events of the business papers. The kind is
 * the pack's own closed list; never the file name, a date, a number or the link.
 */
export const trackPaperSaved = (properties: { kind: BusinessPaperKind; hasExpiry: boolean; replaced: boolean }) =>
  void trackPortal('business_paper_saved', { kind: properties.kind, has_expiry: properties.hasExpiry, replaced: properties.replaced });

export const trackPaperShared = (properties: { kind: BusinessPaperKind; days: LinkDays; channel: ShareChannel }) =>
  void trackPortal('business_paper_shared', { kind: properties.kind, expires_days: String(properties.days), channel: properties.channel });
