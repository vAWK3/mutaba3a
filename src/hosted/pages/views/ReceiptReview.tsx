import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Link, useNavigate } from '@tanstack/react-router';
import { useQueryClient } from '@tanstack/react-query';
import { useFormState, useWatch } from 'react-hook-form';
import { Button } from '../../../components/ui/Button';
import { BrandLoader } from '../../../components/brand/BrandLoader';
import { useLanguage } from '../../../lib/i18n/core';
import { useSavedFlashStore } from '../../../lib/savedFlashStore';
import { trackBooksCheck, trackPortal } from '../../analytics/portalAnalytics';
import { EmailSourceMark } from '../../components/EmailSourceMark';
import { approvalFacts } from '../../lib/approvalFacts';
import { ApiError, apiErrorReason, type ChequeInput, type ExpenseReceipt, type HostedProfile, type ReceiptDetail } from '../../api/client';
import { Drawer, ReadOnlyFields } from '../../components/Drawer';
import { InPlaceConfirm, useConfirmStep } from '../../components/InPlaceConfirm';
import { Empty } from '../../components/QueryView';
import { ReceiptAiOffer } from '../../components/ReceiptAiOffer';
import { ReceiptAiLimitLine } from '../../components/ReceiptAiLimitLine';
import { OriginalEmailPreview } from '../../components/OriginalEmailPreview';
import { ReceiptPreview } from '../../components/ReceiptPreview';
import { useToast } from '../../components/Toast';
import { ErrorIcon, LockIcon } from '../../../components/icons/generated';
import { applyExpenseApiError } from '../../components/expenseApiErrors';
import { HostedExpenseFields, type HostedExpenseHintField, type VendorFilled } from '../../components/expenseForm/HostedExpenseFields';
import { createExpenseBody, emptyExpenseValues, useHostedExpenseForm, type HostedExpenseForm, type HostedExpenseFormValues } from '../../components/expenseForm/useHostedExpenseForm';
import { useCheckAfterApprove } from '../../data/allocationCheckQueries';
import { useAttemptKey } from '../../data/attemptKey';
import { useExpense } from '../../data/expenseQueries';
import { canAddClient } from '../../data/incomeAffordances';
import { useDeleteReceipts } from '../../data/useDeleteReceipts';
import { useHeldReceiptIds } from '../../data/heldReceiptDelete';
import { cachedListItem, invalidateReceipts, nextReceiptId, useApproveReceipt, useDeleteLibraryReceipt, useReceipt, useReceipts, useReceiptsAvailability } from '../../data/receiptQueries';
import { DecimalAmount } from '../../format/DecimalAmount';
import { HOSTED_CURRENCIES } from '../../format/currencies';
import { formatDay } from '../../format/dates';
import { LOW_CONFIDENCE, suggestionToFormValues, type SuggestedField, type SuggestionPrefill } from '../../lib/receiptSuggestion';
import { vendorDefaultFills } from '../../lib/vendorDefaults';
import { useMe, useOptionalProfile, useProfile, useWriteGate } from '../../session/me';
import { mayMoveReceiptsFrom } from '../../data/roleAccess';
import { MoveReceiptDrawerHost } from '../../components/MoveReceiptDrawer';
import { LinkToDrawer } from '../../components/linked/LinkToDrawer';
import { useLinkedPapersOn } from '../../data/linkedPapersQueries';
import { hasOtherProfiles, useMovedToast } from '../../components/useMovedToast';
import type { ReceiptReviewSearch } from '../../data/filters';
import { ReceiptsUnavailable } from './ReceiptsGallery';
import { ReviewMatchGate, type ReviewPair } from '../check/ReviewMatch';
import { booksCheckKey, useUndoFinding } from '../../data/booksCheckQueries';
import { PageHeader } from './shared';
import { useHistoryBack } from '../../components/useHistoryBack';
import { ReceiptReviewHost, useReviewEmbedded, useReviewOnward } from './receiptReviewHost';
import { ReceiptBillForm } from '../../components/bills/ReceiptBillForm';
import { billsVisible, billsWritable } from '../../data/billRules';
import { trackBillSuggestionActed } from '../../analytics/moneyLists';
import { paidAnswerEvent, paidHowAsked } from '../../data/paidHow';
import { PaidHowRow } from '../../components/expenseForm/PaidHowRow';
import { checkExpenseCheque } from '../../components/cheques/chequeForm';
import { trackChequesSaved } from '../../components/cheques/chequeAnalytics';
import { useChequesOn } from '../../data/chequeQueries';
import { SaveFailedBanner } from '../../support/SaveFailedBanner';
import { useSaveFailure } from '../../support/saveFailure';
import { AddedLine } from '../../components/AddedLine';

/**
 * One receipt's review page (MUT-260 D1, layout B): the original large on one side, the expense form on the other
 * (the drawer's own fields, D6), prefilled from the receipt's suggestion with each filled field marked (D7). Approve
 * records the expense and files the receipt in one call (D8), then moves to the next receipt To review. A filed
 * receipt opens read-only with its expense (D10, A3). Arabic mirrors it (logical CSS), and under 760 px the
 * preview stacks above the form (D12).
 */
export interface ReceiptReviewPageProps {
  receiptId: string;
  search?: ReceiptReviewSearch;
  setSearch?: (next: ReceiptReviewSearch) => void;
}

const FORM_ID = 'hosted-receipt-form';

