import { useLanguage } from '../../../lib/i18n/core';
import { useTp } from '../../../lib/i18n/plural';
import type { Currency, HostedProfile, WithoutBucketCurrency, WrittenOffItem } from '../../api/client';
import { trackWriteOffUndone } from '../../analytics/writeOff';
import { bucketCount, bucketCurrency, bucketShown } from '../../data/documentFirst';
import { useCustomerDirectory } from '../../data/queries';
import { useUndoWriteOff, useWrittenOff } from '../../data/writeOffQueries';
import { formatDay } from '../../format/dates';
import { useState } from 'react';
import { useToast } from '../Toast';
import { BucketDrawer, BucketItem } from './BucketDrawer';
import { BucketRow } from './BucketRow';

/**
 * MUT-1662 (option B): Written off, the last row of the Owed list and its drawer, the pattern of MUT-1650's Without
 * document: the totals per currency (never summed across currencies, ADR-004), then each item with Undo write-off.
 * Hidden when nothing is written off.
 */
export interface WrittenOffProps {
  profile: HostedProfile;
  /** Whether the profile takes writes now: Undo shows only then. */
  writable: boolean;
  open: boolean;
  onOpen: () => void;
  onClose: () => void;
}

export function WrittenOff({ profile, writable, open, onOpen, onClose }: WrittenOffProps) {
  const { t } = useLanguage();
  const tp = useTp();
  const bucket = useWrittenOff(profile.id, true);
  const currencies = bucket.data?.currencies;
  if (!bucketShown(currencies)) return null;
  return (
    <>
      <BucketRow kind="written-off" label={t('hosted.writeOff.row')} countText={tp('hosted.writeOff.count', bucketCount(currencies))} currencies={currencies} onOpen={onOpen} />
      {open && (
        <WrittenOffDrawer
          profile={profile}
          currencies={currencies}
          items={bucket.data?.items ?? []}
          hasMore={bucket.hasNextPage}
          loadingMore={bucket.isFetchingNextPage}
          onMore={() => void bucket.fetchNextPage()}
          writable={writable}
          onClose={onClose}
        />
      )}
    </>
  );
}

interface DrawerProps {
  profile: HostedProfile;
  currencies: WithoutBucketCurrency[];
  items: WrittenOffItem[];
  hasMore: boolean;
  loadingMore: boolean;
  onMore: () => void;
  writable: boolean;
  onClose: () => void;
}

function WrittenOffDrawer({ profile, currencies, items, hasMore, loadingMore, onMore, writable, onClose }: DrawerProps) {
  const { t, language } = useLanguage();
  const tp = useTp();
  const toast = useToast();
  const names = useCustomerDirectory(profile.id);
  const undo = useUndoWriteOff(profile.id);
  const [asked, setAsked] = useState<Currency | undefined>(undefined);
  const shown = bucketCurrency(currencies, asked) ?? currencies[0]!;
  const visible = items.filter((i) => i.currency === shown.currency);
  const undoItem = (item: WrittenOffItem) =>
    undo.mutate(
      { receivableId: item.id, idempotencyKey: crypto.randomUUID() },
      { onSuccess: () => trackWriteOffUndone('undo'), onError: () => toast(t('hosted.writeOff.failed')) },
    );
  return (
    <BucketDrawer
      title={t('hosted.writeOff.row')}
      currencies={currencies}
      shown={shown}
      onCurrency={setAsked}
      countText={tp('hosted.writeOff.count', shown.count)}
      categories={null}
      listLabel={t('hosted.writeOff.items')}
      hasMore={hasMore}
      loadingMore={loadingMore}
      onMore={onMore}
      onClose={onClose}
    >
      {visible.map((item) => (
        <BucketItem
          key={item.id}
          testId={`bucket-written-off-${item.id}`}
          name={names.data?.get(item.customerId)?.name ?? '—'}
          meta={[item.number, item.date ? formatDay(item.date, language) : null, item.taxInvoiceNumber !== null ? t('hosted.writeOff.taxInvoiceNo', { number: String(item.taxInvoiceNumber) }) : null, item.reason].filter(Boolean).join(' · ')}
          amount={item.amount}
          currency={item.currency}
          actions={
            writable ? (
              <button type="button" className="hp-link-button press" disabled={undo.isPending} onClick={() => undoItem(item)} data-testid="written-off-undo">
                {t('hosted.writeOff.undoItem')}
              </button>
            ) : null
          }
        />
      ))}
    </BucketDrawer>
  );
}
