import { useMemo } from 'react';
import { useLanguage } from '../../../lib/i18n/core';
import type { Currency } from '../../api/client';
import type { MatterMoneyRow } from '../../data/entityHomes';
import { Drawer } from '../../components/Drawer';
import { HostedTable, type Column } from '../../components/HostedTable';
import { QueryView, Skeleton } from '../../components/QueryView';
import { useReceivables } from '../../data/queries';
import { DecimalAmount } from '../../format/DecimalAmount';
import { formatDay } from '../../format/dates';
import { StatusBadge } from './shared';

/**
 * MUT-2253 (pick A, entity-home rule): the client's Matters tab. One row per matter and currency with what is left to
 * collect and what was collected; a row opens a read-only drawer with the matter's entries. Matters are Malafat's
 * (ADR-662 d4): nothing here creates, edits or closes one.
 */

export function ClientMatters({ rows, onOpen }: { rows: MatterMoneyRow[]; onOpen: (projectId: string) => void }) {
  const { t } = useLanguage();
  const columns = useMemo<Column<MatterMoneyRow>[]>(
    () => [
      { key: 'matter', phone: 'title', header: t('hosted.client.matterColumns.matter'), cell: (r) => <span dir="auto">{r.name}</span> },
      { key: 'outstanding', phone: 'amount', header: t('hosted.client.matterColumns.outstanding'), numeric: true, cell: (r) => <DecimalAmount value={r.outstanding} currency={r.currency} /> },
      { key: 'paid', header: t('hosted.client.matterColumns.paid'), numeric: true, cell: (r) => <DecimalAmount value={r.paid} currency={r.currency} /> },
    ],
    [t],
  );
  return (
    <div data-testid="client-matters">
      <HostedTable label={t('hosted.client.matters')} columns={columns} rows={rows} rowKey={(r) => r.key} linkColumn="matter" onRowClick={(r) => onOpen(r.projectId)} />
    </div>
  );
}

export function MatterDrawer({ profileId, customerId, rows, onClose }: { profileId: string; customerId: string; rows: MatterMoneyRow[]; onClose: () => void }) {
  const { t, language } = useLanguage();
  const first = rows[0];
  const entries = useReceivables(profileId, { customerId, projectId: first?.projectId, status: 'ALL' });
  if (!first) return null;
  return (
    <Drawer title={first.name} onClose={onClose} closeLabel={t('common.close')}>
      <p className="hp-muted">{t('hosted.client.matterDrawer.managed')}</p>
      {rows.map((r) => (
        <div className="hp-strip" role="group" aria-label={r.currency} key={r.key}>
          {r.agreed && (
            <div className="hp-stat">
              <span className="hp-stat-label">{t('hosted.client.matterColumns.agreed')}</span>
              <span className="hp-stat-value"><DecimalAmount value={r.agreed} currency={r.currency} /></span>
            </div>
          )}
          <div className="hp-stat">
            <span className="hp-stat-label">{t('hosted.client.matterColumns.outstanding')}</span>
            <span className="hp-stat-value"><DecimalAmount value={r.outstanding} currency={r.currency} /></span>
          </div>
          <div className="hp-stat">
            <span className="hp-stat-label">{t('hosted.client.matterColumns.paid')}</span>
            <span className="hp-stat-value"><DecimalAmount value={r.paid} currency={r.currency} /></span>
          </div>
        </div>
      ))}
      <QueryView queries={[entries]} data={entries.data} loading={<Skeleton />}>
        {(items) =>
          items.length === 0 ? (
            <p className="hp-muted">{t('hosted.client.noMatters')}</p>
          ) : (
            <ul className="hp-matter-entries" data-testid="matter-entries">
              {items.map((r) => (
                <li key={r.id}>
                  <span>
                    <span dir="auto">{r.title ?? (r.taxInvoiceNumber ? String(r.taxInvoiceNumber) : '—')}</span>
                    <span className="hp-muted"> · {formatDay(r.postingDate, language)}</span>
                    {r.status === 'OVERDUE' && <> <StatusBadge family="item" status="OVERDUE" /></>}
                  </span>
                  <DecimalAmount value={r.gross} currency={r.currency as Currency} />
                </li>
              ))}
            </ul>
          )
        }
      </QueryView>
    </Drawer>
  );
}
