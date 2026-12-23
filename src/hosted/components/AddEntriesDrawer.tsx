import { useMemo, useState } from 'react';
import { Button } from '../../components/ui/Button';
import { useLanguage, } from '../../lib/i18n/core';
import { useTp } from '../../lib/i18n/plural';
import { ApiError, apiErrorReason, type Project } from '../api/client';
import { candidateEntries, entryWindow, pickedOf, useEntryCandidates } from '../data/projectEntries';
import { inOtherProject, pickedCount, undoPlan } from '../data/projects';
import { useAddProjectEntries, useProjectList, useRemoveProjectEntries } from '../data/projectQueries';
import { DecimalAmount } from '../format/DecimalAmount';
import { formatDay, todayInZone } from '../format/dates';
import { useProfile } from '../session/me';
import { Drawer } from './Drawer';
import { Empty, QueryView, Skeleton } from './QueryView';
import { useToast } from './Toast';

/**
 * Add entries to a project (MUT-1457, ux.md §1.5.3): the entries of the project's dates (else the last 90 days) that could
 * join it, a tick each. Before acting it says how many are on another project ("1 is in App icons"); after, a toast
 * "3 added · 1 moved from App icons · Undo" that puts every entry back exactly where it was.
 */
export function AddEntriesDrawer({ project, onClose }: { project: Project; onClose: () => void }) {
  const { t, language } = useLanguage();
  const tp = useTp();
  const profile = useProfile();
  const toast = useToast();
  const today = todayInZone(profile.timezone);
  const window = useMemo(() => entryWindow(project, today), [project, today]);
  const candidates = useEntryCandidates(profile.id, window, true);
  const projects = useProjectList(profile.id);
  const add = useAddProjectEntries(profile.id);
  const remove = useRemoveProjectEntries(profile.id);
  const [chosen, setChosen] = useState<ReadonlySet<string>>(new Set());
  const [error, setError] = useState<string | null>(null);

  const rows = useMemo(() => (candidates.data ? candidateEntries(candidates.data, project) : undefined), [candidates.data, project]);
  const names = useMemo(() => new Map((projects.data ?? []).map((p) => [p.id, p.name])), [projects.data]);
  const picked = useMemo(() => pickedOf(rows ?? [], chosen), [rows, chosen]);
  const projectOf = (kind: 'expense' | 'receivable' | 'payment', id: string) => rows?.find((r) => r.kind === kind && r.id === id)?.projectId;
  const other = inOtherProject(picked, projectOf, project.id);
  const count = pickedCount(picked);

  const toggle = (key: string) =>
    setChosen((current) => {
      const next = new Set(current);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });

  async function submit() {
    setError(null);
    try {
      const result = await add.mutateAsync({ projectId: project.id, entries: picked, source: 'bulk' });
      const moved = result.moved.length;
      const from = result.moved[0]?.fromProjectId ? names.get(result.moved[0].fromProjectId) ?? '' : '';
      const undo = async () => {
        const plan = undoPlan(picked, result.moved);
        try {
          if (pickedCount(plan.remove) > 0) await remove.mutateAsync({ projectId: project.id, entries: plan.remove });
          for (const back of plan.restore) await add.mutateAsync({ projectId: back.projectId, entries: back.entries });
        } catch {
          toast(t('hosted.projects.err.generic'), { tone: 'error' });
        }
      };
      toast(moved > 0 ? t('hosted.projects.added', { n: result.added, m: moved, project: from }) : tp('hosted.projects.addedPlain', result.added), {
        tone: 'info',
        motion: 'undo',
        action: { label: t('hosted.projects.undo'), onAction: () => void undo() },
      });
      onClose();
    } catch (e) {
      const reason = e instanceof ApiError ? (apiErrorReason(e) ?? e.code) : '';
      setError(t(reason === 'PROJECT_ARCHIVED' ? 'hosted.projects.err.archived' : reason === 'PROJECT_CUSTOMER_MISMATCH' ? 'hosted.projects.err.customerMismatch' : 'hosted.projects.err.generic'));
    }
  }

  return (
    <Drawer
      title={t('hosted.projects.addEntries')}
      onClose={onClose}
      closeLabel={t('common.close')}
      footer={
        <div className="drawer-footer-right">
          {other.count > 0 && <span className="hp-muted">{tp('hosted.projects.inOther', other.count, { project: other.projectId ? (names.get(other.projectId) ?? '') : '' })}</span>}
          <Button type="button" variant="secondary" onClick={onClose}>
            {t('common.cancel')}
          </Button>
          <Button type="button" disabled={count === 0 || add.isPending} onClick={() => void submit()}>
            {t('hosted.projects.addTo')} {project.name}
          </Button>
        </div>
      }
    >
      <p className="hp-muted">
        {formatDay(window.from, language)} – {formatDay(window.to, language)}
      </p>
      {error && (
        <div className="hp-banner hp-banner-error" role="alert">
          {error}
        </div>
      )}
      <QueryView queries={[candidates]} data={rows} loading={<Skeleton rows={4} />} isEmpty={(r) => r.length === 0} empty={<Empty title={t('hosted.projects.noEntriesToAdd')} />}>
        {(list) => (
          <ul className="hp-project-entries" aria-label={t('hosted.projects.addEntries')}>
            {list.map((entry) => (
              <li key={entry.key} className="hp-project-entry">
                <label className="hp-project-pick">
                  <input type="checkbox" checked={chosen.has(entry.key)} onChange={() => toggle(entry.key)} />
                  <span>
                    <span dir="auto">{entry.title || t(`hosted.projects.kind.${entry.kind}`)}</span>
                    <span className="hp-project-entry-meta">
                      {' '}
                      {formatDay(entry.date, language)}
                      {entry.projectId ? ` · ${names.get(entry.projectId) ?? ''}` : ''}
                    </span>
                  </span>
                </label>
                <DecimalAmount value={entry.direction === 'out' ? `-${entry.amount}` : entry.amount} currency={entry.currency} />
                <span />
              </li>
            ))}
          </ul>
        )}
      </QueryView>
    </Drawer>
  );
}
