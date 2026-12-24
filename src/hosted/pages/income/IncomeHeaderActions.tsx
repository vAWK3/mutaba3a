import { Button } from '../../../components/ui/Button';
import { useLanguage } from '../../../lib/i18n/core';
import { ADD_BUTTON_ATTR } from '../../components/IncomeDrawerHost';
import { IssueFirstActions, IssueFirstActionsSkeleton } from '../../components/IssueFirstActions';
import { useIssueFirstLead } from '../../data/useIssueFirstLead';

/**
 * Income's header: Issue document and Record income, each only where the person may. MUT-2141: with issue first on, Issue
 * document leads and Record without document is the text button beside it. Focus returns to Record after a save (ADD_BUTTON_ATTR).
 */
export function IncomeHeaderActions({ canIssue, onIssue, onRecord }: { canIssue: boolean; onIssue: () => void; onRecord?: (() => void) | undefined }) {
  const { t } = useLanguage();
  const first = useIssueFirstLead();
  return (
    <span className="hp-page-header-actions">
      {first.loading && <IssueFirstActionsSkeleton />}
      {first.lead && canIssue ? (
        <IssueFirstActions from="income_header" onRecord={() => onRecord?.()} />
      ) : (
        !first.loading && (
          <>
            {canIssue && (
              <Button variant="secondary" size="sm" onClick={onIssue} data-testid="issue-open">
                {t('hosted.issue.open')}
              </Button>
            )}
            {onRecord && (
              <Button variant="primary" size="sm" onClick={onRecord} {...{ [ADD_BUTTON_ATTR]: '' }}>
                {t('hosted.income.add')}
              </Button>
            )}
          </>
        )
      )}
    </span>
  );
}
