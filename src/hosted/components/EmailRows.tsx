import { useQueries } from '@tanstack/react-query';
import { Button } from '../../components/ui/Button';
import { EmailIcon } from '../../components/icons/generated';
import { useLanguage } from '../../lib/i18n/core';
import { api, type HostedProfile } from '../api/client';
import { brandKey } from '../data/businessBrandQueries';
import { goToIdentityPage } from '../pages/auth/identity/identityPage';
import { brandEditable } from '../pages/brand/brandRules';
import { useMe } from '../session/me';
import { profilePagePath } from '../shell/youRoutes';
import { RowFact, RowGroup, RowNavLink } from './YouRows';
import { RowIcon } from './RowIcon';
import { useShownName } from '../data/businessName';

const ownBusinesses = (profiles: readonly HostedProfile[]) => profiles.filter((p) => p.business === true && brandEditable(p));

/**
 * MUT-1784: which address is which. What the person signs in with (their Barmajiyat account's, changed there; MTB3A's own
 * for a person with none), and where MTB3A's mail goes. The Barmajiyat address is known only once a sign-in showed it.
 */
export function PersonEmailRows() {
  const { t, language } = useLanguage();
  const { user } = useMe();
  const address = user.identity ? user.identity.email : user.email;
  return (
    <>
      <RowFact
        label={t('hosted.emails.signIn')}
        lead={<RowIcon icon={EmailIcon} />}
        sub={
          <>
            {address && <bdi dir="ltr">{address}</bdi>}
            {user.identity && (address ? ' · Barmajiyat' : 'Barmajiyat')}
          </>
        }
        action={
          user.identity && (
            <Button type="button" variant="secondary" size="sm" aria-label={`${t('hosted.connectedApps.manage')}: ${t('hosted.emails.signIn')}`} onClick={() => goToIdentityPage({ mode: 'manage', locale: language })}>
              {t('hosted.connectedApps.manage')}
            </Button>
          )
        }
      />
      <RowFact label={t('hosted.emails.mail')} lead={<RowIcon icon={EmailIcon} />} sub={<bdi dir="ltr">{user.email}</bdi>} />
    </>
  );
}

/** Each business's own address, the one its customers see; a row opens where it is changed (Branding › Identity). */
export function BusinessEmailRows({ workId }: { workId: string | null }) {
  const bizName = useShownName();
  const { t } = useLanguage();
  const businesses = ownBusinesses(useMe().profiles);
  const brands = useQueries({ queries: businesses.map((p) => ({ queryKey: brandKey(p.id), queryFn: ({ signal }: { signal: AbortSignal }) => api.businessBrand(p.id, signal), retry: false })) });
  if (businesses.length === 0) return null;
  return (
    <RowGroup label={t('hosted.emails.businesses')}>
      {businesses.map((p, i) => {
        const email = brands[i]?.data?.contacts.email;
        return <RowNavLink key={p.id} label={<bdi dir="auto">{bizName(p)}</bdi>} lead={<RowIcon icon={EmailIcon} />} sub={email ? <bdi dir="ltr">{email}</bdi> : undefined} to={profilePagePath(workId ?? p.id, p.id, 'brand')} search={{ tab: 'identity' }} />;
      })}
    </RowGroup>
  );
}
