import { useMemo, useState } from 'react';
import { Link, useNavigate } from '@tanstack/react-router';
import { Badge } from '../../../components/ui/Badge';
import { Button } from '../../../components/ui/Button';
import { useLanguage } from '../../../lib/i18n/core';
import { SegmentedTabs } from '../../../components/filters/SegmentedTabs';
import { AddEntriesDrawer } from '../../components/AddEntriesDrawer';
import { MoreActionsMenu, type MoreAction } from '../../components/MoreActionsMenu';
import { IncomeDrawerHost } from '../../components/IncomeDrawerHost';
import { PageExpenseDrawer } from '../../components/PageExpenseDrawer';
import { ProjectDrawer } from '../../components/ProjectDrawer';
import { Empty, QueryView, Skeleton } from '../../components/QueryView';
import { useToast } from '../../components/Toast';
import { useProjectActions } from '../../components/useProjectActions';
import { pickedOne, useProjectEntries, type ProjectEntry } from '../../data/projectEntries';
import { useAddProjectEntries, useProject, useProjectFigures, useRemoveProjectEntries } from '../../data/projectQueries';
import type { ExpenseDrawerSearch, IncomeDrawerSearch } from '../../data/filters';
import { redateAffordancesFor, workableOrigins } from '../../data/incomeAffordances';
import { isMalafatFirm } from '../../data/profileRules';
import { figureRows, primaryAction } from '../../data/projects';
import { useCustomerDirectory } from '../../data/queries';
import { DecimalAmount } from '../../format/DecimalAmount';
import { formatDay } from '../../format/dates';
import { usePortalNav } from '../../session/features';
import { useProfile, useWriteGate } from '../../session/me';
import { isSubmitter } from '../../data/roleAccess';
import { PageHeader } from './shared';

/**
 * A project's page (MUT-1457, ADR-475, ux.md §1.5.5 and the refinement of 2026-12-08): breadcrumb, name, customer or "No
 * customer", dates; one block per currency (Income with Owed under it · Expenses · Left, never summed; a currency with
 * no income shows Expenses only); chips All · Income · Expenses over the entries; one primary action (Record income on
 * a customer's project, else Log expense), Add entries beside it, the rest under ⋯. Edit and Add entries open as drawers
 * by URL (`?edit=1`, `?add=1`).
 */
export interface ProjectPageSearch extends ExpenseDrawerSearch, IncomeDrawerSearch {
  from?: 'customer';
  edit?: true;
  add?: true;
  show?: 'income' | 'expenses';
}
type Show = 'all' | 'income' | 'expenses';

