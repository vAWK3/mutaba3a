import { Link } from '@tanstack/react-router';
import '../../components/officeBook.css';
import { Button } from '../../../components/ui/Button';
import { useLanguage } from '../../../lib/i18n/core';
import { monthCount, monthName, paidCount } from '../employees/employeeRules';
import type { AccountantClientWithStats } from '../../api/client';
import { DeskBadge, ViaLinkBadge } from './DeskBadge';
import { TrialBadge } from './DeskTrial';
import { DeskPill, MatchHint } from './DeskCells';
import { DeskRowActions, HeldInvoices, type DeskRowActionsProps } from './DeskRowActions';
import { useTp } from '../../../lib/i18n/plural';
import { useCountsLine } from './useCountsLine';
import { DeskRequestCounts } from './requests/DeskRequests';
import type { DeskRequests } from './requests/useDeskRequests';
import { managerName } from './managerRules';
import { edgeOf, pillOf, type DeskRow } from './deskRules';
import type { ClientVat } from './vatPeriodRules';
import { useShownName } from '../../data/businessName';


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
  /** MUT-2543 (the sidebar is on): everything the wide row offers. Absent: the name and Contact, as before. */
  more?: DeskListMore | null;
  /** MUT-1850. */
  requests: DeskRequests;
}

interface DeskListMore {
  held: ReadonlyMap<string, number>;
  vat: boolean;
  identity: boolean;
  onClient: (row: DeskRow) => void;
  onVat: (row: DeskRow) => void;
  onOpen: DeskRowActionsProps['onOpen'];
  onSubscribe: DeskRowActionsProps['onSubscribe'];
}

export function DeskList({ rows, vatBy, now, label, onContact, payslips, hints, managers, more, requests }: DeskListProps) {
  return (
    <ul className="hp-desk-list" aria-label={label}>
      {rows.map((row) => (
        <DeskListRow key={row.key} row={row} item={row.client ? vatBy?.get(row.client.profileId) : undefined} now={now} onContact={onContact} payslips={payslips ?? null} hint={hints?.get(row.key) ?? null} managers={managers ?? null} more={more ?? null} requests={requests} />
      ))}
    </ul>
  );
}

const needsPlan = (client: AccountantClientWithStats | null) => (client as { needsPlan?: boolean } | null)?.needsPlan === true;

function DeskListRow({ row, item, now, onContact, payslips, hint, managers, more, requests }: { requests: DeskRequests; more: DeskListMore | null; managers: DeskListProps['managers']; row: DeskRow; item: ClientVat | undefined; now: Date; onContact: (row: DeskRow) => void; payslips: DeskListProps['payslips']; hint: string | null }) {
  const bizName = useShownName();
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
    <li className={['hp-desk-list-row', more ? 'hp-desk-list-row--more' : '', edge ? `hp-edge-${edge}` : '', row.state === 'ended' ? 'hp-row-ended' : ''].filter(Boolean).join(' ')}>
      <div className="hp-desk-list-main">
        {openable ? (
          <Link to="/client-books/$profileId" params={{ profileId: row.client!.profileId }} aria-label={t('hosted.clientBooks.open', { profile: bizName(row) })}>
            <bdi dir="auto">{bizName(row)}</bdi>
          </Link>
        ) : (
          <bdi dir="auto">{bizName(row)}</bdi>
        )}
        <MatchHint value={hint} />
        {managers && row.client && (
          <div className="hp-muted hp-desk-list-sub">
            <bdi dir="auto" data-testid="desk-manager">{managerName(managers, row.client.managerUserId) ?? t('hosted.desk.manager.partners')}</bdi>
          </div>
        )}
        <ViaLinkBadge show={row.client?.viaPartnerLink} />
        {more && (row.customer || row.state === 'ended') && (
          <div>
            <DeskBadge state={row.state} />
          </div>
        )}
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
        {more && <HeldInvoices row={row} held={more.held} />}
        {openable && <DeskRequestCounts profileId={row.client!.profileId} counts={requests.counts.get(row.client!.profileId)} />}
        {slips && payslips && (
          <div className="hp-muted hp-desk-list-sub">{t('hosted.desk.payslipsLine', { month: monthName(payslips.month, language), n: String(slips.done), total: String(slips.of) })}{paidCount(payslips.by.get(row.client!.profileId)) > 0 && ` · ${t('hosted.desk.paidCount', { n: String(paidCount(payslips.by.get(row.client!.profileId))) })}`}</div>
        )}
      </div>
      <DeskPill pill={pill} />
      {more ? (
        <div className="hp-desk-list-actions">
          {openable && (
            <Button variant="ghost" size="sm" onClick={() => onContact(row)} aria-label={t('hosted.desk.contact.aria', { profile: bizName(row) })}>
              {t('hosted.desk.contact.title')}
            </Button>
          )}
          {openable && more.identity && (
            <Button variant="ghost" size="sm" onClick={() => more.onClient(row)} aria-label={t('hosted.desk.identity.openAria', { profile: bizName(row) })}>
              {t('hosted.desk.identity.details')}
            </Button>
          )}
          {openable && more.vat && !item?.period && (
            <Button variant="ghost" size="sm" onClick={() => more.onVat(row)} aria-label={t('hosted.vat.openAria', { profile: bizName(row) })}>
              {t('hosted.vat.unset')}
            </Button>
          )}
          <DeskRowActions row={row} all onOpen={more.onOpen} onSubscribe={more.onSubscribe} canAsk={requests.canAsk} />
        </div>
      ) : openable && (
        <Button variant="ghost" size="sm" onClick={() => onContact(row)} aria-label={t('hosted.desk.contact.aria', { profile: bizName(row) })}>
          {t('hosted.desk.contact.title')}
        </Button>
      )}
    </li>
  );
}
