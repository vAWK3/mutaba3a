import { Link } from '@tanstack/react-router';
import { useLanguage } from '../../../../lib/i18n/core';
import { Badge } from '../../../../components/ui/Badge';
import type { ClientDocumentRequestCounts } from '../../../api/client';

/** MUT-1850: a client's request counts under their name on the desk. Only a problem is coloured. */
const QUIET = ['open', 'completed'] as const;
/** Only these are coloured. */
const PROBLEMS = [['overdue', 'overdue'], ['declined', 'error'], ['notDelivered', 'error']] as const;

export function DeskRequestCounts({ profileId, counts }: { profileId: string; counts: ClientDocumentRequestCounts | undefined }) {
  const { t } = useLanguage();
  if (!counts) return null;
  const quiet = QUIET.filter((key) => counts[key] > 0);
  const problems = PROBLEMS.filter(([key]) => counts[key] > 0);
  if (quiet.length === 0 && problems.length === 0) return null;
  const word = (key: keyof ClientDocumentRequestCounts) => t(`hosted.docRequests.desk.${key}`, { n: String(counts[key]) });
  return (
    <div>
      <Link to="/client-books/$profileId" params={{ profileId }} search={{ view: 'documents' } as never} className="hp-desk-requests" aria-label={[t('hosted.docRequests.desk.label'), ...quiet.map(word), ...problems.map(([key]) => word(key))].join(' · ')} data-testid="desk-requests">
        <span className="hp-muted">
          {t('hosted.docRequests.desk.label')}
          {quiet.length > 0 && ` · ${quiet.map(word).join(' · ')}`}
        </span>
        {problems.map(([key, tone]) => (
          <Badge key={key} variant={tone} size="sm">
            {word(key)}
          </Badge>
        ))}
      </Link>
    </div>
  );
}