export function ReceiptReviewPage({ receiptId, search = {}, setSearch = () => {} }: ReceiptReviewPageProps) {
  const profile = useProfile();
  const { t } = useLanguage();
  const { availability } = useReceiptsAvailability(profile.id);
  const galleryPath = `/p/${profile.id}/expenses/receipts`;
  const historyBack = useHistoryBack();

  const back = (
    <Link to={galleryPath} className="hp-link hp-receipt-back" {...(historyBack ? { onClick: historyBack } : {})}>
      <span aria-hidden="true" className="hp-receipt-back-arrow">
        ←
      </span>{' '}
      {t(historyBack ? 'common.back' : 'hosted.receipts.review.back')}
    </Link>
  );

  if (availability === 'off') {
    return (
      <>
        <PageHeader title={t('hosted.receipts.review.title')} />
        <ReceiptsUnavailable />
      </>
    );
  }
  return <ReceiptReviewBody receiptId={receiptId} profile={profile} back={back} search={search} setSearch={setSearch} />;
}

/** MUT-430 (P1): which way the next review body arrives after a delete (`next`) or its Undo (`back`); read once by the body that mounts. */
const arriving: { way: 'next' | 'back' | null } = { way: null };

export interface ReceiptReviewDrawerProps {
  /** The receipt's profile: an accountant's client book has no profile open (MUT-2206: no `useProfile` here). */
  profileId: string;
  receiptId: string;
  onClose: () => void;
  /** Approved, moved, linked or billed. */
  onDone: () => void;
  onDeleted: () => void;
  /** A lapsed profile or an accountant: the receipt is shown, with nothing to approve or delete. */
  readOnly?: boolean;
}

/**
 * MUT-2091 (ux §2, pick B): the receipt review as a wide drawer over the Books check. Delete keeps its in-place confirm
 * (the server holds the receipt 30 days, with no Undo here). Read-only shows the original only.
 */
export function ReceiptReviewDrawer({ profileId, receiptId, onClose, onDone, onDeleted, readOnly: asked = false }: ReceiptReviewDrawerProps) {
  const open = useOptionalProfile();
  const profile = open?.id === profileId ? open : null;
  // Outside the receipt's own profile (an accountant's client book) the receipt is shown, never changed.
  const readOnly = asked || profile === null;
  const { t } = useLanguage();
  const showToast = useToast();
  const [search, setSearch] = useState<ReceiptReviewSearch>({});
  const remove = useDeleteLibraryReceipt(profileId);
  const { open: confirming, ask: askDelete, cancel: cancelDelete, close: closeDelete, triggerRef: deleteTriggerRef } = useConfirmStep();
  const host = useMemo(() => ({ onDone }), [onDone]);
  const onDelete = () =>
    remove.mutate(receiptId, {
      onSuccess: onDeleted,
      onError: () => {
        closeDelete();
        showToast(t('hosted.booksCheck.failed'));
      },
    });
  const footer = readOnly ? undefined : confirming ? (
    <InPlaceConfirm message={t('hosted.booksCheck.deleteReceipt')} cancelLabel={t('common.cancel')} confirmLabel={t('common.delete')} busy={remove.isPending} onCancel={cancelDelete} onConfirm={onDelete} />
  ) : (
    <div className="drawer-footer-left">
      <Button ref={deleteTriggerRef} type="button" variant="danger" onClick={askDelete}>
        {t('common.delete')}
      </Button>
    </div>
  );
  return (
    <Drawer size="wide" title={t('hosted.receipts.review.title')} onClose={onClose} closeLabel={t('common.close')} readOnly={readOnly} footer={footer}>
      <ReceiptReviewHost.Provider value={host}>
        {readOnly || !profile ? <ReadOnlyReceipt receiptId={receiptId} profileId={profileId} /> : <ReceiptReviewBody receiptId={receiptId} profile={profile} back={null} search={search} setSearch={setSearch} />}
      </ReceiptReviewHost.Provider>
    </Drawer>
  );
}

function ReadOnlyReceipt({ receiptId, profileId }: { receiptId: string; profileId: string }) {
  const receipt = useReceipt(profileId, receiptId);
  if (!receipt.data) return <BrandLoader size={40} />;
  return <ReceiptPreview profileId={profileId} receipt={receipt.data} />;
}

