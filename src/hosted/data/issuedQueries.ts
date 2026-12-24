import { BILLING_KEY } from './billingQueries';
import { keepPreviousData, useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ApiError, api, type IssuedDocumentsQuery, type IssueDocumentRequest, type IssuedDocType, type IssuedDocument, type SendIssuedDocumentRequest, type SentIssuedDocument } from '../api/client';
import { profileKey } from '../session/me';
import { printDrawnPages, printsPdfFramesBlank } from './printPages';
import type { QuoteShare } from './quotes';
import { issuesElsewhere, issuingEligible, setupKey, useIssuer, useIssuingSetup } from './issuingQueries';
import { useMeOrNull } from '../session/me';
import type { DocumentsPreference, HostedProfile } from '../api/client';

/**
 * MUT-570: issued documents in the portal. The server owns every number and total: the drawer shows the preview's
 * totals (D7, nothing written), the issue takes the next number under an Idempotency-Key per attempt, and an issued
 * document is never edited (a credit note corrects a tax invoice). A 404 means issuing is off for the profile.
 */
const notFound = (error: unknown) => error instanceof ApiError && error.status === 404;
const noRetryOn404 = (count: number, error: unknown) => !notFound(error) && count < 2;

export const issuedKey = (profileId: string, ...rest: string[]) => profileKey(profileId, 'issued', ...rest);

export function useIssuedDocuments(profileId: string, filter: { customerId?: string; docType?: IssuedDocType; currency?: string; from?: string; to?: string } = {}, enabled = true) {
  return useQuery({
    queryKey: issuedKey(profileId, 'list', filter.customerId ?? '', filter.docType ?? '', filter.currency ?? '', filter.from ?? '', filter.to ?? ''),
    queryFn: ({ signal }) => api.issuedDocuments(profileId, filter, signal),
    retry: noRetryOn404,
    enabled,
  });
}

/**
 * MUT-1594: every document of the list, page after page by the cursor (no 50 cap), for the chosen chip, search, sort and
 * month. The query key carries the whole filter, so a different one is a different result.
 */
export function useIssuedDocumentList(profileId: string, query: Omit<IssuedDocumentsQuery, 'cursor'>, enabled = true) {
  return useInfiniteQuery({
    queryKey: issuedKey(profileId, 'pages', JSON.stringify(query)),
    queryFn: ({ pageParam, signal }) => api.issuedDocuments(profileId, { ...query, cursor: pageParam }, signal),
    initialPageParam: null as string | null,
    getNextPageParam: (last) => last.nextCursor,
    retry: noRetryOn404,
    enabled,
    placeholderData: keepPreviousData,
  });
}

/**
 * MUT-2387: Income with "Show without document" on. Keyed under `documents-due`, which issuing, attaching, marking and
 * the income writes (`invalidateIncome`) all refetch.
 */
export const incomeAmountsKey = (profileId: string) => profileKey(profileId, 'documents-due', 'income-amounts');

export function useIncomeAmounts(profileId: string, query: { state?: 'unpaid' | 'paid' | undefined }, enabled: boolean) {
  return useInfiniteQuery({
    queryKey: [...incomeAmountsKey(profileId), query.state ?? ''],
    queryFn: ({ pageParam, signal }) => api.incomeAmounts(profileId, { ...(query.state ? { state: query.state } : {}), ...(pageParam ? { cursor: pageParam } : {}) }, signal),
    initialPageParam: null as string | null,
    getNextPageParam: (last) => last.nextCursor,
    retry: noRetryOn404,
    enabled,
    placeholderData: keepPreviousData,
  });
}

type IncomeListQuery = NonNullable<Parameters<typeof api.incomeAmounts>[1]>;

/** MUT-2539: Income's whole list (`list=full`): documents, entries with none, delivery notes to invoice, written off, credit notes. */
export function useIncomeList(profileId: string, query: IncomeListQuery, enabled = true) {
  return useInfiniteQuery({
    queryKey: [...incomeAmountsKey(profileId), 'full', JSON.stringify(query)],
    queryFn: ({ pageParam, signal }) => api.incomeAmounts(profileId, { ...query, list: 'full', ...(pageParam ? { cursor: pageParam } : {}) }, signal),
    initialPageParam: null as string | null,
    getNextPageParam: (last) => last.nextCursor,
    retry: noRetryOn404,
    enabled,
    placeholderData: keepPreviousData,
  });
}

