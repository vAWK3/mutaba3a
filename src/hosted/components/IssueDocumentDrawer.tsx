import { useEffect, useId, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { useMattersOn } from '../session/mattersOn';
import { Link } from '@tanstack/react-router';
import { useQueryClient } from '@tanstack/react-query';
import { Button } from '../../components/ui/Button';
import { Input, Select } from '../../components/ui/Input';
import { SegmentedControl } from '../../components/ui/SegmentedControl';
import { useLanguage } from '../../lib/i18n/core';
import { BackIcon, EditIcon, ErrorIcon, InfoIcon, LockIcon, OfflineIcon, PendingIcon, SuccessIcon, SwapHorizontalIcon } from '../../components/icons/generated';
import { ApiError, apiErrorReason, api, type Currency, type Customer, type HostedProfile, type IssueDocumentRequest, type IssuedDocType, type IssuedDocument } from '../api/client';
import { trackQuoteDraftSaved, trackQuoteRoundSent } from '../analytics/quoteRounds';
import { useAttemptKey } from '../data/attemptKey';
import { putOnce, useSentIssues } from '../data/sentIssues';
import { useDeleteQuoteDraft, useQuotesPlace, useSaveQuoteDraft } from '../data/quotePlaceQueries';
import { refreshAfterDue } from '../data/documentsDueQueries';
import { customerSkipAllowed, customerStepDocType, buyerStepOf } from '../data/customerStep';
import { FIELD_CODES, ISSUE_REFUSALS, isHeldRefusal, issueRefusalCodeOf, issueRefusalEntry, type RefusalAction } from '../data/issueRefusals';
import { approvedHoldFor, useCancelHold, useOwnHolds } from '../data/allocationHolds';
import { accountantOptions, helpTargets } from '../data/issueHelp';
import { useConversationsOn, useProfileConversations } from '../conversations/useConversations';
import { useSupportEnabled } from '../support/useSupport';
import { IssueRefusalBanner, type BannerAction } from './issuing/IssueRefusalBanner';
import { IssueHelpPane } from './issuing/IssueHelpPane';
import { SentBeforeNotice } from './issuing/SentBeforeNotice';
import { canAddClient } from '../data/incomeAffordances';
import { issuedKey, openPdf, useConvertStart, useDocumentPreview, useDueSuggestion, useIssueDocument, useLastOrderRef } from '../data/issuedQueries';
import { setupKey, useIssuer, useIssuingCounters, useIssuingSetup, useTypeSuggestion } from '../data/issuingQueries';
import { splitByOffer } from '../data/documentTypes';
import { EXIT_TIME, clockIn, linesFromPrefill, notesTotal, positiveNoteQuantity, unitKind, validNotePrice, type NoteLine } from '../data/deliveryNote';
import { DeliveryNoteFields } from './issuing/DeliveryNoteFields';
import { LineDescription } from './issuing/LineDescription';
import { SaveForNextSheet } from './issuing/SaveForNextSheet';
import { linesFromSavedBucket, ORDER_REF_MAX, priceListOn, saveCandidates, takesOrderRef, type SaveCandidate } from '../data/priceList';
import { formatDecimal } from '../format/DecimalAmount';
import { todayInZone } from '../format/dates';
import { profileKey, useMeOrNull, useWritableFor } from '../session/me';
import { issueRefusalCode, issueRefusalGroup, trackPortal } from '../analytics/portalAnalytics';
import { foreignCurrenciesOf, freeTaxNumber, homeCountryOf, offersExport, rateDistance, useIssuingRules } from '../data/issuingRules';
import { useCustomer } from '../data/queries';
import { ClientCountryAsk, VatTreatmentChip, type Treatment } from './issuing/ClientCountry';
import { ShekelEquivalent } from './issuing/ShekelEquivalent';
import { CurrencyPill } from './issuing/CurrencyPill';
import { isolate } from '../../lib/utils';
import { countryName } from '../data/countries';
import { useBillingDetails } from '../data/billingDetailsQueries';
import { offers } from '../data/jurisdiction';
import { TAX_RATE_MAX_LENGTH, basisPointsOf, lineRateText, lineTaxOf, rateText, taxSetByBusiness, taxTotalsOf } from '../data/ownTax';
import { baseCurrencyOf, currencyControlShown, currencyKind, currencyLockOf, entryCurrencyRefused, issuingCurrenciesOf, offeredCurrency, priceDecimalsOf, priceTooPrecise, validPrice } from '../data/documentCurrency';
import type { RateReference } from './issuing/RateOverridePopover';
import { useCreatePaymentAccount, usePaymentAccounts, useUpdatePaymentAccount } from '../data/paymentAccountQueries';
import { useUpdateProfile } from '../data/profileQueries';
import { TRANSFER_LINE_TYPES, formReady, transferLineAsked, printsIban, transferRequestOf, transferStateOf, type TransferChoice } from '../data/transferLineRules';
import { EMPTY_TRANSFER_FORM, OTHER_BANK, answerOf, businessDetailsOn, isPrinted, transferAccountsOf, transferFields, transferFormFor } from '../data/transferRules';
import { TransferLine } from './TransferLine';
import { ClientPicker } from './ClientPicker';
import { SuggestedGlyph } from './DirectionalIcons';
import { LEARNED_SOURCES, defaultTypeFor, defaultTypeOf, issuableTypesOf, issueFirstOn, ownEntryTypes, sourceOf, typeProp, type IssueFrom, type TypeSource } from '../data/issueFirst';
import { AddClientView } from './AddClientView';
import { issueClientInitial, type CustomerFormValues } from './customerFormValues';
import { ProjectPicker } from './ProjectPicker';
import { MalafatFixLink } from './MalafatFix';
import { useMalafatReturn } from '../data/malafatReturn';
import { MalafatMissing } from './MalafatMissing';
import { MissingTaxDetailsCard } from './MissingTaxDetailsCard';
import { useTaxDetailsCard } from '../data/useTaxDetailsCard';
import { onlyTaxIdentityMissing, taxDetailsRoleOf, taxIdentityRefusal } from '../data/taxDetailsGap';
import { profilePagePath } from '../shell/youRoutes';
import { firstFix, isManagedInMalafat } from '../data/malafatFirm';
import { useProjectDirectory } from '../data/queries';
import { allocationDigits } from './expenseForm/useHostedExpenseForm';
import { isoExponent } from '../lib/receiptSuggestion';
import { moneyMoveErrorText, refusalMessage } from './issueErrorText';
import { RecordedMoneyQuestion, type MoneyAsked } from './RecordedMoneyQuestion';
import { asksAboutMoney, fromRecorded, onInvoice, type OwedInvoice, type RecordedPayment } from '../data/recordedMoney';
import { moneyMovedOnInvoice } from '../data/recordedMoneyQueries';
import { QUOTE_NOTE_MAX, QUOTE_VALID_DAYS, addDays, conversionProps, quoteIssuable, quoteTargetsOf, quotesOn, shareOf, startLinesOf, validDaysBucket, validUntilError, type QuoteOutcome, type QuoteSource, type ShareInput } from '../data/quotes';
import { ManualAllocationPanel } from './ManualAllocationPanel';
import { Drawer } from './Drawer';
import { Skeleton } from './QueryView';
import { useToast } from './Toast';
import { IssueRepeatRow } from './repeat/IssueRepeatRow';
import { endOf, REPEATABLE, repeatOn, type RepeatForm } from '../data/repeatRules';
import { trackRepeat } from '../analytics/repeatAnalytics';
import { TwoFactorIssuingPrompt } from '../twoFactor/TwoFactorIssuingPrompt';
import { documentRefusedNow, limitFromUsage, meterWarns, nextPlanOf, planLimitOf, sellablePlanOf, upgradeOffered, type PlanUsage, type StarterMeter } from '../data/planUsage';
import { useStarterUsage } from '../data/useStarterUsage';
import { giftBeforeTyping, useAcceptGift, usePlanUsage } from '../data/usePlanUsage';
import { formatInstant } from '../format/dates';
import { PlanLimitNotice, UpgradeTo, UpgradeToSolo } from './PlanLimitNotice';
import { LeftLine } from './StarterPlan';
import { isTwoFactorRefusal } from '../twoFactor/twoFactor';
import { stepTitleKey, type SetupStep } from '../pages/invoicing/setupSteps';
import { InvoicingSetupDrawer } from '../pages/invoicing/InvoicingSetupDrawer';
import { BusinessDetailsDrawer } from './BusinessDetailsDrawer';
import { usePortalNav } from '../session/features';

/**
 * MUT-570 (direction B, P1/P2/P4): issue a tax invoice, invoice-receipt, receipt or credit note from a drawer over the
 * list. Client first (recent and search, or add one), then the type, the lines with one "prices include VAT" switch
 * per document and each line's options inline, the payment for a document that takes one, and live totals from the
 * server's preview (nothing is written until Issue). The draft PDF opens from here, watermarked. Issuing is final:
 * the button names the type and one line says a credit note is the only correction.
 */
export interface IssueStart {
  customerId?: string;
  /** MUT-1956 (S3b): a private sale from To issue: Skip was pressed already, so the drawer opens with it. */
  skipCustomer?: boolean;
  docType?: IssuedDocType;
  /** A credit note: the tax invoice it credits (its lines come too). */
  originalId?: string;
  /** A receipt: the open tax invoice it pays; a receipt or invoice-receipt: the payment request it settles (MUT-662). A tax invoice (MUT-2167/2168): the receipt it documents, or the transaction invoice whose open amount it bills. */
  appliesToDocumentId?: string;
  /** MUT-2167/2168 (contract 2.185.0): what a tax invoice's `appliesToDocumentId` is, for `document_issued.applies_to_type`; counted only, never sent to the API. */
  appliesToType?: 'receipt' | 'transaction_invoice';
  /** MUT-2219 (MUT-2008): the date of a repeat schedule this issue answers (sent as `fromRepeat`), and the schedule's order number. */
  fromRepeat?: { scheduleId: string; date: string };
  customerOrderRef?: string;
  /** MUT-2539: the delivery note this invoice bills (sent as `fromDeliveryNote`); it then leaves To issue. */
  fromDeliveryNote?: string;
  lines?: Line[];
  /** A receipt paying an invoice: the remaining amount. */
  amount?: string;
  /** The original's "prices include VAT" (a credit note or a similar document keeps it). */
  pricesIncludeVat?: boolean;
  /** MUT-648 (I1-a): the recorded Owed or Received this document is for; it takes the entry over (no second one). */
  fromEntry?: { kind: 'owed' | 'received'; id: string; /** MUT-2142: a payment shared across documents: the document whose share it is. */ shareOf?: string } | { kind: 'bundle'; bundleId: string };
  /**
   * MUT-1580: the transfer details a similar document starts with (MUT-1584): undefined = the printed account, null = none,
   * an account id of the profile (the printed one, or another with its details typed again), or details alone.
   */
  transfer?: IssueDocumentRequest['transfer'];
  /** MUT-1580: the due date a similar document starts with, as days after its date (its printed due date's offset). */
  dueDays?: number;
  /**
   * MUT-1868: the currency of the entry, the original or the quote this document is for (default ILS). MUT-1955: the
   * drawer's currency pill starts from it; an entry, an original or a quote locks it (`currencyLockOf`), a similar
   * document or a repeat may change it.
   */
  currency?: string;
  /** MUT-1868: a credit note: the number of the tax invoice whose rate it keeps. */
  originalNumber?: string;
  /**
   * MUT-1975 (ADR-627): convert this quote. The client and the currency are the quote's (locked); the type is one of the
   * rules' `quoteTargets`; the lines start from `convert-start` for the share chosen, and stay editable.
   */
  quote?: QuoteSource;
  /** MUT-2545 (ADR-764): the quote this one is the next round of (sent as `replacesQuoteId`): its customer and currency stay. */
  replaces?: { id: string; displayNumber?: string; round: number };
  /** MUT-2545: the unsent quote this form was saved as; sending it deletes it. */
  draft?: { id: string; version: number };
  /** MUT-2545: what a round or a draft carries over: the document's discount, its notes and its valid-until. */
  discount?: string;
  notes?: string;
  validUntil?: string;
  /** MUT-1975: a quote's valid-until as days after its date (a similar quote keeps the original's). */
  validDays?: number;
  /** MUT-2141: the place that started it (`issue_document_started.from`). Absent where no start event is counted. */
  from?: IssueFrom;
  /** MUT-2141: a type preset by a next step says so (`type_source: next_step`); any other preset is `preset`. */
  typeSource?: 'next_step';
  /** MUT-2171: a similar delivery note starts from this note's lines (quantities, units, prices) and address; they count as the person's. */
  note?: { lines: NoteLine[]; pricesShown: boolean };
  /** MUT-2829: what the question about recorded money carries into the form it fills: the date, and that it was answered. */
  documentDate?: string;
  moneyAsked?: boolean;
  /** MUT-2829: the VAT treatment chosen for the client, carried with it. */
  vatTreatment?: Treatment;
}

/** MUT-1967: the drawer's second view: what opened it, the client it updates (null creates one), and the new client's start. */
interface ClientView {
  openedFrom: 'new' | 'fix' | 'allocation_line';
  customer: Customer | null;
  initial: CustomerFormValues | null;
  prefill: 'name' | 'number' | 'none';
}

export interface Line {
  description: string;
  kind: 'GOODS' | 'SERVICE';
  quantity: string;
  unitPrice: string;
  discount: string;
  /** undefined = the document's switch. */
  pricesIncludeVat?: boolean;
  vatExempt?: boolean;
  /** MUT-2420: this line's own tax rate as typed, where the business sets its tax; undefined = the business's. Ignored where the country sets the rate. */
  taxRate?: string;
}

const EMPTY_NOTE_LINE: NoteLine = { description: '', quantity: '', unit: '', unitPrice: '' };
const EMPTY_LINE: Line = { description: '', kind: 'SERVICE', quantity: '1', unitPrice: '', discount: '' };
const QUANTITY = /^\d{1,9}(\.\d{1,3})?$/;
const positiveQuantity = (q: string) => QUANTITY.test(q.trim()) && /[1-9]/.test(q);
const DESCRIPTION_MAX = 300;
/** A price or discount as the API takes it, in the document currency's decimals (MUT-1955, MUT-2821); null when it isn't one. */
const money = (v: string, currency: string) => {
  const text = v.trim();
  if (!validPrice(text, currency)) return null;
  const [whole, fraction = ''] = text.split('.');
  return `${whole}.${fraction.padEnd(priceDecimalsOf(currency), '0')}`;
};

/** MUT-2539: the types that bill a delivery note (the server's NOTE_INVOICE_TYPES). */
const BILLS_A_NOTE: readonly IssuedDocType[] = ['TAX_INVOICE', 'PAYMENT_REQUEST', 'TAX_INVOICE_RECEIPT'];

/** A document type's own word for the button and the heading. */
const TYPES: IssuedDocType[] = ['TAX_INVOICE', 'PAYMENT_REQUEST', 'TAX_INVOICE_RECEIPT', 'RECEIPT', 'CREDIT_NOTE'];

/** MUT-2829: what is asked before issuing, the document as it was pressed (and how), and its total. */
interface Asking {
  key: string;
  sent: IssueDocumentRequest;
  gross: string;
  asked: MoneyAsked;
  via: IssuedVia;
}
type IssuedVia = 'continue' | undefined;
/** What went out with no answer yet, and the button it came from (`NONE`, an invoice or a payment). */
interface Unanswered {
  from: string;
  again: () => Promise<void> | void;
}
/** The question takes the place of what was just pressed: a second click of a double click is not its answer. */
const SETTLE_MS = 500;
/** The drawer's own button: none of what was asked about. */
const NONE = 'none';
/** No answer, the server's own failure (not the Tax Authority's: then the server says nothing was issued), or the first attempt still being worked on: it may have landed, so the same press goes again under the same key. */
const mayHaveLanded = (error: unknown) => !(error instanceof ApiError) || error.status === 0 || (error.status >= 500 && error.code !== 'TAX_AUTHORITY_UNAVAILABLE') || error.code === 'OPERATION_IN_PROGRESS';
/** Refused before the request was looked at: this says nothing about an earlier attempt. */
const saysNothing = (error: unknown) => error instanceof ApiError && [401, 403, 429].includes(error.status);

export function IssueDocumentDrawer(props: { profile: HostedProfile; start?: IssueStart; onClose: () => void; onIssued: (doc: IssuedDocument) => void }) {
  const { t } = useLanguage();
  const setup = useIssuingSetup(props.profile.id);
  const issuer = useIssuer(props.profile.id);
  // MUT-1975: a conversion's first type is the rules' first quote target, so it waits for the rules too.
  const rules = useIssuingRules(props.profile.id);
  // MUT-2829: "Same payment" for another amount fills the form from that payment, for the person to read and issue.
  const [again, setAgain] = useState<IssueStart | null>(null);
  // MUT-2420: outside a country layer the rules also say the currency and the types.
  const waitsForRules = (!!props.start?.quote || !offers(props.profile, 'STATUTORY_VAT')) && rules.data === undefined && !rules.error;
  // Review fix: the form starts from the issuer (dealer type, VAT pricing, language), so it waits for it.
  if (!setup.data || issuer.data === undefined || waitsForRules) {
    return (
      <Drawer title={t('hosted.issue.title')} onClose={props.onClose} closeLabel={t('common.close')}>
        <Skeleton />
      </Drawer>
    );
  }
  return <IssueForm key={again ? 'again' : 'first'} {...props} {...(again ? { start: again } : {})} onStartAgain={setAgain} />;
}

function IssueForm({ profile, start = {}, onClose, onIssued, onStartAgain }: { profile: HostedProfile; start?: IssueStart; onClose: () => void; onIssued: (doc: IssuedDocument) => void; onStartAgain: (start: IssueStart) => void }) {
  const { t, language } = useLanguage();
  const mattersOn = useMattersOn();
  const toast = useToast();
  const formId = useId();
  const writable = useWritableFor(profile);
  const queryClient = useQueryClient();
  const setup = useIssuingSetup(profile.id);
  const issuer = useIssuer(profile.id);
  const issue = useIssueDocument(profile.id);
  const attempt = useAttemptKey();
  const before = useSentIssues(profile.id);
  const quotesPlace = useQuotesPlace(profile);
  const saveDraft = useSaveQuoteDraft(profile.id);
  const deleteDraft = useDeleteQuoteDraft(profile.id);
  const today = todayInZone(profile.timezone);
  const exempt = issuer.data?.dealerType === 'EXEMPT';
  const me = useMeOrNull();
  const priceList = priceListOn(me?.user.features);
  // MUT-1868 (ADR-544): the pack's rules say whether foreign currencies are on.
  const rules = useIssuingRules(profile.id);
  const foreignOn = foreignCurrenciesOf(rules.data).length > 0;
  // MUT-2420 (ADR-785): the business sets its own tax, a rate per line at most; no country's treatments, equivalents or types.
  const ownRules = taxSetByBusiness(rules.data);
  const baseCurrency = baseCurrencyOf(rules.data);
  // MUT-1975 (ADR-627): converting a quote: its targets come from the rules for this business type, never a list of ours.
  const quote = start.quote ?? null;
  const targets = quote ? quoteTargetsOf(rules.data, issuer.data?.dealerType) : [];

  const [customerId, setCustomerId] = useState(start.customerId ?? '');
  // MUT-1956: Skip (a private sale) pressed on the customer step; it counts only while the type allows it and no client is chosen.
  const [skipPressed, setSkipped] = useState(start.skipCustomer === true);
  // MUT-727 (ux F3): on a Malafat firm a free-standing document needs a client and a matter; the matter fills the client, and a client change clears a matter of another client.
  const managed = isManagedInMalafat(setup.data);
  const needsMatter = managed && !start.fromEntry && !start.originalId && !start.appliesToDocumentId;
  const [matterId, setMatterId] = useState('');
  const matters = useProjectDirectory(profile.id);
  const clientMatters = useProjectDirectory(profile.id, customerId || undefined);
  const pickMatter = (id: string) => {
    setMatterId(id);
    const owner = id ? matters.data?.get(id)?.customerId : null;
    if (owner) setCustomerId(owner);
  };
  const pickClient = (id: string) => {
    buyerHow.current = 'chosen';
    setCustomerId(id);
    if (matterId && matters.data?.get(matterId)?.customerId !== id) setMatterId('');
  };
  useMalafatReturn(profile.id, managed);
  // Linked to an entry (I1-a): an Owed takes a tax invoice, a Received an invoice-receipt or a receipt (review fix).
  // MUT-662: an Owed may also take a payment request (an exempt dealer's only document for one).
  // MUT-2829: a receipt that pays an invoice stays one: an invoice-receipt would count the sale a second time.
  const paysInvoice = start.docType === 'RECEIPT' && start.appliesToDocumentId !== undefined;
  const entryTypes: IssuedDocType[] | null = paysInvoice ? ['RECEIPT'] : start.fromEntry && ownRules ? [...(ownEntryTypes(rules.data)?.[start.fromEntry.kind === 'owed' ? 'owed' : 'received'] ?? [])] : start.fromEntry ? (start.fromEntry.kind === 'owed' ? (exempt ? ['PAYMENT_REQUEST'] : ['TAX_INVOICE', 'PAYMENT_REQUEST']) : start.fromEntry.kind === 'bundle' ? ['RECEIPT'] : exempt ? ['RECEIPT'] : ['TAX_INVOICE_RECEIPT', 'RECEIPT']) : null;
  // MUT-1975: Quote is one more type while /v1/me names quotes and this business type issues them; a conversion offers its targets only.
  const quoteType: IssuedDocType[] = quotesOn(me?.user.features) && quoteIssuable(rules.data, issuer.data?.dealerType) && !start.originalId && !start.appliesToDocumentId ? ['QUOTE'] : [];
  // MUT-2141: with issue first on, the types are the business type's own (the rules' `issues`), not a list of ours; a credit note only from a document.
  const issueFirst = issueFirstOn(me?.user.features) && !quote;
  const ruleTypes = issueFirst || ownRules ? issuableTypesOf(rules.data, issuer.data?.dealerType).filter((type) => type !== 'CREDIT_NOTE' || start.originalId) : [];
  // MUT-2545: a round and a draft stay quotes.
  const quoteOnly = start.replaces !== undefined || start.draft !== undefined;
  const allowedTypes = quote ? targets : quoteOnly ? (['QUOTE'] as IssuedDocType[]) : (entryTypes ?? (ruleTypes.length > 0 ? ruleTypes : [...(exempt ? (['RECEIPT', 'PAYMENT_REQUEST'] as IssuedDocType[]) : TYPES.filter((type) => type !== 'CREDIT_NOTE' || start.originalId)), ...quoteType]));
  // MUT-2171 (pick C): a type behind More types is not a chip until the person opens it (or it is the type in use); HIDDEN never comes (the rules' `issues` leave it out).
  const offered = splitByOffer(allowedTypes, rules.data);
  const [moreOpened, setMoreOpened] = useState(false);
  // MUT-2141 (D-1): the suggestion is asked again on each client change until the person taps a type; a preset type is never asked.
  const [chosenType, setChosenType] = useState<IssuedDocType | null>(null);
  const typeSuggestion = useTypeSuggestion(profile.id, customerId, issueFirst && !start.docType);
  const suggestedType = typeSuggestion.data && allowedTypes.includes(typeSuggestion.data.docType) ? typeSuggestion.data.docType : null;
  const baseType: IssuedDocType = quote && targets[0] ? targets[0] : exempt ? 'RECEIPT' : 'TAX_INVOICE';
  const fallbackType = issueFirst ? (defaultTypeOf(allowedTypes, defaultTypeFor(rules.data, issuer.data?.dealerType)) ?? baseType) : baseType;
  const openedType = start.docType ?? suggestedType ?? fallbackType;
  const docType = chosenType ?? openedType;
  // MUT-1955 (pick B+C): the currency is chosen on the document; the start's (an entry's, an original's, a quote's) locks it.
  // Changing it keeps the typed numbers (Q3); the pill and the offer show only while foreign currencies are on (Q8).
  const issuing = issuingCurrenciesOf(rules.data);
  const startCurrency = start.currency ?? baseCurrency;
  const [chosenCurrency, setChosenCurrency] = useState<string | null>(null);
  const currencyLock = currencyLockOf(start, docType);
  const currency = (currencyLock || chosenCurrency === null || !issuing.includes(chosenCurrency) ? startCurrency : chosenCurrency) as Currency;
  const foreign = currency !== baseCurrency;
  const exponent = isoExponent(currency) ?? 2;
  const currencyShown = (foreignOn || ownRules) && currencyControlShown(docType, issuing);
  const [offerKept, setOfferKept] = useState<string | null>(null);
  const openedSource: TypeSource = start.docType ? (start.typeSource ?? 'preset') : suggestedType && typeSuggestion.data ? sourceOf(typeSuggestion.data) : 'default';
  const suggestedTypeProp = suggestedType && !start.docType ? typeProp(suggestedType) : 'none';
  const buyerHow = useRef<'chosen' | 'added'>('chosen');
  const startedSent = useRef(false);
  useEffect(() => {
    if (startedSent.current || !start.from || typeSuggestion.isLoading) return;
    startedSent.current = true;
    void trackPortal('issue_document_started', { from: start.from, suggested_source: start.docType || !typeSuggestion.data ? 'none' : sourceOf(typeSuggestion.data) });
  }, [start.from, start.docType, typeSuggestion.isLoading, typeSuggestion.data]);
  // MUT-2141 (D-2): the chosen chip says why it was chosen, for the three learned sources only; an icon, with the words as its name and title.
  const learned = !chosenType && !start.docType && typeSuggestion.data && suggestedType === docType && LEARNED_SOURCES.includes(sourceOf(typeSuggestion.data)) ? sourceOf(typeSuggestion.data) : null;
  const whyOption = (type: IssuedDocType) => {
    if (!learned || type !== docType) return { value: type, label: typeLabel(type) };
    const why = t(`hosted.issueFirst.source.${learned === 'preference' ? 'preference' : learned === 'last_to_client' ? 'lastToCustomer' : 'lastByBusiness'}`);
    return { value: type, label: typeLabel(type), trailing: <SuggestedGlyph size={16} />, name: t('hosted.issueFirst.suggestedName', { type: typeLabel(type), why }), tip: why };
  };
  const pickType = (type: IssuedDocType) => {
    if (type === docType) return;
    setChosenType(type);
    // MUT-1956: a type that can't go without a customer clears a Skip.
    if (!customerSkipAllowed(type, start.fromEntry?.kind === 'received')) setSkipped(false);
    if (issueFirst) void trackPortal('issue_type_changed', { suggested_type: suggestedTypeProp, to_type: typeProp(type), type_source: openedSource });
  };
  const [lines, setLines] = useState<Line[]>(start.lines ?? [{ ...EMPTY_LINE, unitPrice: start.amount ?? '' }]);
  const [openLine, setOpenLine] = useState<number | null>(null);
  // MUT-2217: the customer's own order number (open when a quote carries one) and how many lines came from the price list.
  // Integration (MUT-2217 + MUT-2219): a repeat date's start carries its schedule's order number into the same field.
  const [orderRef, setOrderRef] = useState(start.customerOrderRef ?? '');
  const [orderOpen, setOrderOpen] = useState(Boolean(start.customerOrderRef));
  // MUT-2217: until the person types, the order number is this customer's last one (the server's read, behind saved_items); a start's own (a repeat, a quote) wins.
  const [orderEdited, setOrderEdited] = useState(false);
  const lastOrderRef = useLastOrderRef(profile.id, customerId || null, priceList && takesOrderRef(docType) && !quote && !start.customerOrderRef);
  const orderSuggested = !orderEdited && !orderRef ? (lastOrderRef.data?.customerOrderRef ?? '') : '';
  const orderValue = orderRef || orderSuggested;
  const [fromList, setFromList] = useState<ReadonlySet<number>>(new Set());
  // MUT-2217: after Issue, the typed lines offered for the price list; the document is already issued, so closing finishes it.
  const [saveOffer, setSaveOffer] = useState<{ doc: IssuedDocument; candidates: SaveCandidate[] } | null>(null);
  const [vatIncluded, setVatIncluded] = useState<boolean | null>(start.pricesIncludeVat ?? null);
  const [documentDate, setDocumentDate] = useState(start.documentDate ?? today);
  // MUT-1580: the due date is suggested (this customer's last, the profile's last, the legacy terms) until the person types one.
  const [dueOverride, setDueOverride] = useState<string | null>(null);
  const [method, setMethod] = useState<'BANK' | 'CASH'>('BANK');
  const [reference, setReference] = useState('');
  const [receivedOn, setReceivedOn] = useState(today);
  const [notes, setNotes] = useState(start.notes ?? '');
  // MUT-2219 (W2 A): a repeat set while issuing; the schedule is made from the new document once it is issued.
  const [repeat, setRepeat] = useState<RepeatForm | null>(null);
  const [tried, setTried] = useState(false);
  // MUT-1975: the share converted, why the lines differ (when they do), and a quote's valid-until (+30 days until typed).
  const [shareInput, setShareInput] = useState<ShareInput>({ mode: 'FULL', percent: '', amount: '' });
  const [outcome, setOutcome] = useState<QuoteOutcome | null>(null);
  const [outcomeNote, setOutcomeNote] = useState('');
  const [validOverride, setValidOverride] = useState<string | null>(start.validUntil ?? null);
  // The lines the conversion started with (what "changed" is measured against), the start they came from, and its document discount.
  const [startLines, setStartLines] = useState<Line[] | null>(null);
  const [appliedStart, setAppliedStart] = useState<string | null>(null);
  const [docDiscount, setDocDiscount] = useState<string | null>(start.discount ?? null);
  const [quoteReloaded, setQuoteReloaded] = useState(false);
  // MUT-711: the allocation number requested by hand, when MTB3A can't request it.
  const [allocationInput, setAllocationInput] = useState('');
  // MUT-1952: «Enter a number by hand» on an allocation refusal: the manual panel shows although MTB3A could request the number.
  const [byHand, setByHand] = useState(false);
  // MUT-1952: Ask for help is a pane over the body (the form stays mounted, so the draft is kept).
  const [helpOpen, setHelpOpen] = useState(false);
  const [helpPending, setHelpPending] = useState(false);
  // MUT-643: what happened to the part of a credit note the client already paid.
  const [paidChoice, setPaidChoice] = useState<'REFUND' | 'KEEP' | null>(null);
  const [refundedOn, setRefundedOn] = useState(today);
  const [refundMethod, setRefundMethod] = useState<'BANK' | 'CASH'>('BANK');
  const [refundReference, setRefundReference] = useState('');
  const pricesIncludeVat = vatIncluded ?? issuer.data?.pricesIncludeVat ?? false;
  const language_ = (issuer.data?.defaultLanguage ?? 'he') as IssueDocumentRequest['language'];
  const takesPayment = docType === 'TAX_INVOICE_RECEIPT' || docType === 'RECEIPT';
  // MUT-662: a payment request falls due like a tax invoice.
  const hasDueDate = docType === 'TAX_INVOICE' || docType === 'PAYMENT_REQUEST';
  // MUT-1956 (ADR-558, option A; overrides MUT-660 N1): every document asks for its customer first, in this drawer's
  // client field. Skip (a private sale) only where the type allows none (the server's `customerSkipAllowed`): a receipt,
  // or an invoice-receipt from a Received; never with a Malafat matter or a quote's locked client.
  const fromReceived = start.fromEntry?.kind === 'received';
  const skipAllowed = !needsMatter && !quote && customerSkipAllowed(docType, fromReceived);
  const skipped = skipPressed && skipAllowed && customerId === '';
  // A Received recorded with no client: a document for it must name the entry's client (409 ENTRY_MISMATCH), so the chosen
  // one is written to the income first, on the person's tap (Add the client to the income); Issue waits for it.
  const entryNoCustomer = fromReceived && !start.customerId;
  const [incomeLinkedTo, setIncomeLinkedTo] = useState<string | null>(null);
  const [linking, setLinking] = useState(false);
  const [linkFailed, setLinkFailed] = useState(false);
  // MUT-2541: the invoicing setup (or the business details) open over this form; what it lacked is read again on the way back.
  const [setupOpen, setSetupOpen] = useState<SetupStop | null>(null);
  const nav = usePortalNav();
  const openSetup = (stop: SetupStop) => {
    void queryClient.invalidateQueries({ queryKey: setupKey(profile.id) });
    if (nav) setSetupOpen(stop);
  };
  const closeSetup = () => {
    void queryClient.invalidateQueries({ queryKey: setupKey(profile.id) });
    setSetupOpen(null);
  };
  const awaitingIncomeLink = entryNoCustomer && customerId !== '' && incomeLinkedTo !== customerId;
  const customerSettled = customerId !== '' || skipped;
  // MUT-2141: opened from an Issue document start with no client yet, the drawer opens on the client field (the customer step).
  const focusClient = issueFirst && !!start.from && !start.customerId;
  useEffect(() => {
    if (focusClient) document.getElementById(`${formId}-client`)?.focus();
  }, [focusClient, formId]);

  // MUT-1975: a quote stands until its valid-until; a conversion starts from the server's lines for the type and share.
  const isQuote = docType === 'QUOTE';
  // MUT-2171 (epic MUT-2133, pick C): a delivery note has its own body: address, date and exit time, lines with a unit, prices optional, no VAT.
  const isDelivery = docType === 'DELIVERY_NOTE';
  const [noteEdited, setNoteEdited] = useState<NoteLine[] | null>(start.note?.lines ?? null);
  const [notePrices, setNotePrices] = useState<boolean | null>(start.note ? start.note.pricesShown : null);
  const [addressTyped, setAddressTyped] = useState<string | null>(null);
  const [exitTime, setExitTime] = useState(() => clockIn(profile.timezone));
  const [firstNumber, setFirstNumber] = useState<string | null>(null);
  const counters = useIssuingCounters(profile.id);
  const noteCounter = counters.data?.counters.find((c) => c.docType === 'DELIVERY_NOTE') ?? null;
  // The customer's last note's lines start an untouched note (the server's prefill); the person's own edit wins for good.
  const prefill = isDelivery && noteEdited === null ? (typeSuggestion.data?.prefill ?? null) : null;
  const noteLines: NoteLine[] = noteEdited ?? (prefill ? linesFromPrefill(prefill) : [{ ...EMPTY_NOTE_LINE, quantity: '' }]);
  const pricesShown = notePrices ?? prefill?.pricesShown ?? false;
  const noteValid =
    noteLines.length > 0 && noteLines.every((l) => l.description.trim() && positiveNoteQuantity(l.quantity) && (!pricesShown || validNotePrice(l.unitPrice, currency))) && (exitTime === '' || EXIT_TIME.test(exitTime)) && (firstNumber === null || /^[1-9]\d{0,8}$/.test(firstNumber));
  const validUntil = validOverride ?? addDays(documentDate, start.validDays ?? QUOTE_VALID_DAYS);
  const validInvalid = isQuote && validUntilError(documentDate, validUntil);
  const share = quote ? shareOf(shareInput, exponent) : null;
  const convertStart = useConvertStart(profile.id, quote?.id ?? null, docType, share);
  const startKey = convertStart.data ? `${docType}|${JSON.stringify(share)}|${convertStart.dataUpdatedAt}` : null;
  if (quote && convertStart.data && startKey !== appliedStart) {
    const next = startLinesOf(convertStart.data.start);
    setAppliedStart(startKey);
    setStartLines(next);
    setLines(next);
    setOpenLine(null);
    setVatIncluded(convertStart.data.start.pricesIncludeVat);
    setOrderRef(convertStart.data.start.customerOrderRef ?? '');
    setOrderOpen(Boolean(convertStart.data.start.customerOrderRef));
    setDocDiscount(/[1-9]/.test(convertStart.data.start.discount) ? convertStart.data.start.discount : null);
  }
  const startReady = !quote || (share !== null && startKey !== null && startKey === appliedStart && !convertStart.isFetching);

  // MUT-1868 (ux E4-E6, F4): the client's country, the VAT treatment and the person's own rate.
  const home = homeCountryOf(rules.data);
  // MUT-1967: the picked client is read whatever the currency (its number shows beside it; a business without one is fixed in place).
  const customerQuery = useCustomer(profile.id, customerId, customerId !== '');
  const customer = customerQuery.data ?? null;
  const noteAddress = addressTyped ?? customer?.address ?? '';
  const vatBearing = rules.data?.rules?.documentTypes.find((d) => d.type === docType)?.vatBearing ?? false;
  // MUT-2420: the tax a line may change: the business's own, or a credit note's from its invoice (which may have several).
  const ownTax = ownRules ? (issuer.data?.tax ?? null) : null;
  const ratesOnLines = ownRules && vatBearing && (ownTax !== null || docType === 'CREDIT_NOTE');
  const rateShownOf = (l: Line) => lineRateText(l) ?? (ownTax ? rateText(ownTax.rateBasisPoints) : '0');
  const taxLabel = (rate: string) => (ownTax ? t('hosted.ownTax.at', { name: isolate(ownTax.name), rate }) : t('hosted.issue.vat', { rate }));
  const treatable = foreignOn && vatBearing && !exempt && docType !== 'CREDIT_NOTE';
  const abroadCountry = customer?.country && customer.country !== home ? customer.country : null;
  // A foreign-currency document meets a client with no country: asked once, the totals wait for the answer.
  const asksCountry = treatable && foreign && !!customer && customer.country === null;
  const showTreatment = treatable && offersExport(rules.data) && abroadCountry !== null;
  const [treatmentOf, setTreatmentOf] = useState<{ customerId: string; value: Treatment } | null>(start.vatTreatment ? { customerId: start.customerId ?? '', value: start.vatTreatment } : null);
  const treatment: Treatment | null = showTreatment && treatmentOf?.customerId === customerId ? treatmentOf.value : null;
  const [committedRate, setCommittedRate] = useState<string | null>(null);
  const [rateDraft, setRateDraft] = useState<string | null>(null);
  const [rateOpen, setRateOpen] = useState(false);
  // MUT-1955: a quote carries no shekel figures (the server reads no rate for it), so it takes no rate either.
  const ratesApply = foreign && !isQuote && !ownRules;
  const ownRate = ratesApply && docType !== 'CREDIT_NOTE' ? (rateDraft ?? committedRate) : null;
  // MUT-1955 (Q3, plan §2.3): a change keeps the typed numbers, never converts; the rate and the treatment belonged to the other currency.
  const changeCurrency = (next: string, via: 'menu' | 'offer') => {
    if (next === currency || currencyLock) return;
    void trackPortal('document_currency_changed', { from_kind: currencyKind(currency, baseCurrency), to_kind: currencyKind(next, baseCurrency), via, doc_type: docType.toLowerCase() });
    setChosenCurrency(next);
    setCommittedRate(null);
    setRateDraft(null);
    setRateOpen(false);
    setTreatmentOf(null);
  };
  const lockedShown = () => {
    if (currencyLock) void trackPortal('document_currency_locked_shown', { source: currencyLock, doc_type: docType.toLowerCase() });
  };
  // Option C: the client's last document's currency, offered once per client until the person chooses or keeps the current one.
  const offer = currencyShown && customer?.id === customerId && offerKept !== customerId ? offeredCurrency({ lastCurrency: customer.lastCurrency, current: currency, issuing, locked: currencyLock !== null, chosen: chosenCurrency !== null }) : null;

  const suggestion = useDueSuggestion(profile.id, customerId || null, hasDueDate);
  const suggestedDays = start.dueDays ?? suggestion.data?.days ?? null;
  const suggestedDue = hasDueDate && suggestedDays !== null ? addDays(documentDate, suggestedDays) : '';
  const dueDate = dueOverride ?? suggestedDue;
  const asLast = dueOverride === null && start.dueDays === undefined && suggestion.data?.source === 'CUSTOMER' && suggestedDue !== '';

  // MUT-1580 (ADR-488): the transfer line, while the business's details are on. `choice` null = untouched (the start's, else the printed account).
  const detailsOn = businessDetailsOn(me);
  const accountsQuery = usePaymentAccounts(profile.id, detailsOn);
  const accounts = transferAccountsOf(accountsQuery.data);
  const printedAccount = accounts.find(isPrinted) ?? null;
  const owner = profile.role === 'OWNER' || (profile.role === null && profile.owned === true);
  const lineShown = detailsOn && !!accountsQuery.data && transferLineAsked(profile, docType) && (printedAccount !== null || accounts.length > 0 || owner);
  const [choice, setChoice] = useState<TransferChoice | null>(null);
  const transferChoice: TransferChoice = choice ?? startChoiceOf(start.transfer, accounts, printedAccount, profile);
  const transferBlocked = lineShown && !formReady(transferChoice, accounts);
  const transferRequest = lineShown ? transferRequestOf(transferChoice, printedAccount, accounts) : undefined;
  const [transferWriteFailed, setTransferWriteFailed] = useState(false);
  const createAccount = useCreatePaymentAccount(profile.id);
  const updateAccount = useUpdatePaymentAccount(profile.id);
  const answerProfile = useUpdateProfile(profile.id);

  const moneyIn = (v: string) => money(v, currency);
  const discountInvalid = (l: Line) => !!l.discount.trim() && moneyIn(l.discount) === null;
  const rateInvalid = (l: Line) => ratesOnLines && basisPointsOf(rateShownOf(l)) === null;
  const taxOfLine = (l: Line) => lineTaxOf(l, ownRules, ratesOnLines);
  const linesValid = isDelivery ? noteValid : lines.length > 0 && lines.every((l) => !rateInvalid(l) && l.description.trim() && positiveQuantity(l.quantity) && moneyIn(l.unitPrice) !== null && !discountInvalid(l));
  const body: IssueDocumentRequest | null =
    linesValid && customerSettled && !asksCountry && startReady && !validInvalid
      ? {
          docType,
          documentDate,
          currency,
          ...(treatment ? { vatTreatment: treatment } : {}),
          ...(ownRate ? { fxRateOverride: { rate: ownRate } } : {}),
          language: language_,
          // MUT-1956: until the chosen client is on the income, the preview asks without it (Issue waits for the tap).
          ...(customerId && !awaitingIncomeLink ? { customerId } : {}),
          ...(skipped ? { skipCustomer: true } : {}),
          ...(needsMatter && matterId ? { projectId: matterId } : {}),
          ...(hasDueDate && dueDate ? { dueDate } : {}),
          ...(transferRequest !== undefined ? { transfer: transferRequest } : {}),
          ...(start.originalId && docType === 'CREDIT_NOTE' ? { originalId: start.originalId } : {}),
          ...(start.appliesToDocumentId && (takesPayment || docType === 'TAX_INVOICE') ? { appliesToDocumentId: start.appliesToDocumentId } : {}),
          // A Received this document takes over already says how the money came in.
          ...(takesPayment && start.fromEntry?.kind !== 'received' && start.fromEntry?.kind !== 'bundle' ? { payment: { method, reference: reference.trim() || null, receivedOn } } : {}),
          ...(start.fromEntry ? { fromEntry: start.fromEntry } : {}),
          ...(isQuote ? { validUntil } : {}),
          ...(start.fromRepeat ? { fromRepeat: start.fromRepeat } : {}),
          ...(start.fromDeliveryNote && BILLS_A_NOTE.includes(docType) ? { fromDeliveryNote: start.fromDeliveryNote } : {}),
          // The field shows with the price list (saved_items); without it, a start's own order number (a repeat, a quote) still goes through.
          ...(takesOrderRef(docType) && (priceList ? orderValue.trim() : start.customerOrderRef) ? { customerOrderRef: priceList ? orderValue.trim() : start.customerOrderRef } : {}),
          // The outcome and its note join at Issue (submit), so typing the note never asks for a new preview.
          ...(quote && share ? { fromQuote: { id: quote.id, share } } : {}),
          ...(docDiscount ? { discount: docDiscount } : {}),
          ...(isQuote && start.replaces ? { replacesQuoteId: start.replaces.id } : {}),
          ...(isQuote && start.draft ? { quoteDraftId: start.draft.id } : {}),
          pricesIncludeVat,
          ...(notes.trim() ? { notes: notes.trim() } : {}),
          ...(isDelivery && exitTime ? { exitTime } : {}),
          lines: isDelivery
            ? noteLines.map((l) => ({
                description: l.description.trim(),
                kind: 'GOODS' as const,
                quantity: l.quantity.trim(),
                ...(l.unit.trim() ? { unit: l.unit.trim() } : {}),
                ...(pricesShown ? { unitPrice: moneyIn(l.unitPrice)! } : {}),
              }))
            : lines.map((l) => ({
                description: l.description.trim(),
                kind: l.kind,
                quantity: l.quantity.trim(),
                unitPrice: moneyIn(l.unitPrice)!,
                ...(l.discount.trim() ? { discount: moneyIn(l.discount)! } : {}),
                ...(l.pricesIncludeVat !== undefined ? { pricesIncludeVat: l.pricesIncludeVat } : {}),
                ...taxOfLine(l),
              })),
        }
      : null;

  // The totals ask the server again a moment after typing stops.
  const [asked, setAsked] = useState<IssueDocumentRequest | null>(null);
  const serialized = JSON.stringify(body);
  useEffect(() => {
    const timer = window.setTimeout(() => setAsked(body), 350);
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the serialized body is the dependency
  }, [serialized]);
  const preview = useDocumentPreview(profile.id, asked);
  // MUT-2420: one row per rate on the lines; none while the business charges no tax. Null: the country's one VAT row.
  const taxTotals = ownRules ? (ratesOnLines ? taxTotalsOf(preview.data?.lines ?? []) : []) : null;
  // MUT-2420 (wireframe 3A): before the first document, what issuing settles for good.
  const ownAddress = useBillingDetails(profile.id, ownRules && profile.owned === true).data;
  const countryStays = ownAddress && !ownAddress.countryLocked && ownAddress.country && !isQuote ? countryName(ownAddress.country, language) : null;
  // MUT-1868: the official rate, kept as the reference while the person types their own (the preview then answers ISSUER).
  const fx = preview.data?.fx ?? null;
  const referenceNow: RateReference | null = fx ? (fx.source === 'BOI' ? { rate: fx.rate, rateDate: fx.rateDate } : fx.proposed ? { rate: fx.proposed.rate, rateDate: fx.proposed.rateDate } : null) : null;
  const [remembered, setRemembered] = useState<RateReference | null>(null);
  if (referenceNow && (remembered?.rate !== referenceNow.rate || remembered.rateDate !== referenceNow.rateDate)) setRemembered(referenceNow);
  const officialRef = referenceNow ?? remembered;
  // The standard rate the preview last showed, for the treatment menu's second item.
  const [standardRate, setStandardRate] = useState<string | null>(null);
  if (preview.data && preview.data.vatTreatment === 'STANDARD' && preview.data.vatRateBasisPoints > 0 && standardRate !== String(preview.data.vatRateBasisPoints / 100)) setStandardRate(String(preview.data.vatRateBasisPoints / 100));
  const shownTreatment: Treatment = treatment ?? preview.data?.vatTreatment ?? 'ZERO_RATED_EXPORT';
  const fxUnavailable = [preview.error, issue.error].some((e) => e instanceof ApiError && apiErrorReason(e) === 'FX_RATE_UNAVAILABLE');
  const awaitingRate = ratesApply && !fx;
  const [drafting, setDrafting] = useState(false);
  // MUT-643 (ADR-276): the preview says how much of this credit note the client already paid; that part needs a choice.
  const paidPart = docType === 'CREDIT_NOTE' ? (preview.data?.creditNote?.paid ?? null) : null;
  const hasPaidPart = paidPart !== null && /[1-9]/.test(paidPart) && !paidPart.startsWith('-');
  const awaitingPaidChoice = hasPaidPart && paidChoice === null;
  const withPaidPart = (b: IssueDocumentRequest): IssueDocumentRequest =>
    hasPaidPart && paidChoice
      ? { ...b, paidPart: paidChoice === 'KEEP' ? { mode: 'KEEP' } : { mode: 'REFUND', refundedOn: refundedOn < documentDate ? documentDate : refundedOn, method: refundMethod, reference: refundReference.trim() || null } }
      : b;

  const setLine = (index: number, patch: Partial<Line>) => setLines(lines.map((l, i) => (i === index ? { ...l, ...patch } : l)));
  // Review fix: a refusal of an earlier attempt goes once the draft changes.
  const [issuedFor, setIssuedFor] = useState(serialized);
  // MUT-2829: while an answer is missing the form is locked, and any press sends that same request again: a changed one could be a second document.
  const [unanswered, setUnanswered] = useState<Unanswered | null>(null);
  /** The same, for a resend made from an earlier render. */
  const missing = useRef(false);
  const locked = issue.isPending || issue.isSuccess || unanswered !== null;
  if (issue.error && !unanswered && issuedFor !== serialized) {
    setIssuedFor(serialized);
    issue.reset();
  }
  // MUT-1975: the convert start's refusals (fully converted, cancelled, the share) count as the draft's own.
  const refusal = issue.error ?? preview.error ?? (quote ? convertStart.error : null);
  const previewQuote = quote ? (preview.data?.fromQuote ?? null) : null;
  // A share, valid-until or outcome refusal marks its field; QUOTE_CHANGED has reloaded the lines and says so above them.
  const fieldCode = refusal instanceof ApiError && [...FIELD_CODES, 'QUOTE_CHANGED'].includes(issueRefusalCodeOf(refusal) as never) ? issueRefusalCodeOf(refusal) : null;
  const outcomeAsked = quote !== null && (previewQuote?.amended === true || fieldCode === 'CONVERT_OUTCOME_REQUIRED');
  const withOutcome = (b: IssueDocumentRequest): IssueDocumentRequest =>
    b.fromQuote && outcomeAsked && outcome ? { ...b, fromQuote: { ...b.fromQuote, outcome, ...(outcomeNote.trim() ? { note: outcomeNote.trim() } : {}) } } : b;
  // MUT-731 (wireframe 2): Starter's 3 documents a month. Known before the person types (the month's usage), so the
  // drawer opens with the notice in the banner slot, its fields dimmed, and Upgrade to Solo in Issue's place; the
  // server's PLAN_LIMIT shows the same notice if it races. A receipt paying an issued document is never refused.
  const starter = useStarterUsage();
  const knownLimit = starter.usage && documentRefusedNow(starter.usage, docType, start.appliesToDocumentId) && starter.billing ? limitFromUsage(starter.usage, 'documents', starter.billing) : null;
  // MUT-733: a paid plan's meters; at the cap with the gift unused, the gift shows before the person types, and the
  // server's first refusal carries it too. Continue records it and sends the held invoice again.
  const paid = usePlanUsage();
  const paidUsage = paid.usage && paid.usage.plan !== 'starter' ? paid.usage : null;
  // MUT-1975 (D-B3): a quote is never capped, so it never meets the gift either.
  const knownGift = (start.appliesToDocumentId && docType === 'RECEIPT') || isQuote ? null : giftBeforeTyping(paidUsage, 'documents');
  const planLimit = planLimitOf(issue.error) ?? knownLimit ?? knownGift;
  const acceptGift = useAcceptGift(profile.id);
  /** What was sent last, and the form it was sent from: it goes again only while the form still says that. */
  const held = useRef<{ body: IssueDocumentRequest; form: string } | null>(null);
  const formSays = body ? `${JSON.stringify(withOutcome(withPaidPart(body)))}|${allocationDigits(allocationInput) ?? ''}` : '';
  // MUT-710 (D10): the two-step refusal is the prompt at the top, never the general failure.
  // MUT-727: a Malafat firm's missing items show in the banner (the setup is re-read), not as a refusal line.
  const incompleteOnMalafat = managed && refusal instanceof ApiError && apiErrorReason(refusal) === 'ISSUING_SETUP_INCOMPLETE';

  // MUT-711 (ADR-273): the preview says the invoice needs an allocation number MTB3A can't request. Issue waits for a
  // well-formed number, sent with the invoice number it was requested for (a preview, never a reservation).
  const allocation = preview.data?.allocation ?? null;
  const manual = allocation && (allocation.mode === 'MANUAL' || byHand) ? allocation : null;
  const allocationNumber = manual ? allocationDigits(allocationInput) : null;
  const awaitingAllocation = !!manual && allocationNumber === null;
  const allocationInvalid = !!manual && allocationNumber === null && (allocationInput.trim() !== '' || tried);
  // MUT-1642: whether pilot testers get stuck at the manual allocation step. Shown and left without issuing = abandoned.
  const allocationStep = useRef({ shown: false, openedLink: false, issued: false, docType: docType as string });
  useEffect(() => {
    if (!manual) return;
    allocationStep.current.shown = true;
    allocationStep.current.docType = docType;
  }, [manual, docType]);
  useEffect(() => {
    const step = allocationStep.current;
    return () => {
      if (step.shown && !step.issued) void trackPortal('allocation_step_abandoned', { doc_type: step.docType.toLowerCase(), opened_link: step.openedLink });
    };
  }, []);

  /**
   * «Print it on future invoices» / «Save for next invoices»: the account is written first (the mark moves, the old
   * printed account keeps its last 4), then the invoice issues with it. A failure keeps the form open; nothing issues.
   */
  const saveTransferAccount = async (): Promise<string | null> => {
    const wasPrinted = printedAccount !== null;
    let saved;
    if (transferChoice.kind === 'other') {
      const account = accounts.find((a) => a.id === transferChoice.accountId);
      if (!account) return null;
      saved = await updateAccount.mutateAsync({ accountId: account.id, version: account.version, body: { ...transferFields(transferChoice.form), onDocuments: true } });
    } else if (transferChoice.kind === 'added') {
      saved = await createAccount.mutateAsync({ body: { kind: 'BANK', ...transferFields(transferChoice.form), onDocuments: true }, idempotencyKey: attempt.keyFor({ account: transferChoice.form.account, bank: transferChoice.form.bank }) });
      void trackPortal('payment_account_added', { kind: 'bank', source: 'inline' });
      if (answerOf(profile) !== true) {
        void answerProfile.mutateAsync({ body: { customersPayByTransfer: true }, version: profile.version }).then(
          () => void trackPortal('business_details_answered', { pays_by_transfer: 'yes', source: 'issue' }),
          () => undefined,
        );
      }
    } else return null;
    if (wasPrinted) void trackPortal('payment_account_print_mark_moved', { from: 'issue' });
    return saved.id;
  };

  // MUT-1856 (ADR-541, wireframe A): a business profile whose tax details are incomplete fills them in the card at the top; Issue writes them, then issues.
  const taxRole = taxDetailsRoleOf(profile, me?.user.id ?? null);
  const taxCardOn = !managed && !!setup.data && !setup.data.canIssue && onlyTaxIdentityMissing(setup.data) && taxRole !== null;
  const taxFixer = taxCardOn && taxRole !== 'bookkeeper';
  const taxCard = useTaxDetailsCard(profile, setup.data!, taxFixer);
  const cardShown = useRef(false);
  useEffect(() => {
    if (!taxCardOn || cardShown.current || !taxRole) return;
    cardShown.current = true;
    void trackPortal('tax_details_required_shown', { role: taxRole, missing_count: setup.data?.taxIdentityFields?.length ?? 0, malafat: false });
  }, [taxCardOn, taxRole, setup.data?.taxIdentityFields?.length]);

  // MUT-1967 (MUT-1951 option C, replaces MUT-1855's portal part): the drawer's second view, the full Add client form.
  // It opens from the picker's Add «…» (new), for a business client missing its number on a tax document (fix), and from
  // the no-allocation line's Add number. The draft stays in this component, hidden under it (PATTERNS: one <Drawer>).
  const [clientView, setClientView] = useState<ClientView | null>(null);
  const [clientSaving, setClientSaving] = useState(false);
  const clientFormId = `${formId}-client-form`;
  const canAdd = canAddClient(profile, writable) && !managed;
  const taxDetailsRequired = me?.user.features.includes('tax_details_required') === true;
  const taxDocument = docType === 'TAX_INVOICE' || docType === 'TAX_INVOICE_RECEIPT' || docType === 'CREDIT_NOTE';
  const openClientView = (view: ClientView) => {
    setClientView(view);
    void trackPortal('issue_client_form_opened', { opened_from: view.openedFrom, prefill: view.prefill });
  };
  const openNewClient = (typed: string) => {
    const initial = issueClientInitial(typed, docType);
    openClientView({ openedFrom: 'new', customer: null, initial, prefill: initial.taxId ? 'number' : initial.name ? 'name' : 'none' });
  };
  const openFix = (target: Customer, openedFrom: 'fix' | 'allocation_line') => {
    openClientView({ openedFrom, customer: target, initial: null, prefill: 'none' });
    if (openedFrom === 'fix') void trackPortal('customer_tax_id_required_shown', { place: 'issue_panel', reason: 'tax_document' });
  };
  const closeClientView = () => {
    if (clientView) void trackPortal('issue_client_form_closed', { opened_from: clientView.openedFrom, had_input: clientView.initial !== null && (clientView.initial.name !== '' || clientView.initial.taxId !== '') });
    setClientView(null);
  };
  const clientSaved = (saved: Customer) => {
    setClientView(null);
    setSkipped(false);
    if (needsMatter) pickClient(saved.id);
    else {
      buyerHow.current = 'added';
      setCustomerId(saved.id);
    }
    queryClient.setQueryData(profileKey(profile.id, 'customer', saved.id), saved);
    // The preview's body names only the client, so a number just added would keep the cached allocationSkipped line.
    void queryClient.invalidateQueries({ queryKey: issuedKey(profile.id, 'preview') });
    // While it is issuing, a reset would lose its answer.
    if (!locked) issue.reset();
  };
  // MUT-1855's rule (MUT-1853 A, D1): picking a business client at home with no number for a tax document opens the fix, once per client.
  const fixMissing = customer !== null && customer.id === customerId && taxDetailsRequired && !freeTaxNumber(rules.data) && taxDocument && customer.kind === 'BUSINESS' && !customer.taxId && !(customer.country && customer.country !== home);
  const fixedFor = useRef<string | null>(null);
  useEffect(() => {
    if (!fixMissing || !customer || fixedFor.current === customer.id || start.fromEntry) return;
    fixedFor.current = customer.id;
    openFix(customer, 'fix');
    // eslint-disable-next-line react-hooks/exhaustive-deps -- opens once per picked client
  }, [fixMissing, customer?.id]);
  // MUT-1966 (ADR-555): the preview says no allocation number will be requested; one line under the client, never a block.
  const allocationSkipped = preview.data?.allocationSkipped ?? null;
  const skippedShown = useRef<string | null>(null);
  useEffect(() => {
    if (!allocationSkipped || skippedShown.current === allocationSkipped.reason) return;
    skippedShown.current = allocationSkipped.reason;
    void trackPortal('allocation_skipped_shown', {
      doc_type: docType.toLowerCase(),
      reason: allocationSkipped.reason === 'NO_CUSTOMER' ? 'no_customer' : 'customer_no_number',
      kind: customer ? (customer.kind === 'BUSINESS' ? 'business' : 'person') : 'none',
      can_fix: canAdd && customer !== null,
    });
  }, [allocationSkipped, docType, customer, canAdd]);

  // MUT-1956 (contract 2.212.0): the customer step, counted once per draft: shown, done (at Issue) or closed unanswered.
  const stepPlace = start.from === 'to_issue' ? 'to_issue' : 'issue_drawer';
  const stepShown = useRef(false);
  const stepDone = useRef(false);
  const stepTyped = useRef(false);
  useEffect(() => {
    if (stepShown.current || start.customerId || quote || !writable) return;
    stepShown.current = true;
    const stepDocType = customerStepDocType(docType);
    void trackPortal('customer_step_shown', { place: stepPlace, entry: fromReceived ? 'received' : 'none', can_skip: skipAllowed, ...(stepDocType ? { doc_type: stepDocType } : {}) });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once per draft, as it first showed
  }, []);
  const close = () => {
    if (stepShown.current && !stepDone.current && customerId === '' && !skipped) void trackPortal('customer_step_closed', { place: stepPlace, had_input: stepTyped.current });
    onClose();
  };
  const skipCustomer = () => {
    setSkipped(true);
    void queryClient.invalidateQueries({ queryKey: issuedKey(profile.id, 'preview') });
  };
  const chooseClient = (id: string) => {
    setSkipped(false);
    setLinkFailed(false);
    if (needsMatter) pickClient(id);
    else {
      buyerHow.current = 'chosen';
      setCustomerId(id);
    }
  };
  // MUT-1956 (S1): the tap writes the chosen client to the Received (If-Match on the version read now); Issue then follows.
  const addToIncome = async () => {
    if (!start.fromEntry || start.fromEntry.kind !== 'received' || !customerId || linking) return;
    const paymentId = start.fromEntry.id;
    setLinking(true);
    setLinkFailed(false);
    try {
      const payment = await api.payment(profile.id, paymentId);
      await api.linkPaymentClient(profile.id, paymentId, customerId, String(payment.version));
      setIncomeLinkedTo(customerId);
      refreshAfterDue(queryClient, profile.id);
      void queryClient.invalidateQueries({ queryKey: profileKey(profile.id, 'income') });
    } catch {
      setLinkFailed(true);
    } finally {
      setLinking(false);
    }
  };

  // MUT-2829: the question about this money, for these values; any change to them asks again.
  const [asking, setAsking] = useState<Asking | null>(null);
  const [looking, setLooking] = useState(false);
  const askKey = `${serialized}|${allocationNumber ?? ''}`;
  if (asking && asking.key !== askKey) setAsking(null);
  const question = asking?.key === askKey ? asking : null;
  const [settled, setSettled] = useState<Asking | null>(null);
  useEffect(() => {
    const timer = window.setTimeout(() => setSettled(asking), SETTLE_MS);
    return () => window.clearTimeout(timer);
  }, [asking]);
  const settling = question !== null && settled !== question;
  // Issuing can't be undone: one press at a time, and what was asked meanwhile counts only while the form is open and says the same.
  const pressed = useRef(false);
  const sending = useRef(false);
  const shown = useRef<string | null>(null);
  useEffect(() => {
    shown.current = askKey;
  }, [askKey]);
  useEffect(
    () => () => {
      shown.current = null;
    },
    [],
  );
  const once = async (work: () => Promise<void> | void) => {
    if (pressed.current || sending.current) return;
    pressed.current = true;
    try {
      await work();
    } finally {
      pressed.current = false;
    }
  };

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!settling) void once(press);
  };
  const press = async () => {
    setTried(true);
    if (unanswered) return unanswered.again();
    if (before.unknown || before.another()) return;
    if (question) return noneOfThem(question);
    if (taxCardOn && taxRole === 'bookkeeper') return;
    if (taxFixer) {
      if (!taxCard.ready) {
        taxCard.flag();
        return;
      }
      if (!body) return;
    }
    if (!body || awaitingAllocation || awaitingPaidChoice || awaitingRate || transferBlocked || awaitingIncomeLink || (needsMatter && !matterId)) return;
    // MUT-1975: lines that differ from the conversion's start say why (Negotiated or Counter-offer) before Issue.
    if (outcomeAsked && !outcome) return;
    if (taxFixer && !(await taxCard.save())) return;
    let chosen = withOutcome(withPaidPart(body));
    const writesAccount = lineShown && ((transferChoice.kind === 'other' && transferChoice.printNext) || (transferChoice.kind === 'added' && transferChoice.saveNext));
    if (writesAccount) {
      try {
        const id = await saveTransferAccount();
        if (id) chosen = { ...chosen, transfer: { paymentAccountId: id, ...(chosen.transfer && 'iban' in chosen.transfer && chosen.transfer.iban ? { iban: true } : {}) } };
      } catch {
        setTransferWriteFailed(true);
        return;
      }
    }
    const sent: IssueDocumentRequest = manual && allocationNumber ? { ...chosen, manualAllocation: { number: allocationNumber, forNumber: manual.nextNumber } } : chosen;
    if (isDelivery && !(await settleNoteExtras())) return;
    await ask(sent);
  };

  // MUT-2171: what typed on a delivery note outside the request: the client's address (saved on the client) and a first number (the type's starting number).
  const settleNoteExtras = async (): Promise<boolean> => {
    try {
      if (customer && addressTyped !== null && addressTyped.trim() !== (customer.address ?? '')) {
        const saved = await api.updateCustomer(profile.id, customer.id, customer.version, { address: addressTyped.trim() || null });
        queryClient.setQueryData(profileKey(profile.id, 'customer', saved.id), saved);
      }
      // A document number (a count), not an amount: a validated digit string.
      // eslint-disable-next-line no-restricted-syntax
      const first = firstNumber === null ? null : Number(firstNumber);
      if (first !== null && Number.isInteger(first) && first >= 1 && noteCounter && !noteCounter.hasDocuments && first !== noteCounter.next) {
        await api.setStartingNumber(profile.id, 'DELIVERY_NOTE', first);
        await queryClient.invalidateQueries({ queryKey: profileKey(profile.id, 'issuing', 'counters') });
      }
      return true;
    } catch {
      return false;
    }
  };

  // The Repeat row: only where repeating is on, for a type that can repeat, with a customer, and not for a date a schedule asked for.
  const repeatRowShown = repeatOn(me?.user.features) && (REPEATABLE as readonly string[]).includes(docType) && customerId !== '' && !start.fromRepeat;
  // MUT-2217: the typed lines offered for the price list once the document is issued (and its repeat saved); none → done.
  const finishIssue = (doc: IssuedDocument) => {
    const offer = priceList && writable && !linked ? saveCandidates(ownRules ? lines.map((l) => ({ ...l, vatExempt: basisPointsOf(lineRateText(l) ?? '') === 0 })) : lines, fromList, pricesIncludeVat, currency) : [];
    if (offer.length > 0) setSaveOffer({ doc, candidates: offer });
    else onIssued(doc);
  };
  const afterIssue = (doc: IssuedDocument) => {
    // MUT-2829: an invoice-receipt issued as the receipt of an earlier invoice has nothing to repeat.
    const end = repeatRowShown && repeat && doc.docType === docType ? endOf(repeat) : null;
    if (!repeat || !end) return finishIssue(doc);
    api
      .createRepeatSchedule(profile.id, { fromDocumentId: doc.id, interval: repeat.interval, day: repeat.day, firstDate: repeat.firstDate, end })
      .then(() => {
        trackRepeat('document_repeat_set', { interval: repeat.interval, from: 'issue', end: end.kind });
        void queryClient.invalidateQueries({ queryKey: profileKey(profile.id, 'repeat-schedules') });
        void queryClient.invalidateQueries({ queryKey: profileKey(profile.id, 'documents-due') });
      })
      .catch(() => toast(t('hosted.repeat.notSaved')))
      .finally(() => finishIssue(doc));
  };

  /** What the answer to a send says about it: unknown (only the same can go again), or settled. */
  const answered = (error: unknown, from: string, key: string, again: () => Promise<void> | void) => {
    if (saysNothing(error) && missing.current) return;
    missing.current = mayHaveLanded(error);
    if (missing.current) return setUnanswered({ from, again });
    before.forget(key);
    setUnanswered(null);
    // Refused: what was listed may have changed, and the next press asks again.
    setAsking(null);
    // The server keeps a 4xx under its key and would only repeat it; after a 5xx the key still holds.
    if (error instanceof ApiError && error.status < 500) attempt.succeeded();
  };
  /** Nothing goes out from a form that was closed, or before it is known what became of one sent elsewhere. */
  const mustWait = () => {
    if (shown.current === null) return true;
    if (!before.another()) return false;
    setAsking(null);
    return true;
  };
  const send = (sent: IssueDocumentRequest, via?: IssuedVia, answer: string = NONE, key: string = attempt.keyFor(sent), resend = false) => {
    // While an answer is missing only that same request goes out.
    if (sending.current || (missing.current && !resend) || (!resend && mustWait())) return;
    sending.current = true;
    before.remember(key);
    held.current = { body: sent, form: formSays };
    setIssuedFor(serialized);
    setQuoteReloaded(false);
    issue.mutate(
      { body: sent, key },
      {
        // `sending` stays on: the document is out, and the form only waits for its repeat to be saved.
        onSuccess: (doc) => {
          attempt.succeeded();
          before.forget(key);
          missing.current = false;
          setUnanswered(null);
          setAsking(null);
          void trackPortal('document_issued', {
            doc_type: doc.docType.toLowerCase(),
            // MUT-2141 (contract 2.181.0): how the type and the customer were set; never the customer.
            ...(issueFirst ? { type_source: chosenType && chosenType !== openedType ? 'chosen' : openedSource, type_kept: !chosenType || chosenType === openedType, suggested_type: suggestedTypeProp } : {}),
            // MUT-1956 (contract 2.212.0): how the customer was set, on every issue; never the customer.
            buyer_step: buyerStepOf({ preset: !!start.customerId, customerId, skipped, how: buyerHow.current }),
            ...(doc.docType === 'TAX_INVOICE' && start.appliesToDocumentId && start.appliesToType ? { applies_to_type: start.appliesToType } : {}),
            // MUT-2056, MUT-2007 (contract 2.202.0, 2.204.0): whether an order number was on it, and how many lines came from the price list; never a value.
            ...(takesOrderRef(doc.docType) ? { has_order_ref: sent.customerOrderRef !== undefined } : {}),
            ...(priceList ? { lines_from_saved: linesFromSavedBucket([...fromList].filter((i) => i < lines.length).length) } : {}),
            ...(start.fromRepeat ? { from_repeat: true } : {}),
            allocation: doc.allocationSource === 'API' ? 'api' : doc.allocationSource === 'MANUAL' ? 'manual' : 'none',
            // MUT-1966 (contract 2.152.0): why no allocation number was requested, from the preview the person saw.
            allocation_skipped: allocationSkipped === null || doc.allocationSource ? 'none' : allocationSkipped.reason === 'NO_CUSTOMER' ? 'no_customer' : 'customer_no_number',
            // MUT-1868 (contract 2.138.0/2.139.0): only where foreign currencies are on; never the currency, the rate or an amount.
            // MUT-1955 (contract 2.214.0): currency_chosen = the person left the currency the drawer opened with.
            ...(foreignOn ? { currency_kind: foreign ? 'foreign' : 'base', currency_chosen: !currencyLock && currency !== startCurrency, vat_treatment: doc.vatTreatment === 'ZERO_RATED_EXPORT' ? 'zero_rated_export' : 'standard', ...(doc.fx ? { rate_source: doc.fx.source === 'ISSUER' ? 'issuer' : 'official' } : {}) } : {}),
            // MUT-1975 (contract 2.161.0): buckets and codes only, never the note, a number or an amount.
            ...(doc.docType === 'QUOTE' && doc.validUntil ? { valid_days: validDaysBucket(doc.documentDate, doc.validUntil) } : {}),
            // MUT-2171 (contract 2.189.0): a delivery note's own facts; buckets and booleans only, never a line, a quantity or a price.
            ...(doc.docType === 'DELIVERY_NOTE'
              ? {
                  prices_shown: pricesShown,
                  lines_prefilled: prefill !== null && noteEdited === null,
                  lines_edited: noteEdited !== null,
                  lines_count: Math.min(noteLines.length, 10),
                  unit_kind: unitKind(noteLines.map((l) => l.unit)),
                  type_offer: offered.chips.includes('DELIVERY_NOTE') ? 'chip' : 'more_types',
                }
              : {}),
            ...(quote && sent.fromQuote
              ? conversionProps(quote, sent.fromQuote.share.mode, previewQuote ?? { covers: '0', remainingAfter: '1', amended: doc.fromQuote ? doc.fromQuote.outcome !== 'AS_QUOTED' : false, deltaPercent: '0' }, doc.fromQuote && doc.fromQuote.outcome !== 'AS_QUOTED' ? doc.fromQuote.outcome : (sent.fromQuote.outcome as QuoteOutcome | undefined) ?? null, doc.documentDate)
              : {}),
          });
          if (sent.replacesQuoteId) trackQuoteRoundSent(start.replaces?.round ?? 2, start.draft !== undefined);
          if (stepShown.current) {
            stepDone.current = true;
            const stepDocType = customerStepDocType(doc.docType);
            void trackPortal('customer_step_done', {
              how: skipped ? 'skipped' : buyerHow.current,
              updated_income: incomeLinkedTo !== null,
              over_threshold: skipped && allocationSkipped?.reason === 'NO_CUSTOMER',
              ...(stepDocType ? { doc_type: stepDocType } : {}),
            });
          }
          if (sent.manualAllocation) {
            allocationStep.current.issued = true;
            void trackPortal('allocation_manual_entered', { doc_type: docType.toLowerCase(), opened_link: allocationStep.current.openedLink });
          }
          if (detailsOn && TRANSFER_LINE_TYPES.includes(docType)) {
            void trackPortal('issue_document_transfer', {
              doc_type: docType.toLowerCase(),
              state: transferStateOf(transferChoice, lineShown),
              international: lineShown && printsIban(transferChoice, printedAccount, language_ ?? 'he'),
              due_source: (start.dueDays !== undefined ? 'customer' : (suggestion.data?.source ?? 'NONE')).toLowerCase(),
              due_changed: dueOverride !== null && dueOverride !== suggestedDue,
            });
          }
          if (via) void trackPortal('issue_allocation_decision', { choice: via, by: 'owner', result: 'done', where: 'drawer' });
          afterIssue(doc);
        },
        onError: (error) => {
          sending.current = false;
          answered(error, answer, key, () => send(sent, via, answer, key, true));
          if (via) void trackPortal('issue_allocation_decision', { choice: via, by: 'owner', result: 'failed', where: 'drawer' });
          if ((managed || taxIdentityRefusal(error)) && error instanceof ApiError && apiErrorReason(error) === 'ISSUING_SETUP_INCOMPLETE') void queryClient.invalidateQueries({ queryKey: setupKey(profile.id) });
          // MUT-1955 (S3): the entry keeps its currency; the refusal reads as the lock's own line.
          if (error instanceof ApiError && entryCurrencyRefused(error.details)) lockedShown();
          if (error instanceof ApiError) void trackPortal('document_issue_refused', { doc_type: docType.toLowerCase(), code: issueRefusalCode(taxIdentityRefusal(error) ? 'profile_tax_details_required' : (apiErrorReason(error) ?? error.code)), ...(foreignOn ? { currency_kind: foreign ? 'foreign' : 'base', vat_treatment: sent.vatTreatment === 'ZERO_RATED_EXPORT' ? 'zero_rated_export' : 'standard' } : {}) });
          // MUT-1967 (MUT-1855): a business client without its number opens the fix view; the draft stays.
          if (error instanceof ApiError && apiErrorReason(error) === 'CUSTOMER_TAX_ID_REQUIRED' && customer) openFix(customer, 'fix');
          // MUT-1975: another conversion landed first: the start is read again and the lines follow it.
          if (error instanceof ApiError && apiErrorReason(error) === 'QUOTE_CHANGED') {
            setQuoteReloaded(true);
            void convertStart.refetch();
          }
          // AC3: another document took the number; the one entered was requested for it, so it can't be used.
          if (error instanceof ApiError && apiErrorReason(error) === 'ALLOCATION_NUMBER_MOVED') {
            setAllocationInput('');
            void preview.refetch();
          }
        },
      },
    );
  };

  /** MUT-2829 (ADR-828): money for an invoice that is still owed, or recorded already, is counted once: asked before issuing, never refused. What can't be asked issues as before. */
  const ask = async (sent: IssueDocumentRequest, via?: IssuedVia) => {
    if (!body || start.moneyAsked || !asksAboutMoney(sent) || (ownRules && !allowedTypes.includes('RECEIPT')) || (sent.fromEntry && sent.appliesToDocumentId)) return send(sent, via);
    const key = shown.current;
    setLooking(true);
    const found = await findMoney(sent, body).catch(() => null);
    setLooking(false);
    // Closed or changed meanwhile: nothing goes out that the person no longer sees.
    if (key === null || shown.current !== key) return;
    if (found) setAsking({ key, sent, via, ...found });
    else send(sent, via);
  };
  const findMoney = async (sent: IssueDocumentRequest, typed: IssueDocumentRequest): Promise<{ asked: MoneyAsked; gross: string } | null> => {
    const current = preview.data && !preview.isPlaceholderData && JSON.stringify(asked) === serialized ? preview.data : await api.previewDocument(profile.id, typed);
    const gross = current.gross;
    const ofClient = () => api.recordedMoney(profile.id, { customerId: sent.customerId!, currency: sent.currency ?? currency, amount: gross });
    if (sent.appliesToDocumentId) {
      const invoiceId = sent.appliesToDocumentId;
      const onIt = await api.recordedMoney(profile.id, { documentId: invoiceId, amount: gross }).catch((error: unknown) => {
        if (error instanceof ApiError && error.status === 404) return null;
        throw error;
      });
      // Not a tax invoice: it pays a payment request, so only a payment of the same amount recorded already is asked about.
      const payments = onIt ? onIt.payments : (await ofClient()).payments.filter((p) => p.samePayment === 'ISSUE_FROM_PAYMENT' && p.amount === gross);
      return payments.length > 0 ? { asked: { step: 'payments', payments, invoiceId: onIt ? invoiceId : null }, gross } : null;
    }
    // A payment recorded already: only the invoice is asked, and only while none of it is on anything (the server then pays the invoice with it).
    const entry = sent.fromEntry?.kind === 'received' ? await api.payment(profile.id, sent.fromEntry.id) : null;
    if (entry && /[1-9]/.test(entry.allocated)) return null;
    const answer = await ofClient();
    const payments = entry ? [] : answer.payments;
    if (answer.invoices.length > 0) return { asked: { step: 'invoices', invoices: answer.invoices, payments }, gross };
    return payments.length > 0 ? { asked: { step: 'payments', payments, invoiceId: null }, gross } : null;
  };
  const noneOfThem = (q: Asking) => {
    if (q.asked.step === 'invoices' && q.asked.payments.length > 0) return setAsking({ ...q, asked: { step: 'payments', payments: q.asked.payments, invoiceId: null } });
    send(q.sent, q.via);
  };
  const payInvoice = async (q: Asking, invoice: OwedInvoice) => {
    if (unanswered) return unanswered.again();
    const sent = onInvoice(q.sent, invoice, q.gross, t('hosted.issue.receiptLine', { document: `${typeLabel('TAX_INVOICE')} ${invoice.number}` }));
    if (sent.fromEntry) return send(sent, q.via, invoice.documentId);
    setLooking(true);
    // Now with the invoice named, a payment that has its receipt can be put on it too.
    const payments = await api.recordedMoney(profile.id, { documentId: invoice.documentId, amount: q.gross }).then((r) => r.payments, () => []);
    setLooking(false);
    if (shown.current !== q.key) return;
    if (payments.length > 0) setAsking({ ...q, sent, asked: { step: 'payments', payments, invoiceId: invoice.documentId } });
    else send(sent, q.via, invoice.documentId);
  };
  /** The form again, from the recorded payment: its own amount on one line taxed as the first taxed one was, so the person reads it before issuing. */
  const startFrom = ({ sent }: Asking, payment: RecordedPayment): IssueStart => {
    const first = sent.docType === docType ? (lines.find((l) => basisPointsOf(lineRateText(l) ?? '') !== 0) ?? lines[0]) : undefined;
    return {
      customerId,
      docType: sent.docType,
      documentDate,
      currency,
      fromEntry: { kind: 'received', id: payment.id },
      moneyAsked: true,
      ...(sent.appliesToDocumentId ? { appliesToDocumentId: sent.appliesToDocumentId } : {}),
      ...(sent.notes ? { notes: sent.notes } : {}),
      ...(sent.customerOrderRef ? { customerOrderRef: sent.customerOrderRef } : {}),
      ...(treatment ? { vatTreatment: treatment } : {}),
      pricesIncludeVat: true,
      lines: [
        {
          ...EMPTY_LINE,
          ...(first ? { kind: first.kind, ...(first.vatExempt !== undefined ? { vatExempt: first.vatExempt } : {}), ...(first.taxRate !== undefined ? { taxRate: first.taxRate } : {}) } : {}),
          description: sent.lines[0]!.description,
          unitPrice: payment.amount,
        },
      ],
    };
  };
  const samePayment = async (q: Asking, payment: RecordedPayment) => {
    if (unanswered) return unanswered.again();
    const invoiceId = q.asked.step === 'payments' ? q.asked.invoiceId : null;
    if (payment.samePayment === 'ISSUE_FROM_PAYMENT' || !invoiceId) return payment.amount === q.gross ? send(fromRecorded(q.sent, payment), q.via, payment.id) : onStartAgain(startFrom(q, payment));
    const put = { paymentId: payment.id, version: payment.version };
    return putOnInvoice(invoiceId, put, attempt.keyFor({ ...put, invoiceId }));
  };
  const putOnInvoice = async (invoiceId: string, put: { paymentId: string; version: number }, key: string, resend = false) => {
    if (!resend && mustWait()) return;
    setLooking(true);
    before.remember(key, { invoiceId, paymentId: put.paymentId });
    try {
      moneyMovedOnInvoice(queryClient, profile.id, await putOnce(profile.id, invoiceId, put, key));
      before.forget(key);
      const undo = () => void api.takePaymentOffInvoice(profile.id, invoiceId, put.paymentId).then((invoice) => moneyMovedOnInvoice(queryClient, profile.id, invoice), (error) => toast(moneyMoveErrorText(error, t, language)));
      toast(t('hosted.lookalike.saved'), { tone: 'info', action: { label: t('hosted.linkedDocs.undo'), onAction: undo } });
      // Closed meanwhile: what is open now is another form.
      if (shown.current !== null) onClose();
    } catch (error) {
      answered(error, put.paymentId, key, () => putOnInvoice(invoiceId, put, key, true));
      toast(moneyMoveErrorText(error, t, language));
    } finally {
      setLooking(false);
    }
  };

  // MUT-2545: a quote is kept without sending it, finished or not; it opens again from Quotes.
  const saveQuoteDraft = async () => {
    const kept = {
      customerId: customerId || null,
      replacesQuoteId: start.replaces?.id ?? null,
      currency,
      language: language_,
      pricesIncludeVat,
      lines: lines.map((l) => ({
        description: l.description,
        kind: l.kind,
        quantity: l.quantity.trim(),
        unitPrice: l.unitPrice.trim(),
        ...(l.discount.trim() ? { discount: l.discount.trim() } : {}),
        ...(l.pricesIncludeVat !== undefined ? { pricesIncludeVat: l.pricesIncludeVat } : {}),
        ...taxOfLine(l),
      })),
      ...(docDiscount ? { discount: docDiscount } : {}),
      ...(notes.trim() ? { notes: notes.trim() } : {}),
      ...(validInvalid ? {} : { validUntil }),
      ...(orderValue.trim() ? { customerOrderRef: orderValue.trim() } : {}),
    };
    try {
      await saveDraft.mutateAsync({ draft: start.draft, body: kept, key: attempt.keyFor({ draft: kept }) });
      trackQuoteDraftSaved(start.replaces?.round ?? 1, start.draft !== undefined);
      toast(t('hosted.quotesPage.draftSaved'));
      onClose();
    } catch (error) {
      toast(t(error instanceof ApiError && apiErrorReason(error) === 'DRAFT_CHANGED' ? 'hosted.quotesPage.draftChanged' : 'hosted.quote.failed'));
    }
  };
  const removeQuoteDraft = () => {
    if (!start.draft) return;
    deleteDraft.mutate(start.draft.id, { onSuccess: onClose, onError: () => toast(t('hosted.quote.failed')) });
  };

  const draftPdf = async () => {
    if (!body) return;
    setDrafting(true);
    try {
      openPdf(await api.draftPdf(profile.id, body), 'draft.pdf');
    } catch {
      toast(t('hosted.issue.pdfFailed'));
    } finally {
      setDrafting(false);
    }
  };

  // MUT-1868 (F4): Done keeps the person's rate (the official one when unchanged), the way back drops it, a cancel keeps what was.
  const rateDone = (value: string | null) => {
    setRateDraft(null);
    setCommittedRate(value);
    if (value !== null && value !== committedRate) void trackPortal('fx_rate_overridden', { currency_kind: 'foreign', ...rateDistance(value, officialRef?.rate ?? null) });
  };
  const rateUseOfficial = () => {
    setRateDraft(null);
    setCommittedRate(null);
  };

  const typeLabel = (type: IssuedDocType) => t(`hosted.issue.types.${type}`);
  const moreRevealed = moreOpened || offered.more.includes(docType);
  const shownTypes = moreRevealed ? [...offered.chips, ...offered.more] : offered.chips;
  const openMore = () => {
    setMoreOpened(true);
    void trackPortal('issue_more_types_opened', { ...(start.from ? { from: start.from } : {}) });
    // The first revealed chip takes focus, unselected: one more tap chooses it.
    window.requestAnimationFrame(() => document.getElementById(`${formId}-types`)?.querySelectorAll<HTMLElement>('[role="radio"]')[offered.chips.length]?.focus());
  };
  // The entry fixes the client and the amount: those stay as they are (the server refuses a mismatch).
  const linked = !!start.fromEntry;
  const blocked = setup.data ? !setup.data.canIssue : false;
  // MUT-727 (ux F4): what a Malafat firm lacks is fixed in Malafat: the form stays usable under the banner, and the footer offers the fix.
  const missingInMalafat = managed && blocked;
  const fix = missingInMalafat ? firstFix(setup.data?.missingItems) : null;
  const closed = blocked && !managed && !taxCardOn;
  // MUT-1952: a refusal with its own prompt hides the line only while that prompt really is on screen; otherwise the
  // line shows it (the prompts need the setup read, a role, or the error on the issue itself, not the preview's).
  const ownPrompt =
    (isTwoFactorRefusal(issue.error) && isTwoFactorRefusal(refusal)) ||
    (!!planLimit && !!planLimitOf(refusal)) ||
    (incompleteOnMalafat && missingInMalafat) ||
    (taxIdentityRefusal(refusal) && taxCardOn) ||
    fxUnavailable ||
    fieldCode !== null;
  const refusalError = refusal instanceof ApiError ? refusal : null;
  const entry = refusalError ? issueRefusalEntry(refusalError) : ISSUE_REFUSALS.UNKNOWN!;
  const refusalCode = refusalError ? issueRefusalCodeOf(refusalError) : 'UNKNOWN';
  const refusalDetails = (refusalError?.details ?? {}) as { heldKey?: unknown; authorityMessage?: unknown };
  const refusedHeld = refusalError !== null && isHeldRefusal(refusalError);
  const entryCurrencyLine = refusalError !== null && currencyLock !== null && entryCurrencyRefused(refusalError.details) ? t(`hosted.issue.currency.lockedTip.${currencyLock}`) : null;
  const refusalText = ownPrompt ? null : (entryCurrencyLine ?? (refusalError ? refusalMessage(refusalError, t, language, currency) : refusal ? t('hosted.issue.failed') : null));
  const original = typeof refusalDetails.authorityMessage === 'string' && refusalDetails.authorityMessage !== '' ? refusalDetails.authorityMessage : null;

  // MUT-1952 (ADR-560): a held allocation number is the accountant's to decide. The owner may cancel, ask the accountant, or
  // enter a number by hand; once the accountant approved (GET /v1/issuing/allocation-holds), one tap sends the issue again without a number.
  const holds = useOwnHolds(profile.id, refusedHeld || allocation?.mode === 'AUTOMATIC');
  const cancelHold = useCancelHold(profile.id);
  const holdEntry = start.fromEntry && start.fromEntry.kind !== 'bundle' ? { kind: start.fromEntry.kind, id: start.fromEntry.id } : null;
  const approved = approvedHoldFor(holds.data, { docType, documentDate, currency, gross: preview.data?.gross ?? null, entry: holdEntry }, refusedHeld && typeof refusalDetails.heldKey === 'string' ? refusalDetails.heldKey : null);
  const holdKey = approved?.heldKey ?? (refusedHeld && typeof refusalDetails.heldKey === 'string' ? refusalDetails.heldKey : null);
  const threadsOn = useConversationsOn();
  const supportOn = useSupportEnabled();
  const conversations = useProfileConversations(profile.id);
  const hasAccountant = threadsOn && accountantOptions(conversations.data).length > 0;
  const canAsk = (refusalError !== null || refusal !== null) && entry.help !== 'none' && helpTargets(entry.help, hasAccountant, false, supportOn).length > 0;
  const helpFormId = `${formId}-help`;
  const countAction = (action: string) =>
    void trackPortal('issue_refusal_action', { code: issueRefusalCode(refusalCode), group: issueRefusalGroup(entry.group), action });
  const issueWithoutNumber = () => {
    if (!body || !approved || locked || before.unknown) return;
    const withoutAllocation = { heldKey: approved.heldKey };
    // MUT-2829: what was held is what the person had answered; a form opened again asks first.
    const same = held.current?.form === formSays ? held.current.body : null;
    if (same) void once(() => send({ ...same, withoutAllocation }, 'continue'));
    else void once(() => ask({ ...withOutcome(withPaidPart(body)), withoutAllocation }, 'continue'));
  };
  const cancelInvoice = () => {
    if (!holdKey) return;
    cancelHold.mutate(holdKey, {
      onSuccess: () => {
        void trackPortal('issue_allocation_decision', { choice: 'cancel', by: 'owner', result: 'done', where: 'drawer' });
        issue.reset();
        onClose();
      },
      onError: () => void trackPortal('issue_allocation_decision', { choice: 'cancel', by: 'owner', result: 'failed', where: 'drawer' }),
    });
  };
  const retry = () => {
    // A reset while it is issuing would lose its answer.
    if (issue.isPending || issue.isSuccess) return;
    const again = unanswered?.again ?? (issue.error && held.current?.form === formSays ? () => send(held.current!.body) : null);
    if (!unanswered) issue.reset();
    void preview.refetch();
    if (again) void once(again);
  };
  const manualByHand = () => {
    setByHand(true);
    window.setTimeout(() => document.getElementById(`${formId}-allocation`)?.focus(), 0);
  };
  const actionFor = (action: RefusalAction): BannerAction | null => {
    const label = (key: string) => t(`hosted.issue.refusals.actions.${key}`);
    switch (action) {
      case 'check_client':
        return { id: action, label: label('checkClient'), onClick: () => (canAdd && customer ? openFix(customer, 'allocation_line') : document.getElementById(`${formId}-client`)?.focus()) };
      case 'manual_number':
        return allocation && !manual ? { id: action, label: label('manualNumber'), onClick: manualByHand } : null;
      case 'retry':
        return { id: action, label: t('hosted.issue.fx.tryAgain'), onClick: retry, waitSeconds: refusalError?.retryAfterSeconds ?? null };
      case 'connect':
        return { id: action, label: label('connect'), to: `/p/${profile.id}/you/invoicing` };
      case 'sign_in':
        return { id: action, label: t('hosted.auth.submit'), to: '/sign-in' };
      case 'cancel_invoice':
        return holdKey ? { id: action, label: label('cancelInvoice'), confirm: true, busy: cancelHold.isPending, onClick: cancelInvoice } : null;
      default:
        return null;
    }
  };
  const bannerActions = entry.actions.flatMap((a) => actionFor(a) ?? []);
  const heldWithAccountant = refusedHeld && hasAccountant;
  // The accountant approved: the held refusal (or a reload that lost it) shows one line and one tap.
  const approvedBanner = approved && !unanswered && (refusalError === null || refusedHeld) && !ownPrompt;
  // MUT-1952: a refusal that appears is scrolled into view and takes focus (a screen reader reads it), wherever the form is scrolled to.
  useEffect(() => {
    if (!issue.error || clientView !== null) return;
    const form = document.getElementById(formId);
    const shown = form?.querySelector<HTMLElement>('[data-refusal], [role="alert"]');
    if (!shown) return;
    if (!shown.hasAttribute('tabindex')) shown.setAttribute('tabindex', '-1');
    shown.focus({ preventScroll: true });
    shown.scrollIntoView?.({ block: 'center', behavior: 'smooth' });
  }, [issue.error, clientView, formId, refusalText]);

  if (saveOffer) {
    const finish = () => onIssued(saveOffer.doc);
    return (
      <Drawer title={t('hosted.issue.title')} onClose={finish} closeLabel={t('common.close')}>
        <SaveForNextSheet profileId={profile.id} language={(language_ ?? 'he') as 'ar' | 'en' | 'he'} currency={currency} candidates={saveOffer.candidates} onDone={finish} />
      </Drawer>
    );
  }
  return (
    <>
    <Drawer
      help="issue-document"
      title={clientView ? (clientView.customer?.name ?? t('hosted.issue.newClient.title')) : t('hosted.issue.title')}
      onClose={close}
      closeLabel={t('common.close')}
      readOnly={!writable}
      footer={
        helpOpen ? (
          <div className="drawer-footer-right">
            <Button type="submit" form={helpFormId} isLoading={helpPending} keepLabelWhileLoading data-testid="issue-help-send">
              {t('hosted.issue.send.go')}
            </Button>
          </div>
        ) : clientView ? (
          <div className="drawer-footer-right">
            <Button type="submit" form={clientFormId} isLoading={clientSaving} keepLabelWhileLoading data-testid="issue-client-save">
              {t('hosted.issue.newClient.save')}
            </Button>
          </div>
        ) : closed ? undefined : missingInMalafat ? (
          <div className="hp-issue-footer">
            <div className="drawer-footer-right">
              <Button type="button" variant="secondary" onClick={onClose}>
                {t('common.cancel')}
              </Button>
              {fix && <MalafatFixLink item={fix} items={setup.data?.missingItems} place="drawer" profileId={profile.id} variant="primary" />}
            </div>
          </div>
        ) : (
          <div className="hp-issue-footer">
            {isDelivery && noteCounter && (
              <NoteNumberMeta next={noteCounter.next} changeable={!noteCounter.hasDocuments && !locked} value={firstNumber} onChange={setFirstNumber} tried={tried} />
            )}
            <p className="hp-issue-final">{t('hosted.issue.final')}</p>
            {/* Refused, the footer's own Upgrade to Solo button is the one offer; the line doesn't repeat it as a link. */}
            {/* MUT-1975 (D-B3): a quote never counts toward the documents meter, so no meter line by its Issue. */}
            {starter.usage && !isQuote && <DocumentsLeftLine meter={starter.usage.documents} canUpgrade={starter.canUpgrade && !planLimit} />}
            {paidUsage && !planLimit && !isQuote && <PaidDocumentsLine usage={paidUsage} canUpgrade={paid.canUpgrade} />}
            {planLimit?.gift ? (
              // MUT-733 (wireframe A): Continue in Issue's place records the gift, then sends the held invoice again.
              <div className="drawer-footer-right">
                <Button type="button" variant="secondary" onClick={onClose}>
                  {t('common.cancel')}
                </Button>
                <Button
                  type="button"
                  isLoading={acceptGift.isPending || issue.isPending}
                  keepLabelWhileLoading
                  data-testid="gift-continue"
                  onClick={() =>
                    acceptGift.mutate('documents', {
                      onSuccess: () => {
                        const again = issue.error && held.current?.form === formSays ? held.current.body : null;
                        issue.reset();
                        if (again) send(again);
                      },
                    })
                  }
                >
                  {t('hosted.planLimit.gift.continue')}
                </Button>
              </div>
            ) : planLimit ? (
              <div className="drawer-footer-right">
                <Button type="button" variant="secondary" onClick={onClose}>
                  {t('common.cancel')}
                </Button>
                {upgradeOffered(planLimit) && (sellablePlanOf(planLimit.nextPlan) ? <UpgradeTo plan={sellablePlanOf(planLimit.nextPlan)!} /> : null)}
              </div>
            ) : (
            <div className="drawer-footer-right">
              {start.draft && (
                <Button type="button" variant="ghost" onClick={removeQuoteDraft} isLoading={deleteDraft.isPending} keepLabelWhileLoading data-testid="quote-draft-delete">
                  {t('common.delete')}
                </Button>
              )}
              {isQuote && quotesPlace && writable && (
                <Button type="button" variant="secondary" onClick={() => void saveQuoteDraft()} isLoading={saveDraft.isPending} keepLabelWhileLoading data-testid="quote-draft-save">
                  {t('hosted.quotesPage.saveDraft')}
                </Button>
              )}
              <Button type="button" variant="secondary" onClick={() => void draftPdf()} disabled={!body || drafting}>
                {t('hosted.issue.draftPdf')}
              </Button>
              <Button
                type="submit"
                form={formId}
                isLoading={issue.isPending || issue.isSuccess || taxCard.saving || looking || before.asking}
                keepLabelWhileLoading
                disabled={before.unknown || settling || (question !== null && unanswered !== null && unanswered.from !== NONE) || awaitingAllocation || awaitingPaidChoice || awaitingRate || awaitingIncomeLink || (taxCardOn && taxRole === 'bookkeeper')}
                aria-describedby={before.unknown ? `${formId}-sent-before` : awaitingAllocation ? `${formId}-allocation-note` : awaitingPaidChoice ? `${formId}-paid-part` : awaitingIncomeLink ? `${formId}-add-income` : undefined}
                data-testid="issue-submit"
              >
                {question ? t(question.asked.step === 'invoices' ? 'hosted.recordedMoney.somethingElse' : 'hosted.lookalike.different') : t('hosted.issue.issueAs', { type: typeLabel(docType) })}
              </Button>
            </div>
            )}
          </div>
        )
      }
    >
      {closed ? (
        <div className="hp-issue-blocked" role="status" data-testid="issue-blocked">
          <p>{t('hosted.invoicing.blocked', { steps: setup.data!.missing.map((m) => m === 'TAX_IDENTITY' ? t('hosted.taxIdentity.title') : t(stepTitleKey(m === 'DETAILS' ? 'details' : 'numbering', setup.data!))).join(' · ') })}</p>
          <SetupLink profile={profile} over={nav} onOpen={openSetup}>
            {t('hosted.issue.openSetup')}
          </SetupLink>
          {setup.data!.missing.includes('TAX_IDENTITY') && taxRole !== null && taxRole !== 'bookkeeper' && (
            <SetupLink profile={profile} step="business" over={nav} onOpen={openSetup} testId="open-business-details">
              {t('hosted.taxIdentity.title')}
            </SetupLink>
          )}
        </div>
      ) : (
        <>
        {clientView && (
          <div className="hp-issue-client-view" data-testid="issue-client-view">
            <Button type="button" variant="ghost" size="sm" className="hp-issue-back" onClick={closeClientView} data-testid="issue-client-back">
              <BackIcon className="hp-issue-back-icon" />
              {t('hosted.issue.title')}
            </Button>
            <AddClientView
              profileId={profile.id}
              formId={clientFormId}
              customer={clientView.customer}
              initial={clientView.initial ?? issueClientInitial('', docType)}
              requireTaxId={taxDetailsRequired}
              focusTaxId={clientView.customer !== null || clientView.prefill === 'number' || (clientView.initial?.kind === 'BUSINESS' && !clientView.initial.taxId)}
              tracking={{ where: 'issue_panel', openedFrom: clientView.openedFrom }}
              onPendingChange={setClientSaving}
              onSaved={clientSaved}
            />
          </div>
        )}
        {helpOpen && (
          <IssueHelpPane
            profileId={profile.id}
            code={refusalCode}
            analyticsCode={issueRefusalCode(refusalCode)}
            requestId={refusalError?.requestId ?? null}
            kind={entry.help}
            draft={{
              docType: language === 'en' ? typeLabel(docType).toLowerCase() : typeLabel(docType),
              customerName: customer && customer.id === customerId ? customer.name : null,
              amount: preview.data ? formatDecimal(preview.data.gross, currency, language) : null,
              lines: lines.flatMap((l) => (l.description.trim() && moneyIn(l.unitPrice) !== null ? [{ description: l.description.trim(), amount: formatDecimal(moneyIn(l.unitPrice)!, currency, language) }] : [])),
            }}
            formId={helpFormId}
            title={t('hosted.issue.title')}
            onBack={() => setHelpOpen(false)}
            onPendingChange={setHelpPending}
          />
        )}
        <form id={formId} className="hp-issue-form" onSubmit={submit} noValidate data-refused={planLimit ? 'true' : undefined} hidden={clientView !== null || helpOpen}>
          {taxCardOn && taxRole && <MissingTaxDetailsCard profile={profile} setup={setup.data!} role={taxRole} state={taxCard} />}
          {question && <RecordedMoneyQuestion asked={question.asked} busy={settling || looking || issue.isPending} only={unanswered?.from} onInvoice={(invoice) => void once(() => payInvoice(question, invoice))} onSame={(payment) => void once(() => samePayment(question, payment))} />}
          {missingInMalafat && <MalafatMissing items={setup.data?.missingItems} profileId={profile.id} />}
          <SentBeforeNotice id={`${formId}-sent-before`} profileId={profile.id} before={before} typeLabel={typeLabel} onLeave={onClose} />
          {planLimit && <PlanLimitNotice limit={planLimit} withUpgrade={false} />}
          <TwoFactorIssuingPrompt error={issue.error} />
          {fxUnavailable && (
            <div className="hp-banner hp-banner-error" role="alert" data-testid="fx-unavailable">
              <ErrorIcon className="hp-banner-icon" />
              <div>
                <p>{t('hosted.issue.fx.noRate')}</p>
                <div className="hp-rate-actions">
                  <Button type="button" size="sm" variant="secondary" onClick={() => { if (!locked) issue.reset(); void preview.refetch(); }} data-testid="fx-try-again">
                    {t('hosted.issue.fx.tryAgain')}
                  </Button>
                  <Button type="button" size="sm" onClick={() => setRateOpen(true)} data-testid="fx-set-rate">
                    {t('hosted.issue.fx.setRate')}
                  </Button>
                </div>
              </div>
            </div>
          )}
          {approvedBanner ? (
            <IssueRefusalBanner
              tone="warning"
              icon={<PendingIcon className="hp-banner-icon" />}
              message={t('hosted.issue.refusals.actions.approved')}
              actions={[
                { id: 'issue_without', label: t('hosted.issue.refusals.actions.issueWithout'), primary: true, confirm: true, busy: issue.isPending, onClick: issueWithoutNumber },
                ...(holdKey ? [{ id: 'cancel_invoice', label: t('hosted.issue.refusals.actions.cancelInvoice'), confirm: true, busy: cancelHold.isPending, onClick: cancelInvoice }] : []),
              ]}
              onAsk={null}
              original={original ?? approved.authorityMessage}
              requestId={refusalError?.requestId ?? null}
              onAction={countAction}
              onShowOriginal={() => countAction('show_original')}
            />
          ) : (
            refusalText && (
              <IssueRefusalBanner
                tone={refusedHeld ? 'warning' : 'error'}
                icon={refusedHeld ? <PendingIcon className="hp-banner-icon" /> : refusalCode === 'TAX_AUTHORITY_UNAVAILABLE' || refusalCode === 'NETWORK' ? <OfflineIcon className="hp-banner-icon" /> : <ErrorIcon className="hp-banner-icon" />}
                message={isDelivery && !refusedHeld ? t('hosted.deliveryNote.refused') : refusalText}
                actions={isDelivery && !refusedHeld ? [{ id: 'retry', label: t('hosted.issue.fx.tryAgain'), onClick: retry, waitSeconds: refusalError?.retryAfterSeconds ?? null }] : bannerActions}
                onAsk={canAsk ? () => setHelpOpen(true) : null}
                askLabel={heldWithAccountant ? t('hosted.issue.refusals.actions.askAccountant') : undefined}
                original={original}
                requestId={refusalError?.requestId ?? null}
                onAction={countAction}
                onShowOriginal={() => countAction('show_original')}
              />
            )
          )}
          <fieldset className="hp-issue-fields" disabled={locked}>
          {quote && (
            <p className="hp-issue-quote-source" data-testid="issue-quote-source">
              <SwapHorizontalIcon className="hp-banner-icon" />
              <span>
                {t('hosted.issue.quote.fromQuote', { number: quote.displayNumber })} · {t('hosted.issue.quote.remaining', { amount: formatDecimal(quote.remaining, currency, language) })}
              </span>
            </p>
          )}
          {start.replaces && (
            <p className="hp-issue-quote-source" data-testid="issue-quote-round">
              <SwapHorizontalIcon className="hp-banner-icon" />
              <span>
                {t('hosted.quotesPage.round', { round: String(start.replaces.round) })}
                {start.replaces.displayNumber && (
                  <>
                    {' '}
                    · <bdi dir="ltr">{start.replaces.displayNumber}</bdi>
                  </>
                )}
              </span>
            </p>
          )}
          {quoteReloaded && (
            <p className="hp-issue-allocation-skipped" role="status" data-testid="issue-quote-reloaded">
              <InfoIcon className="hp-banner-icon" />
              <span>{t('hosted.issue.refusals.QUOTE_CHANGED')}</span>
            </p>
          )}
          <div className="hp-issue-field" data-testid="issue-customer-step">
            <label htmlFor={`${formId}-client`} className="hp-issue-label">
              {t('hosted.issue.client')}
              {(quote || start.replaces) && (
                <span className="hp-issue-lock" aria-hidden="true">
                  <LockIcon size={14} />
                </span>
              )}
            </label>
            {skipped ? (
              // MUT-1956: Skip folds the field to «Private sale»; pressing it opens the search again.
              <button type="button" id={`${formId}-client`} className="hp-issue-private-sale press" aria-pressed="true" onClick={() => setSkipped(false)} data-testid="issue-private-sale">
                <SuccessIcon size={16} />
                <span>{t('hosted.customerFirst.privateSale')}</span>
              </button>
            ) : (
              <ClientPicker
                id={`${formId}-client`}
                profileId={profile.id}
                value={customerId}
                onChange={chooseClient}
                disabled={(linked && !(entryNoCustomer && incomeLinkedTo === null)) || quote !== null || start.replaces !== undefined}
                placeholder={t('hosted.issue.clientPlaceholder')}
                openOnFocus={!focusClient}
                onTyped={(has) => {
                  if (has) stepTyped.current = true;
                }}
                {...(canAdd ? { onCreateDeferred: openNewClient } : {})}
              />
            )}
            {customer && customer.id === customerId && customer.taxId && (
              <p className="hp-muted hp-issue-client-number" data-testid="issue-client-number">
                <bdi dir="ltr">{customer.taxId}</bdi>
              </p>
            )}
            {skipAllowed && customerId === '' && !skipped && writable && (
              <div className="hp-issue-skip">
                <Button type="button" variant="secondary" size="sm" onClick={skipCustomer} data-testid="issue-skip-customer">
                  {t('hosted.customerFirst.skip')}
                </Button>
              </div>
            )}
            {awaitingIncomeLink && (
              <div className="hp-issue-add-income" id={`${formId}-add-income`} data-testid="issue-add-income">
                <p className="hp-issue-allocation-skipped">
                  <InfoIcon className="hp-banner-icon" />
                  <span>{t('hosted.customerFirst.incomeNoClient')}</span>
                </p>
                <Button type="button" size="sm" isLoading={linking} keepLabelWhileLoading onClick={() => void addToIncome()} data-testid="issue-add-to-income">
                  {t('hosted.customerFirst.addToIncome')}
                </Button>
                {linkFailed && <p className="input-error-message" role="alert">{t('hosted.issue.notes.failed')}</p>}
              </div>
            )}
            {tried && !customerSettled && <p className="input-error-message">{t('hosted.issue.clientRequired')}</p>}
            {allocationSkipped && !awaitingIncomeLink && <AllocationSkippedLine reason={allocationSkipped.reason} onAddNumber={canAdd && customer && customer.id === customerId ? () => openFix(customer, 'allocation_line') : null} />}
            {needsMatter && !customerId && <p className="hp-muted">{t('hosted.malafat.clientNotListed')}</p>}
            {offer && (
              // MUT-1955 (option C): the client's last currency, one tap; the other button keeps the current one.
              <p className="hp-issue-allocation-skipped" role="status" data-testid="issue-currency-offer">
                <span>{t('hosted.issue.currency.offer', { code: `\u2066${offer}\u2069` })}</span>
                <Button type="button" size="sm" onClick={() => changeCurrency(offer, 'offer')} data-testid="issue-currency-offer-take">
                  <bdi dir="ltr">{offer}</bdi>
                </Button>
                <Button type="button" size="sm" variant="secondary" onClick={() => setOfferKept(customerId)} data-testid="issue-currency-offer-keep">
                  <bdi dir="ltr">{currency}</bdi>
                </Button>
              </p>
            )}
          </div>
          {needsMatter && (
            <div className="hp-issue-field">
              <label htmlFor={`${formId}-matter`} className="hp-issue-label">
                {t(mattersOn ? 'hosted.mattersPage.either' : 'hosted.malafat.matter')}
              </label>
              <ProjectPicker id={`${formId}-matter`} profileId={profile.id} customerId={customerId || undefined} value={matterId} onChange={pickMatter} placeholder={t('hosted.malafat.matterSearch')} />
              {tried && !matterId && <p className="input-error-message">{t('hosted.malafat.matterRequired')}</p>}
              {customerId && clientMatters.data?.size === 0 && <p className="hp-muted">{t('hosted.malafat.noMatters')}</p>}
            </div>
          )}

          {asksCountry && customer && <ClientCountryAsk profileId={profile.id} customer={customer} home={home} />}
          {showTreatment && abroadCountry && (
            <VatTreatmentChip
              country={abroadCountry}
              treatment={shownTreatment}
              standardRate={standardRate}
              onChange={(value) => setTreatmentOf({ customerId, value })}
            />
          )}

          {/* MUT-1975 (D-B3): a quote is never capped, so at Starter's cap the type stays live: choosing Quote lifts the refusal. */}
          <div className="hp-issue-field hp-issue-type-field" data-testid="issue-type-field">
            <span id={`${formId}-type`} className="hp-issue-label">
              {t('hosted.issue.type')}
            </span>
            <div className="hp-issue-chiprow" id={`${formId}-types`}>
              <SegmentedControl labelledBy={`${formId}-type`} {...(issueFirst ? { layout: 'chips' as const } : {})} value={docType} options={shownTypes.map((type) => whyOption(type))} onChange={pickType} />
              {/* MUT-2171: More types is a button outside the radiogroup; it turns into the chips behind it, where it was. */}
              {!moreRevealed && offered.more.length > 0 && (
                <button type="button" className="hp-more-types press" onClick={openMore} data-testid="issue-more-types">
                  {t('hosted.deliveryNote.moreTypes')}
                </button>
              )}
            </div>
          </div>

          {quote && (
            <QuoteShareField
              id={`${formId}-share`}
              value={shareInput}
              onChange={setShareInput}
              currency={currency}
              invalid={(tried || shareInput.percent.trim() !== '' || shareInput.amount.trim() !== '') && share === null}
              refusal={fieldCode === 'SHARE_INVALID' || fieldCode === 'SHARE_EXCEEDS_REMAINING' ? (refusal as ApiError) : null}
              remainingAfter={previewQuote?.remainingAfter ?? convertStart.data?.remainingAfter ?? null}
            />
          )}

          {isDelivery && (
            <DeliveryNoteFields
              idBase={formId}
              address={noteAddress}
              onAddress={setAddressTyped}
              date={documentDate}
              maxDate={today}
              onDate={setDocumentDate}
              exitTime={exitTime}
              onExitTime={setExitTime}
              lines={noteLines}
              onLines={setNoteEdited}
              pricesShown={pricesShown}
              onPricesShown={(on) => {
                setNoteEdited(noteLines);
                setNotePrices(on);
              }}
              fromLast={prefill !== null}
              units={[...new Set([t('hosted.deliveryNote.unitHead'), t('hosted.deliveryNote.unitKg'), ...noteLines.map((l) => l.unit.trim()).filter(Boolean)])]}
              currency={currency}
              total={preview.data?.gross ?? notesTotal(noteLines, currency)}
              tried={tried}
              onClearEmpty={() => ({ ...EMPTY_NOTE_LINE })}
            />
          )}
          {!isDelivery && (
          <section className="hp-issue-lines" aria-labelledby={`${formId}-lines`}>
            <div className="hp-issue-lines-head">
              <h3 id={`${formId}-lines`}>{t('hosted.issue.lines')}</h3>
              {currencyShown && <CurrencyPill place="lines" withLabel currency={currency} options={issuing} lock={currencyLock} onChange={(next) => changeCurrency(next, 'menu')} onLockedTap={lockedShown} />}
              {(!ownRules || ratesOnLines) && (
                <label className="hp-issue-switch">
                  <input type="checkbox" checked={pricesIncludeVat} disabled={linked} onChange={(e) => setVatIncluded(e.target.checked)} />
                  <span>{t('hosted.issue.pricesIncludeVat')}</span>
                </label>
              )}
            </div>
            {lines.map((line, i) => (
              <div key={i} className="hp-issue-line" data-testid={`issue-line-${i}`}>
                <LineDescription
                  profileId={profile.id}
                  on={priceList && !linked}
                  id={`${formId}-desc-${i}`}
                  label={t('hosted.issue.description')}
                  value={line.description}
                  maxLength={DESCRIPTION_MAX}
                  currency={currency}
                  language={(language_ ?? 'he') as 'ar' | 'en' | 'he'}
                  pricesIncludeVat={pricesIncludeVat}
                  linePrice={line.unitPrice}
                  lineKind={line.kind}
                  lineIncludesVat={line.pricesIncludeVat ?? pricesIncludeVat}
                  lineExempt={ownRules ? basisPointsOf(lineRateText(line) ?? '') === 0 : (line.vatExempt ?? false)}
                  canSave={writable}
                  onChange={(description) => {
                    setLine(i, { description });
                    if (fromList.has(i)) setFromList(new Set([...fromList].filter((j) => j !== i)));
                  }}
                  onPick={(picked) => {
                    setLine(i, ownRules ? { taxRate: undefined, vatExempt: undefined, ...picked } : picked);
                    setFromList(new Set([...fromList, i]));
                  }}
                  error={tried && !line.description.trim() ? t('hosted.issue.descriptionRequired') : undefined}
                />
                <div className="hp-issue-line-numbers">
                  <Input
                    label={t('hosted.issue.quantity')}
                    id={`${formId}-qty-${i}`}
                    value={line.quantity}
                    dir="ltr"
                    inputMode="decimal"
                    readOnly={linked}
                    onChange={(e) => setLine(i, { quantity: e.target.value })}
                    error={tried && !positiveQuantity(line.quantity) ? t('hosted.issue.numberInvalid') : undefined}
                  />
                  <Input
                    label={t('hosted.issue.price')}
                    id={`${formId}-price-${i}`}
                    value={line.unitPrice}
                    dir="ltr"
                    inputMode="decimal"
                    readOnly={linked}
                    onChange={(e) => setLine(i, { unitPrice: e.target.value })}
                    error={priceTooPrecise(line.unitPrice, currency) ? t('hosted.issue.currency.priceDecimals', { code: currency, digits: String(priceDecimalsOf(currency)) }) : tried && moneyIn(line.unitPrice) === null ? t('hosted.issue.numberInvalid') : undefined}
                  />
                  <span className="hp-issue-line-net" aria-live="polite">
                    {preview.data?.lines[i] ? formatDecimal(preview.data.lines[i].net, currency, language) : ''}
                  </span>
                </div>
                <div className="hp-issue-line-actions">
                  {startLines && lineChanged(line, startLines[i], currency) && (
                    <span className="hp-issue-line-edited" role="img" aria-label={t('hosted.issue.quote.edited')} data-testid={`issue-line-edited-${i}`}>
                      <EditIcon />
                    </span>
                  )}
                  {ratesOnLines && ownTax && !rateInvalid(line) && basisPointsOf(rateShownOf(line)) !== ownTax.rateBasisPoints && (
                    <span className="hp-issue-line-tax" data-testid={`issue-line-tax-${i}`}>
                      {taxLabel(rateShownOf(line))}
                    </span>
                  )}
                  <Button type="button" variant="ghost" size="sm" aria-expanded={openLine === i} onClick={() => setOpenLine(openLine === i ? null : i)}>
                    {t('hosted.issue.lineOptions')}
                  </Button>
                  {lines.length > 1 && (
                    <Button type="button" variant="ghost" size="sm" onClick={() => setLines(lines.filter((_, j) => j !== i))}>
                      {t('hosted.issue.removeLine')}
                    </Button>
                  )}
                </div>
                {(openLine === i || discountInvalid(line) || rateInvalid(line)) && (
                  <div className="hp-issue-line-options">
                    <Select label={t('hosted.issue.kind')} id={`${formId}-kind-${i}`} value={line.kind} onChange={(e) => setLine(i, { kind: e.target.value as Line['kind'] })}>
                      <option value="SERVICE">{t('hosted.issue.kinds.SERVICE')}</option>
                      <option value="GOODS">{t('hosted.issue.kinds.GOODS')}</option>
                    </Select>
                    <Input
                      label={t('hosted.issue.lineDiscount')}
                      id={`${formId}-disc-${i}`}
                      value={line.discount}
                      dir="ltr"
                      inputMode="decimal"
                      onChange={(e) => setLine(i, { discount: e.target.value })}
                      error={discountInvalid(line) ? t('hosted.issue.numberInvalid') : undefined}
                    />
                    {ratesOnLines && (
                      <Input
                        label={t('hosted.ownTax.rate')}
                        id={`${formId}-tax-${i}`}
                        value={rateShownOf(line)}
                        dir="ltr"
                        inputMode="decimal"
                        maxLength={TAX_RATE_MAX_LENGTH}
                        onChange={(e) => setLine(i, { taxRate: e.target.value, vatExempt: undefined })}
                        error={rateInvalid(line) ? t('hosted.ownTax.errors.rate') : undefined}
                      />
                    )}
                    {(!ownRules || ratesOnLines) && (
                      <label className="hp-issue-switch">
                        <input type="checkbox" checked={line.pricesIncludeVat ?? pricesIncludeVat} onChange={(e) => setLine(i, { pricesIncludeVat: e.target.checked })} />
                        <span>{t('hosted.issue.linePriceIncludesVat')}</span>
                      </label>
                    )}
                    {!ownRules && (
                      <label className="hp-issue-switch">
                        <input type="checkbox" checked={line.vatExempt ?? false} onChange={(e) => setLine(i, { vatExempt: e.target.checked })} />
                        <span>{t('hosted.issue.lineExempt')}</span>
                      </label>
                    )}
                  </div>
                )}
              </div>
            ))}
            {!linked && (
              <Button type="button" variant="secondary" size="sm" onClick={() => setLines([...lines, { ...EMPTY_LINE }])}>
                {t('hosted.issue.addLine')}
              </Button>
            )}
          </section>
          )}

          {!isDelivery && (
          <div className="hp-issue-dates">
            <Input label={t('hosted.issue.date')} id={`${formId}-date`} type="date" value={documentDate} max={today} onChange={(e) => setDocumentDate(e.target.value)} />
            {hasDueDate && (
              <Input
                label={t('hosted.issue.dueDate')}
                id={`${formId}-due`}
                type="date"
                value={dueDate}
                min={documentDate}
                {...(asLast ? { hint: t('hosted.paymentAccounts.asLast') } : {})}
                onChange={(e) => setDueOverride(e.target.value)}
              />
            )}
            {isQuote && (
              <Input
                label={t('hosted.issue.quote.validUntil')}
                id={`${formId}-valid-until`}
                type="date"
                value={validUntil}
                min={documentDate}
                onChange={(e) => setValidOverride(e.target.value)}
                error={validInvalid || fieldCode === 'VALID_UNTIL_INVALID' ? t('hosted.issue.refusals.VALID_UNTIL_INVALID') : undefined}
                data-testid="issue-valid-until"
              />
            )}
          </div>
          )}
          {/* Epic MUT-2005 (dark): the order number ships with the price list (MUT-2217), behind saved_items. */}
          {priceList && takesOrderRef(docType) && (
            <div className="hp-issue-order-ref">
              {orderOpen || orderValue ? (
                <Input
                  label={t('hosted.issue.orderRef')}
                  id={`${formId}-order-ref`}
                  value={orderValue}
                  hint={orderSuggested ? t('hosted.issue.orderRefFromLast') : undefined}
                  dir="ltr"
                  maxLength={ORDER_REF_MAX}
                  autoFocus={orderOpen && !orderValue}
                  onChange={(e) => {
                    setOrderEdited(true);
                    setOrderRef(e.target.value);
                  }}
                  data-testid="issue-order-ref"
                />
              ) : (
                <Button type="button" variant="ghost" size="sm" onClick={() => setOrderOpen(true)} data-testid="issue-order-ref-add">
                  {t('hosted.issue.orderRefAdd')}
                </Button>
              )}
            </div>
          )}

          {lineShown && <TransferLine profile={profile} docType={docType} choice={transferChoice} onChoice={(next) => { setChoice(next); setTransferWriteFailed(false); }} showErrors={tried} disabled={issue.isPending} writeFailed={transferWriteFailed} />}

          {takesPayment && start.fromEntry?.kind !== 'received' && start.fromEntry?.kind !== 'bundle' && (
            <section className="hp-issue-payment" aria-labelledby={`${formId}-payment`}>
              <h3 id={`${formId}-payment`}>{t('hosted.issue.payment')}</h3>
              <SegmentedControl
                ariaLabel={t('hosted.issue.method')}
                value={method}
                options={[
                  { value: 'BANK', label: t('hosted.issue.methods.BANK') },
                  { value: 'CASH', label: t('hosted.issue.methods.CASH') },
                ]}
                onChange={setMethod}
              />
              <Input label={t('hosted.issue.reference')} id={`${formId}-ref`} value={reference} dir="ltr" maxLength={100} onChange={(e) => setReference(e.target.value)} />
              <Input label={t('hosted.issue.receivedOn')} id={`${formId}-received`} type="date" value={receivedOn} max={today} onChange={(e) => setReceivedOn(e.target.value)} />
            </section>
          )}

          {hasPaidPart && (
            <section className="hp-issue-payment" aria-labelledby={`${formId}-paid-part`} data-testid="issue-paid-part">
              <h3 id={`${formId}-paid-part`}>{t('hosted.issue.creditPaid.title', { amount: formatDecimal(paidPart!, currency, language) })}</h3>
              <SegmentedControl
                ariaLabel={t('hosted.issue.creditPaid.choice')}
                value={paidChoice ?? ''}
                options={[
                  { value: 'REFUND', label: t('hosted.issue.creditPaid.refunded') },
                  { value: 'KEEP', label: t('hosted.issue.creditPaid.kept') },
                ]}
                onChange={(value) => setPaidChoice(value as 'REFUND' | 'KEEP')}
              />
              {paidChoice === 'REFUND' && (
                <>
                  <SegmentedControl
                    ariaLabel={t('hosted.issue.method')}
                    value={refundMethod}
                    options={[
                      { value: 'BANK', label: t('hosted.issue.methods.BANK') },
                      { value: 'CASH', label: t('hosted.issue.methods.CASH') },
                    ]}
                    onChange={setRefundMethod}
                  />
                  <Input label={t('hosted.issue.creditPaid.refundedOn')} id={`${formId}-refunded-on`} type="date" value={refundedOn < documentDate ? documentDate : refundedOn} min={documentDate} max={today} onChange={(e) => setRefundedOn(e.target.value)} />
                  <Input label={t('hosted.issue.reference')} id={`${formId}-refund-ref`} value={refundReference} dir="ltr" maxLength={100} onChange={(e) => setRefundReference(e.target.value)} />
                </>
              )}
              {tried && awaitingPaidChoice && <p className="input-error-message">{t('hosted.issue.creditPaid.required')}</p>}
            </section>
          )}

          <Input label={t('hosted.issue.printedNotes')} id={`${formId}-notes`} value={notes} dir="auto" maxLength={500} onChange={(e) => setNotes(e.target.value)} />

          {repeatRowShown && <IssueRepeatRow value={repeat} today={today} onChange={setRepeat} />}

          {manual && (
            <ManualAllocationPanel
              allocation={manual}
              value={allocationInput}
              onChange={setAllocationInput}
              invalid={allocationInvalid}
              inputId={`${formId}-allocation`}
              onChangeAmount={() => document.getElementById(`${formId}-price-0`)?.focus()}
              onOpenLink={() => {
                allocationStep.current.openedLink = true;
              }}
            />
          )}

          {outcomeAsked && (
            <section className="hp-issue-payment hp-issue-why" aria-labelledby={`${formId}-why`} data-testid="issue-quote-why">
              <h3 id={`${formId}-why`}>
                {t('hosted.issue.quote.why')}
                {previewQuote && previewQuote.deltaPercent !== '0.0' && (
                  <>
                    {' · '}
                    <bdi dir="ltr" className="hp-muted" data-testid="issue-quote-delta">
                      {deltaLabel(previewQuote.deltaPercent)}
                    </bdi>
                  </>
                )}
              </h3>
              <SegmentedControl
                ariaLabel={t('hosted.issue.quote.why')}
                value={outcome ?? ''}
                options={(['NEGOTIATED', 'COUNTER_OFFER'] as const).map((value) => ({ value, label: t(`hosted.issue.quote.outcome.${value}`) }))}
                onChange={(value) => setOutcome(value as QuoteOutcome)}
              />
              {tried && !outcome && <p className="input-error-message">{t('hosted.issue.refusals.CONVERT_OUTCOME_REQUIRED')}</p>}
              <Input label={t('hosted.issue.quote.note')} id={`${formId}-outcome-note`} value={outcomeNote} dir="auto" maxLength={QUOTE_NOTE_MAX} onChange={(e) => setOutcomeNote(e.target.value)} />
            </section>
          )}

          {!isDelivery && (
          <dl className="hp-issue-totals" data-testid="issue-totals" aria-live="polite">
            {(!taxTotals || taxTotals.length > 0) && (
              <div>
                <dt>{t('hosted.issue.net')}</dt>
                <dd>{preview.data ? formatDecimal(preview.data.net, currency, language) : '—'}</dd>
              </div>
            )}
            {taxTotals ? (
              taxTotals.map((row) => (
                <div key={row.rateBasisPoints} data-testid={`issue-tax-${row.rateBasisPoints}`}>
                  <dt>{taxLabel(rateText(row.rateBasisPoints))}</dt>
                  <dd>{formatDecimal(row.tax, currency, language)}</dd>
                </div>
              ))
            ) : (
              <div>
                <dt>{t('hosted.issue.vat', { rate: preview.data ? String(preview.data.vatRateBasisPoints / 100) : '' })}</dt>
                <dd>{preview.data ? formatDecimal(preview.data.vat, currency, language) : '—'}</dd>
              </div>
            )}
            <div className="hp-issue-gross">
              <dt>
                {foreign ? t('hosted.issue.fx.grossIn', { currency }) : t('hosted.issue.gross')}
                {currencyShown && <CurrencyPill place="totals" currency={currency} options={issuing} lock={currencyLock} onChange={(next) => changeCurrency(next, 'menu')} onLockedTap={lockedShown} />}
              </dt>
              <dd>{preview.data ? formatDecimal(preview.data.gross, currency, language) : '—'}</dd>
            </div>
          </dl>
          )}
          {countryStays && (
            <p className="hp-muted" data-testid="issue-country-stays">
              {t('hosted.ownTax.countryStays', { country: countryStays })}
            </p>
          )}
          {ratesApply && (
            <ShekelEquivalent
              fx={fx}
              vatRateBasisPoints={preview.data?.vatRateBasisPoints ?? null}
              {...(start.originalNumber !== undefined && docType === 'CREDIT_NOTE' ? { originalNumber: start.originalNumber } : {})}
              rateInForce={ownRate}
              reference={officialRef}
              open={rateOpen}
              onOpenChange={setRateOpen}
              onDraft={setRateDraft}
              onDone={rateDone}
              onUseOfficial={rateUseOfficial}
              onCancel={() => setRateDraft(null)}
              readOnly={!writable}
            />
          )}
          {/* MUT-1617: the details the server still lacks (`fields`) are flagged on the Details step it opens. */}
          {!managed && !taxIdentityRefusal(refusal) && refusal instanceof ApiError && ['ISSUING_SETUP_INCOMPLETE', 'ISSUER_DETAILS_REQUIRED', 'VAT_ID_INVALID'].includes(refusalCode) && (
            <SetupLink profile={profile} step="details" over={nav} onOpen={openSetup}>
              {t('hosted.issue.openSetup')}
            </SetupLink>
          )}
          </fieldset>
        </form>
        </>
      )}
    </Drawer>
    {/* Beside the drawer, never inside its form: closing it is back in the document as it was typed. */}
    {setupOpen === 'business' ? (
      <BusinessDetailsDrawer profileId={profile.id} onClose={closeSetup} />
    ) : (
      setupOpen && <InvoicingSetupDrawer profile={profile} {...(setupOpen === 'first' ? {} : { step: setupOpen })} onClose={closeSetup} />
    )}
    </>
  );
}

