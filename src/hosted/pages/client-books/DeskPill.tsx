import { Link, useRouterState } from '@tanstack/react-router';
import { useT } from '../../../lib/i18n/core';
import { trackAccountantMessage } from '../../analytics/accountantMessageAnalytics';
import { useConversationsOn } from '../../conversations/useConversations';
import { useAccountantMessagesOn } from '../../data/accountantMessageQueries';
import { readLastProfile, resolveLandingProfileId } from '../../session/landingProfile';
import { useMe } from '../../session/me';
import { useIsReviewer } from '../../reviews/useReviews';
import { isAccountantRole } from './clientBooksRules';
import { unreadBadge } from './messages/messageRules';
import { useUnreadConversations } from './messages/useUnreadConversations';

/**
 * MUT-562 (layout C): the desk's own pill, "Client books" | "My books". My books goes Home, which opens the person's own
 * profile (an accountant's `/` is the desk, so it links the profile itself). MUT-1818 (MUT-1817 option B): Messages sits
 * between them with the unread conversations, only where the Messages tab was (an accountant, ACCOUNTANT_MESSAGES on).
 * Messages is `/client-books?view=messages`; Client books is lit on every other desk page.
 */
export function DeskPill() {
  const t = useT();
  const me = useMe();
  // MUT-2543: the default business, else the one opened last
  const own = resolveLandingProfileId(me, readLastProfile(me.user.id));
  const messagesOn = useAccountantMessagesOn(isAccountantRole(me)).data != null;
  const conversationsOn = useConversationsOn();
  const unread = useUnreadConversations(messagesOn);
  const badge = unreadBadge(unread);
  const location = useRouterState({ select: (state) => state.location });
  const onMessages = messagesOn && location.pathname === '/client-books' && (location.search as { view?: string }).view === 'messages';
  // MUT-2270 (layout B): Reviews between Messages and My books, for a reviewer only (the desk on for him).
  const reviewer = useIsReviewer();
  const onReviews = reviewer && location.pathname === '/client-books/reviews';
  const onBooks = !onMessages && !onReviews;
  const title = t('hosted.msg.title');
  return (
    <nav className="hp-pill hp-glass" aria-label={t('hosted.clientBooks.deskNav')}>
      {/* The router marks an address active only on its own bare form here (exact, with search), so the lit entry's aria-current is set by the page's view, not the router's: it cannot be overridden once the router says active */}
      <Link to="/client-books" className={onBooks ? 'hp-tab-on' : undefined} aria-current={onBooks ? 'page' : undefined} activeOptions={{ exact: true, includeSearch: true }}>
        {t('hosted.clientBooks.title')}
      </Link>
      {messagesOn && (
        <Link
          to="/client-books"
          search={{ view: 'messages', tab: conversationsOn ? 'conversations' : 'templates' }}
          className={onMessages ? 'hp-tab-on' : undefined}
          aria-current={onMessages ? 'page' : undefined}
          activeOptions={{ exact: true, includeSearch: true }}
          aria-label={badge ? `${title}, ${badge} ${t('hosted.msg.client.unread')}` : undefined}
          data-testid="desk-pill-messages"
          onClick={() => trackAccountantMessage('accountant_messages_pill_tapped', { unread: unread > 0 })}
        >
          {title}
          {badge && <span className="hp-count-badge">{badge}</span>}
        </Link>
      )}
      {reviewer && (
        <Link
          to="/client-books/reviews"
          search={{ via: 'pill' }}
          className={onReviews ? 'hp-tab-on' : undefined}
          aria-current={onReviews ? 'page' : undefined}
          activeOptions={{ exact: true, includeSearch: true }}
          data-testid="desk-pill-reviews"
        >
          {t('hosted.reviews.title')}
        </Link>
      )}
      {own && (
        <Link to="/p/$profileId" params={{ profileId: own }}>
          {t('hosted.clientBooks.myBooks')}
        </Link>
      )}
    </nav>
  );
}
