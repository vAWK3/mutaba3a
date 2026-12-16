import { useEffect, useRef, useState } from 'react';
import { useNavigate } from '@tanstack/react-router';
import { BellIcon } from '../../components/icons/generated';
import { useT } from '../../lib/i18n/core';
import { trackBellItemOpened, trackBellOpened } from '../analytics/bellAnalytics';
import { useMarkNotificationRead, useNotifications, useBellOn, useUnreadDot } from '../notifications/notificationQueries';
import { destinationOf, isReminderKind, type NotificationItem } from '../notifications/notificationRules';
import { isolate } from '../pages/sharing/sharingRules';
import { useDotPhase } from '../support/useSupport';
import { useAccountDrawers } from './AccountDrawers';

/**
 * The notification bell (MUT-2084, epic MUT-2041): in the header between ✦ and the You island, signed in and behind
 * BUSINESS_HOME. A dot while anything is unread (never a count); a press opens one list, a popover on a desktop and a
 * bottom sheet on a narrow screen (one DOM, CSS decides). A row opens its target on its own profile and is marked read,
 * which asks `/v1/me` again, so the dot clears when nothing is left. Escape, a tap outside and Tab close it, focus back on the bell.
 */
export const BELL_ID = 'hp-bell';
const PANEL_ID = 'hp-bell-panel';

export function NotificationBell() {
  const on = useBellOn();
  return on ? <Bell /> : null;
}

function Bell() {
  const t = useT();
  const unread = useUnreadDot();
  const dot = useDotPhase(unread);
  const [open, setOpen] = useState(false);
  const label = unread ? t('hosted.notifications.bellUnread') : t('hosted.notifications.bell');

  const toggle = () => {
    if (!open) trackBellOpened(unread);
    setOpen(!open);
  };
  const close = () => {
    setOpen(false);
    document.getElementById(BELL_ID)?.focus();
  };

  return (
    <>
      <button
        type="button"
        id={BELL_ID}
        className="hp-bell hp-glass press"
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-controls={open ? PANEL_ID : undefined}
        aria-label={label}
        onClick={toggle}
      >
        <span aria-hidden="true" className="hp-corner-icon">
          <BellIcon size={20} />
        </span>
        {dot && <span className={`hp-bell-dot hp-bell-dot-${dot}`} data-testid="bell-dot" aria-hidden="true" />}
      </button>
      {open && <BellPanel onClose={close} />}
    </>
  );
}

function BellPanel({ onClose }: { onClose: () => void }) {
  const t = useT();
  const list = useNotifications(true);
  const mark = useMarkNotificationRead();
  const navigate = useNavigate();
  const drawers = useAccountDrawers();
  const panelRef = useRef<HTMLDivElement>(null);
  const items = list.data?.items ?? [];

  // Focus moves into the panel so the keyboard continues in the list
  useEffect(() => {
    panelRef.current?.focus();
  }, []);

  const openItem = (item: NotificationItem) => {
    trackBellItemOpened(item.kind);
    if (!item.read) mark.mutate(item.id);
    const destination = destinationOf(item);
    onClose();
    if (!destination) return;
    if (destination.kind === 'request') drawers.openRequest(destination.requestId);
    else void navigate({ to: destination.to, search: destination.search } as never);
  };

  const titleOf = (item: NotificationItem): string => {
    if (item.kind === 'request') return t('hosted.invites.request.title', { name: isolate(item.subject ?? '') }).trim();
    if (item.kind === 'reminder') return isReminderKind(item.reminderKind) ? t(`hosted.notifications.reminder.${item.reminderKind}`) : '';
    return item.subject ?? item.profileName ?? '';
  };

  return (
    <div className="hp-sheet-layer hp-bell-layer">
      <div className="hp-sheet-scrim" onClick={onClose} aria-hidden="true" />
      <div
        ref={panelRef}
        id={PANEL_ID}
        role="dialog"
        aria-label={t('hosted.notifications.title')}
        tabIndex={-1}
        className="hp-bell-panel"
        onKeyDown={(event) => {
          if (event.key === 'Escape' || event.key === 'Tab') {
            event.preventDefault();
            event.stopPropagation();
            onClose();
          }
        }}
      >
        <h2 className="hp-bell-title">{t('hosted.notifications.title')}</h2>
        {list.isPending && <p className="hp-bell-note" role="status">{t('hosted.states.loading')}</p>}
        {list.isError && (
          <button type="button" className="hp-bell-retry press" onClick={() => void list.refetch()}>
            {t('hosted.states.unreachable.retry')}
          </button>
        )}
        {list.isSuccess && items.length === 0 && <p className="hp-bell-note">{t('hosted.notifications.empty')}</p>}
        {items.length > 0 && (
          <ul className="hp-bell-list">
            {items.map((item) => (
              <li key={item.id}>
                <button type="button" className="hp-bell-row press" data-unread={item.read ? 'false' : 'true'} onClick={() => openItem(item)}>
                  <span className="hp-bell-row-text">
                    <span className="hp-bell-row-title">{titleOf(item)}</span>
                    {item.profileName && <span className="hp-bell-row-profile">{item.profileName}</span>}
                  </span>
                  {!item.read && <span className="hp-bell-row-dot" aria-hidden="true" />}
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
