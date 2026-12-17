import { useState } from 'react';
import { Button } from '../../../components/ui/Button';
import { useLanguage } from '../../../lib/i18n/core';
import type { HostedProfile, IncomeInvoice } from '../../api/client';
import { useIncomeInvoiceList, useInvoiceInboxAvailability } from '../../data/incomeInvoiceQueries';
import { useInvoiceFiles, type UploadRow } from '../../data/useInvoiceFiles';
import { useOnline } from '../../data/useOnline';
import { useWritableFor } from '../../session/me';
import { Drawer } from '../Drawer';
import { PlanLimitNotice } from '../PlanLimitNotice';
import { InvoiceDropStrip } from './InvoiceDropStrip';
import { InvoiceReviewDrawer } from './InvoiceReviewDrawer';
import { InvoiceUploadList } from './InvoiceUploadList';
import './invoices.css';

/**
 * MUT-1941 (epic MUT-1928, option A): the ✦ corner's Invoice tile. A drawer over the current page (`?addInvoices=1`) that
 * hosts the Invoices page's own drop strip and upload list (`useInvoiceFiles`, no new upload code). Once every file is
 * read, Review hands the batch to the wide review drawer; Approve and next walks it; closing leaves the rest in To review.
 * Opens nothing where the invoice inbox is off for the profile (the Invoices page's gate) or the profile is read-only.
 */

export function AddInvoicesDrawer({ profile, onClose }: { profile: HostedProfile; onClose: () => void }) {
  const { availability } = useInvoiceInboxAvailability(profile);
  const writable = useWritableFor(profile);
  if (availability !== 'on' || !writable) return null;
  return <AddInvoices profile={profile} onClose={onClose} />;
}

/** A row's invoice is ready to review once the scan answered and the reading ended (Read, or not read: typed by hand). */
const reviewable = (item: IncomeInvoice | undefined): boolean => item !== undefined && item.scanStatus !== 'PENDING' && (item.reading === 'done' || item.reading === 'failed');

/** The batch to walk: the ids of this drop's rows that are ready, in drop order; `settled` once nothing is still on its way. */
export function batchOf(rows: UploadRow[], items: IncomeInvoice[]): { ids: string[]; settled: boolean } {
  const byId = new Map(items.map((item) => [item.id, item]));
  const ids: string[] = [];
  let settled = true;
  for (const row of rows) {
    if (row.state === 'failed') continue;
    if (row.id && reviewable(byId.get(row.id))) ids.push(row.id);
    else settled = false;
  }
  return { ids, settled };
}

function AddInvoices({ profile, onClose }: { profile: HostedProfile; onClose: () => void }) {
  const { t } = useLanguage();
  const online = useOnline();
  const files = useInvoiceFiles(profile.id);
  const list = useIncomeInvoiceList(profile.id, 'to-review');
  const items = list.list?.items ?? [];
  const [walk, setWalk] = useState<{ current: string; queue: { id: string }[] } | null>(null);
  const batch = batchOf(files.rows, items);

  if (walk) {
    return (
      <InvoiceReviewDrawer
        id={walk.current}
        initial={items.find((item) => item.id === walk.current)}
        queue={walk.queue}
        batch
        onNavigate={(id) => setWalk({ ...walk, current: id })}
        onClose={onClose}
      />
    );
  }
  return (
    <Drawer
      title={t('hosted.special.invoice.name')}
      onClose={onClose}
      closeLabel={t('common.close')}
      footer={
        <div className="drawer-footer-right">
          <Button type="button" variant="primary" disabled={!batch.settled || batch.ids.length === 0 || files.uploading} onClick={() => setWalk({ current: batch.ids[0]!, queue: batch.ids.map((id) => ({ id })) })}>
            {t('hosted.review.action.open')}
          </Button>
        </div>
      }
    >
      <InvoiceDropStrip onFiles={(dropped) => void files.onFiles(dropped)} disabled={!online || files.uploading} hint={online ? undefined : t('hosted.statements.offline')}>
        {files.planLimit && <PlanLimitNotice limit={files.planLimit} onContinue={files.continueWithGift} continuing={files.acceptingGift} />}
        <InvoiceUploadList rows={files.rows} items={items} onRetry={(key) => void files.retry(key)} />
      </InvoiceDropStrip>
    </Drawer>
  );
}
