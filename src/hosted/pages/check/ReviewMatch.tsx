import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { Link, useNavigate } from '@tanstack/react-router';
import { useQueryClient } from '@tanstack/react-query';
import { Button } from '../../../components/ui/Button';
import { useLanguage } from '../../../lib/i18n/core';
import type { HostedProfile, ReceiptDetail } from '../../api/client';
import { trackBooksCheck } from '../../analytics/portalAnalytics';
import { useToast } from '../../components/Toast';
import { formatDay } from '../../format/dates';
import { ruleEvent } from '../../data/booksCheckRules';
import { booksCheckKey, staleReasonOf, useApplyFinding, useDismissFinding, useRestoreFinding, useRunBooksCheck, useUndoFinding } from '../../data/booksCheckQueries';
import { useReviewOnward } from '../views/receiptReviewHost';
import { invalidateReceipts, nextReceiptId, useReceipts } from '../../data/receiptQueries';
import { useOnline } from '../../data/useOnline';
import { usePaymentsClosed } from '../../data/usePaymentsClosed';
import { reviewMatchOf, type ReviewMatch } from '../../lib/booksCheckView';
import { useWriteGate } from '../../session/me';
import { useAccountDrawers } from '../../shell/AccountDrawers';
import { Amount, BusyButton, Chip, SideCard } from './BooksCheckParts';
import { sideAmountText } from './booksCheckFormat';
import { useCauseText } from './useCauseText';
import './booksCheck.css';
import './reviewMatch.css';

/**
 * A receipt under review that the books check matched asks one question first (MUT-1053/1054, ux.md §13 layout C):
 * «Is it this expense?» for a match (2 to 3 candidates page side to side), «This file was uploaded before» for a copy,
 * «Two documents, one payment» for a pair. Yes files, deletes or records it through the server's apply; No opens
 * today's form with one recall line. Asking first is the warning, so Approve never interrupts. The view only draws what
 * the receipt's `checks` carry; it never matches.
 */

type Answer = 'ask' | 'no' | 'pair' | 'dismissed';
type Question = Extract<ReviewMatch, { kind: 'question' }>;

export interface ReviewMatchGateProps {
  profile: HostedProfile;
  receipt: ReceiptDetail;
  /** The review form; `pair` is set once a pair is to be recorded as one expense: its Approve files the others with it. */
  children: (form: { pair: ReviewPair | null }) => ReactNode;
}

export interface ReviewPair {
  findingId: string;
  fileWith: string[];
}

export function ReviewMatchGate({ profile, receipt, children }: ReviewMatchGateProps) {
  const match = reviewMatchOf(receipt.id, receipt.checks);
  const [answer, setAnswer] = useState<Answer>('ask');
  const [index, setIndex] = useState(0);
  if (match.kind === 'none') return <>{children({ pair: null })}</>;
  if (match.kind === 'teaser') {
    return (
      <>
        <Teaser rule={match.rule} />
        {children({ pair: null })}
      </>
    );
  }
  if (answer === 'ask') return <QuestionCard profile={profile} receipt={receipt} match={match} index={index} setIndex={setIndex} setAnswer={setAnswer} />;
  return (
    <>
      {answer !== 'dismissed' && <Recall match={match} index={index} onShow={() => setAnswer('ask')} />}
      {children({ pair: answer === 'pair' ? { findingId: match.findingId, fileWith: match.fileWith } : null })}
    </>
  );
}

