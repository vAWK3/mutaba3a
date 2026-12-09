import { useState } from 'react';
import { BrandLoader } from '../../../components/brand/BrandLoader';
import { Button } from '../../../components/ui/Button';
import { getDirection, useLanguage } from '../../../lib/i18n/core';
import { api, type IssuedDocumentListItem } from '../../api/client';
import { Drawer } from '../../components/Drawer';
import { Skeleton, Unreachable } from '../../components/QueryView';
import { useClientInvoice, useClientInvoices } from '../../data/clientBooksQueries';
import { viewPdfInTab } from '../../data/issuedQueries';
import { DecimalAmount } from '../../format/DecimalAmount';
import { moneyDay, type Period } from './clientBooksRules';

/**
 * MUT-762 (desk v2, Part B): a client's issued invoices beside Entries, read-only. A row opens the document in a pane
 * with its totals and a PDF copy (a view, which counts nothing). There is no issue, cancel or correct control anywhere:
 * the server refuses every write to an accountant (ADR-245). The part exists only where the server answers the list.
 */
const documentTitle = (t: (key: string) => string, doc: Pick<IssuedDocumentListItem, 'docType' | 'number'> & { displayNumber?: string | null }) =>
  `${t(`hosted.issue.types.${doc.docType}`)} ${doc.displayNumber ?? doc.number}`;
const customerName = (doc: IssuedDocumentListItem) => (typeof doc.customer?.name === 'string' ? doc.customer.name : '');

export function ClientInvoices({ profileId, period, openId, onOpen }: { profileId: string; period: Period; openId: string | undefined; onOpen: (id: string | undefined) => void }) {
  const { t, language } = useLanguage();
  const invoices = useClientInvoices(profileId, period);
  if (invoices.isPending) return <Skeleton rows={4} />;
  if (invoices.isError) return <Unreachable onRetry={() => void invoices.refetch()} />;
  const items = invoices.data.items;
  return (
    <>
      {items.length === 0 ? (
        <p className="hp-muted">{t('hosted.clientBooks.invoices.empty')}</p>
      ) : (
        <table className="table hp-client-invoices" aria-label={t('hosted.clientBooks.invoices.label')}>
          <thead>
            <tr>
              <th scope="col">{t('hosted.clientBooks.invoices.document')}</th>
              <th scope="col">{t('hosted.clientBooks.invoices.client')}</th>
              <th scope="col">{t('hosted.clientBooks.invoices.date')}</th>
              <th scope="col" className="hp-num">
                {t('hosted.clientBooks.invoices.amount')}
              </th>
            </tr>
          </thead>
          <tbody>
            {items.map((doc) => (
              <tr key={doc.id} className={openId === doc.id ? 'row-open' : undefined}>
                <td>
                  <button type="button" className="hp-link-button press" onClick={() => onOpen(doc.id)}>
                    {documentTitle(t, doc)}
                  </button>
                </td>
                <td>
                  <bdi dir="auto">{customerName(doc)}</bdi>
                </td>
                <td>{moneyDay(doc.documentDate, language)}</td>
                <td className="hp-num">
                  <DecimalAmount value={doc.gross} currency={doc.currency as never} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {openId && <ClientInvoicePane profileId={profileId} documentId={openId} onClose={() => onOpen(undefined)} />}
    </>
  );
}

function ClientInvoicePane({ profileId, documentId, onClose }: { profileId: string; documentId: string; onClose: () => void }) {
  const { t, language } = useLanguage();
  const doc = useClientInvoice(profileId, documentId);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);

  async function viewPdf() {
    setBusy(true);
    setFailed(false);
    try {
      await viewPdfInTab(() => api.viewPdf(profileId, documentId), { title: doc.data ? documentTitle(t, doc.data) : documentId, loadingLabel: t('common.loading'), dir: getDirection(language) });
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Drawer title={doc.data ? documentTitle(t, doc.data) : t('hosted.clientBooks.invoices.paneTitle')} onClose={onClose} closeLabel={t('hosted.clientBooks.invoices.close')}>
      {doc.isPending ? (
        <div className="loading loading--section">
          <BrandLoader size={40} />
        </div>
      ) : doc.isError ? (
        <p className="hp-muted" role="alert">
          {t('hosted.clientBooks.invoices.failed')}
        </p>
      ) : (
        <>
          <p className="hp-receipt-pane-line">
            <bdi dir="auto">{typeof doc.data.customer?.name === 'string' ? doc.data.customer.name : ''}</bdi> · {moneyDay(doc.data.documentDate, language)}
          </p>
          <dl className="hp-client-book-currency">
            <dt>{t('hosted.clientBooks.invoices.subtotal')}</dt>
            <dd>
              <DecimalAmount value={doc.data.net} currency={doc.data.currency as never} />
            </dd>
            <dt>{t('hosted.clientBooks.invoices.vat')}</dt>
            <dd>
              <DecimalAmount value={doc.data.vat} currency={doc.data.currency as never} />
            </dd>
            <dt>{t('hosted.clientBooks.invoices.gross')}</dt>
            <dd>
              <DecimalAmount value={doc.data.gross} currency={doc.data.currency as never} />
            </dd>
          </dl>
          {doc.data.lines.length > 0 && (
            <ul className="hp-receipt-pane-list" aria-label={t('hosted.clientBooks.invoices.lines')}>
              {doc.data.lines.map((line) => (
                <li key={line.index}>
                  <bdi dir="auto">{line.description}</bdi>
                </li>
              ))}
            </ul>
          )}
          {failed && (
            <p className="hp-field-error" role="alert">
              {t('hosted.clientBooks.invoices.pdfFailed')}
            </p>
          )}
          <Button type="button" variant="secondary" onClick={() => void viewPdf()} isLoading={busy}>
            {t('hosted.clientBooks.invoices.pdf')}
          </Button>
        </>
      )}
    </Drawer>
  );
}
