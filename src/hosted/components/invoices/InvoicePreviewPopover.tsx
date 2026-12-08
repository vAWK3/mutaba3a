import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { BrandLoader } from '../../../components/brand/BrandLoader';
import { useLanguage } from '../../../lib/i18n/core';
import type { IncomeInvoice } from '../../api/client';
import { useIncomeInvoiceFile } from '../../data/incomeInvoiceQueries';

/**
 * MUT-509 (§5.3): the original of a sheet row, beside its Document cell on hover (300 ms) or focus. The inline URL is
 * asked for only then, and cached until a minute before it expires. Checking, removed and failed say so. Escape closes.
 * The trigger is described by the popover while it shows, as `TruncatedTitle` is.
 */
const PREVIEW_HOVER_MS = 300;

export function InvoicePreviewTrigger({ profileId, item, children, onOpen }: { profileId: string; item: Pick<IncomeInvoice, 'id' | 'filename' | 'mimeType'>; children: ReactNode; onOpen?: () => void }) {
  const [open, setOpen] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const id = useId();
  const clear = () => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
  };
  useEffect(() => clear, []);
  const close = () => {
    clear();
    setOpen(false);
  };
  return (
    <span className="hp-invoice-preview-anchor">
      <button
        type="button"
        className="row-link press hp-invoice-doc"
        aria-describedby={open ? id : undefined}
        onClick={onOpen}
        onFocus={() => setOpen(true)}
        onBlur={close}
        onMouseEnter={() => {
          clear();
          timer.current = setTimeout(() => setOpen(true), PREVIEW_HOVER_MS);
        }}
        onMouseLeave={close}
        onKeyDown={(event) => {
          if (event.key === 'Escape' && open) {
            event.stopPropagation();
            close();
          }
        }}
      >
        {children}
      </button>
      {open && <InvoicePreviewPopover id={id} profileId={profileId} item={item} />}
    </span>
  );
}

function InvoicePreviewPopover({ id, profileId, item }: { id: string; profileId: string; item: Pick<IncomeInvoice, 'id' | 'filename' | 'mimeType'> }) {
  const { t } = useLanguage();
  const file = useIncomeInvoiceFile(profileId, item.id, 'inline');
  const label = t('hosted.invoices.preview.label', { name: item.filename });
  const url = file.data?.url;
  return (
    <div role="tooltip" id={id} className="hp-invoice-preview">
      {file.state === 'ready' && url ? (
        item.mimeType === 'application/pdf' ? (
          <iframe src={url} title={label} />
        ) : (
          <img src={url} alt={label} title={label} />
        )
      ) : file.state === 'loading' ? (
        <BrandLoader size={40} />
      ) : (
        <p className="hp-muted">{t(`hosted.invoices.preview.${file.state}`)}</p>
      )}
    </div>
  );
}
