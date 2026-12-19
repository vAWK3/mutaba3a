import { useEffect, useMemo, useRef, useState } from 'react';
import { renderSVG } from 'uqr';
import { MOBILE_APP_LINKS, storeLinkUrl } from '../../../content/download-config';
import { captureLandingEvent } from '../analytics/landingAnalytics';
import { useHelpLanguage } from '../help/HelpShell';
import { hostedPortalUrl } from '../../../lib/goHosted';
import { CAMPAIGN, osOf, qrTarget, type CtaPlacement, type Os, type SiteKind } from './appCtaLogic';
import { SITE_COPY } from './siteCopy';
import { withVisitAcquisition } from '../signupDoor';
import type { SiteTool } from '../../../lib/analytics/siteAcquisition';
import { StoreBadge } from '../components/StoreBadge';

/**
 * MUT-2248 (W4 final): the one quiet app action on a tools, features or blog page. A phone gets the store link for its
 * own store (App Store on an iPhone, Google Play on Android, chosen by user agent after load; both, as plain links,
 * until then and without JavaScript). A desktop gets a QR code to the get-the-app page with the site's UTM, and "Or use
 * it on the web". No pop-up, no sticky bar. The links are the official store badges, picked by the page's language
 * (Arabic, Israel for Hebrew, US/UK for English; `public/badges/`).
 */
export function AppCta({ kind, placement, tool }: { kind: SiteKind; placement: CtaPlacement; tool?: SiteTool }) {
  const language = useHelpLanguage();
  const copy = SITE_COPY[language].cta;
  const [os, setOs] = useState<Os>(null);
  const seen = useRef<HTMLDivElement>(null);
  // MUT-2267: the Play referrer names this page (utm_source=site, utm_medium=<kind>); the App Store link carries ct (and pt once set)
  const ios = storeLinkUrl(MOBILE_APP_LINKS.ios, CAMPAIGN[kind], kind);
  const android = storeLinkUrl(MOBILE_APP_LINKS.android, CAMPAIGN[kind], kind);
  const portalUrl = hostedPortalUrl();
  const qr = useMemo(() => renderSVG(qrTarget(kind), { border: 1 }), [kind]);

  // MUT-2266 (ADR-703): "use it on the web" carries this page and visit (enums only); worked out after load, as the OS is.
  const [webHref, setWebHref] = useState(portalUrl);
  useEffect(() => setOs(osOf(navigator.userAgent)), []);
  useEffect(() => setWebHref(portalUrl && withVisitAcquisition(portalUrl, { from: kind, lang: language, ...(tool ? { tool } : {}) }, language)), [portalUrl, kind, tool, language]);
  useEffect(() => {
    const node = seen.current;
    if (!node || typeof IntersectionObserver === 'undefined') return;
    const observer = new IntersectionObserver((entries) => {
      if (!entries.some((entry) => entry.isIntersecting)) return;
      observer.disconnect();
      captureLandingEvent('landing_app_cta_seen', { from: kind, placement });
    });
    observer.observe(node);
    return () => observer.disconnect();
  }, [kind, placement]);

  const tapped = (store: 'app_store' | 'play_store') => () => captureLandingEvent('landing_store_tapped', { store, from: kind });
  if (!ios && !android) return null;
  return (
    <div className="site-cta" ref={seen} data-cta-placement={placement} data-os={os ?? undefined}>
      <p className="site-cta-line">{copy.line}</p>
      <div className="site-cta-phone">
        {ios && <StoreBadge store="ios" href={ios} language={language} onClick={tapped('app_store')} />}
        {android && <StoreBadge store="android" href={android} language={language} onClick={tapped('play_store')} />}
      </div>
      <div className="site-cta-desktop">
        <div className="site-cta-qr" role="img" aria-label={copy.scanQr} dangerouslySetInnerHTML={{ __html: qr }} />
        <div>
          <p>{copy.scanQr}</p>
          {webHref && (
            <p>
              <a href={webHref} target="_blank" rel="noopener noreferrer">
                {copy.useWeb}
              </a>
            </p>
          )}
        </div>
      </div>
    </div>
  );
}
