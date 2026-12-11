import { describe, expect, it } from 'vitest';
import type { BillingOverview } from '../../api/client';
import { testerCohortSlugOf } from '../pilotEnd';

/** MUT-1694: which pilot, if any, the billing read puts a person on. */
const overview = (over: Record<string, unknown>) => over as unknown as BillingOverview;

describe('testerCohortSlugOf', () => {
  it('reads the running pilot, then the ended one, then the shared one a co-owner sits under', () => {
    expect(testerCohortSlugOf(overview({ pilot: { cohort: 'dec-2026' } }))).toBe('dec-2026');
    expect(testerCohortSlugOf(overview({ pilotEnded: { cohort: 'jan-2027' } }))).toBe('jan-2027');
    expect(testerCohortSlugOf(overview({ sharedPilotRecap: { cohort: 'dec-2026' } }))).toBe('dec-2026');
  });

  it('is null for everyone else', () => {
    expect(testerCohortSlugOf(overview({ pilot: null }))).toBeNull();
    expect(testerCohortSlugOf(null)).toBeNull();
  });
});
