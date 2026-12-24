/**
 * release-qa config for mini-crm (MUT-97, companion to MAL-1007).
 * Engine and docs: ~/Work/tools/release-qa (SKILL.md).
 *
 * Apps: the website (landing, privacy, terms), the hosted portal on stubbed and on live
 * APIs, and the carry-over between the portal's two addresses. The free web app at /app
 * and the desktop apps are retired (MUT-445).
 */
/** Valid in shape, never a real project key: QA builds run the analytics code, and qa/support/posthog.ts answers it. */
/** support/selfservice-live.mjs's API port; QA_SELFSERVICE_API_PORT moves both off another session's 8791. */
/** The portal-live portal's port; QA_LIVE_PORTAL_PORT moves it (and the API's QA_LIVE_API_PORT) off another session's live run. */
const LIVE_PORTAL_PORT = Number(process.env.QA_LIVE_PORTAL_PORT ?? 5176);
const SELFSERVICE_API_PORT = Number(process.env.QA_SELFSERVICE_API_PORT ?? 8791);
/** The portal app's dev-server port; QA_PORTAL_PORT moves it off another session's 5175. */
const PORTAL_PORT = Number(process.env.QA_PORTAL_PORT ?? 5175);
export const QA_POSTHOG_KEY = 'phc_releaseQaDummyKeyNeverSent000000';
/**
 * MUT-149: a dummy key on the org's real ingest host (the build refuses any other host): the portal's crash
 * reporting runs, and qa/support/sentry.ts answers every Sentry request, so nothing is ever sent.
 */
export const QA_SENTRY_DSN = 'https://00000000000000000000000000000000@o4512029835526144.ingest.de.sentry.io/1';
/**
 * Release-only telemetry (ADR-236): a QA run sends nothing. `env.vars` turns both tools off for every process, the
 * live APIs included. The three apps below that serve the dummy key and DSN force them back on (`true` = checking the
 * integration), because their specs read what the code would send: qa/support/posthog.ts and sentry.ts answer every
 * request to either service locally, and the dummy key and DSN are never a real project's.
 */
const TELEMETRY_OFF = { SENTRY_ENABLED: 'false', POSTHOG_ENABLED: 'false' };
/**
 * MUT-1950: every local API this config starts (qa/support/selfservice-live.mjs, billing-live.mjs) begins with
 * production's flags (server/.env.prod-flags, generated from production.tfvars; external services on their local
 * fakes) plus server/.env.next-release-flags (QA_NEXT_RELEASE=1), under the values its env block sets by hand. The API
 * prints "flags match production" or the differences at startup. Telemetry stays off whatever production says.
 * The portal's VITE_* flags follow the same source: see INFRA.md "Local flags mirror production".
 */
const TELEMETRY_CHECKED_LOCALLY = { SENTRY_ENABLED: 'true', POSTHOG_ENABLED: 'true' };

// Heap cap for the QA dev servers. Node's default lets each one grow to ~4 GB, and a long recorded run
// alongside Playwright and an iOS Simulator can push a laptop into swap until the disk fills (it happened
// to the Malafat QA env on 2026-10-17). Vite stays far below this; the cap only bounds a leak.
const SERVER_HEAP_MB = 2048;
const HEAP_CAPPED = `NODE_OPTIONS="\${NODE_OPTIONS:-} --max-old-space-size=${SERVER_HEAP_MB}"`;

