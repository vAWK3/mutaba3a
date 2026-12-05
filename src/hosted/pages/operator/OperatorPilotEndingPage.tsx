import { useState } from 'react';
import { Link } from '@tanstack/react-router';
import { useLanguage, useT } from '../../../lib/i18n/core';
import type { OperatorPilotEndingRow } from '../../api/client';
import { Empty, QueryView, Skeleton } from '../../components/QueryView';
import { useOperatorPilotEnding } from '../../data/operatorPilotEndingQueries';
import { formatInstant } from '../../format/dates';

/**
 * MUT-1108 (epic MUT-1101, ADR-388): Operator › Pilot ending. One row per tester whose pilot ends within 30 days or is in
 * its grace, soonest end first, paid testers last: days left, the stage the mail reached, the plan, the recap's headline,
 * last sign-in and co-owners. A WhatsApp link (only for an international phone) and a one-tap copy of the short message in
 * the tester's language. Nothing is sent from here: the operator writes it himself.
 */
const SKELETON_ROWS = 3;

export function OperatorPilotEndingPage() {
  const t = useT();
  const query = useOperatorPilotEnding();
  return (
    <div className="hp-operator-pilot-ending">
      <QueryView queries={[query]} data={query.data} isEmpty={(d) => d.items.length === 0} loading={<Skeleton rows={SKELETON_ROWS} />} empty={<Empty title={t('hosted.operator.pilotEnding.empty')} />}>
        {(data) => (
          <ul className="hp-passkey-list hp-operator-list" aria-label={t('hosted.operator.pilotEnding.listLabel')}>
            {data.items.map((row) => (
              <PilotEndingRow key={row.userId} row={row} />
            ))}
          </ul>
        )}
      </QueryView>
    </div>
  );
}

function PilotEndingRow({ row }: { row: OperatorPilotEndingRow }) {
  const t = useT();
  const { language } = useLanguage();
  const [copied, setCopied] = useState(false);
  const left = row.state === 'grace' ? t('hosted.operator.pilotEnding.graceLeft', { count: row.daysLeft }) : t('hosted.operator.pilotEnding.daysLeft', { count: row.daysLeft });
  const hours = row.recap ? Math.floor(row.recap.minutesSaved / 60) : 0;
  async function copy() {
    try {
      await navigator.clipboard.writeText(row.message);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  }
  return (
    <li className="hp-passkey-row" data-pilot-ending={row.userId} data-state={row.paid ? 'paid' : row.state}>
      <span className="hp-passkey-text">
        <Link className="hp-operator-account-link press" to="/operator/accounts/$userId" params={{ userId: row.userId }}>
          <span className="hp-passkey-name">{row.displayName}</span>
        </Link>
        <span className="hp-option-sub">
          <bdi>{row.email}</bdi> · {t(`hosted.operator.pilotEnding.plan.${row.plan}`)}
        </span>
        <span className="hp-option-sub">
          {row.paid ? t('hosted.operator.pilotEnding.paid') : left} · {t('hosted.operator.pilotEnding.mail', { stage: row.mailReached ?? '-' })}
          {row.mailPending ? ` · ${t(`hosted.operator.pilotEnding.pending.${row.mailPending}`)}` : ''}
        </span>
        <span className="hp-option-sub">
          {row.recap ? (
            <>
              <bdi>{row.recap.transactions}</bdi> {t('hosted.operator.pilotEnding.transactions')} · <bdi>{row.recap.allocationNumbers}</bdi> {t('hosted.operator.pilotEnding.allocations')}
              {row.recap.minutesSaved > 0 ? ` · ${hours > 0 ? t('hosted.operator.pilotEnding.hours', { count: hours }) : t('hosted.operator.pilotEnding.minutes', { count: row.recap.minutesSaved })}` : ''}
            </>
          ) : (
            t('hosted.operator.pilotEnding.noRecap')
          )}
        </span>
        <span className="hp-option-sub">
          {row.lastSignInAt ? t('hosted.operator.pilotEnding.lastSignIn', { time: formatInstant(row.lastSignInAt, language) }) : t('hosted.operator.pilotEnding.neverSignedIn')}
          {row.coOwners.length > 0 ? ` · ${t('hosted.operator.pilotEnding.coOwners')}: ${row.coOwners.map((c) => c.displayName).join(', ')}` : ''}
        </span>
      </span>
      <span className="hp-passkey-actions">
        {row.whatsapp && (
          <a className="hp-link press" href={row.whatsapp} target="_blank" rel="noopener noreferrer">
            {t('hosted.operator.pilotEnding.whatsapp')}
          </a>
        )}
        <button type="button" className="hp-link press" onClick={() => void copy()}>
          {copied ? t('hosted.operator.pilotEnding.copied') : t('hosted.operator.pilotEnding.copy')}
        </button>
      </span>
    </li>
  );
}
