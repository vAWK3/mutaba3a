import { useCallback, useEffect, useState } from 'react';
import { useLocation, useNavigate } from '@tanstack/react-router';
import { useLanguage } from '../../../lib/i18n/core';
import { api, type HostedProfile } from '../../api/client';
import { BillDrawer } from '../../components/bills/BillDrawer';
import { Drawer } from '../../components/Drawer';
import { ExpenseDrawer } from '../../components/ExpenseDrawer';
import { IssueDocumentDrawer, type IssueStart } from '../../components/IssueDocumentDrawer';
import { useToast } from '../../components/Toast';
import { billsWritable } from '../../data/billRules';
import { useAllCheques } from '../../data/chequeQueries';
import { omitShellOverlay, type BillPane } from '../../data/filters';
import { canAddClient } from '../../data/incomeAffordances';
import { todayInZone } from '../../format/dates';
import { ChequeDrawer } from '../../pages/cheques/ChequeDrawer';
import { draftStart } from '../../pages/quotes/quotesRules';
import { IssuedDocumentPage } from '../../pages/views/IssuedDocuments';
import { useWriteGate } from '../../session/me';
import { navKindOf } from '../places';
import { parseFound, type FoundKind } from './searchRules';

/** The record a search result opened, over whatever page is open: `?found=<kind>:<id>` (MUT-2546), in the drawer its own page uses. */
export function FoundHost({ profile }: { profile: HostedProfile }) {
  const raw = useLocation({ select: (location) => (location.search as Record<string, unknown>).found });
  const found = parseFound(raw);
  return found ? <Record key={`${found.kind}:${found.id}`} {...found} profile={profile} /> : null;
}

function Record({ kind, id, profile }: { kind: FoundKind; id: string; profile: HostedProfile }) {
  const { t } = useLanguage();
  const navigate = useNavigate();
  const { writable } = useWriteGate();
  const [pane, setPane] = useState<BillPane | undefined>(undefined);
  const close = useCallback(() => void navigate({ to: '.', search: (prev: { [key: string]: unknown }) => omitShellOverlay(prev), replace: true } as never), [navigate]);
  switch (kind) {
    case 'expense':
      return (
        <ExpenseDrawer
          profileId={profile.id}
          timezone={profile.timezone}
          mode="edit"
          expenseId={id}
          onClose={close}
          onDeleted={close}
          canAddClient={canAddClient(profile, writable)}
          readOnly={!writable}
          firm={profile.business}
          submitter={navKindOf(profile) === 'submitter'}
          approvalOn={profile.requireApproval}
          defaultCurrency={profile.defaultCurrency}
        />
      );
    case 'bill':
      return <BillDrawer profile={profile} billId={id} pane={pane} canWrite={billsWritable(profile, writable)} readOnly={!writable} onPane={setPane} onClose={close} onDeleted={close} />;
    case 'cheque_in':
    case 'cheque_out':
      return <Cheque profile={profile} id={id} direction={kind === 'cheque_in' ? 'RECEIVED' : 'ISSUED'} writable={writable} onClose={close} />;
    case 'document':
      return (
        <Drawer title={t('hosted.issue.colDocument')} onClose={close} closeLabel={t('hosted.issue.list.panel.close')} size="document">
          <div data-testid="issued-panel">
            <IssuedDocumentPage profile={profile} documentId={id} justIssued={false} embedded />
          </div>
        </Drawer>
      );
    case 'draft':
      return <Draft profile={profile} id={id} onClose={close} />;
  }
}

/** Gone since it was found, or it would not load: say so and give the page back. */
function useGone(gone: boolean, onClose: () => void) {
  const { t } = useLanguage();
  const toast = useToast();
  useEffect(() => {
    if (!gone) return;
    toast(t('hosted.moneyPages.openFailed'));
    onClose();
  }, [gone, onClose, t, toast]);
}

function Cheque({ profile, id, direction, writable, onClose }: { profile: HostedProfile; id: string; direction: 'RECEIVED' | 'ISSUED'; writable: boolean; onClose: () => void }) {
  const list = useAllCheques(profile.id, direction);
  const row = list.data?.find((cheque) => cheque.id === id);
  useGone(!row && (list.isError || (list.isSuccess && !list.isFetching)), onClose);
  return row ? <ChequeDrawer profile={profile} row={row} today={todayInZone(profile.timezone)} writable={writable && profile.access.capture === 'read-write'} onClose={onClose} onFailed={() => void list.refetch()} /> : null;
}

function Draft({ profile, id, onClose }: { profile: HostedProfile; id: string; onClose: () => void }) {
  const navigate = useNavigate();
  const [start, setStart] = useState<IssueStart | 'gone' | null>(null);
  useEffect(() => {
    let left = false;
    api.quoteDraft(profile.id, id).then(
      (draft) => !left && setStart(draftStart(draft, todayInZone(profile.timezone))),
      () => !left && setStart('gone'),
    );
    return () => {
      left = true;
    };
  }, [profile.id, profile.timezone, id]);
  useGone(start === 'gone', onClose);
  if (start === null || start === 'gone') return null;
  return <IssueDocumentDrawer profile={profile} start={start} onClose={onClose} onIssued={(doc) => void navigate({ to: `/p/${profile.id}/documents/issued/${doc.id}`, search: { issued: true } } as never)} />;
}