type SetupStop = SetupStep | 'business' | 'first';

/**
 * The way to the invoicing setup from inside the form. MUT-2541: with the sidebar on it opens over the form, so the
 * document keeps what was typed; off, it is the link it was. `first`: the setup's own first step still to do.
 */
function SetupLink({ profile, step, over, onOpen, testId, children }: { profile: HostedProfile; step?: SetupStep | 'business'; over: boolean; onOpen: (step: SetupStop) => void; testId?: string; children: ReactNode }) {
  if (over) {
    return (
      <button type="button" className="hp-link-button" onClick={() => onOpen(step ?? 'first')} data-testid={testId}>
        {children}
      </button>
    );
  }
  const refresh = step === 'details' ? { onClick: () => onOpen(step) } : {};
  return (
    <Link className="hp-link" to={step === 'business' ? profilePagePath(profile.id, profile.id, 'details') : `/p/${profile.id}/you/invoicing`} {...(step && step !== 'business' ? { search: { step } } : {})} {...refresh} data-testid={testId}>
      {children}
    </Link>
  );
}

/** MUT-1975: a line differs from the one the conversion started with (the server decides "amended"; this only marks the line). */
/**
 * MUT-2171: the delivery note's number in the footer (`رقم 7`); before the first note ever, Change opens the First number
 * field (the type's starting number, written when the note is issued).
 */
