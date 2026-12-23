import { useEffect, useId, useState } from 'react';
import { Button } from '../../../components/ui/Button';
import { DateField } from '../../../components/ui/DateField';
import { useLanguage } from '../../../lib/i18n/core';
import { ApiError } from '../../api/client';
import { trackLedger } from '../../analytics/portalAnalytics';
import { Drawer } from '../../components/Drawer';
import { useToast } from '../../components/Toast';
import { useAttemptKey } from '../../data/attemptKey';
import { useLedgerAccounts, usePostEntry } from '../../data/ledgerQueries';
import { DecimalAmount, isZeroDecimal } from '../../format/DecimalAmount';
import { AccountPicker } from './AccountPicker';
import { useLedger } from './ledgerContext';
import { ledgerErrorText } from './ledgerErrors';
import { blankDraft, blankLine, entryOfDraft, keepDraft, keptDraft, lineRefusal, totalsOfDraft, type Draft, type DraftLine } from './ledgerRules';

/** An entry written by hand. Closing keeps what was typed, per client, for the session (ux-refined.md §2). */
export function ManualEntryDrawer({ defaultDate, onClose, onPosted }: { defaultDate: string; onClose: () => void; onPosted: (id: string) => void }) {
  const { t, language } = useLanguage();
  const { door, currency, setSearch } = useLedger();
  const showToast = useToast();
  const ids = useId();
  const accounts = useLedgerAccounts(door).data?.items ?? [];
  const [draft, setDraft] = useState<Draft>(() => keptDraft(door.profileId) ?? blankDraft(defaultDate));
  const [problem, setProblem] = useState<{ at: 'date' | 'form'; text: string } | null>(null);
  const attempt = useAttemptKey();
  const post = usePostEntry(door);
  useEffect(() => keepDraft(door.profileId, draft), [door.profileId, draft]);

  const change = (patch: Partial<Draft>) => {
    setProblem(null);
    setDraft((d) => ({ ...d, ...patch }));
  };
  const changeLine = (key: string, patch: Partial<DraftLine>) => change({ lines: draft.lines.map((l) => (l.key === key ? { ...l, ...patch } : l)) });
  const totals = totalsOfDraft(draft, currency);
  const entry = entryOfDraft(draft, accounts, currency);

  const submit = () => {
    if (!entry || post.isPending) return;
    post.mutate(
      { entry, key: attempt.keyFor(entry) },
      {
        onSuccess: (made) => {
          attempt.succeeded();
          keepDraft(door.profileId, null);
          trackLedger('ledger_manual_entry_posted', { lines: made.lines.length });
          onPosted(made.id);
          showToast(t('hosted.ledgerBooks.posted', { n: String(made.number) }), { tone: 'info', action: { label: t('hosted.ledgerBooks.open'), onAction: () => setSearch({ gl: made.id, account: undefined }, 'push') } });
        },
        onError: (error) => {
          const reason = error instanceof ApiError ? (error.details as { reason?: string } | null)?.reason : undefined;
          const dated = error instanceof ApiError && (error.code === 'PERIOD_CLOSED' || reason === 'BEFORE_BOOKS');
          setProblem({ at: dated ? 'date' : 'form', text: ledgerErrorText(error, t, language) });
        },
      },
    );
  };

  return (
    <Drawer
      title={t('hosted.ledgerBooks.newEntry')}
      size="document"
      onClose={onClose}
      closeLabel={t('common.close')}
      footer={
        <div className="hp-gl-post">
          <dl className="hp-gl-draft-totals">
            <dt>{t('hosted.ledgerBooks.debit')}</dt>
            <dd>
              <DecimalAmount value={totals.debit} currency={currency} />
            </dd>
            <dt>{t('hosted.ledgerBooks.credit')}</dt>
            <dd>
              <DecimalAmount value={totals.credit} currency={currency} />
            </dd>
            <dt id={`${ids}-difference`}>{t('hosted.ledgerBooks.difference')}</dt>
            <dd aria-live="polite" className={isZeroDecimal(totals.difference) ? undefined : 'hp-gl-off'} data-testid="ledger-difference">
              <DecimalAmount value={totals.difference} currency={currency} />
            </dd>
          </dl>
          <Button onClick={submit} disabled={!entry} isLoading={post.isPending} aria-describedby={`${ids}-difference`} data-testid="ledger-post">
            {t('hosted.ledgerBooks.post')}
          </Button>
        </div>
      }
    >
      {problem?.at === 'form' && (
        <p className="hp-banner hp-banner-error" role="alert">
          {problem.text}
        </p>
      )}
      <div className="hp-gl-entry-head">
        <div className="hp-field">
          <label htmlFor={`${ids}-date`}>{t('hosted.ledgerBooks.date')}</label>
          <DateField id={`${ids}-date`} value={draft.entryDate} onValueChange={(entryDate) => change({ entryDate })} aria-invalid={problem?.at === 'date'} aria-describedby={problem?.at === 'date' ? `${ids}-date-error` : undefined} />
          {problem?.at === 'date' && (
            <p id={`${ids}-date-error`} className="hp-field-error" role="alert">
              {problem.text}
            </p>
          )}
        </div>
        <div className="hp-field">
          <label htmlFor={`${ids}-memo`}>{t('hosted.ledgerBooks.memo')}</label>
          <input id={`${ids}-memo`} className="input" dir="auto" maxLength={500} value={draft.memo} onChange={(e) => change({ memo: e.target.value })} />
        </div>
      </div>
      <table className="hp-gl-lines">
        <thead>
          <tr>
            <th scope="col">{t('hosted.ledgerBooks.account')}</th>
            <th scope="col">{t('hosted.ledgerBooks.debit')}</th>
            <th scope="col">{t('hosted.ledgerBooks.credit')}</th>
          </tr>
        </thead>
        <tbody>
          {draft.lines.map((line, i) => {
            const refusal = lineRefusal(accounts, line.accountId);
            const errorId = `${ids}-${line.key}-error`;
            const named = (what: string) => t('hosted.ledgerBooks.ofLine', { what: t(`hosted.ledgerBooks.${what}`), n: String(i + 1) });
            return (
              <tr key={line.key}>
                <td>
                  <AccountPicker manual accounts={accounts} value={line.accountId} onPick={(accountId) => changeLine(line.key, { accountId })} ariaLabel={named('account')} invalid={refusal !== null} describedBy={refusal ? errorId : undefined} />
                  {refusal && (
                    <p id={errorId} className="hp-field-error" role="alert">
                      {t('hosted.ledgerBooks.errors.control')}
                    </p>
                  )}
                </td>
                {(['debit', 'credit'] as const).map((side) => (
                  <td key={side}>
                    <input
                      className="input hp-gl-amount"
                      inputMode="decimal"
                      aria-label={named(side)}
                      value={line[side]}
                      // A line has one side: writing one clears the other.
                      onChange={(e) => changeLine(line.key, side === 'debit' ? { debit: e.target.value, credit: '' } : { credit: e.target.value, debit: '' })}
                    />
                  </td>
                ))}
              </tr>
            );
          })}
        </tbody>
      </table>
      <Button variant="ghost" size="sm" onClick={() => change({ lines: [...draft.lines, blankLine()] })} data-testid="ledger-add-line">
        {t('hosted.ledgerBooks.addLine')}
      </Button>
    </Drawer>
  );
}
