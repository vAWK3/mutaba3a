import { offeredCurrencies } from '../data/currencyChoice';
import { issuableCurrency, useIssuingRules } from '../data/issuingRules';
import { ownEntryTypes } from '../data/issueFirst';
import { useMattersOn } from '../session/mattersOn';
import { ChevronIcon, SuccessIcon } from '../../components/icons/generated';
import { markQuickEntrySaved } from '../analytics/quickEntryAnalytics';
import { useEffect, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { useRouter } from '@tanstack/react-router';
import { Controller, useForm, useWatch } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { Button } from '../../components/ui/Button';
import { Select } from '../../components/ui/Input';
import { SegmentedControl } from '../../components/ui/SegmentedControl';
import { useLanguage } from '../../lib/i18n/core';
import { isolate, isolateAmount } from '../../lib/utils';
import type { Currency, HostedProfile, IncomeResponse } from '../api/client';
import { useIssueAfterSave } from '../data/issuedQueries';
import type { IssueStart } from './IssueDocumentDrawer';
import { issueOffers, issueStartForNext } from './issueOffers';
import { nextStateOf, nextStepCardKind } from '../data/nextStep';
import { NextStepFooter, NextStepResult, type NextStepOutcome } from './nextStep/NextStepResult';
import { useAskDocumentsPreference } from './IssueOffer';
import type { DocumentsPreference } from '../api/client';
import { useSetupHint } from './setupHint';
import { appFixOf, fixUrlOf } from '../data/malafatFirm';
import { noteFixOpened } from '../data/malafatReturn';
import type { SetupStep } from '../pages/invoicing/setupSteps';
import { useAttemptKey } from '../data/attemptKey';
import { canAddClient, incomeAffordancesFor, type IncomeKind } from '../data/incomeAffordances';
import { isMalafatMoney, worksItsMoneyInMtb3a } from '../data/profileRules';
import { mayManageAccounts, methodTakesAccount } from '../data/paymentAccountRules';
import { useIncomeMethods } from '../data/incomeMethods';
import { useCreateChequeBundle } from '../data/chequeQueries';
import { useCreateCustomer } from '../data/customerQueries';
import { useReceiptEmail } from '../data/receiptEmailQueries';
import { useTp } from '../../lib/i18n/plural';
import { ChequeBlock } from './cheques/ChequeBlock';
import { useRecordAsPayment } from './cheques/useRecordAsPayment';
import { ChequePays } from './cheques/ChequePays';
import { bundleOfferStart, bundleReceiptStart } from './cheques/bundleReceipt';
import { trackChequesSaved } from './cheques/chequeAnalytics';
import { chequeReasonKey, chequesTotal, draftErrors, hasErrors, toBundleRequest, toChequeInput, type ChequeDraft } from './cheques/chequeForm';
import { api, apiErrorReason, ApiError, type LookalikePayment, type LookalikesQuery, type SettleBatchRequest } from '../api/client';
import { PaymentAccountLine } from './paymentAccounts/PaymentAccountLine';
import { invalidateIncome, useCreateIncome, useSettleBatch } from '../data/incomeQueries';
import { useCustomerDirectory, useProjectDirectory } from '../data/queries';
import { matterLineOf } from '../data/matterLine';
import { formatDecimal } from '../format/DecimalAmount';
import { IncomePays } from './IncomePays';
import { toMinor } from './settleRows';
import { useIncomePays } from './useIncomePays';
import { LookalikeQuestion } from './LookalikeQuestion';
import { useHeldCreate } from './SaveMoment/useHeldCreate';
import { formatDay, moneyDateCeiling, todayInZone } from '../format/dates';
import { ClientPicker } from './ClientPicker';
import { Drawer } from './Drawer';
import { ProjectPicker } from './ProjectPicker';
import { useToast } from './Toast';
import { useMatterCascade } from './useMatterCascade';
import { usePendingPicks } from './usePendingPicks';
import { mapIncomeError } from './incomeApiErrors';
import { trackPortal } from '../analytics/portalAnalytics';
import { SaveFeedbackIcon } from '../../components/icons/SaveFeedbackIcon';
import { SaveFailedBanner } from '../support/SaveFailedBanner';
import { useSaveFailure } from '../support/saveFailure';
import { saveFeedbackPreset } from '../../lib/motion/saveFeedbackPreset';
import {
  DETAIL_FIELDS,
  INCOME_CURRENCIES,
  amountError,
  incomeFormSchema,
  minorToDecimal,
  owedVatSplit,
  parseIncomeAmount,
  toCreateIncomeRequest,
  type IncomeFormValues,
} from './incomeForm';
import { DateInput } from '../../components/ui/DateInput';
import { useRefusalText } from './pausedRefusal';
import { ClosedMonthNotice } from './ClosedMonthNotice';
import { closedMonthOf } from '../data/closeRules';
import { useShownName } from '../data/businessName';

/**
 * Add income on the signed-in user's personal profile (MUT-133). Create-only,
 * like ConversionDrawer. Laid out like the local IncomeDrawer's fast path
 * (design 1A): kind, amount, client and (Owed) what it was for up front; the
 * fields with sensible defaults behind "More details", whose summary line
 * names the defaults in use. An error in a hidden field opens it.
 *
 * Writes POST /v1/income with an attempt-scoped Idempotency-Key, so a retry
 * after a dropped connection replays instead of writing twice. A success says
 * so in the polite status slot (design 3A): the new row is often off screen.
 */

export interface IncomeCaptureDrawerProps {
  profile: HostedProfile;
  /** The kind the page asked for (?newIncome=); falls back to the first kind the rules allow. */
  initialKind: IncomeKind;
  /** Prefilled from Client detail. */
  defaultCustomerId?: string;
  /** MUT-1457: a project page's Record income opens with its project set. */
  defaultProjectId?: string;
  /** MUT-1942 (`?by=cheque`): opens a Received on the Cheque method, when the person's switches offer it. */
  initialMethod?: 'cheque';
  onClose: () => void;
  /** Called after a successful save, before the drawer closes; the page decides where focus goes (review #4). */
  /** MUT-1777: the saved income, so a client's book can flash its row. */
  onSaved?: (saved: IncomeResponse) => void;
  /** MUT-648: open the issue drawer for the entry just saved (the save toast offers it). */
  onOfferIssue?: (start: IssueStart) => void;
  /** MUT-722: open the profile's invoicing setup at this step (the save toast's Set up while the setup can't issue). */
  onSetUpInvoicing?: (step: SetupStep) => void;
  /** MUT-361: the lapse gate on this profile (IncomeDrawerHost's `useWritableFor`). */
  writable?: boolean;
}

const FORM_ID = 'hosted-income-form';

function defaultCurrency(profile: HostedProfile): Currency {
  return (INCOME_CURRENCIES as readonly string[]).includes(profile.defaultCurrency) ? profile.defaultCurrency : 'USD';
}

export function IncomeCaptureDrawer({ profile, initialKind, defaultCustomerId, defaultProjectId, initialMethod, onClose, onSaved, onOfferIssue, onSetUpInvoicing, writable = true }: IncomeCaptureDrawerProps) {
  const bizName = useShownName();
  const { t, language } = useLanguage();
  const mattersOn = useMattersOn();
  const tp = useTp();
  const showToast = useToast();
  const refusalText = useRefusalText();
  // MUT-1883: the save toast's Complete opens a page of this portal (no router in a bare drawer test).
  const router = useRouter({ warn: false });
  const attempt = useAttemptKey();
  const holdCreate = useHeldCreate();
  // One save at a time from Save until the confirmation settles: a second Enter in between must not start another.
  const saving = useRef(false);
  // MUT-1957 (option B): once saved, the drawer becomes the result card when the server's `next` has something to say.
  const [outcome, setOutcome] = useState<NextStepOutcome | null>(null);
  const create = useCreateIncome(profile.id);
  const issueAfterSave = useIssueAfterSave(profile);
  const offerIssue = issueAfterSave.offer && !!onOfferIssue;
  // MUT-1868: a USD, EUR or JOD entry takes the same offer once the pack lists the currency (the gate).
  const rules = useIssuingRules(profile.id, offerIssue);
  const setupHint = useSetupHint(profile);
  const askPreference = useAskDocumentsPreference();
  const customers = useCustomerDirectory(profile.id);
  // MUT-361 (review): the host opens this only on a writable profile (`writable` from it); the gate still shapes Add client.
  const { kinds, customer: customerRule, owedNeedsMatter } = incomeAffordancesFor(profile, writable);
  const today = todayInZone(profile.timezone);
  const methods = useIncomeMethods();
  const firstKind = kinds.includes(initialKind) ? initialKind : kinds[0];
  // MUT-1942: `?by=cheque` (the ✦ corner's Cheque in) opens a Received on Cheque, while the person's switches offer it; the method lives under More details, so they start open.
  const startsOnCheque = initialMethod === 'cheque' && firstKind === 'received' && methods.includes('CHEQUE');
  const [detailsToggled, setDetailsToggled] = useState<boolean | null>(startsOnCheque ? true : null);
  // MUT-2028: an Owed on a profile that charges VAT is VAT included or Before VAT; the profile's setting is the start.
  const vatAsked = profile.income.owedVatDefault ?? null;
  const [vatPick, setVatPick] = useState<boolean | null>(null);
  const vatIncluded = vatPick ?? vatAsked ?? false;
  // Values a server error's message names (e.g. the matter's currency), per field, from the last refused save
  const [errorParams, setErrorParams] = useState<Partial<Record<string, Record<string, string>>>>({});

  const form = useForm<IncomeFormValues>({
    resolver: zodResolver(incomeFormSchema({ today, customerRule, owedNeedsMatter })),
    defaultValues: {
      kind: firstKind,
      amount: '',
      currency: defaultCurrency(profile),
      occurredOn: today,
      customerId: defaultCustomerId ?? '',
      projectId: defaultProjectId ?? '',
      title: '',
      dueDate: '',
      method: startsOnCheque ? 'CHEQUE' : 'CASH',
      notes: '',
    },
  });
  const { control, handleSubmit, setError, formState } = form;
  // MUT-1473: the bank account received money goes into (card income settles into one too, rule 4).
  const [accountId, setAccountId] = useState<string | null>(null);
  const [closedMonth, setClosedMonth] = useState<string | null>(null);
  // MUT-1415: a Received paid by cheque takes its cheques (photos read first, typing last); several become one bundle.
  const [drafts, setDrafts] = useState<ChequeDraft[]>([]);
  const [chequeBlockError, setChequeBlockError] = useState<string | null>(null);
  const bundle = useCreateChequeBundle(profile.id);
  const createCustomer = useCreateCustomer(profile.id);
  const receiptEmail = useReceiptEmail(profile.id);
  const clientFlash = useMatterCascade(form, profile.id, 'customerId');
  const picks = usePendingPicks();
  const [kind, currency, occurredOn, customerId, dueDate, method, amount, projectId] = useWatch({
    control,
    name: ['kind', 'currency', 'occurredOn', 'customerId', 'dueDate', 'method', 'amount', 'projectId'],
  });

  const recordAsPayment = useRecordAsPayment(profile, currency, writable);
  const chequeMode = kind === 'received' && method === 'CHEQUE' && methods.includes('CHEQUE');
  // MUT-1825: the Owed a reading suggested; it holds only while the client it belongs to is still the chosen one.
  const [pays, setPays] = useState<{ id: string; customerId: string } | null>(null);
  const paysId = chequeMode && pays && pays.customerId === customerId ? pays.id : null;
  const chequeSum = chequeMode ? chequesTotal(drafts, currency) : null;
  // The amount is the sum of the cheques while there are any; the form keeps it in step so Save judges the same figure.
  useEffect(() => {
    if (chequeMode && drafts.length > 0) form.setValue('amount', chequeSum ?? '', { shouldValidate: false });
  }, [chequeMode, chequeSum, drafts.length, form]);

  // A refused Save shows each cheque's problems at its fields, and keeps showing them live while they are fixed.
  const lineErrors = chequeMode && formState.submitCount > 0 ? Object.fromEntries(drafts.map((d) => [d.key, draftErrors(d, currency, occurredOn)])) : {};
  const chequesValid = !chequeMode || (drafts.length > 0 && drafts.every((d) => !hasErrors(draftErrors(d, currency, occurredOn))));

  const hiddenError = DETAIL_FIELDS.some((field) => formState.errors[field]);
  // An error in a hidden field always opens it, even after the person collapsed it (review #2).
  const detailsOpen = hiddenError || (detailsToggled ?? false);
  // MUT-712: on a Malafat firm Owed names a matter (which brings the client), and Received may name no client (saved unsorted).
  const matterFirst = kind === 'owed' && owedNeedsMatter;
  // MUT-1894 (step 6): on a Malafat firm whose money MTB3A owns, money received names its client; none is an explicit Skip.
  const firmReceived = kind === 'received' && worksItsMoneyInMtb3a(profile);
  const [skipped, setSkipped] = useState(false);
  const privateSale = firmReceived && skipped && !customerId;
  const clientRequired = (kind === 'owed' && !owedNeedsMatter) || customerRule === 'linked-required' || firmReceived;

  const errorText = (field: keyof IncomeFormValues): string | null => {
    const message = formState.errors[field]?.message;
    if (!message) return null;
    if (field === 'amount' && message === 'hosted.income.errors.currencyMismatch') {
      const detail = amountError(parseIncomeAmount(amount, currency), currency);
      return t(message, detail?.params);
    }
    return t(message, errorParams[field]);
  };

  const vatRate = profile.income.owedVatRateBasisPoints ?? null;
  const typedAmount = parseIncomeAmount(amount, currency);
  const covers = useIncomePays(profile, { on: firmReceived && !chequeMode, customerId, currency, amountMinor: typedAmount.kind === 'ok' ? typedAmount.minor : 0, today });
  const settleFirm = useSettleBatch(profile.id);
  const overPays = covers.selectedIds.size > 0 && covers.allocation.excessMinor > 0;
  const paysError = overPays ? t('hosted.settleClient.live.over', { excess: isolateAmount(formatDecimal(minorToDecimal(covers.allocation.excessMinor, currency), currency, language)) }) : null;
  // MUT-2560: what may be the same money, asked once for these values; any change to them asks again.
  const queryClient = useQueryClient();
  const [asking, setAsking] = useState<{ key: string; items: LookalikePayment[] } | null>(null);
  const [joining, setJoining] = useState(false);
  const lookalikeQuery: LookalikesQuery = {
    amount: typedAmount.kind === 'ok' ? typedAmount.canonical : '',
    currency,
    receivedOn: occurredOn,
    ...(customerId ? { customerId } : {}),
    ...(chequeMode && drafts.length === 1 && drafts[0]!.number.trim() ? { chequeNumber: drafts[0]!.number.trim() } : {}),
  };
  const lookalikeKey = JSON.stringify(lookalikeQuery);
  const question = firmReceived && asking?.key === lookalikeKey ? asking.items : null;
  const vatPreview =
    kind === 'owed' && vatAsked !== null && vatRate !== null && typedAmount.kind === 'ok'
      ? (() => {
          const split = owedVatSplit(typedAmount.minor, vatRate, vatIncluded);
          const show = (minor: number) => isolateAmount(formatDecimal(minorToDecimal(minor, currency), currency, language));
          return { net: show(split.net), vat: show(split.vat), gross: show(split.gross) };
        })()
      : null;

  const summary = [
    currency,
    occurredOn === today ? t('hosted.income.summaryToday') : formatDay(occurredOn, language),
    kind === 'owed'
      ? dueDate
        ? t('hosted.income.summaryDue', { date: formatDay(dueDate, language) })
        : t('hosted.income.summaryDueDefault')
      : t(`hosted.payments.method.${method}`).toLowerCase(),
  ].join(' · ');

  const savedMessage = (values: IncomeFormValues, canonical: string): string => {
    const shown = isolateAmount(formatDecimal(canonical, values.currency, language));
    const client = values.customerId ? customers.data?.get(values.customerId)?.name : undefined;
    if (values.kind === 'owed') return t('hosted.income.saved.owed', { amount: shown, client: isolate(client ?? '—') });
    return client ? t('hosted.income.saved.received', { amount: shown, client: isolate(client) }) : t('hosted.income.saved.receivedNoClient', { amount: shown });
  };

  const saveFailure = useSaveFailure();

  /** MUT-2786: the amount pays entries, so it is Record payment's own request: one payment, one allocation for each. */
  const saveAgainstEntries = async (values: IncomeFormValues, entered: { paymentAccountId?: string | null }) => {
    const request: SettleBatchRequest = {
      customerId: values.customerId,
      currency: values.currency,
      allocations: covers.allocation.allocations.map((a) => ({ receivableId: a.receivableId, amount: minorToDecimal(a.amountMinor, values.currency) })),
      paidAt: values.occurredOn,
      method: values.method,
      ...(entered.paymentAccountId ? { paymentAccountId: entered.paymentAccountId } : {}),
      ...(values.notes.trim() ? { notes: values.notes.trim() } : {}),
      // This form asks nothing about a document, so none is issued unasked; the next step offers it.
      issue: false,
      offerAfterSaving: issueAfterSave.offer,
    };
    const idempotencyKey = attempt.keyFor(request);
    const held = await holdCreate({
      kind: 'income',
      amount: formatDecimal(amount, values.currency, language),
      profileName: bizName(profile),
      profileId: profile.id,
      firm: profile.firm === true,
      send: () => settleFirm.mutateAsync({ body: request, idempotencyKey }),
    });
    if (held.outcome === 'undone') return;
    attempt.succeeded();
    markQuickEntrySaved();
    const { payment, receivables, next } = held.value;
    void trackPortal('payment_recorded', { currency: values.currency, entries: receivables.length, surface: 'portal' });
    const saved = tp('hosted.settleClient.saved', receivables.length, { amount: isolateAmount(formatDecimal(payment.amount, values.currency, language)) });
    if (nextStepCardKind(next)) {
      const preference = customers.data?.get(values.customerId)?.documentsPreference ?? issueAfterSave.defaultPreference;
      return setOutcome({ saved, next: next!, path: receivables.length > 1 ? 'settle_many' : 'settle', currency: values.currency, preference, onDone: onClose, payment: { id: payment.id, customerId: values.customerId } });
    }
    showToast(saved, { tone: 'info', icon: <SaveFeedbackIcon preset={saveFeedbackPreset(profile)} /> });
    onClose();
  };

  /** MUT-2560: the same money: nothing is saved twice; the entry gains the client it was missing. */
  const keepRecorded = async (item: LookalikePayment) => {
    if (joining) return;
    // Only what that payment has left: it may be the net of the amount typed, or have paid something already.
    let left = toMinor(item.unallocated, currency);
    const allocations = covers.allocation.allocations.flatMap((a) => {
      const amountMinor = Math.min(a.amountMinor, left);
      left -= amountMinor;
      return amountMinor > 0 ? [{ receivableId: a.receivableId, amount: minorToDecimal(amountMinor, currency) }] : [];
    });
    const applying = { allocations, issue: false };
    setJoining(true);
    try {
      if (!item.customer && customerId) {
        await api.linkPaymentClient(profile.id, item.id, customerId, String(item.version));
        // Kept, so trying again after a failure below doesn't link it twice.
        const customer = { id: customerId, name: customers.data?.get(customerId)?.name ?? '' };
        setAsking((now) => now && { ...now, items: now.items.map((i) => (i.id === item.id ? { ...i, customer } : i)) });
      }
      // The entries ticked here are what that money paid, so it is put on them instead of being saved again.
      if (allocations.length > 0) await api.applyPayment(profile.id, item.id, applying, attempt.keyFor({ ...applying, paymentId: item.id }));
      invalidateIncome(queryClient, profile.id);
      showToast(t('hosted.lookalike.saved'), { tone: 'info' });
      onClose();
    } catch (error) {
      if (!saveFailure.capture(error)) showToast(refusalText(mapIncomeError(error, 'received').toast ?? 'hosted.income.errors.saveFailed'));
    } finally {
      setJoining(false);
    }
  };
  const onSubmit = async (values: IncomeFormValues) => {
    // A pending save keeps Save focusable (aria-disabled): disabling a focused button blurs it in
    // Chromium, and the drawer could then not hand focus back (review #3).
    if (create.isPending || saving.current) return;
    // MUT-1415: cheques need their own fields right, and several cheques are one bundle of one client.
    setChequeBlockError(null);
    if (chequeMode) {
      if (drafts.length === 0) return void setChequeBlockError('hosted.cheques.errors.none');
      if (!chequesValid) return;
      if (drafts.length > 1 && !values.customerId) return setError('customerId', { type: 'validate', message: 'hosted.income.errors.clientRequired' });
    }
    if (firmReceived && !values.customerId && !skipped) return setError('customerId', { type: 'validate', message: 'hosted.income.errors.clientRequired' });
    if (overPays) return;
    saving.current = true;
    if (firmReceived && !question && !(chequeMode && drafts.length > 1)) {
      // Only a question: when it can't be asked, the entry saves as it always did.
      const found = await api.lookalikes(profile.id, lookalikeQuery).catch(() => null);
      if (found && found.items.length > 0) {
        saving.current = false;
        return setAsking({ key: lookalikeKey, items: found.items });
      }
    }
    saveFailure.clear();
    setClosedMonth(null);
    const single = chequeMode && drafts.length === 1 && !paysId;
    const body = {
      ...toCreateIncomeRequest(values, values.kind === 'owed' && vatAsked !== null ? vatIncluded : undefined),
      ...(single ? { cheque: toChequeInput(drafts[0]!) } : {}),
      ...(values.kind === 'received' && methodTakesAccount(values.method) && accountId ? { paymentAccountId: accountId } : {}),
      ...(values.kind === 'received' ? { offerAfterSaving: issueAfterSave.offer } : {}),
      ...(privateSale ? { skipCustomer: true } : {}),
    };
    try {
      if (firmReceived && covers.allocation.allocations.length > 0) return await saveAgainstEntries(values, body);
      if (chequeMode && (drafts.length > 1 || paysId)) {
        const request = toBundleRequest(drafts, values.currency, values.customerId, values.occurredOn, paysId ? [paysId] : []);
        const idempotencyKey = attempt.keyFor(request);
        const held = await holdCreate({
          kind: 'income',
          amount: formatDecimal(chequeSum ?? body.amount, values.currency, language),
          profileName: bizName(profile),
          profileId: profile.id,
          firm: profile.firm === true,
          send: ({ keepalive }) => bundle.mutateAsync({ body: request, idempotencyKey, keepalive }),
        });
        if (held.outcome === 'undone') return;
        attempt.succeeded();
        markQuickEntrySaved();
        trackChequesSaved(drafts, 'bundle', values.occurredOn, undefined, undefined, !!paysId);
        // MUT-1825: one receipt for the n cheques (MUT-1481's `fromEntry {kind: 'bundle'}`), offered with the toast like any document.
        const preference = customers.data?.get(values.customerId)?.documentsPreference ?? issueAfterSave.defaultPreference;
        const receipt = held.value.next ? null : bundleReceiptStart({
          offer: offerIssue,
          currency: values.currency,
          customerId: values.customerId,
          sum: chequeSum,
          bundleId: held.value.bundleId,
          lineDescription: t('hosted.issue.offer.line'),
          noDocument: preference === 'NO_DOCUMENT',
        });
        if (nextStepCardKind(held.value.next)) {
          const bundled = held.value;
          setOutcome({
            saved: tp('hosted.cheques.saved.bundle', drafts.length),
            next: bundled.next!,
            path: 'cheque',
            currency: values.currency,
            preference,
            onDone: onClose,
            openIssue: (offer) =>
              onOfferIssue?.(bundleOfferStart({ docType: offer.docType, currency: values.currency, customerId: values.customerId, sum: chequeSum, bundleId: bundled.bundleId, lineDescription: t('hosted.issue.offer.line') })),
          });
          return;
        }
        showToast(tp('hosted.cheques.saved.bundle', drafts.length), {
          tone: 'info',
          icon: <SaveFeedbackIcon preset={saveFeedbackPreset(profile)} />,
          ...(receipt ? { action: { label: tp('hosted.cheques.issueOne', drafts.length), onAction: () => onOfferIssue?.(receipt) } } : {}),
        });
        onClose();
        return;
      }
      // MUT-628: the create is held behind the save confirmation (Confirm or 6 s sends it; Undo sends nothing and
      // leaves this drawer as it was). The drawer is still open under it, so a refusal shows inline as ever.
      const idempotencyKey = attempt.keyFor(body);
      const held = await holdCreate({
        kind: 'income',
        amount: formatDecimal(body.amount, values.currency, language),
        profileName: bizName(profile),
        profileId: profile.id,
        firm: profile.firm === true,
        send: ({ keepalive }) => create.mutateAsync({ body, idempotencyKey, keepalive }),
      });
      if (held.outcome === 'undone') return;
      const saved = held.value;
      attempt.succeeded();
      markQuickEntrySaved();
      // Opt-in usage counts (MUT-155): the kind and currency only, never the amount or client
      if (single) trackChequesSaved(drafts, 'income', values.occurredOn);
      void trackPortal('income_recorded', { currency: values.currency, paid: values.kind === 'received', ...(body.pricesIncludeVat !== undefined ? { vat_mode: body.pricesIncludeVat ? 'included' : 'plus_vat' } : {}), ...(values.kind === 'received' ? { method: values.method.toLowerCase(), ...nextStateOf(saved.next) } : {}) });
      // MUT-648 (round 3, variant 1) / MUT-661: the save toast offers the document the client's preference says this
      // amount takes, linked to the entry. A client with no preference is asked once first; the offer follows the answer.
      const client = saved.customerId ? customers.data?.get(saved.customerId) : undefined;
      const message = savedMessage(values, body.amount);
      // MUT-727: on a Malafat firm the hint names the first missing item; a Partner's Fix in Malafat opens its field, a Bookkeeper's has no action.
      const hintOf = () => {
        const malafat = setupHint.malafat;
        if (!malafat) return { detail: t('hosted.issue.setupHint.line'), action: { label: t('hosted.issue.setupHint.setUp'), onAction: () => onSetUpInvoicing?.(setupHint.step) } };
        // MUT-1883: an item fixed in MTB3A (branding, Business details) opens its page here, for every role.
        const app = appFixOf(malafat.first, profile.id);
        if (app) return { detail: t('hosted.issue.setupHint.line'), action: { label: t('hosted.malafat.fixHere'), onAction: () => { noteFixOpened(malafat.first, malafat.items, 'toast'); void router?.navigate({ to: app.to, search: app.search as never }); } } };
        const href = fixUrlOf(malafat.first);
        return {
          detail: t('hosted.malafat.missingInMalafatItem', { item: t(`hosted.malafat.item.${malafat.first.item}`) }),
          ...(href ? { action: { label: t('hosted.malafat.fix'), onAction: () => { noteFixOpened(malafat.first, malafat.items, 'toast'); window.open(href, '_blank', 'noopener,noreferrer'); } } } : {}),
        };
      };
      const offerToast = (preference: DocumentsPreference) => {
        const offers = offerIssue && issuableCurrency(saved.currency, rules.data) ? issueOffers(saved, t('hosted.issue.offer.line'), issueAfterSave.exempt, preference, ownEntryTypes(rules.data)) : [];
        const toAction = (offer: (typeof offers)[number]) => ({ label: t(`hosted.issue.offer.${offer.docType}`), onAction: () => onOfferIssue?.(offer) });
        // MUT-722: where the setup can't issue yet, the same toast says so once a day, with Set up at the first missing step.
        const hint = !offers.length && issuableCurrency(saved.currency, rules.data) && !!onSetUpInvoicing && setupHint.due && setupHint.takeToday();
        showToast(message, {
          tone: 'info',
          icon: <SaveFeedbackIcon preset={saveFeedbackPreset(profile)} />,
          ...(offers[0] ? { action: toAction(offers[0]) } : {}),
          ...(offers[1] ? { secondaryAction: toAction(offers[1]) } : {}),
          ...(hint ? hintOf() : {}),
        });
      };
      // MUT-1957: the server's `next` is the answer. A client with no documents preference still gets the one-time question first.
      const asksFirst = offerIssue && !!askPreference && issuableCurrency(saved.currency, rules.data) && !!saved.customerId && !!client && !client.documentsPreference;
      if (values.kind === 'received' && !asksFirst && nextStepCardKind(saved.next)) {
        setOutcome({
          saved: message,
          next: saved.next!,
          path: 'received',
          currency: saved.currency,
          preference: client?.documentsPreference ?? issueAfterSave.defaultPreference,
          onDone: () => {
            onSaved?.(saved);
            onClose();
          },
          openIssue: (offer) => onOfferIssue?.(issueStartForNext(saved, offer, t('hosted.issue.offer.line'))),
          // MUT-1956 (option A): Choose a client opens the issue drawer for this entry on its customer step.
          onChooseCustomer: () => {
            onOfferIssue?.({ ...issueStartForNext(saved, { docType: ownEntryTypes(rules.data)?.received[0] ?? (issueAfterSave.exempt ? 'RECEIPT' : 'TAX_INVOICE_RECEIPT'), appliesToDocumentId: null }, t('hosted.issue.offer.line')), from: 'result_card' });
            onSaved?.(saved);
            onClose();
          },
        });
        return;
      }
      const mustAsk = offerIssue && !!askPreference && issuableCurrency(saved.currency, rules.data) && !!saved.customerId && !!client && !client.documentsPreference;
      if (mustAsk && askPreference) {
        showToast(message, { tone: 'info', icon: <SaveFeedbackIcon preset={saveFeedbackPreset(profile)} /> });
        askPreference({ customerId: saved.customerId!, customerName: client!.name, onAnswered: offerToast });
      } else {
        offerToast(client?.documentsPreference ?? issueAfterSave.defaultPreference);
      }
      onSaved?.(saved);
      onClose();
    } catch (error) {
      const closed = closedMonthOf(error);
      if (closed) return void setClosedMonth(closed);
      // MUT-1384: a failure the person can't fix shows in the drawer with Ask for help (desk on), not as a toast.
      if (saveFailure.capture(error)) return;
      const chequeKey = error instanceof ApiError ? chequeReasonKey(apiErrorReason(error)) : null;
      if (chequeKey) return void setChequeBlockError(chequeKey);
      const mapped = mapIncomeError(error, values.kind);
      setErrorParams(Object.fromEntries(mapped.fields.map(({ field, params }) => [field, params])));
      for (const { field, key } of mapped.fields) setError(field as keyof IncomeFormValues, { type: 'server', message: key });
      if (mapped.toast) showToast(refusalText(mapped.toast));
    } finally {
      saving.current = false;
    }
  };

  const fieldError = (field: keyof IncomeFormValues) => {
    const text = errorText(field);
    return text ? <p className="form-error">{text}</p> : null;
  };

  // MUT-1899 (wireframe C): on a profile whose money MTB3A owns, one matter is a quiet line, several the full field.
  const matters = useProjectDirectory(profile.id, customerId || undefined);
  const [matterOpened, setMatterOpened] = useState(false);
  const quietMatters = profile.moneyInMtb3a === true;
  const matterIds = matters.data ? Array.from(matters.data.keys()) : [];
  const matterState = matterLineOf(matterIds, projectId, matterOpened);
  useEffect(() => {
    if (quietMatters && matterState.preselect) form.setValue('projectId', matterState.preselect);
  }, [quietMatters, matterState.preselect, form]);

  const matterField = quietMatters && matterState.mode === 'none' ? null : quietMatters && matterState.mode === 'quiet' ? (
    <div className="form-group" data-testid="income-matter-quiet">
      <span>{t('hosted.income.matterQuiet', { name: matters.data?.get(projectId)?.name ?? '' })}</span>{' '}
      <button type="button" className="hp-link-button" onClick={() => setMatterOpened(true)}>
        {t('hosted.income.matterChange')}
      </button>
    </div>
  ) : (
    <div className="form-group">
      <label className="form-label" htmlFor="hosted-income-matter">
        {t(mattersOn ? 'hosted.mattersPage.either' : 'hosted.income.matter')}
      </label>
      <Controller
        name="projectId"
        control={control}
        render={({ field }) => (
          <ProjectPicker
            id="hosted-income-matter"
            profileId={profile.id}
            customerId={customerId || undefined}
            value={field.value}
            onChange={field.onChange}
            placeholder={t('hosted.income.matterPlaceholder')}
            canCreate={canAddClient(profile, writable) && (!profile.managedInMalafat || profile.moneyInMtb3a === true)}
            currency={currency}
            onCreatingChange={picks.track}
            onUseCustomer={(id) => form.setValue('customerId', id, { shouldDirty: true })}
          />
        )}
      />
      {fieldError('projectId')}
    </div>
  );

  return (
    <>
    <Drawer
      help="income-drawer"
      size={drafts.some((d) => d.photoUrl) ? 'wide' : undefined}
      title={t('hosted.income.drawerTitle')}
      onClose={outcome ? outcome.onDone : onClose}
      closeLabel={t('common.close')}
      footer={
        outcome ? <NextStepFooter onDone={outcome.onDone} /> : <>
          <SaveFailedBanner failure={saveFailure.failure} />
          <div className="drawer-footer-right">
            <Button type="button" variant="secondary" onClick={onClose}>
              {t('common.cancel')}
            </Button>
            <Button type="submit" form={FORM_ID} aria-disabled={create.isPending || settleFirm.isPending || joining || picks.pending || undefined}>
              {create.isPending || settleFirm.isPending ? t('common.saving') : t(question ? 'hosted.lookalike.different' : 'hosted.income.save')}
            </Button>
          </div>
        </>
      }
    >
      {outcome ? <NextStepResult profileId={profile.id} outcome={outcome} /> : (
      <form id={FORM_ID} onSubmit={picks.guard(handleSubmit(onSubmit))} noValidate>
        {closedMonth && <ClosedMonthNotice month={closedMonth} profile={profile} />}
        {question && <LookalikeQuestion items={question} busy={joining} onSame={(item) => void keepRecorded(item)} />}
          {kinds.length > 1 && (
            <div className="form-group">
              <span className="form-label" id="hosted-income-kind-label">
                {t('hosted.income.kind')}
              </span>
              <Controller
                name="kind"
                control={control}
                render={({ field }) => (
                  <SegmentedControl<IncomeKind>
                    labelledBy="hosted-income-kind-label"
                    value={field.value}
                    onChange={field.onChange}
                    options={kinds.map((value) => ({ value, label: t(value === 'owed' ? 'hosted.income.kindOwed' : 'hosted.income.kindReceived') }))}
                  />
                )}
              />
            </div>
          )}

          <div className="form-group">
            <label className="form-label" htmlFor="hosted-income-amount">
              {t('hosted.income.amount')}
            </label>
            <Controller
              name="amount"
              control={control}
              render={({ field }) => (
                <input
                  id="hosted-income-amount"
                  type="text"
                  inputMode="decimal"
                  dir="ltr"
                  className="input"
                  autoComplete="off"
                  placeholder={t('hosted.income.amountPlaceholder')}
                  aria-invalid={Boolean(formState.errors.amount)}
                  readOnly={chequeMode && drafts.length > 0}
                  {...field}
                />
              )}
            />
            {chequeMode && drafts.length > 0 && <p className="hp-cheque-mark">{t('hosted.cheques.fromCheques')}</p>}
            {fieldError('amount')}
            {kind === 'owed' && vatAsked !== null && (
              <>
                <label className="hp-issue-switch">
                  <input type="checkbox" checked={vatIncluded} onChange={(e) => setVatPick(e.target.checked)} />
                  <span>{t('hosted.income.vatIncluded')}</span>
                </label>
                {vatPreview && (
                  <p className="form-hint" data-testid="owed-vat-preview">
                    {t('hosted.income.vatPreview', { net: vatPreview.net, vat: vatPreview.vat, total: vatPreview.gross })}
                  </p>
                )}
              </>
            )}
          </div>

          <div className="form-group">
            <label className="form-label" htmlFor="hosted-income-client">
              {t(clientRequired ? 'hosted.income.client' : 'hosted.income.clientOptional')}
            </label>
            {privateSale ? (
              <button type="button" id="hosted-income-client" className="hp-issue-private-sale press" aria-pressed="true" onClick={() => setSkipped(false)} data-testid="income-private-sale">
                <SuccessIcon size={16} />
                <span>{t('hosted.customerFirst.privateSale')}</span>
              </button>
            ) : (
              <Controller
                name="customerId"
                control={control}
                render={({ field }) => (
                  <ClientPicker id="hosted-income-client" profileId={profile.id} value={field.value} onChange={field.onChange} placeholder={t('hosted.income.clientPlaceholder')} canCreate={canAddClient(profile, writable)} flashSignal={clientFlash} onCreatingChange={picks.track} />
                )}
              />
            )}
            {fieldError('customerId')}
            {firmReceived && !customerId && !skipped && (
              <div className="hp-issue-skip">
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  onClick={() => {
                    setSkipped(true);
                    form.clearErrors('customerId');
                  }}
                  data-testid="income-skip-client"
                >
                  {t('hosted.customerFirst.skip')}
                </Button>
              </div>
            )}
            {isMalafatMoney(profile) && <p className="form-hint">{t(kind === 'received' ? 'hosted.income.clientInMalafatReceived' : 'hosted.income.clientInMalafat')}</p>}
          </div>
          {matterFirst && matterField}
          <IncomePays profile={profile} pays={covers} currency={currency} error={paysError} />

          {kind === 'owed' && (
            <div className="form-group">
              <label className="form-label" htmlFor="hosted-income-title">
                {t('hosted.income.whatFor')}
              </label>
              <Controller
                name="title"
                control={control}
                render={({ field }) => (
                  <input id="hosted-income-title" type="text" className="input" placeholder={t('hosted.income.whatForPlaceholder')} {...field} />
                )}
              />
            </div>
          )}

          <button
            type="button"
            className="form-disclosure"
            aria-expanded={detailsOpen}
            aria-controls="hosted-income-details"
            onClick={() => setDetailsToggled(!detailsOpen)}
          >
            <ChevronIcon size={12} className="form-disclosure-chevron" />
            <span className="form-disclosure-label">{t(detailsOpen ? 'hosted.income.fewerDetails' : 'hosted.income.moreDetails')}</span>
            {!detailsOpen && (
              <span className="form-disclosure-summary" data-testid="income-defaults">
                {summary}
              </span>
            )}
          </button>

          {detailsOpen && (
            <div id="hosted-income-details">
              <div className="form-row">
                <div className="form-group">
                  <label className="form-label" htmlFor="hosted-income-currency">
                    {t('hosted.income.currency')}
                  </label>
                  <Controller
                    name="currency"
                    control={control}
                    render={({ field }) => (
                      <Select id="hosted-income-currency" {...field}>
                        {offeredCurrencies(profile, field.value).map((code) => (
                          <option key={code} value={code}>
                            {code}
                          </option>
                        ))}
                      </Select>
                    )}
                  />
                </div>
                <div className="form-group">
                  <label className="form-label" htmlFor="hosted-income-date">
                    {t('hosted.income.date')}
                  </label>
                  <Controller
                    name="occurredOn"
                    control={control}
                    render={({ field }) => <DateInput id="hosted-income-date" className="input" max={kind === 'owed' ? moneyDateCeiling(today) : today} {...field} />}
                  />
                  {fieldError('occurredOn')}
                </div>
              </div>

              {/* Keyed: unkeyed, React reuses one Controller and renames it, and react-hook-form unregisters
                  (drops) the old name's value, so Save silently fails on a field no longer shown (MUT-408). */}
              {kind === 'owed' ? (
                <div className="form-group" key="dueDate">
                  <label className="form-label" htmlFor="hosted-income-due">
                    {t('hosted.income.dueDate')}
                  </label>
                  <Controller
                    name="dueDate"
                    control={control}
                    render={({ field }) => <DateInput id="hosted-income-due" className="input" min={occurredOn || undefined} max={moneyDateCeiling(today)} {...field} />}
                  />
                  <p className="form-hint">{t('hosted.income.dueDateHint')}</p>
                  {fieldError('dueDate')}
                </div>
              ) : (
                <div className="form-group" key="method">
                  <span className="form-label" id="hosted-income-method-label">
                    {t('hosted.income.method')}
                  </span>
                  <Controller
                    name="method"
                    control={control}
                    render={({ field }) => (
                      <SegmentedControl
                        labelledBy="hosted-income-method-label"
                        value={field.value}
                        onChange={field.onChange}
                        options={methods.map((value) => ({ value, label: t(`hosted.payments.method.${value}`) }))}
                      />
                    )}
                  />
                </div>
              )}
              {chequeMode && (
                <ChequeBlock
                  profileId={profile.id}
                  direction="RECEIVED"
                  currency={currency}
                  drafts={drafts}
                  onChange={setDrafts}
                  errors={lineErrors}
                  blockError={chequeBlockError ?? (formState.submitCount > 0 && drafts.length === 0 ? 'hosted.cheques.errors.none' : null)}
                  forwardTo={receiptEmail.data?.enabled ? receiptEmail.data.address : null}
                  customerKnown={!!customerId}
                  {...recordAsPayment.props}
                  onMatch={(match) => {
                    const chosen = form.getValues('customerId');
                    if (match.customerId && !chosen) form.setValue('customerId', match.customerId);
                    if (match.receivableId && match.customerId && (!chosen || chosen === match.customerId)) {
                      const { customerId: forClient, receivableId: owedId } = match;
                      setPays((current) => current ?? { id: owedId, customerId: forClient });
                    }
                  }}
                  {...(canAddClient(profile, writable)
                    ? {
                        onNewCustomer: async (name: string) => {
                          const created = await createCustomer.mutateAsync(name);
                          form.setValue('customerId', created.id);
                        },
                      }
                    : {})}
                />
              )}
              {paysId && <ChequePays profileId={profile.id} receivableId={paysId} onRemove={() => setPays(null)} />}
              {kind === 'received' && methodTakesAccount(method) && (
                <PaymentAccountLine profileId={profile.id} kind="BANK" value={accountId} onChange={setAccountId} canManage={mayManageAccounts(profile)} surface="income" into />
              )}

              {!matterFirst && matterField}

              <div className="form-group">
                <label className="form-label" htmlFor="hosted-income-notes">
                  {t('hosted.income.notes')}
                </label>
                <Controller
                  name="notes"
                  control={control}
                  render={({ field }) => (
                    <textarea id="hosted-income-notes" className="input" placeholder={t('hosted.income.notesPlaceholder')} rows={2} {...field} />
                  )}
                />
              </div>
            </div>
          )}
      </form>
      )}
    </Drawer>
    {recordAsPayment.sheet}
    </>
  );
}
