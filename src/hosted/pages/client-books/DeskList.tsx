import { Link } from '@tanstack/react-router';
import { Button } from '../../../components/ui/Button';
import { useLanguage } from '../../../lib/i18n/core';
import { monthCount, monthName, paidCount } from '../employees/employeeRules';
import type { AccountantClientWithStats } from '../../api/client';
import { ViaLinkBadge } from './DeskBadge';
import { TrialBadge } from './DeskTrial';
import { DeskPill, MatchHint } from './DeskCells';
import { useTp } from '../../../lib/i18n/plural';
import { useCountsLine } from './useCountsLine';
import { managerName } from './managerRules';
import { edgeOf, pillOf, type DeskRow } from './deskRules';
import type { ClientVat } from './vatPeriodRules';


/**
 * MUT-762 (desk v2): the desk on a phone, one line per client: the edge, the name, "N invoices · N receipts" under it
 * (with what can't claim in the danger colour) and the single most urgent word at the end. A row opens the client's
 * book; Contact opens that client's contact drawer.
 */
interface DeskListProps {
  rows: readonly DeskRow[];
  vatBy: ReadonlyMap<string, ClientVat> | null;
  now: Date;
  label: string;
  onContact: (row: DeskRow) => void;
  /** MUT-996: the month's payslip counts by client profile, where payroll is on and some client has an employee. */
  payslips?: { month: string; by: ReadonlyMap<string, { active: number; withPayslip: number; paid?: number }> } | null;
  /** MUT-1408: the matched value to show under a client's name while a search is on. */
  hints?: ReadonlyMap<string, string | null>;
  /** MUT-1774: an office's members, to name each client's manager; null outside a managed desk. */
  managers?: ReadonlyArray<{ userId: string; name: string }> | null;
}

export function DeskList({ rows, vatBy, now, label, onContact, payslips, hints, managers }: DeskListProps) {
  return (
    <ul className="hp-desk-list" aria-label={label}>
      {rows.map((row) => (
        <DeskListRow key={row.key} row={row} item={row.client ? vatBy?.get(row.client.profileId) : undefined} now={now} onContact={onContact} payslips={payslips ?? null} hint={hints?.get(row.key) ?? null} managers={managers ?? null} />
      ))}
    </ul>
  );
}

const needsPlan = (client: AccountantClientWithStats | null) => (client as { needsPlan?: boolean } | null)?.needsPlan === true;

function DeskListRow({ row, item, now, onContact, payslips, hint, managers }: { managers: DeskListProps['managers']; row: DeskRow; item: ClientVat | undefined; now: Date; onContact: (row: DeskRow) => void; payslips: DeskListProps['payslips']; hint: string | null }) {
  const { t, language } = useLanguage();
  const slips = payslips && row.client && row.state !== 'ended' ? monthCount(payslips.by.get(row.client.profileId)) : null;
  const edge = edgeOf(row, item, now);
  const pill = pillOf(item, now);
  const tp = useTp();
  const counts = useCountsLine(row.client);
  const overdueBills = row.state === 'ended' ? 0 : (row.client?.overdueBills ?? 0);
  const writtenOffInvoiced = row.state === 'ended' ? 0 : (row.client?.writtenOffInvoiced ?? 0);
  const cantClaim = row.client?.receiptsCantClaim ?? 0;
  const openable = row.client && row.state !== 'ended' && !needsPlan(row.client);
  return (
    <li className={['hp-desk-list-row', edge ? `hp-edge-${edge}` : '', row.state === 'ended' ? 'hp-row-ended' : ''].filter(Boolean).join(' ')}>
      <div className="hp-desk-list-main">
        {openable ? (
          <Link to="/client-books/$profileId" params={{ profileId: row.client!.profileId }} aria-label={t('hosted.clientBooks.open', { profile: row.name })}>
            <bdi dir="auto">{row.name}</bdi>
          </Link>
        ) : (
          <bdi dir="auto">{row.name}</bdi>
        )}
        <MatchHint value={hint} />
        {managers && row.client && (
          <div className="hp-muted hp-desk-list-sub">
            <bdi dir="auto" data-testid="desk-manager">{managerName(managers, row.client.managerUserId) ?? t('hosted.desk.manager.partners')}</bdi>
          </div>
        )}
        <ViaLinkBadge show={row.client?.viaPartnerLink} />
        {row.customer?.trial && row.state !== 'ended' && (
          <div className="hp-desk-list-sub">
            <TrialBadge trial={row.customer.trial} />
          </div>
        )}
        {counts && (
          <div className="hp-muted hp-desk-list-sub">
            {counts}
            {cantClaim > 0 && <span className="hp-desk-cant"> · {t('hosted.desk.cantClaim', { count: cantClaim })}</span>}
          </div>
        )}
        {overdueBills > 0 && <div className="hp-desk-cant hp-desk-list-sub">{tp('hosted.desk.overdueBills', overdueBills)}</div>}
        {writtenOffInvoiced > 0 && <div className="hp-desk-cant hp-desk-list-sub">{t('hosted.desk.writtenOffInvoiced', { count: writtenOffInvoiced })}</div>}
        {slips && payslips && (
          <div className="hp-muted hp-desk-list-sub">{t('hosted.desk.payslipsLine', { month: monthName(payslips.month, language), n: String(slips.done), total: String(slips.of) })}{paidCount(payslips.by.get(row.client!.profileId)) > 0 && ` · ${t('hosted.desk.paidCount', { n: String(paidCount(payslips.by.get(row.client!.profileId))) })}`}</div>
        )}
      </div>
      <DeskPill pill={pill} />
      {openable && (
        <Button variant="ghost" size="sm" onClick={() => onContact(row)} aria-label={t('hosted.desk.contact.aria', { profile: row.name })}>
          {t('hosted.desk.contact.title')}
        </Button>
      )}
    </li>
  );
}