function ReceiptReviewBody({ receiptId, profile, back, search, setSearch }: { receiptId: string; profile: HostedProfile; back: ReactNode; search: ReceiptReviewSearch; setSearch: (next: ReceiptReviewSearch) => void }) {
  const { t } = useLanguage();
  const receipt = useReceipt(profile.id, receiptId);
  // MUT-1143: the original email replaces the preview until Back.
  const [showEmail, setShowEmail] = useState(false);
  const me = useMe();
  const onward = useReviewOnward();
  const embedded = useReviewEmbedded();
  const { writable } = useWriteGate();
  const queue = useReceipts(profile.id, 'to_review');
  const movedToast = useMovedToast();
  const papersOn = useLinkedPapersOn();
  const [linkTo, setLinkTo] = useState(false);
  // The body stays mounted from one file to the next: the way is read once per file, when its block lands.
  const bodyRef = useRef<HTMLDivElement>(null);
  const loadedId = receipt.data?.id;
  useLayoutEffect(() => {
    const way = arriving.way;
    arriving.way = null;
    if (way && bodyRef.current) bodyRef.current.dataset.arrive = way;
  }, [loadedId]);
  // MUT-430: files being deleted (their Undo is up) are no longer in the queue.
  const held = useHeldReceiptIds(profile.id);
  const deleteReceipts = useDeleteReceipts(profile.id);
  // MUT-503 (DR2): Move only where there is somewhere to move to and this profile may be written.
  // MUT-305: a firm submitter's receipts stay on the firm.
  const canMove = writable && hasOtherProfiles(me, profile.id) && mayMoveReceiptsFrom(profile);
  /** DR4: on to the next receipt to review, as Approve does, with the toast naming where this one went. */
  const onMoved = (target: HostedProfile) => {
    const next = nextReceiptId(queue.data, receiptId);
    movedToast(target, receiptId);
    onward(next ? `/p/${profile.id}/expenses/receipts/${next}` : `/p/${profile.id}/expenses/receipts`);
  };

  /**
   * MUT-430 (F1): Delete has no confirm. The file leaves toward the next one at once, with an Undo for 6 s; Undo brings
   * the page back to it (focus on its Delete), the delete itself goes when the toast does.
   */
  const onDelete = () => {
    const next = nextReceiptId(queue.data?.filter((item) => !held.has(item.id)), receiptId);
    const here = `/p/${profile.id}/expenses/receipts/${receiptId}`;
    deleteReceipts([receiptId], 'review', () => {
      arriving.way = 'back';
      onward(here);
      window.setTimeout(() => document.querySelector<HTMLElement>('[data-receipt-delete]')?.focus(), 150);
    });
    arriving.way = 'next';
    onward(next ? `/p/${profile.id}/expenses/receipts/${next}` : `/p/${profile.id}/expenses/receipts`);
    window.setTimeout(() => {
      const heading = document.querySelector<HTMLElement>('main h1');
      if (heading) {
        heading.tabIndex = -1;
        heading.focus();
      }
    }, 150);
  };

  const onLinkedTo = () => {
    const next = nextReceiptId(queue.data, receiptId);
    onward(next ? `/p/${profile.id}/expenses/receipts/${next}` : `/p/${profile.id}/expenses/receipts`);
  };

  if (receipt.isError) {
    const gone = receipt.error instanceof ApiError && receipt.error.status === 404;
    return (
      <>
        {back}
        <PageHeader title={t('hosted.receipts.review.title')} />
        {gone ? (
          <Empty title={t('hosted.receipts.review.notFound.title')} body={t('hosted.receipts.review.notFound.body')} />
        ) : (
          <Empty title={t('hosted.states.unreachable.title')} action={<Button variant="secondary" size="sm" onClick={() => void receipt.refetch()}>{t('hosted.states.unreachable.retry')}</Button>} />
        )}
      </>
    );
  }
  if (!receipt.data) {
    return (
      <>
        {back}
        <div className="loading loading--section">
          <BrandLoader size={40} />
        </div>
      </>
    );
  }

  const filed = receipt.data.filingStatus === 'FILED';
  // MUT-309 (S7, D1): a firm profile that may write bills chooses Expense or Bill; `?as=bill` keeps the choice.
  const offerBill = billsVisible(profile) && billsWritable(profile, writable);
  // MUT-2070 (MUT-2029): a scan read as a supplier bill or tax invoice with no proof of payment opens on Not paid yet; the person can switch back.
  const suggestsBill = offerBill && receipt.data.suggest === 'BILL';
  const asBill = offerBill && (search.as === 'bill' || (search.as === undefined && suggestsBill));
  const backToExpense = () => {
    if (suggestsBill) trackBillSuggestionActed('keep_expense', 'review');
    setSearch({ ...search, as: suggestsBill ? 'expense' : undefined });
  };
  // DR1: beside the title, away from Approve: where the receipt belongs is decided before its fields.
  const tools = (
    <>
      {!filed && canMove && (
        <Button variant="secondary" size="sm" onClick={() => setSearch({ ...search, move: true })}>
          {t('hosted.receipts.move.action')}
        </Button>
      )}
      {!filed && papersOn && writable && (
        <Button variant="secondary" size="sm" onClick={() => setLinkTo(true)}>
          {t('hosted.linkedDocs.linkTo')}
        </Button>
      )}
      {!filed && writable && !embedded && (
        <Button variant="danger" size="sm" onClick={onDelete} data-receipt-delete>
          {t('common.delete')}
        </Button>
      )}
    </>
  );
  return (
    <>
      {back}
      {embedded ? (
        <div className="hp-receipt-review-tools">{tools}</div>
      ) : (
        <PageHeader title={t(filed ? 'hosted.receipts.review.filedTitle' : 'hosted.receipts.review.title')}>{tools}</PageHeader>
      )}
      {/* MUT-1075: it came in by email; the day it arrived (the sender's address is not kept) */}
      {/* MUT-1080: only the email icon; its words show on hover, focus or tap. MUT-1143: a press opens the original email. */}
      {receipt.data.source === 'email' && (
        <p className="hp-receipt-from">
          <EmailSourceMark interactive label={t('hosted.emailIn.filedFrom')} onPress={() => setShowEmail((on) => !on)} testId="receipt-original-email-open" />
        </p>
      )}
      {linkTo && papersOn && writable && <LinkToDrawer profileId={profile.id} receipt={receipt.data} onClose={() => setLinkTo(false)} onLinked={onLinkedTo} />}
      {search.move && canMove && <MoveReceiptDrawerHost profile={profile} receiptId={receiptId} onClose={() => setSearch({ ...search, move: undefined })} onMoved={onMoved} />}
      <div key={receipt.data.id} ref={bodyRef} className="hp-receipt-review" data-filing-status={receipt.data.filingStatus}>
        <section className="hp-receipt-review-preview">
          {showEmail && receipt.data.source === 'email' ? (
            <OriginalEmailPreview profileId={profile.id} receiptId={receipt.data.id} onBack={() => setShowEmail(false)} />
          ) : (
            <ReceiptPreview profileId={profile.id} receipt={receipt.data} />
          )}
        </section>
        <section className="hp-receipt-review-form">
          {filed ? (
            <FiledSummary profile={profile} receipt={receipt.data} />
          ) : (
            <>
              {/* MUT-441: the server is reading it; the form below works meanwhile and fills in when it's done. */}
              {receipt.readingShown && (
                <p className="hp-receipt-reading" role="status">
                  {t('hosted.receipts.review.reading')}
                </p>
              )}
              {/* MUT-1011: the one-line offer to fill the gaps with AI, only while OCR left one. */}
              {!asBill && <ReceiptAiOffer profileId={profile.id} receipt={receipt.data} />}
              {/* MUT-1420 (pick A): the Expense · Bill switch is the question's Not paid yet; a paid answer comes back to the expense form. */}
              {asBill && (
                <PaidHowRow
                  idPrefix="hosted-receipt-bill"
                  value=""
                  unpaid
                  unpaidOffered
                  showDue={false}
                  onPaid={backToExpense}
                  onUnpaid={backToExpense}
                  occurredOn=""
                  dueOn=""
                  onDue={() => undefined}
                />
              )}
              {asBill ? (
                <ReceiptBillForm key={`bill-${receipt.data.id}`} profile={profile} receipt={receipt.data} {...(suggestsBill ? { onBilled: () => trackBillSuggestionActed('to_pay', 'review') } : {})} />
              ) : (
                // MUT-1053/1054: a receipt the books check matched asks its question first; No opens this form.
                <ReviewMatchGate key={receipt.data.id} profile={profile} receipt={receipt.data}>
                  {({ pair }) => <ReviewForm key={receipt.data.id} profile={profile} receipt={receipt.data} pair={pair} {...(offerBill ? { onUnpaid: () => setSearch({ ...search, as: 'bill' }) } : {})} />}
                </ReviewMatchGate>
              )}
            </>
          )}
        </section>
      </div>
    </>
  );
}