function NoteNumberMeta({ next, changeable, value, onChange, tried }: { next: number; changeable: boolean; value: string | null; onChange: (value: string | null) => void; tried: boolean }) {
  const { t } = useLanguage();
  const shown = value !== null && /^\d+$/.test(value) ? value : String(next);
  return (
    <div className="hp-note-number" data-testid="delivery-note-number">
      <span dir="auto">{t('hosted.deliveryNote.numberMeta', { n: shown })}</span>
      {changeable && value === null && (
        <button type="button" className="hp-link-button" onClick={() => onChange(String(next))} data-testid="delivery-note-number-change">
          {t('hosted.deliveryNote.change')}
        </button>
      )}
      {changeable && value !== null && (
        <Input
          label={t('hosted.deliveryNote.firstNumber')}
          id="hp-note-first-number"
          value={value}
          dir="ltr"
          inputMode="numeric"
          maxLength={9}
          onChange={(e) => onChange(e.target.value.replace(/\D/g, ''))}
          error={tried && !/^[1-9]\d*$/.test(value) ? t('hosted.issue.numberInvalid') : undefined}
        />
      )}
    </div>
  );
}

function lineChanged(line: Line, from: Line | undefined, currency: string): boolean {
  if (!from) return true;
  const same = (a: string, b: string) => a.trim() === b.trim();
  return !same(line.description, from.description) || !same(line.quantity, from.quantity) || money(line.unitPrice, currency) !== money(from.unitPrice, currency) || (money(line.discount || '0', currency) ?? line.discount) !== (money(from.discount || '0', currency) ?? from.discount) || line.kind !== from.kind || (line.pricesIncludeVat ?? null) !== (from.pricesIncludeVat ?? null) || (line.vatExempt ?? false) !== (from.vatExempt ?? false) || basisPointsOf(lineRateText(line) ?? '') !== basisPointsOf(lineRateText(from) ?? '');
}

