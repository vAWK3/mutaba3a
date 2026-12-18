import { useId, useRef, useState } from 'react';
import { useNavigate } from '@tanstack/react-router';
import { Badge } from '../../../../components/ui/Badge';
import { Button } from '../../../../components/ui/Button';
import { BankIcon, CardIcon, StatementIcon } from '../../../../components/icons/generated';
import { useLanguage } from '../../../../lib/i18n/core';
import { trackPortal } from '../../../analytics/portalAnalytics';
import type { HostedProfile, StatementScheduleItem } from '../../../api/client';
import { PlanLimitNotice } from '../../../components/PlanLimitNotice';
import { Drawer } from '../../../components/Drawer';
import { AccountName } from '../../../components/paymentAccounts/AccountName';
import { accountText, useKindWord } from '../../../components/paymentAccounts/accountNaming';
import { useToast } from '../../../components/Toast';
import { dayChoice, addWeight, isDueNow, statementLine, visibleAccounts, type StatementLine } from '../../../data/statementRows';
import { useSetStatementDay, type StatementSchedule } from '../../../data/statementScheduleQueries';
import { useStatementUpload } from '../../../data/useStatementUpload';
import { formatDayMonth } from '../../../format/dates';
import { StatementDay } from './StatementDay';

/** A statement is a PDF; the picker offers nothing else. */
const STATEMENT_ACCEPT = 'application/pdf,.pdf';

/**
 * MUT-2090 (epic MUT-2085, `ux.md` 4.2): the Add statement card. One row per live card or bank account in the server's order:
 * the next day, due, added, waiting to be confirmed or late. Add on a row picks the file in place and uploads it for that
 * account. With no account yet, or when the schedule can't be read, it is one Choose file with no dates. Three accounts show,
 * then Show all (a drawer with every account); a late account is never folded away. The client never marks a day as passed:
 * only the server's LATE does.
 */
export function StatementsAction({ profile, schedule, today }: { profile: HostedProfile; schedule: StatementSchedule; today: string }) {
  const { t } = useLanguage();
  const titleId = useId();
  const input = useRef<HTMLInputElement>(null);
  const target = useRef<string | undefined>(undefined);
  const [all, setAll] = useState(false);
  const { onFiles, uploading, planLimit, byHand, continueWithGift, acceptingGift } = useStatementUpload(profile.id);
  const accounts = schedule.status === 'ok' ? schedule.accounts : [];
  const rows = visibleAccounts(accounts);

  const choose = (accountId: string | undefined, due: boolean) => {
    target.current = accountId;
    void trackPortal('home_add_action', { action: 'statement', due });
    input.current?.click();
  };
  const take = (el: HTMLInputElement) => {
    const files = Array.from(el.files ?? []);
    el.value = '';
    if (files.length > 0) void onFiles(files, { accountId: target.current });
  };

  return (
    <div className="hp-home-action" role="group" aria-labelledby={titleId} data-testid="home-add-statement">
      <header className="hp-home-action-head">
        <StatementIcon size={20} className="hp-home-action-icon" />
        <h3 id={titleId} className="hp-home-action-title">
          {t('hosted.statements.add')}
        </h3>
        {accounts.length > 3 && (
          <button type="button" className="hp-link-button hp-home-action-more" onClick={() => setAll(true)} aria-label={`${t('hosted.home.showAll')}, ${t('hosted.statements.add')}`}>
            {t('hosted.home.showAll')}
          </button>
        )}
      </header>
      <p className="hp-home-action-why">{t('hosted.home.statements.why')}</p>
      {planLimit && <PlanLimitNotice limit={planLimit} onByHand={byHand} onContinue={continueWithGift} continuing={acceptingGift} />}
      <input ref={input} type="file" accept={STATEMENT_ACCEPT} hidden data-testid="home-statement-input" onChange={(e) => take(e.target)} />
      {accounts.length === 0 ? (
        <Button variant="tonal" size="sm" disabled={uploading} onClick={() => choose(undefined, false)}>
          {t(uploading ? 'hosted.receipts.uploading' : 'hosted.home.add.choose')}
        </Button>
      ) : (
        <>
          <StatementRows profile={profile} accounts={rows.shown} today={today} uploading={uploading} onAdd={choose} />
          {all && (
            <Drawer title={t('hosted.statements.add')} onClose={() => setAll(false)} closeLabel={t('common.close')}>
              <StatementRows profile={profile} accounts={accounts} today={today} uploading={uploading} onAdd={(id, due) => (setAll(false), choose(id, due))} />
            </Drawer>
          )}
        </>
      )}
    </div>
  );
}