function ReviewForm({ profile, receipt, pair = null, onUnpaid }: { profile: HostedProfile; receipt: ReceiptDetail; pair?: ReviewPair | null; onUnpaid?: () => void }) {
  const { t } = useLanguage();
  const showToast = useToast();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { writable } = useWriteGate();
  const queue = useReceipts(profile.id, 'to_review');
  const approve = useApproveReceipt(profile.id);
  const checkAfterApprove = useCheckAfterApprove(profile);
  const undoPair = useUndoFinding(profile.id);
  // A2: one attempt per mounted receipt (the form is keyed on its id).
  const attempt = useAttemptKey();
  const [banner, setBanner] = useState<string | null>(null);

  // The suggestion at mount fills the form's defaults; one that lands later (MUT-441) is `late`, below.
  // MUT-302 (OV1): VAT is read into the form on a firm profile only, the one whose form shows it.
  const [prefill] = useState(() => suggestionToFormValues(receipt.suggested, { currencies: HOSTED_CURRENCIES, firm: profile.business }));
  // MUT-303 (D6): the matched vendor's currency and VAT fill only what the receipt didn't read (R5), the currency only
  // while no amount was read (R6). Defaults, not dirty, so a later reading may still replace them.
  // A currency the receipt read that the portal doesn't offer (A14) counts as read too (review #8).
  const readFields = { currency: prefill.values.currency !== undefined || prefill.unsupported !== null, vat: prefill.values.vatTreatment !== undefined };
  const [mountFill] = useState(() =>
    vendorDefaultFills(receipt.vendorDefaults, { ...emptyExpenseValues(profile.timezone), ...prefill.values }, readFields, profile.business),
  );
  const [vendorFilled, setVendorFilled] = useState<VendorFilled>(mountFill);
  // MUT-970: what the person filled in for this receipt wins over what was read and the vendor's usual.
  const draft = { ...(receipt.draft?.categoryId ? { categoryId: receipt.draft.categoryId } : {}), ...(receipt.draft?.customerId ? { clientId: receipt.draft.customerId } : {}) };
  const expenseForm = useHostedExpenseForm({ profileId: profile.id, timezone: profile.timezone, initialValues: { ...prefill.values, ...mountFill, ...draft } });
  const { form, categoriesLoading, errorLabels, picks } = expenseForm;
  const chequesOn = useChequesOn();
  // Before the late suggestion, so a value the receipt reads in the same answer still wins over the vendor's.
  useLateVendorDefaults(form, receipt.vendorDefaults, readFields, profile.business, vendorFilled, setVendorFilled);
  const late = useLateSuggestion(form, receipt.suggested, profile.business, vendorFilled, prefill.values);
  const current = useWatch({ control: form.control, name: SUGGESTED_FORM_FIELDS });
  // MUT-775: the category the vendor filled, while the field still holds it (its hint and the autofill underline).
  const categoryId = useWatch({ control: form.control, name: 'categoryId' });
  const categoryFilled = vendorFilled.categoryId !== undefined && categoryId === vendorFilled.categoryId;
  // MUT-1010/1011: the category the AI picked, while the field still holds it (the same underline, not the vendor's hint).
  const aiCategory = late?.values.categoryId ?? prefill.values.categoryId;
  const categoryFromAi = !categoryFilled && aiCategory !== undefined && categoryId === aiCategory;

  const hints = useMemo(() => {
    const out: Partial<Record<HostedExpenseHintField, string>> = {};
    // MUT-1011: a field the AI read always says to check it, whatever its confidence; its category reads like any prefilled one (ux §3.6).
    const checkAi = (field: SuggestedField, fromAi: SuggestionPrefill['fromAi']) => (field === 'category' ? undefined : fromAi[field]);
    const fromReceipt = (confidence: number, ai?: true) => t(confidence < LOW_CONFIDENCE || ai ? 'hosted.receipts.review.fromReceiptUnsure' : 'hosted.receipts.review.fromReceipt');
    const receiptSays = (unsupported: NonNullable<SuggestionPrefill['unsupported']>) =>
      unsupported.amount
        ? t('hosted.receipts.review.receiptSays', { currency: unsupported.currency, amount: unsupported.amount })
        : t('hosted.receipts.review.receiptSaysCurrency', { currency: unsupported.currency });
    for (const [field, confidence] of Object.entries(prefill.prefilled) as [SuggestedField, number][]) out[field] = fromReceipt(confidence, checkAi(field, prefill.fromAi));
    // A14: what the receipt said, beside the amount the form leaves empty.
    if (prefill.unsupported) out.amount = receiptSays(prefill.unsupported);
    // MUT-302 (D6): a VAT amount with no usable rate is only said, beside the empty rate.
    if (prefill.vatRead) out.vat = t('hosted.receipts.review.vatRead', { amount: prefill.vatRead });
    // MUT-775: the vendor's last category, said once under the field it filled.
    if (categoryFilled) out.category = t('hosted.receipts.review.fromVendor');
    if (late) {
      // R10 #9: a hint only where the late suggestion's value is what the field holds (it filled it).
      const now = Object.fromEntries(SUGGESTED_FORM_FIELDS.map((name, i) => [name, current[i]]));
      for (const [field, confidence] of Object.entries(late.prefilled) as [SuggestedField, number][]) {
        const name = FORM_FIELD_OF[field];
        if (late.values[name] !== undefined && now[name] === late.values[name]) out[field] = fromReceipt(confidence, checkAi(field, late.fromAi));
      }
      if (late.unsupported && !out.amount && now.amount === '') out.amount = receiptSays(late.unsupported);
      if (late.vatRead && !out.vat && now.vatTreatment === '') out.vat = t('hosted.receipts.review.vatRead', { amount: late.vatRead });
    }
    return out;
  }, [prefill, late, current, categoryFilled, t]);


  // MUT-1792 (AC5): a read that found no date leaves the form's day at today; say so, until the person sets it.
  const { dirtyFields, touchedFields } = useFormState({ control: form.control, name: 'occurredAt' });
  const dateUnread = receipt.reading === 'done' && !receipt.suggested?.date && !dirtyFields.occurredAt && !touchedFields.occurredAt;
  const unreadHints = dateUnread ? { date: t('hosted.receipts.review.dateNotRead') } : undefined;

  const reviewPath = (id: string) => `/p/${profile.id}/expenses/receipts/${id}`;

  const onward = useReviewOnward();
  const goNext = (next: string | null) => onward(next ? reviewPath(next) : `/p/${profile.id}/expenses/receipts`);

  const saveFailure = useSaveFailure();
  const onSubmit = async (values: HostedExpenseFormValues) => {
    setBanner(null);
    saveFailure.clear();
    // MUT-633: a receipt in a currency MTB3A doesn't take is never filed in the form's default currency unseen: the currency is picked by hand.
    const currencyState = form.getFieldState('currency');
    if ((prefill.unsupported ?? late?.unsupported) && !currencyState.isDirty && !currencyState.isTouched) {
      setBanner(t('hosted.receipts.review.pickCurrency'));
      return;
    }
    // A1: no `suggested` (approve would replace the stored one, and the portal reads nothing); A13: no captureSource.
    // MUT-1424: paid by cheque, the expense carries the cheque; the scanned document stays its receipt, the cheque photo is the proof.
    let cheque: ChequeInput | null = null;
    if (chequesOn && values.paidWith === 'CHEQUE') {
      const checked = checkExpenseCheque(expenseForm.cheque.drafts, values.currency, values.amount, values.occurredAt);
      expenseForm.cheque.setErrors(checked.errors);
      expenseForm.cheque.setBlockError(checked.block);
      if (!checked.cheque) return;
      cheque = checked.cheque;
    }
    const body = { ...createExpenseBody(values, { firm: profile.business }), ...(cheque ? { cheque } : {}), ...(pair && pair.fileWith.length > 0 ? { fileWith: pair.fileWith } : {}) };
    // A13: the next receipt from the list as it stands, before approving invalidates it.
    const next = nextReceiptId(queue.data, receipt.id);
    try {
      const result = await approve.mutateAsync({ receiptId: receipt.id, body, idempotencyKey: attempt.keyFor({ receiptId: receipt.id, body }) });
      attempt.succeeded();
      // MUT-574: an approved invoice with an allocation number is checked, after the fact; the answer never gates the approve.
      if (result.expense.allocationNumber) checkAfterApprove(result.expense.id);
      // A14: the same opt-in count as the drawer's new expense, its currency and nothing else. MUT-1080 (contract 2.40.0):
      // plus how the receipt came, whether the person changed what it read and, for an email, the hours it waited.
      void trackPortal('expense_recorded', { currency: values.currency, ...approvalFacts(receipt, { ...prefill.values, ...late?.values }, values) });
      if (paidHowAsked(profile)) void trackPortal('expense_paid_answered', { answer: paidAnswerEvent(values.paidWith ?? ''), source: 'scan' });
      if (cheque) trackChequesSaved(expenseForm.cheque.drafts, 'expense', values.occurredAt, 'expense');
      useSavedFlashStore.getState().markSaved({ kind: 'expense', ids: [result.expense.id], profileId: profile.id });
      // MUT-1142 (Basel's rule): no toast, banner or sentence for a first emailed approval; the email icon on the receipt carries the words.
      if (pair) {
        // MUT-1054: a pair recorded as one expense is the check's R2 fix; its Undo unfiles the other documents, the expense stays.
        trackBooksCheck('books_check_finding_applied', { rule: 'r2', confidence: 'exact', place: 'review' });
        void queryClient.invalidateQueries({ queryKey: booksCheckKey(profile.id, 'latest') });
        showToast(t('hosted.booksCheck.toast.R2'), {
          tone: 'info',
          motion: 'undo',
          action: { label: t('hosted.booksCheck.undo'), onAction: () => void undoPair.mutateAsync(pair.findingId).then((r) => showToast(t(r.undone ? 'hosted.booksCheck.toast.undone' : 'hosted.booksCheck.changed'), { tone: 'info' }), () => showToast(t('hosted.booksCheck.failed'))) },
        });
      } else showToast(t('hosted.receipts.review.filed'), { tone: 'info' });
      goNext(next);
    } catch (error) {
      // A2: the server keeps a 4xx answer as final under its key, so the next try needs a new one; a network error or a
      // 5xx keeps the key, so a retry that already landed replays instead of filing twice.
      if (error instanceof ApiError && error.status >= 400 && error.status < 500) attempt.succeeded();
      // A10: before the expense mapper, which would show a 409 as a stale version.
      if (error instanceof ApiError && error.code === 'CONFLICT' && apiErrorReason(error) === 'RECEIPT_ALREADY_FILED') {
        const expenseId = (error.details as { expenseId?: unknown } | null)?.expenseId;
        showToast(
          t('hosted.receipts.review.alreadyFiled'),
          typeof expenseId === 'string'
            ? { action: { label: t('hosted.receipts.review.openExpense'), onAction: () => void navigate({ to: `/p/${profile.id}/expenses`, search: { expense: expenseId } }) } }
            : undefined,
        );
        // The receipt refetches into its Filed view.
        invalidateReceipts(queryClient, profile.id);
        return;
      }
      if (error instanceof ApiError && error.code === 'VALIDATION_FAILED' && apiErrorReason(error) === 'ATTACHMENT_NOT_READY') {
        setBanner(t('hosted.receipts.errors.notReady'));
        return;
      }
      // MUT-1384: a failure the person can't fix shows here with Ask for help (desk on), not as a toast.
      if (saveFailure.capture(error)) return;
      applyExpenseApiError(error, form.setError, errorLabels, showToast);
    }
  };

  if (categoriesLoading) {
    return (
      <div className="loading loading--section">
        <BrandLoader size={40} />
      </div>
    );
  }

  const next = nextReceiptId(queue.data, receipt.id);
  return (
    <>
      {banner && (
        <div className="hp-banner hp-banner-error" role="alert">
          <ErrorIcon className="hp-banner-icon" />
          <span>{banner}</span>
        </div>
      )}
      <SaveFailedBanner failure={saveFailure.failure} />
      {!writable && (
        <p className="hp-readonly" role="note">
          <LockIcon className="hp-banner-icon" />
          <span>{t('hosted.billing.gate.drawerNote')}</span>
        </p>
      )}
      {/* noValidate, as the drawer: the schema and the server say what is wrong at the field. */}
      <form id={FORM_ID} onSubmit={picks.guard(form.handleSubmit(onSubmit))} noValidate>
        <ReadOnlyFields readOnly={!writable}>
          {/* MUT-775 (motion-autofill): the peach underline under the category the vendor filled, keyed so a late fill replays it. */}
          <div className="hp-autofill-scope" data-autofill={categoryFilled || categoryFromAi ? 'category' : undefined} key={categoryFilled || categoryFromAi ? `fill-${categoryId}` : 'none'}>
          <HostedExpenseFields
            categoryPlace="receipt_review"
            payee={receipt.suggested?.transfer === true}
            expenseForm={expenseForm}
            profileId={profile.id}
            timezone={profile.timezone}
            canAddClient={canAddClient(profile)}
            readOnly={!writable}
            idPrefix="hosted-receipt"
            hints={hints}
            unreadHints={unreadHints}
            firm={profile.business}
            allocationNumberNeeded={receipt.allocationNumberExpected === true}
            prefillDefaults
            readFields={readFields}
            vendorFilled={vendorFilled}
            onVendorFill={(fills) => setVendorFilled((prev) => ({ ...prev, ...fills }))}
            paidHow={paidHowAsked(profile) ? { surface: 'review' as const, unpaidOffered: onUnpaid !== undefined, ...(chequesOn ? { cheque: true } : {}), ...(onUnpaid ? { onUnpaid } : {}) } : undefined}
          />
          </div>
        </ReadOnlyFields>
      </form>
      {/* MUT-1647 (option A): the AI was not asked, the reads are used up: one quiet line under the fields. */}
      {receipt.aiSkipped === 'limit' && <ReceiptAiLimitLine profile={profile} />}
      <div className="hp-receipt-actions">
        {writable && (
          <Button type="submit" form={FORM_ID} disabled={approve.isPending || picks.pending}>
            {t(approve.isPending ? 'hosted.receipts.review.approving' : 'hosted.receipts.review.approve')}
          </Button>
        )}
        {next && (
          <Link to={reviewPath(next)} className="hp-link hp-receipt-next">
            {t('hosted.receipts.review.next')} <span aria-hidden="true" className="hp-receipt-next-arrow">→</span>
          </Link>
        )}
      </div>
    </>
  );
}

