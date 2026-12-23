import { useCallback, useMemo, useState } from 'react';
import { Button } from '../../../components/ui/Button';
import { useLanguage } from '../../../lib/i18n/core';
import { api, type Attachment, type Customer } from '../../api/client';
import { ClientFilter, FilterBar, SelectFilter } from '../../components/FilterControls';
import { HostedTable, type Column } from '../../components/HostedTable';
import { Empty, QueryView } from '../../components/QueryView';
import { ReadOnlyNotice } from '../../components/ReadOnlyNotice';
import { SectionTabs } from '../../components/SectionTabs';
import { useToast } from '../../components/Toast';
import { downloadNavigator } from '../../data/download';
import { DOCUMENT_KINDS, isNarrowed, type DocumentFilters } from '../../data/filters';
import { issuesElsewhere, useInvoicingWorthAsking, useIssuingSetup } from '../../data/issuingQueries';
import { useAttachments, useCustomerDirectory } from '../../data/queries';
import { formatInstant, formatSize } from '../../format/dates';
import { useProfile } from '../../session/me';
import { documentTabs } from './issuedTabs';
import { NoMatch, PageHeader, ShowMore, useBackTo } from './shared';
import { canDownload, scanNote } from '../../lib/scanState';
import type { Language } from '../../../lib/i18n/types';

/**
 * Documents (hosted-portal.md §7.3): invoices and receipts, download only. A
 * download asks the server for a 15-minute signed URL and navigates to it; the
 * file is never previewed or rendered inside the portal (ADR-028).
 */

interface DocumentRow {
  id: string;
  filename: string;
  kind: string;
  client: string;
  invoice: string;
  added: string;
  size: string;
  ready: boolean;
  /** MUT-56: the malware scan; Download only when CLEAN (or where nothing is scanned). */
  scanStatus: string | undefined;
}

interface DocumentsListProps {
  filters: DocumentFilters;
  setFilters: (next: DocumentFilters) => void;
  fixedCustomerId?: string;
}