/** A free or trial plan: the kind of find and the paid-plan note, no expense details (the server sends none). */
function Teaser({ rule }: { rule: 'R5' | 'R1' | 'R2' }) {
  const { t } = useLanguage();
  const drawers = useAccountDrawers();
  const closed = usePaymentsClosed();
  const seen = useRef(false);
  useEffect(() => {
    if (seen.current) return;
    seen.current = true;
    trackBooksCheck('books_check_teaser_seen', { place: 'review' });
  }, []);
  const kind = rule === 'R5' ? 'starterMatch' : rule === 'R1' ? 'starterCopy' : 'starterPair';
  return (
    <p className="hp-rm-teaser" data-testid="review-match-teaser">
      <span className="hp-bc-chip hp-bc-chip-paid">{t(`hosted.booksCheck.lib.${kind}`)}</span>
      <span className="hp-bc-cause">{t('hosted.booksCheck.paidOnly')}</span>
      {!closed && (
        <button
          type="button"
          className="hp-link-button"
          onClick={() => {
            trackBooksCheck('books_check_upgrade_clicked', { place: 'review' });
            drawers.openBilling();
          }}
        >
          {t('hosted.booksCheck.seePlans')}
        </button>
      )}
    </p>
  );
}

/** After No: what it was matched to, and a way back. */
function Recall({ match, index, onShow }: { match: Question; index: number; onShow: () => void }) {
  const { t, language } = useLanguage();
  const side = match.form === 'match' ? match.candidates[index]?.side : (match.original ?? match.others[0]);
  const line = side ? t('hosted.booksCheck.review.matchLine', { vendor: side.vendor ?? t('hosted.booksCheck.noVendor'), amount: sideAmountText(side, language), date: formatDay(side.date, language) }) : '';
  return (
    <p className="hp-rm-recall" data-testid="review-match-recall">
      <Chip exact={match.exact} />
      <bdi className="hp-rm-recall-line">{line}</bdi>
      <button type="button" className="hp-link-button" onClick={onShow}>
        {t('hosted.booksCheck.review.showMatch')}
      </button>
    </p>
  );
}

interface CardProps {
  profile: HostedProfile;
  receipt: ReceiptDetail;
  match: Question;
  index: number;
  setIndex: (index: number) => void;
  setAnswer: (answer: Answer) => void;
}