/** The suggestion's fields as the form names them. */
const FORM_FIELD_OF = { date: 'occurredAt', amount: 'amount', currency: 'currency', vendor: 'vendor', vat: 'vatTreatment', allocationNumber: 'allocationNumber', category: 'categoryId' } as const satisfies Record<SuggestedField, keyof HostedExpenseFormValues>;
const SUGGESTED_FORM_FIELDS = ['occurredAt', 'amount', 'currency', 'vendor', 'vatTreatment', 'allocationNumber', 'categoryId'] as const;
type SuggestedFormField = (typeof SUGGESTED_FORM_FIELDS)[number];
/** Fields that start empty: filled only while still empty. The date and currency always hold a value: filled while it is still the default. */
const STARTS_EMPTY: readonly SuggestedFormField[] = ['amount', 'vendor', 'allocationNumber', 'categoryId'];

/**
 * MUT-303 (review #1): vendor defaults that arrive after the page opened (the server finished reading and the read
 * registration no. or name now names a saved vendor). The same rule as at mount: only fields nothing read and nobody
 * changed, the currency only while no amount is typed, VAT only on a firm; a VAT a vendor filled is a default too.
 * The fills are worked out when the prop changes (React's "adjust state when a prop changes") and written into the
 * form by the effect, which sets no React state.
 */
