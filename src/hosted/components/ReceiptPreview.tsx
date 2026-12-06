import { useRef, useState } from "react";
import { useLanguage } from "../../lib/i18n/core";
import { BrandLoader } from "../../components/brand/BrandLoader";
import { api, type ExpenseReceipt } from "../api/client";
import { downloadNavigator } from "../data/download";
import { useIncomeInvoiceFile } from "../data/incomeInvoiceQueries";
import { useReceiptDownload } from "../data/receiptQueries";
import { useToast } from "./Toast";

/**
 * A receipt's original, large (MUT-260 D2, D3, layout B): an image with Fit / Actual size, or a PDF in an iframe,
 * plus "Open full size" in a new tab. A12: only the PDF and Open full size ask for an inline URL (an iframe or a new
 * tab would otherwise save the file); an image shows from the same attachment URL as its gallery card, so the bytes
 * the card loaded are reused. A URL that has expired by the time it loads is fetched again (D5).
 * MUT-1330: Download saves the original under its own name, from an attachment URL asked for when pressed (never the
 * cached one, which may have expired, and never re-signing the one the image shows from).
 */
export interface ReceiptPreviewProps {
  profileId: string;
  receipt: Pick<ExpenseReceipt, "id" | "filename" | "mimeType">;
  /** MUT-509: whose file it is: a receipt in the library (default), or an invoice in Income › Invoices. */
  source?: "receipt" | "invoice";
}

export function ReceiptPreview({
  profileId,
  receipt,
  source = "receipt",
}: ReceiptPreviewProps) {
  const { t } = useLanguage();
  const isPdf = receipt.mimeType === "application/pdf";
  const isInvoice = source === "invoice";
  // Both sources' hooks run, each enabled only for its own source, so the hooks stay the same on every render.
  const receiptInline = useReceiptDownload(
    profileId,
    receipt.id,
    "inline",
    !isInvoice,
  );
  const receiptShown = useReceiptDownload(
    profileId,
    receipt.id,
    "attachment",
    !isInvoice && !isPdf,
  );
  const invoiceInline = useIncomeInvoiceFile(
    profileId,
    receipt.id,
    "inline",
    isInvoice,
  );
  const invoiceShown = useIncomeInvoiceFile(
    profileId,
    receipt.id,
    "attachment",
    isInvoice && !isPdf,
  );
  const inline = isInvoice ? invoiceInline : receiptInline;
  const shown = isInvoice ? invoiceShown : receiptShown;
  const download = isPdf ? inline : shown;
  const label = isInvoice
    ? t("hosted.invoices.preview.label", { name: receipt.filename })
    : t("hosted.receipts.preview.label", { name: receipt.filename });
  const [actualSize, setActualSize] = useState(false);
  const [preparing, setPreparing] = useState(false);
  const showToast = useToast();
  const retried = useRef(false);
  const url = download.data?.url;
  const fullUrl = inline.data?.url;

  const onDownload = async () => {
    setPreparing(true);
    try {
      const file = isInvoice
        ? await api.incomeInvoiceFile(profileId, receipt.id)
        : await api.libraryReceiptDownload(profileId, receipt.id);
      await downloadNavigator.open(file.url, file.filename);
    } catch {
      showToast(t("hosted.receipts.preview.downloadFailed"));
    } finally {
      setPreparing(false);
    }
  };

  const onExpired = () => {
    if (retried.current) return;
    retried.current = true;
    void download.refetch();
  };

  return (
    <figure className="hp-receipt-preview" aria-label={label}>
      <div className="hp-receipt-preview-toolbar">
        <bdi className="hp-receipt-preview-name">{receipt.filename}</bdi>
        {!isPdf && url && (
          <button
            type="button"
            className="hp-link-button"
            aria-pressed={actualSize}
            onClick={() => setActualSize((on) => !on)}
          >
            {t(
              actualSize
                ? "hosted.receipts.preview.fit"
                : "hosted.receipts.preview.actual",
            )}
          </button>
        )}
        {fullUrl && (
          <a
            className="hp-link"
            href={fullUrl}
            target="_blank"
            rel="noopener noreferrer"
            data-testid="receipt-open-full"
          >
            {t("hosted.receipts.preview.openFull")}
          </a>
        )}
        <button
          type="button"
          className="hp-link-button"
          onClick={() => void onDownload()}
          disabled={preparing}
          data-testid="receipt-download"
        >
          {t(
            preparing
              ? "hosted.receipts.preview.preparing"
              : "hosted.receipts.preview.download",
          )}
        </button>
      </div>
      <div
        className={
          actualSize
            ? "hp-receipt-preview-frame hp-receipt-preview-actual"
            : "hp-receipt-preview-frame"
        }
      >
        {download.isError ? (
          <p className="hp-muted" role="alert">
            {t("hosted.receipts.errors.previewFailed")}
          </p>
        ) : !url ? (
          <div className="loading loading--section">
            <BrandLoader size={40} />
          </div>
        ) : isPdf ? (
          <iframe
            src={url}
            title={
              isInvoice
                ? label
                : t("hosted.receipts.preview.pdfTitle", {
                    name: receipt.filename,
                  })
            }
            className="hp-receipt-pdf"
          />
        ) : (
          <img
            src={url}
            alt={label}
            onLoad={() => {
              retried.current = false;
            }}
            onError={onExpired}
          />
        )}
      </div>
    </figure>
  );
}
