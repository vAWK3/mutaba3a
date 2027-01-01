import { useEffect, useState, type FormEvent } from 'react';
import { useIsMutating } from '@tanstack/react-query';
import { useLanguage } from '../../lib/i18n/core';
import { isolate, isolateAmount } from '../../lib/utils';
import type { HostedProfile, PaymentMethod, Receivable, SettleAndIssueResponse, SettleReceivableResponse } from '../api/client';
import { useAttemptKey } from '../data/attemptKey';
import { isSettleable } from '../data/incomeAffordances';
import { settleMutationKey, useReceivable, useSettleAndIssue, useSettleReceivable } from '../data/incomeQueries';
import { useIssueAfterSave, useIssueWithPayment } from '../data/issuedQueries';
import { nextStepCardKind } from '../data/nextStep';
import { NextStepFooter, NextStepResult, type NextStepOutcome } from './nextStep/NextStepResult';
import type { IssueStart } from './IssueDocumentDrawer';
import { useCustomerDirectory, useProjectDirectory } from '../data/queries';
import { formatDecimal } from '../format/DecimalAmount';
import { formatDay, todayInZone } from '../format/dates';
import { Drawer } from './Drawer';
import { Empty, QueryView, Skeleton } from './QueryView';
import { useToast } from './Toast';
import { mapSettleError } from './incomeApiErrors';
import { trackPortal } from '../analytics/portalAnalytics';
import { amountError, parseIncomeAmount, settleLine } from './incomeForm';
import { SettleFields, SettleFooter } from './SettleFields';
import { mayManageAccounts, methodTakesAccount } from '../data/paymentAccountRules';
import { PaymentAccountLine } from './paymentAccounts/PaymentAccountLine';
import { useCreateChequeBundle } from '../data/chequeQueries';
import { useIncomeMethods } from '../data/incomeMethods';
import { useReceiptEmail } from '../data/receiptEmailQueries';
import { ApiError, apiErrorReason } from '../api/client';
import { useRecordAsPayment } from './cheques/useRecordAsPayment';
import { useTp } from '../../lib/i18n/plural';
import { ChequeBlock } from './cheques/ChequeBlock';
import { bundleOfferStart, bundleReceiptStart } from './cheques/bundleReceipt';
import { trackChequesSaved } from './cheques/chequeAnalytics';
import { chequeReasonKey, chequesTotal, draftErrors, hasErrors, toBundleRequest, toChequeInput, type ChequeDraft } from './cheques/chequeForm';
import { useTakesWithholding } from '../data/withholdingQueries';
import { ShortfallQuestion, type ShortfallAnswer } from './ShortfallQuestion';
import { WithholdingField } from './WithholdingField';
import { withholdingPercent, type WithholdingOption } from './withholding';
import { useRefusalText } from './pausedRefusal';
import { ClosedMonthNotice } from './ClosedMonthNotice';
import { closedMonthOf } from '../data/closeRules';

/**
 * Record payment against an open Owed entry (MUT-133; POST
 * /v1/receivables/{id}/settle). Mirrors the local PartialPaymentDrawer: the
 * title carries what's left, a live line says what the typed amount leaves
 * (design 2A, 4A). The receivable is read fresh on open, behind a skeleton,
 * so no figure jumps (5A).
 *
 * The typed amount is always sent (eng review R2): leaving it out would let the
 * server settle whatever is outstanding at write time, so a phone partial
 * landing meanwhile would silently record less than was received. A race
 * comes back as 422 ALLOCATION_EXCEEDS_OUTSTANDING with the new figure.
 */

export interface RecordPaymentDrawerProps {
  profile: HostedProfile;
  receivableId: string;
  onClose: () => void;
  /** Called after a successful settle, before the drawer closes; the page decides where focus goes (re-review A1). */
  onSettled: (result: SettleReceivableResponse) => void;
  /** MUT-1591: the issued document's page: the toast then offers Show for the document just issued. */
  onShowIssued?: (documentId: string) => void;
  /** MUT-1830: opens the issue drawer; the toast after n cheques offers one receipt for them. */
  onOfferIssue?: (start: IssueStart) => void;
}

const FORM_ID = 'hosted-settle-form';

