import type { HostedProfile, IssuingSetup, Me } from '../api/client';
import { useIssuingSetup } from '../data/issuingQueries';
import { todayLocalISO } from '../format/dates';
import { useMeOrNull } from '../session/me';
import { useIsLocalMode } from '../session/mode';
import { SETUP_STEPS, type SetupStep } from '../pages/invoicing/setupSteps';
import { fixable, isManagedInMalafat, mayAskOnMalafatFirm, onMalafatFirm, requiredMissing, type MissingItem } from '../data/malafatFirm';

/**
 * MUT-722 (ADR-278): where invoicing is available on a profile but its setup can't issue yet, saving a shekel income
 * says "Finish setting up invoicing to issue its invoice" with Set up, instead of offering nothing (MUT-648 stays as it
 * is once the setup can issue). At most once a day per person and profile, remembered in this browser only, the
 * firm-banner precedent: storage that throws counts as not shown, and a day it refuses to remember lasts the page.
 */

type HintProfile = Pick<HostedProfile, 'id' | 'type' | 'owned' | 'writerOfRecord' | 'managedInMalafat'> & Partial<Pick<HostedProfile, 'issuesInvoicesElsewhere' | 'role'>>;

/**
 * Invoicing is available here: the person holds `invoicing`, on a business profile they own that Malafat doesn't write.
 * MUT-1296: not while the profile issues its invoices in another system (no setup hint then).
 * MUT-727: a Malafat firm is available to its Partners and Bookkeepers (the server's 404 says when the switch is off).
 */
export function invoicingAvailable(profile: HintProfile, me: Pick<Me, 'user'> | null, local: boolean): boolean {
  if (local || !me || profile.issuesInvoicesElsewhere === true) return false;
  if (onMalafatFirm(profile)) return mayAskOnMalafatFirm({ ...profile, role: profile.role ?? null });
  return me.user.features.includes('invoicing') && profile.owned === true && profile.type === 'BUSINESS';
}

/** The first step issuing still waits for (details, then numbering); the setup page opens on it. */
export function firstMissingStep(setup: Pick<IssuingSetup, 'missing'>): SetupStep {
  const missing = new Set<SetupStep>(setup.missing.map((m) => (m === 'DETAILS' ? 'details' : 'numbering')));
  return SETUP_STEPS.find((step) => missing.has(step)) ?? 'details';
}

export function setupHintKey(userId: string, profileId: string): string {
  return `mutaba3a-setup-hint:${userId}:${profileId}`;
}

export function setupHintShownOn(key: string, day: string): boolean {
  try {
    return localStorage.getItem(key) === day;
  } catch {
    return false;
  }
}

export function rememberSetupHintShown(key: string, day: string): void {
  try {
    localStorage.setItem(key, day);
  } catch {
    // Private windows can refuse storage; the hint may then show again after the next save
  }
}

export interface SetupHint {
  /** Invoicing is available and the server says the setup can't issue yet. */
  due: boolean;
  /** Where Set up opens the setup. */
  step: SetupStep;
  /** MUT-727: on a Malafat firm the hint names what Malafat lacks (first item first) instead of sending to the setup. MUT-1883: `first` is the first one the person can fix (an MTB3A item for every role). */
  malafat: { items: MissingItem[]; first: MissingItem } | null;
  /** True once a day: the save moment shows the hint, and the day is remembered (showing it counts, AC2). */
  takeToday: () => boolean;
}

export function useSetupHint(profile: HintProfile): SetupHint {
  const me = useMeOrNull();
  const available = invoicingAvailable(profile, me, useIsLocalMode());
  const setup = useIssuingSetup(profile.id, available);
  const due = available && setup.data !== undefined && !setup.data.canIssue;
  const step = setup.data ? firstMissingStep(setup.data) : 'details';
  const items = isManagedInMalafat(setup.data) ? requiredMissing(setup.data?.missingItems) : [];
  const malafat = due && items.length > 0 ? { items, first: items.find(fixable) ?? items[0]! } : null;
  const takeToday = () => {
    if (!due || !me) return false;
    const key = setupHintKey(me.user.id, profile.id);
    const today = todayLocalISO();
    if (setupHintShownOn(key, today)) return false;
    rememberSetupHintShown(key, today);
    return true;
  };
  return { due, step, malafat, takeToday };
}

/** The setup page's `?step=`: a known step survives, anything else is dropped. */
export function parseSetupStepSearch(raw: Record<string, unknown>): { step?: SetupStep } {
  const step = raw.step;
  return typeof step === 'string' && (SETUP_STEPS as readonly string[]).includes(step) ? { step: step as SetupStep } : {};
}
