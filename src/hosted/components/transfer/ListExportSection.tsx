import { useState } from 'react';
import { Button } from '../../../components/ui/Button';
import { useLanguage } from '../../../lib/i18n/core';
import { useTp } from '../../../lib/i18n/plural';
import { ApiError, api, type HostedProfile, type ListExportRequest } from '../../api/client';
import { saveBlobAs } from '../../data/download';
import { useToast } from '../Toast';
import '../cheques/cheques.css';

export const EXPORT_LISTS: readonly ListExportRequest['list'][] = ['income', 'expenses', 'customers', 'documents', 'suppliers'];
const FORMATS: readonly ListExportRequest['format'][] = ['csv', 'xlsx'];

/**
 * MUT-2222 (epic MUT-2005, final-w3 = B): Settings › Export. Pick a list and CSV or Excel; the server makes the file
 * (the list's own rows, every row, headers in the portal's language) and hands it over once, which is saved here.
 */
export function ListExportSection({ profile }: { profile: HostedProfile }) {
  const { t, language } = useLanguage();
  const tp = useTp();
  const showToast = useToast();
  const [list, setList] = useState<ListExportRequest['list']>('income');
  const [format, setFormat] = useState<ListExportRequest['format']>('xlsx');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const run = async () => {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      const started = await api.startListExport(profile.id, { list, format, language: language === 'ar' || language === 'he' ? language : 'en', filters: {} });
      const blob = await api.streamListExport(profile.id, started.ticket);
      saveBlobAs(blob, started.filename);
      showToast(tp('hosted.transfer.export.done', started.rows), { tone: 'info' });
    } catch (e) {
      setError(e instanceof ApiError && e.code === 'NETWORK' ? 'hosted.transfer.errors.network' : e instanceof ApiError && e.status === 422 ? 'hosted.transfer.export.tooLarge' : 'hosted.transfer.export.failed');
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="hp-cheque-block" data-testid="list-export">
      <h3>{t('hosted.transfer.export.title')}</h3>
      <div className="hp-cheque-actions" role="radiogroup" aria-label={t('hosted.transfer.export.list')}>
        {EXPORT_LISTS.map((l) => (
          <button key={l} type="button" role="radio" aria-checked={list === l} className="hp-cheque-chip" data-testid={`export-list-${l}`} onClick={() => setList(l)}>
            {t(`hosted.transfer.export.lists.${l}`)}
          </button>
        ))}
      </div>
      <div className="hp-cheque-actions" role="radiogroup" aria-label={t('hosted.transfer.export.format')}>
        {FORMATS.map((f) => (
          <button key={f} type="button" role="radio" aria-checked={format === f} className="hp-cheque-chip" data-testid={`export-format-${f}`} onClick={() => setFormat(f)}>
            {t(`hosted.transfer.export.formats.${f}`)}
          </button>
        ))}
      </div>
      <Button type="button" disabled={busy} aria-busy={busy} onClick={() => void run()} data-testid="export-run">
        {busy ? t('common.saving') : t('hosted.transfer.export.run')}
      </Button>
      {error && (
        <p className="form-error" role="alert">
          {t(error)}
        </p>
      )}
    </section>
  );
}
