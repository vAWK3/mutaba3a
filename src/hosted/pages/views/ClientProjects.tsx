import { useMemo } from 'react';
import { useNavigate } from '@tanstack/react-router';
import { Button } from '../../../components/ui/Button';
import { useLanguage } from '../../../lib/i18n/core';
import { HostedTable, type Column } from '../../components/HostedTable';
import { Empty } from '../../components/QueryView';
import type { CustomerProjectRow } from '../../data/projects';
import { DecimalAmount } from '../../format/DecimalAmount';

/**
 * MUT-1457 (ADR-475, AC6): the customer page's Projects section, replacing the read-only Matters tab when projects_v2 is
 * on. Every project of the customer (active first), what is owed and what was collected per currency, "New project"
 * with the customer filled in. A row opens the project's page, its crumb leading back here.
 */
export function ClientProjects({ rows, profileId, onNew }: { rows: CustomerProjectRow[]; profileId: string; onNew?: (() => void) | undefined }) {
  const { t } = useLanguage();
  const navigate = useNavigate();
  const columns = useMemo<Column<CustomerProjectRow>[]>(
    () => [
      {
        key: 'project',
        phone: 'title',
        header: t('hosted.client.matterColumns.matter'),
        cell: (r) => (
          <span dir="auto">
            {r.project.name}
            {r.project.status === 'ARCHIVED' ? ` · ${t('hosted.projects.archivedState')}` : ''}
          </span>
        ),
      },
      {
        key: 'outstanding',
        phone: 'amount',
        header: t('hosted.client.matterColumns.outstanding'),
        numeric: true,
        cell: (r) => (r.money.length === 0 ? '—' : r.money.map((m) => <div key={m.currency}><DecimalAmount value={m.outstanding} currency={m.currency} /></div>)),
      },
      {
        key: 'paid',
        header: t('hosted.client.matterColumns.paid'),
        numeric: true,
        cell: (r) => (r.money.length === 0 ? '—' : r.money.map((m) => <div key={m.currency}><DecimalAmount value={m.paid} currency={m.currency} /></div>)),
      },
    ],
    [t],
  );
  return (
    <div data-testid="client-projects">
      {onNew && (
        <div className="hp-project-actions">
          <Button variant="secondary" size="sm" onClick={onNew}>
            {t('hosted.projects.new')}
          </Button>
        </div>
      )}
      {rows.length === 0 ? (
        <Empty title={t('hosted.client.noMatters')} />
      ) : (
        <HostedTable
          label={t('hosted.client.matters')}
          columns={columns}
          rows={rows}
          rowKey={(r) => r.project.id}
          linkColumn="project"
          onRowClick={(r) => void navigate({ to: `/p/${profileId}/projects/${r.project.id}`, search: { from: 'customer' } } as never)}
        />
      )}
    </div>
  );
}
