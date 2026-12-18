import { useState } from 'react';
import { Button } from '../../../components/ui/Button';
import { useLanguage } from '../../../lib/i18n/core';
import type { HostedProfile, IssuedDocument } from '../../api/client';
import { InPlaceConfirm } from '../InPlaceConfirm';
import { RepeatGlyph } from '../DirectionalIcons';
import { useToast } from '../Toast';
import { useDocumentRepeat, useRepeatMutations } from '../../data/repeatQueries';
import { blankForm, repeatable, type RepeatSchedule } from '../../data/repeatRules';
import { formatDay, todayInZone } from '../../format/dates';
import { RepeatDrawer } from './RepeatDrawer';
import { RepeatSummary } from './RepeatSummary';
import { formOf } from '../../data/repeatRules';
import { trackRepeat } from '../../analytics/repeatAnalytics';

/**
 * MUT-2219 (W2 A + C): the Repeat row of an issued document and its schedule rail. "Repeat…" sets a schedule from this
 * document; the schedules of its customer and type show their next date, Pause or Resume, Skip next (a date that is
 * due), Edit and End repeat (confirmed in place: what waits in To issue stays). Nothing here issues anything.
 */
export function RepeatBlock({ profile, doc, canIssue, justIssued = false }: { profile: HostedProfile; doc: IssuedDocument; canIssue: boolean; justIssued?: boolean }) {
  const { t, language } = useLanguage();
  const toast = useToast();
  const today = todayInZone(profile.timezone);
  const schedules = useDocumentRepeat(profile.id, doc.id, canIssue && repeatable(doc));
  const mutations = useRepeatMutations(profile.id);
  const [setting, setSetting] = useState(false);
  const [editing, setEditing] = useState<RepeatSchedule | null>(null);
  const [ending, setEnding] = useState<string | null>(null);
  const [offerDone, setOfferDone] = useState(false);
  if (!canIssue || !repeatable(doc) || schedules.isError) return null;
  const live = schedules.data?.schedule ? [schedules.data.schedule] : [];
  const failed = () => toast(t('hosted.repeat.notSaved'));
  // W2: just issued with nothing repeating (and not itself a repeat's date): "Issue this to X every month?", one tap.
  const offered = justIssued && !offerDone && schedules.isSuccess && !schedules.data.schedule && !schedules.data.issuedFrom && live.length === 0;
  const takeOffer = () =>
    mutations.create.mutate(
      { fromDocumentId: doc.id, ...offerBody(today) },
      { onSuccess: (made) => { trackRepeat('document_repeat_set', { interval: 1, from: 'offer', end: 'none' }); toast(t('hosted.repeat.toastSet', { every: t(`hosted.repeat.every.${made.interval}`), next: made.next ? formatDay(made.next, language) : '' })); setOfferDone(true); }, onError: failed },
    );
  return (
    <section className="hp-repeat" aria-label={t('hosted.repeat.title')} data-testid="repeat-block">
      {offered && (
        <div className="hp-repeat-offer" role="status" data-testid="repeat-offer">
          <p className="hp-repeat-line">
            <RepeatGlyph size={18} />
            <strong>{t('hosted.repeat.offer', { customer: customerNameOf(doc) })}</strong>
          </p>
          <div className="hp-issued-actions">
            <Button variant="primary" size="sm" isLoading={mutations.create.isPending} onClick={takeOffer} data-testid="repeat-offer-yes">
              {t('hosted.repeat.offerYes')}
            </Button>
            <Button variant="ghost" size="sm" onClick={() => { trackRepeat('document_repeat_offer_declined'); setOfferDone(true); }} data-testid="repeat-offer-no">
              {t('hosted.repeat.notNow')}
            </Button>
          </div>
        </div>
      )}
      {live.map((s) => (
        <div key={s.id} className="hp-repeat-row" data-testid="repeat-schedule">
          <p className="hp-repeat-line">
            <RepeatGlyph size={18} />
            <span>
              {s.state === 'PAUSED' ? t('hosted.repeat.paused') : t('hosted.repeat.repeatsEvery', { every: t(`hosted.repeat.every.${s.interval}`), next: s.next ? formatDay(s.next, language) : '' })}
            </span>
          </p>
          <RepeatSummary form={formOf(s)} />
          <div className="hp-issued-actions">
            {s.state === 'PAUSED' ? (
              <Button variant="secondary" size="sm" onClick={() => mutations.action.mutate({ id: s.id, action: 'resume' }, { onSuccess: () => trackRepeat('document_repeat_changed', { change: 'resumed' }), onError: failed })} data-testid="repeat-resume">
                {t('hosted.repeat.resume')}
              </Button>
            ) : (
              <Button variant="secondary" size="sm" onClick={() => mutations.action.mutate({ id: s.id, action: 'pause' }, { onSuccess: () => trackRepeat('document_repeat_changed', { change: 'paused' }), onError: failed })} data-testid="repeat-pause">
                {t('hosted.repeat.pause')}
              </Button>
            )}
            {s.due[0] && (
              <Button variant="ghost" size="sm" onClick={() => mutations.skip.mutate({ id: s.id, date: s.due[0]! }, { onSuccess: () => { trackRepeat('document_repeat_skipped'); toast(t('hosted.repeat.skippedToast', { date: formatDay(s.due[0]!, language) })); }, onError: failed })} data-testid="repeat-skip-next">
                {t('hosted.repeat.skipNext')}
              </Button>
            )}
            <Button variant="ghost" size="sm" onClick={() => setEditing(s)} data-testid="repeat-edit">
              {t('hosted.repeat.edit')}
            </Button>
            <Button variant="ghost" size="sm" onClick={() => setEnding(s.id)} data-testid="repeat-end">
              {t('hosted.repeat.endRepeat')}
            </Button>
          </div>
          {ending === s.id && (
            <InPlaceConfirm
              variant="danger"
              message={s.due.length + s.overflow > 0 ? t('hosted.repeat.endAsk', { count: s.due.length + s.overflow }) : t('hosted.repeat.endAskNone')}
              cancelLabel={t('common.close')}
              confirmLabel={t('hosted.repeat.endRepeat')}
              busy={mutations.action.isPending}
              onCancel={() => setEnding(null)}
              onConfirm={() => mutations.action.mutate({ id: s.id, action: 'end' }, { onSuccess: () => { trackRepeat('document_repeat_changed', { change: 'ended' }); setEnding(null); }, onError: failed })}
            />
          )}
        </div>
      ))}
      <Button variant="ghost" size="sm" onClick={() => setSetting(true)} data-testid="repeat-open">
        {live.length > 0 ? t('hosted.repeat.newRepeat') : t('hosted.repeat.action')}
      </Button>
      {setting && <RepeatDrawer profileId={profile.id} today={today} source={doc} schedule={null} onClose={() => setSetting(false)} />}
      {editing && <RepeatDrawer profileId={profile.id} today={today} source={null} schedule={editing} onClose={() => setEditing(null)} />}
    </section>
  );
}

/** The offer's one-tap schedule: every month on the 1st from the next 1st, never ending. */
function offerBody(today: string) {
  const form = blankForm(today);
  return { interval: form.interval, day: form.day, firstDate: form.firstDate, end: { kind: 'none' as const } };
}

const customerNameOf = (doc: IssuedDocument): string => (typeof doc.customer.name === 'string' ? doc.customer.name : '');