/** The preview's one-decimal change as a signed whole percent ("−3%"), the minus a real minus sign. */
function deltaLabel(deltaPercent: string): string {
  const negative = deltaPercent.startsWith('-');
  const digits = deltaPercent.replace('-', '');
  const whole = digits.endsWith('.0') ? digits.slice(0, -2) : digits;
  return `${negative ? '\u2212' : '+'}${whole}%`;
}

/**
 * MUT-1975 (wireframe A, step 4): How much of the quote this document covers: All, a percent or an amount (one field),
 * and what would remain after it. A share refusal shows under the field, never in the banner.
 */
function QuoteShareField({ id, value, onChange, currency, invalid, refusal, remainingAfter }: { id: string; value: ShareInput; onChange: (next: ShareInput) => void; currency: Currency; invalid: boolean; refusal: ApiError | null; remainingAfter: string | null }) {
  const { t, language } = useLanguage();
  const remaining = refusal ? (refusal.details as { remaining?: unknown } | null)?.remaining : undefined;
  const error = refusal
    ? issueRefusalCodeOf(refusal) === 'SHARE_EXCEEDS_REMAINING'
      ? t('hosted.issue.refusals.SHARE_EXCEEDS_REMAINING', { amount: typeof remaining === 'string' ? formatDecimal(remaining, currency, language) : '' })
      : t('hosted.issue.refusals.SHARE_INVALID')
    : invalid
      ? t('hosted.issue.refusals.SHARE_INVALID')
      : undefined;
  const field = value.mode === 'PERCENT' ? 'percent' : 'amount';
  return (
    <div className="hp-issue-field" data-testid="issue-quote-share">
      <span id={`${id}-label`} className="hp-issue-label">
        {t('hosted.issue.quote.howMuch')}
      </span>
      <SegmentedControl labelledBy={`${id}-label`} value={value.mode} options={(['FULL', 'PERCENT', 'AMOUNT'] as const).map((mode) => ({ value: mode, label: t(`hosted.issue.quote.share.${mode}`) }))} onChange={(mode) => onChange({ ...value, mode })} />
      {value.mode === 'FULL' ? (
        error && <p className="input-error-message">{error}</p>
      ) : (
        <Input label={t(`hosted.issue.quote.share.${value.mode}`)} id={`${id}-${field}`} value={value[field]} dir="ltr" inputMode="decimal" onChange={(e) => onChange({ ...value, [field]: e.target.value })} error={error} data-testid="issue-quote-share-value" />
      )}
      {remainingAfter !== null && (
        <p className="hp-muted" data-testid="issue-quote-remaining-after">
          {t('hosted.issue.quote.remainingAfter', { amount: formatDecimal(remainingAfter, currency, language) })}
        </p>
      )}
    </div>
  );
}

