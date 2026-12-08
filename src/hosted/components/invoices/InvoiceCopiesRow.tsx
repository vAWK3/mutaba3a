import { useState } from 'react';
import { Button } from '../../../components/ui/Button';
import { useLanguage } from '../../../lib/i18n/core';
import { copyToClipboard } from '../../../lib/utils';
import { trackPortal } from '../../analytics/portalAnalytics';
import type { InvoicesPageSearch } from '../../data/filters';
import { isInboxOff } from '../../data/incomeInvoiceQueries';
import { useCopiesMayShow, useInvoiceCopies } from '../../data/invoiceCopiesQueries';
import { useProfile } from '../../session/me';
import { InvoiceCopiesDrawer } from './InvoiceCopiesDrawer';

/**
 * MUT-1297 (ADR-458, design B): the one row at the top of Income › Invoices. «عنوان النسخ» and the address (left to
 * right in any language) are one button that opens the drawer; Copy beside it. Off reads «عنوان النسخ · متوقف» with no
 * Copy. Nothing renders where `/v1/me` doesn't name `invoice_copies`, or before a writer has made the address.
 * The drawer's open state is `?copies=1`, as `?invoice=` is the review drawer's.
 */
export interface InvoiceCopiesRowProps {
  search: InvoicesPageSearch;
  setSearch: (next: InvoicesPageSearch) => void;
}

export function InvoiceCopiesRow({ search, setSearch }: InvoiceCopiesRowProps) {
  const profile = useProfile();
  const mayShow = useCopiesMayShow(profile);
  const copies = useInvoiceCopies(profile.id, mayShow);
  if (!mayShow || !copies.data || (copies.isError && isInboxOff(copies.error))) return null;
  const { address, enabled } = copies.data;
  const open = () => setSearch({ ...search, copies: 1, invoice: undefined });
  return (
    <>
      {address && <Row address={address} enabled={enabled} onOpen={open} />}
      {search.copies && (
        <InvoiceCopiesDrawer
          profileId={profile.id}
          onClose={() => setSearch({ ...search, copies: undefined })}
          onOpenItem={(id) => setSearch({ ...search, copies: undefined, invoice: id })}
        />
      )}
    </>
  );
}

function Row({ address, enabled, onOpen }: { address: string; enabled: boolean; onOpen: () => void }) {
  const { t } = useLanguage();
  const [state, setState] = useState<'idle' | 'copied' | 'failed'>('idle');
  async function copy() {
    const ok = await copyToClipboard(address);
    setState(ok ? 'copied' : 'failed');
    if (ok) void trackPortal('invoice_copies_address_copied', { place: 'row' });
  }
  return (
    <section className={`hp-invoice-copies${enabled ? '' : ' hp-invoice-copies-off'}`} aria-label={t('hosted.invoiceCopies.title')} data-copies={enabled ? 'on' : 'off'}>
      <button type="button" className="hp-invoice-copies-open" onClick={onOpen}>
        {enabled ? (
          <>
            <span className="hp-invoice-copies-label">{t('hosted.invoiceCopies.title')}</span>{' '}
            <bdi dir="ltr" className="hp-invoice-copies-address">
              {address}
            </bdi>
          </>
        ) : (
          <span className="hp-invoice-copies-label">{t('hosted.invoiceCopies.off')}</span>
        )}
      </button>
      {enabled && (
        <Button type="button" variant="secondary" size="sm" onClick={() => void copy()}>
          {t('hosted.copyField.copy')}
        </Button>
      )}
      <span className="sr-only" role="status" aria-live="polite">
        {state === 'copied' ? t('hosted.copyField.copied') : state === 'failed' ? t('hosted.copyField.failed') : ''}
      </span>
    </section>
  );
}
