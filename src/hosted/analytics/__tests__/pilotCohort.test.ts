import { describe, expect, it } from 'vitest';
import { eventSpecFor, isValidPropertyValue } from '../../../lib/analytics/contract';
import { pilotCohortOf } from '../portalAnalytics';

/** MUT-1109 (contract 2.29.0): the pilot-end funnel's closed `cohort` list. */
describe('pilotCohortOf', () => {
  it('maps a listed cohort slug to its enum value and anything else to other', () => {
    expect(pilotCohortOf('dec-2026')).toBe('dec_2026');
    expect(pilotCohortOf('acct-nasser')).toBe('other');
    expect(pilotCohortOf(null)).toBe('other');
  });

  it('every funnel event is in the contract for the surfaces the plan names, and its cohort value is valid', () => {
    expect(eventSpecFor('pilot_converted', 'portal')).not.toBeNull();
    expect(eventSpecFor('pilot_converted', 'ios')).toBeNull();
    expect(eventSpecFor('pilot_recap_viewed', 'ios')).not.toBeNull();
    expect(isValidPropertyValue(eventSpecFor('pilot_dropped_to_starter', 'portal')!.properties!['cohort']!, pilotCohortOf('dec-2026'))).toBe(true);
    expect(isValidPropertyValue(eventSpecFor('pilot_dropped_to_starter', 'portal')!.properties!['cohort']!, 'dec-2026')).toBe(false);
  });
});
