import { useEffect, useState } from 'react';
import { Navigate } from '@tanstack/react-router';
import { useLanguage } from '../../../lib/i18n/core';
import { api, type Currency, type HostedProfile } from '../../api/client';
import { AttachExternalInvoiceDrawer } from '../../components/AttachExternalInvoiceDrawer';
import { BillDrawer } from '../../components/bills/BillDrawer';
import { ConfirmChequeDrawer } from '../../components/cheques/ConfirmChequeDrawer';
import { ExpenseDrawer } from '../../components/ExpenseDrawer';
import { IssueDocumentDrawer, type IssueStart } from '../../components/IssueDocumentDrawer';
import { useToast } from '../../components/Toast';
import { billsWritable } from '../../data/billRules';
import { useAllCheques, useToConfirm } from '../../data/chequeQueries';
import { useDocumentsDue } from '../../data/documentsDueQueries';
import type { BillPane } from '../../data/filters';
import { canAddClient } from '../../data/incomeAffordances';
import type { WaitingItem, WaitingSource } from '../../data/waitingQueries';
import { todayInZone } from '../../format/dates';
import { minorStringToDecimal } from '../../format/minor';
import { ChequeDrawer } from '../cheques/ChequeDrawer';
import { Form101ReviewDrawer } from '../employees/Form101ReviewDrawer';
import { issueStartForDue, issueStartForRepeat } from '../views/issueStartForDue';

export interface WaitingItemHostProps {
  profile: HostedProfile;
  source: WaitingSource;
  item: WaitingItem;
  writable: boolean;
  onClose: () => void;
}

/** MUT-2542: the row open over Waiting for you, in the drawer its own page already uses; nothing here writes by itself. */
export function WaitingItemHost(props: WaitingItemHostProps) {
  const { profile, source, item, writable, onClose } = props;
  const [pane, setPane] = useState<BillPane | undefined>(undefined);
  const id = item.opens.id;
  switch (item.opens.kind) {
    case 'EXPENSE':
      return (
        <ExpenseDrawer
          profileId={profile.id}
          timezone={profile.timezone}
          mode="edit"
          expenseId={id}
          onClose={onClose}
          canAddClient={canAddClient(profile, writable)}
          readOnly={!writable}
          firm={profile.business}
          submitter={profile.role === 'SUBMITTER'}
          approvalOn={profile.requireApproval}
          defaultCurrency={profile.defaultCurrency}
        />
      );
    case 'BILL':
      return <BillDrawer profile={profile} billId={id} pane={pane} canWrite={billsWritable(profile, writable)} readOnly={!writable} onPane={setPane} onClose={onClose} onDeleted={onClose} />;
    case 'CHEQUE':
      return <ChequeHost {...props} />;
    case 'CHEQUE_INTAKE':
      return <IntakeHost {...props} />;
    case 'FORM_101':
      return <Form101ReviewDrawer door={{ kind: 'profile', profileId: profile.id }} employeeId={item.opens.params?.employeeId ?? ''} versionId={id} writable={writable} onClose={onClose} />;
    case 'DUE_ENTRY':
      if (source === 'to_attach')
        return (
          <AttachExternalInvoiceDrawer
            profile={profile}
            entry={{ kind: item.opens.params?.entry === 'owed' ? 'OWED' : 'RECEIVED', id, client: item.party ?? '', amount: minorStringToDecimal(item.amountMinor ?? '0', item.currency as Currency), currency: item.currency as Currency }}
            existing={[]}
            onClose={onClose}
          />
        );
      return <IssueHost {...props} />;
    default:
      return null;
  }
}

function ChequeHost({ profile, source, item, writable, onClose }: WaitingItemHostProps) {
  const list = useAllCheques(profile.id, source === 'cheque_out' ? 'ISSUED' : 'RECEIVED');
  const row = list.data?.find((cheque) => cheque.id === item.opens.id);
  return row ? <ChequeDrawer profile={profile} row={row} today={todayInZone(profile.timezone)} writable={writable && profile.access.capture === 'read-write'} onClose={onClose} onFailed={() => void list.refetch()} /> : null;
}

function IntakeHost({ profile, item, writable, onClose }: WaitingItemHostProps) {
  const intake = useToConfirm(profile.id).data?.find((row) => row.id === item.opens.id);
  return intake ? <ConfirmChequeDrawer profile={profile} intake={intake} writable={writable} onClose={onClose} /> : null;
}

/** The invoice to issue, started from its entry or its repeat date. One the Tax Authority holds, or that lacks something, goes to To issue, which says so. */
function IssueHost({ profile, item, onClose }: WaitingItemHostProps) {
  const { t } = useLanguage();
  const toast = useToast();
  const params = item.opens.params ?? {};
  const repeat = params.entry === 'repeat' ? { scheduleId: item.opens.id, date: params.date ?? '' } : null;
  const due = useDocumentsDue(profile.id, 'to-issue', 0, repeat === null);
  const [fromRepeat, setFromRepeat] = useState<IssueStart | 'failed' | null>(null);
  const scheduleId = repeat?.scheduleId;
  const date = repeat?.date;
  useEffect(() => {
    if (!scheduleId || !date) return;
    const abort = new AbortController();
    api.repeatIssueStart(profile.id, scheduleId, date, abort.signal).then(
      (body) => setFromRepeat(issueStartForRepeat(body, { scheduleId, date }, t)),
      () => !abort.signal.aborted && setFromRepeat('failed'),
    );
    return () => abort.abort();
  }, [profile.id, scheduleId, date, t]);

  const row = due.data?.groups.flatMap((g) => g.items).find((d) => d.entry.id === item.opens.id && d.entry.kind === params.entry && (d.shareOf ?? '') === (params.shareOf ?? ''));
  const ready = row?.issuable && !row.hold ? row : undefined;
  if (fromRepeat === 'failed' || due.isError || (due.data && !ready)) return <Navigate to={`/p/${profile.id}/documents/to-issue`} replace />;
  const start = repeat ? fromRepeat : ready ? issueStartForDue(ready, t, 'to_issue') : null;
  if (!start) return null;
  return (
    <IssueDocumentDrawer
      profile={profile}
      start={start}
      onClose={onClose}
      onIssued={(doc) => {
        onClose();
        toast(t('hosted.documentsDue.issuedOne', { document: `${t(`hosted.issue.types.${doc.docType}`)} ${doc.number}` }), { tone: 'info' });
      }}
    />
  );
}
