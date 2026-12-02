import { Link } from '@tanstack/react-router';
import { Button } from '../../../components/ui/Button';
import { useLanguage } from '../../../lib/i18n/core';
import type { AccountantClientWithStats } from '../../api/client';
import { ViaLinkBadge } from './DeskBadge';
import { DeskPill } from './DeskCells';
import { useCountsLine } from './useCountsLine';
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
}

export function DeskList({ rows, vatBy, now, label, onContact }: DeskListProps) {
  return (
    <ul className="hp-desk-list" aria-label={label}>
      {rows.map((row) => (
        <DeskListRow key={row.key} row={row} item={row.client ? vatBy?.get(row.client.profileId) : undefined} now={now} onContact={onContact} />
      ))}
    </ul>
  );
}

const needsPlan = (client: AccountantClientWithStats | null) => (client as { needsPlan?: boolean } | null)?.needsPlan === true;

function DeskListRow({ row, item, now, onContact }: { row: DeskRow; item: ClientVat | undefined; now: Date; onContact: (row: DeskRow) => void }) {
  const { t } = useLanguage();
  const edge = edgeOf(row, item, now);
  const pill = pillOf(item, now);
  const counts = useCountsLine(row.client);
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
        <ViaLinkBadge show={row.client?.viaPartnerLink} />
        {counts && (
          <div className="hp-muted hp-desk-list-sub">
            {counts}
            {cantClaim > 0 && <span className="hp-desk-cant"> · {t('hosted.desk.cantClaim', { count: cantClaim })}</span>}
          </div>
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
