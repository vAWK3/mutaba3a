import { useCallback, useState } from 'react';
import { useLocation, useNavigate } from '@tanstack/react-router';
import { useT } from '../../../lib/i18n/core';
import { markQuickEntrySaved } from '../../analytics/quickEntryAnalytics';
import type { HostedProfile, IssuedDocType } from '../../api/client';
import { AddClientDrawer } from '../../components/AddClientDrawer';
import { AllocationCheckDrawer } from '../../components/AllocationCheckDrawer';
import { BillDrawer } from '../../components/bills/BillDrawer';
import { NewBillDrawer } from '../../components/bills/NewBillDrawer';
import { ConversionDrawer } from '../../components/ConversionDrawer';
import { Drawer } from '../../components/Drawer';
import { ExpenseDrawer } from '../../components/ExpenseDrawer';
import { NewGoalDrawer } from '../../components/goals/GoalFormDrawer';
import { SetAsideDrawer } from '../../components/goals/SetAsideDrawer';
import { GroupDrawer } from '../../components/groups/GroupDrawer';
import { IncomeDrawerHost } from '../../components/IncomeDrawerHost';
import { AddInvoicesDrawer } from '../../components/invoices/AddInvoicesDrawer';
import { IssueDocumentDrawer } from '../../components/IssueDocumentDrawer';
import { ProjectDrawer } from '../../components/ProjectDrawer';
import { useToast } from '../../components/Toast';
import { useTaxAuthorityConnected } from '../../data/allocationCheckQueries';
import { billsWritable } from '../../data/billRules';
import { omitShellOverlay, type BillsPageSearch } from '../../data/filters';
import { canAddClient } from '../../data/incomeAffordances';
import { todayInZone } from '../../format/dates';
import { EmployeeDrawer } from '../../pages/employees/EmployeeDrawer';
import { reviewKeyOf } from '../../pages/employees/form101Rules';
import { ReceiptDropZone } from '../../pages/home/ReceiptDropZone';
import { InvoicingSetupDrawer } from '../../pages/invoicing/InvoicingSetupDrawer';
import { AddSupplierDrawer } from '../../pages/suppliers/AddSupplierDrawer';
import { StatementDrop } from '../../pages/statements/StatementDrop';
import { navKindOf } from '../places';
import { createGroupsFor, createLabel, isCreateId, type CreateId } from './createEntries';
import { useCreateFacts } from './useCreateFacts';

/**
 * The form of a + entry (MUT-2541), over whatever page is open: `?create=<id>`. The forms are the pages' own drawers,
 * unchanged. The key survives the drawers opened from inside a form (Help, two-step sign-in, Upgrade), so the form stays
 * mounted under them with what was typed; only closing the form drops it. An entry the person can't use opens nothing.
 */
const DOC_TYPE: Partial<Record<CreateId, IssuedDocType>> = { quote: 'QUOTE', delivery_note: 'DELIVERY_NOTE' };

export function CreateHost({ profile }: { profile: HostedProfile }) {
  const create = useLocation({ select: (location) => (location.search as Record<string, unknown>).create });
  return isCreateId(create) ? <Allowed key={create} id={create} profile={profile} /> : null;
}

/** Once open, a form stays open: a read refreshed under it (a session check, a setup finished in between) must not take it away. */
function Allowed({ id, profile }: { id: CreateId; profile: HostedProfile }) {
  const facts = useCreateFacts(profile);
  const allowed = createGroupsFor(facts).some((group) => group.ids.includes(id));
  const [opened, setOpened] = useState(allowed);
  if (allowed && !opened) setOpened(true);
  return opened ? <Form id={id} profile={profile} writable={facts.writable} title={createLabel(id, facts.kind, facts.moneyIn)} /> : null;
}

