import { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from '@tanstack/react-router';
import { SearchInput } from '../../../components/filters/SearchInput';
import { Button } from '../../../components/ui/Button';
import { useLanguage } from '../../../lib/i18n/core';
import { useTp } from '../../../lib/i18n/plural';
import { trackFilesAssigned, trackFilesDeleted, trackFilesMoved, trackUnassignedOpened, type AssignWay } from '../../analytics/unassignedAnalytics';
import type { HostedProfile } from '../../api/client';
import { DateFilter, FilterBar, SelectFilter } from '../../components/FilterControls';
import { Empty, QueryView, Skeleton } from '../../components/QueryView';
import { ReadOnlyNotice } from '../../components/ReadOnlyNotice';
import { useHeldFiles, useFileActions, useUnassigned, useUnassignedState, type AssignTo, type Batch, type FileResult, type Unassigned, type UnassignedFile } from '../../data/unassignedQueries';
import { useOnline } from '../../data/useOnline';
import { formatDay } from '../../format/dates';
import { useWriteGate } from '../../session/me';
import { NoMatch, PageHeader } from '../views/shared';
import { UnassignedDrawer, type Pane } from './UnassignedDrawer';
import { FILE_SOURCES, acceptBatch, arrivedOn, filterFiles, isFiltered, moveTargets, refusalKey, sharedAbilities, usableSuggestion, type FileSource, type UnassignedSearch } from './unassignedRules';
import { readLine } from './unassignedWords';
import '../review/review.css';
import './unassigned.css';

export interface UnassignedPageProps {
  profile: HostedProfile;
  search: UnassignedSearch;
  setSearch: (next: UnassignedSearch) => void;
}

const refusedIn = (results: readonly FileResult[]) => results.filter((r) => r.status === 'refused').length;
const sizeOf = (batch: Batch) => (batch.assign?.length ?? 0) + (batch.move?.length ?? 0) + (batch.remove?.length ?? 0);

/**
 * MUT-2547 (epic MUT-2445, ADR-762): Unassigned, one inbox for the files nobody recognised. Each says where it came from,
 * what was read and whose it probably is. Nothing here is in Income, Expenses or VAT, and nothing is applied until a person presses.
 */
export function UnassignedPage({ profile, search, setSearch }: UnassignedPageProps) {
  const { t } = useLanguage();
  const tp = useTp();
  const online = useOnline();
  const { writable: open } = useWriteGate();
  const writable = open && profile.access.expenses === 'read-write';
  const list = useUnassigned(profile.id);
  const held = useHeldFiles(profile.id);
  const run = useFileActions(profile.id);
  const refusals = useUnassignedState((s) => s.refusals);
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set());
  const [many, setMany] = useState<Pane | null>(null);

  const data = list.data;
  const here = useMemo(() => data?.items.filter((f) => !held.includes(f.id)) ?? [], [data, held]);
  const shown = useMemo(() => filterFiles(here, search, profile.timezone), [here, search, profile.timezone]);
  const chosen = shown.filter((f) => selected.has(f.id));
  const openFile = search.file ? here.find((f) => f.id === search.file) : undefined;
  const acceptable = shown.filter((f) => usableSuggestion(f));
  const canWrite = writable && online;

  const counted = useRef(false);
  useEffect(() => {
    if (counted.current || !data) return;
    counted.current = true;
    trackUnassignedOpened(data.total, data.items.filter((f) => f.suggestion).length);
  }, [data]);

  const patch = (change: Partial<UnassignedSearch>) => setSearch({ ...search, ...change });
  const act = (message: string, batch: Batch, way: AssignWay) => {
    run(message, batch, ({ assigned, moved, removed }) => {
      if (assigned.length > 0) trackFilesAssigned(way, assigned.length, assigned.filter((r) => r.status === 'waiting').length, refusedIn(assigned));
      if (moved.length > 0 && way !== 'new') trackFilesMoved(way, moved.length, refusedIn(moved));
      if (removed.length > 0) trackFilesDeleted(removed.length, refusedIn(removed));
    });
    setSelected(new Set());
    setMany(null);
    if (search.file) patch({ file: undefined });
  };
  const accept = (files: readonly UnassignedFile[], way: 'suggestion' | 'all_suggestions') => {
    const batch = acceptBatch(files);
    const only = files.length === 1 && files[0].suggestion?.kind === 'BUSINESS' ? files[0].suggestion.name : null;
    act(only ? t('hosted.receipts.move.moved', { name: only }) : tp('hosted.unassigned.assigned', sizeOf(batch)), batch, way);
  };
  const actionsFor = (files: readonly UnassignedFile[]) => ({
    onAccept: () => accept(files, 'suggestion'),
    onAssign: (to: AssignTo, way: 'chosen' | 'new') => act(tp('hosted.unassigned.assigned', files.length), { assign: files.map((file) => ({ file, to })) }, way),
    onMove: (target: { id: string; name: string }) => act(t('hosted.receipts.move.moved', { name: target.name }), { move: files.map((file) => ({ file, profileId: target.id })) }, 'chosen'),
    onDelete: () => act(t('hosted.waiting.deleted'), { remove: files }, 'chosen'),
  });
  const toggle = (id: string, on: boolean) =>
    setSelected((prev) => {
      const next = new Set(prev);
      if (on) next.add(id);
      else next.delete(id);
      return next;
    });

  return (
    <>
      <PageHeader title={t('hosted.nav.places.unassigned')}>
        {here.length > 0 || isFiltered(search) ? (
          <div className="hp-search">
            <SearchInput value={search.q ?? ''} onChange={(q) => patch({ q: q || undefined })} placeholder={t('hosted.unassigned.search')} />
          </div>
        ) : null}
        {canWrite && acceptable.length > 1 && (
          <Button size="sm" onClick={() => accept(acceptable, 'all_suggestions')}>
            {t('hosted.unassigned.acceptAll')}
          </Button>
        )}
      </PageHeader>
      <ReadOnlyNotice profile={profile} />
      <OutcomeNote profileId={profile.id} />
      {(here.length > 0 || isFiltered(search)) && (
        <FilterBar>
          <SelectFilter<FileSource> label={t('hosted.unassigned.cameFrom')} value={search.source} onChange={(source) => patch({ source })} options={FILE_SOURCES.map((value) => ({ value, label: t(`hosted.review.source.${value}`) }))} />
          <DateFilter label={t('hosted.listFilters.from')} value={search.from} onChange={(from) => patch({ from })} />
          <DateFilter label={t('hosted.listFilters.to')} value={search.to} onChange={(to) => patch({ to })} />
        </FilterBar>
      )}
      <QueryView queries={[list]} data={data} isEmpty={() => here.length === 0} loading={<Skeleton rows={4} />} empty={<Empty title={t('hosted.unassigned.empty')} />}>
        {(all) =>
          shown.length === 0 ? (
            <NoMatch onClear={() => setSearch({})} />
          ) : (
            <>
              {canWrite && (
                <BulkBar list={all} shown={shown} chosen={chosen} onAll={(on) => setSelected(new Set(on ? shown.map((f) => f.id) : []))} onPick={() => setMany('pick')} onMove={() => setMany('move')} onDelete={actionsFor(chosen).onDelete} />
              )}
              <ul className="hp-una-list">
                {shown.map((file) => (
                  <Row key={file.id} file={file} timezone={profile.timezone} refusal={refusals[file.id]} selectable={canWrite} selected={selected.has(file.id)} onSelect={(on) => toggle(file.id, on)} onOpen={() => patch({ file: file.id })} />
                ))}
              </ul>
              {all.total > all.items.length && <p className="hp-muted">{t('hosted.review.walk', { index: all.items.length, total: all.total })}</p>}
            </>
          )
        }
      </QueryView>
      {data && openFile && <UnassignedDrawer key={openFile.id} profile={profile} list={data} files={[openFile]} writable={canWrite} refusal={refusals[openFile.id]} onClose={() => patch({ file: undefined })} {...actionsFor([openFile])} />}
      {data && many && chosen.length > 0 && !openFile && <UnassignedDrawer key={many} profile={profile} list={data} files={chosen} start={many} writable={canWrite} onClose={() => setMany(null)} {...actionsFor(chosen)} />}
    </>
  );
}

