import { Button } from '../../components/ui/Button';
import { useLanguage } from '../../lib/i18n/core';
import type { IssueFrom } from '../data/issueFirst';
import { useIssueFirstLead } from '../data/useIssueFirstLead';
import { IssueDocumentGlyph } from './DirectionalIcons';
import { ADD_BUTTON_ATTR } from './IncomeDrawerHost';
import { trackPortal } from '../analytics/portalAnalytics';

/**
 * The header pair: Issue document as the primary action, Record without document as the text button beside it.
 * Both are 44 px tall; below 400 px the text button wraps under the primary.
 */
export function IssueFirstActions({ from, customerId, onRecord }: { from: IssueFrom; customerId?: string; onRecord: () => void }) {
  const { t } = useLanguage();
  const { start } = useIssueFirstLead();
  return (
    <span className="hp-issue-first-actions">
      <Button variant="primary" size="sm" onClick={() => start({ from, ...(customerId ? { customerId } : {}) })} data-testid="issue-open">
        <span className="hp-issue-first-label">
          <IssueDocumentGlyph size={20} />
          {t('hosted.issueFirst.issueDocument')}
        </span>
      </Button>
      <button
        type="button"
        className="hp-link-button hp-issue-first-record"
        data-testid="record-without-document"
        {...{ [ADD_BUTTON_ATTR]: '' }}
        onClick={() => {
          void trackPortal('record_without_document_tapped', { from });
          onRecord();
        }}
      >
        {t('hosted.issueFirst.recordWithoutDocument')}
      </button>
    </span>
  );
}

/** Two button-sized placeholders while the role and the setup are read. */
export function IssueFirstActionsSkeleton() {
  return (
    <span className="hp-issue-first-actions" aria-hidden="true" data-testid="issue-first-skeleton">
      <span className="hp-issue-first-skeleton" />
      <span className="hp-issue-first-skeleton" />
    </span>
  );
}
