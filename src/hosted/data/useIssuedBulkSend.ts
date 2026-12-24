import { useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { trackDocumentsList } from '../analytics/portalAnalytics';
import { api, type Schemas } from '../api/client';
import type { BulkPhase } from '../components/BulkSendDrawer';
import { profileKey } from '../session/me';
import { createAttemptKey } from './attemptKey';
import { BULK_SEND_MAX, bulkSentProps, type BulkPlan, type BulkResult } from './issuedBulkSend';

type SendBody = { ids: string[] } | { filter: Schemas['IssuedSelectionFilter'] };

/**
 * MUT-1595: sending the picked documents, for the issued list and (MUT-2539) Income: the dry run that says what would go
 * out, then the send under one key per attempt. `body` is read when Send is pressed; `onSent` gets the ids that went.
 */
export function useIssuedBulkSend(profileId: string, { body, selectedCount, onSent }: { body: () => SendBody; selectedCount: number; onSent: (ids: string[]) => void }) {
  const queryClient = useQueryClient();
  const [phase, setPhase] = useState<BulkPhase | null>(null);
  const sendBody = useRef<SendBody>({ ids: [] });
  const attempt = useRef(createAttemptKey());
  const start = async (ids?: string[]) => {
    sendBody.current = ids ? { ids: ids.slice(0, BULK_SEND_MAX) } : body();
    setPhase({ kind: 'planning' });
    try {
      setPhase({ kind: 'confirm', plan: (await api.sendIssuedBatch(profileId, { ...sendBody.current, dryRun: true }, null)) as BulkPlan });
    } catch {
      setPhase({ kind: 'error' });
    }
  };
  const confirm = async () => {
    if (phase?.kind !== 'confirm') return;
    const { plan } = phase;
    setPhase({ kind: 'sending', plan });
    try {
      const result = (await api.sendIssuedBatch(profileId, sendBody.current, attempt.current.keyFor(sendBody.current))) as BulkResult;
      trackDocumentsList('documents_bulk_sent', bulkSentProps(result, plan.alreadySent.length > 0, plan.capped || selectedCount > BULK_SEND_MAX));
      onSent(result.sent.map((x) => x.id));
      void queryClient.invalidateQueries({ queryKey: profileKey(profileId, 'issued') });
      setPhase({ kind: 'result', plan, result });
    } catch {
      setPhase({ kind: 'error' });
    }
  };
  return { phase, start, confirm, close: () => setPhase(null) };
}