/** The transfer a similar document starts with (MUT-1584 passes it): the printed account, none, another account with its details typed again, or details alone. */
function startChoiceOf(start: IssueDocumentRequest['transfer'], accounts: readonly import('../api/client').PaymentAccount[], printed: import('../api/client').PaymentAccount | null, profile: HostedProfile): TransferChoice {
  if (start === undefined) return { kind: 'printed' };
  if (start === null) return { kind: 'none' };
  const details = start.details;
  const form = (bank: string, bankName: string) => transferFormFor(profile, { ...EMPTY_TRANSFER_FORM, bank, bankName, branch: details?.branchCode ?? '', account: details?.accountNumber ?? '', holder: details?.holderName ?? profile.name, iban: details?.iban ?? '' });
  const account = start.paymentAccountId ? accounts.find((a) => a.id === start.paymentAccountId) : undefined;
  if (account && printed && account.id === printed.id) return { kind: 'printed', ...(start.iban !== undefined ? { iban: start.iban } : {}) };
  if (account && details) return { kind: 'other', accountId: account.id, form: form(account.bankCode ?? OTHER_BANK, account.bankName ?? ''), printNext: false };
  if (details) return { kind: 'added', form: form(details.bankCode ?? (details.bankName ? OTHER_BANK : ''), details.bankName ?? ''), saveNext: false };
  return { kind: 'printed' };
}

