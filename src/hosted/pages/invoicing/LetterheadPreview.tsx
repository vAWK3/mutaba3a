import { useEffect, useState } from 'react';
import { LOADER_DELAY_MS } from '../../../components/brand/BrandLoader';
import { Button } from '../../../components/ui/Button';
import { SegmentedControl } from '../../../components/ui/SegmentedControl';
import { CloseIcon } from '../../../components/icons/generated';
import { useT } from '../../../lib/i18n/core';
import { useMediaQuery } from '../../../lib/motion/mediaQuery';
import { api, type LetterheadPreviewRequest } from '../../api/client';
import { trackLetterhead } from '../../analytics/portalAnalytics';
import { PdfPages } from '../../components/PdfPages';
import { accentOfChoice, previewBodyOf, SAMPLES, useDebounced, PREVIEW_DEBOUNCE_MS, type LetterheadChoice, type Sample } from './letterheadAccents';
import './letterheadDesign.css';

const PHONE_QUERY = '(max-width: 720px)';
const SAMPLE_KEY: Record<Sample, 'inv' | 'rcpt' | 'req'> = { TAX_INVOICE: 'inv', RECEIPT: 'rcpt', PAYMENT_REQUEST: 'req' };

/**
 * MUT-1615: the real PDF a document would print, drawn on the page as the letterhead is chosen (the server renders it
 * with the unsaved choices over a fixed sample; the page is drawn with the same pdf.js component as an issued document).
 * `imagesKey` changes when the logo, signature or stamp changes, so the saved images are drawn again. At phone width a
 * tap opens it full screen.
 */
export function LetterheadPreview({
  profileId,
  choice,
  imagesKey,
  pageLayout,
  onPageCount,
}: {
  profileId: string;
  choice: LetterheadChoice;
  imagesKey: string;
  /** MUT-2107: the unsaved page layout to draw (the Page and font editor); absent = the saved one. Changes the words and the events of the preview. */
  pageLayout?: NonNullable<LetterheadPreviewRequest['pageLayout']>;
  onPageCount?: (pages: number | null) => void;
}) {
  const t = useT();
  const phone = useMediaQuery(PHONE_QUERY);
  const [sample, setSample] = useState<Sample>('TAX_INVOICE');
  const [full, setFull] = useState(false);
  const settledLayout = useDebounced(pageLayout, PREVIEW_DEBOUNCE_MS);
  const settled = useDebounced(choice, PREVIEW_DEBOUNCE_MS);
  const body: LetterheadPreviewRequest = { ...previewBodyOf(settled, sample), ...(settledLayout ? { pageLayout: settledLayout } : {}) };
  const messages = pageLayout ? { failed: 'hosted.pageLayout.previewFailed', retry: 'hosted.pageLayout.retry' } : undefined;
  const staleDelayMs = pageLayout ? LOADER_DELAY_MS : 0;
  const label = t('hosted.invoicing.design.previewLabel', {
    style: t(`hosted.invoicing.defaults.styles.${settled.style}`),
    colour: t(`hosted.invoicing.design.colours.${accentOfChoice(settled.style, settled.accent)}`),
    sample: t(`hosted.invoicing.design.sample.${SAMPLE_KEY[sample]}`),
  });
  const queryKey = [profileId, 'letterhead', body, imagesKey] as const;
  const fetchPdf = (signal?: AbortSignal) => api.letterheadPreviewPdf(profileId, body, signal);

  useEffect(() => {
    if (!full) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setFull(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [full]);

  const open = phone
    ? () => {
        if (pageLayout) trackLetterhead('letterhead_preview_opened', { source: 'page_layout' });
        else trackLetterhead('letterhead_preview_opened');
        setFull(true);
      }
    : undefined;

  return (
    <div className="hp-design-preview" data-testid="letterhead-preview">
      <SegmentedControl
        ariaLabel={t('hosted.invoicing.design.preview')}
        value={sample}
        options={SAMPLES.map((value) => ({ value, label: t(`hosted.invoicing.design.sample.${SAMPLE_KEY[value]}`) }))}
        onChange={setSample}
      />
      <div className="hp-design-preview-card">
        <PdfPages queryKey={queryKey} fetchPdf={fetchPdf} label={label} onOpen={open} keepPrevious staleDelayMs={staleDelayMs} onPageCount={onPageCount} messages={messages} />
      </div>
      {full && (
        <div className="hp-preview-full" role="dialog" aria-modal="true" aria-label={label} data-testid="letterhead-preview-full">
          <div className="hp-preview-full-bar">
            <Button type="button" variant="ghost" aria-label={t('hosted.invoicing.design.close')} onClick={() => setFull(false)}>
              <CloseIcon size={20} />
            </Button>
          </div>
          <div className="hp-preview-full-body">
            <PdfPages queryKey={queryKey} fetchPdf={fetchPdf} label={label} keepPrevious staleDelayMs={staleDelayMs} messages={messages} />
          </div>
        </div>
      )}
    </div>
  );
}