export function ProjectPage({ projectId, search, setSearch }: { projectId: string; search: ProjectPageSearch; setSearch: (next: ProjectPageSearch) => void }) {
  const profile = useProfile();
  const { writable } = useWriteGate();
  const { t, language } = useLanguage();
  const navigate = useNavigate();
  const toast = useToast();
  const project = useProject(profile.id, projectId);
  const figures = useProjectFigures(profile.id, projectId);
  const entries = useProjectEntries(profile.id, projectId);
  const customers = useCustomerDirectory(profile.id);
  const actions = useProjectActions(profile.id);
  const add = useAddProjectEntries(profile.id);
  const remove = useRemoveProjectEntries(profile.id);
  const [show, setShow] = useState<Show>(search.show ?? 'all');

  const p = project.data;
  const customer = p?.customerId ? customers.data?.get(p.customerId) : undefined;
  const archived = p?.status === 'ARCHIVED';
  const mayWrite = writable && !isSubmitter(profile);
  const visible = useMemo(() => (entries.data?.entries ?? []).filter((e) => show === 'all' || (show === 'income' ? e.direction === 'in' : e.direction === 'out')), [entries.data, show]);
  const dates = p ? [p.startOn, p.endOn].filter(Boolean).map((d) => formatDay(d!, language)).join(' – ') : '';

  // MUT-2553: with the sidebar on, a row opens and a new entry is recorded without leaving the project.
  const nav = usePortalNav();
  const redate = redateAffordancesFor(profile, writable);
  const opensHere = workableOrigins(profile);
  const { expense, newExpense, income, payment, settle, writeOff, newIncome, forProject, ...page } = search;
  const drawer: IncomeDrawerSearch = { income, payment, settle, writeOff, newIncome, forProject };
  const closeEntry = () => setSearch(page);
  const openEntry = (entry: ProjectEntry): (() => void) | null => {
    if (!nav) return null;
    if (entry.kind === 'expense') return () => setSearch({ ...page, expense: entry.id });
    // A receipt document's money has no drawer of its own; a Malafat installment or retainer charge only where MTB3A owns the money (MUT-2786).
    if (entry.kind === 'receivable') return redate.owed && (opensHere.some((origin) => origin === entry.origin) || entry.origin === 'ISSUED_DOCUMENT') ? () => setSearch({ ...page, income: entry.id }) : null;
    return redate.payments && (entry.origin === 'capture' || isMalafatFirm(profile)) ? () => setSearch({ ...page, payment: entry.id }) : null;
  };

  const goBack = `/p/${profile.id}/projects`;
  const primary = p ? primaryAction(p) : 'expense';
  const logPrimary = () => {
    if (nav) return setSearch(primary === 'income' ? { ...page, newIncome: 'received', forProject: projectId } : { ...page, newExpense: true, forProject: projectId });
    void navigate({
      to: `/p/${profile.id}/${primary === 'income' ? 'owed' : 'expenses'}`,
      search: primary === 'income' ? { newIncome: 'received', forProject: projectId } : { newExpense: true, forProject: projectId },
    } as never);
  };

  const menu: MoreAction[] = [];
  if (p && mayWrite && !archived) {
    menu.push({ label: t('hosted.projects.edit'), onSelect: () => setSearch({ ...search, edit: true }) });
    menu.push({ label: t('hosted.projects.archive'), onSelect: () => void actions.archive(p) });
    if ((entries.data?.entries.length ?? 1) === 0) menu.push({ label: t('hosted.projects.delete'), tone: 'danger', onSelect: () => void actions.remove(p, () => void navigate({ to: goBack })) });
  }

  function removeEntry(entry: ProjectEntry) {
    const body = pickedOne(entry);
    void remove
      .mutateAsync({ projectId, entries: body })
      .then(() =>
        toast(t('hosted.projects.removedToast'), {
          tone: 'info',
          motion: 'undo',
          action: { label: t('hosted.projects.undo'), onAction: () => void add.mutateAsync({ projectId, entries: body }) },
        }),
      )
      .catch(() => toast(t('hosted.projects.err.generic'), { tone: 'error' }));
  }

  return (
    <QueryView queries={[project]} data={p} loading={<Skeleton rows={4} />} notFound={<Empty title={t('hosted.projects.notFound')} action={<Link className="hp-link" to={goBack}>{t('hosted.projects.title')}</Link>} />}>
      {(proj) => (
        <>
          <PageHeader
            help="expenses"
            title={proj.name}
            back={search.from === 'customer' && customer ? { to: `/p/${profile.id}/clients/${customer.id}`, label: customer.name } : { to: goBack, label: t('hosted.projects.title') }}
          >
            {mayWrite && !archived && (
              <div className="hp-project-actions">
                <Button variant="primary" size="sm" onClick={logPrimary}>
                  {t(primary === 'income' ? 'hosted.projects.recordIncome' : 'hosted.projects.logExpense')}
                </Button>
                <Button variant="secondary" size="sm" onClick={() => setSearch({ ...search, add: true })}>
                  {t('hosted.projects.addEntries')}
                </Button>
                {menu.length > 0 && <MoreActionsMenu label={t('hosted.projects.moreActions')} buttonClassName="btn btn-secondary btn-sm" panelClassName="hp-group-menu" actions={menu} />}
              </div>
            )}
          </PageHeader>
          <p className="hp-project-sub">
            {proj.customerId ? (
              customer ? (
                <Link className="hp-link" to={`/p/${profile.id}/clients/${customer.id}`}>
                  {customer.name}
                </Link>
              ) : null
            ) : (
              t('hosted.projects.noCustomer')
            )}
            {dates ? ` · ${dates}` : ''}
          </p>
          {archived && (
            <div className="hp-banner hp-banner-info" role="status">
              <span>{t('hosted.projects.archivedBanner')}</span>
              {mayWrite && (
                <Button variant="secondary" size="sm" onClick={() => void actions.bringBack(proj)}>
                  {t('hosted.projects.bringBack')}
                </Button>
              )}
            </div>
          )}
          <QueryView queries={[figures]} data={figures.data} loading={<Skeleton rows={2} />}>
            {(summary) => (
              <div className="hp-project-figures" data-testid="project-figures">
                {figureRows(summary.byCurrency).map((row) => (
                  <section key={row.currency} className="hp-project-block" aria-label={row.currency}>
                    <div className="hp-project-block-head">{row.currency}</div>
                    {row.income !== null && (
                      <div className="hp-project-figure">
                        <span>{t('hosted.projects.income')}</span>
                        <DecimalAmount value={row.income} currency={row.currency} />
                      </div>
                    )}
                    {row.owed !== null && (
                      <div className="hp-project-figure hp-project-figure--owed">
                        <span>
                          {t('hosted.projects.owed')}{' '}
                          {proj.customerId && (
                            <Link className="hp-link" to={`/p/${profile.id}/receivables`} search={{ projectId: proj.id } as never}>
                              {t('hosted.projects.seeOwed')}
                            </Link>
                          )}
                        </span>
                        <DecimalAmount value={row.owed} currency={row.currency} />
                      </div>
                    )}
                    <div className="hp-project-figure">
                      <span>{t('hosted.projects.expenses')}</span>
                      <DecimalAmount value={row.expenses} currency={row.currency} />
                    </div>
                    {row.left !== null && (
                      <div className="hp-project-figure">
                        <strong>{t('hosted.projects.left')}</strong>
                        <strong>
                          <DecimalAmount value={row.left} currency={row.currency} />
                        </strong>
                      </div>
                    )}
                  </section>
                ))}
                {proj.customerId && summary.kind !== 'NONE' && (summary.agreed ?? summary.monthly) && (
                  <section className="hp-project-block" aria-label={t('hosted.projects.fees')}>
                    <div className="hp-project-block-head">{t('hosted.projects.fees')}</div>
                    <div className="hp-project-figure">
                      <span>{t('hosted.client.matterColumns.agreed')}</span>
                      <DecimalAmount value={(summary.kind === 'RETAINER' ? summary.monthly : summary.agreed) ?? '0'} currency={summary.currency} />
                    </div>
                  </section>
                )}
              </div>
            )}
          </QueryView>
          <SegmentedTabs<Show>
            label={t('hosted.projects.entries')}
            options={[
              { value: 'all', label: t('hosted.projects.all') },
              { value: 'income', label: t('hosted.projects.income') },
              { value: 'expenses', label: t('hosted.projects.expenses') },
            ]}
            value={show}
            onChange={setShow}
          />
          <QueryView
            queries={[entries]}
            data={visible}
            loading={<Skeleton rows={3} />}
            isEmpty={(rows) => rows.length === 0}
            empty={<Empty title={t('hosted.projects.noEntries')} action={mayWrite && !archived ? <Button variant="secondary" size="sm" onClick={() => setSearch({ ...search, add: true })}>{t('hosted.projects.addEntries')}</Button> : null} />}
          >
            {(rows) => (
              <ul className="hp-project-entries" aria-label={t('hosted.projects.entries')}>
                {rows.map((entry) => (
                  <li key={entry.key} className="hp-project-entry" data-testid="project-entry">
                    <EntryName entry={entry} onOpen={openEntry(entry)} />
                    <DecimalAmount value={entry.direction === 'out' ? `-${entry.amount}` : entry.amount} currency={entry.currency} />
                    {mayWrite && !archived ? (
                      <MoreActionsMenu label={t('hosted.projects.moreActions')} buttonClassName="btn btn-secondary btn-sm" panelClassName="hp-group-menu" actions={[{ label: t('hosted.projects.remove'), onSelect: () => removeEntry(entry) }]} />
                    ) : (
                      <span />
                    )}
                  </li>
                ))}
              </ul>
            )}
          </QueryView>
          {entries.data?.more && (
            <p className="hp-muted">
              <Link className="hp-link" to={`/p/${profile.id}/${show === 'income' ? 'owed' : 'expenses'}`} search={{ projectId: proj.id } as never}>
                {t('hosted.projects.seeAll')}
              </Link>
            </p>
          )}
          {search.edit && mayWrite && <ProjectDrawer profileId={profile.id} project={proj} onClose={() => setSearch({ ...search, edit: undefined })} onSaved={() => setSearch({ ...search, edit: undefined })} />}
          {search.add && mayWrite && !archived && <AddEntriesDrawer project={proj} onClose={() => setSearch({ ...search, add: undefined })} />}
          {nav && (expense || (newExpense && mayWrite)) && (
            <PageExpenseDrawer profile={profile} expenseId={expense} initialProjectId={forProject} onCreated={(id) => setSearch({ ...page, expense: id })} onClose={closeEntry} />
          )}
          {nav && <IncomeDrawerHost profile={profile} drawer={drawer} defaultCustomerId={newIncome ? (proj.customerId ?? undefined) : undefined} onClose={closeEntry} onOpen={(next) => setSearch({ ...page, ...next })} />}
        </>
      )}
    </QueryView>
  );
}

function EntryName({ entry, onOpen }: { entry: ProjectEntry; onOpen: (() => void) | null }) {
  const { t, language } = useLanguage();
  const name = (
    <>
      <span dir="auto">{entry.title || t(`hosted.projects.kind.${entry.kind}`)}</span>
      <span className="hp-project-entry-meta"> {formatDay(entry.date, language)}</span>
      {entry.late && (
        <>
          {' '}
          <Badge variant="overdue" size="sm" data-testid="project-entry-late">
            {t('hosted.status.item.OVERDUE')}
          </Badge>
        </>
      )}
    </>
  );
  return onOpen ? (
    <button type="button" className="hp-entry-open press" onClick={onOpen}>
      {name}
    </button>
  ) : (
    <span>{name}</span>
  );
}
