import { useEffect } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useParams } from '@tanstack/react-router';
import { useT } from '../../../lib/i18n/core';
import { MOBILE_APP_LINKS, storeLinkUrl } from '../../../content/download-config';
import { api } from '../../api/client';
import { trackPartnerLinkOpened } from '../../analytics/portalAnalytics';
import { CheckingSession } from '../auth/BootScreens';
import { SignedOutOnly } from '../auth/SignedOutOnly';
import { Signup } from '../auth/SignupPage';

/**
 * `/join/<code>` (MUT-1019, epic MUT-579, wireframe A): a partner's link lands on Create an account. The code is held in
 * this component's query only (no cookie, no localStorage, no sessionStorage) and goes out as `partnerCode` on the
 * account-creating request. A code the server doesn't know, a rotated one, a program that is off or a check that can't
 * be reached all give the plain sign-up: no chip, no error, nothing attributed. The page never names the partner.
 */
export function JoinPage() {
  return (
    <SignedOutOnly>
      <Join />
    </SignedOutOnly>
  );
}

function Join() {
  const { code } = useParams({ strict: false }) as { code: string };
  const check = useQuery({ queryKey: ['join', code], queryFn: ({ signal }) => api.joinCode(code, signal), retry: false, staleTime: Infinity, gcTime: 0 });
  useEffect(() => trackPartnerLinkOpened(), []);

  if (check.isPending) return <CheckingSession />;
  const valid = check.data?.valid === true;
  return <Signup {...(valid ? { partnerCode: code, invited: true } : {})} below={<StoreBadges />} />;
}

/** The phone apps' listings, only on a phone-width browser (CSS), below the form. */
function StoreBadges() {
  const t = useT();
  const links = [
    { key: 'ios', url: storeLinkUrl(MOBILE_APP_LINKS.ios, 'mutaba3a-portal') },
    { key: 'android', url: storeLinkUrl(MOBILE_APP_LINKS.android, 'mutaba3a-portal') },
  ].filter((l): l is { key: 'ios' | 'android'; url: string } => l.url !== null);
  if (links.length === 0) return null;
  return (
    <ul className="hp-join-badges" aria-label={t('hosted.join.apps')}>
      {links.map((l) => (
        <li key={l.key}>
          <a className="btn btn-secondary btn-md" href={l.url}>
            {t('hosted.appDownload.get', { platform: t(`hosted.appDownload.platform.${l.key}`) })}
          </a>
        </li>
      ))}
    </ul>
  );
}

