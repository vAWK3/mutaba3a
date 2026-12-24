import { useLanguage } from '../../../lib/i18n/core';
import { Empty, QueryView, Skeleton } from '../../components/QueryView';
import { useStatementList, useStatementsAvailability } from '../../data/bankStatementQueries';
import { useProfile, useWriteGate } from '../../session/me';
import { ExpensesNav } from '../expenses/ExpensesNav';
import { PageHeader } from '../views/shared';
import { StatementDrop } from './StatementDrop';
import { StatementsArchive } from './StatementsArchive';
import { canWriteStatements } from './rules';
import './statements.css';

/**
 * Spent › Statements (MUT-793 F1, F2): drop a PDF, follow it while it is read, and the list of statements with their
 * status and the day each is deleted (ux.md U9). The tab exists only where the server has statements on.
 */

const SKELETON_ROWS = 3;

export function StatementsPage() {
  const profile = useProfile();
  const { t } = useLanguage();
  const { availability } = useStatementsAvailability(profile.id);
  return (
    <>
      <PageHeader help="statements" title={t('hosted.destinations.expenses')} />
      <ExpensesNav active={null} />
      {availability === 'checking' && <Skeleton rows={SKELETON_ROWS} />}
      {availability === 'off' && <Empty title={t('hosted.receipts.unavailable.title')} />}
      {availability === 'on' && <StatementsBody />}
    </>
  );
}

function StatementsBody() {
  const profile = useProfile();
  const list = useStatementList(profile.id);
  const { writable: gateOpen } = useWriteGate();
  const writable = canWriteStatements(profile, gateOpen);

  return (
    <>
      <StatementDrop profileId={profile.id} writable={writable} />
      <QueryView
        queries={[list]}
        data={list.data}
        loading={<Skeleton rows={SKELETON_ROWS} />}
        isEmpty={(items) => items.length === 0}
        empty={<></>}
      >
        {(items) => <StatementsArchive profileId={profile.id} items={items} writable={writable} />}
      </QueryView>
    </>
  );
}