export function RecordPaymentDrawer({ profile, receivableId, onClose, onSettled, onShowIssued, onOfferIssue }: RecordPaymentDrawerProps) {
  const { t, language } = useLanguage();
  const query = useReceivable(profile.id, receivableId);
  const receivable = query.data;
  const saving = useIsMutating({ mutationKey: settleMutationKey(profile.id) }) > 0;
  // The amount lives here, not in the form, so a re-read (a new version after a race or a focus
  // refetch) keeps what was typed and re-judges it against the fresh outstanding (review #1, R2).
  // null = untouched: the field shows the outstanding read on open.
  const [typedAmount, setTypedAmount] = useState<string | null>(null);
  // MUT-1415: the drawer widens to the reading drawer (photo beside its fields) while cheque photos are on it.
  const [wide, setWide] = useState(false);
  // MUT-1957 (option B): once saved, the drawer becomes the result card when the server's `next` has something to say.
  const [outcome, setOutcome] = useState<NextStepOutcome | null>(null);
  const amount = typedAmount ?? receivable?.outstanding ?? '';
  const blocked = receivable ? settleLine(parseIncomeAmount(amount, receivable.currency), receivable.outstanding, receivable.currency)?.tone === 'over' : false;
  const title =
    receivable && isSettleable(receivable, profile)
      ? t('hosted.settle.titleLeft', { amount: isolateAmount(formatDecimal(receivable.outstanding, receivable.currency, language)) })
      : t('hosted.settle.record');

  const nothingLeft = <Empty title={t('hosted.settle.nothingLeft')} />;

  return (
    <Drawer
      size={wide ? 'wide' : undefined}
      title={title}
      onClose={outcome ? outcome.onDone : onClose}
      closeLabel={t('common.close')}
      footer={
        outcome ? (
          <NextStepFooter onDone={outcome.onDone} />
        ) : (
          <SettleFooter
            formId={FORM_ID}
            onCancel={onClose}
            disabled={!receivable || !isSettleable(receivable, profile) || blocked}
            saving={saving}
            label={t('hosted.settle.record')}
          />
        )
      }
    >
      {outcome ? (
        <NextStepResult profileId={profile.id} outcome={outcome} />
      ) : (
      <QueryView
        queries={[query]}
        data={receivable}
        isEmpty={(r) => !isSettleable(r, profile)}
        loading={<Skeleton />}
        empty={nothingLeft}
        notFound={nothingLeft}
      >
        {(r) => (
          <SettleForm
            key={r.id}
            profile={profile}
            receivable={r}
            amount={amount}
            onAmountChange={setTypedAmount}
            onSettled={onSettled}
            onBundled={onClose}
            onPhotos={setWide}
            onShowIssued={onShowIssued}
            onOfferIssue={onOfferIssue}
            onOutcome={setOutcome}
            reread={() => void query.refetch()}
          />
        )}
      </QueryView>
      )}
    </Drawer>
  );
}

interface SettleFormProps {
  profile: HostedProfile;
  receivable: Receivable;
  /** Owned by the drawer so a re-read never resets it. */
  amount: string;
  onAmountChange: (amount: string) => void;
  onSettled: (result: SettleReceivableResponse) => void;
  /** MUT-1415: several cheques were recorded as one bundle paying this entry. */
  onBundled: () => void;
  /** MUT-1415: whether cheque photos are on the form (the drawer then widens). */
  onPhotos: (on: boolean) => void;
  onShowIssued: ((documentId: string) => void) | undefined;
  onOfferIssue: ((start: IssueStart) => void) | undefined;
  /** MUT-1957: the save ended in a card (the drawer shows it in place of the form). */
  onOutcome: (outcome: NextStepOutcome) => void;
  reread: () => void;
}