/** The server's refusals the person can act on, in words; anything else is the general failure. */
/**
 * MUT-1967 (MUT-1951, ADR-555): one line before Issue when no allocation number will be requested: the client has no
 * number, or there is no client. Add number opens the client's form on its number. Information only; Issue stays.
 */
function AllocationSkippedLine({ reason, onAddNumber }: { reason: 'CUSTOMER_NO_NUMBER' | 'NO_CUSTOMER'; onAddNumber: (() => void) | null }) {
  const { t } = useLanguage();
  return (
    <p className="hp-issue-allocation-skipped" role="status" data-testid="issue-allocation-skipped">
      <InfoIcon className="hp-banner-icon" />
      <span>{t(reason === 'NO_CUSTOMER' ? 'hosted.issue.allocationSkipped.noCustomer' : 'hosted.issue.allocationSkipped.noNumber')}</span>
      {onAddNumber && reason === 'CUSTOMER_NO_NUMBER' && (
        <Button type="button" variant="ghost" size="sm" onClick={onAddNumber} data-testid="issue-allocation-add-number">
          {t('hosted.issue.allocationSkipped.addNumber')}
        </Button>
      )}
    </p>
  );
}

/**
 * MUT-733 (wireframe mut-733 "use" A): a paid plan's documents line by Issue: nothing below 80%; "41 of 50 documents
 * this month" from 80%; butter with Upgrade to <next plan> from 90% (none on Firm); during the gift "No limit until …".
 */
