import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useLanguage } from '../../../lib/i18n/core';
import { Button } from '../../../components/ui/Button';
import { EmailInIcon, ShareIcon, UploadIcon } from '../../../components/icons/generated';
import { CountingAmount } from '../../components/CountingAmount';
import { MoreActionsMenu, type MoreAction } from '../../components/MoreActionsMenu';
import { PlanLimitNotice } from '../../components/PlanLimitNotice';
import { useToast } from '../../components/Toast';
import { useWaysToLog } from '../../components/waysRules';
import { trackVatAtRiskAdd, trackVatAtRiskCleared, trackVatAtRiskLater, trackVatAtRiskOpened, trackVatAtRiskShown } from '../../analytics/vatAtRisk';
import { useVatAtRisk, useVatAtRiskLater } from '../../data/vatAtRiskQueries';
import { lineEventFacts, periodLabel, shareRowsOf, shareTextOf, vatLineOf, type VatLine } from '../../data/vatAtRiskRules';
import { useReceiptFiles } from '../../data/useReceiptFiles';
import { RECEIPT_MIME_TYPES } from '../../data/receiptFileRules';
import type { ExpenseListItem } from '../../api/client';
import { useVatLineText } from './useVatLineText';

/**
 * MUT-1796 (epic MUT-1402, Basel's pick A, ux.md §2): one quiet butter line above Needs receipt, «You might miss ₪779 VAT ·
 * 7 expenses · Nov–Dec», with Add receipts and Later. The figure is VAT only, never an expense total, and never on Home.
 * The figure button narrows the list to the period (the line stays); it drops only when an expense leaves the list, rolling
 * to its new value on the brand spring (first paint never animates). Later is the profile's own preference, kept on the
 * server; an accountant or a read-only view gets the figure button alone.
 */

/** The height spring's length; reduced motion cross-fades instead (styles). */
const CLOSE_MS = 300;

export interface VatAtRiskLineProps {
  profileId: string;
  /** The write gate is open and the person may change expenses: Add receipts and Later show. */
  canWrite: boolean;
  online: boolean;
  /** Every Needs receipt row, for Share list. */
  rows: readonly ExpenseListItem[];
  /** The figure was pressed: narrow the list to the period. */
  onFilter: (period: { start: string; end: string }) => void;
}

export function VatAtRiskLine({ profileId, canWrite, online, rows, onFilter }: VatAtRiskLineProps) {
  const risk = useVatAtRisk(profileId);
  const line = vatLineOf(risk.data);
  const [closing, setClosing] = useState<VatLine | null>(null);
  const last = useRef<VatLine | null>(null);
  const shown = useRef(false);

  useEffect(() => {
    if (line && !shown.current) {
      shown.current = true;
      trackVatAtRiskShown(lineEventFacts(line));
    }
    // The last expense left while the line was on screen (not Later, which keeps the count).
    if (!line && last.current && risk.data && risk.data.count === 0 && !risk.data.later) {
      trackVatAtRiskCleared();
      setClosing(last.current);
      const timer = window.setTimeout(() => setClosing(null), CLOSE_MS);
      last.current = line;
      return () => window.clearTimeout(timer);
    }
    last.current = line;
  }, [line, risk.data]);

  const shownLine = line ?? closing;
  if (!shownLine) return null;
  return (
    <div className="hp-vat-wrap" data-closing={line ? undefined : 'true'}>
      <div className="hp-vat-wrap-inner">
        <Line line={shownLine} profileId={profileId} canWrite={canWrite && line !== null} online={online} rows={rows} onFilter={onFilter} />
      </div>
    </div>
  );
}

