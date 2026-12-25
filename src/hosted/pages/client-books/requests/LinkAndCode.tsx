import { useLanguage } from '../../../../lib/i18n/core';
import { Button } from '../../../../components/ui/Button';
import { CopyIcon, WhatsappIcon, WhatsappRtlIcon } from '../../../../components/icons/generated';
import type { DocumentRequestLink } from '../../../api/client';
import { useToast } from '../../../components/Toast';
import { spacedCode, whatsappInvite, type Language } from './requestRules';

/**
 * MUT-1850: the link and the code, shown once. They are only ever this component's props, held in the drawer's state:
 * never in the address, storage, a query or mutation cache, a log or an event.
 */
export function LinkAndCode({ link, phone, language }: { link: DocumentRequestLink; phone: string | null; language: Language }) {
  const { t, direction } = useLanguage();
  const showToast = useToast();
  const copy = async (text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      showToast(t('hosted.docRequests.copied'), { tone: 'info' });
    } catch {
      showToast(t('hosted.docRequests.notCopied'));
    }
  };
  const Whatsapp = direction === 'rtl' ? WhatsappRtlIcon : WhatsappIcon;
  return (
    <div className="hp-req-link" data-testid="request-link">
      <span className="hp-req-label">{t('hosted.docRequests.link')}</span>
      <div className="hp-req-copy">
        <bdi dir="ltr" data-testid="request-url">
          {link.url}
        </bdi>
        <Button type="button" variant="secondary" size="sm" onClick={() => void copy(link.url)} aria-label={t('hosted.docRequests.copyLink')}>
          <CopyIcon aria-hidden="true" /> {t('hosted.docRequests.copy')}
        </Button>
      </div>
      {phone && (
        <Button type="button" variant="secondary" onClick={() => window.open(whatsappInvite(phone, language, link.url), '_blank', 'noopener,noreferrer')}>
          <Whatsapp aria-hidden="true" /> {t('hosted.docRequests.whatsapp')}
        </Button>
      )}
      {link.code && (
        <>
          <span className="hp-req-label">{t('hosted.docRequests.code')}</span>
          <div className="hp-req-copy">
            <bdi dir="ltr" className="hp-req-code" data-testid="request-code">
              {spacedCode(link.code)}
            </bdi>
            <Button type="button" variant="secondary" size="sm" onClick={() => void copy(link.code!)} aria-label={t('hosted.docRequests.copyCode')}>
              <CopyIcon aria-hidden="true" /> {t('hosted.docRequests.copy')}
            </Button>
          </div>
        </>
      )}
    </div>
  );
}
