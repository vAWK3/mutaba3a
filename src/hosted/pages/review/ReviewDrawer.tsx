import { useEffect } from 'react';
import { Link } from '@tanstack/react-router';
import { Button } from '../../../components/ui/Button';
import { useLanguage } from '../../../lib/i18n/core';
import type { Currency, ReviewItem } from '../../api/client';
import { Drawer } from '../../components/Drawer';
import { ReceiptPreview } from '../../components/ReceiptPreview';
import { formatDecimal } from '../../format/DecimalAmount';
import { formatDay } from '../../format/dates';
import { minorStringToDecimal } from '../../format/minor';
import { actionOf, chipLabel, chipOf, placeInWalk, reviewPathOf } from '../../data/reviewRows';
import { useReceipt } from '../../data/receiptQueries';
import { billsWritable, canonicalAmount } from '../../data/billRules';
import { useSupplierCreditsOn } from '../../data/supplierCreditQueries';
import { applyAmountError } from '../../data/supplierCreditRules';
import { useMe, useProfile, useWriteGate } from '../../session/me';
import { CreditNotePanel } from './CreditNotePanel';
import { useReviewFindings } from './useReviewFindings';
import { DocumentKindChip } from './DocumentKindChip';
import { useCreditNoteReview } from './useCreditNoteReview';
import { visibleProfiles } from '../../data/visibleProfiles';
import { useShownName, useShownProfileName } from '../../data/businessName';

/**
 * MUT-1630 (epic MUT-1402, MUT-1444 layout A refined): one To review item in a drawer over the list. Wide (1040) beside the
 * original for a receipt, narrow for the rest. The header walks the list (‹ "i of n" ›, J and K, Enter confirms a clean
 * item); a route strip answers Kind · Direction · Profile in place; the footer confirms, files, or opens the kind's own review.
 * The walk and what moves after Confirm are `data/reviewRows.ts`.
 */
export interface ReviewDrawerProps {
  profileId: string;
  item: ReviewItem;
  /** The list as the page shows it: the walk's order is `orderReview` of it. */
  items: readonly ReviewItem[];
  busy: boolean;
  onWalk: (step: 1 | -1) => void;
  onClose: () => void;
  onConfirm: () => void;
  onFile: () => void;
  /** MUT-1365: delete this copy (it is in another profile too). */
  onRemove: () => void;
  onRoute: (change: { direction?: 'IN' | 'OUT'; profileId?: string }) => void;
  onKind: (next: NonNullable<ReviewItem['documentKind']>) => void;
  /** MUT-1809: a credit note was applied or kept: the walk moves on. */
  onCreditDone?: () => void;
  /** MUT-2542: a receipt can be corrected or deleted before Confirm, a cleanly read one too. Absent: as before. */
  onDelete?: () => void;
  /** MUT-2547: "I don't know this one": the file goes to Unassigned. Absent where the person has no Unassigned. */
  onUnknown?: () => void;
}

/** The keys that walk the list must not fire while someone types or picks in a field. */
const inField = (target: EventTarget | null): boolean => target instanceof HTMLElement && ['INPUT', 'SELECT', 'TEXTAREA'].includes(target.tagName);

