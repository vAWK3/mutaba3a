import { useState } from 'react';
import { Button } from '../../../components/ui/Button';
import { SegmentedTabs } from '../../../components/filters/SegmentedTabs';
import { useLanguage } from '../../../lib/i18n/core';
import { useTp } from '../../../lib/i18n/plural';
import { WhatsappIcon, WhatsappRtlIcon } from '../../../components/icons/generated';
import { ApiError, type BusinessPaperRow } from '../../api/client';
import { trackPaperShared } from '../../analytics/businessPaperAnalytics';
import { DEFAULT_LINK_DAYS, mailShareUrl, paperLabel, whatsappShareUrl, type LinkDays, type ShareChannel } from '../../data/paperRules';
import { useCreatePaperLink } from '../../data/paperQueries';
import { useOnline } from '../../data/useOnline';
import { Drawer } from '../Drawer';
import { useToast } from '../Toast';
import './papers.css';

/** The days offered in this order on screen: 1, 7, 30 (7 is picked). */
const DAY_OPTIONS: readonly LinkDays[] = [1, 7, 30];

/**
 * MUT-2224 (W3 final): share one paper. Pick how long the link works (7 days unless changed), then a channel: the link
 * is made at the tap and handed to WhatsApp, the mail app or the clipboard. One paper per link.
 */
export function PaperShareDrawer({ profileId, row, onClose }: { profileId: string; row: BusinessPaperRow; onClose: () => void }) {
  const { t, language, direction } = useLanguage();
  const tp = useTp();
  const showToast = useToast();
  const online = useOnline();
  const [days, setDays] = useState<LinkDays>(DEFAULT_LINK_DAYS);
  const create = useCreatePaperLink(profileId);
  const label = paperLabel(row, language);

  const share = (channel: ShareChannel) => {
    // The window opens in this tap (a popup blocker lets only that through); the link follows it.
    const popup = channel === 'whatsapp' ? window.open('', '_blank') : null;
    if (popup) popup.opener = null;
    create.mutate(
      { kind: row.kind, days },
      {
        onSuccess: async (link) => {
          trackPaperShared({ kind: row.kind, days, channel });
          if (channel === 'whatsapp' && popup) popup.location.href = whatsappShareUrl(label, link.url);
          else if (channel === 'email') window.location.href = mailShareUrl(label, link.url);
          else if (channel === 'copy') {
            await navigator.clipboard?.writeText(link.url);
            showToast(t('hosted.papers.linkCopied'), { tone: 'info' });
          }
          onClose();
        },
        onError: (error) => {
          popup?.close();
          const capped = error instanceof ApiError && error.status === 409 && JSON.stringify(error.details ?? '').includes('LINK_CAP');
          showToast(capped ? t('hosted.papers.linkCap') : t('hosted.papers.linkErr'));
        },
      },
    );
  };

  const busy = create.isPending || !online;
  return (
    <Drawer title={t('hosted.papers.shareTitle', { paper: label })} onClose={onClose} closeLabel={t('common.close')}>
      <div className="hp-paper-share" data-testid="paper-share">
        <SegmentedTabs<LinkDays> label={t('hosted.papers.linkFor')} options={DAY_OPTIONS.map((value) => ({ value, label: tp('hosted.papers.days', value) }))} value={days} onChange={setDays} />
        <div className="hp-paper-channels" role="group" aria-label={t('hosted.papers.channelGroup')}>
          <Button type="button" onClick={() => share('whatsapp')} disabled={busy} data-testid="paper-share-whatsapp">
            {direction === 'rtl' ? <WhatsappRtlIcon size={20} /> : <WhatsappIcon size={20} />}
            {t('hosted.papers.whatsapp')}
          </Button>
          <Button type="button" variant="secondary" onClick={() => share('email')} disabled={busy} data-testid="paper-share-mail">
            {t('hosted.papers.mail')}
          </Button>
          <Button type="button" variant="secondary" onClick={() => share('copy')} disabled={busy} data-testid="paper-share-copy">
            {t('hosted.papers.copyLink')}
          </Button>
        </div>
      </div>
    </Drawer>
  );
}
