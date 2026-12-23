import { useMemo } from 'react';
import { Link } from '@tanstack/react-router';
import { useLanguage } from '../../../lib/i18n/core';
import { useTp } from '../../../lib/i18n/plural';
import type { HostedProfile, Receivable } from '../../api/client';
import { HostedTable, type Column } from '../../components/HostedTable';
import { CollectionRowActions } from '../../components/collections/CollectionRowActions';
import { RemindButton } from '../../components/reminders/RemindButton';
import { RemindedMark } from '../../components/reminders/RemindedMark';
import { groupOwed, type OwedGroup } from '../../data/owedGroups';
import { DecimalAmount } from '../../format/DecimalAmount';

/**
 * MUT-2212 (W1 final, B's view behind a switch): the open Owed grouped by customer and currency, with how many are late,
 * what was reminded last, and Remind on a customer that is late in that currency. Built from the rows already loaded.
 */
export function ReceivablesByCustomer({ profile, items, names, canRemind }: { profile: HostedProfile; items: readonly Receivable[]; names: ReadonlyMap<string, string>; canRemind: boolean }) {
  const { t } = useLanguage();
  const tp = useTp();
  const rows = useMemo(() => groupOwed(items, names, t('hosted.common.walkInCustomer')), [items, names, t]);
  const columns = useMemo<Column<OwedGroup>[]>(
    () => [
      { key: 'client', phone: 'title', header: t('hosted.receivables.columns.client'), cell: (g) => <Link to={`/p/${profile.id}/clients/${g.customerId}` as never}>{g.client}</Link> },
      { key: 'late', phone: (g) => (g.late > 0 ? 'detail' : 'hide'), header: t('hosted.receivables.columns.due'), cell: (g) => (g.late > 0 ? tp('hosted.remind.lateDocs', g.late) : '—') },
      { key: 'outstanding', phone: 'amount', header: t('hosted.receivables.columns.outstanding'), numeric: true, cell: (g) => <DecimalAmount value={g.outstanding} currency={g.currency} /> },
      {
        key: 'actions', phone: 'action',
        header: t('hosted.settle.actions'),
        stickyEnd: true,
        cell: (g) => (
          <>
            <RemindedMark at={g.lastRemindedAt} />
            <CollectionRowActions profile={profile} customerId={g.customerId} customerName={g.client} currency={g.currency} late={g.late > 0}>
              {canRemind && g.late > 0 && <RemindButton profile={profile} customerId={g.customerId} customerName={g.client} currency={g.currency} place="owed_row" />}
            </CollectionRowActions>
          </>
        ),
      },
    ],
    [t, tp, profile, canRemind],
  );
  return <HostedTable label={t('hosted.remind.byCustomer')} columns={columns} rows={rows} rowKey={(g) => g.key} />;
}