function StatementRows({ profile, accounts, today, uploading, onAdd }: { profile: HostedProfile; accounts: readonly StatementScheduleItem[]; today: string; uploading: boolean; onAdd: (accountId: string, due: boolean) => void }) {
  const [open, setOpen] = useState<string | null>(null);
  return (
    <ul className="hp-stmt-list">
      {accounts.map((account) => (
        <StatementRow key={account.paymentAccountId} profile={profile} account={account} today={today} uploading={uploading} open={open === account.paymentAccountId} setOpen={(on) => setOpen(on ? account.paymentAccountId : null)} onAdd={onAdd} />
      ))}
    </ul>
  );
}

const LINE_KEY: Record<StatementLine, string> = {
  late: 'hosted.home.statements.due',
  due: 'hosted.home.statements.due',
  dueToday: 'hosted.home.statements.dueToday',
  next: 'hosted.home.statements.next',
  toReview: 'hosted.home.statements.toReview',
  added: 'hosted.home.statements.added',
};

function StatementRow({
  profile,
  account,
  today,
  uploading,
  open,
  setOpen,
  onAdd,
}: {
  profile: HostedProfile;
  account: StatementScheduleItem;
  today: string;
  uploading: boolean;
  open: boolean;
  setOpen: (open: boolean) => void;
  onAdd: (accountId: string, due: boolean) => void;
}) {
  const { t, language } = useLanguage();
  const navigate = useNavigate();
  const showToast = useToast();
  const kindWord = useKindWord()(account.kind);
  const setDay = useSetStatementDay(profile.id);
  const opener = useRef<HTMLButtonElement>(null);
  const panelId = useId();

  const line = statementLine(account, today);
  const weight = addWeight(line);
  const text = t(LINE_KEY[line], { d: formatDayMonth(account.dueOn, language), a: formatDayMonth(account.lastAddedOn, language) });
  const name = accountText(account, kindWord);
  const label = line === 'late' ? t('hosted.home.statements.rowLate', { account: name, line: text }) : t('hosted.home.statements.row', { account: name, line: text });
  const Icon = account.kind === 'CARD' ? CardIcon : BankIcon;

  const press = () => {
    if (line === 'toReview' && account.readId) void navigate({ to: `/p/${profile.id}/expenses/statements/${account.readId}` } as never);
    else setOpen(!open);
  };
  const pick = (day: number | null) => {
    setDay.mutate(
      { accountId: account.paymentAccountId, day },
      {
        onSuccess: () => {
          void trackPortal('statement_day_set', { source_before: account.source.toLowerCase(), to: dayChoice(day) });
          setOpen(false);
          opener.current?.focus();
        },
        onError: () => showToast(t('hosted.home.statements.dayFailed')),
      },
    );
  };

  return (
    <li className="hp-stmt" data-state={account.state} data-testid="home-statement-row">
      <div className="hp-stmt-row">
        <button ref={opener} type="button" className="hp-stmt-open" aria-label={label} aria-expanded={line === 'toReview' ? undefined : open} aria-controls={open ? panelId : undefined} onClick={press}>
          <Icon size={20} className="hp-stmt-icon" />
          <span className="hp-stmt-text">
            <AccountName account={account} />
            <span className="hp-stmt-sub" aria-hidden="true">
              {line === 'late' && (
                <Badge variant="overdue" size="sm">
                  {t('hosted.home.statements.late')}
                </Badge>
              )}
              <span>{text}</span>
            </span>
          </span>
        </button>
        {weight && (
          <Button variant={weight} size="sm" className="hp-stmt-add" disabled={uploading} aria-label={t('hosted.home.statements.addFor', { account: name })} onClick={() => onAdd(account.paymentAccountId, isDueNow(line))}>
            {t('hosted.home.statements.add')}
          </Button>
        )}
      </div>
      {open && (
        <div id={panelId}>
          <StatementDay
            chosen={account.source === 'CHOSEN' ? account.expectedDay : null}
            auto={account.source === 'CHOSEN' ? undefined : account.expectedDay}
            pending={setDay.isPending}
            onPick={pick}
            onClose={() => {
              setOpen(false);
              opener.current?.focus();
            }}
          />
        </div>
      )}
    </li>
  );
}
