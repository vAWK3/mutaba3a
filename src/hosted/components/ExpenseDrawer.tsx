import { RecordQuestionSection } from '../inquiries/RecordQuestionSection';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { markQuickEntrySaved } from '../analytics/quickEntryAnalytics';
import { useQueryClient } from '@tanstack/react-query';
import { CaptureSourceBadge } from './CaptureSourceBadge';
import { Badge } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import { useLanguage } from '../../lib/i18n/core';
import type { Language } from '../../lib/i18n/types';
import { trackAllocationChecked, trackAllocationFilled } from '../analytics/allocationAnalytics';
import { needsAllocationCheck, useCheckSavedExpense, useTaxAuthorityConnected } from '../data/allocationCheckQueries';
import { clearExpensePrefill, peekExpensePrefill } from './expenseForm/expensePrefill';
import { useFileReceiptOnExpense } from '../data/receiptQueries';
import { expenseKey, useCreateExpense, useDeleteExpense, useExpense, useUpdateExpense } from '../data/expenseQueries';
import { useToast } from './Toast';
import { ErrorIcon } from '../../components/icons/generated';
import { useSavedFlashStore } from '../../lib/savedFlashStore';
import { ReceiptUploader } from './ReceiptUploader';
import { CreditLineRow } from './credits/CreditLineRow';
import { LinkedPapers } from './linked/LinkedPapers';
import { Link } from '@tanstack/react-router';
import { BillCreditPane } from './bills/BillCreditPane';
import { creditSubjectOf } from '../data/supplierCreditRules';
import { useSupplierCreditsOn } from '../data/supplierCreditQueries';
import { expenseNeedsReceipt, paperRowOf } from '../data/linkedPapers';
import { useLinkedPapersOn } from '../data/linkedPapersQueries';
import { billsWritable } from '../data/billRules';
import { QueuedReceipts } from './ReceiptPickButton';
import { Drawer, ReadOnlyFields } from './Drawer';
import { InPlaceConfirm, useConfirmStep } from './InPlaceConfirm';
import { formatDecimal } from '../format/DecimalAmount';
import { formatDay } from '../format/dates';
import { applyExpenseApiError } from './expenseApiErrors';
import { useAttemptKey } from '../data/attemptKey';
import { useHeldCreate } from './SaveMoment/useHeldCreate';
import { ApiError, apiErrorReason, type CreateExpenseRequest, type Currency, type Expense, type ExpenseDetail, type UpdateExpenseRequest } from '../api/client';
import { HOSTED_CURRENCIES } from '../format/currencies';
import { BrandLoader } from '../../components/brand/BrandLoader';
import { trackPortal } from '../analytics/portalAnalytics';
import { payeeSourceOf } from '../analytics/vendorSuggestions';
import { InGroupsLine } from './groups/InGroupsLine';
import { revertBodyOf } from '../lib/expenseRevert';
import { createExpenseBody, updateExpenseAllocationNumber, updateExpenseMoney, updateExpenseVat, useHostedExpenseForm, vatValuesOf, type HostedExpenseFormValues } from './expenseForm/useHostedExpenseForm';
import { HostedExpenseFields } from './expenseForm/HostedExpenseFields';
import { ChequeLink } from '../pages/cheques/ChequeLink';
import { checkExpenseCheque } from './cheques/chequeForm';
import { trackChequesSaved } from './cheques/chequeAnalytics';
import { useAttachExpenseCheque, useChequesOn } from '../data/chequeQueries';
import { clearHandOver, peekHandOver } from './cheques/chequeHandOver';
import { ChequeDetailsAdder } from './cheques/ChequeDetailsAdder';
import { useChequeAccount } from './cheques/useChequeAccount';
import { PostedByBillNote } from './bills/PostedByBillNote';
import { ClosedMonthNotice } from './ClosedMonthNotice';
import { OfficeReopenNotice } from './OfficeReopenNotice';
import { OfficeWroteMark } from './OfficeWroteMark';
import { officeWriterText, officeWroteWhen } from './officeWriterText';
import { writerOf } from '../pages/client-books/clientBookWriteRules';
import { closedMonthOf } from '../data/closeRules';
import { useMeOrNull, useOptionalProfile } from '../session/me';
import { billingGateOf } from '../data/trialPrompt';
import { useMakeBill } from '../data/billQueries';
import { asPaidAnswer, effectiveDueOn, paidAnswerEvent, paidHowAsked, unpaidOffered, updatePaidWith, makeBillRefusalKey } from '../data/paidHow';
import { termDaysOf } from '../data/billRules';
import { updatePaymentAccountId } from '../data/paymentAccountRules';
import { WaysToLog } from './WaysToLog';
import { useWaysToLog, waysBeyondTyping } from './waysRules';
import { useReceiptsAvailability } from '../data/receiptQueries';
import { SaveFailedBanner } from '../support/SaveFailedBanner';
import { useSaveFailure } from '../support/saveFailure';
import { AddedLine } from './AddedLine';
import { useShownName } from '../data/businessName';

