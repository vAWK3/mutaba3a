/* eslint-disable react-refresh/only-export-components */
import { useCallback, useRef, type ReactNode, type RefObject } from 'react';
import { Navigate, Outlet, createRootRoute, createRoute, createRouter, redirect, useNavigate, type RouterHistory } from '@tanstack/react-router';
import { useQuery, type QueryClient } from '@tanstack/react-query';
import { SignInPage, type ArrivalReason } from './pages/auth/SignInPage';
import { SetupPage } from './pages/auth/SetupPage';
import { MalafatOfficePage } from './pages/auth/malafat/MalafatOfficePage';
import { MalafatReturnPage } from './pages/auth/malafat/MalafatReturnPage';
import { IdentityReturnPage } from './pages/auth/identity/IdentityReturnPage';
import { SignupPage } from './pages/auth/SignupPage';
import { ChoosePlanPage } from './pages/auth/ChoosePlanPage';
import { parseChoosePlan } from './pages/auth/choosePlan';
import { JoinPage } from './pages/join/JoinPage';
import { RecoverPage } from './pages/auth/RecoverPage';
import { AuthGate, CaptureRedirect, DeskGate, EmailReceiptsRedirect, HomeRedirect, PlansRedirect, ProfileLayout, StartRedirect } from './session/AuthGate';
import { SupportLinkRedirect } from './support/SupportLinkRedirect';
import { SessionBridge } from './session/SessionBridge';
import { useLeaving } from './session/landingUrl';
import { ReloadToContinue } from './pages/auth/BootScreens';
import { CrashCard, Skeleton } from './components/QueryView';
import { useIncomeViewFacts } from './pages/views/incomeViews';
import { useBusinessTerms } from './i18n/BusinessTerms';
import { reportBoundaryError } from './observability/errorReporting';
import { type SearchWriteOptions, legacyOwedSearch, omitShellOverlay, type IncomeView, parseClientDetail, parseGlance, parseClients, parseConversionsPage, parseDeskWaiting, parseReviewPage, parseWaitingPage, parseDeskSearch, parseDocuments, parseExpensesViewPage, parseGroupDetail, parseGroupsPage, parseProjectPage, parseProjectsPage, parseMattersPage, parseHome, parseIncomePage, parseInvoicesPage, parseReceiptReview, type ExpenseView, parseReports, pickShellOverlay, parseReviewsSearch, type ReviewsSearch, parseBooksMonthSearch } from './data/filters';
import { BooksPage } from './pages/books/BooksPage';
import { BooksMonthPage } from './pages/books/BooksMonthPage';
import { IncomePage } from './pages/income/IncomePage';
import { InvoicesPage } from './pages/views/InvoicesPage';
import { InvoiceCopiesRow } from './components/invoices/InvoiceCopiesRow';
import { HomePage } from './pages/views/HomePage';
import { ReportsPage } from './pages/views/ReportsPage';
import { GlancePage } from './pages/views/GlancePage';
import { glanceShellProfile } from './data/verdict';
import { ClientsPage } from './pages/views/ClientsPage';
import { ClientDetailPage } from './pages/views/ClientDetailPage';
import { DocumentsPage } from './pages/views/DocumentsList';
import { ExpensesPage } from './pages/expenses/ExpensesPage';
import { LedgerPage } from './pages/ledger/LedgerPage';
import { parseLedgerPageSearch } from './pages/ledger/ledgerRules';
import { ConversionsPage } from './pages/views/ConversionsList';
import { ConversionsPlacePage } from './pages/conversions/ConversionsPlacePage';
import { parseConversionsPlace, useConversionsPlace, type ConversionsPlaceSearch } from './pages/conversions/conversionsPlace';
import { ExpenseGroupsPage } from './pages/views/ExpenseGroupsList';
import { ExpenseGroupDetail } from './pages/views/ExpenseGroupDetail';
import { ProjectsList } from './pages/views/ProjectsList';
import { MattersPage } from './pages/views/MattersPage';
import { ProjectPage } from './pages/views/ProjectPage';
import { BooksCheckPage, ClientBooksCheckPage } from './pages/check/BooksCheckPage';
import { parseBooksCheckSearch } from './pages/check/recordSearch';
import { DeskWaitingPage } from './pages/waiting/DeskWaitingPage';
import { WaitingPage } from './pages/waiting/WaitingPage';
import { useWaitingOn } from './data/waitingQueries';
import { ReviewPage } from './pages/review/ReviewPage';
import { StatementPage } from './pages/statements/StatementPage';
import { StatementsPage } from './pages/statements/StatementsPage';
import { StatementsPlacePage } from './pages/statements/StatementsPlacePage';
import { parseStatements, useStatementsPlace, type StatementsSearch } from './pages/statements/statementsPlace';
import { ApprovalQueuePage } from './pages/views/ApprovalQueue';
import { ReceiptReviewPage } from './pages/views/ReceiptReview';
import { SettingsPage } from './pages/settings/SettingsPage';
import { ProfilePage } from './pages/profile/ProfilePage';
import { VendorPage } from './pages/expenses/VendorPage';
import { parseVendorSearch, type VendorSearch } from './pages/suppliers/vendorSearch';
import { SuppliersPage } from './pages/suppliers/SuppliersPage';
import { UnassignedPage } from './pages/unassigned/UnassignedPage';
import { parseUnassigned, type UnassignedSearch } from './pages/unassigned/unassignedRules';
import { useUnassignedPlace } from './data/unassignedQueries';
import { parseSuppliers, useSuppliersPlace, type SuppliersSearch } from './pages/suppliers/suppliersRules';
import { parseProfilePageSearch } from './pages/profile/profileSections';
import { IssuedDocumentPage } from './pages/views/IssuedDocuments';
import { ConsentPage } from './pages/connect/ConsentPage';
import { AcceptInvitePage, WaitingInvitePage } from './pages/accountant-invite/AcceptInvitePage';
import { OwnerInvitePage } from './pages/owner-invite/OwnerInvitePage';
import { JoinFirmPage } from './pages/firm-invite/JoinFirmPage';
import { MembersPage } from './pages/members/MembersPage';
import { MonthClosePage } from './pages/members/MonthClosePage';
import { VatSummaryPage } from './pages/members/VatSummaryPage';
import { MailLinkPage } from './pages/mail-link/MailLinkPage';
import { MailOffPage } from './pages/mail-off/MailOffPage';
import { UploadLinkPage } from './pages/upload-link/UploadLinkPage';
import { Form101Page } from './pages/form-101/Form101Page';
import { VerifySenderPage } from './pages/verify-sender/VerifySenderPage';
import { DeviceCheckPage } from './pages/device-check/DeviceCheckPage';
import { ShareLinkPage } from './pages/share-link/ShareLinkPage';
import { StatementLinkPage } from './pages/statement-link/StatementLinkPage';
import { QuoteLinkPage } from './pages/quote-link/QuoteLinkPage';
import { BusinessPaperLinkPage } from './pages/business-paper-link/BusinessPaperLinkPage';
import { isSubmitter } from './data/roleAccess';
import { useQuotesPlace } from './data/quotePlaceQueries';
import { QuotesPage } from './pages/quotes/QuotesPage';
import { parseQuotes, type QuotesSearch } from './pages/quotes/quotesRules';
import { ChequesPage } from './pages/cheques/ChequesPage';
import { parseCheques, type ChequesSearch } from './pages/cheques/chequesRules';
import { useChequesPlace } from './pages/cheques/chequesPlace';
import { GoalsPage } from './pages/goals/GoalsPage';
import { parseGoals, type GoalsSearch } from './pages/goals/goalsSearch';
import { useGoalsPlace } from './data/goalsPlace';
import { BudgetPage } from './pages/budget/BudgetPage';
import { BUDGET_FEATURE, parseBudgetSearch } from './pages/budget/budgetRules';
import { BusinessPage } from './pages/business/BusinessPage';
import { PriceListPage } from './pages/price-list/PriceListPage';
import { priceListOn } from './data/priceList';
import { ClientBooksPage } from './pages/client-books/ClientBooksPage';
import { ReviewsPage } from './pages/client-books/reviews/ReviewsPage';
import { ClientBookPage } from './pages/client-books/ClientBookPage';
import { ClientDetailsPage } from './pages/client-books/ClientDetailsPage';
import { DeskPill } from './pages/client-books/DeskPill';
import { parseClientBookSearch, type ClientBookSearch } from './pages/client-books/clientBooksRules';
import { parseConsentSearch } from './pages/connect/consentSearch';
import { ConversationsRedirect } from './conversations/ConversationsRedirect';
import { HostedShell } from './shell/HostedShell';
import { supportsViewTransitionTypes, viewTransitionOption } from './shell/pageMotion';
import { LEGACY_PROFILES_SEGMENT, YOU_PARTS, isProfileSection, isSettingsGroup, legacyYouPath, legacyYouRedirect, parseYouSearch, profilePagePath, profileSheetPath, movedSectionPath, youPath, type ProfileSection, type SettingsGroup } from './shell/youRoutes';
import { useMe, useMeOrNull, useProfile } from './session/me';
import { useReviewInbox } from './data/reviewQueries';
import { useIsOperator, usePortalNav } from './session/features';
import { navKindOf } from './shell/places';
import { CreateLayer } from './shell/create/CreateLayer';
import { OperatorLayout } from './pages/operator/OperatorLayout';
import { OperatorSignupsPage } from './pages/operator/OperatorSignupsPage';
import { SignupHistory } from './pages/operator/SignupHistory';
import { selfServiceQuery, useSelfServiceDoors } from './session/selfServiceDoors';
import { OperatorAccountsPage } from './pages/operator/OperatorAccountsPage';
import { OperatorAccountPage } from './pages/operator/OperatorAccountPage';
import { OperatorYouPage } from './pages/operator/OperatorYouPage';
import { OperatorUsagePage } from './pages/operator/OperatorUsagePage';
import { OperatorPartnersPage } from './pages/operator/OperatorPartnersPage';
import { parsePartnersSearch, parseUsageSearch, type PartnersSearch, type UsageSearch } from './operator/reportSearch';
import { OperatorPilotEndingPage } from './pages/operator/OperatorPilotEndingPage';
import { OperatorMomentsPage } from './pages/operator/OperatorMomentsPage';
import { OperatorMail } from './pages/operator/OperatorMail';
import { OperatorReviewsPage, type OperatorReviewsSearch } from './pages/operator/OperatorReviewsPage';
import { OperatorProductNews } from './pages/operator/OperatorProductNews';
import { OperatorSupportPage } from './pages/operator/OperatorSupportPage';
import type { SupportQueueFilter } from './data/operatorSupportQueries';
import { visibleProfiles } from './data/visibleProfiles';

