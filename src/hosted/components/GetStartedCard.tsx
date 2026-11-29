import { useState } from 'react';
import { Link } from '@tanstack/react-router';
import { useQuery } from '@tanstack/react-query';
import { useT } from '../../lib/i18n/core';
import { CloseIcon } from '../../components/icons/generated';
import { api, type HostedProfile } from '../api/client';
import { getStartedDue, getStartedItems, readDismissed, writeDismissed } from '../data/getStartedRules';
import { profileKey } from '../session/me';

/**
 * MUT-788: Home's Get started card for a new business. Two items, each ticked when the profile has one (a client, an
 * expense). It stays for 14 days after the business was created, until both are done, or until closed here.
 */
export function GetStartedCard({ profile }: { profile: HostedProfile }) {
  const t = useT();
  const [closed, setClosed] = useState(() => readDismissed(profile.id));
  const clients = useQuery({
    queryKey: profileKey(profile.id, 'getStarted', 'clients'),
    queryFn: () => api.customers(profile.id, { limit: 1 }).then((page) => page.items.length),
    enabled: profile.type === 'BUSINESS',
    staleTime: 0,
  });
  const expenses = useQuery({
    queryKey: profileKey(profile.id, 'getStarted', 'expenses'),
    queryFn: () => api.expenses(profile.id, { limit: 1 }).then((page) => page.items.length),
    enabled: profile.type === 'BUSINESS',
    staleTime: 0,
  });
  if (closed || clients.isPending || expenses.isPending) return null;
  const facts = {
    business: profile.type === 'BUSINESS' && profile.owned,
    createdAt: profile.createdAt,
    clientCount: clients.data ?? 0,
    expenseCount: expenses.data ?? 0,
  };
  if (!getStartedDue(facts, new Date(), false)) return null;
  const items = getStartedItems(facts);

  function close() {
    writeDismissed(profile.id);
    setClosed(true);
  }

  return (
    <section className="hp-card hp-getstarted" aria-labelledby="getstarted-title">
      <header className="hp-getstarted-head">
        <h2 id="getstarted-title">{t('hosted.getStarted.title')}</h2>
        <button type="button" className="hp-icon-button press" aria-label={t('hosted.getStarted.close')} onClick={close}>
          <CloseIcon size={16} />
        </button>
      </header>
      <ul className="hp-getstarted-items">
        <li className="hp-getstarted-item" data-done={String(items.client)}>
          <span>{t('hosted.getStarted.client')}</span>
          {items.client ? (
            <span className="hp-getstarted-done">{t('hosted.getStarted.done')}</span>
          ) : (
            <Link to="/p/$profileId/clients" params={{ profileId: profile.id }} search={{ newClient: true }} className="btn btn-secondary btn-sm" aria-label={t('hosted.getStarted.client')}>
              {t('hosted.getStarted.add')}
            </Link>
          )}
        </li>
        <li className="hp-getstarted-item" data-done={String(items.expense)}>
          <span>{t('hosted.getStarted.expense')}</span>
          {items.expense ? (
            <span className="hp-getstarted-done">{t('hosted.getStarted.done')}</span>
          ) : (
            <Link to="/p/$profileId/expenses" params={{ profileId: profile.id }} search={{ newExpense: true }} className="btn btn-secondary btn-sm" aria-label={t('hosted.getStarted.expense')}>
              {t('hosted.getStarted.add')}
            </Link>
          )}
        </li>
      </ul>
    </section>
  );
}
