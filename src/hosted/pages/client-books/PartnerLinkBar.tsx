import { useCallback, useEffect, useRef, useState } from 'react';
import { Button } from '../../../components/ui/Button';
import { useLanguage } from '../../../lib/i18n/core';
import { useMediaQuery } from '../../../lib/motion/mediaQuery';
import { copyToClipboard } from '../../../lib/utils';
import type { PartnerLink } from '../../api/client';
import { trackPartnerLinkCopied, type PartnerLinkMethod } from '../../analytics/portalAnalytics';
import { PartnerQrOverlay } from './PartnerQrOverlay';
import { COPIED_MS, copyShortcut } from './partnerRules';

/** The share sheet replaces Copy message at the phone width (refined A). */
const PHONE_QUERY = '(max-width: 600px)';

type CopyState = 'idle' | 'copied' | 'blocked';

/**
 * MUT-583 F2: the link card. The URL field (tapping it copies), Copy link (primary), QR code (full screen), and Copy
 * message on desktop or Share at 375 (`navigator.share` with the message; without it, Copy message). Each copy confirms
 * on the pressed button itself ("✓ Copied", 1.6 s) and through one aria-live region; there is no toast. When the
 * clipboard is blocked the URL is selected and the button says "Press Ctrl+C" (Cmd on a Mac).
 */
export function PartnerLinkBar({ link }: { link: PartnerLink }) {
  const { t } = useLanguage();
  const isPhone = useMediaQuery(PHONE_QUERY);
  const fieldRef = useRef<HTMLInputElement>(null);
  const qrButtonRef = useRef<HTMLButtonElement>(null);
  const [linkState, setLinkState] = useState<CopyState>('idle');
  const [messageState, setMessageState] = useState<CopyState>('idle');
  const [announce, setAnnounce] = useState('');
  const [qrFrom, setQrFrom] = useState<DOMRect | null | undefined>(undefined);
  const message = t('hosted.partner.message', { link: link.url });
  const canShare = isPhone && typeof navigator !== 'undefined' && typeof navigator.share === 'function';
  const shortcut = typeof navigator !== 'undefined' ? copyShortcut(navigator.platform || navigator.userAgent) : 'Ctrl';

  const closeQr = useCallback(() => {
    setQrFrom(undefined);
    qrButtonRef.current?.focus();
  }, []);
  useResetAfter(linkState, setLinkState);
  useResetAfter(messageState, setMessageState);

  async function copy(text: string, method: PartnerLinkMethod, set: (state: CopyState) => void) {
    if (await copyToClipboard(text)) {
      set('copied');
      setAnnounce(t('hosted.partner.copied'));
      trackPartnerLinkCopied(method);
      return;
    }
    fieldRef.current?.select();
    set('blocked');
  }

  async function share() {
    try {
      await navigator.share({ text: message });
      trackPartnerLinkCopied('share');
    } catch {
      // Cancelled or refused: nothing to undo, the sheet just closed.
    }
  }

  const label = (state: CopyState, idle: string) => (state === 'copied' ? `✓ ${t('hosted.partner.copied')}` : state === 'blocked' ? t('hosted.partner.copyManual', { key: shortcut }) : idle);

  return (
    <section className="hp-card hp-partner-link" aria-labelledby="hp-partner-link-title" data-testid="partner-link">
      <h2 id="hp-partner-link-title">{t('hosted.partner.yourLink')}</h2>
      <input
        ref={fieldRef}
        className="hp-partner-link-field"
        dir="ltr"
        readOnly
        value={link.url}
        aria-label={t('hosted.partner.yourLink')}
        onClick={() => void copy(link.url, 'copy', setLinkState)}
      />
      <div className="hp-partner-link-actions">
        <Button type="button" className={linkState === 'copied' ? 'hp-copied' : undefined} onClick={() => void copy(link.url, 'copy', setLinkState)}>
          {label(linkState, t('hosted.partner.copy'))}
        </Button>
        {link.qrSvg && (
          <Button
            ref={qrButtonRef}
            type="button"
            variant="secondary"
            onClick={() => {
              setQrFrom(qrButtonRef.current?.getBoundingClientRect() ?? null);
              trackPartnerLinkCopied('qr');
            }}
          >
            {t('hosted.partner.qr')}
          </Button>
        )}
        {canShare ? (
          <Button type="button" variant="secondary" onClick={() => void share()}>
            {t('hosted.partner.share')}
          </Button>
        ) : (
          <Button type="button" variant="secondary" className={messageState === 'copied' ? 'hp-copied' : undefined} onClick={() => void copy(message, 'copy', setMessageState)}>
            {label(messageState, t('hosted.partner.copyMessage'))}
          </Button>
        )}
      </div>
      <span className="sr-only" aria-live="polite">
        {announce}
      </span>
      {qrFrom !== undefined && link.qrSvg && (
        <PartnerQrOverlay
          svg={link.qrSvg}
          code={link.code}
          origin={qrFrom}
          onClose={closeQr}
        />
      )}
    </section>
  );
}

/** A confirmed or blocked button goes back to its label after 1.6 s. */
function useResetAfter(state: CopyState, set: (state: CopyState) => void) {
  useEffect(() => {
    if (state === 'idle') return;
    const timer = setTimeout(() => set('idle'), COPIED_MS);
    return () => clearTimeout(timer);
  }, [state, set]);
}