function useLateVendorDefaults(
  form: HostedExpenseForm['form'],
  defaults: ReceiptDetail['vendorDefaults'],
  readFields: { currency: boolean; vat: boolean },
  firm: boolean,
  vendorFilled: VendorFilled,
  setVendorFilled: (update: (prev: VendorFilled) => VendorFilled) => void,
) {
  const [seen, setSeen] = useState(defaults);
  const [pending, setPending] = useState<ReturnType<typeof vendorDefaultFills> | null>(null);
  if (defaults !== seen) {
    setSeen(defaults);
    const values = form.getValues();
    const changed = (name: 'currency' | 'vatTreatment' | 'vatRate' | 'categoryId') => {
      const state = form.getFieldState(name);
      return state.isDirty || state.isTouched;
    };
    const vendorsVat = vendorFilled.vatTreatment !== undefined && values.vatTreatment === vendorFilled.vatTreatment;
    const fills = vendorDefaultFills(
      defaults,
      { ...values, vatTreatment: vendorsVat ? '' : values.vatTreatment },
      { currency: readFields.currency || changed('currency'), vat: readFields.vat || changed('vatTreatment') || changed('vatRate'), category: changed('categoryId') },
      firm,
    );
    if (fills.currency || fills.vatTreatment || fills.categoryId) {
      setPending(fills);
      setVendorFilled((prev) => ({ ...prev, ...fills }));
    }
  }
  useEffect(() => {
    if (!pending) return;
    if (pending.currency) form.setValue('currency', pending.currency);
    if (pending.categoryId) form.setValue('categoryId', pending.categoryId);
    if (pending.vatTreatment) {
      form.setValue('vatTreatment', pending.vatTreatment);
      form.setValue('vatRate', pending.vatRate ?? '');
    }
  }, [form, pending]);
}

