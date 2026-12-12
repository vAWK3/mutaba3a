import { useEffect, useRef, useState } from 'react';
import { useLanguage } from '../../../lib/i18n/core';
import { useTp } from '../../../lib/i18n/plural';
import type { Currency, HostedProfile, WithoutBucketCurrency, WithoutDocumentItem } from '../../api/client';
import { trackBucketOpened } from '../../analytics/documentFirst';
import { bucketCount, bucketCurrency, bucketShown } from '../../data/documentFirst';
import { useWithoutDocument } from '../../data/documentFirstQueries';
import { useMarkNotForInvoice } from '../../data/documentsDueQueries';
import { useCanIssue } from '../../data/issuingAccess';
import { useCustomerDirectory } from '../../data/queries';
import { formatDay } from '../../format/dates';
import { AttachExternalInvoiceDrawer, type ExternalEntry } from '../AttachExternalInvoiceDrawer';
import { useToast } from '../Toast';
import { BucketDrawer, BucketItem } from './BucketDrawer';
import { BucketRow } from './BucketRow';

/**
 * MUT-1652 (MUT-1650 D9): Income's Without document, the row under Documents and its drawer, mirroring Expenses'
 * Without receipt. It holds money received marked not for invoice with no document (an Owed joins once paid, D14).
 * Attach invoice brings in one made elsewhere (MUT-647) and the row leaves; Needs a document takes the mark off (back to
 * To issue, or To attach where the profile issues elsewhere). No categories: income has none. Hidden while invoicing is
 * off (the read answers 404) or when empty.
 */
export interface WithoutDocumentProps {
  profile: HostedProfile;
  enabled: boolean;
  open: boolean;
  onOpen: () => void;
  onClose: () => void;
}

export function WithoutDocument({ profile, enabled, open, onOpen, onClose }: WithoutDocumentProps) {
  const { t } = useLanguage();
  const tp = useTp();
  const bucket = useWithoutDocument(profile.id, {}, enabled);
  const currencies = bucket.data?.currencies;
  const opened = useRef(false);
  useEffect(() => {
    if (open && bucketShown(currencies) && !opened.current) trackBucketOpened('income');
    opened.current = open && bucketShown(currencies);
  }, [open, currencies]);
  if (!bucketShown(currencies)) return null;
  return (
    <>
      <BucketRow kind="income" label={t('hosted.documentFirst.withoutDocument')} countText={tp('hosted.documentFirst.paymentsCount', bucketCount(currencies))} currencies={currencies} onOpen={onOpen} />
      {open && (
        <WithoutDocumentDrawer
          profile={profile}
          currencies={currencies}
          items={bucket.data?.items ?? []}
          hasMore={bucket.hasNextPage}
          loadingMore={bucket.isFetchingNextPage}
          onMore={() => void bucket.fetchNextPage()}
          onClose={onClose}
        />
      )}
    </>
  );
}

interface DrawerProps {
  profile: HostedProfile;
  currencies: WithoutBucketCurrency[];
  items: WithoutDocumentItem[];
  hasMore: boolean;
  loadingMore: boolean;
  onMore: () => void;
  onClose: () => void;
}

function WithoutDocumentDrawer({ profile, currencies, items, hasMore, loadingMore, onMore, onClose }: DrawerProps) {
  const { t, language } = useLanguage();
  const tp = useTp();
  const toast = useToast();
  const canAct = useCanIssue(profile);
  const names = useCustomerDirectory(profile.id);
  const mark = useMarkNotForInvoice(profile.id);
  const [asked, setAsked] = useState<Currency | undefined>(undefined);
  const [attach, setAttach] = useState<ExternalEntry | null>(null);
  const shown = bucketCurrency(currencies, asked) ?? currencies[0]!;
  const clientOf = (item: WithoutDocumentItem) => (item.customerId ? (names.data?.get(item.customerId)?.name ?? '—') : t('hosted.documentsDue.noClient'));
  const needsDocument = (item: WithoutDocumentItem) =>
    mark.mutate(
      { items: [{ kind: 'received', id: item.id }], value: false },
      { onSuccess: () => toast(t('hosted.documentsDue.rowBack'), { tone: 'info' }), onError: () => toast(t('hosted.documentsDue.markFailed')) },
    );

  if (attach) return <AttachExternalInvoiceDrawer profile={profile} entry={attach} existing={[]} onClose={() => setAttach(null)} />;
  const visible = items.filter((i) => i.currency === shown.currency);
  return (
    <BucketDrawer
      title={t('hosted.documentFirst.withoutDocument')}
      currencies={currencies}
      shown={shown}
      onCurrency={setAsked}
      countText={tp('hosted.documentFirst.paymentsCount', shown.count)}
      categories={null}
      listLabel={t('hosted.documentFirst.payments')}
      hasMore={hasMore}
      loadingMore={loadingMore}
      onMore={onMore}
      onClose={onClose}
    >
      {visible.map((item) => (
        <BucketItem
          key={item.id}
          testId={`bucket-income-${item.id}`}
          name={clientOf(item)}
          meta={`${item.number} · ${formatDay(item.date, language)}`}
          amount={item.amount}
          currency={item.currency}
          actions={
            canAct ? (
              <>
                <button
                  type="button"
                  className="hp-link-button press"
                  onClick={() => setAttach({ kind: 'RECEIVED', id: item.id, client: clientOf(item), amount: item.amount, currency: item.currency })}
                  data-testid="bucket-attach-invoice"
                >
                  {t('hosted.documentFirst.attachInvoice')}
                </button>
                <button type="button" className="hp-link-button press" disabled={mark.isPending} onClick={() => needsDocument(item)} data-testid="bucket-needs-document">
                  {t('hosted.documentFirst.needsDocument')}
                </button>
              </>
            ) : null
          }
        />
      ))}
    </BucketDrawer>
  );
}