function Line({ line, profileId, canWrite, online, rows, onFilter }: { line: VatLine } & Omit<VatAtRiskLineProps, never>) {
  const { t, language } = useLanguage();
  const showToast = useToast();
  const text = useVatLineText()(line);
  const later = useVatAtRiskLater(profileId);
  const ways = useWaysToLog();
  const picker = useRef<HTMLInputElement>(null);
  const { onFiles, uploading, planLimit, byHand, continueWithGift, acceptingGift } = useReceiptFiles(profileId);
  const period = periodLabel(line.period, language);

  const copy = async (value: string, toastKey: string) => {
    try {
      await navigator.clipboard.writeText(value);
      showToast(t(toastKey), { tone: 'info' });
    } catch {
      // Nothing was copied; nothing is claimed.
    }
  };

  const share = async () => {
    trackVatAtRiskAdd('share_list');
    const body = shareTextOf(t('hosted.expenses.vatRisk.shareTitle', { period }), shareRowsOf(rows, line.period, language));
    if (typeof navigator.share === 'function') {
      try {
        await navigator.share({ text: body });
        return;
      } catch (error) {
        if (error instanceof DOMException && error.name === 'AbortError') return;
      }
    }
    await copy(body, 'hosted.expenses.vatRisk.toast.listCopied');
  };

  const actions: MoreAction[] = [
    { label: t('hosted.expenses.vatRisk.upload'), icon: <UploadIcon size={18} />, disabled: !online || uploading, onSelect: () => picker.current?.click() },
    ...(ways.address ? [{ label: t('hosted.expenses.vatRisk.email'), icon: <EmailInIcon size={18} />, onSelect: () => { trackVatAtRiskAdd('email'); void copy(ways.address ?? '', 'hosted.expenses.vatRisk.toast.copied'); } }] : []),
    { label: t('hosted.expenses.vatRisk.share'), icon: <ShareIcon size={18} />, onSelect: () => void share() },
  ];

  const onLater = () =>
    later.mutate(
      { periodKey: line.period.key, later: true },
      {
        onSuccess: () => {
          trackVatAtRiskLater();
          showToast(t('hosted.expenses.vatRisk.toast.later'), {
            tone: 'info',
            action: { label: t('hosted.statements.undo'), onAction: () => later.mutate({ periodKey: line.period.key, later: false }) },
          });
        },
        onError: () => showToast(t('hosted.booksCheck.failed')),
      },
    );

  const headline: ReactNode =
    line.kind === 'full' ? <FigureSentence template={t('hosted.expenses.vatRisk.line', { amount: '\u0000' })} figure={line.figure} /> : text.headline;

  return (
    <>
      {planLimit && <PlanLimitNotice limit={planLimit} onByHand={byHand} onContinue={continueWithGift} continuing={acceptingGift} />}
      <div className="hp-vat-line" data-testid="vat-at-risk-line" data-kind={line.kind}>
        <button
          type="button"
          className="hp-vat-fig press"
          aria-label={text.label}
          data-testid="vat-at-risk-figure"
          onClick={() => {
            trackVatAtRiskOpened('line');
            onFilter(line.period);
          }}
        >
          {headline}
        </button>
        {text.meta && (
          <span className="hp-vat-meta" data-testid="vat-at-risk-meta">
            {text.meta}
          </span>
        )}
        {canWrite && (
          <span className="hp-vat-actions">
            <MoreActionsMenu label={t('hosted.expenses.vatRisk.add')} actions={actions} buttonClassName="btn btn-secondary btn-sm hp-vat-add" panelClassName="hp-vat-menu">
              {`${t('hosted.expenses.vatRisk.add')} ▾`}
            </MoreActionsMenu>
            <Button variant="ghost" size="sm" className="hp-vat-later" disabled={!online || later.isPending} onClick={onLater} data-testid="vat-at-risk-later">
              {t('hosted.expenses.vatRisk.later')}
            </Button>
          </span>
        )}
        <input
          ref={picker}
          type="file"
          multiple
          hidden
          accept={RECEIPT_MIME_TYPES.join(',')}
          data-testid="vat-at-risk-input"
          onChange={(e) => {
            const files = Array.from(e.target.files ?? []);
            e.target.value = '';
            if (files.length === 0) return;
            trackVatAtRiskAdd('upload');
            void onFiles(files);
          }}
        />
      </div>
    </>
  );
}

/** The sentence with its figure rolling in place (the template carries a NUL where the amount goes). */
function FigureSentence({ template, figure }: { template: string; figure: string }) {
  const [before, after] = template.split('\u0000');
  return (
    <>
      {before}
      <bdi dir="ltr" className="hp-vat-amount">
        <CountingAmount value={figure} currency="ILS" whole />
      </bdi>
      {after}
    </>
  );
}
