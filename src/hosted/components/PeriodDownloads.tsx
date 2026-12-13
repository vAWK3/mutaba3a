import { useEffect, useRef, useState } from 'react';
import { useLanguage } from '../../lib/i18n/core';
import { useTp } from '../../lib/i18n/plural';
import { Button } from '../../components/ui/Button';
import type { PeriodDownloadTicket, ProfileDownloadType } from '../api/client';
import { AS_OF_REFRESH_MS, aboutSize, downloadProblem, notePressed, submitDownload, takeRefusedDownload, type DownloadProblem, type Mint } from '../data/periodDownload';

/**
 * MUT-562 (AW3, SL3; Basel 13244: the download follows the period only, both sheets whatever the type filter): the
 * period's two downloads, "Excel report" and "Receipts (zip)". Opening the panel mints both tickets with one `asOf`,
 * so their Refs agree and each shows what it holds (entries; receipts and about how big); pressing one mints that file
 * again (same `asOf`) and posts the fresh ticket, so an expired or spent one is never posted (review fix 5). A panel
 * open past 20 hours takes a new `asOf` (the server takes at most 24 hours back), and a 422 AS_OF mints once more with
 * a new one. Over a cap the button is off with a hint.
 * Used by the client book (a profile mint) and a share link's page (the link's mint).
 * MUT-578: a post the stream refused comes back to this page with `#download-error=…`; the panel opens with that problem
 * in the slot of the file that was pressed (the report when unknown), as the alert it already uses for a refused mint.
 * MUT-1323: a client book also offers the detailed VAT report (PCN874) of the client's latest ended VAT period, as a
 * third row named with its own months (`vatDetailed`); a share link never has it.
 */

/** A new `asOf` and when the panel took it (event handlers only, never during render). */
function freshWindow(): { asOf: string; openedAt: number } {
  const now = Date.now();
  return { asOf: new Date(now).toISOString(), openedAt: now };
}

function isStale(window: { openedAt: number }): boolean {
  return Date.now() - window.openedAt > AS_OF_REFRESH_MS;
}

type Slot = { kind: 'loading' } | { kind: 'ready'; ticket: PeriodDownloadTicket; mintedAt: number; spent: boolean } | { kind: 'problem'; problem: DownloadProblem };
const PERIOD_TYPES = ['report', 'receipts'] as const;

/** MUT-1323: the detailed VAT report's row: its period in words, and its own mint (the period's months, not the panel's). */
export interface VatDetailedDownload {
  label: string;
  mint: (asOf: string) => Promise<PeriodDownloadTicket>;
}

interface PeriodDownloadsProps {
  mint: Mint;
  viewerToken?: string;
  vatDetailed?: VatDetailedDownload | null;
  /** Called once a file's form went to the stream (the period_downloaded count). */
  onDownloaded: (type: ProfileDownloadType) => void;
}

const loadingSlots = (): Record<ProfileDownloadType, Slot> => ({ report: { kind: 'loading' }, receipts: { kind: 'loading' }, 'vat-detailed': { kind: 'loading' } });