export default {
  name: 'mini-crm',
  title: 'Mutaba3a — mini-crm',

  apps: {
    web: {
      label: 'Website',
      platform: 'web',
      formFactors: ['desktop'], // QA-STANDARD.md rule 3 (Basel, 2026-11-09): desktop only
      primary: 'desktop',
      // `make release web` tags web-v<version> (scripts/tag-release.sh). The plain v* tags
      // belong to the retired desktop app and stopped at v0.0.67.
      release: { strategy: 'tag', pattern: 'web-v*', version: 'web-v(.+)' },
      // What the website build loads (src/main.tsx), and what Netlify serves beside it. The rest of src/ outside
      // src/hosted is the portal's, in its watch below.
      watch: [
        'src/main.tsx',
        'index.html',
        'src/index.css',
        'src/pages/landing/**',
        'src/content/**',
        'src/components/brand/**',
        'src/components/ui/{ErrorBoundary,Input}.*',
        'src/hooks/**',
        'src/lib/{appVersion,dates,goHosted,utils}.ts',
        'src/lib/{analytics,i18n,telemetry,theme}/**',
        'src/styles/**',
        'src/assets/**',
        'public/**',
        'netlify.toml',
        // MUT-387: Malafat's OAuth client document; `make release web` checks the live copy (release:oauth-client)
        '!public/.well-known/**',
        // MUT-596: Malafat's mark is the portal's (Sign in with Malafat, Connected apps): portal-selfservice's.
        '!public/brand/malafat-mark*.svg',
        // MUT-674: the guide files are the portal's until MUT-678 builds the website's help pages from them.
        '!src/content/guides/**',
        // MUT-692: the help centre is recorded on the built website (web-built.help), where its pages are prerendered
        '!src/content/help/**',
        '!src/pages/landing/help/**',
        '!src/**/__tests__/**',
        '!src/**/*.test.{ts,tsx}',
      ],
      baseURL: 'http://localhost:5173',
      attachURL: 'http://localhost:5173',
      // MUT-1213: VITE_PRIVACY_HOSTING=israel shows the privacy policy's staged me-west1 wording (src/content/legal/hostingPlace.ts); the live site shows it only after the cutover release flips the switch.
      // A dummy PostHog key (MUT-154): the landing's analytics runs, and qa/support/posthog.ts
      // answers every PostHog request locally, so nothing is ever sent.
      // MUT-150: the landing's error reports run on the same dummy DSN; every spec answers Sentry locally
      start: { cmd: `${HEAP_CAPPED} npx vite --config qa/support/qa.vite.ts --port 5173 --strictPort`, env: { QA_VITE_ROLE: 'web', VITE_PRIVACY_HOSTING: 'israel', MUTABA3A_POSTHOG_KEY: QA_POSTHOG_KEY, MUTABA3A_LANDING_SENTRY_DSN: QA_SENTRY_DSN, ...TELEMETRY_CHECKED_LOCALLY } },
      ready: 'http://localhost:5173',
      personas: {}, // no auth
    },
    portal: {
      label: 'Hosted portal',
      platform: 'web',
      formFactors: ['desktop'], // QA-STANDARD.md rule 3 (Basel, 2026-11-09): desktop only
      primary: 'desktop',
      // The portal ships inside the API image (server/scripts/deploy.sh builds dist-hosted),
      // so its last release is the last `make release server`: api-v<version>.
      release: { strategy: 'tag', pattern: 'api-v*', version: 'api-v(.+)' },
      // The portal's own code, plus the shared token and font files it renders with (MUT-102)
      // MUT-368: the self-service screens are the portal-selfservice app's (they need a live API and its outbox).
      watch: ['src/hosted/**', 'hosted.html', 'src/styles/**', 'src/assets/fonts/**', 'src/components/malafat/**', 'src/lib/malafatSuggestions.ts', 'src/content/malafatLinks.ts', 'src/content/guides/**', 'src/lib/observability/**', 'src/lib/telemetry/**',
        // MUT-445: the shared UI only the portal renders now that the free web app is retired
        'src/components/{expenses,filters,icons,ui}/**', 'src/lib/{dom,forms,motion,whatsNew}/**', 'src/lib/{malafatMomentStore,savedFlashStore,useSavedFlash}.ts', 'src/lib/csv.ts' /* MUT-9: the client statement's CSV writer */,
        '!src/components/ui/{ErrorBoundary,Input}.*', '!src/hosted/**/__tests__/**', '!src/**/__tests__/**', '!src/**/*.test.{ts,tsx}',
        '!src/hosted/pages/auth/{ChoosePlanPage,SignupPlans,choosePlan,signupPick}.*', '!src/hosted/pages/auth/{SignupPage,RecoverPage,EmailLinkForm,CheckEmailNotice,UnderReviewNotice,SignedOutOnly}.tsx', '!src/hosted/pages/auth/selfService.ts',
        '!src/hosted/components/turnstile/**', '!src/hosted/session/{selfServiceDoors,firstRun}.ts',
        // MUT-468: the mail art is read through the live API's outbox: the portal-selfservice app's.
        '!src/hosted/public/mail/**',
        // MUT-418: the trial's card prompt needs a real signup and Stripe's sandbox: the portal-live app's.
        '!src/hosted/components/TrialBanner.tsx', '!src/hosted/data/{trialPrompt,trialPromptQueries}.ts',
        // MUT-525: the launch offer's line needs a coupon in Stripe's sandbox: the portal-live app's.
        '!src/hosted/components/OfferTopLine.tsx', '!src/hosted/shell/TrialWelcomeOpener.tsx', '!src/hosted/session/trialWelcomeOffer.ts',
        // MUT-291: the carry-over's pages and mapping are the carry-over app's (they need the old app's origin too).
        '!src/hosted/pages/carry-over/**', '!src/hosted/local/carryOver/**',
        // MUT-115: passkeys need a real WebAuthn relying party: the portal-selfservice app's.
        '!src/hosted/passkeys/**', '!src/hosted/components/PasskeysDrawer.tsx',
        // MUT-370: the passkey suggestion is the portal-selfservice app's too.
        '!src/hosted/components/PasskeySuggestion.tsx', '!src/hosted/data/{passkeyPrompt,passkeyPromptQueries}.ts',
        // MUT-619: the setup page's passkey step too (the rest of /setup stays here: portal.setup is the no-passkey device).
        '!src/hosted/pages/auth/SetupPasskeyStep.tsx',
        // MUT-788: a signup link's choice, business screen and receipt tour need a real signup mail and the live API: portal-selfservice's.
        '!src/hosted/pages/auth/{SignupChoiceStep,SignupBusinessStep,SignupScanTour,signupPath,signupBusiness}.*', '!src/hosted/components/AddClientDrawer.tsx',
        // MUT-434: connecting an agent needs the live API's OAuth server and /mcp: the portal-selfservice app's.
        '!src/hosted/pages/connect/**', '!src/hosted/components/{ConnectClaudeDrawer,CopyField}.tsx', '!src/hosted/data/oauthQueries.ts', '!src/hosted/session/features.ts',
        // MUT-460: the operator console needs the live API's operator gate and a real passkey step-up.
        '!src/hosted/pages/operator/**', '!src/hosted/operator/**', '!src/hosted/data/{operatorQueries,operatorUsageQueries,signupReviews,operatorPartnerQueries,operatorPilotEndingQueries,operatorMomentsQueries}.ts',
        // MUT-1019: /join needs the live API's code check and sign-up: portal-selfservice's.
        '!src/hosted/pages/join/**',
        '!src/hosted/data/partnerQueries.ts',
        // MUT-596: Sign in with Malafat and its account screens need the live API and the Malafat stub: portal-selfservice's.
        '!src/hosted/pages/auth/malafat/**', '!src/hosted/components/{ConnectedAppsDrawer,MalafatMembersSection,MalafatMark,SecondWayIn}.tsx',
        // MUT-710: the two-step drawer, its code fields and the sign-in's second step need the live API: portal-selfservice's.
        '!src/hosted/twoFactor/{TwoFactorDrawer,TwoFactorFields,TwoFactorStep,enrolmentResume}.*',
        // MUT-535: the monthly summary's switch and turn-it-off page are read through the live API's job and outbox: portal-live's.
        '!src/hosted/components/MonthlySummarySwitchRow.tsx', '!src/hosted/pages/mail-off/**',
        // MUT-759: the pilot needs a real pilot grant, its Welcome flag and the usage firsts on the live API: portal-selfservice's.
        '!src/hosted/components/{PilotBilling,PilotWelcomeDrawer}.tsx', '!src/hosted/data/{pilot,pilotQueries,usageLines}.ts', '!src/hosted/session/pilotWelcomeOffer.ts', '!src/hosted/shell/{PilotMilestones,PilotWelcomeOpener}.tsx'],
      // MUT-686: VITE_HEBREW_UI=true shows Hebrew in the portal's picker and rules; the production build sets it too (MUT-1033).
      // MUT-2532: signed out, the portal follows the switches the release applies (deploy.sh reads them from the tfvars).
      // `vite --mode hosted` (MUT-43). Specs stub every /v1 call with page.route, so no API runs:
      // a 401 from /v1/me is the signed-out portal, which is all the sign-in specs need.
      baseURL: `http://127.0.0.1:${PORTAL_PORT}`,
      attachURL: `http://127.0.0.1:${PORTAL_PORT}`,
      start: { cmd: `${HEAP_CAPPED} npx vite --config qa/support/qa.vite.ts --mode hosted --port ${PORTAL_PORT} --strictPort`, env: { QA_VITE_ROLE: 'portal', VITE_HEBREW_UI: 'true', VITE_BUSINESS_DETAILS: 'true', VITE_CHEQUES: 'true', VITE_TAX_DETAILS_REQUIRED: 'true', VITE_PAYMENT_LINES: 'true', VITE_PROJECTS_V2: 'true', VITE_BUDGET: 'true', MUTABA3A_POSTHOG_KEY: QA_POSTHOG_KEY, MUTABA3A_SENTRY_DSN: QA_SENTRY_DSN, ...TELEMETRY_CHECKED_LOCALLY } },
      ready: `http://127.0.0.1:${PORTAL_PORT}`,
      personas: {},
    },
    'portal-live': {
      label: 'Hosted portal on a live API (Stripe sandbox)',
      platform: 'web',
      formFactors: ['desktop'], // QA-STANDARD.md rule 3 (Basel, 2026-11-09): desktop only
      primary: 'desktop',
      // MUT-362 (eng review D8 B): Settings › Billing against a real dev API and Stripe's real hosted pages. Ships
      // with the portal and the API, so it follows the same release tag.
      release: { strategy: 'tag', pattern: 'api-v*', version: 'api-v(.+)' },
      watch: [
        'src/hosted/components/BillingDrawer.tsx',
        'src/hosted/data/billingView.ts',
        'src/hosted/data/billingQueries.ts',
        'src/hosted/data/countries.ts',
        'server/src/routes/billing.ts',
        'server/src/billing/checkout.ts',
        'server/src/billing/billing-countries.json',
        'server/src/billing/stripe/checkout-gateway.ts',
        // MUT-525: the launch offer, decided from the Stripe coupon and shown in Billing and on Home.
        'server/src/billing/offer.ts',
        'server/src/billing/offers.json',
        'server/src/billing/offer-read.ts',
        'src/hosted/components/OfferTopLine.tsx',
        // MUT-418: the free trial's card prompt (first-run step, Home banner) and the answers it stores.
        'src/hosted/components/TrialBanner.tsx',
        'src/hosted/data/trialPrompt.ts',
        'src/hosted/data/trialPromptQueries.ts',
        'src/hosted/shell/TrialWelcomeOpener.tsx',
        'src/hosted/session/trialWelcomeOffer.ts',
        // MUT-535: the monthly summary mail (the job, its figures, the template) and its switch and turn-it-off page.
        'server/src/billing/monthly-summary.ts',
        'server/src/billing/monthly-summary-mail.ts',
        'server/src/billing/yearly-switch-line.ts',
        'server/src/summaries/profile-figures.ts',
        'server/src/routes/monthly-summary-mail.ts',
        'server/src/email/mail-off-token.ts',
        'src/hosted/components/MonthlySummarySwitchRow.tsx',
        'src/hosted/pages/mail-off/**',
        'server/src/billing/trial-prompt.ts',
        // MUT-361: the lapse gate, enforced by the API and shown by the portal.
        'server/src/billing/gate.ts',
        'server/src/auth/billing-gate.ts',
        // MUT-531: the switch to yearly, decided on Stripe's live subscription and its paid invoices.
        'server/src/routes/billing-plan.ts',
        'server/src/billing/retention.ts',
        'server/src/billing/stripe/plan-gateway.ts',
        'src/hosted/components/BillingSwitchBody.tsx',
        'src/hosted/components/useSwitchStep.ts',
        // MUT-532: pause instead of cancel, the stay offer and MTB3A's own cancel flow.
        'src/hosted/components/BillingCancelFlow.tsx',
        'src/hosted/components/useCancelFlow.ts',
        'src/hosted/components/LapseGate.tsx',
        'server/src/billing/entitlement.ts',
        'server/src/billing/stripe/mirror.ts',
        // MUT-533: our own failed-card mail (the hourly job) and the past-due panel's Update card.
        'server/src/billing/card-failed-mail.ts',
        'server/src/routes/card-failed-mail.ts',
        // MUT-534: the come-back offer (the daily job, Billing and Checkout).
        'server/src/billing/comeback.ts',
        'server/src/billing/comeback-mail.ts',
        'server/src/billing/comeback-read.ts',
        'server/src/routes/comeback-mail.ts',
      ],
      // support/billing-live.mjs: the Keychain sandbox key, a migrated QA database, the sandbox catalog,
      // `stripe listen`, the API on :8790 and the portal on :5176 (8787-8789 are other sessions' dev APIs).
      baseURL: `http://127.0.0.1:${LIVE_PORTAL_PORT}`,
      attachURL: `http://127.0.0.1:${LIVE_PORTAL_PORT}`,
      start: { cmd: `${HEAP_CAPPED} node qa/support/billing-live.mjs` },
      ready: `http://127.0.0.1:${LIVE_PORTAL_PORT}`,
      personas: {},
    },
    'portal-selfservice': {
      label: 'Hosted portal: signup, recovery and the review queue on a live API',
      platform: 'web',
      formFactors: ['desktop'], // QA-STANDARD.md rule 3 (Basel, 2026-11-09): desktop only
      primary: 'desktop',
      // MUT-368 (D11): Create an account, Forgot your password and the under-review screen against a real dev API on
      // the memory mailer (read through its dev outbox) and the fixture domain checker, serving the BUILT portal so
      // the real PORTAL_CSP applies. Turnstile is a page-routed stand-in (support/turnstile.ts): QA never contacts
      // Cloudflare. Needs Docker's mutaba3a-test-pg. Ships with the portal and the API, so it follows their tag.
      release: { strategy: 'tag', pattern: 'api-v*', version: 'api-v(.+)' },
      watch: [
        'src/hosted/pages/auth/SignupPage.tsx',
        // MUT-365: the website's Choose a plan, the /signup plan picker and its state.
        'src/hosted/pages/auth/{ChoosePlanPage,SignupPlans}.tsx',
        'src/hosted/pages/auth/{choosePlan,signupPick}.ts',
        'src/hosted/pages/auth/RecoverPage.tsx',
        'src/hosted/pages/auth/EmailLinkForm.tsx',
        'src/hosted/pages/auth/CheckEmailNotice.tsx',
        'src/hosted/pages/auth/UnderReviewNotice.tsx',
        'src/hosted/pages/auth/SignedOutOnly.tsx',
        'src/hosted/pages/auth/selfService.ts',
        'src/hosted/components/turnstile/**',
        'src/hosted/session/selfServiceDoors.ts',
        'src/hosted/session/firstRun.ts',
        'server/src/routes/self-service.ts',
        'server/src/auth/self-service.ts',
        'server/src/auth/turnstile.ts',
        'server/src/routes/admin-signup-reviews.ts',
        'server/src/email/domains/**',
        // MUT-468: the mail frame and its art, opened from the outbox as a mail app would.
        'server/src/email/templates/**',
        // MUT-1815: who the accountant-message push and mail name (the mail is read from the outbox).
        'server/src/accountant-messages/{sender-name,dispatch}.ts',
        'server/src/push/{messages,ports}.ts',
        'server/src/email/mailer.ts',
        'src/hosted/public/mail/**',
        // MUT-115: passkeys need a real WebAuthn relying party, so their flows run here (Chromium's virtual authenticator).
        'src/hosted/passkeys/**',
        'src/hosted/components/PasskeysDrawer.tsx',
        'server/src/routes/passkeys.ts',
        'server/src/auth/webauthn.ts',
        'server/src/auth/passkey-names.ts',
        // MUT-370: the passkey suggestion on Home needs the same relying party.
        'src/hosted/components/PasskeySuggestion.tsx',
        'src/hosted/data/passkeyPrompt.ts',
        'src/hosted/data/passkeyPromptQueries.ts',
        'server/src/auth/passkey-prompt.ts',
        // MUT-619: the passkey step at the end of /setup, offered on the same relying party.
        'src/hosted/pages/auth/SetupPage.tsx',
        'src/hosted/pages/auth/SetupPasskeyStep.tsx',
        // MUT-788: the signup choice, the business screen (and its address) and the private path's receipt tour, then the
        // Get started facts the new business reads (MUT-675) and the roles /v1/me carries (MUT-787).
        'src/hosted/pages/auth/{SignupChoiceStep,SignupBusinessStep,SignupScanTour,signupPath,signupBusiness}.*',
        'src/hosted/components/AddClientDrawer.tsx',
        'src/components/illustrations/generated/Signup*',
        'src/components/icons/generated/Choice*',
        'server/src/get-started/**',
        'server/src/routes/get-started.ts',
        'server/src/organization-address.ts',
        'server/src/routes/me.ts',
        // MUT-9: the client statement's CSV against the live statement route.
        'src/hosted/components/ledger/StatementDrawer.tsx',
        'src/hosted/format/statementCsv.ts',
        'src/hosted/data/statementExport.ts',
        'src/lib/csv.ts',
        'server/src/routes/customers.ts',
        // MUT-490: the QR on an e-invoice (ZATCA, JoFotara) is read on the receipt-ocr sidecar and the API's own TLV reader.
        'server/src/receipts/extract/qr*.ts',
        // MUT-434: OAuth for MCP agents needs the live API (its issuer, tokens and /mcp).
        'server/src/oauth/**',
        'server/src/routes/oauth.ts',
        'server/src/routes/oauth-consent.ts',
        'server/src/routes/oauth-cleanup.ts',
        'server/src/routes/mcp.ts',
        'server/src/mcp/**',
        // MUT-435: the agent's read tools and the same-purchase rule they share with MUT-437.
        'server/src/expenses/similarity.ts',
        // MUT-436: the receipt upload path the agent's receipt tools share with the routes.
        'server/src/expenses/receipts-compose.ts',
        // MUT-437: inbox filing, shared by POST /v1/inbox/{id}/file-as-expense and the agent's file_inbox_entry.
        'server/src/inbox/file-expense.ts',
        'server/src/auth/agent-auth.ts',
        'src/hosted/pages/connect/**',
        'src/hosted/components/ConnectClaudeDrawer.tsx',
        'src/hosted/components/CopyField.tsx',
        'src/hosted/session/features.ts',
        'src/hosted/data/oauthQueries.ts',
        // MUT-460: the operator console (MUT-459's gate and passkey step-up) and the digest that links to it.
        'src/hosted/pages/operator/**',
        'src/hosted/operator/**',
        'src/hosted/data/operatorQueries.ts',
        'src/hosted/data/operatorPartnerQueries.ts',
        'src/hosted/data/operatorPilotEndingQueries.ts',
        'src/hosted/data/operatorMomentsQueries.ts',
        'src/hosted/pages/join/**',
        'src/hosted/data/partnerQueries.ts',
        // MUT-759: the pilot (Welcome, Pilot panel, milestones) on a real pilot grant.
        'src/hosted/components/{PilotBilling,PilotWelcomeDrawer}.tsx',
        'src/hosted/data/{pilot,pilotQueries,usageLines}.ts',
        'src/hosted/session/pilotWelcomeOffer.ts',
        'src/hosted/shell/{PilotMilestones,PilotWelcomeOpener}.tsx',
        'src/hosted/data/signupReviews.ts',
        // MUT-735 (ADR-281): Operator › Usage and the usage ledger behind it, on the live API.
        'src/hosted/data/operatorUsageQueries.ts',
        'server/src/routes/operator-usage.ts',
        'server/src/usage/**',
        'server/src/operator/**',
        'server/src/routes/operator.ts',
        'server/src/auth/operator-gate.ts',
        'server/src/auth/step-up.ts',
        'server/src/email/review-digest.ts',
        // MUT-482: the summaries Malafat reads with an API key, checked on the live API.
        'server/src/summaries/compute.ts',
        'server/src/routes/summaries.ts',
        // MUT-441: the server reads receipts on its own receipt-ocr sidecar (selfservice-live.mjs starts it).
        'server/src/receipts/**',
        // MUT-596: Sign in with Malafat, Connected apps, a Malafat firm's members and the second way in, against the
        // live API and the Malafat stub office (qa/stubs/malafat-oauth.mjs, selfservice-live.mjs starts it).
        'src/hosted/pages/auth/malafat/**',
        'public/brand/malafat-mark*.svg',
        'src/hosted/components/{ConnectedAppsDrawer,MalafatMembersSection,MalafatMark,SecondWayIn}.tsx',
        'server/src/routes/{malafat-sign-in,connected-apps,members}.ts',
        // MUT-710: two-step sign-in (the app's and the mail's codes, the second step, the setup drawer) against the live API.
        'src/hosted/twoFactor/**',
        'src/hosted/pages/auth/{SignInPage,SignInCodeStep,signInCode}.*',
        'server/src/auth/{two-factor,totp,sign-in}.ts',
        'server/src/routes/{two-factor,sessions,account-setup}.ts',
        'server/src/malafat/**',
        'qa/stubs/**',
        'server/src/routes/receipt-reading.ts',
        'server/ocr/app/**',
        '!src/hosted/**/__tests__/**',
        '!server/src/**/__tests__/**',
        '!server/ocr/app/__pycache__/**',
      ],
      // support/selfservice-live.mjs: a per-launch QA database, the built portal, and the API on :8791 serving both,
      // reading receipts on the receipt-ocr sidecar on :8792 (MUT-441; server/ocr/run_local.sh, needs Tesseract).
      // `localhost`, not 127.0.0.1: the passkey flows (MUT-115) need it as their WebAuthn RP ID.
      baseURL: `http://localhost:${SELFSERVICE_API_PORT}`,
      attachURL: `http://localhost:${SELFSERVICE_API_PORT}`,
      // MUT-365: VITE_HEBREW_UI=true builds the portal with Hebrew, as production does (the /signup picker is recorded in Hebrew).
      start: { cmd: `${HEAP_CAPPED} node qa/support/selfservice-live.mjs`, env: { VITE_HEBREW_UI: 'true' } },
      // Answers only once the API is up with signup open (not just once something listens).
      ready: `http://localhost:${SELFSERVICE_API_PORT}/v1/self-service`,
      personas: {},
    },
    'web-built': {
      label: 'Website as built: prerendered pages, crawl files and the 404 (MUT-691)',
      platform: 'web',
      formFactors: ['desktop'], // QA-STANDARD.md rule 3 (Basel, 2026-11-09): desktop only
      primary: 'desktop',
      release: { strategy: 'tag', pattern: 'web-v*', version: 'web-v(.+)' },
      watch: [
        'src/pages/landing/seo/**',
        'src/pages/landing/marketingPath.ts',
        'src/main.tsx',
        'index.html',
        'netlify.toml',
        'scripts/prerender-web.mjs',
        'scripts/prerender/**',
        'src/pages/landing/help/**',
        'src/content/help/**',
        // MUT-2020, 2021, 2022: the tools, features and blog pages, their share cards and store badges
        'src/pages/landing/site/**',
        'public/og/**',
        'public/badges/**',
        '!scripts/prerender/__tests__/**',
        '!src/**/__tests__/**',
      ],
      // support/web-built.mjs: npm run build:web, then dist-web served like Netlify without the SPA fallback (a real 404).
      // VITE_HELP_DRAFTS=1 builds the help centre's draft pages too (MUT-692), so its templates are recorded before
      // any page is published; production never sets it.
      baseURL: 'http://127.0.0.1:5189',
      attachURL: 'http://127.0.0.1:5189',
      start: { cmd: `${HEAP_CAPPED} node qa/support/web-built.mjs`, env: { ...TELEMETRY_OFF, VITE_HELP_DRAFTS: '1' } },
      ready: 'http://127.0.0.1:5189/robots.txt',
      personas: {},
    },
    'carry-over': {
      label: 'Carry-over: the old address to the new address',
      platform: 'web',
      formFactors: ['desktop'], // QA-STANDARD.md rule 3 (Basel, 2026-11-09): desktop only
      primary: 'desktop',
      // The receiver and both portals ship with the API (api-v*).
      release: { strategy: 'tag', pattern: 'api-v*', version: 'api-v(.+)' },
      watch: ['src/lib/carryOver/**', 'src/hosted/pages/carry-over/**', 'src/hosted/local/carryOver/**', '!**/__tests__/**', '!src/**/*.test.{ts,tsx}'],
      // support/carry-over.mjs (MUT-291 R6): the old portal on :5187 and the new on :5188, both
      // on the loopback, each told the others' origins through MUTABA3A_CARRY_OVER. No API runs; specs answer /v1.
      baseURL: 'http://127.0.0.1:5188',
      attachURL: 'http://127.0.0.1:5188',
      start: { cmd: `${HEAP_CAPPED} node qa/support/carry-over.mjs`, env: { MUTABA3A_POSTHOG_KEY: QA_POSTHOG_KEY, MUTABA3A_SENTRY_DSN: QA_SENTRY_DSN, ...TELEMETRY_CHECKED_LOCALLY } },
      ready: 'http://127.0.0.1:5188',
      personas: {},
    },
  },

  env: {
    // Isolated checkout so a QA run never touches your working tree or dev server.
    // The install covers server/ too: the portal builds import the server's routes (@hono/zod-openapi, hono/*,
    // @mut/local-backend, @mut/records-export), so a fresh QA worktree without server/node_modules ran nothing
    // (api-v0.15.0 release QA run 1, 2026-11-03).
    worktree: { path: '.claude/worktrees/qa-release', copy: [], install: 'npm ci --prefer-offline && npm --prefix server ci --prefer-offline' },
    // ADR-236: nothing a QA run does reaches Sentry or PostHog (the apps above override this only with dummy keys)
    vars: { ...TELEMETRY_OFF },
    up: [],
    down: [],
    check: [],
  },

  playwright: {
    cwd: '.',
    command: 'npx playwright test',
    config: 'playwright.config.ts',
    warmup: false, // Vite serves instantly — no first-hit compilation to absorb
    slowMo: 250,
    // MUT-368: each test sends its own client address, so the live APIs' per-IP budgets (signup and recovery: 10 an
    // hour; sign-in) never add up across a run. The QA APIs trust one proxy hop; the stubbed apps ignore it.
    clientIpHeader: 'x-forwarded-for',
  },
};
