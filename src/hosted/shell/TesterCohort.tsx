import { useEffect } from 'react';
import { setTesterCohort } from '../analytics/portalAnalytics';
import { testerCohortSlugOf } from '../data/pilotEnd';
import { usePilot } from '../data/pilotQueries';

/**
 * MUT-1694 (contract 2.100.0): tells the analytics guard which pilot cohort this person is in, so every event after the
 * billing read carries `pilot_cohort` and PostHog can split by tester group. Memory only: nothing is stored on the
 * device, and a person with no pilot sends none. Renders nothing.
 */
export function TesterCohort() {
  const { billing } = usePilot();
  const slug = testerCohortSlugOf(billing);
  useEffect(() => {
    setTesterCohort(slug);
    return () => setTesterCohort(null);
  }, [slug]);
  return null;
}
