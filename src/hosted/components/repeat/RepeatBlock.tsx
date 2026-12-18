import { useState } from 'react';
import { Button } from '../../../components/ui/Button';
import { useLanguage } from '../../../lib/i18n/core';
import type { HostedProfile, IssuedDocument } from '../../api/client';
import { InPlaceConfirm } from '../InPlaceConfirm';
import { RepeatGlyph } from '../DirectionalIcons';
import { useToast } from '../Toast';
import { useRepeatMutations, useRepeatSchedules } from '../../data/repeatQueries';
import { liveFor, repeatable, type RepeatSchedule } from '../../data/repeatRules';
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
export function RepeatBlock({ profile, doc, canIssue }: { profile: HostedProfile; doc: IssuedDocument; canIssue: boolean }) {
  const { t, language } = useLanguage();
  const toast = useToast();
  const today = todayInZone(profile.timezone);
  const schedules = useRepeatSchedules(profile.id, doc.customerId, canIssue && repeatable(doc));
  const mutations = useRepeatMutations(profile.id);
  const [setting, setSetting] = useState(false);
  const [editing, setEditing] = useState<RepeatSchedule | null>(null);
  const [ending, setEnding] = useState<string | null>(null);
  if (!canIssue || !repeatable(doc) || schedules.isError) return null;
  const live = liveFor(schedules.data?.items ?? [], doc);
  const failed = () => toast(t('hosted.repeat.notSaved'));
  return (
    <section className="hp-repeat" aria-label={t('hosted.repeat.title')} data-testid="repeat-block">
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
