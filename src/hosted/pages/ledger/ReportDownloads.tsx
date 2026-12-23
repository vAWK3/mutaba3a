import { useState } from 'react';
import { Button } from '../../../components/ui/Button';
import { useLanguage } from '../../../lib/i18n/core';
import { api, type LedgerDoor, type LedgerReportName, type LedgerReportQuery } from '../../api/client';
import { trackLedger } from '../../analytics/portalAnalytics';
import { useToast } from '../../components/Toast';
import { saveBlobAs } from '../../data/download';

/** The open report as a file, in the portal's language. */
export function ReportDownloads({ door, report, query }: { door: LedgerDoor; report: LedgerReportName; query: LedgerReportQuery }) {
  const { t, language } = useLanguage();
  const showToast = useToast();
  const [busy, setBusy] = useState<'csv' | 'pdf' | null>(null);
  const save = async (format: 'csv' | 'pdf') => {
    setBusy(format);
    try {
      const { blob, filename } = await api.ledgerReportFile(door, report, { ...query, format, lang: language });
      saveBlobAs(blob, filename);
      trackLedger('ledger_exported', { report: report.replaceAll('-', '_'), format });
    } catch {
      showToast(t('hosted.ledgerBooks.errors.failed'), { tone: 'error' });
    } finally {
      setBusy(null);
    }
  };
  return (
    <div className="hp-gl-downloads" role="group" aria-label={t('hosted.ledgerBooks.download')}>
      <span>{t('hosted.ledgerBooks.download')}</span>
      {(['csv', 'pdf'] as const).map((format) => (
        <Button key={format} variant="secondary" size="sm" isLoading={busy === format} disabled={busy !== null} onClick={() => void save(format)} data-testid={`ledger-download-${format}`}>
          {format.toUpperCase()}
        </Button>
      ))}
    </div>
  );
}
