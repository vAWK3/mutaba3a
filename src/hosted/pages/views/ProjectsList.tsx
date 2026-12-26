import { useState } from 'react';
import { Link, useNavigate } from '@tanstack/react-router';
import { Button } from '../../../components/ui/Button';
import { useLanguage } from '../../../lib/i18n/core';
import type { Project } from '../../api/client';
import { MoreActionsMenu } from '../../components/MoreActionsMenu';
import { ProjectDrawer } from '../../components/ProjectDrawer';
import { Empty, QueryView, Skeleton } from '../../components/QueryView';
import { useProjectActions } from '../../components/useProjectActions';
import { useCustomerDirectory } from '../../data/queries';
import { onlyProjects } from '../../data/matters';
import { splitByStatus } from '../../data/projects';
import { useProjectList } from '../../data/projectQueries';
import { formatDay } from '../../format/dates';
import { useProfile, useWriteGate } from '../../session/me';
import { PageHeader } from './shared';

/**
 * ✦ More › Projects (MUT-1457, ADR-475, ux.md §1.3): the active projects of the profile, "Archived (n)" under them. A row
 * says its customer or "No customer" and its dates; it opens the project's page. New project opens by URL
 * (`?newProject=1`) so the corner's tile and a link can both open it.
 */
export interface ProjectsListSearch {
  newProject?: true;
}

export function ProjectsList({ search, setSearch }: { search: ProjectsListSearch; setSearch: (next: ProjectsListSearch) => void }) {
  const profile = useProfile();
  const { writable } = useWriteGate();
  const { t } = useLanguage();
  const navigate = useNavigate();
  const projects = useProjectList(profile.id);
  const customers = useCustomerDirectory(profile.id);
  const actions = useProjectActions(profile.id);
  const [showArchived, setShowArchived] = useState(false);
  // MUT-2612: Malafat's matters have their own page
  const split = projects.data ? splitByStatus(onlyProjects(projects.data)) : undefined;

  const newButton = writable ? (
    <Button variant="primary" size="sm" onClick={() => setSearch({ newProject: true })}>
      {t('hosted.projects.new')}
    </Button>
  ) : null;

  return (
    <>
      <PageHeader help="expenses" title={t('hosted.projects.title')}>
        {newButton}
      </PageHeader>
      <QueryView
        queries={[projects]}
        data={split}
        loading={<Skeleton rows={3} />}
        isEmpty={(s) => s.active.length === 0 && s.archived.length === 0}
        empty={<Empty title={t('hosted.projects.empty')} action={newButton} />}
      >
        {(s) => (
          <>
            <ul className="hp-groups" aria-label={t('hosted.projects.listLabel')}>
              {s.active.map((project) => (
                <ProjectRow key={project.id} project={project} customerName={project.customerId ? customers.data?.get(project.customerId)?.name : undefined} onArchive={writable ? () => void actions.archive(project) : undefined} />
              ))}
            </ul>
            {s.archived.length > 0 && (
              <div className="hp-projects-archived">
                <button type="button" className="hp-link-button press" aria-expanded={showArchived} onClick={() => setShowArchived((open) => !open)}>
                  {t('hosted.projects.archivedList', { n: s.archived.length })}
                </button>
                {showArchived && (
                  <ul className="hp-groups" aria-label={t('hosted.projects.archivedList', { n: s.archived.length })}>
                    {s.archived.map((project) => (
                      <ProjectRow key={project.id} project={project} customerName={project.customerId ? customers.data?.get(project.customerId)?.name : undefined} onBringBack={writable ? () => void actions.bringBack(project) : undefined} />
                    ))}
                  </ul>
                )}
              </div>
            )}
          </>
        )}
      </QueryView>
      {search.newProject && writable && (
        <ProjectDrawer
          profileId={profile.id}
          onClose={() => setSearch({})}
          onSaved={(project) => {
            void navigate({ to: `/p/${profile.id}/projects/${project.id}` });
          }}
        />
      )}
    </>
  );
}

function ProjectRow({ project, customerName, onArchive, onBringBack }: { project: Project; customerName: string | undefined; onArchive?: (() => void) | undefined; onBringBack?: (() => void) | undefined }) {
  const profile = useProfile();
  const { t, language } = useLanguage();
  const [leaving, setLeaving] = useState(false);
  const dates = [project.startOn, project.endOn].filter(Boolean).map((day) => formatDay(day!, language)).join(' – ');
  // The row collapses in place (200 ms, instant with reduced motion) while the server answers; a refusal puts it back.
  const leave = (action: () => void) => {
    setLeaving(true);
    action();
    window.setTimeout(() => setLeaving(false), 1500);
  };
  return (
    <li className={`hp-group-row hp-project-row${leaving ? ' hp-project-row--leaving' : ''}`} data-testid="project-row">
      <div className="hp-project-row-inner">
        <Link to={`/p/${profile.id}/projects/${project.id}`} className="hp-group-link">
          <span className="hp-group-name">
            <span className="hp-group-title" dir="auto">
              {project.name}
            </span>
          </span>
          <span className="hp-group-meta">{[project.customerId ? customerName : t('hosted.projects.noCustomer'), dates].filter(Boolean).join(' · ')}</span>
        </Link>
        {onArchive && <MoreActionsMenu label={t('hosted.projects.moreActions')} buttonClassName="btn btn-secondary btn-sm" panelClassName="hp-group-menu" actions={[{ label: t('hosted.projects.archive'), onSelect: () => leave(onArchive) }]} />}
        {onBringBack && (
          <Button variant="secondary" size="sm" onClick={() => leave(onBringBack)}>
            {t('hosted.projects.bringBack')}
          </Button>
        )}
      </div>
    </li>
  );
}