/**
 * MUT-441 §4, R10 #9: a suggestion that lands after the page opened (the server finished reading). It fills a field
 * only when the person hasn't changed it (typed, picked, or typed then cleared: any change event counts, and so does
 * touched or dirty) and it is still empty (amount, vendor) or still its default (date, currency); the amount only in
 * the currency it was read in. Nothing is filled while Approve is in flight; an Approve that fails then fills what is
 * still untouched (the effect re-runs when submitting ends). MUT-302: a read rate fills the VAT row only while the
 * person hasn't touched it and it still records none. Returns the late suggestion, for hints.
 */
function useLateSuggestion(
  form: HostedExpenseForm['form'],
  suggested: ExpenseReceipt['suggested'],
  firm: boolean,
  vendorFilled: { vatTreatment?: string } = {},
  initial: Partial<HostedExpenseFormValues> = {},
): SuggestionPrefill | null {
  const changed = useRef(new Set<string>());
  // MUT-1011: the amount a suggestion put in the form last, so the AI's re-check may replace it while nobody has touched it.
  const suggestedAmount = useRef(initial.amount);
  useEffect(() => {
    const subscription = form.watch((_values, { name, type }) => {
      if (type === 'change' && name) changed.current.add(name);
    });
    return () => subscription.unsubscribe();
  }, [form]);

  // React's "adjust state when a prop changes", not an effect (react-hooks v7 set-state-in-effect).
  const [seen, setSeen] = useState(suggested);
  const [late, setLate] = useState<SuggestionPrefill | null>(null);
  if (suggested !== seen) {
    setSeen(suggested);
    setLate(suggested ? suggestionToFormValues(suggested, { currencies: HOSTED_CURRENCIES, firm }) : null);
  }

  // Subscribed, so the fill below runs again when an Approve that held it back ends (MUT-441 review).
  const { isSubmitting } = useFormState({ control: form.control });
  useEffect(() => {
    if (!late || isSubmitting) return;
    const untouched = (name: SuggestedFormField) => {
      const state = form.getFieldState(name);
      return !changed.current.has(name) && !state.isDirty && !state.isTouched;
    };
    const fillable = (name: SuggestedFormField) => untouched(name) && (!STARTS_EMPTY.includes(name) || !form.getValues(name));
    for (const name of ['occurredAt', 'currency', 'vendor', 'allocationNumber', 'categoryId'] as const) {
      const value = late.values[name];
      if (value !== undefined && fillable(name)) form.setValue(name, value);
    }
    // An amount read in another currency than the one the form now holds would be the wrong number. MUT-1011: the amount a
    // suggestion filled earlier (OCR's, unsure) is replaced by the AI's re-check while the person hasn't touched it.
    const amountOpen = untouched('amount') && (!form.getValues('amount') || form.getValues('amount') === suggestedAmount.current);
    if (late.values.amount !== undefined && amountOpen && form.getValues('currency') === late.values.currency) {
      form.setValue('amount', late.values.amount);
      suggestedAmount.current = late.values.amount;
    }
    // MUT-303 (R5): a VAT the vendor filled is a default too; what the receipt read replaces it.
    const vatOpen = form.getValues('vatTreatment') === '' || (vendorFilled.vatTreatment !== undefined && form.getValues('vatTreatment') === vendorFilled.vatTreatment);
    if (late.values.vatTreatment && late.values.vatRate !== undefined && untouched('vatTreatment') && !changed.current.has('vatRate') && vatOpen) {
      form.setValue('vatTreatment', late.values.vatTreatment);
      form.setValue('vatRate', late.values.vatRate);
    }
  }, [form, late, isSubmitting, vendorFilled]);

  return late;
}

