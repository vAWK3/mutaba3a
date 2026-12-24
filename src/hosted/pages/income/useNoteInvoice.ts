import { useState } from 'react';
import { useLanguage } from '../../../lib/i18n/core';
import { api, type HostedProfile } from '../../api/client';
import type { IssueStart } from '../../components/IssueDocumentDrawer';
import { useToast } from '../../components/Toast';
import { useIssuer } from '../../data/issuingQueries';
import { startFromNote } from './startFromNote';

/** MUT-2539: Make the invoice: reads the delivery note's lines, then the issue form opens with them. An exempt dealer bills with a payment request. */
export function useNoteInvoice(profile: HostedProfile, enabled: boolean) {
  const { t } = useLanguage();
  const toast = useToast();
  const issuer = useIssuer(profile.id, enabled);
  const [start, setStart] = useState<IssueStart | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const open = async (noteId: string) => {
    setBusy(noteId);
    try {
      setStart(startFromNote(await api.issuedDocument(profile.id, noteId), issuer.data?.dealerType === 'EXEMPT' ? 'PAYMENT_REQUEST' : 'TAX_INVOICE'));
    } catch {
      toast(t('hosted.moneyPages.openFailed'));
    } finally {
      setBusy(null);
    }
  };
  return { start, busy, open, close: () => setStart(null) };
}
