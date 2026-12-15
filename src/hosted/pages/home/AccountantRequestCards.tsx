import { useId } from 'react';
import { Button } from '../../../components/ui/Button';
import { useLanguage } from '../../../lib/i18n/core';
import type { ReceivedAccountantRequest } from '../../api/client';
import { useAccountantRequestsOn, useReceivedRequests } from '../../data/accountantRequestQueries';
import { useIsLocalMode } from '../../session/mode';
import { useAccountDrawers } from '../../shell/AccountDrawers';
import { isolate, shortDay } from '../sharing/sharingRules';

/**
 * MUT-2002 (MUT-1425 R2, wireframe B): one card at the top of Home for each accountant's connection request waiting for
 * the person (the request belongs to the person, whatever profile is open) until it is answered or ends. View opens the
 * accept drawer. Nothing while the server's switch is off, and never on this device's local portal.
 */
export function AccountantRequestCards() {
  const local = useIsLocalMode();
  const on = useAccountantRequestsOn();
  const received = useReceivedRequests(on && !local);
  const { openRequest } = useAccountDrawers();
  const items = on && !local ? (received.data?.items ?? []) : [];
  if (items.length === 0) return null;
  return (
    <>
      {items.map((request) => (
        <RequestCard key={request.id} request={request} onView={() => openRequest(request.id)} />
      ))}
    </>
  );
}

function RequestCard({ request, onView }: { request: ReceivedAccountantRequest; onView: () => void }) {
  const { t, language } = useLanguage();
  const id = useId();
  return (
    <section className="hp-getstarted hp-request-card" aria-labelledby={id} data-testid="accountant-request-card">
      <h2 id={id} className="hp-getstarted-title" dir="auto">
        {t('hosted.invites.request.title', { name: isolate(request.accountant.name) })}
      </h2>
      <p className="hp-muted" dir="auto">
        <bdi>{request.accountant.email}</bdi> · {t('hosted.invites.state.ends', { date: shortDay(request.expiresAt, language) })}
      </p>
      <div className="hp-checkin-offer-actions">
        <Button type="button" onClick={onView}>
          {t('hosted.invites.request.view')}
        </Button>
      </div>
    </section>
  );
}
