import { Link } from '@tanstack/react-router';
import { useT } from '../../../lib/i18n/core';
import { useMe } from '../../session/me';

/**
 * MUT-562 (layout C): the desk's own pill, "Client books" (lit) | "My books". My books goes Home, which opens the
 * person's own profile (an accountant's `/` is the desk, so it links the profile itself).
 */
export function DeskPill() {
  const t = useT();
  const { profiles } = useMe();
  const own = profiles[0];
  return (
    <nav className="hp-pill hp-glass" aria-label={t('hosted.clientBooks.deskNav')}>
      <Link to="/client-books" className="hp-tab-on" aria-current="page" activeOptions={{ exact: false }}>
        {t('hosted.clientBooks.title')}
      </Link>
      {own && (
        <Link to="/p/$profileId" params={{ profileId: own.id }}>
          {t('hosted.clientBooks.myBooks')}
        </Link>
      )}
    </nav>
  );
}