function PaidDocumentsLine({ usage, canUpgrade }: { usage: PlanUsage; canUpgrade: boolean }) {
  const { t, language } = useLanguage();
  const meter = usage.documents;
  if (meter.graceUntil) {
    return (
      <p className="hp-issue-usage" data-paid="" data-level="grace" data-testid="issue-usage">
        {t('hosted.billing.usage.graceUntil', { date: formatInstant(meter.graceUntil, language) })}
      </p>
    );
  }
  if (meter.level === 'ok') return null;
  const next = canUpgrade ? nextPlanOf(usage.plan) : null;
  return (
    <p className="hp-issue-usage" data-paid="" data-level={meter.level} data-testid="issue-usage">
      {t('hosted.billing.usage.thisMonth', { usage: t('hosted.billing.usage.documents', { used: String(meter.used), cap: String(meter.limit) }) })}
      {meterWarns(meter) && next && (
        <>
          {' · '}
          <UpgradeTo plan={next} asLink />
        </>
      )}
    </p>
  );
}

/**
 * MUT-731 (wireframe 7): the documents meter speaks where it's used, in the Issue drawer's footer: "1 of 3 documents
 * this month" at ok, then what's left (butter), with Upgrade to Solo from 90%.
 */
function DocumentsLeftLine({ meter, canUpgrade }: { meter: StarterMeter; canUpgrade: boolean }) {
  const { t } = useLanguage();
  return (
    <p className="hp-issue-usage" data-level={meter.level} data-testid="issue-usage">
      {meter.level === 'ok' ? t('hosted.billing.usage.thisMonth', { usage: t('hosted.billing.usage.documents', { used: String(meter.used), cap: String(meter.limit) }) }) : <LeftLine meter={meter} />}
      {(meter.level === 'nudge' || meter.level === 'at_cap') && canUpgrade && (
        <>
          {' · '}
          <UpgradeToSolo asLink />
        </>
      )}
    </p>
  );
}
