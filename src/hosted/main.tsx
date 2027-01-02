import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';

// Theme tokens and the Brand v2 fonts, the same files the app loads (MUT-102)
import '../styles/theme.css';
import '../index.css';
import './hosted.css';

import { PortalProviders } from './HostedApp';
import { createPortalQueryClient } from './queryClient';
import { createPortalRouter, type PortalRouter } from './router';
import { watchSignedIn } from './session/signedIn';
import { takeLinkedEmail } from './session/linkedEmail';
import { rememberTypedEmail } from './session/useTypedEmail';
import { SENTRY_ENABLED, startErrorReporting } from './observability/errorReporting';
import { LastResortBoundary } from './observability/LastResortBoundary';
import { takeLinkedLanguage } from '../lib/i18n/linkLanguage';
import { takeSiteAcquisition } from '../lib/analytics/siteAcquisition';
import { telemetryOn } from '../lib/telemetry/pageTelemetry';

/** Entry of the hosted portal build (`vite --mode hosted`, hosted-portal.md §2). */

const started: { router?: PortalRouter } = {};
// MUT-2765: before anything else runs: the phone's typed email is read and taken off the address
const linkedEmail = takeLinkedEmail();
// MUT-149: first, so a crash while the portal starts is held for Sentry (signed in only), and only on the
// production host (ADR-236): never the legacy run.app host, a local build or the dev server
startErrorReporting({ enabled: SENTRY_ENABLED && telemetryOn('sentry'), currentRouteId: () => started.router?.state.matches.at(-1)?.routeId });

const root = document.getElementById('root');
if (!root) throw new Error('hosted.html has no #root');

// MUT-369: the landing's "Create an account" names its page language; taken off the address before the router reads it
const linkedLanguage = takeLinkedLanguage();
// MUT-2266 (ADR-703): a site link's page, language and source, kept for this tab's sign-up and taken off the address
takeSiteAcquisition();
const queryClient = createPortalQueryClient();
if (linkedEmail) rememberTypedEmail(queryClient, linkedEmail);
watchSignedIn(queryClient);
const router = createPortalRouter(queryClient);
started.router = router;

createRoot(root).render(
  <StrictMode>
    <LastResortBoundary>
      <PortalProviders queryClient={queryClient} router={router} linkedLanguage={linkedLanguage} />
    </LastResortBoundary>
  </StrictMode>,
);
