import { useEffect, useMemo, useRef, useState } from 'react';
import { renderSVG } from 'uqr';
import { MOBILE_APP_LINKS, storeLinkUrl } from '../../../content/download-config';
import { captureLandingEvent } from '../analytics/landingAnalytics';
import { useHelpLanguage } from '../help/HelpShell';
import { hostedPortalUrl } from '../../../lib/goHosted';
import { CAMPAIGN, osOf, qrTarget, type CtaPlacement, type Os, type SiteKind } from './appCtaLogic';
import { SITE_COPY } from './siteCopy';

/**
 * MUT-2248 (W4 final): the one quiet app action on a tools, features or blog page. A phone gets the store link for its
 * own store (App Store on an iPhone, Google Play on Android, chosen by user agent after load; both, as plain links,
 * until then and without JavaScript). A desktop gets a QR code to the get-the-app page with the site's UTM, and "Or use
 * it on the web". No pop-up, no sticky bar. The links are the official store badges, picked by the page's language
 * (Arabic, Israel for Hebrew, US/UK for English; `public/badges/`).
 */
export function AppCta({ kind, placement }: { kind: SiteKind; placement: CtaPlacement }) {
  const language = useHelpLanguage();
  const copy = SITE_COPY[language].cta;
  const [os, setOs] = useState<Os>(null);
  const seen = useRef<HTMLDivElement>(null);
  const ios = storeLinkUrl(MOBILE_APP_LINKS.ios, CAMPAIGN[kind]);
  const android = storeLinkUrl(MOBILE_APP_LINKS.android, CAMPAIGN[kind]);
  const portalUrl = hostedPortalUrl();
  const qr = useMemo(() => renderSVG(qrTarget(kind), { border: 1 }), [kind]);

  useEffect(() => setOs(osOf(navigator.userAgent)), []);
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
        {ios && (
          <a className="site-badge-link" href={ios} data-store="ios" onClick={tapped('app_store')}>
            <img className="site-badge" src={`/badges/app-store-${language}.svg`} alt={`${copy.getApp} · ${copy.appStore}`} height={44} />
          </a>
        )}
        {android && (
          <a className="site-badge-link" href={android} data-store="android" onClick={tapped('play_store')}>
            <img className="site-badge" src={`/badges/google-play-${language}.svg`} alt={`${copy.getApp} · ${copy.googlePlay}`} height={44} />
          </a>
        )}
      </div>
      <div className="site-cta-desktop">
        <div className="site-cta-qr" role="img" aria-label={copy.scanQr} dangerouslySetInnerHTML={{ __html: qr }} />
        <div>
          <p>{copy.scanQr}</p>
          {portalUrl && (
            <p>
              <a href={portalUrl} target="_blank" rel="noopener noreferrer">
                {copy.useWeb}
              </a>
            </p>
          )}
        </div>
      </div>
    </div>
  );
}
