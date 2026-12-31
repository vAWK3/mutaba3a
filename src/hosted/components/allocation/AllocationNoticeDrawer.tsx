import { useState } from 'react';
import { Button } from '../../../components/ui/Button';
import { useLanguage } from '../../../lib/i18n/core';
import type { DownloadFlow } from '../../data/useDownloadFlow';
import { useOnline } from '../../data/useOnline';
import { formatDay } from '../../format/dates';
import { formatDecimal } from '../../format/DecimalAmount';
import { Drawer } from '../Drawer';
import { AllocationNumberForm } from './AllocationNumberForm';

const FORM = 'hp-allocation-notice';

/**
 * MUT-2799 (option C): before a download or a send, the chosen documents without an allocation number, each with Add
 * number, and "anyway". Once the last of them has one, the button is the plain Download or Send.
 */
export function AllocationNoticeDrawer({ profileId, flow, count, onShowAll }: { profileId: string; flow: DownloadFlow; count: number; onShowAll?: (() => void) | undefined }) {
  const { t, language } = useLanguage();
  const online = useOnline();
  const [adding, setAdding] = useState<string | null>(null);
  const allocation = flow.check?.allocation;
  if (!flow.pending || !allocation) return null;
  const { items, total, requestUrl } = allocation;
  const sending = flow.pending.act === 'send';
  const open = items.find((item) => item.id === adding);
  const go = items.length === 0
    ? sending ? t('hosted.issue.list.send', { n: String(count) }) : t('hosted.issue.list.download')
    : sending ? t('hosted.msg.check.sendAnyway') : t('hosted.copies.downloadAnyway');

  return (
    <Drawer
      title={t('hosted.copies.lackOf', { m: String(items.length), n: String(count) })}
      onClose={flow.cancel}
      closeLabel={t('common.close')}
      footer={
        <>
          <Button variant="secondary" onClick={flow.cancel}>
            {t('common.cancel')}
          </Button>
          {open ? (
            <Button key="save" type="submit" form={FORM} disabled={!online} data-testid="allocation-save">
              {t('common.save')}
            </Button>
          ) : (
            <Button key="go" type="button" onClick={flow.anyway} disabled={!online} data-testid="allocation-anyway">
              {go}
            </Button>
          )}
        </>
      }
    >
      <ul className="hp-alloc-list">
        {items.map((item) => {
          const title = `${t(`hosted.issue.types.${item.docType}`)} ${item.number}`;
          return (
            <li key={item.id} className="hp-alloc-card">
              <div className="hp-alloc-card-head">
                <span className="hp-alloc-doc">
                  <strong>{title}</strong>
                  <span className="hp-muted">
                    <bdi>{item.customerName}</bdi> · {formatDay(item.documentDate, language)}
                  </span>
                </span>
                <span className="hp-alloc-amount">{formatDecimal(item.net, item.currency, language)}</span>
                {open?.id === item.id ? (
                  <button type="button" className="hp-alloc-close press" aria-label={t('common.close')} onClick={() => setAdding(null)}>
                    ✕
                  </button>
                ) : (
                  <Button type="button" variant="secondary" size="sm" onClick={() => setAdding(item.id)} data-testid="allocation-add">
                    {t('hosted.copies.addNumber')}
                  </Button>
                )}
              </div>
              {open?.id === item.id && <AllocationNumberForm profileId={profileId} item={item} requestUrl={requestUrl} formId={FORM} onSaved={() => setAdding(null)} />}
            </li>
          );
        })}
      </ul>
      {onShowAll && total > 0 && (
        <button
          type="button"
          className="hp-link-button press"
          onClick={() => {
            flow.cancel();
            onShowAll();
          }}
          data-testid="allocation-show-all"
        >
          {`${t('hosted.expenses.allocation.badge')} · ${total}`}
        </button>
      )}
    </Drawer>
  );
}