function QuestionCard({ profile, receipt, match, index, setIndex, setAnswer }: CardProps) {
  const { t } = useLanguage();
  const showToast = useToast();
  const navigate = useNavigate();
  // MUT-2553: moving on replaces the reviewed document, so Back never lands on the one just deleted.
  const onward = useReviewOnward();
  const queryClient = useQueryClient();
  const online = useOnline();
  const { writable } = useWriteGate();
  const cause = useCauseText();
  const queue = useReceipts(profile.id, 'to_review');
  const apply = useApplyFinding(profile.id);
  const dismiss = useDismissFinding(profile.id);
  const restore = useRestoreFinding(profile.id);
  const undo = useUndoFinding(profile.id);
  const run = useRunBooksCheck(profile.id);
  const [changed, setChanged] = useState(false);
  const busy = apply.isPending || dismiss.isPending || run.isPending;
  const canAct = writable && online && !busy;
  const finding = match.row.finding;
  const reviewPath = (id: string | null) => (id ? `/p/${profile.id}/expenses/receipts/${id}` : `/p/${profile.id}/expenses/receipts`);

  const afterUndo = (result: { undone: boolean }) => {
    showToast(t(result.undone ? 'hosted.booksCheck.toast.undone' : 'hosted.booksCheck.changed'), { tone: 'info' });
    if (result.undone) void navigate({ to: reviewPath(receipt.id) });
  };
  const undoToast = (message: string, onAction: () => void) => showToast(message, { tone: 'info', motion: 'undo', action: { label: t('hosted.booksCheck.undo'), onAction } });

  const onRefused = (error: unknown, next: string | null) => {
    const reason = staleReasonOf(error);
    if (reason === 'CHANGED') return setChanged(true);
    if (reason === 'NOT_OPEN') {
      // Done elsewhere meanwhile: the review moves on, silently.
      void queryClient.invalidateQueries({ queryKey: booksCheckKey(profile.id, 'latest') });
      invalidateReceipts(queryClient, profile.id);
      return onward(reviewPath(next));
    }
    showToast(t('hosted.booksCheck.failed'));
  };

  const onYes = () => {
    // The next receipt from the list as it stands, before the fix invalidates it.
    const next = nextReceiptId(queue.data, receipt.id);
    const chosen = match.form === 'match' ? match.candidates[index]?.expenseId : undefined;
    const top = match.candidates[0]?.expenseId;
    apply.mutate(
      { finding, expenseId: chosen && chosen !== top ? chosen : undefined },
      {
        onSuccess: () => {
          trackBooksCheck('books_check_finding_applied', { rule: ruleEvent(finding.rule), confidence: match.exact ? 'exact' : 'suggested', place: 'review' });
          undoToast(t(`hosted.booksCheck.toast.${finding.rule}`), () => void undo.mutateAsync(finding.id).then(afterUndo, () => showToast(t('hosted.booksCheck.failed'))));
          onward(reviewPath(next));
        },
        onError: (error) => onRefused(error, next),
      },
    );
  };

  const onDismiss = () =>
    dismiss.mutate(finding, {
      onSuccess: () => {
        trackBooksCheck('books_check_finding_dismissed', { rule: ruleEvent(finding.rule), place: 'review' });
        setAnswer('dismissed');
        // The card is gone by the time Undo is pressed, so its result is read from the promise, not from mutate's callbacks.
        undoToast(t('hosted.booksCheck.toast.dismissed'), () =>
          void restore.mutateAsync(finding).then(() => {
            setAnswer('ask');
            invalidateReceipts(queryClient, profile.id);
          }),
        );
      },
      onError: (error) => onRefused(error, null),
    });

  const onCheckAgain = () => run.mutate(undefined, { onSuccess: () => { setChanged(false); setAnswer('ask'); invalidateReceipts(queryClient, profile.id); } });

  const title = t(match.form === 'match' ? 'hosted.booksCheck.review.qMatch' : match.form === 'copy' ? 'hosted.booksCheck.review.qCopy' : 'hosted.booksCheck.review.qPair');
  const bill = match.row.postedByBill;
  const yesLabel = changed ? t('hosted.booksCheck.again') : match.form === 'match' ? t('hosted.booksCheck.review.yes') : match.form === 'copy' ? t('hosted.booksCheck.act.R1') : match.pairExpenseId ? t('hosted.booksCheck.act.R5') : t('hosted.booksCheck.act.R2');
  const onPrimary = changed ? onCheckAgain : match.form === 'pair' && !match.pairExpenseId ? () => setAnswer('pair') : onYes;
  // "Record as one expense" opens the form, which needs no server call: only the offline line and read-only matter.
  const primaryEnabled = changed || (match.form === 'pair' && !match.pairExpenseId) ? writable && online && !busy : canAct;
  const secondaryLabel = match.form === 'match' ? t('hosted.booksCheck.review.no') : t('hosted.booksCheck.dismiss');
  const onSecondary = match.form === 'match' ? () => setAnswer('no') : onDismiss;

  return (
    <section className="hp-rm" data-testid="review-match" data-form={match.form} data-confidence={finding.confidence} aria-labelledby="hp-rm-title">
      <h2 id="hp-rm-title" className="hp-rm-title">
        {title}
      </h2>
      <p className="hp-bc-pane-meta">
        <Chip exact={match.exact} changed={changed} />
        {match.form !== 'match' && match.row.cause && <span className="hp-bc-cause">{cause(match.row.cause)}</span>}
      </p>
      {match.form === 'match' && <CandidatePager match={match} index={index} setIndex={setIndex} />}
      {match.form === 'copy' && <CopyBody profileId={profile.id} match={match} />}
      {match.form === 'pair' && (
        <div className="hp-bc-sides">
          {match.others.map((side) => (
            <SideCard key={side.id} side={side} />
          ))}
        </div>
      )}
      {!online && (
        <p className="hp-bc-offline" role="status">
          {t('hosted.booksCheck.offline')}
        </p>
      )}
      {writable && (
        <div className="hp-rm-actions">
          <Button variant="secondary" onClick={onSecondary} disabled={match.form === 'match' ? busy : !canAct} isLoading={dismiss.isPending} keepLabelWhileLoading>
            {secondaryLabel}
          </Button>
          {!(bill && match.form === 'match') && (
            <BusyButton variant="primary" busy={apply.isPending || run.isPending} onClick={onPrimary} disabled={!primaryEnabled}>
              {yesLabel}
            </BusyButton>
          )}
        </div>
      )}
    </section>
  );
}

