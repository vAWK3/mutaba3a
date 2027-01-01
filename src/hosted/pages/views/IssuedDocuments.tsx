import { useHistoryBack } from '../../components/useHistoryBack';
import { RecordQuestionSection } from '../../inquiries/RecordQuestionSection';
import { HOSTED_CURRENCIES } from '../../format/currencies';
import { buyerName } from '../../data/buyerName';
import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from '@tanstack/react-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Badge } from '../../../components/ui/Badge';
import { Button } from '../../../components/ui/Button';
import { Input } from '../../../components/ui/Input';
import { getDirection, useLanguage } from '../../../lib/i18n/core';
import { ApiError, api, type Currency, type HostedProfile, type IssuedDocType, type IssuedDocument } from '../../api/client';
import { useDocumentsDue } from '../../data/documentsDueQueries';
import { LEDGER_PERIODS, type DocumentsListSearch, type LedgerPeriod } from '../../data/filters';
import { IssuedDocumentsTable } from './IssuedDocumentsTable';
import { lastDocumentsList } from '../../data/documentsListMemory';
import { periodRange } from '../../data/statementQueries';
import { PaymentsOnInvoice } from '../../components/PaymentsOnInvoice';
import { IssueDocumentDrawer, type IssueStart } from '../../components/IssueDocumentDrawer';
import { RecordPaymentDrawer } from '../../components/RecordPaymentDrawer';
import { Skeleton } from '../../components/QueryView';
import { useToast } from '../../components/Toast';
import { SectionTabs } from '../../components/SectionTabs';
import { issuedKey, openPdf, printPdfBlob, useCancelPaymentRequest, viewPdfInTab, useIssuedDocument } from '../../data/issuedQueries';
import { useIssuer } from '../../data/issuingQueries';
import { useCustomer } from '../../data/queries';
import { issuesElsewhere, useIssuingSetup } from '../../data/issuingQueries';
import { formatDecimal } from '../../format/DecimalAmount';
import { formatDay, formatInstant } from '../../format/dates';
import { useCanIssue } from '../../data/issuingAccess';
import { profileKey, useMeOrNull } from '../../session/me';
import { useAttemptKey } from '../../data/attemptKey';
import { parseAmountToMinor } from '../../../lib/utils';
import { isoExponent, minorDigitsToDecimal } from '../../lib/receiptSuggestion';
import { GuideButton } from '../../components/GuideButton';
import { PdfPages } from '../../components/PdfPages';
import { IssuedStatusLine } from '../../components/IssuedStatusLine';
import { IssuedActionBar } from '../../components/IssuedActionBar';
import { AllocationDrawer } from '../../components/allocation/AllocationDrawer';
import { AllocationNoticeDrawer } from '../../components/allocation/AllocationNoticeDrawer';
import { CopyChoiceMenu } from '../../components/CopyChoiceMenu';
import { useMissingAllocations, type CopyChoice } from '../../data/afterIssue';
import { ChevronIcon } from '../../../components/icons/generated/ChevronIcon';
import { useDownloadFlow } from '../../data/useDownloadFlow';
import { SendDocumentDrawer } from '../../components/SendDocumentDrawer';
import { trackSendAfterIssueClosed, trackSendAfterIssueOpened } from '../../analytics/documentSent';
import { trackIssuedDocumentAction } from '../../analytics/issuedDocumentAction';
import { formatInstantTime, todayInZone } from '../../format/dates';
import { IssuedDocumentLayout } from './IssuedDocumentLayout';
import { mainActionOf, menuOf, NEEDS_SERVER, type ActionId } from './issuedActions';
import { deliveryOf, statusOf } from './issuedStatus';
import { DocIssuedArt, DocTypeIcon } from './docTypeIcons';
import { documentTabs } from './issuedTabs';
import { DocumentHistory } from './issued/DocumentHistory';
import { DocumentNotes } from './issued/DocumentNotes';
import { DeliveryNoteMonthLine } from './issued/DeliveryNoteMonthLine';
import { DeliveryNoteCancelledLine, DeliveryNoteCancelPanel, DeliveryNoteMarkLine, DeliveryNoteQuantities, DeliveryNoteStatusLine } from './issued/DeliveryNoteBlock';
import { startFromNote } from '../income/startFromNote';
import { usePortalNav } from '../../session/features';
import { typeOffered } from '../../data/documentTypes';
import { issuableTypesOf } from '../../data/issueFirst';
import { useIssuingRules } from '../../data/issuingRules';
import { carriedRate, creditRateOf } from '../../data/ownTax';
import { FromQuoteFact, QuoteCancelledLine, QuoteCancelPanel, QuoteConversions } from './issued/QuoteBlock';
import { QuoteAcceptBlock } from './issued/QuoteAcceptBlock';
import { QuoteRounds } from '../quotes/QuoteRounds';
import { ReplacedRound } from '../quotes/ReplacedRound';
import { deliverFirstStart, newRoundStart } from '../quotes/quotesRules';
import { useQuotesPlace } from '../../data/quotePlaceQueries';
import { RepeatBlock } from '../../components/repeat/RepeatBlock';
import { repeatOn } from '../../data/repeatRules';
import { stateLabel } from '../../components/stateLabel';
import { quoteAcceptOn, quotesOn } from '../../data/quotes';
import { ChainRows, LinkedDocuments } from './issued/LinkedDocuments';
import { LinkedPapers } from '../../components/linked/LinkedPapers';
import { useLinkedPapersOn } from '../../data/linkedPapersQueries';
import { NextStep } from './issued/NextStep';
import { stepStart, stepText, typeProp, type FlowStep } from './issued/documentFlow';
import { useWideRail } from './issued/useWideRail';
import { trackPortal } from '../../analytics/portalAnalytics';
import { trackDocumentHistoryOpened } from '../../analytics/documentHistory';
import { AddedLine } from '../../components/AddedLine';

/**
 * MUT-570: issued documents in the portal. Documents gets two tabs where issuing is on for the profile: Issued (this
 * page) and Files (the attachments page). One primary action, Issue a document; each row opens the document's page.
 * Nothing about an issued document changes after it is issued: its page offers what comes next (a receipt for what's
 * still owed, a credit note, a similar document) and its PDF.
 */

// MUT-662: the number as shown (PR-0007 for a payment request).
const docTitle = (t: (key: string) => string, doc: Pick<IssuedDocument, 'docType' | 'number' | 'displayNumber'>) => `${t(`hosted.issue.types.${doc.docType}`)} ${doc.displayNumber ?? doc.number}`;

/** MUT-662: how much of a request is covered, a whole percent, from the decimal strings (no floats). */
const minorOf = (amount: string) => BigInt(amount.replace('.', ''));
const coveredPercent = (covered: string, gross: string) => {
  const total = minorOf(gross);
  return total === 0n ? '0' : ((minorOf(covered) * 100n) / total).toString();
};

/** MUT-662: a payment request's status; tax documents read "Issued". */
const STATUS_BADGE = { UNPAID: 'unpaid', PARTLY_PAID: 'warning', PAID: 'paid', CANCELLED: 'neutral' } as const;
function DocStatus({ doc }: { doc: IssuedDocument }) {
  const { t } = useLanguage();
  const status = doc.paymentRequest?.status;
  if (!status) return <span className="hp-muted">{t('hosted.issue.paymentRequest.issued')}</span>;
  return (
    <Badge variant={STATUS_BADGE[status]} size="sm" data-testid="issued-status">
      {t(`hosted.issue.paymentRequest.status.${status}`)}
    </Badge>
  );
}

