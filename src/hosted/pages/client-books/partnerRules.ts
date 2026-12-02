import { getLocale } from '../../../lib/i18n/core';
import type { Language } from '../../../lib/i18n/types';
import type { PartnerCounts, PartnerNamedClient } from '../../api/client';

/**
 * MUT-583 (epic MUT-579, design A refined): the Partner tab's pure rules. The count chips are a single-select filter on
 * the named list; "Signed up" acts as All and is selected by default. Months read the Levantine way in Arabic
 * (getLocale). Nothing here touches money: the tab shows counts only.
 */

export const PARTNER_CHIPS = ['signedUp', 'inTrial', 'payingNow', 'everPaid', 'stopped'] as const satisfies readonly (keyof PartnerCounts)[];
export type PartnerChip = (typeof PARTNER_CHIPS)[number];

/** The named clients a chip shows. `signedUp` is All. */
export function namedFor(named: readonly PartnerNamedClient[], chip: PartnerChip): PartnerNamedClient[] {
  switch (chip) {
    case 'signedUp':
      return [...named];
    case 'inTrial':
      return named.filter((n) => n.status === 'inTrial');
    case 'payingNow':
      return named.filter((n) => n.status === 'paying');
    case 'everPaid':
      return named.filter((n) => n.everPaid);
    case 'stopped':
      return named.filter((n) => n.status === 'stopped');
  }
}

/** The "{n} others" footer shows only under All, and only when there are others. */
export function showOthers(chip: PartnerChip, othersCount: number): boolean {
  return chip === 'signedUp' && othersCount > 0;
}

/** Nobody counted yet: the empty state (art + one line) replaces the chips and the list. */
export function isPartnerEmpty(counts: PartnerCounts): boolean {
  return counts.signedUp === 0;
}

/** "كانون الأول 2026" / "December 2026" for an instant or a calendar date, read in UTC so no zone moves the month. */
export function monthYear(value: string, language: Language): string {
  const date = new Date(/^\d{4}-\d{2}-\d{2}$/.test(value) ? `${value}T00:00:00Z` : value);
  if (Number.isNaN(date.getTime())) return '';
  return new Intl.DateTimeFormat(getLocale(language), { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(date);
}

/** "Press Ctrl+C" or "Press ⌘C": the clipboard-blocked hint names the key the person's machine uses. */
export function copyShortcut(platform: string): 'Cmd' | 'Ctrl' {
  return /mac|iphone|ipad/i.test(platform) ? 'Cmd' : 'Ctrl';
}

/** How long a copy button keeps its "Copied" state (refined A: on the button, 1.6 s). */
export const COPIED_MS = 1_600;

/** A file name for Download QR: the code only, never the partner's name. */
export function qrFileName(code: string): string {
  return `mtb3a-${code}.png`;
}
