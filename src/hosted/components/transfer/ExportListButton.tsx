import { useState } from 'react';
import { Button } from '../../../components/ui/Button';
import { useLanguage } from '../../../lib/i18n/core';
import { useTp } from '../../../lib/i18n/plural';
import { ApiError, api, type HostedProfile, type ListExportRequest } from '../../api/client';
import { saveBlobAs } from '../../data/download';
import { useToast } from '../Toast';
import { exportFilters, useListExportAvailable, type ExportFilters } from './exportRules';

/**
 * MUT-2222 (epic MUT-2005): Export in a list's own toolbar. Sends the list as it is filtered on screen to the export API
 * (Excel; Settings › Export has CSV) and saves the file. Nothing shows where the export is not available.
 */
export function ExportListButton({ profile, list, filters }: { profile: HostedProfile; list: ListExportRequest['list']; filters: ExportFilters }) {
  const { t, language } = useLanguage();
  const tp = useTp();
  const showToast = useToast();
  const available = useListExportAvailable(profile);
  const [busy, setBusy] = useState(false);
  if (!available) return null;
  const run = async () => {
    if (busy) return;
    setBusy(true);
    try {
      const started = await api.startListExport(profile.id, { list, format: 'xlsx', language: language === 'ar' || language === 'he' ? language : 'en', filters: exportFilters(filters) });
      saveBlobAs(await api.streamListExport(profile.id, started.ticket), started.filename);
      showToast(tp('hosted.transfer.export.done', started.rows), { tone: 'info' });
    } catch (e) {
      showToast(t(e instanceof ApiError && e.status === 422 ? 'hosted.transfer.export.tooLarge' : 'hosted.transfer.export.failed'), { tone: 'error' });
    } finally {
      setBusy(false);
    }
  };
  return (
    <Button type="button" variant="secondary" size="sm" disabled={busy} aria-busy={busy} onClick={() => void run()} data-testid={`list-export-${list}`}>
      {busy ? t('common.saving') : t('hosted.transfer.export.run')}
    </Button>
  );
}