export type { HostedExpenseFormValues } from './expenseForm/useHostedExpenseForm';

/**
 * The hosted portal's expense capture (MUT-44). Builds on
 * `components/expenses/ExpenseFormFields` — amount/currency/date/title/
 * category/notes — with its own vendor field (free text with the profile's
 * vendors as suggestions, MUT-254), client and project pickers, and its own CreateExpense/
 * UpdateExpense/DeleteExpense wiring. See mut-44-expense-capture.md §3/§6a.
 * MUT-260 (D6): the form's state and fields live in `expenseForm/`, shared with the receipt review page.
 *
 * MUT-491: a new expense can carry receipts. They wait in the drawer (QueuedReceipts) until Save creates the expense;
 * then the drawer becomes that expense's edit drawer (`onCreated`, `?expense=<id>`) and its uploader sends them.
 * All landed and nothing edited since: it closes with Saved. Any failed: it stays open with the failure on that file.
 */

export interface ExpenseDrawerProps {
  profileId: string;
  mode: 'create' | 'edit';
  expenseId?: string;
  onClose: () => void;
  /** The profile's IANA zone, for the default date (MUT-133 D5); the browser calendar when absent. */
  timezone?: string;
  /** Called instead of `onClose` after a delete, so the list can drop an anchor on the deleted record (MUT-91). */
  onDeleted?: (expenseId: string) => void;
  /** The client field offers "Add client: «name»" (`canAddClient(profile)`, MUT-286). */
  canAddClient?: boolean;
  /** MUT-2137: a new expense that starts from a customer: the Assign to a customer switch opens on with them. */
  initialClientId?: string;
  /** MUT-1457: a project page's Log expense opens with its project set. */
  initialProjectId?: string;
  /** MUT-361: the profile is read-only (lapse gate): the expense opens to be read, with nothing to save or delete. */
  readOnly?: boolean;
  /**
   * MUT-491: a new expense with receipts was created; the caller opens it in edit mode (`?expense=<id>`) and this
   * same drawer uploads them there. Without it, the new-expense drawer offers no receipts.
   */
  onCreated?: (expenseId: string) => void;
  /** MUT-302, MUT-960: a business profile (`profile.business`), so the form shows the VAT row and saves its VAT. */
  firm?: boolean;
  /** MUT-1419: the person already chose Type it on the empty page's ways, so the drawer opens on its form, not on the ways again. */
  startTyping?: boolean;
  /** MUT-319: the profile's `defaultCurrency`; a new expense opens in it when the drawer offers it, else USD. */
  defaultCurrency?: Currency;
  /**
   * MUT-589: Move, beside Delete, opens the move drawer for this expense. The caller passes it only where there is
   * another profile and the profile is writable and signed in; without it there is no Move.
   */
  onMove?: (expenseId: string) => void;
  /** MUT-307: the person is a firm SUBMITTER: their rejected row saves as Resubmit (DR9). */
  submitter?: boolean;
  /** MUT-307: the firm requires approval, so a submitter's approved row opens to be read only (§4.2 own). */
  approvalOn?: boolean;
  /** MUT-1728: an accountant's office writing in a client's book: a closed month offers «Reopen {month}» (decision #8). */
  officeReopen?: boolean;
  /** MUT-2070: the drawer opens on Not paid yet (Needs receipt's To pay), the saved expense becoming a bill. */
  startUnpaid?: boolean;
  /** MUT-2070: the expense became a bill (To pay offered on Needs receipt). */
  onBilled?: () => void;
  /** MUT-1942 (`?paidBy=cheque`): a new expense opens on Cheque, where the profile asks how it was paid and CHEQUES is on. */
  startPaidBy?: 'cheque';
  /** MUT-2091: an edit was saved; the body's field names say what changed (the Books check re-checks its row). */
  onSaved?: (expenseId: string, changed: readonly string[], undo: ExpenseEditUndo) => void;
  /**
   * MUT-2206: Delete (after its confirm) hands the expense to the caller instead of deleting it: the caller holds the
   * delete behind an Undo toast and sends it when the toast goes. The drawer closes through `onDeleted` (else `onClose`).
   */
  holdDelete?: (expense: Expense) => void;
  /** MUT-2542: an approver looks at the expense and its receipt before deciding: nothing here is edited, and these are the footer. */
  decision?: ReactNode;
}

/** MUT-2206: what puts an edit back: the previous values of the fields it changed, against the version it saved. */
export interface ExpenseEditUndo {
  body: UpdateExpenseRequest;
  version: string;
}

/**
 * MUT-2091: the fields an edit changed. Money, VAT and how it was paid are in the body only when they changed; the rest
 * are always sent, so they count when they differ from the saved expense (null and missing are the same).
 */
function changedKeys(saved: object, body: object): string[] {
  const before = saved as Record<string, unknown>;
  return Object.entries(body)
    .filter(([key, value]) => !(key in before) || (before[key] ?? null) !== (value ?? null))
    .map(([key]) => key);
}

