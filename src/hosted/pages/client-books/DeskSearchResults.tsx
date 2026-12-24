import { useLayoutEffect, useRef, useState } from 'react';
import { Skeleton, Unreachable } from '../../components/QueryView';
import { Badge } from '../../../components/ui/Badge';
import { useLanguage } from '../../../lib/i18n/core';
import type { Schemas } from '../../api/client';
import { DecimalAmount } from '../../format/DecimalAmount';
import { todayLocalISO } from '../../format/dates';
import { DocTypeIcon } from '../views/docTypeIcons';
import { moneyDay } from './clientBooksRules';
import type { MatchField } from './clientSearch';
import { Lit } from './DeskCells';
import { isOverdue } from './deskDocumentSearchRules';

export type DocumentResult = Schemas['ClientDocumentMatch'];
export interface ClientResult {
  profileId: string;
  name: string;
  ownerName: string | null;
  clientNumber: number | null;
  matched: MatchField;
}
export type DeskResult = { kind: 'client'; client: ClientResult } | { kind: 'document'; document: DocumentResult };

export const optionId = (listId: string, index: number) => `${listId}-${index}`;

interface Props {
  id: string;
  label: string;
  /** At phone width the groups sit in the page; otherwise they drop from the search box. */
  inline: boolean;
  clients: readonly ClientResult[];
  documents: { state: 'offline' | 'loading' | 'error' | 'done'; items: readonly DocumentResult[]; retry: () => void };
  active: number;
  onPick: (result: DeskResult) => void;
}

/**
 * MUT-1838 (wireframe A): the desk search's results, Clients then Documents, each document naming its client. The
 * options are a listbox the search box drives (`aria-activedescendant`); loading, empty, error and offline sit under
 * the Documents heading, so the clients stay usable in all of them.
 */
export function DeskSearchResults({ id, label, inline, clients, documents, active, onPick }: Props) {
  const { t, language } = useLanguage();
  const [today] = useState(todayLocalISO);
  // The dropdown hangs from the box's start edge and is pushed back inside the window when that would cut it.
  const box = useRef<HTMLDivElement>(null);
  const [shift, setShift] = useState(0);
  useLayoutEffect(() => {
    if (inline || !box.current) return;
    const rect = box.current.getBoundingClientRect();
    const left = rect.left - shift;
    const right = rect.right - shift;
    const edge = 16;
    const next = right > window.innerWidth - edge ? window.innerWidth - edge - right : left < edge ? edge - left : 0;
    if (next !== shift) setShift(next);
  });
  const option = (index: number, result: DeskResult) => ({
    id: optionId(id, index),
    role: 'option' as const,
    'aria-selected': active === index,
    className: active === index ? 'hp-desk-result press is-active' : 'hp-desk-result press',
    // The box keeps the focus: a press must not blur it first.
    onMouseDown: (event: React.MouseEvent) => event.preventDefault(),
    onClick: () => onPick(result),
  });
  return (
    <div ref={box} className={inline ? 'hp-desk-results' : 'hp-desk-results hp-desk-results-drop'} style={shift ? { transform: `translateX(${shift}px)` } : undefined} data-testid="desk-search-results">
      <div id={id} role="listbox" aria-label={label}>
        {clients.length > 0 && (
          <div role="group" aria-labelledby={`${id}-clients`}>
            <p className="hp-desk-results-group" id={`${id}-clients`}>
              {t('hosted.clientBooks.tabs.clients')}
            </p>
            {clients.map((client, index) => (
              <div key={client.profileId} {...option(index, { kind: 'client', client })}>
                <span className="hp-desk-result-main">
                  <bdi dir="auto">{client.name}</bdi>
                  <span className="hp-muted">
                    {client.ownerName && client.ownerName !== client.name && <bdi dir="auto">{client.ownerName}</bdi>}
                    {client.clientNumber != null && <bdi dir="ltr"> {client.clientNumber}</bdi>}
                  </span>
                </span>
              </div>
            ))}
          </div>
        )}
        <div role="group" aria-labelledby={`${id}-documents`}>
          <p className="hp-desk-results-group" id={`${id}-documents`}>
            {t('hosted.desk.documents.title')}
          </p>
          {documents.items.map((document, index) => (
            <div key={document.documentId} {...option(clients.length + index, { kind: 'document', document })}>
              <DocTypeIcon type={document.docType} />
              <span className="hp-desk-result-main">
                <span>
                  <Lit on={document.matched === 'number'}>
                    {t(`hosted.issue.types.${document.docType}`)} <bdi dir="ltr">{document.displayNumber}</bdi>
                  </Lit>
                  {document.state === 'CANCELLED' ? (
                    <Badge variant="neutral" size="sm">
                      {t('hosted.issue.list.chip.cancelled')}
                    </Badge>
                  ) : isOverdue(document, today) ? (
                    <Badge variant="error" size="sm">
                      {t('hosted.issue.list.chip.overdue')}
                    </Badge>
                  ) : null}
                </span>
                <span className="hp-muted">
                  <Lit on={document.matched === 'customer'}>
                    <bdi dir="auto">{document.customerName}</bdi>
                  </Lit>
                  {' · '}
                  <bdi dir="auto">{document.clientName}</bdi>
                </span>
              </span>
              <span className="hp-desk-result-end">
                <Lit on={document.matched === 'total'}>
                  <DecimalAmount value={document.total} currency={document.currency as never} />
                </Lit>
                <span className="hp-muted">{moneyDay(document.documentDate, language)}</span>
              </span>
            </div>
          ))}
        </div>
      </div>
      {documents.state === 'loading' ? (
        <Skeleton rows={2} />
      ) : documents.state === 'error' ? (
        <Unreachable onRetry={documents.retry} />
      ) : documents.state === 'offline' ? (
        <p className="hp-muted hp-desk-results-note" role="status">
          {t('hosted.taxIdentity.offline')}
        </p>
      ) : documents.items.length === 0 ? (
        <p className="hp-muted hp-desk-results-note" role="status">
          {t('hosted.desk.documents.empty')}
        </p>
      ) : null}
    </div>
  );
}
