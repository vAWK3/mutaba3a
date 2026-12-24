import type { HostedProfile } from '../api/client';
import { canAddClient } from '../data/incomeAffordances';
import { useWriteGate } from '../session/me';
import { ExpenseDrawer } from './ExpenseDrawer';

/** MUT-2553: the expense drawer over a page that isn't the Expenses list (a project, an event, To review). */
export function PageExpenseDrawer({ profile, expenseId, initialProjectId, onCreated, onClose }: { profile: HostedProfile; /** Absent: a new expense. */ expenseId?: string | undefined; initialProjectId?: string | undefined; onCreated?: (expenseId: string) => void; onClose: () => void }) {
  const { writable } = useWriteGate();
  return (
    <ExpenseDrawer
      profileId={profile.id}
      timezone={profile.timezone}
      mode={expenseId ? 'edit' : 'create'}
      expenseId={expenseId}
      initialProjectId={initialProjectId}
      onCreated={onCreated}
      onClose={onClose}
      onDeleted={onClose}
      canAddClient={canAddClient(profile, writable)}
      readOnly={!writable}
      firm={profile.business}
      submitter={profile.role === 'SUBMITTER'}
      approvalOn={profile.requireApproval}
      defaultCurrency={profile.defaultCurrency}
    />
  );
}