/** A new expense's currency (MUT-319): the profile's, when the drawer offers it, else USD (as the income drawer's). */
function newExpenseCurrency(profileCurrency: Currency | undefined): Currency {
  return profileCurrency && (HOSTED_CURRENCIES as readonly string[]).includes(profileCurrency) ? profileCurrency : 'USD';
}

export function ExpenseDrawer({ profileId, mode, expenseId, onClose, timezone, onDeleted, canAddClient = false, initialClientId, initialProjectId, readOnly = false, onCreated, firm = false, startTyping = false, defaultCurrency, onMove, submitter = false, approvalOn = false, officeReopen = false, startUnpaid = false, onBilled, startPaidBy, onSaved, holdDelete, decision }: ExpenseDrawerProps) {
  const bizName = useShownName();
  // After-save feedback (R1 via HP1, MUT-91): always from the drawer, the one
  // place that knows a save happened (ADR-057 §4). Delete marks nothing.
  const markSaved = (id: string, confirmed = false) => useSavedFlashStore.getState().markSaved({ kind: 'expense', ids: [id], profileId, ...(confirmed ? { confirmed } : {}) });
  const { t, language } = useLanguage();
  const showToast = useToast();
  const queryClient = useQueryClient();

  const { data: existingExpense, isLoading: expenseLoading } = useExpense(profileId, expenseId ?? '');

  const createMutation = useCreateExpense(profileId);
  const attempt = useAttemptKey();
  const holdCreate = useHeldCreate();
  const updateMutation = useUpdateExpense(profileId);
  const deleteMutation = useDeleteExpense(profileId);
  const makeBill = useMakeBill(profileId);
  const me = useMeOrNull();

  // MUT-319: a new expense opens in the profile's currency; an edit refills from the expense, its own currency kept.
  // MUT-1827: the own-cheque card's Record as a payment, An expense, arrives with the cheque read: amount, payee and Cheque filled.
  const [handed] = useState(() => (mode === 'create' ? peekHandOver('expense') : null));
  useEffect(() => {
    if (handed) clearHandOver();
  }, [handed]);
  // MUT-574: the allocation check's Add as expense hands over what the Tax Authority reported (and the invoice uploaded).
  const [prefill] = useState(() => (mode === 'create' ? peekExpensePrefill() : null));
  useEffect(() => {
    if (prefill) clearExpensePrefill();
  }, [prefill]);
  const chequesOn = useChequesOn();
  const paidProfile = useOptionalProfile();
  const startOnCheque = mode === 'create' && startPaidBy === 'cheque' && chequesOn && !!paidProfile && paidHowAsked(paidProfile);
  const expenseForm = useHostedExpenseForm({
    profileId,
    timezone,
    initialValues: mode === 'create' ? { currency: handed?.currency ?? newExpenseCurrency(defaultCurrency), ...(startOnCheque ? { paidWith: 'CHEQUE' as const } : {}), ...(handed ? { amount: handed.draft.amount, vendor: handed.draft.drawerName, paidWith: 'CHEQUE' as const } : {}), ...(initialClientId ? { clientId: initialClientId } : {}), ...(initialProjectId ? { projectId: initialProjectId } : {}), ...(prefill ? prefill.values : {}) } : undefined,
    ...(handed ? { initialCheque: [handed.draft] } : {}),
  });
  const attachCheque = useAttachExpenseCheque(profileId);
  const connected = useTaxAuthorityConnected(useOptionalProfile());
  const checkSaved = useCheckSavedExpense(profileId);
  const fileReceipt = useFileReceiptOnExpense(profileId);
  const chequeProfile = useOptionalProfile();
  const chequeAccountOf = useChequeAccount(chequeProfile ?? { id: profileId, role: null, owned: false });
  const { form, categoriesLoading, errorLabels, picks, unpaid, vendorOrigin } = expenseForm;
  const { handleSubmit, reset, setError } = form;
  // Read while rendering, so react-hook-form tracks it (its formState is a proxy that only updates what was read).
  const { isDirty } = form.formState;

  // MUT-491: receipts picked for a new expense, then the files handed to its edit drawer once Save created it.
  const [queued, setQueued] = useState<File[]>([]);
  const [handOff, setHandOff] = useState<{ expenseId: string; files: File[] } | null>(null);
  // The created expense whose Saved mark waits for this drawer to close, so "Saved · Show" can't close it mid-upload.
  const createdId = useRef<string | null>(null);
  // Save is one step from the click until the create settles; a second click or Enter in between must not POST again.
  const saving = useRef(false);
  // MUT-277: "changed elsewhere" is a bar in the drawer above the footer buttons, never a toast over them. It stays until the next Save.
  const [conflict, setConflict] = useState(false);
  // MUT-312 (DR4): the month a save or delete was refused for; the drawer keeps every field and says so inline.
  const [closedMonth, setClosedMonth] = useState<string | null>(null);
  const profile = useOptionalProfile();
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  const close = () => {
    if (createdId.current) markSaved(createdId.current, true);
    createdId.current = null;
    onClose();
  };
  // Every incoming receipt landed or failed. Closing is only for the all-landed case, while this drawer still shows
  // the expense and nothing was typed since (an edit waits for its own Save).
  const handleHandOffSettled = (failed: string[]) => {
    if (!mounted.current || failed.length > 0 || isDirty) return;
    close();
  };

  // (Re)fill the form when a genuinely new version arrives: the first load, or
  // the refetch after a 409 (MUT-221, as ConversionDrawer's D6). Keyed on id and
  // version, not the object, so a background refetch never wipes typing.
  const latest = useRef(existingExpense);
  useEffect(() => {
    latest.current = existingExpense;
  });
  const existingId = existingExpense?.id;
  const existingVersion = existingExpense?.version;
  useEffect(() => {
    if (mode === 'edit' && latest.current) reset(valuesOf(latest.current));
  }, [mode, existingId, existingVersion, reset]);

  // MUT-1420: "How was it paid?" on business and firm profiles; Not paid yet where bills may be written, signed in.
  const asked = profile ? paidHowAsked(profile) : false;
  const termDays = termDaysOf(profile ?? {});
  const canUnpaid = profile && me ? unpaidOffered(profile, billingGateOf(me, profile) === 'open') : false;

  /** Make the saved expense a bill due on the chosen date; false (and the reason on screen) when the server refuses. */
  const toBill = async (saved: Expense, values: HostedExpenseFormValues): Promise<boolean> => {
    const dueDate = effectiveDueOn(unpaid.dueOn, values.occurredAt, termDays);
    try {
      await makeBill.mutateAsync({ expenseId: saved.id, dueDate, version: String(saved.version), idempotencyKey: attempt.keyFor({ makeBill: saved.id, dueDate }) });
      onBilled?.();
      void trackPortal('expense_paid_answered', { answer: 'unpaid', source: 'manual' });
      showToast(t('hosted.paidHow.nowBill', { date: formatDay(dueDate, language) }), { tone: 'info' });
      return true;
    } catch (error) {
      showToast(t(makeBillRefusalKey(error instanceof ApiError ? apiErrorReason(error) : undefined)));
      return false;
    }
  };

  const startedUnpaid = useRef(false);
  useEffect(() => {
    if (startUnpaid && canUnpaid && !startedUnpaid.current) {
      startedUnpaid.current = true;
      unpaid.set(true);
    }
  }, [startUnpaid, canUnpaid, unpaid]);
  /**
   * MUT-574 (ADR-629): a saved expense with an allocation number on a connected profile and no kept answer is checked
   * after the save, without holding the close. A failure shows nothing here: the list and the drawer say "Couldn't check"
   * only when the server kept that answer.
   */
  const checkAfterSave = (saved: Expense, entry: 'more' | 'expense', trigger: 'typed' | 'scan') => {
    if (!needsAllocationCheck(saved, connected)) return;
    checkSaved
      .mutateAsync({ expenseId: saved.id, entry })
      .then((answer) => trackAllocationChecked(answer, { entry, trigger }))
      .catch(() => undefined);
  };

  /** A new expense: from Add as expense it takes the uploaded invoice and counts the fill; then the check, as any save. */
  const afterCreate = (created: Expense) => {
    if (!prefill) {
      checkAfterSave(created, 'expense', 'typed');
      return;
    }
    trackAllocationFilled({ entry: prefill.entry, readDiffered: prefill.readDiffered });
    if (prefill.receiptId) {
      fileReceipt
        .mutateAsync({ receiptId: prefill.receiptId, expenseId: created.id })
        .catch(() => undefined)
        .finally(() => checkAfterSave(created, prefill.entry, prefill.receiptId ? 'scan' : 'typed'));
    } else {
      checkAfterSave(created, prefill.entry, 'typed');
    }
  };

  const saveFailure = useSaveFailure();
  const onSubmit = async (values: HostedExpenseFormValues) => {
    if (saving.current) return;
    saving.current = true;
    setConflict(false);
    saveFailure.clear();
    setClosedMonth(null);
    try {
      // MUT-1420: a bill has no customer; say so at the field rather than let make-bill refuse it.
      if (unpaid.on && values.clientId) {
        setError('clientId', { type: 'server', message: t('hosted.paidHow.errors.LINKED_TO_CUSTOMER') });
        return;
      }
      if (mode === 'edit' && existingExpense) {
        // MUT-277: amount and currency go together, only when one changed (the API takes a currency only with its
        // amount, ADR-096). UpdateExpenseRequest's optional fields are `string | null`, where `null` clears the field
        // and omission leaves it unchanged. Both differ from CreateExpenseRequest, so this body is built separately
        // rather than sharing one object coerced across the two shapes.
        const body: UpdateExpenseRequest = {
          occurredOn: values.occurredAt,
          ...updateExpenseMoney(existingExpense, values),
          title: values.title || null,
          vendor: values.vendor || null,
          categoryId: values.categoryId || null,
          customerId: values.clientId || null,
          projectId: values.projectId || null,
          notes: values.notes || null,
          // MUT-302 (D4): only when the VAT changed; left out, the server keeps it and re-splits a new amount.
          ...updateExpenseVat(existingExpense, values, { firm }),
          // MUT-557: likewise only when it changed.
          ...updateExpenseAllocationNumber(existingExpense, values, { firm }),
          // MUT-1420: how it was paid, only when it changed (Not paid yet saves no answer).
          ...(asked ? updatePaidWith(existingExpense, unpaid.on ? '' : (values.paidWith ?? '')) : {}),
          ...(asked && !unpaid.on ? updatePaymentAccountId(existingExpense, values.paidWith ?? '', values.paymentAccountId ?? '') : {}),
        };
        const updated = await updateMutation.mutateAsync({ expenseId: existingExpense.id, body, version: String(existingExpense.version) });
        checkAfterSave(updated, 'expense', 'typed');
        if (onSaved) {
          const changed = changedKeys(existingExpense, body);
          onSaved(updated.id, changed, { body: revertBodyOf(existingExpense, changed), version: String(updated.version) });
        }
        if (unpaid.on) {
          if (!(await toBill(updated, values))) return;
          close();
          return;
        }
        if (asked && body.paidWith !== undefined) void trackPortal('expense_paid_answered', { answer: paidAnswerEvent(values.paidWith ?? ''), source: 'manual' });
        markSaved(existingExpense.id);
      } else {
        let body: CreateExpenseRequest = createExpenseBody(values, { firm });
        // MUT-574: the supplier's registration number (from the Tax Authority's answer) lets the server match or make the vendor.
        if (prefill?.registrationNo && body.vendor) body = { ...body, vendorDetails: { registrationNo: prefill.registrationNo } };
        // MUT-1424: an expense paid by cheque carries the cheque (its amount is the expense's), checked before anything is sent.
        if (chequesOn && !unpaid.on && values.paidWith === 'CHEQUE') {
          const checked = checkExpenseCheque(expenseForm.cheque.drafts, values.currency, values.amount, values.occurredAt);
          expenseForm.cheque.setErrors(checked.errors);
          expenseForm.cheque.setBlockError(checked.block);
          if (!checked.cheque) return;
          body = { ...body, cheque: checked.cheque, ...(await chequeAccountOf(expenseForm.cheque.drafts[0]).then((id) => (id ? { paymentAccountId: id } : {}))) };
        }
        if (unpaid.on) {
          // MUT-1420: Not paid yet is a bill, not spend: no save confirmation to hold; the expense is made a bill at once.
          const created = await createMutation.mutateAsync({ body: { ...body, paidWith: undefined }, idempotencyKey: attempt.keyFor(body) });
          attempt.succeeded();
          void trackPortal('expense_recorded', { currency: values.currency, payee_source: payeeSourceOf(values.vendor ?? '', vendorOrigin.current) });
          afterCreate(created);
          if (!(await toBill(created, values))) markSaved(created.id, true);
          close();
          return;
        }
        // MUT-628: the create is held behind the save confirmation (Confirm or 6 s sends it; Undo sends nothing and
        // leaves this drawer as it was). The drawer is still open under it, so a refusal shows inline as ever.
        const idempotencyKey = attempt.keyFor(body);
        const held = await holdCreate({
          kind: 'expense',
          amount: formatDecimal(body.amount, body.currency, language),
          profileName: profile ? bizName(profile) : '',
          profileId,
          firm: profile?.firm === true,
          send: ({ keepalive }) => createMutation.mutateAsync({ body, idempotencyKey, keepalive }),
        });
        if (held.outcome === 'undone') return;
        const created = held.value;
        attempt.succeeded();
        markQuickEntrySaved();
        // Opt-in usage counts (MUT-155): a new expense only, its currency and nothing else
        void trackPortal('expense_recorded', { currency: values.currency, payee_source: payeeSourceOf(values.vendor ?? '', vendorOrigin.current) });
        if (asked) void trackPortal('expense_paid_answered', { answer: paidAnswerEvent(values.paidWith ?? ''), source: 'manual' });
        if (body.cheque) trackChequesSaved(expenseForm.cheque.drafts, 'expense', values.occurredAt, 'expense');
        afterCreate(created);
        if (queued.length > 0 && onCreated) {
          // MUT-491 (R3): the edit drawer opens on the new expense at once (no load), and its uploader sends the files.
          queryClient.setQueryData<ExpenseDetail>(expenseKey(profileId, created.id), { ...created, receipts: [] });
          createdId.current = created.id;
          setHandOff({ expenseId: created.id, files: queued });
          setQueued([]);
          onCreated(created.id);
          return;
        }
        markSaved(created.id, true);
      }
      close();
    } catch (error) {
      // A stale version: refetch, so the form refills at the new version and the next Save carries it.
      if (existingExpense && error instanceof ApiError && error.code === 'CONFLICT') {
        void queryClient.invalidateQueries({ queryKey: expenseKey(profileId, existingExpense.id) });
        setConflict(true);
        return;
      }
      const closed = closedMonthOf(error);
      if (closed) {
        setClosedMonth(closed);
        return;
      }
      // MUT-1384: a failure the person can't fix shows in the drawer with Ask for help (desk on), not as a toast.
      if (saveFailure.capture(error)) return;
      applyExpenseApiError(error, setError, errorLabels, showToast);
    } finally {
      saving.current = false;
    }
  };

  // DESIGN.md › Destructive confirm (MUT-417): the footer turns into a confirm naming the expense, never window.confirm.
  const { open: confirmingDelete, ask: askDelete, cancel: cancelDelete, close: closeDelete, triggerRef: deleteTriggerRef } = useConfirmStep();
  const deleteMessage = existingExpense ? expenseDeleteMessage(existingExpense, language, t) : '';
  const handleDelete = async () => {
    if (!existingExpense) return;
    if (holdDelete) {
      holdDelete(existingExpense);
      if (onDeleted) onDeleted(existingExpense.id);
      else onClose();
      return;
    }
    try {
      await deleteMutation.mutateAsync(existingExpense.id);
      if (onDeleted) onDeleted(existingExpense.id);
      else onClose();
    } catch (error) {
      closeDelete();
      const closed = closedMonthOf(error);
      if (closed) {
        setClosedMonth(closed);
        return;
      }
      applyExpenseApiError(error, setError, errorLabels, showToast);
    }
  };

  const isSubmitting = createMutation.isPending || updateMutation.isPending;
  // MUT-309 (D7, ADR-360 d3): an expense a bill payment posted changes only by reversing that payment.
  const postedBy = mode === 'edit' ? (existingExpense?.postedBy ?? null) : null;
  // MUT-307 (§5, DR9): the row's approval; a submitter's approved row is the firm's while approval is on.
  const approval = mode === 'edit' ? (existingExpense?.approval ?? 'APPROVED') : 'APPROVED';
  const approvedLock = submitter && approvalOn && approval === 'APPROVED' && mode === 'edit';
  const resubmit = submitter && approval === 'REJECTED';
  const deciding = decision !== undefined;
  const locked = readOnly || postedBy !== null || approvedLock || deciding;
  // MUT-1328: Move needs the receipts library (switched on).
  const receiptsLibrary = useReceiptsAvailability(profileId).availability;
  const papersOn = useLinkedPapersOn();
  const creditsOn = useSupplierCreditsOn();
  // MUT-2200: Apply to this expense, from a credit note linked here; the pane swaps in where the drawer's body was.
  const [creditPane, setCreditPane] = useState(false);
  const officeWriter = existingExpense ? writerOf(existingExpense, officeReopen ? null : me?.user.id) : null;
  const isLoading = categoriesLoading || (mode === 'edit' && expenseLoading);
  // MUT-1419: a new expense starts on the ways to log when something beside typing applies (the phone's QR on a wide screen, the person's receipts address).
  const ways = useWaysToLog();
  const [typing, setTyping] = useState(startTyping || handed !== null || prefill !== null);
  const { scan, email } = waysBeyondTyping(ways);
  const showWays = mode === 'create' && !typing && !readOnly && !submitter && (scan || email) && queued.length === 0 && !isDirty;

  if (isLoading) {
    return (
      <Drawer title={t('common.loading')} onClose={close} closeLabel={t('common.close')}>
        <div className="loading loading--section">
          <BrandLoader size={40} />
        </div>
      </Drawer>
    );
  }

  const creditLeft = mode === 'edit' && existingExpense ? creditSubjectOf({ kind: 'expense', expense: existingExpense }).left : '0';
  const creditOpen = creditsOn && !locked && /[1-9]/.test(creditLeft);
  if (creditPane && creditOpen && profile && existingExpense) {
    return (
      <BillCreditPane
        profile={profile}
        expense={existingExpense}
        onBack={() => setCreditPane(false)}
        onClose={close}
        onReread={() => void queryClient.invalidateQueries({ queryKey: expenseKey(profileId, existingExpense.id) })}
        onDone={() => setCreditPane(false)}
      />
    );
  }

  if (showWays) {
    return (
      <Drawer title={t('hosted.expenses.drawer.newTitle')} onClose={close} closeLabel={t('common.close')}>
        <WaysToLog onType={() => setTyping(true)} facts={ways} />
      </Drawer>
    );
  }

  return (
    <Drawer
      help="expense-drawer"
      title={mode === 'edit' ? t('hosted.expenses.drawer.editTitle') : t('hosted.expenses.drawer.newTitle')}
      onClose={close}
      closeLabel={t('common.close')}
      readOnly={readOnly}
      footer={
        deciding ? decision : postedBy || approvedLock ? undefined : confirmingDelete ? (
          <InPlaceConfirm
            message={deleteMessage}
            cancelLabel={t('common.cancel')}
            confirmLabel={t('common.delete')}
            busy={deleteMutation.isPending}
            onCancel={cancelDelete}
            onConfirm={() => void handleDelete()}
          />
        ) : (
        <>
          {closedMonth && officeReopen && <OfficeReopenNotice profileId={profileId} month={closedMonth} onReopened={() => setClosedMonth(null)} className="drawer-footer-banner" />}
          {closedMonth && !officeReopen && <ClosedMonthNotice month={closedMonth} profile={profile ?? { id: profileId, role: null }} className="drawer-footer-banner" />}
          <SaveFailedBanner failure={saveFailure.failure} />
          {conflict && (
            <div className="hp-banner hp-banner-error drawer-footer-banner" role="alert">
              <ErrorIcon className="hp-banner-icon" />
              <span>{errorLabels.conflict}</span>
            </div>
          )}
          <div className="drawer-footer-left">
            {mode === 'edit' && (
              <Button ref={deleteTriggerRef} type="button" variant="danger" onClick={askDelete}>
                {t('common.delete')}
              </Button>
            )}
            {mode === 'edit' && onMove && existingExpense && (
              <Button type="button" variant="secondary" onClick={() => onMove(existingExpense.id)}>
                {t('hosted.expenses.drawer.move')}
              </Button>
            )}
          </div>
          <div className="drawer-footer-right">
            <Button type="button" variant="secondary" onClick={close}>
              {t('common.cancel')}
            </Button>
            <Button type="submit" form="hosted-expense-form" disabled={isSubmitting || picks.pending}>
              {isSubmitting ? t('common.saving') : resubmit ? t('hosted.approval.resubmit') : t('common.save')}
            </Button>
          </div>
        </>
        )
      }
    >
      {mode === 'edit' && existingExpense && !officeReopen && <RecordQuestionSection side="client" profileId={profileId} subject={{ type: 'expense', id: existingExpense.id }} facts={{ expense: true, hasFile: existingExpense.receipts.length > 0 }} place="record" />}
      {/* noValidate: the zod schema and the server's refusals say what is wrong at the field; the browser's own check on the
          date's ten-year max (MUT-392) would otherwise block Save with no message the drawer can show. */}
      {/* MUT-436, MUT-596: added by the person's own Claude, or by Malafat acting for them */}
      {mode === 'edit' && (existingExpense?.captureSource === 'mcp' || existingExpense?.captureSource === 'malafat') && (
        <p className="expense-drawer-source">
          <CaptureSourceBadge source={existingExpense.captureSource} />
        </p>
      )}
      {/* MUT-1728: «Added by ‹office› · 9 December 14:32» for a row the accountant's office wrote or amended */}
      {mode === 'edit' && existingExpense && officeWriter && (
        <p className="expense-drawer-source hp-office-wrote-line" data-testid="office-wrote-line">
          <OfficeWroteMark writer={officeWriter} />{' '}
          {officeWriterText(t, officeWriter, officeWroteWhen(officeWriter.kind === 'edited' ? existingExpense.updatedAt : existingExpense.createdAt, language))}
        </p>
      )}
      {/* MUT-307 (DR7, ux §3.2): the row's state; a rejection says why */}
      {approval === 'REJECTED' && existingExpense && (
        <div className="hp-banner hp-banner-error" role="status" data-testid="expense-rejected-banner">
          <ErrorIcon className="hp-banner-icon" />
          <span dir="auto">{t('hosted.approval.rejectedBanner', { reason: existingExpense.rejectionReason ?? '' })}</span>
        </div>
      )}
      {approval === 'PENDING' && (
        <p className="expense-drawer-source">
          <Badge variant="unpaid" size="sm" data-testid="expense-approval-pending">
            {t('hosted.approval.waiting')}
          </Badge>
        </p>
      )}
      {/* MUT-2251: an expense with a saved supplier leads to the supplier's own page. */}
      {mode === 'edit' && existingExpense?.vendorId && (
        <p className="expense-drawer-source">
          <Link className="hp-link-button" to="/p/$profileId/vendors/$vendorId" params={{ profileId, vendorId: existingExpense.vendorId }} data-testid="expense-vendor-link">
            {t('hosted.vendorPage.open', { name: existingExpense.vendor ?? '' })}
          </Link>
        </p>
      )}
      {postedBy && existingExpense && <PostedByBillNote profileId={profileId} billId={postedBy.billId} vendor={existingExpense.vendor ?? existingExpense.title ?? ''} />}
      <form id="hosted-expense-form" onSubmit={picks.guard(handleSubmit(onSubmit))} noValidate>
        <ReadOnlyFields readOnly={locked}>
          <HostedExpenseFields expenseForm={expenseForm} eventLine={mode === 'edit' && existingExpense ? <InGroupsLine profileId={profileId} expense={existingExpense} readOnly={readOnly} /> : undefined} profileId={profileId} timezone={timezone} canAddClient={canAddClient} readOnly={locked} firm={firm} prefillDefaults={mode === 'create'} vendorSuggestions={mode === 'create'} keptCheck={mode === 'edit' ? (existingExpense?.allocationCheck ?? null) : null} paidHow={asked && postedBy === null ? { unpaidOffered: canUnpaid, ...(mode === 'create' && chequesOn ? { cheque: true } : {}) } : undefined} />
        </ReadOnlyFields>
      </form>
      {mode === 'edit' && existingExpense && <AddedLine at={existingExpense.createdAt} date={existingExpense.occurredOn} timeZone={timezone ?? ''} />}
      {/* MUT-1564: a writing office asks from the expense it is editing; the owner's side of it is at the top. */}
      {mode === 'edit' && existingExpense && officeReopen && <RecordQuestionSection side="accountant" profileId={profileId} subject={{ type: 'expense', id: existingExpense.id }} facts={{ expense: true, hasFile: existingExpense.receipts.length > 0 }} place="record" />}
      {mode === 'create' && onCreated && !readOnly && <QueuedReceipts files={queued} onChange={setQueued} />}
      {mode === 'edit' && existingExpense && (
        <ReceiptUploader
          key={existingExpense.id}
          profileId={profileId}
          expenseId={existingExpense.id}
          receipts={existingExpense.receipts}
          readOnly={locked}
          canRefile={receiptsLibrary === 'on'}
          incoming={handOff?.expenseId === existingExpense.id ? handOff.files : undefined}
          onIncomingSettled={handleHandOffSettled}
        />
      )}
      {/* MUT-1827: "Add cheque details" on an expense answered CHEQUE with no cheque on it (a bill's payment carries its own). */}
      {mode === 'edit' && existingExpense && chequesOn && !locked && !readOnly && existingExpense.paidWith === 'CHEQUE' && existingExpense.cheque === null && (
        <div className="form-group">
          <ChequeDetailsAdder
            profileId={profileId}
            currency={existingExpense.currency}
            on="expense"
            handedOn={existingExpense.occurredOn}
            busy={attachCheque.isPending}
            save={(cheque) => attachCheque.mutateAsync({ expenseId: existingExpense.id, cheque, version: existingExpense.version })}
          />
        </div>
      )}
      {mode === 'edit' && existingExpense?.cheque && chequeProfile && <ChequeLink profile={chequeProfile} cheque={existingExpense.cheque} />}
      {/* MUT-1809: the supplier credits set against it (the server names them only while supplier credits are on). */}
      {mode === 'edit' && existingExpense?.credits && existingExpense.credits.length > 0 && (
        <section className="hp-bill-section">
          <h3 id={`expense-credits-${existingExpense.id}`}>{t('hosted.credits.section')}</h3>
          <ul className="hp-bill-payments" aria-labelledby={`expense-credits-${existingExpense.id}`}>
            {existingExpense.credits.map((line) => (
              <CreditLineRow
                key={line.id}
                profileId={profileId}
                line={line}
                currency={existingExpense.currency}
                target="expense"
                canWrite={profile !== null && billsWritable(profile, !readOnly)}
                onRemoved={() => void queryClient.invalidateQueries({ queryKey: expenseKey(profileId, existingExpense.id) })}
              />
            ))}
          </ul>
        </section>
      )}
      {/* MUT-2178 (ADR-643): Linked documents, with outside papers, while LINKED_PAPERS is on. */}
      {mode === 'edit' && papersOn && existingExpense?.linked && (
        <LinkedPapers
          profileId={profileId}
          target={{ type: 'expense', id: existingExpense.id }}
          rows={existingExpense.linked.map((item) => paperRowOf(item.source, item))}
          context={{ creditsOn: creditOpen, billOpen: false, waiting: [], expenseNeedsReceipt: expenseNeedsReceipt(existingExpense) }}
          canWrite={!locked && !readOnly}
          onApply={() => setCreditPane(true)}
          onReread={() => void queryClient.invalidateQueries({ queryKey: expenseKey(profileId, existingExpense.id) })}
        />
      )}
    </Drawer>
  );
}

/** The delete confirm's sentence: the expense's title (else its vendor) and its amount as the list shows it. */
function expenseDeleteMessage(expense: Expense, language: Language, t: ReturnType<typeof useLanguage>['t']): string {
  const amount = formatDecimal(expense.amount, expense.currency, language);
  const name = expense.title?.trim() || expense.vendor?.trim();
  return name ? t('hosted.expenses.drawer.deleteConfirmNamed', { name, amount }) : t('hosted.expenses.drawer.deleteConfirm', { amount });
}

function valuesOf(expense: Expense): HostedExpenseFormValues {
  return {
    amount: expense.amount,
    currency: expense.currency,
    occurredAt: expense.occurredOn,
    title: expense.title ?? '',
    vendor: expense.vendor ?? '',
    clientId: expense.customerId ?? '',
    projectId: expense.projectId ?? '',
    categoryId: expense.categoryId ?? '',
    notes: expense.notes ?? '',
    ...vatValuesOf(expense),
    allocationNumber: expense.allocationNumber ?? '',
    paidWith: asPaidAnswer(expense.paidWith),
    paymentAccountId: expense.paymentAccountId ?? '',
  };
}