export function DocumentsList({ filters, setFilters, fixedCustomerId }: DocumentsListProps) {
  const profile = useProfile();
  const { t, language } = useLanguage();
  const toast = useToast();
  const list = useAttachments(profile.id, fixedCustomerId ? { ...filters, customerId: fixedCustomerId } : filters);
  const customers = useCustomerDirectory(profile.id);
  const [preparing, setPreparing] = useState<string | null>(null);

  const rows = useMemo(
    () =>
      list.data && customers.data
        ? list.data.map((a: Attachment) => shape(a, customers.data as Map<string, Customer>, language, (k) => t(`hosted.documents.kind.${k}`)))
        : undefined,
    [list.data, customers.data, language, t],
  );

  const download = useCallback(
    async (row: DocumentRow) => {
      setPreparing(row.id);
      try {
        const { url, filename } = await api.attachmentDownload(profile.id, row.id);
        await downloadNavigator.open(url, filename);
      } catch {
        toast(t('hosted.documents.downloadFailed'));
      } finally {
        setPreparing(null);
      }
    },
    [profile.id, toast, t],
  );

  const columns = useMemo<Column<DocumentRow>[]>(
    () => [
      {
        key: 'name', phone: 'title',
        header: t('hosted.documents.columns.name'),
        cell: (r) => (
          <>
            <bdi>{r.filename}</bdi>
            {!r.ready && <span className="hp-muted hp-inline-note">{t('hosted.documents.uploading')}</span>}
            {r.ready && scanNote(r.scanStatus) && (
              <span className={r.scanStatus === 'PENDING' ? 'hp-muted hp-inline-note' : 'hp-receipt-failed hp-inline-note'} role="status">
                {t(`hosted.documents.scan.${scanNote(r.scanStatus)}`)}
              </span>
            )}
          </>
        ),
      },
      { key: 'kind', header: t('hosted.documents.columns.kind'), cell: (r) => r.kind },
      ...(fixedCustomerId ? [] : [{ key: 'client', header: t('hosted.documents.columns.client'), cell: (r: DocumentRow) => r.client }]),
      { key: 'invoice', header: t('hosted.documents.columns.invoice'), cell: (r) => <bdi dir="ltr">{r.invoice}</bdi> },
      { key: 'added', phone: 'detail', header: t('hosted.documents.columns.added'), cell: (r) => r.added },
      { key: 'size', header: t('hosted.documents.columns.size'), numeric: true, cell: (r) => r.size },
      {
        key: 'download', phone: 'action',
        header: '',
        cell: (r) =>
          r.ready && canDownload(r.scanStatus) ? (
            <Button
              variant="secondary"
              size="sm"
              aria-label={t('hosted.documents.downloadNamed', { name: r.filename })}
              disabled={preparing === r.id}
              onClick={() => void download(r)}
            >
              {t(preparing === r.id ? 'hosted.documents.preparing' : 'hosted.documents.download')}
            </Button>
          ) : null,
      },
    ],
    [t, fixedCustomerId, preparing, download],
  );

  const patch = (change: Partial<DocumentFilters>) => setFilters({ ...filters, ...change });

  return (
    <>
      <ReadOnlyNotice profile={profile} />
      <FilterBar>
        {!fixedCustomerId && <ClientFilter value={filters.customerId} options={customers.data} onChange={(customerId) => patch({ customerId })} />}
        <SelectFilter
          label={t('hosted.filters.kind')}
          value={filters.kind}
          options={DOCUMENT_KINDS.map((kind) => ({ value: kind, label: t(`hosted.documents.kind.${kind}`) }))}
          onChange={(kind) => patch({ kind })}
        />
      </FilterBar>
      <QueryView
        queries={[list, customers]}
        data={rows}
        isEmpty={(r) => r.length === 0}
        empty={
          isNarrowed(filters) ? (
            <NoMatch onClear={() => setFilters({})} />
          ) : (
            <Empty title={t('hosted.documents.empty.title')} />
          )
        }
      >
        {(r) => (
          <>
            <HostedTable label={t('hosted.documents.title')} columns={columns} rows={r} rowKey={(row) => row.id} />
            <ShowMore hasMore={list.hasNextPage} loading={list.isFetchingNextPage} onMore={() => void list.fetchNextPage()} />
          </>
        )}
      </QueryView>
    </>
  );
}

function shape(a: Attachment, customers: Map<string, Customer>, language: Language, kindLabel: (kind: string) => string): DocumentRow {
  return {
    id: a.id,
    filename: a.filename,
    kind: kindLabel(a.kind),
    client: (a.customerId && customers.get(a.customerId)?.name) || '—',
    invoice: a.invoiceNumber ?? '—',
    added: formatInstant(a.createdAt, language),
    size: formatSize(a.sizeBytes, language),
    ready: a.status === 'READY',
    scanStatus: a.scanStatus,
  };
}

export function DocumentsPage(props: Omit<DocumentsListProps, 'fixedCustomerId'>) {
  const { t } = useLanguage();
  // MUT-424 (MUT-423 D2): all documents, with or without a client; MUT-1430: under Income, the Documents tab
  const back = useBackTo('income');
  return (
    <>
      <PageHeader help="documents" title={t('hosted.documents.title')} back={back} />
      <IssuingTabs />
      <DocumentsList {...props} />
    </>
  );
}

/** MUT-570: where issuing is on for the profile, Documents has two tabs: Issued and Files (this list). */
function IssuingTabs() {
  const { t } = useLanguage();
  const profile = useProfile();
  const setup = useIssuingSetup(profile.id, useInvoicingWorthAsking(profile));
  return setup.data ? <SectionTabs {...documentTabs(profile.id, t, { toIssue: !issuesElsewhere(profile) })} /> : null;
}