/** MUT-2539: to collect, late and collected this month, over the whole business; only the customer, project and currency narrow them. */
export function useIncomeTotals(profileId: string, only: Pick<IncomeListQuery, 'customerId' | 'projectId' | 'currency'>) {
  return useQuery({
    queryKey: [...incomeAmountsKey(profileId), 'totals', JSON.stringify(only)],
    queryFn: ({ signal }) => api.incomeAmounts(profileId, { ...only, list: 'full', totals: 'true', count: 'only' }, signal),
    retry: noRetryOn404,
    placeholderData: keepPreviousData,
  });
}

/** MUT-1594: the chips' counts, for the same filters minus the state (counts only, never money). */
export function useIssuedDocumentCounts(profileId: string, query: Omit<IssuedDocumentsQuery, 'cursor' | 'state' | 'sort'>, enabled = true) {
  return useQuery({
    queryKey: issuedKey(profileId, 'counts', JSON.stringify(query)),
    queryFn: ({ signal }) => api.issuedDocumentCounts(profileId, query, signal),
    retry: noRetryOn404,
    enabled,
    placeholderData: keepPreviousData,
  });
}

export function useIssuedDocument(profileId: string, documentId: string) {
  return useQuery({
    queryKey: issuedKey(profileId, 'doc', documentId),
    queryFn: ({ signal }) => api.issuedDocument(profileId, documentId, signal),
    retry: noRetryOn404,
  });
}

export function useIssuingStyles(profileId: string) {
  return useQuery({ queryKey: profileKey(profileId, 'issuing', 'styles'), queryFn: ({ signal }) => api.issuingStyles(profileId, signal), staleTime: Infinity });
}

/**
 * The draft's totals, asked again as the draft changes (the caller debounces). Kept on screen while the next answer
 * comes, so the totals never blank; a refusal (422 with a field) is returned for the drawer to show beside the field.
 */
export function useDocumentPreview(profileId: string, body: IssueDocumentRequest | null) {
  return useQuery({
    queryKey: issuedKey(profileId, 'preview', JSON.stringify(body)),
    queryFn: ({ signal }) => api.previewDocument(profileId, body!, signal),
    enabled: body !== null,
    placeholderData: keepPreviousData,
    retry: false,
  });
}

/**
 * MUT-1975: a conversion's share and starting lines (GET …/convert-start). Read once per type and share: the person edits
 * the lines from there, so it never refetches by itself; the drawer refetches it when the issue answers QUOTE_CHANGED.
 */
export function useConvertStart(profileId: string, quoteId: string | null, docType: IssuedDocType, share: QuoteShare | null) {
  return useQuery({
    queryKey: issuedKey(profileId, 'convert-start', quoteId ?? '', docType, JSON.stringify(share)),
    queryFn: ({ signal }) => api.convertStart(profileId, quoteId!, { docType, ...share! }, signal),
    enabled: quoteId !== null && share !== null,
    staleTime: Infinity,
    refetchOnWindowFocus: false,
    retry: false,
  });
}

/** MUT-2217: the order number this customer's newest document carried, for the issue drawer to start from. */
export function useLastOrderRef(profileId: string, customerId: string | null, enabled = true) {
  return useQuery({ queryKey: issuedKey(profileId, 'order-ref-suggestion', customerId ?? ''), queryFn: ({ signal }) => api.lastOrderRef(profileId, customerId as string, signal), enabled: enabled && customerId !== null, staleTime: 30_000, retry: false });
}

/** MUT-1580 (Q4): the due date a new invoice starts with: this customer's last, the profile's last, the legacy terms, or nothing. */
export function useDueSuggestion(profileId: string, customerId: string | null, enabled = true) {
  return useQuery({ queryKey: issuedKey(profileId, 'due-suggestion', customerId ?? ''), queryFn: ({ signal }) => api.dueSuggestion(profileId, customerId, signal), enabled, staleTime: 30_000, retry: false });
}

