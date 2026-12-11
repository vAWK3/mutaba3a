import { useId, useState, type FormEvent } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Button } from '../../components/ui/Button';
import { Input } from '../../components/ui/Input';
import { useT } from '../../lib/i18n/core';
import { ApiError } from '../api/client';
import { trackSupport } from '../analytics/portalAnalytics';
import { useCallTime } from './useCallTime';
import { supportApi, type SupportCall } from './supportApi';
import { SUPPORT_KEY, supportThreadKey } from './useSupport';

/**
 * MUT-1245 (S6, ADR-498): the call a staff reply offers, under its bubble. A callback shows its times to pick and a phone
 * number to confirm (the pick is the booking); an online call is one button to Google's booking page. Once booked, one
 * line: "Call · Tue 15 Dec, 10:30". The times are shown in the device's time zone.
 */

export function CallOffer({ call, threadId }: { call: SupportCall; threadId: string }) {
  const t = useT();
  const time = useCallTime();
  if (call.status === 'booked' && call.slotAt) return <p className="hp-support-call-line">{t('hosted.support.call.line', { when: time(call.slotAt) })}</p>;
  if (call.status !== 'offered') return null;
  if (call.kind === 'online' && call.link) {
    return (
      <a className="btn btn-secondary btn-sm hp-support-call-book" href={call.link} target="_blank" rel="noopener noreferrer" onClick={() => trackSupport('support_call_link_opened', {})}>
        {t('hosted.support.call.book')}
      </a>
    );
  }
  return call.kind === 'callback' ? <PickTime call={call} threadId={threadId} /> : null;
}

function PickTime({ call, threadId }: { call: SupportCall; threadId: string }) {
  const t = useT();
  const time = useCallTime();
  const queryClient = useQueryClient();
  const group = useId();
  const phoneId = useId();
  const [slot, setSlot] = useState<string | null>(null);
  const [phone, setPhone] = useState(call.phone ?? '');
  const [failure, setFailure] = useState<'phone' | 'slot' | 'send' | null>(null);
  const [sending, setSending] = useState(false);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!slot || !phone.trim() || sending) return;
    setSending(true);
    setFailure(null);
    try {
      const updated = await supportApi.pickCall(threadId, call.id, slot, phone.trim());
      trackSupport('support_call_picked', { kind: 'callback' });
      queryClient.setQueryData(supportThreadKey(threadId), updated);
      void queryClient.invalidateQueries({ queryKey: [...SUPPORT_KEY, 'threads'] });
    } catch (error) {
      setFailure(error instanceof ApiError ? (error.status === 422 ? 'phone' : error.status === 409 ? 'slot' : 'send') : 'send');
    } finally {
      setSending(false);
    }
  }

  return (
    <form className="hp-support-call-pick" onSubmit={(e) => void submit(e)}>
      <fieldset className="hp-support-call-slots">
        <legend className="sr-only">{t('hosted.support.call.pick')}</legend>
        {call.slots.map((iso) => (
          <label key={iso} className="hp-check-row">
            <input type="radio" name={group} value={iso} checked={slot === iso} onChange={() => setSlot(iso)} />
            {time(iso)}
          </label>
        ))}
      </fieldset>
      <Input id={phoneId} label={t('hosted.support.call.phone')} type="tel" dir="ltr" inputMode="tel" autoComplete="tel" value={phone} onChange={(e) => setPhone(e.target.value)} />
      {failure && (
        <p className="hp-field-error" role="alert">
          {t(`hosted.support.call.err.${failure}`)}
        </p>
      )}
      <Button type="submit" variant="primary" size="sm" disabled={!slot || !phone.trim() || sending} isLoading={sending} keepLabelWhileLoading>
        {t('hosted.support.call.confirm')}
      </Button>
    </form>
  );
}
