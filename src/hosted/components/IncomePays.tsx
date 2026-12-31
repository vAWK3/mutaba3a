import { useState } from 'react';
import { useLanguage, useT } from '../../lib/i18n/core';
import type { Currency, HostedProfile } from '../api/client';
import { workableOrigins } from '../data/incomeAffordances';
import { useOpenEntriesFor } from '../data/incomeQueries';
import { allocateLumpSum, orderForSettle, type LumpSumAllocation, type OrderedCandidate } from '../data/lumpSumAllocation';
import { useProjectDirectory } from '../data/queries';
import { formatDay } from '../format/dates';
import { SettleEntryRow, toSettleRow, type SettleRow } from './SettleEntryRow';

/**
 * MUT-2786: on a Malafat firm whose money MTB3A owns, Add income shows what the client owes and what this amount pays,
 * oldest first. Untouched, an amount that fits what is due covers it in order; more than that covers nothing until the
 * person picks, so a retainer paid ahead stays loose money. The rows are Record payment's.
 */
export interface IncomePaysState {
  ordered: OrderedCandidate<SettleRow>[];
  selectedIds: ReadonlySet<string>;
  allocation: LumpSumAllocation;
  toggle: (id: string, on: boolean) => void;
}

const NONE = [] as const;

export function useIncomePays(profile: HostedProfile, input: { on: boolean; customerId: string; currency: Currency; amountMinor: number; today: string }): IncomePaysState {
  const { on, customerId, currency, amountMinor, today } = input;
  const open = useOpenEntriesFor(profile.id, customerId, currency, on ? workableOrigins(profile) : NONE);
  // The choice belongs to one client and currency: another one starts it over.
  const scope = `${customerId}:${currency}`;
  const [picked, setPicked] = useState<{ scope: string; ids: ReadonlySet<string> } | null>(null);
  const ordered = on && customerId ? orderForSettle((open.data?.items ?? []).map(toSettleRow), today) : [];
  const due = ordered.filter((o) => !o.future).map((o) => o.entry);
  const fits = amountMinor > 0 && amountMinor <= due.reduce((sum, r) => sum + r.outstandingMinor, 0);
  const byDefault = fits ? allocateLumpSum(amountMinor, due).allocations.map((a) => a.receivableId) : [];
  const selectedIds = picked?.scope === scope ? picked.ids : new Set(byDefault);
  const selected = ordered.filter((o) => selectedIds.has(o.entry.id));
  const allocation = allocateLumpSum(
    amountMinor,
    selected.map((o) => o.entry),
    { futureIds: new Set(selected.filter((o) => o.future).map((o) => o.entry.id)) },
  );
  const toggle = (id: string, checked: boolean) => {
    const ids = new Set(selectedIds);
    if (checked) ids.add(id);
    else ids.delete(id);
    setPicked({ scope, ids });
  };
  return { ordered, selectedIds: new Set(selected.map((o) => o.entry.id)), allocation, toggle };
}

export function IncomePays({ profile, pays, currency, error }: { profile: HostedProfile; pays: IncomePaysState; currency: Currency; error: string | null }) {
  const t = useT();
  const { language } = useLanguage();
  const projects = useProjectDirectory(profile.id, undefined, 'all');
  if (pays.ordered.length === 0) return null;
  const titleOf = ({ receivable: r }: SettleRow) => r.title ?? (r.projectId ? projects.data?.get(r.projectId)?.name : undefined) ?? t('hosted.settleClient.untitled', { date: formatDay(r.dueDate, language) });
  return (
    <fieldset className="hp-settle-rows" data-testid="income-pays">
      <legend className="form-label">{t('hosted.settleClient.legend')}</legend>
      <ul className="hp-settle-list">
        {pays.ordered.map(({ entry, future }) => (
          <SettleEntryRow key={entry.id} row={entry} title={titleOf(entry)} currency={currency} future={future} selected={pays.selectedIds.has(entry.id)} allocation={pays.allocation} onToggle={pays.toggle} />
        ))}
      </ul>
      {error && (
        <p className="form-error" role="alert">
          {error}
        </p>
      )}
    </fieldset>
  );
}
