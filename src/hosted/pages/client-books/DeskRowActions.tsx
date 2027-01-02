import { useEffect, useState } from 'react';
import { Link } from '@tanstack/react-router';
import '../../components/officeBook.css';
import { Button } from '../../../components/ui/Button';
import { useLanguage } from '../../../lib/i18n/core';
import { trackPortal } from '../../analytics/portalAnalytics';
import { api, type AccountantClientWithStats, type ClientRowWithPlan } from '../../api/client';
import { InPlaceConfirm } from '../../components/InPlaceConfirm';
import { ProblemText } from '../../components/PeriodDownloads';
import { useRemoveClientBook } from '../../data/clientBooksQueries';
import { downloadProblem, notePressed, submitDownload, takeRefusedDownload, type DownloadProblem } from '../../data/periodDownload';
import { usePaymentsClosed } from '../../data/usePaymentsClosed';
import { addMonths, monthOfDate, periodLabel } from './clientBooksRules';
import { nextActionOf, setupActionOf, type DeskRow, type SetupAction } from './deskRules';
import { useTakesCard } from './useTakesCard';
import { useShownName } from '../../data/businessName';

export interface DeskRowActionsProps {
  row: DeskRow;
  /** MUT-2543 (the sidebar is on): the client's open setup beside the month's report. Off: one action a row, as before. */
  all: boolean;
  onOpen: (row: DeskRow, pane?: 'card') => void;
  /** Absent without the accountant role, whose plan it is. */
  onSubscribe: (() => void) | undefined;
  /** MUT-1850: the office may ask this desk's clients for documents. */
  canAsk?: boolean;
}

/** A book past the free ones. ADR-811: nothing to press while nobody can pay; the row still says what it needs. */
function SubscribeToRead({ name, onSubscribe }: { name: string; onSubscribe: DeskRowActionsProps['onSubscribe'] }) {
  const { t } = useLanguage();
  const closed = usePaymentsClosed();
  if (closed || !onSubscribe) return null;
  return (
    <Button variant="ghost" size="sm" onClick={onSubscribe} aria-label={t('hosted.clientBooks.subscribeAria', { profile: name })}>
      {t('hosted.accountantPlan.subscribe')}
    </Button>
  );
}

/** What a desk row can do, the same in the table and in the narrow list. */
export function DeskRowActions({ row, all, onOpen, onSubscribe, canAsk = false }: DeskRowActionsProps) {
  const bizName = useShownName();
  const takesCard = useTakesCard();
  if (row.state === 'ended' && row.client) return <RemoveEnded client={row.client} />;
  const locked = (row.client as ClientRowWithPlan | null)?.needsPlan === true;
  const action = all ? setupActionOf(row, takesCard) : locked ? null : nextActionOf(row, takesCard);
  const setup = action && row.customer ? <SetupButton row={row} action={action} onOpen={onOpen} /> : null;
  const rest =
    locked && row.client ? (
      <SubscribeToRead name={bizName(row)} onSubscribe={onSubscribe} />
    ) : row.client ? (
      <LastMonthReport client={row.client} />
    ) : null;
  const ask = canAsk && !locked && row.client?.canWrite ? <AskButton row={row} profileId={row.client.profileId} /> : null;
  const shown = (all ? [setup, rest, ask] : [setup ?? rest, ask]).filter((action) => action !== null);
  return shown.length > 1 ? (
    <span className="hp-row-actions hp-desk-actions">
      {setup}
      {all || !setup ? rest : null}
      {ask}
    </span>
  ) : (
    (shown[0] ?? null)
  );
}

/** MUT-1850: from the desk, the ask drawer opens on the client's page. */
function AskButton({ row, profileId }: { row: DeskRow; profileId: string }) {
  const bizName = useShownName();
  const { t } = useLanguage();
  return (
    <Link to="/client-books/$profileId" params={{ profileId }} search={{ view: 'documents', docRequest: 'new' } as never} className="btn btn-ghost btn-sm hp-desk-row-action" aria-label={t('hosted.docRequests.askAria', { profile: bizName(row) })}>
      {t('hosted.docRequests.ask')}
    </Link>
  );
}