export function PeriodDownloads({ mint, viewerToken, vatDetailed, onDownloaded }: PeriodDownloadsProps) {
  const { t } = useLanguage();
  const types: readonly ProfileDownloadType[] = vatDetailed ? [...PERIOD_TYPES, 'vat-detailed'] : PERIOD_TYPES;
  // MUT-578: read once on the first render (the address is stripped as it is read), so the panel opens already showing it.
  const [refusal] = useState(() => takeRefusedDownload(types, 'report'));
  const [open, setOpen] = useState<{ asOf: string; openedAt: number } | null>(() => (refusal ? freshWindow() : null));
  const [slots, setSlots] = useState<Record<ProfileDownloadType, Slot>>(() => {
    const initial = loadingSlots();
    if (refusal) initial[refusal.slot as ProfileDownloadType] = { kind: 'problem', problem: refusal.problem };
    return initial;
  });

  /** Mints one file into its slot; a stale `asOf` (422 AS_OF) is taken again once. Returns the ticket, or null. */
  async function mintInto(type: ProfileDownloadType, asOf: string, retried = false): Promise<PeriodDownloadTicket | null> {
    try {
      const ticket = type === 'vat-detailed' ? await vatDetailed!.mint(asOf) : await mint(type, asOf);
      setSlots((current) => ({ ...current, [type]: { kind: 'ready', ticket, mintedAt: Date.now(), spent: false } }));
      return ticket;
    } catch (error) {
      const problem = downloadProblem(error);
      if (problem.kind === 'asOf' && !retried) {
        const window = freshWindow();
        setOpen(window);
        return mintInto(type, window.asOf, true);
      }
      setSlots((current) => ({ ...current, [type]: { kind: 'problem', problem } }));
      return null;
    }
  }

  const minted = useRef(false);
  useEffect(() => {
    // The other files' tickets, so their sizes show beside the refused one; minted once.
    if (!refusal || !open || minted.current) return;
    minted.current = true;
    for (const type of types) if (type !== refusal.slot) void mintInto(type, open.asOf);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once, on arrival
  }, []);

  function openPanel() {
    const window = freshWindow();
    setOpen(window);
    setSlots(loadingSlots());
    for (const type of types) void mintInto(type, window.asOf);
  }

  async function download(type: ProfileDownloadType) {
    if (!open) return;
    // Open past 20 hours: a new asOf for this and later downloads (the estimates are minted again with it)
    let asOf = open.asOf;
    if (isStale(open)) {
      const window = freshWindow();
      setOpen(window);
      asOf = window.asOf;
    }
    const fresh = await mintInto(type, asOf);
    if (!fresh) return;
    notePressed(type);
    submitDownload(fresh.ticket, viewerToken);
    setSlots((current) => ({ ...current, [type]: { kind: 'ready', ticket: fresh, mintedAt: Date.now(), spent: true } }));
    onDownloaded(type);
  }

  if (!open) {
    return (
      <section className="hp-downloads" aria-label={t('hosted.clientBooks.download.label')}>
        <Button variant="secondary" className="hp-block" onClick={openPanel}>
          {t('hosted.clientBooks.download.label')}
        </Button>
      </section>
    );
  }
  return (
    <section className="hp-downloads hp-downloads-open" aria-label={t('hosted.clientBooks.download.label')}>
      {types.map((type) => (
        <DownloadRow key={type} type={type} slot={slots[type]} vatLabel={vatDetailed?.label} onDownload={() => void download(type)} />
      ))}
    </section>
  );
}

const ROW_LABELS: Record<ProfileDownloadType, string> = {
  report: 'hosted.clientBooks.download.report',
  receipts: 'hosted.clientBooks.download.receipts',
  'vat-detailed': 'hosted.clientBooks.download.vatDetailed',
};

function DownloadRow({ type, slot, vatLabel, onDownload }: { type: ProfileDownloadType; slot: Slot; vatLabel: string | undefined; onDownload: () => void }) {
  const { t, language } = useLanguage();
  const tp = useTp();
  const label = t(ROW_LABELS[type]);
  const estimate = slot.kind === 'ready' ? slot.ticket.estimate : null;
  const excluded = slot.kind === 'ready' ? (slot.ticket.vatDetailed?.excluded ?? 0) : 0;
  const detail = !estimate
    ? null
    : type === 'vat-detailed'
      ? [vatLabel, excluded > 0 ? tp('hosted.clientBooks.download.vatExcluded', excluded) : null].filter(Boolean).join(' · ')
      : type === 'report'
      ? tp('hosted.clientBooks.download.entries', estimate.expenses + estimate.income)
      : estimate.receipts === 0
        ? t('hosted.clientBooks.download.noReceipts')
        : `${tp('hosted.clientBooks.table.receipts', estimate.receipts)} · ${t('hosted.clientBooks.download.about', { size: aboutSize(estimate.receiptBytes, language) })}`;
  const off = slot.kind !== 'ready' || (type === 'receipts' && estimate?.receipts === 0);
  return (
    <div className="hp-download-row">
      <Button variant="primary" size="sm" onClick={onDownload} disabled={off} aria-describedby={`dl-${type}`}>
        {label}
      </Button>
      <span className={slot.kind === 'problem' ? 'hp-field-error' : 'hp-field-hint'} id={`dl-${type}`} role={slot.kind === 'problem' ? 'alert' : undefined}>
        {slot.kind === 'loading' ? t('hosted.clientBooks.table.loading') : slot.kind === 'problem' ? <ProblemText problem={slot.problem} /> : detail}
      </span>
    </div>
  );
}

export function ProblemText({ problem }: { problem: DownloadProblem }) {
  const { t } = useLanguage();
  const tp = useTp();
  if (problem.kind === 'tooLarge') return <>{t('hosted.clientBooks.download.tooLarge')}</>;
  if (problem.kind === 'rateLimited') return <>{tp('hosted.clientBooks.download.rateLimited', problem.minutes)}</>;
  if (problem.kind === 'unavailable') return <>{t('hosted.clientBooks.download.unavailable')}</>;
  return <>{t('hosted.clientBooks.download.failed')}</>;
}