/** What the last action left behind, once its Undo had gone. */
function OutcomeNote({ profileId }: { profileId: string }) {
  const { t } = useLanguage();
  const tp = useTp();
  const outcome = useUnassignedState((s) => s.outcome[profileId]);
  return (
    <div role="status" className="hp-una-note-slot">
      {outcome && (
        <p className="hp-una-note">
          {outcome.failed && <span>{t('hosted.review.failed')}</span>}
          {outcome.waiting > 0 && (
            <span>
              {tp('hosted.review.refused', outcome.waiting)} · <Link to={`/p/${profileId}/waiting` as never}>{t('hosted.nav.places.waiting')}</Link>
            </span>
          )}
          {outcome.refused > 0 && <span>{t('hosted.unassigned.failed', { count: outcome.refused })}</span>}
        </p>
      )}
    </div>
  );
}

interface BulkBarProps {
  list: Unassigned;
  shown: readonly UnassignedFile[];
  chosen: readonly UnassignedFile[];
  onAll: (on: boolean) => void;
  onPick: () => void;
  onMove: () => void;
  onDelete: () => void;
}

/** The chosen files' actions: only what can be done with every one of them. */
function BulkBar({ list, shown, chosen, onAll, onPick, onMove, onDelete }: BulkBarProps) {
  const { t } = useLanguage();
  const can = sharedAbilities(chosen);
  const every = chosen.length === shown.length;
  return (
    <div className="hp-una-bulk">
      <label className="hp-una-all">
        <input
          type="checkbox"
          checked={every}
          ref={(box) => {
            if (box) box.indeterminate = chosen.length > 0 && !every;
          }}
          onChange={(e) => onAll(e.target.checked)}
        />
        <span>{chosen.length > 0 ? t('hosted.statements.select.count', { count: chosen.length }) : t('hosted.invoices.select.all')}</span>
      </label>
      {chosen.length > 0 && (
        <>
          {(can.customer || can.supplier) && (
            <Button variant="secondary" size="sm" onClick={onPick}>
              {t('hosted.unassigned.choose')}
            </Button>
          )}
          {can.move && moveTargets(list, chosen).length > 0 && (
            <Button variant="secondary" size="sm" onClick={onMove}>
              {t('hosted.unassigned.move')}
            </Button>
          )}
          <Button variant="secondary" size="sm" onClick={onDelete}>
            {t('common.delete')}
          </Button>
        </>
      )}
    </div>
  );
}