function SetupButton({ row, action, onOpen }: { row: DeskRow; action: SetupAction; onOpen: DeskRowActionsProps['onOpen'] }) {
  const bizName = useShownName();
  const { t } = useLanguage();
  const label = t(action === 'trialLength' ? 'hosted.desk.trial.change' : `hosted.desk.next.${action}`);
  return (
    <Button variant="ghost" size="sm" className="hp-desk-row-action" onClick={() => onOpen(row, action === 'takeCard' ? 'card' : undefined)} aria-label={t('hosted.desk.nextAria', { action: label, profile: bizName(row) })}>
      {label}
    </Button>
  );
}

/** MUT-2543: the client's invoices the Tax Authority holds; the book shows them first. */
export function HeldInvoices({ row, held }: { row: DeskRow; held: ReadonlyMap<string, number> }) {
  const { t } = useLanguage();
  const count = row.client && row.state !== 'ended' ? (held.get(row.client.profileId) ?? 0) : 0;
  if (!row.client || count === 0) return null;
  return (
    <div>
      <Link to="/client-books/$profileId" params={{ profileId: row.client.profileId }} className="hp-desk-cant" data-testid="desk-held-invoices">
        {t('hosted.clientBooks.holds.title')}: <bdi>{count}</bdi>
      </Link>
    </div>
  );
}

/** AW4: Remove on an ended row, confirmed in place (DESIGN.md › Destructive confirm). */
function RemoveEnded({ client }: { client: AccountantClientWithStats }) {
  const bizName = useShownName();
  const { t } = useLanguage();
  const remove = useRemoveClientBook();
  const [asking, setAsking] = useState(false);
  if (asking) {
    return (
      <InPlaceConfirm
        appearance="row"
        message={t('hosted.clientBooks.removeConfirm', { profile: bizName(client) })}
        cancelLabel={t('hosted.clientBooks.removeNo')}
        confirmLabel={t('hosted.clientBooks.removeYes')}
        busy={remove.isPending}
        onCancel={() => setAsking(false)}
        onConfirm={() => remove.mutate(client.profileId)}
      >
        {remove.isError && (
          <p className="hp-field-error" role="alert">
            {t('hosted.clientBooks.removeFailed')}
          </p>
        )}
      </InPlaceConfirm>
    );
  }
  return (
    <Button variant="ghost" size="sm" aria-label={t('hosted.clientBooks.removeAria', { profile: bizName(client) })} onClick={() => setAsking(true)}>
      {t('hosted.clientBooks.remove')}
    </Button>
  );
}

/** Basel 13244: the row's "Download {last month}" is last month's Excel report only, straight to the stream. */
function LastMonthReport({ client }: { client: AccountantClientWithStats }) {
  const bizName = useShownName();
  const { t, language } = useLanguage();
  const [month] = useState(() => addMonths(monthOfDate(new Date()), -1));
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<DownloadProblem | null>(null);
  const slot = `row:${client.profileId}`;
  // MUT-578: a post the stream refused comes back here with #download-error=…; the pressed client's row says so.
  useEffect(() => {
    const refused = takeRefusedDownload([slot]);
    if (refused) setProblem(refused.problem);
  }, [slot]);
  const label = periodLabel(month, month, language).replace(/\s*\d{4}$/, '');
  async function download() {
    setBusy(true);
    setProblem(null);
    try {
      const ticket = await api.periodDownloadTicket(client.profileId, { type: 'report', from: month, to: month, lang: language });
      notePressed(slot);
      submitDownload(ticket.ticket);
      void trackPortal('period_downloaded', { place: 'client_books', file: 'report', months: 1 });
    } catch (error) {
      setProblem(downloadProblem(error));
    } finally {
      setBusy(false);
    }
  }
  return (
    <span className="hp-row-download">
      <Button variant="ghost" size="sm" onClick={() => void download()} disabled={busy} aria-label={t('hosted.clientBooks.download.monthAria', { month: label, profile: bizName(client) })}>
        {t('hosted.clientBooks.download.month', { month: label })}
      </Button>
      {problem && (
        <span className="hp-field-error" role="alert">
          <ProblemText problem={problem} />
        </span>
      )}
    </span>
  );
}
