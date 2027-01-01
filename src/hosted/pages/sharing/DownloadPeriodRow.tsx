import { useEffect, useId, useRef, useState } from 'react';
import { Button } from '../../../components/ui/Button';
import { Select } from '../../../components/ui/Input';
import { useLanguage } from '../../../lib/i18n/core';
import { useTp } from '../../../lib/i18n/plural';
import { api, type HostedProfile, type PeriodDownloadTicket, type ProfileDownloadType, type VatDetailedPeriod } from '../../api/client';
import { useOwnerVatDetailed } from '../../data/periodStatusQueries';
import { trackPortal } from '../../analytics/portalAnalytics';
import { formatSize } from '../../format/dates';
import { notePressed, postDownload, takeRefusedDownload, usePeriodDownloadsOn, type DownloadProblem } from '../../data/periodDownload';
import { readStoredJob, useDocumentsZipJob } from '../../data/documentsZipJob';
import { DocumentsJobStatus } from '../../components/DocumentsJobStatus';
import { dayIn, downloadErrorOf, monthName, monthOptions, monthSpan, monthsLabel, type Line } from './sharingRules';

/**
 * MUT-561 + MUT-314 (Basel, MUT-558 13244): the owner's own "Download a period", at the bottom of the Sharing page.
 * Whole months (up to 24, none in the future), then the Excel report or the receipts zip. Pressing one asks the server
 * for a ticket, which says what the period holds (its size), and Download posts the ticket so the browser saves the
 * file. Both files from one visit share one `asOf`, so their Refs agree. Hidden where the server has period downloads
 * off (404).
 * MUT-1173 (Basel, 2026-12-23: replace): the Documents zip (receipts and issued documents) is offered in place of the
 * receipts-only zip; the types the row offers are one constant (`OFFERED`). A period the ticket says is too large to
 * stream (`background: true`) is prepared by the job and shown in the row (`DocumentsJobStatus`), surviving a reload.
 * MUT-1323: an Israeli licensed dealer or company issuing here also gets "Detailed VAT report (PCN874)" for its latest
 * ended VAT period (period status names it); that file is always that period's months, whatever the selects say.
 */

/** The server takes an `asOf` at most 24 hours back: a page open longer starts a fresh one. */
const AS_OF_MAX_AGE_MS = 23 * 60 * 60 * 1000;

const OWNER_SLOT = 'owner';
/** The files the row offers; adding `'receipts'` here brings the receipts-only zip back beside the Documents zip. */
const OFFERED = ['report', 'documents'] as const;
const BUTTON_LABELS: Record<ProfileDownloadType, string> = {
  report: 'hosted.sharing.download.report',
  receipts: 'hosted.sharing.download.receipts',
  documents: 'hosted.sharing.download.documents',
  'vat-detailed': 'hosted.sharing.download.vatDetailed',
};
/** The stream's refusals, in the row's own words (existing keys). */
const REFUSED_LINES: Partial<Record<DownloadProblem['kind'], string>> = {
  unavailable: 'hosted.sharing.download.errors.gone',
  rateLimited: 'hosted.sharing.download.errors.rate',
  unreachable: 'hosted.sharing.download.errors.unreachable',
};

interface Prepared {
  ticket: PeriodDownloadTicket;
  from: string;
  to: string;
}

/** `month` (MUT-2817): the month the selects start on, from its own page. */
export function DownloadPeriodRow({ profile, month }: { profile: HostedProfile; month?: string }) {
  const on = usePeriodDownloadsOn(profile.id);
  if (on.data !== true) return null;
  return <DownloadPeriodBody profile={profile} month={month} />;
}

