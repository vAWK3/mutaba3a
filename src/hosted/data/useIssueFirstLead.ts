import { useMeOrNull } from '../session/me';
import { issueFirstOn } from './issueFirst';
import { useIssueStart } from './issuingQueries';

/**
 * MUT-2141 (layout A): whether Issue document leads here (the flag is on and the role may issue on this business), and
 * while that is still being read, so the header shows two button-sized skeletons instead of a guessed label.
 */
export function useIssueFirstLead(): { lead: boolean; loading: boolean; start: ReturnType<typeof useIssueStart>['start'] } {
  const me = useMeOrNull();
  const issue = useIssueStart();
  const on = issueFirstOn(me?.user.features);
  return { lead: on && issue.canIssue, loading: on && issue.loading, start: issue.start };
}