/**
 * The issued documents. On a client's Documents tab (`customerId`) it is the client's own list; otherwise it is Income's
 * Documents view (MUT-1413), whose header and New document button are Income's.
 */
export function IssuedDocumentsPage({ profile, customerId, search, setSearch }: { profile: HostedProfile; customerId?: string; search?: DocumentsListSearch; setSearch?: (next: DocumentsListSearch) => void }) {
  const { t } = useLanguage();
  const navigate = useNavigate();
  const setup = useIssuingSetup(profile.id);
  // MUT-664: on a client's Documents tab, filters by type, currency and period.
  const [docType, setDocType] = useState<IssuedDocType | ''>('');
  const [currency, setCurrency] = useState<Currency | ''>('');
  const [period, setPeriod] = useState<LedgerPeriod>('all');
  const base = customerId ? { ...(docType ? { docType } : {}), ...(currency ? { currency } : {}), ...periodRange(period) } : {};
  // MUT-1594: the list's own state (chip, Not sent, search, sort, month) lives in the URL when the page gives it; alone it keeps it here.
  const [local, setLocal] = useState<DocumentsListSearch>({});
  const current = setSearch ? (search ?? {}) : local;
  const change = (next: Partial<DocumentsListSearch>) => {
    const merged = Object.fromEntries(Object.entries({ ...current, ...next }).filter(([, v]) => v !== undefined)) as DocumentsListSearch;
    (setSearch ?? setLocal)(merged);
  };
  const due = useDocumentsDue(profile.id, 'to-issue', 0, !!customerId && !!setup.data);
  const dueHere = customerId ? (due.data?.groups.find((g) => g.customerId === customerId)?.items.length ?? 0) : 0;
  const writable = useCanIssue(profile);
  const features = useMeOrNull()?.user.features;
  const canSend = features?.includes('document_send') === true && writable;
  // MUT-1975: the Quotes filter (Income › Documents) and the client tab's Quote type, while /v1/me names quotes.
  const quotesFeature = quotesOn(features);
  // MUT-1296 (Q5): the history stays (open, PDF, cancel, credit note); New document and its guide go while the profile
  // issues its invoices in another system.
  const elsewhere = issuesElsewhere(profile);
  const [drawer, setDrawer] = useState<IssueStart | null>(null);
  if (setup.error instanceof ApiError && setup.error.status === 404) return null;

  return (
    <section className="hp-issued" aria-labelledby="hp-issued-title">
      {/* Income's own chips carry To issue; here only Issued and Files */}
      {!customerId && <SectionTabs {...documentTabs(profile.id, t, { toIssue: false })} />}
      <div className="hp-issued-head">
        <h2 id="hp-issued-title">{t('hosted.issue.listTitle')}</h2>
        {dueHere > 0 && (
          <Link className="hp-link" to={`/p/${profile.id}/owed`} search={{ view: 'to-issue' }} data-testid="client-docs-due">
            {t('hosted.client.documentsTab.toIssue', { count: String(dueHere) })}
          </Link>
        )}
        {writable && !elsewhere && customerId && (
          <Button onClick={() => setDrawer({ customerId, from: 'customer_page' })} data-testid="issue-open">
            {t('hosted.issue.forThisClient')}
          </Button>
        )}
      </div>
      {customerId && <DeliveryNoteMonthLine profile={profile} customerId={customerId} />}
      {customerId && (
        <div className="hp-ledger-controls" data-testid="client-docs-filters">
          <select aria-label={t('hosted.client.documentsTab.type')} value={docType} onChange={(e) => setDocType(e.target.value as IssuedDocType | '')}>
            <option value="">{t('hosted.client.documentsTab.allTypes')}</option>
            {([...(['TAX_INVOICE', 'TAX_INVOICE_RECEIPT', 'RECEIPT', 'CREDIT_NOTE', 'PAYMENT_REQUEST'] as const), ...(quotesFeature ? (['QUOTE'] as const) : [])] as IssuedDocType[]).map((type) => (
              <option key={type} value={type}>
                {t(`hosted.issue.types.${type}`)}
              </option>
            ))}
          </select>
          <select aria-label={t('hosted.client.documentsTab.currency')} value={currency} onChange={(e) => setCurrency(e.target.value as Currency | '')}>
            <option value="">{t('hosted.client.documentsTab.allCurrencies')}</option>
            {(['ILS', 'USD', 'EUR', 'JOD', 'GBP', 'EGP', 'LBP', 'KWD'] as const).filter((c) => HOSTED_CURRENCIES.includes(c)).map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
          <select aria-label={t('hosted.ledger.period')} value={period} onChange={(e) => setPeriod(e.target.value as LedgerPeriod)}>
            {LEDGER_PERIODS.map((p) => (
              <option key={p} value={p}>
                {t(`hosted.ledger.periods.${p}`)}
              </option>
            ))}
          </select>
        </div>
      )}
      <IssuedDocumentsTable
        profile={profile}
        customerId={customerId}
        base={base}
        search={current}
        change={change}
        canSend={canSend}
        onIssue={writable && !elsewhere ? () => setDrawer(customerId ? { customerId } : {}) : undefined}
        emptyExtra={!elsewhere ? <GuideButton guide="issue-first-invoice" label={t('hosted.issue.guide')} /> : undefined}
        docHref={(doc) => `/p/${profile.id}/documents/issued/${doc.id}`}
        renderDocument={(id) => <IssuedDocumentPage key={id} profile={profile} documentId={id} justIssued={false} embedded />}
      />
      {drawer && (
        <IssueDocumentDrawer
          profile={profile}
          start={drawer}
          onClose={() => setDrawer(null)}
          onIssued={(doc) => {
            setDrawer(null);
            void navigate({ to: `/p/${profile.id}/documents/issued/${doc.id}`, search: { issued: true } });
          }}
        />
      )}
    </section>
  );
}

const SEND_AFTER_ISSUE_KEY = 'mtb3a.send-after-issue.';
/** The tab remembers which document already had its Send drawer opened for it, so a reload of the issued page doesn't open it again. */
function sendAfterIssueSeen(documentId: string): boolean {
  try {
    return window.sessionStorage.getItem(SEND_AFTER_ISSUE_KEY + documentId) !== null;
  } catch {
    return false;
  }
}
function rememberSendAfterIssue(documentId: string): void {
  try {
    window.sessionStorage.setItem(SEND_AFTER_ISSUE_KEY + documentId, '1');
  } catch {
    // Private window: the drawer may open again on a reload; nothing else depends on it.
  }
}

/** One issued document: the PDF, what's still owed, and what can follow it. It never changes. */
export function IssuedDocumentPage({ profile, documentId, justIssued, embedded = false }: { profile: HostedProfile; documentId: string; justIssued: boolean; /** In the list's panel: no back link (the panel closes). */ embedded?: boolean }) {
  // MUT-2553: a document just issued goes to the list: Back over history would reopen the form that made it.
  const historyBack = useHistoryBack();
  const back = justIssued ? null : historyBack;
  const { t, language } = useLanguage();
  const navigate = useNavigate();
  const doc = useIssuedDocument(profile.id, documentId);
  // MUT-2799, MUT-2800: the choice of copy and a missing allocation number, before this document leaves.
  const leave = useRef<{ download: (mark?: CopyChoice) => void; send: () => void }>({ download: () => undefined, send: () => undefined });
  const flow = useDownloadFlow({ profileId: profile.id, request: { ids: [documentId] }, download: (mark) => leave.current.download(mark), send: () => leave.current.send() });
  const missing = useMissingAllocations(profile.id, doc.data?.allocationNumberMissing === true);
  const [addingNumber, setAddingNumber] = useState(false);
  const receivableId = doc.data?.receivableId ?? null;
  const owed = useQuery({
    queryKey: profileKey(profile.id, 'receivable', receivableId ?? ''),
    queryFn: () => api.receivable(profile.id, receivableId!),
    enabled: !!receivableId,
  });
  const writable = useCanIssue(profile);
  const acceptOn = quoteAcceptOn(useMeOrNull()?.user.features);
  const repeatFeature = repeatOn(useMeOrNull()?.user.features);
  const [drawer, setDrawer] = useState<IssueStart | null>(null);
  const [busy, setBusy] = useState(false);
  const attempt = useAttemptKey();
  const toast = useToast();
  const issuer = useIssuer(profile.id);
  const cancel = useCancelPaymentRequest(profile.id);
  const cancelAttempt = useAttemptKey();
  const [cancelOpen, setCancelOpen] = useState(false);
  const [cancelReason, setCancelReason] = useState('');
  const [paying, setPaying] = useState(false);
  // MUT-1975: Cancel quote opens in place under the title.
  const [quoteCancelOpen, setQuoteCancelOpen] = useState(false);
  const papersOn = useLinkedPapersOn();
  const queryClient = useQueryClient();
  // MUT-2171: a delivery note's cancel panel, and whether its Document types switch still offers the type (Issue a similar document).
  const [noteCancelOpen, setNoteCancelOpen] = useState(false);
  const portalNav = usePortalNav();
  const issuingRules = useIssuingRules(profile.id);
  // MUT-1589: the new page (PDF first, a status line, a Delivery fact) behind the DOCUMENT_ACTIONS switch.
  const statusRef = useRef<HTMLParagraphElement>(null);
  const documentActions = useMeOrNull()?.user.features.includes('document_actions') === true;
  // MUT-1411 (DOCUMENT_SEND): Send is on the new page only, for who may issue (the server names the feature only when it can mail).
  // MUT-2545 (ADR-764, portal_nav): a quote's own page leads with its rounds; the server's steps lead every other document.
  const roundsOn = useQuotesPlace(profile) && doc.data?.docType === 'QUOTE' && doc.data.quoteRound !== undefined;
  // MUT-2545: a quote's list is Quotes, never Income.
  const listLink = roundsOn ? { to: `/p/${profile.id}/quotes` } : { to: `/p/${profile.id}/owed`, search: { ...lastDocumentsList(profile.id), view: 'documents' } as never };
  const documentSend = useMeOrNull()?.user.features.includes('document_send') === true;
  const canSend = documentActions && documentSend && writable;
  const [sending, setSending] = useState(false);
  // MUT-1909: the History row opens in place; the Delivery fact's link opens it too. Counted once per page view.
  const [historyOpen, setHistoryOpen] = useState(false);
  const historyCounted = useRef(false);
  const historyBox = useRef<HTMLDivElement>(null);
  const customerId = doc.data?.customerId ?? null;
  const sendCustomer = useCustomer(profile.id, customerId ?? '', canSend && customerId !== null);
  // MUT-1582: with the profile's "Offer to email after issuing" on, arriving from issuing opens the Send drawer by itself, once:
  // this page's own first Send prompt (never a second ask), not again on a reload, and closing it sends nothing.
  const [autoSend, setAutoSend] = useState<'waiting' | 'opened' | 'done'>('waiting');
  const autoReady = autoSend === 'waiting' && justIssued && canSend && profile.offerSendAfterIssue === true && doc.data?.delivery.state === 'NOT_SENT' && (customerId === null || !sendCustomer.isLoading);
  if (autoReady) {
    const alreadyOpened = sendAfterIssueSeen(documentId);
    setAutoSend(alreadyOpened ? 'done' : 'opened');
    if (!alreadyOpened) {
      rememberSendAfterIssue(documentId);
      setSending(true);
      trackSendAfterIssueOpened();
    }
  }
  // MUT-2142: the steps and the chain are the server's (DOCUMENT_FLOW); absent, the page is as it was. Counted once per view.
  const flowShown = useRef('');
  const wideRail = useWideRail();
  const flowDoc = doc.data;
  const flowMain = flowDoc?.nextSteps?.main ?? null;
  const dealer = issuer.data?.dealerType?.toLowerCase();
  useEffect(() => {
    if (!flowDoc || !flowMain || roundsOn || !writable || issuesElsewhere(profile) || (dealer !== 'licensed' && dealer !== 'exempt' && dealer !== 'company' && dealer !== 'nonprofit')) return;
    const key = `${flowDoc.id}|${flowMain.action}|${flowMain.docType}`;
    if (flowShown.current === key) return;
    flowShown.current = key;
    void trackPortal('document_next_step_shown', { from_type: typeProp(flowDoc.docType), to_type: typeProp(flowMain.docType), others_count: flowDoc.nextSteps?.others.filter(Boolean).length ?? 0, business_type: dealer });
  }, [flowDoc, flowMain, roundsOn, writable, profile, dealer]);
  const stateKey = doc.data ? `${doc.data.settlement}|${doc.data.outstanding}|${doc.data.delivery.state}` : '';
  const [seenState, setSeenState] = useState(stateKey);
  const [stateChanged, setStateChanged] = useState(false);
  if (seenState !== stateKey) {
    setSeenState(stateKey);
    if (seenState !== '') setStateChanged(true);
  }
  if (doc.error) return <p className="hp-muted" role="alert">{t('hosted.issue.notFound')}</p>;
  if (!doc.data) return <Skeleton />;
  const d = doc.data;
  const outstanding = owed.data?.outstanding ?? null;
  // MUT-1868: a USD, EUR or JOD document's figures read in its own currency (JOD has 3 decimals).
  const docCurrency = d.currency as Currency;
  const exponent = isoExponent(d.currency) ?? 2;
  const zero = minorDigitsToDecimal('0', exponent);
  const owing = outstanding !== null && outstanding !== zero;
  // Each line keeps its own VAT basis: whether its price included VAT, and whether it was exempt (review fix).
  const lines = d.lines.map((l) => ({
    description: l.description,
    kind: (l.kind === 'GOODS' ? 'GOODS' : 'SERVICE') as 'GOODS' | 'SERVICE',
    quantity: l.quantity,
    unitPrice: l.unitPrice,
    discount: l.discount === zero ? '' : l.discount,
    pricesIncludeVat: l.pricesIncludeVat,
    ...(l.vatRateBasisPoints === 0 ? { vatExempt: true } : {}),
    ...carriedRate(l.vatRateBasisPoints),
  }));
  // MUT-643: a 305 or 320 whose Owed it owns may be credited up to what credit notes haven't covered yet, paid or not
  // (the drawer then asks what happened to the paid part). Any other original credits only what is still owed.
  const ownsOwed = owed.data?.origin === 'ISSUED_DOCUMENT' && owed.data.originId === d.id;
  // MUT-2194: a tax invoice for a receipt or a transaction invoice has no Owed of its own: the server's step says how much.
  const creditStep = d.receivableId ? undefined : d.nextSteps?.others.find((step) => step?.docType === 'CREDIT_NOTE' && step.appliesToDocumentId === d.id);
  const uncredited = ownsOwed ? minorDigitsToDecimal(String(parseAmountToMinor(d.gross, docCurrency) - parseAmountToMinor(owed.data!.credited, docCurrency)), exponent) : owing ? outstanding! : (creditStep?.amount ?? zero);
  const canCredit = (d.docType === 'TAX_INVOICE' || d.docType === 'TAX_INVOICE_RECEIPT') && uncredited !== zero && !uncredited.startsWith('-');
  // It starts at what is still owed while something is (as before MUT-643), else at all that credit notes haven't
  // covered; the amount may be raised up to that (the drawer then asks about the paid part). The whole document while
  // that is all of it; else one line for the amount, VAT included.
  const creditable = owing ? outstanding! : uncredited;
  const partly = creditable !== d.gross;
  const creditLines = partly
    ? [{ description: t('hosted.issue.creditLine', { document: docTitle(t, d) }), kind: 'SERVICE' as const, quantity: '1', unitPrice: creditable, discount: '', pricesIncludeVat: true, ...(d.lines.every((l) => l.vatRateBasisPoints === 0) ? { vatExempt: true } : {}), ...creditRateOf(d.lines) }]
    : lines;
  const pdf = async (produce: boolean, mark?: CopyChoice) => {
    setBusy(true);
    try {
      if (produce) {
        const file = await api.producePdf(profile.id, d.id, attempt.keyFor({ document: d.id, ...(mark ? { mark } : {}) }), mark);
        // Where there is a choice of copy, the file's name says which this is.
        const word = flow.check?.allocation && file.mark ? t(file.mark === 'CERTIFIED_COPY' ? 'hosted.copies.certified' : file.mark === 'ORIGINAL' ? 'hosted.issue.history.mark.original' : 'hosted.issue.history.mark.copy') : null;
        openPdf(file, `${docTitle(t, d)}${word ? ` - ${word}` : ''}.pdf`);
        attempt.succeeded();
        void queryClient.invalidateQueries({ queryKey: issuedKey(profile.id) });
      } else {
        await viewPdfInTab(() => api.viewPdf(profile.id, d.id), { title: docTitle(t, d), loadingLabel: t('common.loading'), dir: getDirection(language) });
      }
    } catch {
      toast(t('hosted.issue.pdfFailed'));
    } finally {
      setBusy(false);
    }
  };

  leave.current = { download: (mark) => void pdf(true, mark), send: () => setSending(true) };
  // MUT-2800: until the original goes out, the button says it is the original that will (where the country asks).
  const originalOwed = !!flow.check?.allocation && (flow.check.copies?.original ?? 0) > 0;
  const choiceMenu = flow.asking && flow.check?.copies ? <CopyChoiceMenu copies={flow.check.copies} timeZone={profile.timezone} onPick={flow.pick} onClose={flow.closeAsk} /> : null;
  const addingItem = addingNumber ? missing.data?.items.find((item) => item.id === d.id) : undefined;
  const allocationLine = (d.allocationNumberMissing || d.addedAllocationNumber) && (
    <div className="hp-alloc-state" data-testid="issued-allocation">
      {d.allocationNumberMissing ? (
        <>
          <Badge variant="warning" size="sm">
            {t('hosted.expenses.allocation.badge')}
          </Badge>
          {writable && (
            <Button type="button" variant="secondary" size="sm" onClick={() => setAddingNumber(true)} data-testid="issued-add-number">
              {t('hosted.copies.addNumber')}
            </Button>
          )}
        </>
      ) : (
        <Badge variant="neutral" size="sm">
          {t('hosted.issue.allocationNumber')} <bdi dir="ltr">{d.addedAllocationNumber}</bdi>
        </Badge>
      )}
    </div>
  );
  const allocationDrawers = (
    <>
      <AllocationNoticeDrawer profileId={profile.id} flow={flow} count={1} />
      {addingItem && <AllocationDrawer profileId={profile.id} item={addingItem} requestUrl={missing.data?.requestUrl ?? null} onClose={() => setAddingNumber(false)} />}
    </>
  );

  if (documentActions) {
    const cur = d.currency as Currency;
    const status = statusOf(d, todayInZone(profile.timezone));
    const delivery = deliveryOf(d, canSend);
    const label = t('hosted.issue.pdf.label', { document: docTitle(t, d) });
    const flowOn = d.nextSteps !== undefined && writable && !issuesElsewhere(profile);
    const ctx = { canIssue: writable, canSend, canRecordPayment: writable && !issuesElsewhere(profile) && !!d.receivableId, online: typeof navigator === 'undefined' || navigator.onLine !== false, canCredit: canCredit && !!d.settlement, canConvert: writable && !issuesElsewhere(profile), typeOffered: typeOffered(issuingRules.data, d.docType), flow: flowOn && !roundsOn, rounds: roundsOn, canDeliver: issuableTypesOf(issuingRules.data, issuer.data?.dealerType).includes('DELIVERY_NOTE') };
    // MUT-1975: a conversion opens the issue drawer from convert-start; the client and the currency are the quote's.
    const openDocument = (id: string) => void navigate(embedded ? { to: '.', search: ((prev: Record<string, unknown>) => ({ ...prev, doc: id })) as never } : { to: `/p/${profile.id}/documents/issued/${id}` });
    const convertStart = (): IssueStart | null =>
      d.quote
        ? {
            customerId: d.customerId ?? undefined,
            currency: d.currency,
            quote: { id: d.id, displayNumber: d.displayNumber, documentDate: d.documentDate, expired: d.quote.expired, liveConversions: d.quote.conversions.filter((c) => c.live).length, remaining: d.quote.remaining },
          }
        : null;
    const validDays = d.validUntil ? Math.round((Date.parse(`${d.validUntil}T00:00:00Z`) - Date.parse(`${d.documentDate}T00:00:00Z`)) / 86_400_000) : undefined;
    const mainId = mainActionOf(d, ctx);
    const creditStart = (): IssueStart => ({ docType: 'CREDIT_NOTE', customerId: d.customerId ?? undefined, originalId: d.id, originalNumber: d.displayNumber ?? String(d.number), currency: d.currency, lines: creditLines, pricesIncludeVat: partly ? true : d.pricesIncludeVat });
    // MUT-2142: the server's steps. Send leads while the document has not gone out; the step then leads Actions. The page decides no step.
    const steps = ctx.flow && ctx.canIssue ? d.nextSteps : undefined;
    const mainStep: FlowStep | null = steps && mainId !== 'send' ? steps.main : null;
    const menuSteps: FlowStep[] = steps ? [...(mainId === 'send' && steps.main ? [steps.main] : []), ...steps.others.filter((step): step is FlowStep => step !== null)] : [];
    const takeStep = (step: FlowStep, main: boolean, via: 'bar' | 'menu') => {
      void trackPortal('document_next_step_taken', { from_type: typeProp(d.docType), to_type: typeProp(step.docType), action: step.action.toLowerCase(), main, via });
      const opening = stepStart(d, step, { t, from: via === 'bar' ? 'next_step' : 'document_menu', quoteStart: () => { const start = convertStart(); return start ? { ...start, validDays } : null; }, creditStart });
      if (opening === 'record_payment') setPaying(true);
      else if (opening) setDrawer(opening);
    };
    const stepLabelOf = (step: FlowStep) => stepText(step, t, formatDecimal(step.amount, step.currency as Currency, language));
    const openLinked = (item: { id: string; docType: IssuedDocType }, position: number) => {
      void trackPortal('document_chain_opened', { from_type: typeProp(d.docType), to_type: typeProp(item.docType), position });
      openDocument(item.id);
    };
    // MUT-2178 (ADR-643): with LINKED_PAPERS on the list also holds outside papers and the Link a document row.
    const chain = d.chain && d.chain.length >= 2 ? d.chain : [];
    const linked =
      papersOn && d.papers !== undefined ? (
        <LinkedPapers
          profileId={profile.id}
          target={{ type: 'issued', id: d.id }}
          rows={d.papers.map((p) => ({ key: `PAPER:${p.id}`, row: 'paper' as const, kind: p.kind, number: p.number, date: p.date, fileType: p.fileType, fileId: p.id }))}
          leadRows={chain.length > 0 ? <ChainRows chain={chain} onOpen={openLinked} /> : undefined}
          leadCount={Math.max(0, chain.length - 1)}
          context={{ creditsOn: false, billOpen: false, waiting: [], expenseNeedsReceipt: false }}
          canWrite={ctx.canIssue}
          onReread={() => void queryClient.invalidateQueries({ queryKey: issuedKey(profile.id) })}
        />
      ) : flowOn ? (
        <LinkedDocuments chain={d.chain} onOpen={openLinked} />
      ) : null;
    const openHistory = (via: 'delivery' | 'row') => {
      if (!historyCounted.current) {
        historyCounted.current = true;
        trackDocumentHistoryOpened(d.docType, embedded ? 'panel' : 'page', via);
      }
      setHistoryOpen(true);
      // R5: from the Delivery fact the rail scrolls so the History row's top is in view, only when it was below the fold.
      if (via === 'delivery') {
        window.requestAnimationFrame(() => {
          const box = historyBox.current;
          if (box && box.getBoundingClientRect().top > window.innerHeight * 0.6) box.scrollIntoView({ block: 'start', behavior: window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
        });
      }
    };
    const toggleHistory = () => (historyOpen ? setHistoryOpen(false) : openHistory('row'));
    const printDoc = async () => {
      setBusy(true);
      try {
        const blob = await api.printPdf(profile.id, d.id, attempt.keyFor({ print: d.id }));
        attempt.succeeded();
        printPdfBlob(blob, () => void viewPdfInTab(() => Promise.resolve(blob), { title: docTitle(t, d), loadingLabel: t('common.loading'), dir: getDirection(language) }).catch(() => toast(t('hosted.issue.pdfFailed'))));
      } catch {
        toast(t('hosted.issue.pdfFailed'));
      } finally {
        setBusy(false);
      }
    };
    const onAction = (id: ActionId, isMain: boolean) => {
      trackIssuedDocumentAction(id, d, status.chip.key, isMain);
      switch (id) {
        case 'download':
          return void flow.pressDownload();
        case 'view_pdf':
          return void pdf(false);
        case 'print':
          return void printDoc();
        case 'record_payment':
          return setPaying(true); // MUT-1591: the same Record payment drawer as Income
        case 'cancel_note':
          setNoteCancelOpen(true);
          return void window.requestAnimationFrame(() => document.getElementById('hp-note-cancel-title')?.scrollIntoView?.({ block: 'nearest' }));
        case 'similar':
          if (d.docType === 'DELIVERY_NOTE') return setDrawer({ docType: 'DELIVERY_NOTE', customerId: d.customerId ?? undefined, note: { pricesShown: d.deliveryNote?.pricesShown === true, lines: d.lines.map((l) => ({ description: l.description, quantity: l.quantity, unit: l.unit ?? '', unitPrice: d.deliveryNote?.pricesShown ? l.unitPrice : '' })) } });
          return setDrawer({ docType: d.docType, customerId: d.customerId ?? undefined, currency: d.currency, lines, pricesIncludeVat: d.pricesIncludeVat, ...(validDays !== undefined ? { validDays } : {}) });
        case 'convert':
          return setDrawer(convertStart());
        case 'new_round':
          return setDrawer(newRoundStart(d));
        case 'deliver_first':
          return setDrawer(deliverFirstStart(d));
        case 'cancel_quote':
          setQuoteCancelOpen(true);
          return void window.requestAnimationFrame(() => document.getElementById('hp-quote-cancel-title')?.scrollIntoView?.({ block: 'nearest' }));
        case 'credit_note':
          return setDrawer(creditStart());
        case 'cancel_request':
          setCancelOpen(true);
          return void window.requestAnimationFrame(() => document.getElementById('hp-issued-cancel-title')?.scrollIntoView({ block: 'nearest' }));
        default:
        case 'send':
        case 'send_again':
          return flow.pressSend(); // MUT-1411: the Send drawer, after the MUT-2799 notice
      }
    };
    const actionLabel: Record<ActionId, string> = {
      send: t('hosted.issue.action.send'),
      send_again: t('hosted.issue.action.sendAgain'),
      record_payment: t('hosted.issue.action.recordPayment'),
      view_pdf: t('hosted.issue.viewPdf'),
      download: t(originalOwed ? 'hosted.issue.downloadPdf' : 'hosted.issue.action.download'),
      print: t('hosted.issue.action.print'),
      similar: t('hosted.issue.similar'),
      credit_note: t('hosted.issue.creditNote'),
      cancel_request: t('hosted.issue.paymentRequest.cancel'),
      convert: t(roundsOn && d.acceptance && !d.quote?.conversions.some((c) => c.live) ? 'hosted.quotesPage.firstInvoice' : 'hosted.issue.quote.convert'),
      cancel_quote: t(roundsOn ? 'hosted.quotesPage.close' : 'hosted.issue.quote.cancel'),
      new_round: t('hosted.quotesPage.newRound'),
      deliver_first: t('hosted.quotesPage.deliverFirst'),
      cancel_note: t('hosted.deliveryNote.cancel'),
    };
    const chipLabel = stateLabel(t, language, status.chip);
    return (
      <article className={`hp-issued-doc-page hp-issued-doc-b${embedded ? ' hp-issued-doc-embedded' : ''}`} aria-labelledby="hp-issued-doc-title">
        <IssuedDocumentLayout
          rail={
            <>
              {!embedded && (
                <Link className="hp-link hp-sharing-back" {...listLink} {...(back ? { onClick: back } : {})}>
                  <span className="hp-sharing-back-arrow" aria-hidden="true">
                    ‹
                  </span>{' '}
                  {t(back ? 'common.back' : roundsOn ? 'hosted.nav.places.quotes' : 'hosted.issue.backToList')}
                </Link>
              )}
              {justIssued && (
                <div className="hp-issued-moment" role="status" data-testid="issued-moment">
                  <DocIssuedArt />
                  <strong>{t('hosted.issue.issuedTitle', { document: docTitle(t, d) })}</strong>
                </div>
              )}
              {cancelOpen && d.paymentRequest && (
                <section className="hp-issued-cancel" aria-labelledby="hp-issued-cancel-title" data-testid="payment-request-cancel-panel">
                  <h2 id="hp-issued-cancel-title">{t('hosted.issue.paymentRequest.cancelTitle', { document: docTitle(t, d) })}</h2>
                  {d.paymentRequest.linked.length > 0 ? (
                    <p role="status" data-testid="payment-request-cancel-blocked">
                      {t('hosted.issue.paymentRequest.cancelBlocked')}
                    </p>
                  ) : (
                    <>
                      <p className="hp-muted">{t('hosted.issue.paymentRequest.cancelBody')}</p>
                      <Input label={t('hosted.issue.paymentRequest.reason')} id="hp-issued-cancel-reason" value={cancelReason} dir="auto" maxLength={300} onChange={(e) => setCancelReason(e.target.value)} />
                      <div className="hp-issued-actions">
                        <Button
                          variant="danger"
                          isLoading={cancel.isPending}
                          data-testid="payment-request-cancel-confirm"
                          onClick={() =>
                            cancel.mutate(
                              { documentId: d.id, reason: cancelReason.trim() || null, key: cancelAttempt.keyFor({ cancel: d.id }) },
                              {
                                onSuccess: (next) => {
                                  cancelAttempt.succeeded();
                                  setCancelOpen(false);
                                  toast(t('hosted.issue.paymentRequest.cancelled', { number: docTitle(t, d), cancellation: next.paymentRequest?.cancellation?.displayNumber ?? '' }));
                                },
                                onError: (error) => toast(error instanceof ApiError && error.status === 409 ? t('hosted.issue.paymentRequest.cancelBlocked') : t('hosted.issue.failed')),
                              },
                            )
                          }
                        >
                          {t('hosted.issue.paymentRequest.cancelConfirm')}
                        </Button>
                        <Button variant="ghost" onClick={() => setCancelOpen(false)}>
                          {t('common.close')}
                        </Button>
                      </div>
                    </>
                  )}
                </section>
              )}
              {noteCancelOpen && d.deliveryNote && <DeliveryNoteCancelPanel profileId={profile.id} doc={d} title={docTitle(t, d)} onClose={() => setNoteCancelOpen(false)} />}
              {quoteCancelOpen && d.quote && <QuoteCancelPanel profileId={profile.id} doc={d} title={docTitle(t, d)} onClose={() => setQuoteCancelOpen(false)} />}
              <h1 id="hp-issued-doc-title" className="hp-sharing-title" data-testid="issued-doc-title">
                <DocTypeIcon type={d.docType} /> {docTitle(t, d)}
              </h1>
              {d.docType === 'DELIVERY_NOTE' ? <DeliveryNoteStatusLine doc={d} /> : <IssuedStatusLine ref={statusRef} key={stateKey} status={status} currency={cur} changed={stateChanged} />}
              {allocationLine}
              {d.quoteRound?.replacedById && <ReplacedRound latestId={d.quoteRound.latestId} onOpen={openDocument} />}
              {d.docType === 'QUOTE' && d.quote && acceptOn && <QuoteAcceptBlock profileId={profile.id} doc={d} canIssue={writable} number={docTitle(t, d)} />}
              {repeatFeature && <RepeatBlock profile={profile} doc={d} canIssue={writable} justIssued={justIssued} />}
              <dl className="hp-issued-facts">
                <div>
                  <dt>{t('hosted.issue.colClient')}</dt>
                  <dd dir="auto">{buyerName(d, t('common.walkInCustomer')) || '—'}</dd>
                </div>
                <div>
                  <dt>{t('hosted.issue.colDate')}</dt>
                  <dd>{formatDay(d.documentDate, language)}</dd>
                </div>
                {d.dueDate && (
                  <div data-testid="issued-due">
                    <dt>{t('hosted.expenseDocuments.columns.due')}</dt>
                    <dd>{formatDay(d.dueDate, language)}</dd>
                  </div>
                )}
                {d.docType === 'DELIVERY_NOTE' ? (
                  <>
                    <DeliveryNoteQuantities doc={d} />
                    {d.deliveryNote?.pricesShown && (
                      <div>
                        <dt>{t('hosted.deliveryNote.total')}</dt>
                        <dd>{formatDecimal(d.gross, cur, language)}</dd>
                      </div>
                    )}
                  </>
                ) : (
                  <div>
                    <dt>{t('hosted.issue.gross')}</dt>
                    <dd>{formatDecimal(d.gross, cur, language)}</dd>
                  </div>
                )}
                {status.owed && (
                  <div>
                    <dt>{t('hosted.issue.outstanding')}</dt>
                    <dd data-testid="issued-outstanding">{formatDecimal(status.owed.amount, cur, language)}</dd>
                  </div>
                )}
                {d.validUntil && (
                  <div data-testid="issued-valid-until">
                    <dt>{t('hosted.issue.quote.validUntil')}</dt>
                    <dd>{formatDay(d.validUntil, language)}</dd>
                  </div>
                )}
                {d.fromQuote && <FromQuoteFact profileId={profile.id} fromQuote={d.fromQuote} />}
                {delivery && (
                  <div className={stateChanged ? 'hp-issued-line-changed' : undefined} data-testid="issued-delivery">
                    <dt>{t('hosted.issue.facts.delivery')}</dt>
                    <dd>
                      <button type="button" className="hp-link-button hp-issued-delivery-link" onClick={() => openHistory('delivery')} data-testid="issued-delivery-link">
                      {delivery.emailState === 'BOUNCED'
                        ? t('hosted.issue.delivery.BOUNCED')
                        : delivery.state === 'SENT' && delivery.emailState === 'DELIVERED'
                          ? t('hosted.issue.delivery.DELIVERED', { when: formatInstantTime(delivery.at, language), to: delivery.to ?? '' })
                          : delivery.state === 'SENT'
                        ? t('hosted.issue.delivery.SENT', { when: formatInstantTime(delivery.at, language), to: delivery.to ?? '' })
                        : delivery.state === 'SHARED'
                          ? t('hosted.issue.delivery.SHARED', { when: formatInstantTime(delivery.at, language) })
                          : t('hosted.issue.delivery.NOT_SENT')}
                      </button>
                    </dd>
                  </div>
                )}
                {d.allocationNumber && (
                  <div>
                    <dt>{t('hosted.issue.allocationNumber')}</dt>
                    <dd dir="ltr">{d.allocationNumber}</dd>
                  </div>
                )}
              </dl>
              <AddedLine at={d.issuedAt} date={d.documentDate} timeZone={profile.timezone} />
              <PaymentsOnInvoice profileId={profile.id} doc={d} canIssue={writable} />
              {steps?.main && <NextStep meta={stepLabelOf(steps.main).meta} />}
              {wideRail && linked}
      {d.paymentRequest && (
        <section className="hp-issued-request" aria-labelledby="hp-issued-request-title" data-testid="payment-request-block">
          <p data-testid="payment-request-covered">{t('hosted.issue.paymentRequest.covered', { covered: formatDecimal(d.paymentRequest.covered, cur, language), gross: formatDecimal(d.gross, cur, language) })}</p>
          <progress className="hp-issued-request-bar" max={100} value={coveredPercent(d.paymentRequest.covered, d.gross)} aria-label={t('hosted.issue.colStatus')} />
          {d.paymentRequest.linked.length > 0 && (
            <>
              <h2 id="hp-issued-request-title">{t('hosted.issue.paymentRequest.linkedTitle')}</h2>
              <ul className="hp-issued-request-linked">
                {d.paymentRequest.linked.map((l) => (
                  <li key={l.id}>
                    <Link className="hp-link" to={`/p/${profile.id}/documents/issued/${l.id}`}>
                      {t(`hosted.issue.types.${l.docType}`)} {l.number}
                    </Link>{' '}
                    · {formatDecimal(l.gross, cur, language)}
                  </li>
                ))}
              </ul>
            </>
          )}
          {d.paymentRequest.cancellation && (
            <p data-testid="payment-request-cancelled">
              {t('hosted.issue.paymentRequest.cancelledLine', { number: d.paymentRequest.cancellation.displayNumber, date: formatInstant(d.paymentRequest.cancellation.cancelledAt, language) })}
              {d.paymentRequest.cancellation.reason ? ` · ${d.paymentRequest.cancellation.reason}` : ''}
            </p>
          )}
        </section>
      )}
              {roundsOn && <QuoteRounds profileId={profile.id} doc={d} onOpen={openDocument} />}
              {d.quote && <QuoteCancelledLine quote={d.quote} />}
              {d.docType === 'DELIVERY_NOTE' && <DeliveryNoteCancelledLine doc={d} />}
              {portalNav && d.docType === 'DELIVERY_NOTE' && (
                <DeliveryNoteMarkLine
                  profileId={profile.id}
                  doc={d}
                  canIssue={writable}
                  onMakeInvoice={issuesElsewhere(profile) ? undefined : () => setDrawer(startFromNote(d, issuer.data?.dealerType === 'EXEMPT' ? 'PAYMENT_REQUEST' : 'TAX_INVOICE'))}
                />
              )}
              {d.quote && <QuoteConversions quote={d.quote} currency={cur} onOpen={openDocument} />}
              <DocumentNotes profile={profile} doc={d} />
              <div ref={historyBox}>
                <DocumentHistory profileId={profile.id} doc={d} open={historyOpen} onToggle={toggleHistory} />
              </div>
            </>
          }
          main={
            <>
              <PdfPages queryKey={[profile.id, d.id]} fetchPdf={() => api.viewPdf(profile.id, d.id)} label={label} onOpen={() => onAction('view_pdf', false)} />
              {!wideRail && linked && <div className="hp-linked-below">{linked}</div>}
            </>
          }
        />
        <IssuedActionBar
          main={mainStep ? { label: stepLabelOf(mainStep).label, onSelect: () => takeStep(mainStep, true, 'bar'), busy, disabled: !ctx.online } : { label: actionLabel[mainId], onSelect: () => onAction(mainId, true), busy, disabled: !ctx.online && NEEDS_SERVER.includes(mainId), asks: mainId === 'download' && flow.asks }}
          choice={choiceMenu}
          actions={[
            ...menuSteps.map((step, i) => ({ label: stepLabelOf(step).label, ...(stepLabelOf(step).meta ? { detail: stepLabelOf(step).meta! } : {}), onSelect: () => takeStep(step, false, 'menu'), disabled: !ctx.online, ...(i === menuSteps.length - 1 && menuOf(d, ctx).length > 0 ? { dividerAfter: true } : {}) })),
            ...menuOf(d, ctx).map((id) => ({ label: actionLabel[id], onSelect: () => onAction(id, false), ...(id === 'cancel_request' || id === 'cancel_quote' || id === 'cancel_note' ? { tone: 'danger' as const } : {}), disabled: !ctx.online && NEEDS_SERVER.includes(id) })),
          ]}
          statusRef={statusRef}
          chip={{ label: chipLabel, tone: status.chip.tone }}
          owed={status.owed ? formatDecimal(status.owed.amount, cur, language) : null}
        />
      {allocationDrawers}
      {sending && (
        <SendDocumentDrawer
          profile={profile}
          document={d}
          customerEmail={sendCustomer.data?.email ?? null}
          online={ctx.online}
          onClose={(sentAny) => {
            setSending(false);
            if (autoSend === 'opened') {
              trackSendAfterIssueClosed(sentAny);
              setAutoSend('done');
            }
          }}
          onSent={() => {
            setSending(false);
            if (autoSend === 'opened') {
              trackSendAfterIssueClosed(true);
              setAutoSend('done');
            }
          }}
        />
      )}
      {paying && d.receivableId && (
        <RecordPaymentDrawer
          profile={profile}
          receivableId={d.receivableId}
          onClose={() => setPaying(false)}
          onSettled={() => setPaying(false)}
          onOfferIssue={setDrawer}
          onShowIssued={(documentId) => void navigate({ to: `/p/${profile.id}/documents/issued/${documentId}` })}
        />
      )}
      {drawer && (
        <IssueDocumentDrawer
          profile={profile}
          start={drawer}
          onClose={() => setDrawer(null)}
          onIssued={(next) => {
            setDrawer(null);
            void navigate({ to: `/p/${profile.id}/documents/issued/${next.id}`, search: { issued: true } });
          }}
        />
      )}
      </article>
    );
  }

  return (
    <article className="hp-issued-doc-page" aria-labelledby="hp-issued-doc-title">
      {!embedded && (
        <Link className="hp-link hp-sharing-back" {...listLink} {...(back ? { onClick: back } : {})}>
          <span className="hp-sharing-back-arrow" aria-hidden="true">
            ‹
          </span>{' '}
          {t(back ? 'common.back' : roundsOn ? 'hosted.nav.places.quotes' : 'hosted.issue.backToList')}
        </Link>
      )}
      {justIssued && (
        <div className="hp-issued-moment" role="status" data-testid="issued-moment">
          <DocIssuedArt />
          <strong>{t('hosted.issue.issuedTitle', { document: docTitle(t, d) })}</strong>
          <span>{t('hosted.issue.issuedBody')}</span>
        </div>
      )}
      <h1 id="hp-issued-doc-title" className="hp-sharing-title" data-testid="issued-doc-title">
        <DocTypeIcon type={d.docType} /> {docTitle(t, d)}
      </h1>
      {/* MUT-2439: the accountant's question about this document, above its facts. */}
      <RecordQuestionSection side="client" profileId={profile.id} subject={{ type: 'issued_document', id: d.id }} facts={{ expense: false, hasFile: true }} place="record" />
      <dl className="hp-issued-facts">
        <div>
          <dt>{t('hosted.issue.colClient')}</dt>
          <dd dir="auto">{buyerName(d, t('common.walkInCustomer')) || '—'}</dd>
        </div>
        <div>
          <dt>{t('hosted.issue.colDate')}</dt>
          <dd>{formatDay(d.documentDate, language)}</dd>
        </div>
        <div>
          <dt>{t('hosted.issue.gross')}</dt>
          <dd>{formatDecimal(d.gross, docCurrency, language)}</dd>
        </div>
        {d.dueDate && (
          <div data-testid="issued-due">
            <dt>{t('hosted.expenseDocuments.columns.due')}</dt>
            <dd>{formatDay(d.dueDate, language)}</dd>
          </div>
        )}
        {outstanding !== null && (
          <div>
            <dt>{t('hosted.issue.outstanding')}</dt>
            <dd data-testid="issued-outstanding">{formatDecimal(outstanding, docCurrency, language)}</dd>
          </div>
        )}
        {d.paymentRequest && (
          <div>
            <dt>{t('hosted.issue.colStatus')}</dt>
            <dd>
              <DocStatus doc={d} />{' '}
              <span data-testid="payment-request-covered">{t('hosted.issue.paymentRequest.covered', { covered: formatDecimal(d.paymentRequest.covered, docCurrency, language), gross: formatDecimal(d.gross, docCurrency, language) })}</span>
            </dd>
          </div>
        )}
        {d.allocationNumber && (
          <div>
            <dt>{t('hosted.issue.allocationNumber')}</dt>
            <dd dir="ltr">{d.allocationNumber}</dd>
          </div>
        )}
        {d.fromQuote && <FromQuoteFact profileId={profile.id} fromQuote={d.fromQuote} />}
      </dl>
      <AddedLine at={d.issuedAt} date={d.documentDate} timeZone={profile.timezone} />
      <PaymentsOnInvoice profileId={profile.id} doc={d} canIssue={writable} />
      {d.paymentRequest && (
        <section className="hp-issued-request" aria-labelledby="hp-issued-request-title" data-testid="payment-request-block">
          <progress className="hp-issued-request-bar" max={100} value={coveredPercent(d.paymentRequest.covered, d.gross)} aria-label={t('hosted.issue.colStatus')} />
          {d.paymentRequest.linked.length > 0 && (
            <>
              <h2 id="hp-issued-request-title">{t('hosted.issue.paymentRequest.linkedTitle')}</h2>
              <ul className="hp-issued-request-linked">
                {d.paymentRequest.linked.map((l) => (
                  <li key={l.id}>
                    <Link className="hp-link" to={`/p/${profile.id}/documents/issued/${l.id}`}>
                      {t(`hosted.issue.types.${l.docType}`)} {l.number}
                    </Link>{' '}
                    · {formatDecimal(l.gross, docCurrency, language)}
                  </li>
                ))}
              </ul>
            </>
          )}
          {d.paymentRequest.cancellation && (
            <p data-testid="payment-request-cancelled">
              {t('hosted.issue.paymentRequest.cancelledLine', { number: d.paymentRequest.cancellation.displayNumber, date: formatInstant(d.paymentRequest.cancellation.cancelledAt, language) })}
              {d.paymentRequest.cancellation.reason ? ` · ${d.paymentRequest.cancellation.reason}` : ''}
            </p>
          )}
        </section>
      )}
      <div className="hp-issued-actions">
        <span className="hp-menu-anchor">
          {choiceMenu}
          <Button onClick={() => void flow.pressDownload()} disabled={busy} data-testid="issued-download">
            {t(!flow.check || originalOwed ? 'hosted.issue.downloadPdf' : 'hosted.issue.action.download')}
            {flow.asks && <ChevronIcon className="hp-chevron-down" />}
          </Button>
        </span>
        {allocationLine}
        {allocationDrawers}
        <Button variant="secondary" onClick={() => void pdf(false)} disabled={busy}>
          {t('hosted.issue.viewPdf')}
        </Button>
        {writable && d.docType === 'TAX_INVOICE' && owing && (
          <Button variant="secondary" data-testid="issued-receipt" onClick={() => setDrawer({ docType: 'RECEIPT', customerId: d.customerId ?? undefined, appliesToDocumentId: d.id, lines: [{ description: t('hosted.issue.receiptLine', { document: docTitle(t, d) }), kind: 'SERVICE', quantity: '1', unitPrice: outstanding!, discount: '' }] })}>
            {t('hosted.issue.recordPayment')}
          </Button>
        )}
        {writable && canCredit && (
          <Button variant="secondary" data-testid="issued-credit" onClick={() => setDrawer({ docType: 'CREDIT_NOTE', customerId: d.customerId ?? undefined, originalId: d.id, originalNumber: d.displayNumber ?? String(d.number), currency: d.currency, lines: creditLines, pricesIncludeVat: partly ? true : d.pricesIncludeVat })}>
            {t('hosted.issue.creditNote')}
          </Button>
        )}
        {writable && d.paymentRequest && d.paymentRequest.status !== 'CANCELLED' && d.paymentRequest.status !== 'PAID' && owing && (
          <Button
            variant="secondary"
            data-testid="payment-request-pay"
            onClick={() => setDrawer({ docType: issuer.data?.dealerType === 'EXEMPT' ? 'RECEIPT' : 'TAX_INVOICE_RECEIPT', customerId: d.customerId ?? undefined, appliesToDocumentId: d.id, pricesIncludeVat: true, lines: [{ description: t('hosted.issue.receiptLine', { document: docTitle(t, d) }), kind: 'SERVICE', quantity: '1', unitPrice: outstanding!, discount: '' }] })}
          >
            {t('hosted.issue.recordPayment')}
          </Button>
        )}
        {writable && d.paymentRequest && d.paymentRequest.status !== 'CANCELLED' && (
          <Button variant="ghost" data-testid="payment-request-cancel" aria-expanded={cancelOpen} onClick={() => setCancelOpen(!cancelOpen)}>
            {t('hosted.issue.paymentRequest.cancel')}
          </Button>
        )}
        {writable && d.docType !== 'CREDIT_NOTE' && (
          <Button variant="ghost" onClick={() => setDrawer({ docType: d.docType, customerId: d.customerId ?? undefined, lines, pricesIncludeVat: d.pricesIncludeVat })}>
            {t('hosted.issue.similar')}
          </Button>
        )}
      </div>
      {cancelOpen && d.paymentRequest && (
        <section className="hp-issued-cancel" aria-labelledby="hp-issued-cancel-title" data-testid="payment-request-cancel-panel">
          <h2 id="hp-issued-cancel-title">{t('hosted.issue.paymentRequest.cancelTitle', { document: docTitle(t, d) })}</h2>
          {d.paymentRequest.linked.length > 0 ? (
            <p role="status" data-testid="payment-request-cancel-blocked">
              {t('hosted.issue.paymentRequest.cancelBlocked')}
            </p>
          ) : (
            <>
              <p className="hp-muted">{t('hosted.issue.paymentRequest.cancelBody')}</p>
              <Input label={t('hosted.issue.paymentRequest.reason')} id="hp-issued-cancel-reason" value={cancelReason} dir="auto" maxLength={300} onChange={(e) => setCancelReason(e.target.value)} />
              <div className="hp-issued-actions">
                <Button
                  variant="danger"
                  isLoading={cancel.isPending}
                  data-testid="payment-request-cancel-confirm"
                  onClick={() =>
                    cancel.mutate(
                      { documentId: d.id, reason: cancelReason.trim() || null, key: cancelAttempt.keyFor({ cancel: d.id }) },
                      {
                        onSuccess: (next) => {
                          cancelAttempt.succeeded();
                          setCancelOpen(false);
                          toast(t('hosted.issue.paymentRequest.cancelled', { number: docTitle(t, d), cancellation: next.paymentRequest?.cancellation?.displayNumber ?? '' }));
                        },
                        onError: (error) => toast(error instanceof ApiError && error.status === 409 ? t('hosted.issue.paymentRequest.cancelBlocked') : t('hosted.issue.failed')),
                      },
                    )
                  }
                >
                  {t('hosted.issue.paymentRequest.cancelConfirm')}
                </Button>
                <Button variant="ghost" onClick={() => setCancelOpen(false)}>
                  {t('common.close')}
                </Button>
              </div>
            </>
          )}
        </section>
      )}
      {drawer && (
        <IssueDocumentDrawer
          profile={profile}
          start={drawer}
          onClose={() => setDrawer(null)}
          onIssued={(next) => {
            setDrawer(null);
            void navigate({ to: `/p/${profile.id}/documents/issued/${next.id}`, search: { issued: true } });
          }}
        />
      )}
    </article>
  );
}