/** Issue. On success everything the document touched refetches: the lists, its Owed or Received, the summaries. */
export function useIssueDocument(profileId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ body, key }: { body: IssueDocumentRequest; key: string }): Promise<IssuedDocument> => api.issueDocument(profileId, body, key),
    onSuccess: (doc) => {
      queryClient.setQueryData(issuedKey(profileId, 'doc', doc.id), doc);
      for (const scope of ['issued', 'documents-due', 'receivables', 'receivable', 'payments', 'payment', 'summary', 'directory', 'customer']) void queryClient.invalidateQueries({ queryKey: profileKey(profileId, scope) });
      void queryClient.invalidateQueries({ queryKey: setupKey(profileId) });
      // The plan's document meter, and the pilot's first invoice (its milestone, MUT-758).
      void queryClient.invalidateQueries({ queryKey: BILLING_KEY });
    },
  });
}

/** MUT-1411: send an issued document to a customer's email. The document refetches (its delivery line), and the customer when its email was saved. */
export function useSendIssuedDocument(profileId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ documentId, body, key }: { documentId: string; body: SendIssuedDocumentRequest; key: string }): Promise<SentIssuedDocument> => api.sendIssuedDocument(profileId, documentId, body, key),
    onSuccess: (_sent, { documentId }) => {
      void queryClient.invalidateQueries({ queryKey: issuedKey(profileId, 'doc', documentId) });
      void queryClient.invalidateQueries({ queryKey: issuedKey(profileId, 'list') });
      void queryClient.invalidateQueries({ queryKey: profileKey(profileId, 'customer') });
      void queryClient.invalidateQueries({ queryKey: profileKey(profileId, 'directory', 'customers') });
    },
  });
}

/** MUT-1411: has this address agreed to get documents by email? Asked only for a complete address. */
export function useDigitalConsent(profileId: string, email: string | null) {
  return useQuery({
    queryKey: profileKey(profileId, 'document-consent', email ?? ''),
    queryFn: () => api.documentConsents(profileId, email!),
    enabled: email !== null,
    staleTime: 0,
  });
}

/** MUT-662: cancel a payment request. Its Owed goes back to documents due, so those and the summaries refetch. */
export function useCancelPaymentRequest(profileId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ documentId, reason, key }: { documentId: string; reason: string | null; key: string }): Promise<IssuedDocument> => api.cancelPaymentRequest(profileId, documentId, reason, key),
    onSuccess: (doc) => {
      queryClient.setQueryData(issuedKey(profileId, 'doc', doc.id), doc);
      for (const scope of ['issued', 'receivables', 'receivable', 'documents-due', 'summary']) void queryClient.invalidateQueries({ queryKey: profileKey(profileId, scope) });
    },
  });
}

