import { useMemo } from 'react';
import { useLanguage } from '../../../lib/i18n/core';
import { Skeleton, Unreachable } from '../../components/QueryView';
import { HostedTable, type Column } from '../../components/HostedTable';
import { OfficeWroteMark } from '../../components/OfficeWroteMark';
import { useCustomerDirectory } from '../../data/queries';
import { writerOf } from './clientBookWriteRules';
import type { Customer } from '../../api/client';

/**
 * MUT-1777 (design Part II §16, wireframe A): the Customers part of a client's book, for an office that may write: the
 * client's customers, a row opens the normal customer form. The part exists only where `canWrite` is on (the page decides).
 */
export function ClientBookCustomers({ profileId, onOpen, flashedId }: { profileId: string; onOpen: (customer: Customer) => void; flashedId: string | null }) {
  const { t } = useLanguage();
  const directory = useCustomerDirectory(profileId);
  const rows = useMemo(() => [...(directory.data?.values() ?? [])].sort((a, b) => a.name.localeCompare(b.name)), [directory.data]);
  const columns = useMemo<Column<Customer>[]>(
    () => [
      {
        key: 'name', phone: 'title',
        header: t('hosted.clients.columns.name'),
        cell: (row) => {
          const writer = writerOf(row, null);
          return (
            <>
              <bdi dir="auto">{row.name}</bdi>
              {writer && (
                <>
                  {' '}
                  <OfficeWroteMark writer={writer} />
                </>
              )}
            </>
          );
        },
      },
      { key: 'email', header: t('hosted.clientBooks.customers.email'), cell: (row) => (row.email ? <bdi dir="auto">{row.email}</bdi> : '—') },
      { key: 'phone', phone: (row) => (row.phone ? 'detail' : 'hide'), header: t('hosted.clientBooks.customers.phone'), cell: (row) => (row.phone ? <bdi dir="ltr">{row.phone}</bdi> : '—') },
    ],
    [t],
  );
  if (directory.isPending) return <Skeleton rows={4} />;
  if (directory.isError) return <Unreachable onRetry={() => void directory.refetch()} />;
  if (rows.length === 0) return <p className="hp-muted">{t('hosted.clients.empty.title')}</p>;
  return (
    <HostedTable
      label={t('hosted.clientBooks.views.customers')}
      columns={columns}
      rows={rows}
      rowKey={(row) => row.id}
      linkColumn="name"
      onRowClick={onOpen}
      rowClassName={(row) => (row.id === flashedId ? 'row-flash' : undefined)}
    />
  );
}
