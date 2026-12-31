import { useEffect, useMemo, useState } from 'react';
import { Link } from '@tanstack/react-router';
import { Button } from '../../../components/ui/Button';
import { useLanguage } from '../../../lib/i18n/core';
import { trackPortal } from '../../analytics/portalAnalytics';
import type { Currency, HostedProfile, PaymentAccount, PaymentAccountKind } from '../../api/client';
import { useEntityExpenses } from '../../data/expenseQueries';
import { useAllPaymentAccounts } from '../../data/paymentAccountQueries';
import { monthTotals } from '../../data/entityHomes';
import { DecimalAmount } from '../../format/DecimalAmount';
import { formatDay, todayInZone } from '../../format/dates';
import { profilePagePath } from '../../shell/youRoutes';
import { QueryView, Skeleton } from '../QueryView';
import { RowButton, RowGroup, RowNavLink, RowNote } from '../YouRows';
import { useToast } from '../Toast';
import { useUpdatePaymentAccount } from '../../data/paymentAccountQueries';
import { useUpdateProfile } from '../../data/profileQueries';
import { answerOf, bankLabel, hasFullDetails, isPrinted, showsBankDetails } from '../../data/transferRules';
import { AccountName } from './AccountName';
import { useKindWord } from './accountNaming';
import { AccountPane } from './PaymentAccountLine';

/**
 * MUT-2252 (pick A, entity-home rule): Payment accounts in the profile's settings. The list of cards and bank accounts with
 * Add; a row opens the account's page (`?account=`): this month's spending in it, its expenses, Edit and Remove. Removing
 * archives it: its expenses, payments and statements keep naming it, and it stays listed under Removed.
 */
export function PaymentAccountsSection({ profile, work, accountId }: { profile: HostedProfile; work: HostedProfile; accountId?: string }) {
  const accounts = useAllPaymentAccounts(profile.id);
  return (
    <QueryView queries={[accounts]} data={accounts.data} loading={<Skeleton />}>
      {(list) => {
        const open = accountId ? list.find((a) => a.id === accountId) : undefined;
        return open ? <AccountPage profile={profile} work={work} account={open} /> : <AccountList profile={profile} work={work} accounts={list} />;
      }}
    </QueryView>
  );
}

const sectionPath = (work: HostedProfile, profile: HostedProfile) => profilePagePath(work.id, profile.id, 'accounts');

function AccountList({ profile, work, accounts }: { profile: HostedProfile; work: HostedProfile; accounts: PaymentAccount[] }) {
  const { t } = useLanguage();
  const kindWord = useKindWord();
  const [adding, setAdding] = useState<PaymentAccountKind | null>(null);
  const [showRemoved, setShowRemoved] = useState(false);
  const live = accounts.filter((a) => !a.archived);
  const removed = accounts.filter((a) => a.archived);
  // MUT-2809: the mark shows while the invoicing setup's switch is on.
  const prints = (a: PaymentAccount) => isPrinted(a) && showsBankDetails(answerOf(profile), true);
  const row = (a: PaymentAccount) => (
    <RowNavLink
      key={a.id}
      label={<AccountName account={a} />}
      sub={[kindWord(a.kind), a.isDefault ? t('hosted.paymentAccounts.default') : null, prints(a) ? t('hosted.businessDetails.printsMark') : null].filter(Boolean).join(' · ')}
      to={sectionPath(work, profile)}
      search={{ account: a.id }}
    />
  );
  return (
    <div className="hp-accounts-section" data-testid="payment-accounts-section">
      {/* MUT-2252: rows open the account page */}
      {adding ? (
        <AccountPane profileId={profile.id} kind={adding} account={null} first={live.length === 0} onDone={() => setAdding(null)} onCancel={() => setAdding(null)} />
      ) : (
        <div className="hp-accounts-add">
          <Button type="button" size="sm" variant="secondary" onClick={() => setAdding('CARD')}>
            {t('hosted.paymentAccounts.addCard')}
          </Button>
          <Button type="button" size="sm" variant="secondary" onClick={() => setAdding('BANK')}>
            {t('hosted.paymentAccounts.addBank')}
          </Button>
        </div>
      )}
      {live.length > 0 && <RowGroup>{live.map(row)}</RowGroup>}
      {removed.length > 0 &&
        (showRemoved ? (
          <RowGroup label={t('hosted.paymentAccounts.removed', { n: String(removed.length) })}>{removed.map(row)}</RowGroup>
        ) : (
          <RowButton label={t('hosted.paymentAccounts.removed', { n: String(removed.length) })} onClick={() => setShowRemoved(true)} />
        ))}
    </div>
  );
}

