import { useRef, useState, type DragEvent, type ReactNode } from 'react';
import { Button } from '../../../components/ui/Button';
import { useLanguage } from '../../../lib/i18n/core';

/**
 * MUT-509 (AC2): Income › Invoices' drop strip: drop one or many PDFs and images, or Choose files. The upload list and
 * the plan notice sit under it (`children`). Disabled offline or while files go up.
 */
export const INVOICE_ACCEPT = 'application/pdf,image/jpeg,image/png,.pdf,.jpg,.jpeg,.png';

export function InvoiceDropStrip({ onFiles, disabled, hint, children }: { onFiles: (files: File[]) => void; disabled: boolean; hint?: string; children?: ReactNode }) {
  const { t } = useLanguage();
  const inputRef = useRef<HTMLInputElement>(null);
  const [over, setOver] = useState(false);
  const take = (files: File[]) => {
    if (!disabled && files.length > 0) onFiles(files);
  };
  const onDrop = (event: DragEvent) => {
    event.preventDefault();
    event.stopPropagation();
    setOver(false);
    take(Array.from(event.dataTransfer.files));
  };
  return (
    <section className="hp-invoice-strip">
      <div
        className={`hp-invoice-drop${over ? ' hp-invoice-drop-over' : ''}`}
        data-testid="invoice-drop"
        onDragOver={(event) => {
          event.preventDefault();
          if (!disabled) setOver(true);
        }}
        onDragLeave={() => setOver(false)}
        onDrop={onDrop}
      >
        <strong>{t('hosted.invoices.drop.label')}</strong>
        {hint && <span>{hint}</span>}
        <Button variant="primary" size="sm" onClick={() => inputRef.current?.click()} disabled={disabled}>
          {t('hosted.invoices.drop.choose')}
        </Button>
        <input
          ref={inputRef}
          type="file"
          multiple
          accept={INVOICE_ACCEPT}
          hidden
          aria-label={t('hosted.invoices.drop.input')}
          data-testid="invoice-input"
          onChange={(event) => {
            const files = Array.from(event.target.files ?? []);
            event.target.value = '';
            take(files);
          }}
        />
      </div>
      {children}
    </section>
  );
}
