/* eslint-disable react-refresh/only-export-components */
import { useId, useMemo } from 'react';
import { Link, useNavigate } from '@tanstack/react-router';
import { Button } from '../../../components/ui/Button';
import { useLanguage } from '../../../lib/i18n/core';
import { useTp } from '../../../lib/i18n/plural';
import { api, type ExpenseGroup } from '../../api/client';
import { Empty, QueryView, Skeleton } from '../../components/QueryView';
import { useToast } from '../../components/Toast';
import { GroupDrawer } from '../../components/groups/GroupDrawer';
import { dayCount, daysBetween, groupStatus, needsEndDate, reachedYear, type GroupStatus } from '../../data/expenseGroups';
import { forgetGroup, useExpenseGroups } from '../../data/expenseGroupQueries';
import { useQueryClient } from '@tanstack/react-query';
import type { GroupsPageSearch } from '../../data/filters';
import { DecimalAmount } from '../../format/DecimalAmount';
import { formatDay, todayInZone } from '../../format/dates';
import { useProfile, useWriteGate } from '../../session/me';
import { PageHeader } from './shared';

/**
 * Expenses › Groups (MUT-268 1A, 3A): every group of the profile, ongoing first,
 * then upcoming, then past; each row its dates, day count, member count and up
 * to two currency totals. New group opens by URL (`?newGroup=1`).
 */

const STATUS_ORDER: Record<GroupStatus, number> = { ongoing: 0, upcoming: 1, past: 2 };
const SHOWN_CURRENCIES = 2;
const LIST_SKELETON_ROWS = 3;

/** "3 Oct – today" for an open group under way, "5 – 7 Oct 2026" style otherwise (formatDay keeps the year). */
export function useGroupRange() {
  const { t, language } = useLanguage();
  return (group: ExpenseGroup, today: string) => {
    const end = group.endOn ?? (today >= group.startOn && today <= group.windowEnd ? null : group.windowEnd);
    return t('hosted.groups.range', { from: formatDay(group.startOn, language), to: end ? formatDay(end, language) : t('hosted.groups.today') });
  };
}

export interface ExpenseGroupsListProps {
  search: GroupsPageSearch;
  setSearch: (next: GroupsPageSearch) => void;
}

export function ExpenseGroupsList({ search, setSearch }: ExpenseGroupsListProps) {
  const profile = useProfile();
  const { writable } = useWriteGate();
  const { t } = useLanguage();
  const navigate = useNavigate();
  const showToast = useToast();
  const queryClient = useQueryClient();
  const groups = useExpenseGroups(profile.id);
  const today = todayInZone(profile.timezone);

  const ordered = useMemo(
    () => groups.data && [...groups.data].sort((a, b) => STATUS_ORDER[groupStatus(a, today)] - STATUS_ORDER[groupStatus(b, today)]),
    [groups.data, today],
  );

  const openNew = () => setSearch({ ...search, newGroup: true });
  // MUT-361: a read-only profile shows its groups, with nothing to start (a `?newGroup` link included).
  const newButton = writable ? (
    <Button variant="primary" size="sm" onClick={openNew}>
      {t('hosted.groups.new')}
    </Button>
  ) : null;

  return (
    <>
      <PageHeader help="expenses" title={t('hosted.groups.listLabel')}>{newButton}</PageHeader>
      <QueryView
        queries={[groups]}
        data={ordered}
        loading={<Skeleton rows={LIST_SKELETON_ROWS} />}
        isEmpty={(rows) => rows.length === 0}
        empty={<Empty title={t('hosted.groups.empty.title')} body={t('hosted.groups.empty.body')} action={newButton} />}
      >
        {(rows) => {
          const current = rows.filter((g) => groupStatus(g, today) !== 'past');
          const ended = rows.filter((g) => groupStatus(g, today) === 'past');
          return (
            <>
              {current.length > 0 && <EventSection title={t('hosted.groups.sectionNow')} rows={current} today={today} />}
              {ended.length > 0 && <EventSection title={t('hosted.groups.sectionEnded')} rows={ended} today={today} />}
            </>
          );
        }}
      </QueryView>
      {search.newGroup && writable && (
        <GroupDrawer
          profileId={profile.id}
          today={today}
          onClose={() => setSearch({ ...search, newGroup: undefined })}
          onCreated={(group) => {
            // Undo is one DELETE: its marks die with it (MUT-2472)
            showToast(t('hosted.groups.created', { name: group.name }), {
              tone: 'info',
              motion: 'undo',
              action: {
                label: t('hosted.groups.detail.toast.undo'),
                onAction: () => {
                  void navigate({ to: `/p/${profile.id}/events` });
                  void api.deleteExpenseGroup(profile.id, group.id).then(() => forgetGroup(queryClient, profile.id, group.id));
                },
              },
            });
            void navigate({ to: `/p/${profile.id}/events/${group.id}` });
          }}
        />
      )}
    </>
  );
}

