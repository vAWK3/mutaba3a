import { useLanguage } from '../../../../lib/i18n/core';
import { Badge } from '../../../../components/ui/Badge';
import { Button } from '../../../../components/ui/Button';
import type { AccountantClientWithStats, DocumentRequestSummary } from '../../../api/client';
import { Skeleton, Unreachable } from '../../../components/QueryView';
import { useDocumentRequests, useRequestOptions } from '../../../data/requestQueries';
import { formatDay } from '../../../format/dates';
import { AskDocumentsDrawer } from './AskDocumentsDrawer';
import { RequestDrawer } from './RequestDrawer';
import { arrivedOf, requestState } from './requestRules';
import { useDocumentName } from './useDocumentName';
import './requests.css';

/**
 * MUT-1850: the client's Documents tab: the office's requests, newest first. `open` is the address's `request`: 'new'
 * for the ask drawer, else the request shown. Not to be confused with the book's receipts gallery
 * (ClientDocumentsGallery).
 */
interface Props {
  client: AccountantClientWithStats;
  open: string | undefined;
  onOpen: (request: string | undefined) => void;
}

export function RequestsTab({ client, open, onOpen }: Props) {
  const { t } = useLanguage();
  const list = useDocumentRequests(client.profileId);
  const options = useRequestOptions(client.profileId, true);
  const close = () => onOpen(undefined);
  return (
    <div className="hp-req-tab">
      {options.data?.canSend && (
        <div className="hp-book-toolbar">
          <Button size="sm" onClick={() => onOpen('new')} data-testid="request-ask">
            {t('hosted.docRequests.ask')}
          </Button>
        </div>
      )}
      {list.isError ? (
        <Unreachable onRetry={() => void list.refetch()} />
      ) : list.isPending ? (
        <Skeleton rows={3} />
      ) : list.data.requests.length === 0 ? (
        <p className="hp-muted">{t('hosted.docRequests.empty')}</p>
      ) : (
        <ul className="hp-req-list" aria-label={t('hosted.docRequests.tab')}>
          {list.data.requests.map((request) => (
            <li key={request.id}>
              <Row request={request} onOpen={() => onOpen(request.id)} />
            </li>
          ))}
        </ul>
      )}
      {open === 'new' ? <AskDocumentsDrawer client={client} onClose={close} onMade={onOpen} /> : open && <RequestDrawer key={open} client={client} requestId={open} onClose={close} />}
    </div>
  );
}

function Row({ request, onOpen }: { request: DocumentRequestSummary; onOpen: () => void }) {
  const { t, language } = useLanguage();
  const nameOf = useDocumentName();
  const state = requestState(request);
  const label = t(`hosted.docRequests.state.${state.key}`);
  return (
    <button type="button" className="hp-req-row press" onClick={onOpen} data-testid="request-row">
      <span className="hp-req-row-names">
        {request.documents.map((d, i) => (
          <span key={d.id}>
            {i > 0 && ' · '}
            <bdi dir="auto">{nameOf(d)}</bdi>
          </span>
        ))}
      </span>
      <span className="hp-req-row-meta">
        <span className="hp-muted">
          {request.dueOn ? t('hosted.docRequests.dueOn', { date: formatDay(request.dueOn, language) }) : formatDay(request.createdAt.slice(0, 10), language)}
          {' · '}
          {t('hosted.docRequests.arrived', { n: String(arrivedOf(request)), total: String(request.documents.length) })}
        </span>
        {state.tone ? <Badge variant={state.tone}>{label}</Badge> : <span>{label}</span>}
      </span>
    </button>
  );
}
