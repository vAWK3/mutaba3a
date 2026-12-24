import { useState } from 'react';
import { Link } from '@tanstack/react-router';
import { useQueryClient } from '@tanstack/react-query';
import { useLanguage } from '../../../lib/i18n/core';
import type { Expense, ExpenseGroup } from '../../api/client';
import { inWindow, verbFor, type Verb } from '../../data/expenseGroups';
import { invalidateGroups, sendMark, useExpenseGroups } from '../../data/expenseGroupQueries';
import { usePopover } from '../../shell/usePopover';
import { useToast } from '../Toast';

/**
 * The Event line on an expense (MUT-268 11A; MUT-2472, ux.md §10): one line per event it is in, "Event · {name}" linking
 * to the event, with Leave out (or Remove when kept from outside the dates); an event that covers its date but has it left
 * out reads "Left out" with Bring back; "Add to event…" lists the other events. No line while it is in none and the
 * profile has none. Omitted while either list loads or fails (8A): the line is a convenience, never a reason for the
 * drawer to look broken. A project on the same expense shows too: neither hides the other.
 */
export function InGroupsLine({ profileId, expense, readOnly = false }: { profileId: string; expense: Expense; readOnly?: boolean }) {
  const { t } = useLanguage();
  const showToast = useToast();
  const queryClient = useQueryClient();
  const inGroups = useExpenseGroups(profileId, expense.id);
  const allGroups = useExpenseGroups(profileId);
  const { open, close, toggle, buttonRef, panelRef } = usePopover();
  const [busy, setBusy] = useState(false);

  if (!inGroups.data || !allGroups.data) return null;
  const memberOf = new Set(inGroups.data.map((g) => g.id));
  const outside = allGroups.data.filter((g) => !memberOf.has(g.id));
  // Its date is in the event's window but it is not a member: a left-out mark
  const leftOut = outside.filter((g) => inWindow(expense.occurredOn, g));
  const others = outside.filter((g) => !leftOut.includes(g));
  if (inGroups.data.length === 0 && allGroups.data.length === 0) return null;

  async function change(group: ExpenseGroup, verb: Verb) {
    close(false);
    setBusy(true);
    try {
      await sendMark(profileId, group.id, expense.id, verb);
      showToast(t(verb === 'add' || verb === 'bringBack' ? 'hosted.groups.inGroups.added' : 'hosted.groups.inGroups.removed', { name: group.name }), { tone: 'info' });
    } catch {
      showToast(t('hosted.groups.inGroups.failed'));
    } finally {
      setBusy(false);
      void invalidateGroups(queryClient, profileId);
    }
  }

  return (
    <div className="hp-in-groups">
      <ul className="hp-in-groups-list">
        {inGroups.data.map((group) => {
          const verb = verbFor('member', expense.occurredOn, group);
          const action = t(`hosted.groups.inGroups.${verb === 'leaveOut' ? 'leaveOut' : 'remove'}`);
          return (
            <li key={group.id}>
              {t('hosted.groups.inGroups.label')} ·{' '}
              <Link to={`/p/${profileId}/events/${group.id}`} className="hp-link">
                {group.name}
              </Link>{' '}
              {/* MUT-361: a read-only profile lists its events, with no way to change them */}
              {!readOnly && (
                <button type="button" className="hp-link-button hp-muted press" disabled={busy} aria-label={t('hosted.groups.inGroups.actionLabel', { action, name: group.name })} onClick={() => void change(group, verb)}>
                  {action}
                </button>
              )}
            </li>
          );
        })}
        {leftOut.map((group) => (
          <li key={group.id}>
            {t('hosted.groups.inGroups.label')} ·{' '}
            <Link to={`/p/${profileId}/events/${group.id}`} className="hp-link">
              {group.name}
            </Link>{' '}
            <span className="hp-muted">{t('hosted.groups.detail.leftOutShort')}</span>
            {!readOnly && (
              <>
                {' '}
                <button type="button" className="hp-link-button hp-muted press" disabled={busy} aria-label={t('hosted.groups.inGroups.actionLabel', { action: t('hosted.groups.detail.bringBack'), name: group.name })} onClick={() => void change(group, 'bringBack')}>
                  {t('hosted.groups.detail.bringBack')}
                </button>
              </>
            )}
          </li>
        ))}
      </ul>
      {!readOnly && (
      <div className="hp-in-groups-add">
        <button ref={buttonRef} type="button" className="hp-link-button press" aria-haspopup="menu" aria-expanded={open} disabled={busy} onClick={toggle}>
          {t('hosted.groups.inGroups.add')}
        </button>
        {open && (
          // MUT-897: a menu needs menu items; with no other group the panel is a plain note, not an empty menu.
          <div ref={panelRef} className="hp-popover hp-grow-from-start hp-in-groups-menu" role={others.length === 0 ? undefined : 'menu'} aria-label={others.length === 0 ? undefined : t('hosted.groups.inGroups.menu')}>
            {others.length === 0 ? (
              <p className="hp-menu-note hp-muted">{t('hosted.groups.inGroups.noOther')}</p>
            ) : (
              others.map((group) => (
                <button key={group.id} type="button" role="menuitem" className="hp-menu-item press" onClick={() => void change(group, 'add')}>
                  {group.name}
                </button>
              ))
            )}
          </div>
        )}
      </div>
      )}
    </div>
  );
}