function DownloadPeriodBody({ profile, month: asked }: { profile: HostedProfile; month?: string }) {
  const { t, language } = useLanguage();
  const tp = useTp();
  const vatOffer: VatDetailedPeriod | null = useOwnerVatDetailed(profile.id).data ?? null;
  const ids = useId();
  const months = monthOptions(dayIn(new Date(), profile.timezone));
  // A Documents zip being prepared (or ready) for some months is found again here, so the selects start on its months.
  const [resumed] = useState(() => {
    const stored = readStoredJob(profile.id);
    return stored && months.includes(stored.from) && months.includes(stored.to) ? stored : null;
  });
  const first = asked && months.includes(asked) ? asked : (months[1] ?? months[0]);
  const [from, setFrom] = useState(resumed?.from ?? first);
  const [to, setTo] = useState(resumed?.to ?? first);
  const [asOf, setAsOf] = useState<{ at: string; from: string; to: string } | null>(null);
  const [busy, setBusy] = useState<ProfileDownloadType | null>(null);
  const [prepared, setPrepared] = useState<Prepared | null>(null);
  const [message, setMessage] = useState<{ line: Line; error: boolean } | null>(null);

  // MUT-578: a post the stream refused comes back here with #download-error=…; the row's one message line says so.
  const readRefusal = useRef(false);
  useEffect(() => {
    if (readRefusal.current) return;
    readRefusal.current = true;
    const refused = takeRefusedDownload([OWNER_SLOT], OWNER_SLOT);
    if (refused) setMessage({ line: { key: REFUSED_LINES[refused.problem.kind] ?? REFUSED_LINES.unreachable! }, error: true });
  }, []);

  const job = useDocumentsZipJob(profile.id, { from, to }, language, 'owner');
  const [jobBusy, setJobBusy] = useState(false);
  const span = monthSpan(from, to);
  const range = monthsLabel(`${from}-01`, `${to}-01`, language) ?? monthName(to, language);

  /** One asOf per period, reused by both files (MUT-314: their Refs agree), renewed past 23 hours. */
  const asOfFor = () => {
    if (asOf && asOf.from === from && asOf.to === to && Date.now() - Date.parse(asOf.at) < AS_OF_MAX_AGE_MS) return asOf.at;
    const at = new Date().toISOString();
    setAsOf({ at, from, to });
    return at;
  };

  /** The months a file covers: the selects, or (the VAT report) its VAT period's own. */
  const monthsOf = (type: ProfileDownloadType) => (type === 'vat-detailed' && vatOffer ? { from: vatOffer.from, to: vatOffer.to } : { from, to });
  const ticketFor = (type: ProfileDownloadType, at: string) => api.periodDownloadTicket(profile.id, { type, ...monthsOf(type), asOf: at, lang: language });

  const prepare = async (type: ProfileDownloadType) => {
    if (busy || span < 1) return;
    setMessage(null);
    setPrepared(null);
    setBusy(type);
    try {
      setPrepared({ ticket: await ticketFor(type, asOfFor()), ...monthsOf(type) });
    } catch (error) {
      setMessage({ line: downloadErrorOf(error), error: true });
    } finally {
      setBusy(null);
    }
  };

  const download = async () => {
    if (!prepared || busy) return;
    const type = prepared.ticket.type as ProfileDownloadType;
    let ticket = prepared.ticket;
    // A ticket lives 120 seconds: an older one is replaced with the same asOf, so the file still matches the estimate
    if (Date.parse(ticket.expiresAt) <= Date.now()) {
      setBusy(type);
      try {
        ticket = await ticketFor(type, asOfFor());
      } catch (error) {
        setMessage({ line: downloadErrorOf(error), error: true });
        return;
      } finally {
        setBusy(null);
      }
    }
    if (type === 'documents' && ticket.background === true) {
      // Too large to stream: the job prepares it and the row shows where it stands.
      setPrepared(null);
      try {
        await job.start({ receipts: ticket.estimate.receipts, issued: ticket.estimate.issued, receiptBytes: ticket.estimate.receiptBytes });
      } catch (error) {
        setMessage({ line: downloadErrorOf(error), error: true });
      }
      return;
    }
    notePressed(OWNER_SLOT);
    postDownload(ticket.ticket);
    void trackPortal('period_downloaded', { place: 'owner', file: type === 'vat-detailed' ? 'vat_detailed' : type, months: monthSpan(prepared.from, prepared.to) });
    setPrepared(null);
    setMessage({ line: { key: 'hosted.sharing.download.started' }, error: false });
  };

  /** Ready: a fresh link is asked for on the press (it lives 15 minutes), then the browser saves it. */
  const downloadJob = async () => {
    if (jobBusy) return;
    setJobBusy(true);
    setMessage(null);
    try {
      if (await job.download()) {
        void trackPortal('period_downloaded', { place: 'owner', file: 'documents', months: monthSpan(from, to) });
        setMessage({ line: { key: 'hosted.sharing.download.started' }, error: false });
      }
    } catch (error) {
      setMessage({ line: downloadErrorOf(error), error: true });
    } finally {
      setJobBusy(false);
    }
  };
  const retryJob = async () => {
    if (jobBusy) return;
    setJobBusy(true);
    try {
      await job.start();
    } catch (error) {
      setMessage({ line: downloadErrorOf(error), error: true });
    } finally {
      setJobBusy(false);
    }
  };

  const changeFrom = (value: string) => {
    setFrom(value);
    if (monthSpan(value, to) < 1) setTo(value);
    setPrepared(null);
  };
  const changeTo = (value: string) => {
    setTo(value);
    if (monthSpan(from, value) < 1) setFrom(value);
    setPrepared(null);
  };

  const estimate = (ticket: PeriodDownloadTicket, months: { from: string; to: string }) =>
    ticket.type === 'vat-detailed'
      ? [
          t('hosted.sharing.download.vatEstimate', { months: monthsLabel(`${months.from}-01`, `${months.to}-01`, language) ?? monthName(months.to, language), sales: String(ticket.vatDetailed?.sales ?? 0), inputs: String(ticket.vatDetailed?.inputs ?? 0) }),
          (ticket.vatDetailed?.excluded ?? 0) > 0 ? tp('hosted.clientBooks.download.vatExcluded', ticket.vatDetailed!.excluded) : null,
        ]
          .filter(Boolean)
          .join(' · ')
      : ticket.type === 'report'
      ? t('hosted.sharing.download.reportEstimate', { months: range, expenses: String(ticket.estimate.expenses), income: String(ticket.estimate.income) })
      : ticket.type === 'documents'
      ? documentsLine(ticket.estimate, range)
      : t('hosted.sharing.download.receiptsEstimate', { months: range, count: String(ticket.estimate.receipts), size: formatSize(ticket.estimate.receiptBytes, language) });

  /** What a Documents zip holds, or the one line saying it holds nothing. */
  const documentsLine = (held: { receipts: number; issued: number; receiptBytes: number }, label: string) =>
    held.receipts + held.issued === 0
      ? t('hosted.sharing.download.noDocuments')
      : t('hosted.sharing.download.documentsEstimate', { months: label, receipts: tp('hosted.clientBooks.table.receipts', held.receipts), issued: tp('hosted.clientBooks.download.issued', held.issued), size: formatSize(held.receiptBytes, language) });
  const nothingToDownload = prepared?.ticket.type === 'documents' && prepared.ticket.estimate.receipts + prepared.ticket.estimate.issued === 0;

  return (
    <section className="hp-sharing-download" aria-labelledby={`${ids}-title`}>
      <h2 id={`${ids}-title`}>{t('hosted.sharing.download.title')}</h2>
      <div className="hp-sharing-download-range">
        <div className="form-group">
          <label className="form-label" htmlFor={`${ids}-from`}>
            {t('hosted.sharing.download.from')}
          </label>
          <Select id={`${ids}-from`} value={from} onChange={(event) => changeFrom(event.target.value)}>
            {months.map((month) => (
              <option key={month} value={month}>
                {monthName(month, language)}
              </option>
            ))}
          </Select>
        </div>
        <div className="form-group">
          <label className="form-label" htmlFor={`${ids}-to`}>
            {t('hosted.sharing.download.to')}
          </label>
          <Select id={`${ids}-to`} value={to} onChange={(event) => changeTo(event.target.value)}>
            {months.map((month) => (
              <option key={month} value={month}>
                {monthName(month, language)}
              </option>
            ))}
          </Select>
        </div>
      </div>
      <div className="hp-empty-actions hp-sharing-download-actions">
        {(vatOffer ? ([...OFFERED, 'vat-detailed'] as const) : OFFERED).map((type) => (
          <Button key={type} type="button" variant="secondary" isLoading={busy === type} keepLabelWhileLoading aria-busy={busy === type || undefined} onClick={() => void prepare(type)} data-testid={`download-${type}`}>
            {t(BUTTON_LABELS[type])}
          </Button>
        ))}
      </div>
      {prepared && (
        <div className="hp-sharing-download-ready" role="status">
          <p>{estimate(prepared.ticket, prepared)}</p>
          <div className="hp-empty-actions">
            <Button type="button" variant="secondary" onClick={() => setPrepared(null)}>
              {t('hosted.sharing.download.cancel')}
            </Button>
            <Button type="button" onClick={() => void download()} disabled={nothingToDownload}>
              {t('hosted.sharing.download.download')}
            </Button>
          </div>
        </div>
      )}
      <DocumentsJobStatus view={job.view} estimate={job.view.phase === 'ready' && job.view.estimate ? documentsLine(job.view.estimate, range) : null} onDownload={() => void downloadJob()} onRetry={() => void retryJob()} busy={jobBusy} />
      {message && (
        <p className={message.error ? 'hp-banner hp-banner-error' : 'form-hint'} role={message.error ? 'alert' : 'status'}>
          {t(message.line.key, message.line.vars)}
        </p>
      )}
    </section>
  );
}