/** One mount per receivable; a re-read updates its outstanding in place and keeps the typed amount and errors. */
function SettleForm({ profile, receivable, amount, onAmountChange, onSettled, onBundled, onPhotos, onShowIssued, onOfferIssue, onOutcome, reread }: SettleFormProps) {
  const { t, language } = useLanguage();
  const tp = useTp();
  const showToast = useToast();
  const refusalText = useRefusalText();
  const attempt = useAttemptKey();
  const settleOnly = useSettleReceivable(profile.id);
  const settleAndIssue = useSettleAndIssue(profile.id);
  const withPayment = useIssueWithPayment(profile);
  const issueAfterSave = useIssueAfterSave(profile);
  const customers = useCustomerDirectory(profile.id);
  const projects = useProjectDirectory(profile.id, undefined, 'all');
  const today = todayInZone(profile.timezone);
  const currency = receivable.currency;

  const [paidAt, setPaidAt] = useState(today);
  const [method, setMethod] = useState<PaymentMethod>('CASH');
  // MUT-1473: the bank account the money went into.
  const [accountId, setAccountId] = useState<string | null>(null);
  const [closedMonth, setClosedMonth] = useState<string | null>(null);
  // MUT-1415: Cheque takes its cheques (photos read first, typing last); several are one bundle paying this entry.
  const methods = useIncomeMethods();
  const [drafts, setDrafts] = useState<ChequeDraft[]>([]);
  const [chequeBlockError, setChequeBlockError] = useState<string | null>(null);
  const bundle = useCreateChequeBundle(profile.id);
  const receiptEmail = useReceiptEmail(profile.id);
  const [submitted, setSubmitted] = useState(false);
  const [serverErrors, setServerErrors] = useState<Record<string, string>>({});
  // MUT-1322 (ADR-705): withholding tax the client kept; the whole amount still settles. Not on a bundle of cheques.
  const [withholdingOption, setWithholdingOption] = useState<WithholdingOption>('NONE');
  const [withholdingTyped, setWithholdingTyped] = useState('');
  // MUT-661: one control, on by default, issues this payment's document in the same step. Absent where the client takes
  // no document (No document), the entry is marked not for invoice, or the setup can't issue; the currency is the pack's call (MUT-1957). On a tax
  // invoice's own Owed the receipt IS the payment (ADR-280), so it is shown on and can't be turned off.
  const preference = customers.data?.get(receivable.customerId)?.documentsPreference ?? withPayment.defaultPreference;
  const documentRequired = receivable.origin === 'ISSUED_DOCUMENT';
  const offersDocument = withPayment.canIssue && (documentRequired || (!receivable.notForInvoice && preference !== 'NO_DOCUMENT'));
  const [issueChoice, setIssueChoice] = useState(true);
  const issueNow = offersDocument && (documentRequired || issueChoice);
  const documentLabel = documentRequired || preference === 'TAX_INVOICE_FIRST' ? t('hosted.settle.issue.RECEIPT') : t('hosted.settle.issue.TAX_INVOICE_RECEIPT');
  const settle = issueNow || documentRequired ? settleAndIssue : settleOnly;
  const recordAsPayment = useRecordAsPayment(profile, currency, true);
  const chequeMode = method === 'CHEQUE' && methods.includes('CHEQUE');
  const bundleMode = chequeMode && drafts.length > 1;
  // Business profiles only: a personal profile's Received keeps its words (ADR-644).
  const takesWithholding = useTakesWithholding(profile) && !bundleMode;
  const chequeSum = chequeMode ? chequesTotal(drafts, currency) : null;
  const hasPhotos = drafts.some((d) => d.photoUrl);
  // The amount is the sum of the cheques while there are any; the drawer widens while their photos are on it.
  useEffect(() => {
    if (chequeMode && chequeSum) onAmountChange(chequeSum);
  }, [chequeMode, chequeSum, onAmountChange]);
  useEffect(() => {
    onPhotos(hasPhotos);
  }, [hasPhotos, onPhotos]);
  const lineErrors = chequeMode && submitted ? Object.fromEntries(drafts.map((d) => [d.key, draftErrors(d, currency, paidAt)])) : {};
  const chequesValid = !chequeMode || (drafts.length > 0 && drafts.every((d) => !hasErrors(draftErrors(d, currency, paidAt))));

  const parsed = parseIncomeAmount(amount, currency);
  const line = settleLine(parsed, receivable.outstanding, currency);
  // MUT-2763: less than what is owed, and no percent chosen: the person says where the rest is. The answer holds for the
  // amount it was given for, so a changed amount asks again.
  const [shortAnswer, setShortAnswer] = useState<{ amount: string; value: ShortfallAnswer } | null>(null);
  const short = takesWithholding && withholdingOption === 'NONE' && line?.tone === 'owed' ? line.left : null;
  const answer = short !== null && shortAnswer?.amount === amount ? shortAnswer.value : null;
  const invalid = amountError(parsed, currency);
  const client = customers.data?.get(receivable.customerId)?.name;
  const matter = receivable.projectId ? projects.data?.get(receivable.projectId)?.name : undefined;
  const money = (value: string) => isolateAmount(formatDecimal(value, currency, language));

  const amountMessage = serverErrors.amount ?? (submitted && invalid ? t(invalid.key, invalid.params) : null);
  const dateMessage =
    serverErrors.paidAt ?? (submitted && !paidAt ? t('hosted.income.errors.dateRequired') : submitted && paidAt > today ? t('hosted.income.errors.dateFuture') : null);

  /** What the toast adds about the document: issued (with its number), or why it waits in To issue (the payment is recorded either way). */
  const issueNote = (result: SettleReceivableResponse | SettleAndIssueResponse, saved: string): string => {
    const issue = 'issue' in result ? result.issue : null;
    if (!issue || issue.status === 'not_requested' || issue.status === 'not_due') return saved;
    if (issue.status === 'issued') return `${saved} ${t('hosted.settle.issue.issued', { number: issue.document ? String(issue.document.number) : '' })}`;
    return `${saved} ${t(issue.status === 'held' ? 'hosted.settle.issue.held' : 'hosted.settle.issue.failed')}`;
  };

  const onSubmit = async (event: FormEvent) => {
    event.preventDefault();
    if (settle.isPending) return;
    setSubmitted(true);
    setServerErrors({});
    // Pin what is being sent: if a race re-reads a smaller outstanding, the field keeps this
    // figure (now flagged as over) instead of silently showing the new outstanding.
    onAmountChange(amount);
    setChequeBlockError(null);
    if (chequeMode && drafts.length === 0) return setChequeBlockError('hosted.cheques.errors.none');
    if (parsed.kind !== 'ok' || line?.tone === 'over' || !paidAt || paidAt > today || !chequesValid) return;
    const percent = takesWithholding ? withholdingPercent(withholdingOption, withholdingTyped) : null;
    if (percent === 'invalid' || (short !== null && answer === null)) return;
    // Withheld at source: the payment is all of what was owed, and the client kept the difference.
    const withheldShort = answer === 'WITHHELD' ? short : null;
    const body = {
      amount: withheldShort ? receivable.outstanding : parsed.canonical,
      paidAt,
      method,
      ...(chequeMode && drafts.length === 1 ? { cheque: toChequeInput(drafts[0]!) } : {}),
      ...(methodTakesAccount(method) && accountId ? { paymentAccountId: accountId } : {}),
      ...(withheldShort ? { withholding: { amount: withheldShort } } : percent ? { withholding: { percent } } : {}),
      // MUT-1957: untouched, the control sends nothing and the server's rule decides (issue, or an offer where the client
      // asks first); only a person's No, or a tax invoice's own receipt, is said out loud.
      ...(offersDocument && (documentRequired || !issueNow) ? { issue: issueNow } : {}),
      offerAfterSaving: issueAfterSave.offer,
    };
    setClosedMonth(null);
    try {
      if (bundleMode) {
        // Several cheques: one payment each, filling this entry oldest first; the documents wait in To issue.
        const request = toBundleRequest(drafts, currency, receivable.customerId, paidAt, [receivable.id]);
        const created = await bundle.mutateAsync({ body: request, idempotencyKey: attempt.keyFor(request) });
        attempt.succeeded();
        trackChequesSaved(drafts, 'owed', paidAt);
        const receipt = created.next ? null : bundleReceiptStart({
          offer: withPayment.canIssue && !!onOfferIssue,
          currency,
          customerId: receivable.customerId,
          sum: chequeSum,
          bundleId: created.bundleId,
          lineDescription: t('hosted.issue.offer.line'),
          noDocument: preference === 'NO_DOCUMENT',
        });
        if (nextStepCardKind(created.next)) {
          const savedBundle = tp('hosted.cheques.saved.bundle', drafts.length);
          onOutcome({
            saved: savedBundle,
            next: created.next!,
            path: 'cheque',
            currency,
            preference,
            onDone: onBundled,
            openIssue: (offer) =>
              onOfferIssue?.(bundleOfferStart({ docType: offer.docType, currency, customerId: receivable.customerId, sum: chequeSum, bundleId: created.bundleId, lineDescription: t('hosted.issue.offer.line') })),
          });
          return;
        }
        showToast(tp('hosted.cheques.saved.bundle', drafts.length), {
          tone: 'info',
          ...(receipt ? { action: { label: tp('hosted.cheques.issueOne', drafts.length), onAction: () => onOfferIssue?.(receipt) } } : {}),
        });
        onBundled();
        return;
      }
      const result = await (offersDocument ? settleAndIssue : settleOnly).mutateAsync({ receivableId: receivable.id, body, idempotencyKey: attempt.keyFor(body) });
      attempt.succeeded();
      // Opt-in usage counts (MUT-155): the currency only, never the amount or client
      if (chequeMode) trackChequesSaved(drafts, 'owed', paidAt);
      void trackPortal('payment_recorded', { currency, entries: 1, surface: 'portal' });
      const shown = money(body.amount);
      const saved = client ? t('hosted.settle.saved', { amount: shown, client: isolate(client) }) : t('hosted.settle.savedNoClient', { amount: shown });
      if (nextStepCardKind(result.next)) {
        onOutcome({
          saved,
          next: result.next!,
          path: 'settle',
          currency,
          preference,
          onDone: () => onSettled(result),
          payment: { id: result.payment.id, customerId: receivable.customerId },
        });
        return;
      }
      const issue = 'issue' in result ? (result as SettleAndIssueResponse).issue : null;
      const issuedDocument = issue?.status === 'issued' ? issue.document : null;
      showToast(issueNote(result, saved), { tone: 'info', ...(issuedDocument && onShowIssued ? { action: { label: t('hosted.settle.issue.show'), onAction: () => onShowIssued(issuedDocument.id) } } : {}) });
      onSettled(result);
    } catch (error) {
      const closed = closedMonthOf(error);
      if (closed) return setClosedMonth(closed);
      const chequeKey = error instanceof ApiError ? chequeReasonKey(apiErrorReason(error)) : null;
      if (chequeKey) return setChequeBlockError(chequeKey);
      const mapped = mapSettleError(error);
      setServerErrors(
        Object.fromEntries(mapped.fields.map(({ field, key, params }) => [field, t(key, params?.outstanding ? { amount: money(params.outstanding) } : params)])),
      );
      if (mapped.toast) showToast(refusalText(mapped.toast));
      if (mapped.reread) reread();
    }
  };

  return (
    <>
    <form id={FORM_ID} onSubmit={onSubmit} noValidate>
      {closedMonth && <ClosedMonthNotice month={closedMonth} profile={profile} />}
      <p className="hp-settle-context">
        {[client ?? '—', matter ?? '—', t('hosted.settle.due', { date: formatDay(receivable.dueDate, language) })].join(' · ')}
      </p>
        <div className="form-group">
          <label className="form-label" htmlFor="hosted-settle-amount">
            {t('hosted.settle.amount', { currency })}
          </label>
          <input
            id="hosted-settle-amount"
            type="text"
            inputMode="decimal"
            dir="ltr"
            className="input"
            autoComplete="off"
            value={amount}
            readOnly={chequeMode && drafts.length > 0}
            aria-invalid={Boolean(amountMessage)}
            onChange={(event) => {
              onAmountChange(event.target.value);
              setServerErrors((current) => Object.fromEntries(Object.entries(current).filter(([field]) => field !== 'amount')));
            }}
          />
          <p className={`hp-settle-line hp-settle-line-${line?.tone ?? 'none'}`} role="status">
            {line?.tone === 'done' && t(line.key)}
            {line?.tone === 'owed' && short === null && t(line.key, { amount: money(line.left) })}
            {line?.tone === 'over' && t(line.key, { amount: money(line.outstanding) })}
          </p>
          {chequeMode && drafts.length > 0 && <p className="hp-cheque-mark">{t('hosted.cheques.fromCheques')}</p>}
          {amountMessage && <p className="form-error">{amountMessage}</p>}
        </div>
      {short !== null && <ShortfallQuestion short={short} currency={currency} value={answer} onChange={(value) => setShortAnswer({ amount, value })} missing={submitted} />}

      <SettleFields
        idPrefix="hosted-settle"
        today={today}
        paidAt={paidAt}
        onPaidAtChange={setPaidAt}
        dateMessage={dateMessage}
        method={method}
        onMethodChange={setMethod}
        document={offersDocument && !bundleMode ? { label: documentLabel, checked: issueNow, locked: documentRequired, onChange: setIssueChoice } : null}
      />
      {chequeMode && (
        <ChequeBlock
          profileId={profile.id}
          direction="RECEIVED"
          currency={currency}
          drafts={drafts}
          onChange={setDrafts}
          errors={lineErrors}
          blockError={chequeBlockError ?? (submitted && drafts.length === 0 ? 'hosted.cheques.errors.none' : null)}
          forwardTo={receiptEmail.data?.enabled ? receiptEmail.data.address : null}
          customerKnown
          {...recordAsPayment.props}
        />
      )}
      {takesWithholding && answer !== 'WITHHELD' && (
        <WithholdingField
          idPrefix="hosted-settle"
          currency={currency}
          amountMinor={parsed.kind === 'ok' ? parsed.minor : null}
          option={withholdingOption}
          onOptionChange={setWithholdingOption}
          typed={withholdingTyped}
          onTypedChange={setWithholdingTyped}
          submitted={submitted}
        />
      )}
      {methodTakesAccount(method) && <PaymentAccountLine profileId={profile.id} kind="BANK" value={accountId} onChange={setAccountId} canManage={mayManageAccounts(profile)} surface="income" into />}
    </form>
      {recordAsPayment.sheet}
    </>
  );
}