/** D10, A3: the expense a filed receipt sits on, from the gallery's list item when cached, else the expense itself. */
function FiledSummary({ profile, receipt }: { profile: HostedProfile; receipt: ExpenseReceipt }) {
  // MUT-309 (B308-13): a receipt filed on a bill says so and opens the bill.
  if (receipt.billId) return <FiledOnBill profileId={profile.id} billId={receipt.billId} />;
  return <FiledOnExpense profile={profile} receipt={receipt} />;
}

function FiledOnBill({ profileId, billId }: { profileId: string; billId: string }) {
  const { t } = useLanguage();
  return (
    <div className="hp-receipt-filed">
      <h2 className="hp-receipt-filed-title">{t('hosted.bills.receipt.onBill')}</h2>
      <Link to={`/p/${profileId}/expenses`} search={{ view: 'bills', bill: billId }} className="hp-link" data-testid="receipt-open-bill">
        {t('hosted.bills.posted.open')}
      </Link>
    </div>
  );
}

function FiledOnExpense({ profile, receipt }: { profile: HostedProfile; receipt: ExpenseReceipt }) {
  const { t, language } = useLanguage();
  const queryClient = useQueryClient();
  const listed = cachedListItem(queryClient, profile.id, receipt.id)?.expense ?? null;
  const fetched = useExpense(profile.id, listed ? '' : (receipt.expenseId ?? ''));
  const shown = listed ?? fetched.data ?? null;
  const expenseId = receipt.expenseId;

  return (
    <div className="hp-receipt-filed">
      <h2 className="hp-receipt-filed-title">{t('hosted.receipts.review.onExpense')}</h2>
      {shown ? (
        <>
          <dl className="hp-receipt-filed-facts">
            {(shown.vendor || shown.title) && (
              <div>
                <dt>{t(!shown.vendor ? 'hosted.expenses.drawer.title' : receipt.suggested?.transfer ? 'hosted.cheques.fields.payeeName' : 'hosted.expenses.drawer.vendor')}</dt>
                <dd>
                  <bdi>{shown.vendor ?? shown.title}</bdi>
                </dd>
              </div>
            )}
            <div>
              <dt>{t('hosted.expenses.drawer.amount')}</dt>
              <dd>
                <DecimalAmount value={shown.amount} currency={shown.currency} />
              </dd>
            </div>
            <div>
              <dt>{t('hosted.expenses.drawer.date')}</dt>
              <dd>{formatDay(shown.occurredOn, language)}</dd>
            </div>
          </dl>
          {/* The day the document itself entered the app. */}
          <AddedLine at={receipt.createdAt} date={shown.occurredOn} timeZone={profile.timezone} />
        </>
      ) : (
        fetched.isLoading && (
          <div className="loading loading--section">
            <BrandLoader size={24} />
          </div>
        )
      )}
      {expenseId && (
        <Link to={`/p/${profile.id}/expenses`} search={{ expense: expenseId }} className="hp-link" data-testid="receipt-open-expense">
          {t('hosted.receipts.review.openExpense')}
        </Link>
      )}
    </div>
  );
}