function GroupRow({ group, today }: { group: ExpenseGroup; today: string }) {
  const profile = useProfile();
  const { t, language } = useLanguage();
  const tp = useTp();
  const range = useGroupRange();
  const status = groupStatus(group, today);
  const days = dayCount(group, today);
  const shown = group.currencies.slice(0, SHOWN_CURRENCIES);
  const hidden = group.currencies.length - shown.length;
  const to = `/p/${profile.id}/events/${group.id}`;
  // "Day 4 of 8" while it runs (an open one has no total), "Starts 18 Jan" before it; nothing once it ended
  const state =
    status === 'upcoming'
      ? t('hosted.groups.starts', { date: formatDay(group.startOn, language) })
      : status === 'ongoing'
        ? group.endOn
          ? t('hosted.groups.dayOf', { d: daysBetween(group.startOn, today), n: days ?? 0 })
          : t('hosted.groups.status.ongoing')
        : null;

  return (
    <li className="hp-group-row">
      <Link to={to} className="hp-group-link">
        <span className="hp-group-name">
          <span className="hp-group-title">{group.name}</span>
          {state && <span className={`hp-group-chip hp-group-chip-${status}`}>{state}</span>}
        </span>
        <span className="hp-group-totals">
          {shown.length === 0
            ? '—'
            : shown.map((c, i) => (
                <span key={c.currency}>
                  {i > 0 && ' · '}
                  <DecimalAmount value={c.total} currency={c.currency} />
                </span>
              ))}
          {hidden > 0 && <span> · {t('hosted.groups.moreCurrencies', { count: hidden })}</span>}
        </span>
        <span className="hp-group-meta">
          {[range(group, today), days === null ? null : tp('hosted.groups.days', days), group.memberCount === 0 ? t('hosted.groups.nothingYet') : tp('hosted.groups.expenses', group.memberCount)]
            .filter(Boolean)
            .join(' · ')}
        </span>
      </Link>
      {reachedYear(group, today) && <p className="hp-group-note">{t('hosted.groups.reachedYear')}</p>}
      {needsEndDate(group, today) && (
        <Link to={to} search={{ editGroup: true }} className="hp-link hp-group-note">
          {t('hosted.groups.nudge')}
        </Link>
      )}
    </li>
  );
}

function EventSection({ title, rows, today }: { title: string; rows: ExpenseGroup[]; today: string }) {
  const id = useId();
  return (
    <section aria-labelledby={id}>
      <h2 id={id} className="hp-section-title">
        {title}
      </h2>
      <ul className="hp-groups" aria-labelledby={id}>
        {rows.map((group) => (
          <GroupRow key={group.id} group={group} today={today} />
        ))}
      </ul>
    </section>
  );
}

export function ExpenseGroupsPage(props: ExpenseGroupsListProps) {
  return <ExpenseGroupsList {...props} />;
}