/** A match's candidates, best first: one card at a time, a pager and dots for 2 to 3. */
function CandidatePager({ match, index, setIndex }: { match: Question; index: number; setIndex: (index: number) => void }) {
  const { t } = useLanguage();
  const count = match.candidates.length;
  const current = match.candidates[index] ?? match.candidates[0];
  const go = (to: number) => setIndex(Math.min(count - 1, Math.max(0, to)));
  const onKey = (event: KeyboardEvent) => {
    if (count < 2 || (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight')) return;
    const rtl = document.documentElement.dir === 'rtl';
    const forward = (event.key === 'ArrowRight') !== rtl;
    go(index + (forward ? 1 : -1));
    event.preventDefault();
  };
  if (!current) return null;
  return (
    <div className="hp-rm-pager" role="group" aria-roledescription="carousel" aria-label={t('hosted.booksCheck.review.pagerLabel', { i: index + 1, n: count })} tabIndex={count > 1 ? 0 : undefined} onKeyDown={onKey}>
      <SideCard side={current.side} />
      <p className="hp-bc-cause">{t(`hosted.booksCheck.cause.${current.amountMatch === 'exact' ? 'same' : current.amountMatch === 'slip' ? 'close' : current.amountMatch === 'fx' ? 'R5s' : 'R5x'}`)}</p>
      {count > 1 && (
        <div className="hp-rm-pager-bar">
          <button type="button" className="hp-rm-pager-step" aria-label={t('hosted.booksCheck.review.prev')} disabled={index === 0} onClick={() => go(index - 1)}>
            <span aria-hidden="true" className="hp-rm-pager-arrow">‹</span>
          </button>
          <span className="hp-rm-pager-count">{t('hosted.booksCheck.progress', { i: index + 1, n: count })}</span>
          <span className="hp-rm-pager-dots" aria-hidden="true">
            {match.candidates.map((c, i) => (
              <span key={c.expenseId} className={i === index ? 'hp-rm-dot hp-rm-dot-on' : 'hp-rm-dot'} />
            ))}
          </span>
          <button type="button" className="hp-rm-pager-step" aria-label={t('hosted.booksCheck.review.next')} disabled={index === count - 1} onClick={() => go(index + 1)}>
            <span aria-hidden="true" className="hp-rm-pager-arrow">›</span>
          </button>
        </div>
      )}
    </div>
  );
}

/** A copy: the kept file, the expense it is filed on, and a way to open it. */
function CopyBody({ profileId, match }: { profileId: string; match: Question }) {
  const { t } = useLanguage();
  if (!match.original) return null;
  return (
    <div className="hp-rm-copy">
      <div className="hp-bc-sides">
        <SideCard side={match.original} />
        {match.originalExpense && (
          <div className="hp-bc-side" data-side="expense">
            <span className="hp-bc-side-role">{t('hosted.booksCheck.review.filedOn')}</span>
            <bdi className="hp-bc-side-vendor" dir="auto">
              {match.originalExpense.vendor ?? t('hosted.booksCheck.noVendor')}
            </bdi>
            <Amount side={match.originalExpense} />
          </div>
        )}
      </div>
      <Link to={`/p/${profileId}/expenses/receipts/${match.original.id}`} className="hp-link">
        {t('hosted.booksCheck.review.openOriginal')}
      </Link>
    </div>
  );
}