/** Opens a PDF blob in a new tab (the browser's own viewer), or saves it when the browser won't open one. */
export function openPdf(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.rel = 'noopener';
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

/** How long a printed PDF's blob URL lives, and how often a viewed one is checked for its tab being closed. */
export const PDF_VIEW_REVOKE_MS = 60_000;

/**
 * MUT-1583: "View the PDF" in a new tab, the browser's own viewer (pages, zoom, print), downloading nothing. The tab
 * opens inside the click (a popup blocker only allows that) and shows `loadingLabel` until the PDF has been fetched; it
 * then goes to the PDF itself. MUT-2504: never a frame in the tab, which inherits the portal's CSP and stays blank. A
 * failed fetch closes the tab and rejects, so the caller shows its toast. The blob URL is revoked once the tab is
 * closed, so the viewer's reload, print and save still reach it. Blocked tab: the file is saved instead.
 */
export async function viewPdfInTab(fetchPdf: () => Promise<Blob>, { title, loadingLabel, dir }: { title: string; loadingLabel: string; dir: 'ltr' | 'rtl' }): Promise<void> {
  const tab = window.open('', '_blank');
  if (tab) {
    tab.document.title = title;
    tab.document.documentElement.dir = dir;
    tab.document.body.style.cssText = 'margin:0;font-family:system-ui,sans-serif;display:grid;place-items:center;height:100vh';
    tab.document.body.textContent = loadingLabel;
  }
  let blob: Blob;
  try {
    blob = await fetchPdf();
  } catch (error) {
    tab?.close();
    throw error;
  }
  if (!tab || tab.closed) {
    if (!tab) openPdf(blob, `${title}.pdf`);
    return;
  }
  const url = URL.createObjectURL(blob);
  tab.location.replace(url);
  const release = window.setInterval(() => {
    if (!tab.closed) return;
    window.clearInterval(release);
    URL.revokeObjectURL(url);
  }, PDF_VIEW_REVOKE_MS);
}

/**
 * MUT-648: whether saving income on this profile offers to issue its document. Only where the person holds the
 * `invoicing` feature (so nobody else pays for a request), on a Business profile they own, with the setup done and the
 * business's "Offer to issue after saving" on. MUT-1296: never while the profile issues its invoices in another system.
 */
export function useIssueAfterSave(profile: HostedProfile): { offer: boolean; exempt: boolean; defaultPreference: DocumentsPreference } {
  const me = useMeOrNull();
  const eligible = issuingEligible(profile, me) && !issuesElsewhere(profile);
  const setup = useIssuingSetup(profile.id, eligible);
  const issuer = useIssuer(profile.id, eligible && !!setup.data?.canIssue);
  // An exempt dealer issues receipts only (review fix).
  return { offer: eligible && !!setup.data?.canIssue && issuer.data?.offerAfterSave === true, exempt: issuer.data?.dealerType === 'EXEMPT', defaultPreference: issuer.data?.defaultDocumentsPreference ?? 'ON_PAYMENT' };
}

/**
 * MUT-661: what Record payment may do about a document: whether the setup can issue here (the control is hidden when it
 * can't: the payment is recorded alone), and the profile default preference for a client with none of its own.
 * MUT-1296: hidden while the profile issues its invoices in another system.
 */
export function useIssueWithPayment(profile: HostedProfile): { canIssue: boolean; defaultPreference: DocumentsPreference } {
  const me = useMeOrNull();
  const eligible = issuingEligible(profile, me) && !issuesElsewhere(profile);
  const setup = useIssuingSetup(profile.id, eligible);
  const issuer = useIssuer(profile.id, eligible && !!setup.data?.canIssue);
  return { canIssue: eligible && !!setup.data?.canIssue, defaultPreference: issuer.data?.defaultDocumentsPreference ?? 'ON_PAYMENT' };
}

/**
 * MUT-1590: print a PDF blob (a counted PRINT copy) through a hidden same-origin frame and the browser's print dialog.
 * The blob URL is revoked after `afterprint` or after a minute. When the browser refuses to print the frame, `fallback`
 * runs instead (the viewer tab). MUT-2504: Safari prints a framed PDF blank, so there the pages are drawn and printed.
 */
export function printPdfBlob(blob: Blob, fallback: () => void): void {
  if (printsPdfFramesBlank()) {
    void printDrawnPages(blob).catch(fallback);
    return;
  }
  const url = URL.createObjectURL(blob);
  const frame = document.createElement('iframe');
  frame.style.cssText = 'position:fixed;inset-inline-end:0;bottom:0;width:0;height:0;border:0;visibility:hidden';
  frame.setAttribute('aria-hidden', 'true');
  const cleanup = () => {
    URL.revokeObjectURL(url);
    frame.remove();
  };
  frame.addEventListener(
    'load',
    () => {
      const view = frame.contentWindow;
      try {
        if (!view) throw new Error('no window');
        view.addEventListener('afterprint', cleanup, { once: true });
        view.focus();
        view.print();
      } catch {
        cleanup();
        fallback();
        return;
      }
      window.setTimeout(cleanup, PDF_VIEW_REVOKE_MS);
    },
    { once: true },
  );
  frame.src = url;
  document.body.append(frame);
}
