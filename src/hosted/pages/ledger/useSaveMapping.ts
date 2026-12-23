import { useLanguage } from '../../../lib/i18n/core';
import type { LedgerMapping } from '../../api/client';
import { trackLedger } from '../../analytics/portalAnalytics';
import { useToast } from '../../components/Toast';
import { usePutMapping } from '../../data/ledgerQueries';
import { useLedger } from './ledgerContext';
import { ledgerErrorText } from './ledgerErrors';

/** Saves one mapping and offers Undo: an account's place is easy to pick wrong and as easy to put back. */
export function useSaveMapping() {
  const { t, language } = useLanguage();
  const { door } = useLedger();
  const put = usePutMapping(door);
  const showToast = useToast();
  const failed = (error: unknown) => showToast(ledgerErrorText(error, t, language), { tone: 'error' });
  const save = (kind: LedgerMapping['kind'], key: string, accountId: string | null, before: LedgerMapping | undefined, undo = true) =>
    put.mutate(
      { kind, key, accountId, version: before?.version ?? 0 },
      {
        onSuccess: (saved) => {
          trackLedger('ledger_mapping_changed', { kind: kind.toLowerCase() });
          showToast(t('hosted.ledgerBooks.mapped'), {
            tone: 'info',
            // A partner event's mapping has already posted what waited for it: there is nothing to put back.
            ...(undo ? { action: { label: t('hosted.ledgerBooks.undo'), onAction: () => put.mutate({ kind, key, accountId: before?.accountId ?? null, version: saved.version }, { onError: failed }) } } : {}),
          });
        },
        onError: failed,
      },
    );
  return { save, busy: put.isPending };
}
