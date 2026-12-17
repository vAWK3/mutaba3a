import { useLanguage } from '../../../../lib/i18n/core';
import { IssueFirstActions, IssueFirstActionsSkeleton } from '../../../components/IssueFirstActions';

/**
 * MUT-2145 (`ux.md` 3.1 2a): the lane's lead where the business issues here: why, then Issue document (filled) and
 * Record without document (text, beside it). `IssueFirstActions` is MUT-2141's pair, `from: home`; Record opens Home's own
 * income drawer. Type chips and the suggestion stay in the drawer and on the document page, never here.
 */
export function LeadCard({ loading, onRecord }: { loading: boolean; onRecord: () => void }) {
  const { t } = useLanguage();
  return (
    <div className="hp-home-lead" data-testid="home-lead">
      <p className="hp-home-lead-why">{t('hosted.home.issue.why')}</p>
      {loading ? <IssueFirstActionsSkeleton /> : <IssueFirstActions from="home" onRecord={onRecord} />}
    </div>
  );
}