/** MUT-757: Accounts' address: the search text and the Pilot filter. */
function operatorAccountsSearch(q: string, pilot: boolean): { q?: string; pilot?: 1 } {
  return { ...(q ? { q } : {}), ...(pilot ? { pilot: 1 as const } : {}) };
}

/**
 * The portal's routes (hosted-portal.md §7.1, code-based like `src/router.tsx`).
 * The active profile is in the path, so it is deep-linkable and safe across
 * tabs; each list view's filters are its search params. The router is built by
 * a factory and never registered globally: `src` is one TypeScript program, and
 * a global registration would retype the app's own navigation. Every page
 * route hands its component `omitShellOverlay(search)`: the profile drawers'
 * keys belong to the shell, and must never reach a list (MUT-183 R1).
 */

type Raw = Record<string, unknown>;

function parseSignIn(raw: Raw): { next?: string; reason?: ArrivalReason } {
  const next = typeof raw.next === 'string' ? raw.next : undefined;
  const reason = raw.reason === 'expired' || raw.reason === 'signed_out' ? raw.reason : undefined;
  return { ...(next ? { next } : {}), ...(reason ? { reason } : {}) };
}

/**
 * Replace the route's search with `next` (one object, `replace` so filters never
 * pile up in history). The shell's own drawer keys (`?newProfile=`, etc.) ride
 * along unchanged — a page rewriting its own filters must never close a drawer
 * the shell opened (MUT-183 review finding: this used to drop them).
 */
function useReplaceSearch<T extends object>() {
  const navigate = useNavigate();
  // MUT-901: `push` is for the one write the person must be able to Back out of (Show after a save).
  return (next: T, options?: SearchWriteOptions) =>
    void navigate({ to: '.', search: (prev: Raw) => ({ ...pickShellOverlay(prev), ...next }), replace: !options?.push });
}

function RootLayout() {
  // MUT-2548: signed out and on the way to the website, no page of the account stays on screen
  const leaving = useLeaving((s) => s.leaving);
  return (
    <>
      <SessionBridge />
      {leaving ? null : <Outlet />}
    </>
  );
}

/** MUT-149 design D3: the frame itself crashed (no shell to keep), so the whole page asks for a reload. */
function FrameCrash() {
  return <ReloadToContinue />;
}

/** A page inside a profile crashed: the card takes the page's place; the shell and its navigation stay. */
const PAGE_CRASH = { errorComponent: CrashCard } as const;

