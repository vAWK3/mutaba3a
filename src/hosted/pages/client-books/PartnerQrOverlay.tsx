/* eslint-disable react-refresh/only-export-components -- shared helpers kept beside their component */
import { useEffect, useRef, type CSSProperties } from 'react';
import { createPortal } from 'react-dom';
import { Button } from '../../../components/ui/Button';
import { useLanguage } from '../../../lib/i18n/core';
import { trackPartnerLinkCopied } from '../../analytics/portalAnalytics';
import { qrFileName } from './partnerRules';

/** The PNG's side for print, in px (the SVG scales without loss; this is only the raster). */
const PNG_SIDE = 1024;
/** The white plate around the code, as a share of the side: a QR needs a quiet zone to scan, in dark mode too. */
const PLATE = 0.08;

/**
 * MUT-583 F2: the QR code full screen, for the client in front of him to scan. It grows from the QR button and shrinks
 * back into it (transform-origin = the button's centre; reduced motion cross-fades, in CSS). Esc and Close shut it and
 * hand focus back to the button. The code keeps a white plate in both themes (apple-design #13). Download QR saves a
 * PNG for print (event method `download`); the SVG comes from the server (`link.qrSvg`).
 */
export function PartnerQrOverlay({ svg, code, origin, onClose }: { svg: string; code: string; origin: DOMRect | null; onClose: () => void }) {
  const { t } = useLanguage();
  const closeRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    closeRef.current?.focus();
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  const style = origin ? ({ '--qr-origin-x': `${origin.left + origin.width / 2}px`, '--qr-origin-y': `${origin.top + origin.height / 2}px` } as CSSProperties) : undefined;
  return createPortal(
    <div className="hp-partner-qr" role="dialog" aria-modal="true" aria-label={t('hosted.partner.qr')} style={style} data-testid="partner-qr">
      <div className="hp-partner-qr-plate" role="img" aria-label={t('hosted.partner.qr')} dangerouslySetInnerHTML={{ __html: svg }} />
      <div className="hp-partner-qr-actions">
        <Button type="button" onClick={() => void downloadQr(svg, code)}>
          {t('hosted.partner.downloadQr')}
        </Button>
        <Button ref={closeRef} type="button" variant="secondary" onClick={onClose}>
          {t('hosted.partner.close')}
        </Button>
      </div>
    </div>,
    document.body,
  );
}

/** Draws the SVG on a white plate and saves it as a PNG. No library: the browser rasterises the server's SVG. */
export async function downloadQr(svg: string, code: string): Promise<void> {
  const image = new Image();
  image.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
  await image.decode();
  const canvas = document.createElement('canvas');
  canvas.width = PNG_SIDE;
  canvas.height = PNG_SIDE;
  const context = canvas.getContext('2d');
  if (!context) return;
  const plate = getComputedStyle(document.documentElement).getPropertyValue('--qr-plate').trim();
  if (plate) {
    context.fillStyle = plate;
    context.fillRect(0, 0, PNG_SIDE, PNG_SIDE);
  }
  const pad = Math.round(PNG_SIDE * PLATE);
  context.imageSmoothingEnabled = false;
  context.drawImage(image, pad, pad, PNG_SIDE - 2 * pad, PNG_SIDE - 2 * pad);
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'));
  if (!blob) return;
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = qrFileName(code);
  anchor.click();
  setTimeout(() => URL.revokeObjectURL(url), 0);
  trackPartnerLinkCopied('download');
}