function Form({ id, profile, writable, title }: { id: CreateId; profile: HostedProfile; writable: boolean; title: string }) {
  const t = useT();
  const navigate = useNavigate();
  const toast = useToast();
  const onConversions = useLocation({ select: (location) => location.pathname.endsWith('/conversions') });
  // What the form made and now shows in its own drawer: an expense taking its receipts, a bill to pay, an employee's file
  const [made, setMade] = useState<string | null>(null);
  const [pane, setPane] = useState<BillsPageSearch['billPane']>(undefined);
  const close = useCallback(() => void navigate({ to: '.', search: (prev: Record<string, unknown>) => omitShellOverlay(prev), replace: true } as never), [navigate]);
  const goTo = (path: string, search?: Record<string, unknown>) => void navigate({ to: `/p/${profile.id}${path}`, ...(search ? { search } : {}) } as never);
  const next = (entry: CreateId) => void navigate({ to: '.', search: (prev: Record<string, unknown>) => ({ ...omitShellOverlay(prev), create: entry }), replace: true } as never);

  switch (id) {
    case 'issue_document':
    case 'quote':
    case 'delivery_note':
      return (
        <IssueDocumentDrawer
          profile={profile}
          start={{ from: 'special_corner', ...(DOC_TYPE[id] ? { docType: DOC_TYPE[id] } : {}) }}
          onClose={close}
          onIssued={(doc) => {
            markQuickEntrySaved();
            goTo(`/documents/issued/${doc.id}`, { issued: true });
          }}
        />
      );
    case 'invoice':
      return <AddInvoicesDrawer profile={profile} onClose={close} />;
    case 'income':
      return <IncomeDrawerHost profile={profile} drawer={{ newIncome: 'received' }} onClose={close} onOpen={close} />;
    case 'cheque_in':
      return <IncomeDrawerHost profile={profile} drawer={{ newIncome: 'received', by: 'cheque' }} onClose={close} onOpen={close} />;
    case 'expense':
    case 'cheque_out':
      return (
        <ExpenseDrawer
          profileId={profile.id}
          timezone={profile.timezone}
          mode={made ? 'edit' : 'create'}
          {...(made ? { expenseId: made } : {})}
          onCreated={setMade}
          onClose={close}
          onDeleted={close}
          canAddClient={canAddClient(profile, writable)}
          readOnly={!writable}
          firm={profile.business}
          submitter={navKindOf(profile) === 'submitter'}
          approvalOn={profile.requireApproval}
          defaultCurrency={profile.defaultCurrency}
          {...(id === 'cheque_out' ? { startPaidBy: 'cheque' as const } : {})}
        />
      );
    case 'bill':
      return made ? (
        <BillDrawer profile={profile} billId={made} pane={pane} canWrite={billsWritable(profile, writable)} readOnly={!writable} onPane={setPane} onClose={close} onDeleted={close} />
      ) : (
        <NewBillDrawer
          profile={profile}
          onClose={close}
          onCreated={(billId) => {
            markQuickEntrySaved();
            setMade(billId);
          }}
        />
      );
    case 'conversion':
      return (
        <ConversionDrawer
          profileId={profile.id}
          timezone={profile.timezone}
          onClose={close}
          onCreated={() => {
            markQuickEntrySaved();
            // On its own list the saved row says so
            if (!onConversions) toast(t('hosted.savedFlash.conversionSaved'), { tone: 'info' });
          }}
        />
      );
    case 'statement':
      return (
        <Drawer title={t(title)} onClose={close} closeLabel={t('common.close')}>
          <StatementDrop profileId={profile.id} writable={writable} />
        </Drawer>
      );
    case 'receipt':
      return (
        <Drawer title={t(title)} onClose={close} closeLabel={t('common.close')}>
          <ReceiptDropZone profileId={profile.id} place="plus" />
        </Drawer>
      );
    case 'customer':
      return (
        <AddClientDrawer
          profileId={profile.id}
          onClose={close}
          onCreated={() => {
            markQuickEntrySaved();
            toast(t('hosted.savedFlash.saved'), { tone: 'info' });
          }}
        />
      );
    case 'supplier':
      return (
        <AddSupplierDrawer
          profileId={profile.id}
          onClose={close}
          onAdded={() => {
            markQuickEntrySaved();
            close();
            toast(t('hosted.savedFlash.saved'), { tone: 'info' });
          }}
        />
      );
    case 'employee':
      return (
        <EmployeeDrawer
          key={made ?? 'new'}
          door={{ kind: 'profile', profileId: profile.id }}
          employeeId={made ?? 'new'}
          actor="owner"
          writable={writable}
          canFile={writable}
          onReview={(employeeId, versionId) => goTo(`/profiles/${profile.id}/employees`, { form101: reviewKeyOf(employeeId, versionId) })}
          onClose={close}
          onOpen={(employeeId) => {
            markQuickEntrySaved();
            setMade(employeeId);
          }}
        />
      );
    case 'goal':
    case 'set_aside': {
      const GoalDrawer = id === 'goal' ? NewGoalDrawer : SetAsideDrawer;
      return (
        <GoalDrawer
          profile={profile}
          onClose={close}
          onSaved={(goal) => {
            markQuickEntrySaved();
            goTo('/goals', { goal });
          }}
        />
      );
    }
    case 'project':
      return (
        <ProjectDrawer
          profileId={profile.id}
          onClose={close}
          onSaved={(project) => {
            markQuickEntrySaved();
            goTo(`/projects/${project.id}`);
          }}
        />
      );
    case 'event':
      return (
        <GroupDrawer
          profileId={profile.id}
          today={todayInZone(profile.timezone)}
          onClose={close}
          onCreated={(event) => {
            markQuickEntrySaved();
            goTo(`/events/${event.id}`);
          }}
        />
      );
    case 'allocation_check':
      return <AllocationCheck profile={profile} onClose={close} onAddAsExpense={() => next('expense')} />;
  }
}

/** The check asks the Tax Authority: not connected yet, its connection step comes first, over the same page. */
function AllocationCheck({ profile, onClose, onAddAsExpense }: { profile: HostedProfile; onClose: () => void; onAddAsExpense: () => void }) {
  const connected = useTaxAuthorityConnected(profile);
  return connected ? <AllocationCheckDrawer profile={profile} onClose={onClose} onAddAsExpense={onAddAsExpense} /> : <InvoicingSetupDrawer profile={profile} step="taxAuthority" onClose={onClose} />;
}