export function createPortalRouter(queryClient: QueryClient, history?: RouterHistory) {
  const rootRoute = createRootRoute({ component: RootLayout, notFoundComponent: () => <Navigate to="/" replace /> });

  const signInRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: '/sign-in',
    validateSearch: parseSignIn,
    component: function SignIn() {
      const { next, reason } = signInRoute.useSearch();
      return <SignInPage next={next} reason={reason} />;
    },
  });

  /** A setup link's page (MUT-236): public like sign-in; the token is the fragment, which `SetupPage` strips. */
  const setupRoute = createRoute({ getParentRoute: () => rootRoute, path: '/setup', component: SetupPage });

  /** MUT-596: Sign in with Malafat, public like sign-in: the office step, and the return that runs the exchange. */
  const malafatRoute = createRoute({ getParentRoute: () => rootRoute, path: '/malafat', component: MalafatOfficePage });
  const malafatReturnRoute = createRoute({ getParentRoute: () => rootRoute, path: '/malafat/return', component: MalafatReturnPage });
  // BAR-38 (ADR-720): where the Barmajiyat page sends the person back, signed in there (the token rides in the fragment).
  const identityReturnRoute = createRoute({ getParentRoute: () => rootRoute, path: '/identity/return', component: IdentityReturnPage });

  /** MUT-368: the two self-service doors, public like sign-in; each asks GET /v1/self-service whether it is open. */
  const signupRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: '/signup',
    // MUT-365: the plan and period chosen on the website ride the link, so the picker opens on them.
    validateSearch: parseChoosePlan,
    component: function SignupWithPlan() {
      // Parsed again: the root route passes the raw query through, so an odd plan would otherwise reach the page.
      const chosen = parseChoosePlan(signupRoute.useSearch() as Raw);
      return <SignupPage chosen={chosen} />;
    },
  });
  /** MUT-365: the website's "Choose <plan>": Billing › Subscribe signed in, /signup with the plan signed out. */
  const choosePlanRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: '/choose-plan',
    validateSearch: parseChoosePlan,
    component: function ChoosePlan() {
      const chosen = parseChoosePlan(choosePlanRoute.useSearch() as Raw);
      return <ChoosePlanPage {...chosen} />;
    },
  });
  /** MUT-1019: a partner's link; public, signed-out only, the code only in memory. */
  const joinRoute = createRoute({ getParentRoute: () => rootRoute, path: '/join/$code', component: JoinPage });
  const recoverRoute = createRoute({ getParentRoute: () => rootRoute, path: '/recover', component: RecoverPage });

  /** MUT-2548: the welcome and the carry-over went with the records kept in a browser; their old links open the portal. */
  const retired = (path: string) =>
    createRoute({
      getParentRoute: () => rootRoute,
      path,
      beforeLoad: () => {
        throw redirect({ to: '/', replace: true });
      },
    });
  const welcomeRoute = retired('/welcome');
  const carryOverRoute = retired('/carry-over');
  const carryOverReceiveRoute = retired('/carry-over/receive');

  /**
   * MUT-562: the pages a stranger opens from a mail or a message, public like sign-in and working signed in too. Each
   * reads its token from the fragment and strips it at once.
   */
  const acceptInviteRoute = createRoute({ getParentRoute: () => rootRoute, path: '/accountant-invite', component: AcceptInvitePage });
  const waitingInviteRoute = createRoute({ getParentRoute: () => rootRoute, path: '/waiting-invite', component: WaitingInvitePage });
  /** MUT-1099: a co-owner invitation's page (and a handover request's, MUT-834); the token in the fragment. */
  const ownerInviteRoute = createRoute({ getParentRoute: () => rootRoute, path: '/owner-invite', component: OwnerInvitePage });
  /** MUT-1130 (MUT-306): a firm invitation's page, "Join {firm}?"; the token in the fragment, or `?id=` from the switcher's Invited row. */
  const firmInviteRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: '/firm-invite',
    validateSearch: (raw: Raw): { id?: string } => (typeof raw.id === 'string' ? { id: raw.id } : {}),
    component: JoinFirmPage,
  });
  const shareLinkRoute = createRoute({ getParentRoute: () => rootRoute, path: '/share', component: ShareLinkPage });
  /** MUT-665: a live statement link's page; public, the token in the fragment. */
  const statementLinkRoute = createRoute({ getParentRoute: () => rootRoute, path: '/s', component: StatementLinkPage });
  /** MUT-2214 (MUT-2010): a quote's public page; the token in the fragment. */
  const quoteLinkRoute = createRoute({ getParentRoute: () => rootRoute, path: '/q', component: QuoteLinkPage });
  // MUT-2224 (server MUT-2012): a business paper's public page, `/bp#<token>`.
  const businessPaperLinkRoute = createRoute({ getParentRoute: () => rootRoute, path: '/bp', component: BusinessPaperLinkPage });
  /** MUT-535 (D8): the monthly summary mail's turn-it-off page; its signed token names the person. */
  const mailOffRoute = createRoute({ getParentRoute: () => rootRoute, path: '/mail-off', component: MailOffPage });
  /** MUT-2052 (epic MUT-2048): a campaign mail's tagged link: on to the page it names. Public; with the app on the phone, the app opens instead. */
  const mailLinkRoute = createRoute({ getParentRoute: () => rootRoute, path: '/go/$token', component: MailLinkPage });
  /** MUT-998 (epic MUT-989): an employee's upload link; public, the token in the fragment, opens in Arabic. */
  const uploadLinkRoute = createRoute({ getParentRoute: () => rootRoute, path: '/u', component: UploadLinkPage });
  /** MUT-1904 (story MUT-1887): an employee's Form 101 invitation; public, the token in the fragment, opens in Arabic. */
  const form101Route = createRoute({ getParentRoute: () => rootRoute, path: '/101', component: Form101Page });
  // MUT-1075: the receipts-by-email verification link; public like /mail-off.
  const verifySenderRoute = createRoute({ getParentRoute: () => rootRoute, path: '/verify-sender', component: VerifySenderPage });
  /** MUT-1045 (ADR-378 §9): the phone's Turnstile check for Create an account; public, hands the token back to the app. */
  const deviceCheckRoute = createRoute({ getParentRoute: () => rootRoute, path: '/device-check', component: DeviceCheckPage });

  const authedRoute = createRoute({ getParentRoute: () => rootRoute, id: 'authed', component: AuthGate });

  /** `/`: on to the person's profile (its home). Not the profile's home page, which is `homeRoute`. */
  const rootRedirectRoute = createRoute({ getParentRoute: () => authedRoute, path: '/', component: HomeRedirect });

  /** Web fallback for the iOS/Android universal link when the app isn't installed (MUT-111). */
  const captureRoute = createRoute({ getParentRoute: () => authedRoute, path: '/capture', component: CaptureRedirect });

  /** MUT-2552: the receipts-by-email mails' two links, which carry no profile. */
  const plansRoute = createRoute({ getParentRoute: () => authedRoute, path: '/plans', component: PlansRedirect });
  const emailReceiptsRoute = createRoute({ getParentRoute: () => authedRoute, path: '/expenses/receipts', component: EmailReceiptsRedirect });

  /** MUT-1806: the welcome mail's three step links; one entry for every recipient, on to the first profile's page with its drawer open. */
  const startRoute = createRoute({
    getParentRoute: () => authedRoute,
    path: '/start/$step',
    validateSearch: (raw: Raw): { from?: 'welcome' } => (raw.from === 'welcome' ? { from: 'welcome' } : {}),
    component: function Start() {
      const { step } = startRoute.useParams();
      return <StartRedirect step={step} fromWelcome={startRoute.useSearch().from === 'welcome'} />;
    },
  });

  /** MUT-434: an agent asking to connect lands here from /oauth/authorize; signed in, no profile. */
  const connectApproveRoute = createRoute({
    getParentRoute: () => authedRoute,
    path: '/connect/approve',
    validateSearch: parseConsentSearch,
    component: function ConnectApprove() {
      return <ConsentPage search={connectApproveRoute.useSearch()} />;
    },
  });

  const profileRoute = createRoute({
    getParentRoute: () => authedRoute,
    path: '/p/$profileId',
    component: function Profile() {
      const { profileId } = profileRoute.useParams();
      return <ProfileLayout profileId={profileId} />;
    },
  });

  /**
   * MUT-657: the profile's home, at the bare path every inbound link already uses (E-1). A bare `?currency=` was the old
   * overview's key, so that address goes on to Owed, keeping the shell's keys, without a history entry of its own.
   */
  const homeRoute = createRoute({
    getParentRoute: () => profileRoute,
    ...PAGE_CRASH,
    path: '/',
    validateSearch: parseHome,
    beforeLoad: ({ location, params }) => {
      const owed = legacyOwedSearch(location.search as Raw);
      if (owed) throw redirect({ to: '/p/$profileId/owed', params, search: owed as never, replace: true });
    },
    component: function Home() {
      return <HomePage search={omitShellOverlay(homeRoute.useSearch())} setSearch={useReplaceSearch()} />;
    },
  });

  /**
   * MUT-1413: Income, one page at `/owed` (Owed's overview lived here since MUT-657). Owed · Received · To issue ·
   * Documents are its views, `?view=`; the old addresses below redirect to them.
   */
  const incomeRoute = createRoute({
    getParentRoute: () => profileRoute,
    ...PAGE_CRASH,
    path: '/owed',
    validateSearch: parseIncomePage,
    component: function Income() {
      return <IncomePage search={omitShellOverlay(incomeRoute.useSearch())} setSearch={useReplaceSearch()} />;
    },
  });

  /** MUT-509: Income › Invoices, the second tab of Income where the person's Business profile has the invoice inbox. */
  const invoicesRoute = createRoute({
    getParentRoute: () => profileRoute,
    ...PAGE_CRASH,
    path: '/owed/invoices',
    validateSearch: (raw: Raw) => ({ ...pickShellOverlay(raw), ...parseInvoicesPage(raw) }),
    component: function Invoices() {
      const search = omitShellOverlay(invoicesRoute.useSearch());
      const setSearch = useReplaceSearch();
      const profile = useProfile();
      const reviewOn = useReviewInbox();
      // MUT-2227 (ADR-603): on a business profile whose Income is Documents, the inbox is its State filter's To review, in place.
      const facts = useIncomeViewFacts();
      const businessTerms = useBusinessTerms(profile);
      const onBusiness = usePortalNav() && navKindOf(profile) === 'business';
      // MUT-2539: the copies address has its place on Business; its old address opens it there.
      if (onBusiness && search.copies) return <Navigate to={`/p/${profile.id}/business`} search={{ copies: 1 } as never} replace />;
      if (businessTerms && !facts.ready) return <Skeleton />;
      // With To review on, an opened invoice keeps this page (its review is only here); closing it goes on to Waiting for you.
      if (facts.documents && !(reviewOn && search.invoice)) {
        const { view: registered, ...inbox } = search;
        return <Navigate to={`/p/${profile.id}/owed`} search={{ view: 'documents', ...(registered ? {} : { state: 'to-review', ...inbox }) } as never} replace />;
      }
      // MUT-1630: with To review, the bare Invoices address lands on To review's Income (old links keep working); an open
      // invoice, the registered views and the copies address (its drawer moves with the profile chip, later) keep the page.
      if (reviewOn && !search.invoice && !search.copies && !search.view && !search.filter) return <Navigate to={`/p/${profile.id}/review`} search={{ view: 'income' }} replace />;
      // MUT-1297: the copies address's row (and its drawer, `?copies=1`) at the top of the page.
      return <InvoicesPage search={search} setSearch={setSearch} top={<InvoiceCopiesRow search={search} setSearch={setSearch} />} />;
    },
  });

  /** MUT-175: Reports — period, day and the All-profiles switch in the URL (DS4). */
  const reportsRoute = createRoute({
    getParentRoute: () => profileRoute,
    ...PAGE_CRASH,
    path: '/reports',
    validateSearch: parseReports,
    component: function Reports() {
      return <ReportsPage search={omitShellOverlay(reportsRoute.useSearch())} setSearch={useReplaceSearch()} />;
    },
  });

  /** MUT-1288 (epic MUT-1277): the firm's own books, for its Bookkeeper; an accountant reads them in the client's book. */
  const ledgerRoute = createRoute({
    getParentRoute: () => profileRoute,
    ...PAGE_CRASH,
    path: '/ledger',
    validateSearch: (raw: Raw) => parseLedgerPageSearch(raw),
    component: function Ledger() {
      const navigate = useNavigate();
      const setSearch = (period: Raw) => void navigate({ to: '.', search: ((prev: Raw) => ({ ...prev, preset: undefined, from: undefined, to: undefined, ...period })) as never, replace: true });
      return <LedgerPage profile={useProfile()} search={ledgerRoute.useSearch()} setSearch={(next) => setSearch(next as Raw)} />;
    },
  });

  const clientsRoute = createRoute({
    getParentRoute: () => profileRoute,
    ...PAGE_CRASH,
    path: '/clients',
    validateSearch: parseClients,
    component: function Clients() {
      return <ClientsPage filters={omitShellOverlay(clientsRoute.useSearch())} setFilters={useReplaceSearch()} />;
    },
  });

  const clientRoute = createRoute({
    getParentRoute: () => profileRoute,
    ...PAGE_CRASH,
    path: '/clients/$customerId',
    validateSearch: parseClientDetail,
    component: function Client() {
      const { customerId } = clientRoute.useParams();
      return <ClientDetailPage key={customerId} customerId={customerId} search={omitShellOverlay(clientRoute.useSearch())} setSearch={useReplaceSearch()} />;
    },
  });

  /**
   * MUT-1413 (ADR-192 E1): Receivables, Payments, Issued and To issue are Income's views now. Their old addresses (the phone's
   * links, mail, bookmarks) go on to the view with the search they came with, no history entry of their own.
   */
  const incomeViewRedirect = (path: string, view: IncomeView) =>
    createRoute({
      getParentRoute: () => profileRoute,
      path,
      beforeLoad: ({ location, params }) => {
        const raw = location.search as Raw;
        throw redirect({ to: '/p/$profileId/owed', params, search: { ...pickShellOverlay(raw), ...parseIncomePage({ ...raw, view }) } as never, replace: true });
      },
    });
  const receivablesRoute = incomeViewRedirect('/receivables', 'owed');
  const paymentsRoute = incomeViewRedirect('/payments', 'received');

  const documentsRoute = createRoute({
    getParentRoute: () => profileRoute,
    ...PAGE_CRASH,
    path: '/documents',
    validateSearch: parseDocuments,
    // MUT-2552: the quote-accepted mail linked here with the quote in `?open=`; that is the document's own page.
    beforeLoad: ({ location, params }) => {
      const open = (location.search as Raw).open;
      if (typeof open === 'string' && open !== '') throw redirect({ to: '/p/$profileId/documents/issued/$documentId', params: { ...params, documentId: open }, replace: true } as never);
    },
    component: function Documents() {
      return <DocumentsPage filters={omitShellOverlay(documentsRoute.useSearch())} setFilters={useReplaceSearch()} />;
    },
  });

  /** MUT-2549: Cheques, behind portal_nav; where it isn't the profile's, the address opens its home. */
  const chequesRoute = createRoute({
    getParentRoute: () => profileRoute,
    ...PAGE_CRASH,
    path: '/cheques',
    validateSearch: (raw: Raw) => ({ ...pickShellOverlay(raw), ...parseCheques(raw) }),
    component: function Cheques() {
      const profile = useProfile();
      const me = useMeOrNull();
      const place = useChequesPlace(profile);
      const setSearch = useReplaceSearch<ChequesSearch>();
      const raw = chequesRoute.useSearch() as Raw;
      if (!me) return null;
      if (!place) return <Navigate to={`/p/${profile.id}`} replace />;
      return <ChequesPage key={profile.id} profile={profile} search={parseCheques(raw)} setSearch={setSearch} />;
    },
  });

  /** MUT-2545 (ADR-764): Quotes, behind portal_nav; where it isn't the profile's, the address opens its home. */
  const quotesRoute = createRoute({
    getParentRoute: () => profileRoute,
    ...PAGE_CRASH,
    path: '/quotes',
    validateSearch: (raw: Raw) => ({ ...pickShellOverlay(raw), ...parseQuotes(raw) }),
    component: function Quotes() {
      const profile = useProfile();
      const me = useMeOrNull();
      const place = useQuotesPlace(profile);
      const setSearch = useReplaceSearch<QuotesSearch>();
      const raw = quotesRoute.useSearch() as Raw;
      if (!me) return null;
      if (!place) return <Navigate to={`/p/${profile.id}`} replace />;
      return <QuotesPage key={profile.id} profile={profile} search={parseQuotes(raw)} setSearch={setSearch} />;
    },
  });

  /** MUT-2461 (ADR-776): Goals, on You where both switches are on; anywhere else the address opens the profile's home. */
  const goalsRoute = createRoute({
    getParentRoute: () => profileRoute,
    ...PAGE_CRASH,
    path: '/goals',
    validateSearch: (raw: Raw) => ({ ...pickShellOverlay(raw), ...parseGoals(raw) }),
    component: function Goals() {
      const profile = useProfile();
      const me = useMeOrNull();
      const place = useGoalsPlace(profile);
      const setSearch = useReplaceSearch<GoalsSearch>();
      const raw = goalsRoute.useSearch() as Raw;
      if (!me) return null;
      if (!place) return <Navigate to={`/p/${profile.id}`} replace />;
      return <GoalsPage key={profile.id} profile={profile} search={parseGoals(raw)} setSearch={setSearch} />;
    },
  });

  /** MUT-1518 (ADR-743): the Budget page, from ✦ More. */
  const budgetRoute = createRoute({
    getParentRoute: () => profileRoute,
    ...PAGE_CRASH,
    path: '/budget',
    validateSearch: (raw: Raw) => ({ ...pickShellOverlay(raw), ...parseBudgetSearch(raw) }),
    component: function BudgetRoute() {
      const profile = useProfile();
      const me = useMeOrNull();
      const setSearch = useReplaceSearch();
      if (!me) return null;
      // Off for the person, or a submitter (no money summaries): the address goes Home.
      if (!me.user.features.includes(BUDGET_FEATURE) || isSubmitter(profile)) return <Navigate to={`/p/${profile.id}`} replace />;
      return <BudgetPage key={profile.id} profile={profile} search={parseBudgetSearch(budgetRoute.useSearch() as Raw)} setSearch={setSearch as never} />;
    },
  });

  /** MUT-2217 (W2): the Price list, a page under Income. */
  const priceListRoute = createRoute({
    getParentRoute: () => profileRoute,
    ...PAGE_CRASH,
    path: '/price-list',
    component: function PriceList() {
      const profile = useProfile();
      const me = useMeOrNull();
      // Epic MUT-2005 (dark): only for a person whose /v1/me names saved_items (flag or grant); a direct URL goes Home.
      if (!me) return null;
      if (!priceListOn(me.user.features)) return <Navigate to={`/p/${profile.id}`} replace />;
      return <PriceListPage profile={profile} />;
    },
  });

  /** MUT-570: issued documents, now Income's Documents view (MUT-1413). */
  const issuedRoute = incomeViewRedirect('/documents/issued', 'documents');

  const issuedDocumentRoute = createRoute({
    getParentRoute: () => profileRoute,
    ...PAGE_CRASH,
    path: '/documents/issued/$documentId',
    validateSearch: (raw: Raw) => ({ ...pickShellOverlay(raw), ...(raw.issued === true || raw.issued === 'true' ? { issued: true as const } : {}) }),
    component: function IssuedDocument() {
      const { documentId } = issuedDocumentRoute.useParams();
      return <IssuedDocumentPage key={documentId} profile={useProfile()} documentId={documentId} justIssued={issuedDocumentRoute.useSearch().issued === true} />;
    },
  });

  /** MUT-660: documents due, now Income's To issue view (MUT-1413). */
  const toIssueRoute = incomeViewRedirect('/documents/to-issue', 'to-issue');

  /**
   * MUT-1418: Expenses, one page. To review · Bills · Receipts · Needs receipt are its views, `?view=`; the old Receipts,
   * Bills and Needs receipt addresses below redirect to them with their search kept (ADR-192 E1).
   */
  // MUT-2251 (pick A): a vendor's own page, like a client's: Ledger, Documents, Details.
  const vendorRoute = createRoute({
    getParentRoute: () => profileRoute,
    ...PAGE_CRASH,
    path: '/vendors/$vendorId',
    validateSearch: (raw: Raw) => ({ ...pickShellOverlay(raw), ...parseVendorSearch(raw) }),
    component: function Vendor() {
      const { vendorId } = vendorRoute.useParams();
      return <VendorPage key={vendorId} vendorId={vendorId} search={parseVendorSearch(vendorRoute.useSearch() as Raw)} setSearch={useReplaceSearch<VendorSearch>()} />;
    },
  });
  /** MUT-2547: Unassigned, behind portal_nav; where it isn't the person's, the address opens the profile's home. */
  const unassignedRoute = createRoute({
    getParentRoute: () => profileRoute,
    ...PAGE_CRASH,
    path: '/unassigned',
    validateSearch: (raw: Raw) => ({ ...pickShellOverlay(raw), ...parseUnassigned(raw) }),
    component: function Unassigned() {
      const profile = useProfile();
      const place = useUnassignedPlace(profile);
      const setSearch = useReplaceSearch<UnassignedSearch>();
      const raw = unassignedRoute.useSearch() as Raw;
      if (!place) return <Navigate to={`/p/${profile.id}`} replace />;
      return <UnassignedPage key={profile.id} profile={profile} search={parseUnassigned(raw)} setSearch={setSearch} />;
    },
  });
  /** MUT-2551: the Suppliers list, behind portal_nav; where it isn't the profile's, the address opens its home. */
  const suppliersRoute = createRoute({
    getParentRoute: () => profileRoute,
    ...PAGE_CRASH,
    path: '/suppliers',
    validateSearch: (raw: Raw) => ({ ...pickShellOverlay(raw), ...parseSuppliers(raw) }),
    component: function Suppliers() {
      const profile = useProfile();
      const me = useMeOrNull();
      const place = useSuppliersPlace(profile);
      const setSearch = useReplaceSearch<SuppliersSearch>();
      const raw = suppliersRoute.useSearch() as Raw;
      if (!me) return null;
      if (!place) return <Navigate to={`/p/${profile.id}`} replace />;
      return <SuppliersPage key={profile.id} profile={profile} search={parseSuppliers(raw)} setSearch={setSearch} />;
    },
  });
  const expensesRoute = createRoute({
    getParentRoute: () => profileRoute,
    ...PAGE_CRASH,
    path: '/expenses',
    validateSearch: parseExpensesViewPage,
    component: function Expenses() {
      return <ExpensesPage search={omitShellOverlay(expensesRoute.useSearch())} setSearch={useReplaceSearch()} />;
    },
  });
  const expenseViewRedirect = (path: string, view: ExpenseView, layout?: 'grid') =>
    createRoute({
      getParentRoute: () => profileRoute,
      path,
      beforeLoad: ({ location, params }) => {
        const raw = location.search as Raw;
        throw redirect({ to: '/p/$profileId/expenses', params, search: { ...pickShellOverlay(raw), ...parseExpensesViewPage({ ...raw, view, ...(layout ? { layout } : {}) }) } as never, replace: true });
      },
    });

  /** ✦ Special › Events (MUT-2472, MUT-2470): the expense groups under their new name, a page of their own (not a tab of Expenses). */
  const eventsRoute = createRoute({
    getParentRoute: () => profileRoute,
    ...PAGE_CRASH,
    path: '/events',
    validateSearch: parseGroupsPage,
    component: function Events() {
      return <ExpenseGroupsPage search={omitShellOverlay(eventsRoute.useSearch())} setSearch={useReplaceSearch()} />;
    },
  });

  const eventRoute = createRoute({
    getParentRoute: () => profileRoute,
    ...PAGE_CRASH,
    path: '/events/$eventId',
    validateSearch: parseGroupDetail,
    component: function EventDetail() {
      const { eventId } = eventRoute.useParams();
      // Keyed: a different event starts with fresh marks, currency and filter (eng R9)
      return <ExpenseGroupDetail key={eventId} groupId={eventId} search={omitShellOverlay(eventRoute.useSearch())} setSearch={useReplaceSearch()} />;
    },
  });

  /** The old group addresses (MUT-268) open the event, whatever `projects_v2` says (MUT-2472, replaces MUT-1457's GroupsGone). */
  const groupsRoute = createRoute({
    getParentRoute: () => profileRoute,
    path: '/expenses/groups',
    beforeLoad: ({ location, params }) => {
      throw redirect({ to: '/p/$profileId/events', params, search: { ...pickShellOverlay(location.search as Raw), ...parseGroupsPage(location.search as Raw) } as never, replace: true });
    },
  });
  const groupRoute = createRoute({
    getParentRoute: () => profileRoute,
    path: '/expenses/groups/$groupId',
    beforeLoad: ({ location, params }) => {
      throw redirect({ to: '/p/$profileId/events/$eventId', params: { profileId: params.profileId, eventId: params.groupId }, search: { ...pickShellOverlay(location.search as Raw), ...parseGroupDetail(location.search as Raw) } as never, replace: true });
    },
  });

  /** ✦ More › Projects (MUT-1457, ADR-475). Reached only with projects_v2 on; off, the page tells the person it isn't there (404 shape: back to Expenses). */
  const projectsRoute = createRoute({
    getParentRoute: () => profileRoute,
    ...PAGE_CRASH,
    path: '/projects',
    validateSearch: parseProjectsPage,
    component: function Projects() {
      return <ProjectsList search={omitShellOverlay(projectsRoute.useSearch())} setSearch={useReplaceSearch()} />;
    },
  });

  /** MUT-2612 (ADR-793): Malafat's matters, their own place; a profile with none shows Home instead (the nav never offers it). */
  const mattersRoute = createRoute({
    getParentRoute: () => profileRoute,
    ...PAGE_CRASH,
    path: '/matters',
    validateSearch: (raw: Raw) => ({ ...pickShellOverlay(raw), ...parseMattersPage(raw) }),
    component: function Matters() {
      return <MattersPage search={omitShellOverlay(mattersRoute.useSearch())} setSearch={useReplaceSearch()} />;
    },
  });

  const projectRoute = createRoute({
    getParentRoute: () => profileRoute,
    ...PAGE_CRASH,
    path: '/projects/$projectId',
    validateSearch: parseProjectPage,
    component: function ProjectDetail() {
      const { projectId } = projectRoute.useParams();
      return <ProjectPage key={projectId} projectId={projectId} search={omitShellOverlay(projectRoute.useSearch())} setSearch={useReplaceSearch()} />;
    },
  });

  /** Expenses › Receipts (MUT-260 D1): now Documents' grid (MUT-2150; Receipts' grid before, To review before that). */
  const receiptsRoute = expenseViewRedirect('/expenses/receipts', 'receipts', 'grid');

  /** MUT-1062 (epic MUT-1055): Spent › Books check, a tab after Receipts. The page sends the person to Receipts when the check isn't theirs. */
  const booksCheckRoute = createRoute({
    getParentRoute: () => profileRoute,
    ...PAGE_CRASH,
    path: '/check',
    // MUT-2207: the record open in its drawer (`?record=expense:<id>&finding=<id>`), so Back closes it.
    validateSearch: (raw: Raw) => ({ ...pickShellOverlay(raw), ...parseBooksCheckSearch(raw) }),
    component: BooksCheckPage,
  });

  /** MUT-2817: the months and each month's five steps; without the server's months both send the person Home. */
  const booksRoute = createRoute({
    getParentRoute: () => profileRoute,
    ...PAGE_CRASH,
    path: '/books',
    validateSearch: (raw: Raw) => pickShellOverlay(raw),
    component: BooksPage,
  });
  const booksMonthRoute = createRoute({
    getParentRoute: () => profileRoute,
    ...PAGE_CRASH,
    path: '/books/$month',
    validateSearch: (raw: Raw) => ({ ...pickShellOverlay(raw), ...parseBooksMonthSearch(raw) }),
    component: function BooksMonth() {
      const { month } = booksMonthRoute.useParams();
      return <BooksMonthPage key={month} month={month} search={omitShellOverlay(booksMonthRoute.useSearch())} setSearch={useReplaceSearch()} />;
    },
  });

  /** MUT-1491 (epic MUT-1402): To review, one list for everything that arrives untyped; the page sends the person Home where the server has no `review_inbox`. */
  const reviewRoute = createRoute({
    getParentRoute: () => profileRoute,
    ...PAGE_CRASH,
    path: '/review',
    validateSearch: (raw: Raw) => ({ ...pickShellOverlay(raw), ...parseReviewPage(raw) }),
    component: function Review() {
      const profile = useProfile();
      const setSearch = useReplaceSearch();
      const search = omitShellOverlay(reviewRoute.useSearch());
      // MUT-2542: To review is Waiting for you's Check; the open item and the kind come along
      if (useWaitingOn()) return <Navigate to={`/p/${profile.id}/waiting`} search={(prev: Raw) => ({ ...pickShellOverlay(prev), filter: 'check', section: 'review', ...search })} state={(state) => state} replace />;
      return <ReviewPage search={search} setSearch={setSearch} />;
    },
  });

  /** MUT-2542 (epic MUT-2445): Waiting for you, everything that waits on the person; without the sidebar the page sends them to To review. */
  const waitingRoute = createRoute({
    getParentRoute: () => profileRoute,
    ...PAGE_CRASH,
    path: '/waiting',
    validateSearch: (raw: Raw) => ({ ...pickShellOverlay(raw), ...parseWaitingPage(raw) }),
    component: function Waiting() {
      const profile = useProfile();
      return <WaitingPage key={profile.id} search={omitShellOverlay(waitingRoute.useSearch())} setSearch={useReplaceSearch()} />;
    },
  });

  const receiptRoute = createRoute({
    getParentRoute: () => profileRoute,
    ...PAGE_CRASH,
    path: '/expenses/receipts/$receiptId',
    validateSearch: parseReceiptReview,
    component: function Receipt() {
      const { receiptId } = receiptRoute.useParams();
      // Keyed: another receipt starts a fresh form and attempt key (A2)
      return <ReceiptReviewPage key={receiptId} receiptId={receiptId} search={omitShellOverlay(receiptRoute.useSearch())} setSearch={useReplaceSearch()} />;
    },
  });

  /** MUT-307 (ux §3.2): Spent › To approve, an owner's and a bookkeeper's queue of submitters' waiting expenses. */
  const approvalRoute = createRoute({
    getParentRoute: () => profileRoute,
    ...PAGE_CRASH,
    path: '/expenses/approve',
    component: function Approve() {
      const profile = useProfile();
      // MUT-2542: the queue is Waiting for you's Approve. An owner with no staff has no role, and their old link opens it too
      return useWaitingOn() && !isSubmitter(profile) ? <Navigate to={`/p/${profile.id}/waiting`} search={{ filter: 'approve', section: 'expense_approval' }} replace /> : <ApprovalQueuePage />;
    },
  });

  /** Spent › Bills (MUT-309, ADR-360): now Expenses' Bills view (MUT-1418). */
  const billsRoute = expenseViewRedirect('/expenses/bills', 'bills');

  /** Spent › Statements and its statement page, and Spent › Needs receipt (MUT-793, MUT-794, epic MUT-790). */
  const statementsRoute = createRoute({
    getParentRoute: () => profileRoute,
    ...PAGE_CRASH,
    path: '/expenses/statements',
    validateSearch: (raw: Raw) => pickShellOverlay(raw),
    component: function Statements() {
      const profile = useProfile();
      const me = useMeOrNull();
      // MUT-2550: with the new navigation the old address opens the Statements place.
      const place = useStatementsPlace(profile);
      const raw = statementsRoute.useSearch() as Raw;
      if (!me) return null;
      if (place) return <Navigate to={`/p/${profile.id}/statements`} search={raw as never} replace />;
      return <StatementsPage />;
    },
  });

  const statementRoute = createRoute({
    getParentRoute: () => profileRoute,
    ...PAGE_CRASH,
    path: '/expenses/statements/$readId',
    validateSearch: (raw: Raw) => pickShellOverlay(raw),
    component: function Statement() {
      const { readId } = statementRoute.useParams();
      const profile = useProfile();
      const me = useMeOrNull();
      const place = useStatementsPlace(profile);
      const raw = statementRoute.useSearch() as Raw;
      if (!me) return null;
      if (place) return <Navigate to={`/p/${profile.id}/statements/${readId}`} search={raw as never} replace />;
      return <StatementPage key={readId} readId={readId} />;
    },
  });

  /** MUT-2550: the Statements place, behind portal_nav; without it the address opens the list under Expenses. */
  const statementsPlaceRoute = createRoute({
    getParentRoute: () => profileRoute,
    ...PAGE_CRASH,
    path: '/statements',
    validateSearch: (raw: Raw) => ({ ...pickShellOverlay(raw), ...parseStatements(raw) }),
    component: function StatementsPlace() {
      const profile = useProfile();
      const me = useMeOrNull();
      const place = useStatementsPlace(profile);
      const setSearch = useReplaceSearch<StatementsSearch>();
      const raw = statementsPlaceRoute.useSearch() as Raw;
      if (!me) return null;
      if (!place) return <Navigate to={`/p/${profile.id}/expenses/statements`} replace />;
      return <StatementsPlacePage key={profile.id} search={parseStatements(raw)} setSearch={setSearch} />;
    },
  });
  const statementPlaceRoute = createRoute({
    getParentRoute: () => profileRoute,
    ...PAGE_CRASH,
    path: '/statements/$readId',
    validateSearch: (raw: Raw) => pickShellOverlay(raw),
    component: function StatementInPlace() {
      const { readId } = statementPlaceRoute.useParams();
      const profile = useProfile();
      const me = useMeOrNull();
      const place = useStatementsPlace(profile);
      if (!me) return null;
      if (!place) return <Navigate to={`/p/${profile.id}/expenses/statements/${readId}`} replace />;
      return <StatementPage key={readId} readId={readId} />;
    },
  });

  const needsReceiptRoute = expenseViewRedirect('/expenses/needs-receipt', 'needs');

  const conversionsRoute = createRoute({
    getParentRoute: () => profileRoute,
    ...PAGE_CRASH,
    path: '/conversions',
    // MUT-2550: `q` is the place's search; the old list ignores it.
    validateSearch: (raw: Raw) => ({ ...parseConversionsPage(raw), ...parseConversionsPlace(raw) }),
    component: function Conversions() {
      const profile = useProfile();
      const place = useConversionsPlace(profile);
      const me = useMeOrNull();
      const setSearch = useReplaceSearch<ConversionsPlaceSearch>();
      const search = omitShellOverlay(conversionsRoute.useSearch()) as ConversionsPlaceSearch;
      if (!me) return null;
      if (place) return <ConversionsPlacePage key={profile.id} profile={profile} search={search} setSearch={setSearch} />;
      return <ConversionsPage filters={search} setFilters={setSearch} />;
    },
  });

  /**
   * MUT-448: the Glance, account-level Reports outside any profile (eng P1). The shell keeps a profile so its pill and
   * island stay (D8): the one the Reports icon was pressed on (`back`), unless it is locked or unreadable.
   */
  const glanceRoute = createRoute({
    getParentRoute: () => authedRoute,
    ...PAGE_CRASH,
    path: '/reports',
    validateSearch: parseGlance,
    component: function Glance() {
      const search = parseGlance(omitShellOverlay(glanceRoute.useSearch()));
      const me = useMe();
      const nav = usePortalNav();
      const shell = glanceShellProfile(visibleProfiles(me, me.profiles), search.back?.split('/')[2], me);
      return (
        <HostedShell profile={shell}>
          <GlancePage search={search} setSearch={useReplaceSearch()} shell={shell} />
          {nav && shell && <CreateLayer profile={shell} />}
        </HostedShell>
      );
    },
  });

  /**
   * MUT-425: the You page, one route per part, inside the open profile (`/p/:id/you…`) and without one (`/you…`, for
   * a person with no profile or on one they lost, eng D3). `from` is the only search the page reads (eng D3), and it
   * is parsed again at the page: TanStack carries every raw key into a route's search, so a `?from=bogus` would
   * otherwise reach the page past `validateSearch` (the same reason pages take `omitShellOverlay(search)`).
   */
  const youRoutes = YOU_PARTS.map((part) => {
    // MUT-1577: the You tabs are Settings now: every old path redirects (replace) to its group, search kept (`from`, `back`, drawer keys).
    const path = legacyYouPath(null, part);
    const inProfile = createRoute({
      getParentRoute: () => profileRoute,
      path,
      component: function YouPartRedirect() {
        const profile = useProfile();
        const search = inProfile.useSearch() as Raw;
        return <Navigate to={legacyYouRedirect(profile.id, part)} search={search as never} replace />;
      },
    });
    const noProfile = createRoute({
      getParentRoute: () => authedRoute,
      path,
      component: function YouPartWithoutProfileRedirect() {
        const search = noProfile.useSearch() as Raw;
        return <Navigate to={legacyYouRedirect(null, part)} search={search as never} replace />;
      },
    });
    return { inProfile, noProfile };
  });

  /**
   * MUT-1577 (ADR-49x): Settings, `/p/:id/settings[/<group>]` inside the open profile and `/settings[/<group>]` without one
   * (a person with no profile, or one they lost). An unknown group is the list. `from` and `back`
   * are the only searches the page reads, parsed again at the page (TanStack carries every raw key into a route's search).
   */
  const settingsRoutes = [undefined, '$group'].map((segment) => {
    const path = segment ? `/settings/${segment}` : '/settings';
    const groupOf = (params: Record<string, string>): SettingsGroup | null => (isSettingsGroup(params.group) ? params.group : null);
    const inProfile = createRoute({
      getParentRoute: () => profileRoute,
      ...PAGE_CRASH,
      path,
      validateSearch: parseYouSearch,
      component: function SettingsInProfile() {
        const group = groupOf(inProfile.useParams() as Record<string, string>);
        return <SettingsPage group={group} profile={useProfile()} search={parseYouSearch(inProfile.useSearch())} />;
      },
    });
    const noProfile = createRoute({
      getParentRoute: () => authedRoute,
      path,
      validateSearch: parseYouSearch,
      component: function SettingsWithoutProfile() {
        const group = groupOf(noProfile.useParams() as Record<string, string>);
        return (
          <HostedShell profile={null}>
            <SettingsPage group={group} profile={null} search={parseYouSearch(noProfile.useSearch())} />
          </HostedShell>
        );
      },
    });
    return { inProfile, noProfile };
  });

  /**
   * MUT-1389 (Model 2): the You page lost its Profiles tab. `/p/:id/you/profiles` and the bare `/p/:id/you` (which was that
   * tab) go to the profile with the chip's sheet open (`?profiles=1`), the way a bare `/you` goes to Account; without a profile
   * there is no sheet, so `/` decides where the person lands. The drawer keys (`?newProfile`, `?manageProfiles`, `?schedule`,
   * `?categories`) are not on these addresses: they stay on the page they open over.
   */
  const youProfilesRedirects = [LEGACY_PROFILES_SEGMENT, ''].map((segment) => {
    const path = segment ? `/you/${segment}` : '/you';
    const inProfile = createRoute({
      getParentRoute: () => profileRoute,
      path,
      component: function YouProfilesRedirect() {
        const profile = useProfile();
        return <Navigate {...profileSheetPath(profile.id)} replace />;
      },
    });
    const noProfile = createRoute({ getParentRoute: () => authedRoute, path, component: () => <Navigate to={segment ? '/' : youPath(null, 'account')} replace /> });
    return { inProfile, noProfile };
  });

  /**
   * MUT-562 (layout C): the accountant's Client books desk, outside any profile, with its own pill. Only the desk's own search keys reach the page (AC3: no drawer).
   */
  function Desk({ children }: { children: ReactNode }) {
    return (
      <HostedShell profile={null} pill={<DeskPill />}>
        {children}
      </HostedShell>
    );
  }

  const clientBooksRoute = createRoute({
    getParentRoute: () => authedRoute,
    ...PAGE_CRASH,
    path: '/client-books',
    validateSearch: parseDeskSearch,
    component: () => (
      <DeskGate>
        <Desk>
          <ClientBooksPage />
        </Desk>
      </DeskGate>
    ),
  });

  /**
   * MUT-984's "From your accountant" addresses (`/messages`, and `/messages/<id>` in the mails sent before). MUT-1712,
   * MUT-1715: the page is gone; both land on the conversation door.
   */
  const messagesRoute = createRoute({
    getParentRoute: () => authedRoute,
    ...PAGE_CRASH,
    path: '/messages',
    component: () => (
      <HostedShell profile={null}>
        <ConversationsRedirect />
      </HostedShell>
    ),
  });
  const messageRoute = createRoute({
    getParentRoute: () => authedRoute,
    ...PAGE_CRASH,
    path: '/messages/$id',
    component: () => (
      <HostedShell profile={null}>
        <ConversationsRedirect />
      </HostedShell>
    ),
  });

  /**
   * MUT-1384 (AC15, ADR-476 §9): the support mail's link. Signed in it opens the person's first profile's Home with the
   * thread drawer (`?thread=`), or You › Help without a profile; the drawer itself sends an id that isn't theirs to
   * Your questions. Signed out, the gate signs in first and comes back here.
   */
  const supportLinkRoute = createRoute({
    getParentRoute: () => authedRoute,
    path: '/support/$threadId',
    component: function SupportLink() {
      return <SupportLinkRedirect threadId={supportLinkRoute.useParams().threadId} />;
    },
  });

  /**
   * MUT-2270 (epic MUT-2250, layout B): the reviewer's Reviews, a desk page with the item in the URL. The page itself sends
   * anyone who isn't a reviewer with the desk on to `/`, as an unknown address does.
   */
  const reviewsRoute = createRoute({
    getParentRoute: () => authedRoute,
    ...PAGE_CRASH,
    path: '/client-books/reviews',
    validateSearch: (raw: Raw) => parseReviewsSearch(raw),
    component: function Reviews() {
      const navigate = useNavigate();
      const search = parseReviewsSearch(reviewsRoute.useSearch());
      const setSearch = (next: ReviewsSearch, push = false) => void navigate({ to: '.', search: parseReviewsSearch(next as Raw), replace: !push });
      return (
        <Desk>
          <ReviewsPage search={search} setSearch={setSearch} />
        </Desk>
      );
    },
  });

  /** MUT-2542: the accountant's Waiting for you, across their clients. */
  const deskWaitingRoute = createRoute({
    getParentRoute: () => authedRoute,
    ...PAGE_CRASH,
    path: '/client-books/waiting',
    validateSearch: (raw: Raw) => ({ ...pickShellOverlay(raw), ...parseDeskWaiting(raw) }),
    component: function DeskWaiting() {
      return (
        <Desk>
          <DeskWaitingPage search={omitShellOverlay(deskWaitingRoute.useSearch())} setSearch={useReplaceSearch()} />
        </Desk>
      );
    },
  });

  const clientBookRoute = createRoute({
    getParentRoute: () => authedRoute,
    ...PAGE_CRASH,
    path: '/client-books/$profileId',
    validateSearch: parseClientBookSearch,
    component: function ClientBook() {
      const { profileId } = clientBookRoute.useParams();
      const navigate = useNavigate();
      const search = parseClientBookSearch(clientBookRoute.useSearch());
      const setSearch = (next: ClientBookSearch) => void navigate({ to: '.', search: parseClientBookSearch(next as Raw), replace: true });
      return (
        <Desk>
          <ClientBookPage key={profileId} profileId={profileId} search={search} setSearch={setSearch} />
        </Desk>
      );
    },
  });

  /** MUT-1412 (epic MUT-1400): Full details, the one place an accountant edits a client's registration details, number and notes. */
  const clientDetailsRoute = createRoute({
    getParentRoute: () => authedRoute,
    ...PAGE_CRASH,
    path: '/client-books/$profileId/details',
    component: function ClientDetails() {
      const { profileId } = clientDetailsRoute.useParams();
      return (
        <Desk>
          <ClientDetailsPage key={profileId} profileId={profileId} />
        </Desk>
      );
    },
  });

  /** MUT-1062: an accountant reads a client's books check, under the Client books breadcrumb. */
  const clientBooksCheckRoute = createRoute({
    getParentRoute: () => authedRoute,
    ...PAGE_CRASH,
    path: '/client-books/$profileId/check',
    validateSearch: (raw: Raw) => parseBooksCheckSearch(raw),
    component: function ClientBooksCheck() {
      const { profileId } = clientBooksCheckRoute.useParams();
      return (
        <Desk>
          <ClientBooksCheckPage key={profileId} profileId={profileId} />
        </Desk>
      );
    },
  });

  /**
   * MUT-1657 (You area, ux R5): the old pages of one profile's own things are sections of its settings page now. Each old
   * address redirects (replace) to its section of the open profile, its search kept (`?invite`, `?employee`, `?step`), so
   * the mails and pushes already sent keep working. MUT-561 Sharing → Accountant, MUT-995 Employees, MUT-646 Invoicing.
   */
  const legacySectionRoutes = (
    [
      ['/you/sharing', 'accountant'],
      ['/you/employees', 'employees'],
      ['/you/invoicing', 'invoicing'],
    ] as const satisfies ReadonlyArray<readonly [string, ProfileSection]>
  ).map(([path, section]) => {
    const route = createRoute({
      getParentRoute: () => profileRoute,
      path,
      component: function LegacySectionRedirect() {
        const profile = useProfile();
        const search = route.useSearch() as Raw;
        return <Navigate to={profilePagePath(profile.id, profile.id, section)} search={search as never} replace />;
      },
    });
    return route;
  });

  /**
   * MUT-1657 (You area Y1): one profile's settings, `/p/:id/profiles/:editId[/:section]`. `:id` is the work profile (the
   * chrome's), `:editId` the profile edited, which may be another of the person's profiles: nothing switches. An unknown
   * section is the page itself. The search is parsed again at the page (TanStack carries every raw key).
   */
  const profilePageRoutes = [undefined, '$section'].map((segment) => {
    const route = createRoute({
      getParentRoute: () => profileRoute,
      ...PAGE_CRASH,
      path: segment ? `/profiles/$editId/${segment}` : '/profiles/$editId',
      validateSearch: (raw: Raw) => ({ ...pickShellOverlay(raw), ...parseProfilePageSearch(raw) }),
      component: function ProfileSettings() {
        const params = route.useParams() as Record<string, string>;
        const section = isProfileSection(params.section) ? params.section : null;
        const work = useProfile();
        const search = route.useSearch() as Raw;
        const moved = movedSectionPath(work.id, params.editId, params.section);
        if (moved) return <Navigate to={moved} search={search as never} replace />;
        return <ProfilePage key={params.editId} work={work} editId={params.editId} section={section} search={parseProfilePageSearch(search)} />;
      },
    });
    return route;
  });

  /** MUT-2540: Business, everything about the organization in one place. Off (`portal_nav`) or on a profile without one, the address goes Home. */
  const businessRoute = createRoute({
    getParentRoute: () => profileRoute,
    ...PAGE_CRASH,
    path: '/business',
    // MUT-2539: Copies from another program opens here (`?copies=1`)
    validateSearch: (raw: Raw) => ({ ...pickShellOverlay(raw), ...(parseInvoicesPage(raw).copies ? { copies: 1 as const } : {}) }),
    component: function Business() {
      const setSearch = useReplaceSearch<{ copies?: 1 }>();
      const { copies } = businessRoute.useSearch();
      const profile = useProfile();
      if (!usePortalNav() || navKindOf(profile) !== 'business') return <Navigate to={`/p/${profile.id}`} replace />;
      return <BusinessPage profile={profile} copiesOpen={copies === 1} setCopiesOpen={(open) => setSearch(open ? { copies: 1 } : {})} />;
    },
  });

  /** MUT-1130 (MUT-298 DR1): Firm › Members, for a firm's owner (and, read-only, its bookkeeper). */
  const firmRoute = createRoute({
    getParentRoute: () => profileRoute,
    ...PAGE_CRASH,
    path: '/firm',
    component: function Firm() {
      return <MembersPage profile={useProfile()} />;
    },
  });

  /** MUT-313 (ux §3.5, Basel's pick B): Firm › VAT, the VAT summary for the accountant, for an owner and a bookkeeper. */
  const firmVatRoute = createRoute({
    getParentRoute: () => profileRoute,
    ...PAGE_CRASH,
    path: '/firm/vat',
    component: function FirmVat() {
      return <VatSummaryPage profile={useProfile()} />;
    },
  });

  /** MUT-312 (ux §3.3): Firm › Month close, for an owner and a bookkeeper. */
  const firmCloseRoute = createRoute({
    getParentRoute: () => profileRoute,
    ...PAGE_CRASH,
    path: '/firm/close',
    component: function FirmClose() {
      return <MonthClosePage profile={useProfile()} />;
    },
  });

  /**
   * MUT-460 (ADR-213, design 6A): the operator console, outside any profile. Only an operator (/v1/me says so) sees it;
   * anyone else gets the not-found answer every unknown path gets, and the server's gate refuses them regardless.
   */
  // MUT-737: with open sign-up there is no review queue, so the console opens on Accounts (once the doors are known).
  const operatorRoute = createRoute({
    getParentRoute: () => authedRoute,
    path: '/operator',
    component: function OperatorIndex() {
      const doors = useQuery(selfServiceQuery);
      if (doors.isPending) return null;
      return <Navigate to={doors.data?.openSignup ? '/operator/accounts' : '/operator/signups'} replace />;
    },
  });
  /** Every operator page: a non-operator goes Home. */
  function OperatorPage({ children }: { children: (heading: RefObject<HTMLHeadingElement | null>) => ReactNode }) {
    const operator = useIsOperator();
    const heading = useRef<HTMLHeadingElement>(null);
    if (!operator) return <Navigate to="/" replace />;
    return (
      <HostedShell profile={null}>
        <OperatorLayout headingRef={heading}>{children(heading)}</OperatorLayout>
      </HostedShell>
    );
  }

  const operatorSignupsRoute = createRoute({
    getParentRoute: () => authedRoute,
    ...PAGE_CRASH,
    path: '/operator/signups',
    // MUT-737: with open sign-up there is nothing to review; an old link shows the read-only history.
    component: function OperatorSignups() {
      const openSignup = useSelfServiceDoors().openSignup;
      return <OperatorPage>{(heading) => (openSignup ? <SignupHistory /> : <OperatorSignupsPage headingRef={heading} />)}</OperatorPage>;
    },
  });

  /**
   * MUT-527: every account, filtered by `?q=` (MUT-461's `?email=` links still land, as the query). Typing replaces the
   * address rather than adding to history, so Back leaves the list instead of stepping through each letter.
   */
  const operatorAccountsRoute = createRoute({
    getParentRoute: () => authedRoute,
    ...PAGE_CRASH,
    path: '/operator/accounts',
    validateSearch: (search: Record<string, unknown>): { q?: string; pilot?: 1; view?: 'signups' } => {
      const q = typeof search.q === 'string' ? search.q : typeof search.email === 'string' ? search.email : '';
      // MUT-757: `?pilot=1`, the Pilot filter. MUT-737: `?view=signups`, the sign-up history.
      const pilot = search.pilot === 1 || search.pilot === '1' || search.pilot === true || search.pilot === 'true';
      return { ...(q.trim() ? { q: q.trim() } : {}), ...(pilot ? { pilot: 1 as const } : {}), ...(search.view === 'signups' ? { view: 'signups' as const } : {}) };
    },
    component: function OperatorAccounts() {
      const { q = '', pilot, view } = operatorAccountsRoute.useSearch();
      const navigate = useNavigate();
      const onSearch = useCallback((next: string) => void navigate({ to: '/operator/accounts', search: operatorAccountsSearch(next, pilot === 1), replace: true }), [navigate, pilot]);
      const onPilot = useCallback((next: boolean) => void navigate({ to: '/operator/accounts', search: operatorAccountsSearch(q, next), replace: true }), [navigate, q]);
      const onView = useCallback((next: 'all' | 'signups') => void navigate({ to: '/operator/accounts', search: next === 'signups' ? { view: 'signups' as const } : {} }), [navigate]);
      return <OperatorPage>{() => <OperatorAccountsPage q={q} pilot={pilot === 1} onSearch={onSearch} onPilot={onPilot} view={view} onView={onView} />}</OperatorPage>;
    },
  });

  /** MUT-527: the operator's own settings: their mark, passkeys, step-up and features. */
  const operatorYouRoute = createRoute({
    getParentRoute: () => authedRoute,
    ...PAGE_CRASH,
    path: '/operator/you',
    component: () => <OperatorPage>{() => <OperatorYouPage />}</OperatorPage>,
  });

  /** MUT-461 (5A): one account and its actions. */
  const operatorAccountRoute = createRoute({
    getParentRoute: () => authedRoute,
    ...PAGE_CRASH,
    path: '/operator/accounts/$userId',
    // MUT-462 (14A): `?grant=new` opens the grant drawer.
    validateSearch: (search: Record<string, unknown>): { grant?: 'new' } => (search.grant === 'new' ? { grant: 'new' } : {}),
    component: function OperatorAccount() {
      const { userId } = operatorAccountRoute.useParams();
      const { grant } = operatorAccountRoute.useSearch();
      const navigate = useNavigate();
      const onGrantOpen = (open: boolean) => void navigate({ to: '/operator/accounts/$userId', params: { userId }, search: open ? { grant: 'new' } : {} });
      return <OperatorPage>{() => <OperatorAccountPage key={userId} userId={userId} grantOpen={grant === 'new'} onGrantOpen={onGrantOpen} />}</OperatorPage>;
    },
  });

  /** MUT-735 (ADR-281): usage per plan, the people near or at a cap, and the busiest routes. */
  const operatorUsageRoute = createRoute({
    getParentRoute: () => authedRoute,
    ...PAGE_CRASH,
    path: '/operator/usage',
    validateSearch: parseUsageSearch,
    component: function Usage() {
      const setSearch = useReplaceSearch<UsageSearch>();
      const search = parseUsageSearch(operatorUsageRoute.useSearch() as Raw);
      return <OperatorPage>{() => <OperatorUsagePage search={search} setSearch={setSearch} />}</OperatorPage>;
    },
  });

  /** MUT-1020 (epic MUT-579): the partner funnel, after Usage; the server answers 404 while PARTNER_PROGRAM is off. */
  const operatorPartnersRoute = createRoute({
    getParentRoute: () => authedRoute,
    ...PAGE_CRASH,
    path: '/operator/partners',
    validateSearch: parsePartnersSearch,
    component: function Partners() {
      const setSearch = useReplaceSearch<PartnersSearch>();
      const search = parsePartnersSearch(operatorPartnersRoute.useSearch() as Raw);
      return <OperatorPage>{() => <OperatorPartnersPage search={search} setSearch={setSearch} />}</OperatorPage>;
    },
  });

  /** MUT-1108 (epic MUT-1101): the testers whose pilot ends within 30 days or is in its grace, with the recap and a WhatsApp draft. */
  const operatorPilotEndingRoute = createRoute({
    getParentRoute: () => authedRoute,
    ...PAGE_CRASH,
    path: '/operator/pilot-ending',
    component: () => <OperatorPage>{() => <OperatorPilotEndingPage />}</OperatorPage>,
  });

  /** MUT-1232 (epic MUT-1222): every moment with its switch, shown, answers, goal rate and the holdout's, after Usage. */
  const operatorMomentsRoute = createRoute({
    getParentRoute: () => authedRoute,
    ...PAGE_CRASH,
    path: '/operator/moments',
    component: () => <OperatorPage>{() => <OperatorMomentsPage />}</OperatorPage>,
  });

  /**
   * MUT-1385 (S1d, epic MUT-1238): Operator › Messages, the support desk. `?filter=` (mine, unassigned, p1), `?status=closed`
   * and `?settings=1` (Desk settings) live in the address; `/operator/support/<id>` (the alert and nudge mails' link)
   * opens that thread as a drawer over the queue. The desk answers while SUPPORT_DESK_ENABLED is off, so staff can test.
   */
  type SupportSearch = { filter?: Exclude<SupportQueueFilter, 'all'>; status?: 'closed'; settings?: 1 };
  const supportSearch = (search: Record<string, unknown>): SupportSearch => ({
    ...(search.filter === 'mine' || search.filter === 'unassigned' || search.filter === 'p1' ? { filter: search.filter } : {}),
    ...(search.status === 'closed' ? { status: 'closed' as const } : {}),
    ...(search.settings === 1 || search.settings === '1' ? { settings: 1 as const } : {}),
  });
  function OperatorSupport({ search, threadId }: { search: SupportSearch; threadId: string | null }) {
    const navigate = useNavigate();
    const go = (next: SupportSearch, to: '/operator/support' | null = null) =>
      void (to || !threadId ? navigate({ to: '/operator/support', search: next }) : navigate({ to: '/operator/support/$threadId', params: { threadId }, search: next }));
    return (
      <OperatorPage>
        {() => (
          <OperatorSupportPage
            filter={search.filter ?? 'all'}
            status={search.status ?? 'active'}
            threadId={threadId}
            settingsOpen={search.settings === 1}
            onFilter={(filter) => go({ ...search, filter: filter === 'all' ? undefined : filter })}
            onStatus={(status) => go({ ...search, status: status === 'closed' ? 'closed' : undefined })}
            onSettings={(open) => go({ ...search, settings: open ? 1 : undefined })}
            onCloseThread={() => go(search, '/operator/support')}
          />
        )}
      </OperatorPage>
    );
  }
  const operatorSupportRoute = createRoute({
    getParentRoute: () => authedRoute,
    ...PAGE_CRASH,
    path: '/operator/support',
    validateSearch: supportSearch,
    component: function OperatorSupportQueue() {
      return <OperatorSupport search={operatorSupportRoute.useSearch()} threadId={null} />;
    },
  });
  const operatorSupportThreadRoute = createRoute({
    getParentRoute: () => authedRoute,
    ...PAGE_CRASH,
    path: '/operator/support/$threadId',
    validateSearch: supportSearch,
    component: function OperatorSupportThreadPage() {
      return <OperatorSupport search={operatorSupportThreadRoute.useSearch()} threadId={operatorSupportThreadRoute.useParams().threadId} />;
    },
  });

  /** MUT-1233 (epic MUT-1222): the monthly product-news issues: draft, preview per language, Approve, Send. */
  const operatorProductNewsRoute = createRoute({
    getParentRoute: () => authedRoute,
    ...PAGE_CRASH,
    path: '/operator/product-news',
    component: () => <OperatorPage>{() => <OperatorProductNews />}</OperatorPage>,
  });

  /** MUT-2052 (epic MUT-2048): what each campaign mail did. */
  /** MUT-2271 (epic MUT-2250): Operator › Reviews; `?status=`, `?item=` (the drawer) and `?newReview=1`. */
  const REVIEW_STATUSES = ['open', 'to_confirm', 'answered', 'approved', 'changes_asked', 'closed'] as const;
  const UUID_SHAPE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  const operatorReviewsSearch = (raw: Raw): OperatorReviewsSearch => ({
    ...(REVIEW_STATUSES.includes(raw.status as (typeof REVIEW_STATUSES)[number]) ? { status: raw.status as (typeof REVIEW_STATUSES)[number] } : {}),
    ...(typeof raw.item === 'string' && UUID_SHAPE.test(raw.item) ? { item: raw.item } : {}),
    ...(raw.newReview === true || raw.newReview === '1' || raw.newReview === 1 || raw.newReview === 'true' ? { newReview: true as const } : {}),
  });
  const operatorReviewsRoute = createRoute({
    getParentRoute: () => authedRoute,
    ...PAGE_CRASH,
    path: '/operator/reviews',
    validateSearch: operatorReviewsSearch,
    component: function OperatorReviews() {
      const navigate = useNavigate();
      const search = operatorReviewsSearch(operatorReviewsRoute.useSearch());
      return <OperatorPage>{() => <OperatorReviewsPage search={search} setSearch={(next) => void navigate({ to: '.', search: operatorReviewsSearch(next as Raw), replace: true })} />}</OperatorPage>;
    },
  });

  const operatorMailRoute = createRoute({
    getParentRoute: () => authedRoute,
    ...PAGE_CRASH,
    path: '/operator/mail',
    component: () => <OperatorPage>{() => <OperatorMail />}</OperatorPage>,
  });

  const routeTree = rootRoute.addChildren([
    signInRoute,
    setupRoute,
    malafatRoute,
    malafatReturnRoute,
    identityReturnRoute,
    signupRoute,
    choosePlanRoute,
    joinRoute,
    recoverRoute,
    carryOverRoute,
    carryOverReceiveRoute,
    welcomeRoute,
    acceptInviteRoute,
    waitingInviteRoute,
    ownerInviteRoute,
    firmInviteRoute,
    shareLinkRoute,
    statementLinkRoute,
    quoteLinkRoute,
    businessPaperLinkRoute,
    mailOffRoute,
    mailLinkRoute,
    uploadLinkRoute,
    form101Route,
    verifySenderRoute,
    deviceCheckRoute,
    authedRoute.addChildren([
      rootRedirectRoute,
      captureRoute,
      plansRoute,
      emailReceiptsRoute,
      startRoute,
      connectApproveRoute,
      glanceRoute,
      clientBooksRoute,
      reviewsRoute,
      deskWaitingRoute,
      clientBookRoute,
      clientBooksCheckRoute,
      clientDetailsRoute,
      messagesRoute,
      messageRoute,
      supportLinkRoute,
      operatorRoute,
      operatorUsageRoute,
      operatorPartnersRoute,
      operatorPilotEndingRoute,
      operatorMomentsRoute,
      operatorProductNewsRoute,
      operatorMailRoute,
      operatorReviewsRoute,
      operatorSupportRoute,
      operatorSupportThreadRoute,
      operatorSignupsRoute,
      operatorAccountsRoute,
      operatorAccountRoute,
      operatorYouRoute,
      ...youRoutes.map((route) => route.noProfile),
      ...settingsRoutes.map((route) => route.noProfile),
      ...youProfilesRedirects.map((route) => route.noProfile),
      profileRoute.addChildren([
        homeRoute,
        incomeRoute,
        invoicesRoute,
        reportsRoute,
        ledgerRoute,
        clientsRoute,
        clientRoute,
        vendorRoute,
        receivablesRoute,
        paymentsRoute,
        documentsRoute,
        issuedRoute,
        issuedDocumentRoute,
        toIssueRoute,
        expensesRoute,
        eventsRoute,
        eventRoute,
        groupsRoute,
        groupRoute,
        projectsRoute,
        projectRoute,
        mattersRoute,
        receiptsRoute,
        booksCheckRoute,
        booksRoute,
        booksMonthRoute,
        reviewRoute,
        waitingRoute,
        receiptRoute,
        billsRoute,
        statementsRoute,
        statementRoute,
        needsReceiptRoute,
        approvalRoute,
        conversionsRoute,
        priceListRoute,
    goalsRoute,
    budgetRoute,
    chequesRoute,
    quotesRoute,
    suppliersRoute,
    unassignedRoute,
    statementsPlaceRoute,
    statementPlaceRoute,
        ...youRoutes.map((route) => route.inProfile),
        ...settingsRoutes.map((route) => route.inProfile),
        ...youProfilesRedirects.map((route) => route.inProfile),
        ...legacySectionRoutes,
        ...profilePageRoutes,
        businessRoute,
        firmRoute,
        firmVatRoute,
        firmCloseRoute,
      ]),
    ]),
  ]);

  return createRouter({
    routeTree,
    history,
    context: { queryClient },
    defaultPreload: false,
    // MUT-426 (eng D6): pages slide by depth as typed view transitions; unset where types aren't supported
    defaultViewTransition: viewTransitionOption(supportsViewTransitionTypes(globalThis.CSS?.supports?.bind(globalThis.CSS))),
    // MUT-149 (eng R2): the router catches render errors itself, so it reports them, and shows our translated screen
    defaultErrorComponent: FrameCrash,
    defaultOnCatch: (error, info) => reportBoundaryError(error, info?.componentStack ?? undefined),
  });
}

export type PortalRouter = ReturnType<typeof createPortalRouter>;