export function ReviewDrawer({ profileId, item, items, busy, onWalk, onClose, onConfirm, onFile, onRemove, onRoute, onKind, onCreditDone, onDelete, onUnknown }: ReviewDrawerProps) {
  const shownProfile = useShownProfileName();
  const bizName = useShownName();
  const { t, language } = useLanguage();
  const me = useMe();
  const profile = useProfile();
  const { writable } = useWriteGate();
  const creditsOn = useSupplierCreditsOn();
  const findings = useReviewFindings({ profileId, item, writable });
  const place = placeInWalk(items, item.id);
  const action = actionOf(item);
  const chip = chipOf(item);
  const target = reviewPathOf(profileId, item);
  const party = item.read.party ?? t('hosted.review.unnamed');
  const amount = item.read.amountMinor && item.read.currency ? formatDecimal(minorStringToDecimal(item.read.amountMinor, item.read.currency as Currency), item.read.currency as Currency, language) : null;
  const creditLeft = item.creditLeft ? formatDecimal(minorStringToDecimal(item.creditLeft.amountMinor, item.creditLeft.currency as Currency), item.creditLeft.currency as Currency, language) : null;
  const sub = [t(`hosted.review.source.${item.source}`), item.read.date ? formatDay(item.read.date, language) : null].filter(Boolean).join(' · ');

  // MUT-1809 (pick A): a supplier's credit note applies here, for those who write bills, while the server has supplier credits on.
  const isCreditNote = item.opens.kind === 'RECEIPT' && (item.kind === 'CREDIT_NOTE' || item.documentKind === 'CREDIT_NOTE');
  const credit = useCreditNoteReview({ profileId, item, enabled: isCreditNote && creditsOn && billsWritable(profile, writable), onDone: onCreditDone ?? onClose });
  const creditMode = isCreditNote && creditsOn && billsWritable(profile, writable) && credit.state !== 'unreadable';
  const creditBusy = busy || credit.pending || credit.state === 'loading';
  const creditAmount = credit.read ? canonicalAmount(credit.amount, credit.read.currency) : null;
  const creditReady = credit.chosen !== null && credit.cap !== null && credit.read !== null && creditAmount !== null && applyAmountError(credit.amount, credit.cap, credit.read.currency) === null;

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey || inField(e.target)) return;
      if (e.key === 'j' || e.key === 'J') onWalk(1);
      else if (e.key === 'k' || e.key === 'K') onWalk(-1);
      else if (e.key === 'Enter' && action === 'confirm' && !busy && !(e.target instanceof HTMLButtonElement || e.target instanceof HTMLAnchorElement)) onConfirm();
      else return;
      e.preventDefault();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onWalk, onConfirm, action, busy]);

  const alsoIn = item.alsoIn && item.opens.kind === 'RECEIPT' ? item.alsoIn : null;
  const footer = creditMode ? (
    <div className="hp-review-drawer-foot">
      {credit.chosen && (
        <Button variant="secondary" onClick={() => void credit.keep()} disabled={creditBusy || credit.read === null}>
          {t('hosted.credits.keep')}
        </Button>
      )}
      {credit.chosen ? (
        <Button onClick={() => void credit.apply()} disabled={creditBusy || !creditReady}>
          {credit.read && creditAmount ? t('hosted.credits.apply', { amount: formatDecimal(creditAmount, credit.read.currency, language) }) : t('hosted.credits.applyPlain')}
        </Button>
      ) : (
        <Button onClick={() => void credit.keep()} disabled={creditBusy || credit.read === null}>
          {t('hosted.credits.keep')}
        </Button>
      )}
    </div>
  ) : alsoIn ? (
    <div className="hp-review-drawer-foot">
      <Button variant="secondary" onClick={onRemove} disabled={busy}>
        {t('hosted.review.alsoIn.remove')}
      </Button>
      {item.missing.length === 0 ? (
        <Button onClick={onConfirm} disabled={busy}>
          {t('hosted.review.alsoIn.keep')}
        </Button>
      ) : (
        target && (
          <Link to={target.to} {...(target.search ? { search: target.search } : {})} className="hp-review-open">
            {t('hosted.review.action.open')}
          </Link>
        )
      )}
    </div>
  ) : (
    <div className="hp-review-drawer-foot">
      {onUnknown && (item.opens.kind === 'RECEIPT' || item.opens.kind === 'INVOICE_COPY') && action !== 'wait' && (
        <Button variant="secondary" onClick={onUnknown} disabled={busy}>
          {t('hosted.unassigned.unknown')}
        </Button>
      )}
      {onDelete && item.opens.kind === 'RECEIPT' && action !== 'wait' && (
        <Button variant="secondary" onClick={onDelete} disabled={busy}>
          {t('common.delete')}
        </Button>
      )}
      {onDelete && item.opens.kind === 'RECEIPT' && action === 'confirm' && target && (
        <Link to={target.to} className="hp-review-open">
          {t('hosted.waiting.edit')}
        </Link>
      )}
      {action === 'confirm' && (
        <Button onClick={onConfirm} disabled={busy}>
          {t('hosted.review.action.confirm')}
        </Button>
      )}
      {action === 'file' && (
        <Button onClick={onFile} disabled={busy}>
          {t('hosted.review.action.file')}
        </Button>
      )}
      {(action === 'open' || action === 'direction') && target && (
        <Link to={target.to} {...(target.search ? { search: target.search } : {})} className="hp-review-open">
          {t('hosted.review.action.open')}
        </Link>
      )}
    </div>
  );

  return (
    <Drawer size={item.opens.kind === 'INBOX_ENTRY' ? undefined : 'wide'} title={party} onClose={onClose} closeLabel={t('common.close')} footer={footer}>
      <div key={item.id} className="hp-review-drawer-body">
        {place && (
          <div className="hp-review-walk" role="group" aria-label={t('hosted.review.title')}>
            <button type="button" className="hp-review-walk-btn" onClick={() => onWalk(-1)} disabled={place.index === 1} aria-label={t('hosted.review.prev')}>
              ‹
            </button>
            <span aria-live="polite">{t('hosted.review.walk', { index: place.index, total: place.total })}</span>
            <button type="button" className="hp-review-walk-btn" onClick={() => onWalk(1)} disabled={place.index === place.total} aria-label={t('hosted.review.next')}>
              ›
            </button>
          </div>
        )}
        <div className="hp-review-drawer-grid">
          {item.opens.kind === 'RECEIPT' && <ReviewOriginal profileId={profileId} receiptId={item.opens.id} />}
          <div className="hp-review-drawer-read">
            <p className="hp-review-sub">{sub}</p>
            {findings.render(
              'amount',
              amount ? (
                <p className="hp-review-drawer-amount">
                  <bdi>{amount}</bdi>
                </p>
              ) : undefined,
            )}
            {alsoIn && (
              <p className="hp-review-also" role="note">
                <span>{t('hosted.review.alsoIn.chip', { p: shownProfile(alsoIn.profileId, alsoIn.profileName) })}</span>
                <Link to={`/p/${alsoIn.profileId}/expenses/receipts`} className="hp-review-open">
                  {t('hosted.review.alsoIn.open')}
                </Link>
              </p>
            )}
            {chip && chip !== 'ALSO_IN' && <span className={`hp-review-chip hp-review-chip-${chip}`}>{chipLabel(t, item, chip)}</span>}
            {creditLeft && <span className="hp-review-chip">{t('hosted.credits.creditLeft', { amount: creditLeft })}</span>}
            {/* Key on the item so a re-route cross-fades the strip while the original stays still. */}
            <fieldset key={`${item.kind}:${item.direction}:${item.profileId}`} className="hp-review-route" disabled={busy}>
              <legend>{t('hosted.review.question')}</legend>
              <div className="hp-review-route-row">
                {item.documentKind && item.opens.kind === 'RECEIPT' && <DocumentKindChip kind={item.documentKind} disabled={busy} onChange={onKind} />}
                {(['IN', 'OUT'] as const).map((direction) => (
                  <Button key={direction} size="sm" variant={item.direction === direction ? 'primary' : 'secondary'} aria-pressed={item.direction === direction} onClick={() => item.direction !== direction && onRoute({ direction })}>
                    {t(direction === 'IN' ? 'hosted.review.action.income' : 'hosted.review.action.expense')}
                  </Button>
                ))}
                {visibleProfiles(me, me.profiles).length > 1 && (
                  <select className="hp-review-kind" value={item.profileId ?? ''} aria-label={t('hosted.review.route.profile')} onChange={(e) => e.target.value && e.target.value !== item.profileId && onRoute({ profileId: e.target.value })}>
                    {item.profileId === null && <option value="">{t('hosted.review.chip.PROFILE')}</option>}
                    {visibleProfiles(me, me.profiles).map((p) => (
                      <option key={p.id} value={p.id}>
                        {bizName(p)}
                      </option>
                    ))}
                  </select>
                )}
              </div>
            </fieldset>
            {creditMode && credit.state === 'ready' && <CreditNotePanel credit={credit} />}
            {findings.render('paidWith')}
            {findings.render('cheque')}
          </div>
        </div>
      </div>
    </Drawer>
  );
}

/** The scan or upload itself, from the same attachment the receipt's own review shows. */
function ReviewOriginal({ profileId, receiptId }: { profileId: string; receiptId: string }) {
  const receipt = useReceipt(profileId, receiptId).data;
  return <div className="hp-review-original">{receipt && <ReceiptPreview profileId={profileId} receipt={receipt} />}</div>;
}