function AccountPage({ profile, work, account }: { profile: HostedProfile; work: HostedProfile; account: PaymentAccount }) {
  const { t, language } = useLanguage();
  const [editing, setEditing] = useState(false);
  const expenses = useEntityExpenses(profile.id, { paymentAccountId: account.id });
  const toast = useToast();
  const update = useUpdatePaymentAccount(profile.id);
  const answer = useUpdateProfile(profile.id);
  const printedHere = isPrinted(account) && showsBankDetails(answerOf(profile), true);
  // MUT-2809: Undo brings the account back and, for the printed one, its print mark and the switch. Archiving cleared the
  // full details, so they are sent again from what this page was showing (never kept past the toast).
  const removed = (archived: PaymentAccount) => {
    const details = hasFullDetails(account) ? { onDocuments: true, bankName: account.bankName ?? null, branchCode: account.branchCode ?? null, accountNumber: account.accountNumber ?? null, holderName: account.holderName ?? null, iban: account.iban ?? null } : {};
    const wasOn = printedHere;
    toast(t('hosted.paymentAccounts.removedOne'), {
      tone: 'info',
      action: {
        label: t('hosted.moneyPages.undo'),
        onAction: () =>
          void update
            .mutateAsync({ accountId: account.id, version: archived.version, body: { archived: false, ...(isPrinted(account) ? details : {}) } })
            // The server turned the answer off without moving the profile's version.
            .then(() => (wasOn ? answer.mutateAsync({ body: { customersPayByTransfer: true }, version: profile.version }) : undefined))
            .catch(() => toast(t('hosted.businessDetails.saveFailed'))),
      },
    });
  };
  const today = todayInZone(profile.timezone);
  const totals = useMemo(() => monthTotals(expenses.data ?? [], today), [expenses.data, today]);
  useEffect(() => {
    void trackPortal('entity_home_opened', { entity: 'payment_account', kind: account.kind.toLowerCase() });
  }, [account.kind]);
  return (
    <div className="hp-account-page" data-testid="payment-account-page">
      <Link className="hp-link-button" to={sectionPath(work, profile)}>
        ‹ {t('hosted.profilePage.sections.accounts')}
      </Link>
      <h3 className="hp-account-page-title">
        <AccountName account={account} />
      </h3>
      {printedHere && !account.archived && (
        <p className="hp-account-printed">
          <bdi>{bankLabel(account, language)}</bdi>
          {hasFullDetails(account) && (
            <>
              {' '}
              <bdi dir="ltr">{[account.branchCode, account.accountNumber].filter(Boolean).join(' · ')}</bdi>
              {account.holderName && <> · <bdi>{account.holderName}</bdi></>}
            </>
          )}
          <small className="hp-transfer-mark">{t('hosted.businessDetails.printsMark')}</small>
        </p>
      )}
      {editing ? (
        <AccountPane
          profileId={profile.id}
          kind={account.kind}
          account={account}
          first={false}
          onDone={(saved) => {
            setEditing(false);
            if (saved?.archived) removed(saved);
          }}
          onCancel={() => setEditing(false)}
        />
      ) : (
        !account.archived && (
          <button type="button" className="hp-link-button" onClick={() => setEditing(true)}>
            {t('hosted.paymentAccounts.edit')}
          </button>
        )
      )}
      {account.archived && <RowNote label={t('hosted.paymentAccounts.removedOne')} />}
      <div className="hp-strip" role="group" aria-label={t('hosted.paymentAccounts.thisMonth')}>
        {totals.length === 0 ? (
          <div className="hp-stat">
            <span className="hp-stat-label">{t('hosted.paymentAccounts.thisMonth')}</span>
            <span className="hp-stat-value">—</span>
          </div>
        ) : (
          totals.map((m) => (
            <div className="hp-stat" key={m.currency}>
              <span className="hp-stat-label">{t('hosted.paymentAccounts.thisMonth')}</span>
              <span className="hp-stat-value">
                <DecimalAmount value={m.total} currency={m.currency} />
              </span>
            </div>
          ))
        )}
      </div>
      <QueryView queries={[expenses]} data={expenses.data} loading={<Skeleton />}>
        {(items) =>
          items.length === 0 ? (
            <p className="hp-muted">{t('hosted.paymentAccounts.noActivity')}</p>
          ) : (
            <ul className="hp-matter-entries" data-testid="payment-account-activity">
              {items.map((e) => (
                <li key={e.id}>
                  <span>
                    <span dir="auto">{e.vendor ?? e.title ?? '—'}</span>
                    <span className="hp-muted"> · {formatDay(e.occurredOn, language)}</span>
                  </span>
                  <DecimalAmount value={e.amount} currency={e.currency as Currency} />
                </li>
              ))}
            </ul>
          )
        }
      </QueryView>
    </div>
  );
}
