import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ClientIcon, DownloadIcon, VatPeriodIcon } from '../../../components/icons/generated';
import { Button } from '../../../components/ui/Button';
import { useLanguage } from '../../../lib/i18n/core';
import { api, type HostedProfile } from '../../api/client';
import { useToast } from '../../components/Toast';
import { usePeriodDownloadsOn } from '../../data/periodDownload';
import { formatDay } from '../../format/dates';
import { profileKey, useWriteGate } from '../../session/me';
import { DownloadPeriodRow } from '../sharing/DownloadPeriodRow';

/** MUT-2817: the VAT period the month is in (its financial year may have started the year before). Null where there is none. */
function usePeriodOf(profile: HostedProfile, month: string) {
  const enabled = profile.type === 'BUSINESS' && profile.owned === true;
  const year = new Date(`${month}-01`).getUTCFullYear();
  const read = (of: number, on: boolean) => ({
    queryKey: profileKey(profile.id, 'books-year', of),
    queryFn: ({ signal }: { signal: AbortSignal }) => api.booksYear(profile.id, of, signal),
    enabled: on,
    retry: false,
  });
  const within = (p: { startDate: string; endDate: string }) => p.startDate.slice(0, 7) <= month && month <= p.endDate.slice(0, 7);
  const current = useQuery(read(year, enabled));
  const found = current.data?.periods.find(within);
  const before = useQuery(read(year - 1, enabled && current.data !== undefined && !found));
  const data = found ? current.data : before.data;
  const period = data?.periods.find(within);
  return data && period ? { period, hasAccountant: data.hasAccountant } : null;
}

/** Under the steps: the filing day, hand to the accountant, download. */
export function MonthTail({ profile, month }: { profile: HostedProfile; month: string }) {
  const { t, language } = useLanguage();
  const showToast = useToast();
  const { writable } = useWriteGate();
  const queryClient = useQueryClient();
  const of = usePeriodOf(profile, month);
  const downloads = usePeriodDownloadsOn(profile.id).data === true && profile.owned === true;
  const [downloading, setDownloading] = useState(false);
  const done = useMutation({
    mutationFn: (periodKey: string) => api.markVatPeriodDone(profile.id, periodKey),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: profileKey(profile.id, 'books-year') }),
    onError: () => showToast(t('hosted.vat.failed'), { tone: 'error' }),
  });
  const period = of?.period;
  const state = period?.state;
  const mayHand = writable && of?.hasAccountant === true && period?.ended === true && (!state || state === 'OPEN' || state === 'MORE_NEEDED');
  if (!period?.due && !mayHand && !downloads && state !== 'CLIENT_DONE' && state !== 'CONFIRMED') return null;
  return (
    <ul className="hp-books-list hp-books-tail">
      {period?.due && (
        <li className="hp-books-row">
          <VatPeriodIcon size={20} aria-hidden="true" />
          <span className="hp-books-row-name">{t('hosted.books.due', { day: formatDay(period.due, language) })}</span>
        </li>
      )}
      {(state === 'CLIENT_DONE' || state === 'CONFIRMED') && (
        <li className="hp-books-row">
          <ClientIcon size={20} aria-hidden="true" />
          <span className="hp-books-row-name">{t(state === 'CLIENT_DONE' ? 'hosted.vat.client.waiting' : 'hosted.vat.client.confirmed')}</span>
        </li>
      )}
      {mayHand && (
        <li>
          <button type="button" className="hp-books-row press" disabled={done.isPending} onClick={() => done.mutate(period!.periodKey)}>
            <ClientIcon size={20} aria-hidden="true" />
            <span className="hp-books-row-name">{t('hosted.books.handOver')}</span>
          </button>
        </li>
      )}
      {downloads && (
        <li>
          <Button variant="ghost" className="hp-books-row" aria-expanded={downloading} onClick={() => setDownloading((open) => !open)}>
            <DownloadIcon size={20} aria-hidden="true" />
            <span className="hp-books-row-name">{t('hosted.ledgerBooks.download')}</span>
          </Button>
          {downloading && <DownloadPeriodRow profile={profile} month={month} />}
        </li>
      )}
    </ul>
  );
}
