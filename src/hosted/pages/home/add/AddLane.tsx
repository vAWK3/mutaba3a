import { useId, type ReactNode } from 'react';
import { Link } from '@tanstack/react-router';
import { useLanguage } from '../../../../lib/i18n/core';
import type { HostedProfile } from '../../../api/client';
import { useStatementSchedule } from '../../../data/statementScheduleQueries';
import type { ReceiptsAvailability } from '../../../data/receiptQueries';
import { todayInZone } from '../../../format/dates';
import { useWriteGate } from '../../../session/me';
import { useIsLocalMode } from '../../../session/mode';
import { ReceiptsUnavailable } from '../../views/ReceiptsGallery';
import { canWriteStatements } from '../../statements/rules';
import { IncomeAction } from './IncomeAction';
import { ReceiptsAction } from './ReceiptsAction';
import { StatementsAction } from './StatementsAction';

/**
 * The Add lane (MUT-657, split by MUT-2090): each thing a person adds from Home has its own card with one line saying what
 * it is for: receipts, statements (one row per account, with its next day) and income. `lead` (MUT-2145) is the business
 * Home's Issue document card: it comes first and, where it is drawn, Record without document stands in for Add income (so
 * Add income is not drawn). Nothing here is a total.
 */
export function AddLane({
  profile,
  availability,
  onAddIncome,
  statements,
  lead,
}: {
  profile: HostedProfile;
  availability: ReceiptsAvailability;
  onAddIncome: (() => void) | undefined;
  statements: boolean;
  lead?: ReactNode;
}) {
  const { t } = useLanguage();
  const id = useId();
  const { writable } = useWriteGate();
  const local = useIsLocalMode();
  const receipts = writable && availability === 'on';
  const statementsOn = receipts && statements && canWriteStatements(profile, writable);
  const schedule = useStatementSchedule(profile, statementsOn);
  // The lead stands as its own card above the lane's cards; the lane itself is left out when it would be empty.
  if (!receipts && availability !== 'off' && (lead || !onAddIncome)) return <>{lead}</>;
  return (
    <>
      {lead}
      <section className="hp-home-add" aria-labelledby={id}>
        <h2 id={id} className="sr-only">
          {t('hosted.home.add.title')}
        </h2>
        {receipts && <ReceiptsAction profileId={profile.id} />}
        {/* MUT-793: Add statement under Add receipt, where the server has statements on; absent when it is off for this person */}
        {statementsOn && schedule.status !== 'off' && <StatementsAction profile={profile} schedule={schedule} today={todayInZone(profile.timezone)} />}
        {availability === 'off' && <UnavailableAction local={local} />}
        {onAddIncome && !lead && <IncomeAction onAddIncome={onAddIncome} />}
      </section>
    </>
  );
}

function UnavailableAction({ local }: { local: boolean }) {
  const { t } = useLanguage();
  return (
    <div className="hp-home-action">
      <ReceiptsUnavailable />
      {local && (
        <Link to="/sign-in" className="hp-link-button">
          {t('hosted.local.signIn')}
        </Link>
      )}
    </div>
  );
}