interface RowProps {
  file: UnassignedFile;
  timezone: string;
  refusal: FileResult | undefined;
  selectable: boolean;
  selected: boolean;
  onSelect: (on: boolean) => void;
  onOpen: () => void;
}

function Row({ file, timezone, refusal, selectable, selected, onSelect, onOpen }: RowProps) {
  const { t, language } = useLanguage();
  const suggestion = usableSuggestion(file);
  return (
    <li className="hp-una-row">
      {selectable && <input type="checkbox" className="hp-review-select" checked={selected} onChange={(e) => onSelect(e.target.checked)} aria-label={t('hosted.review.select', { name: file.filename })} />}
      <button type="button" className="hp-una-open press" onClick={onOpen}>
        <span className="hp-una-main">
          <span className="hp-una-name" dir="auto">
            {file.filename}
          </span>
          <span className="hp-una-read">{readLine(file, t, language).map((part, i) => <span key={i}>{i > 0 && ' · '}<bdi>{part}</bdi></span>)}</span>
          <span className="hp-una-read">
            {t(`hosted.review.source.${file.source}`)} · {formatDay(arrivedOn(file, timezone), language)}
          </span>
          {refusal && <span className="hp-una-refusal">{t(refusalKey(refusal))}</span>}
        </span>
        {suggestion ? (
          <span className="hp-una-for">
            <span aria-hidden="true" className="hp-una-arrow">→</span> <bdi>{suggestion.name}</bdi>
          </span>
        ) : (
          file.readState !== 'READING' && <span className="hp-una-no">{t('hosted.unassigned.none')}</span>
        )}
      </button>
    </li>
  );
}
