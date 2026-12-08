import { useState } from 'react';
import { useLanguage } from '../../../../lib/i18n/core';
import type { MessageContent, MessageLocale, MessageRecipients } from '../../../api/client';
import { Button } from '../../../../components/ui/Button';
import { useMessagePreview } from '../../../data/accountantMessageQueries';
import { HoldNote } from './HoldNote';
import { channelCounts } from './messageRules';
import type { SendAction } from './sendRules';

/** One client's message, filled by the server, with ‹ n/N › to step through the clients. */
function RecipientPreview({ recipients, content }: { recipients: MessageRecipients['recipients']; content: MessageContent }) {
  const { t } = useLanguage();
  const [index, setIndex] = useState(0);
  const current = recipients[Math.min(index, recipients.length - 1)];
  const preview = useMessagePreview(current ? { ...content, profileId: current.profileId, locale: current.locale as MessageLocale } : null);
  if (!current) return null;
  return (
    <section className="hp-msg-preview" aria-label={t('hosted.msg.ed.preview')} data-testid="check-preview">
      <div className="hp-msg-stepper">
        <Button type="button" size="sm" variant="ghost" aria-label={t('hosted.msg.check.prev')} disabled={index === 0} onClick={() => setIndex(index - 1)}>
          ‹
        </Button>
        <span>
          {current.name} · {t('hosted.msg.check.of', { n: index + 1, total: recipients.length })}
        </span>
        <Button type="button" size="sm" variant="ghost" aria-label={t('hosted.msg.check.nextClient')} disabled={index >= recipients.length - 1} onClick={() => setIndex(index + 1)}>
          ›
        </Button>
      </div>
      {preview.data && (
        <p className="hp-msg-bubble" dir="auto">
          {preview.data.text}
        </p>
      )}
    </section>
  );
}

/**
 * MUT-983, step 3: what the server's one resolver says: the count, a preview per client, the clients missing a detail (Leave
 * out is the default, Send anyway the choice), the cadence exclusions (read only), this month's use and the channels.
 */
export function CheckStep({ data, content, sendAnyway, changed, dispatch }: { data: MessageRecipients; content: MessageContent; sendAnyway: readonly string[]; changed: boolean; dispatch: (action: SendAction) => void }) {
  const { t } = useLanguage();
  const listed = data.recipients.filter((r) => r.excluded === null);
  const missing = listed.filter((r) => r.missing.length > 0);
  const excluded = data.recipients.filter((r) => r.excluded !== null);
  const channels = channelCounts(listed);
  return (
    <div className="hp-msg-check">
      {changed && (
        <div className="hp-banner hp-banner-warning" role="alert">
          <span>{t('hosted.msg.check.changed')}</span>
        </div>
      )}
      <p className="hp-msg-count" data-testid="check-count">
        {t('hosted.msg.who.count', { n: listed.length })}
      </p>
      <HoldNote holdUntil={data.holdUntil} />
      <RecipientPreview recipients={listed} content={content} />
      {missing.length > 0 && (
        <section aria-label={t('hosted.msg.check.missing')}>
          <h3 className="hp-msg-h">{t('hosted.msg.check.missing')}</h3>
          <ul className="hp-msg-list">
            {missing.map((r) => {
              const anyway = sendAnyway.includes(r.profileId);
              return (
                <li key={r.profileId} className="hp-msg-row" data-testid="check-missing-row">
                  <span className="hp-msg-row-main">
                    <span className="hp-msg-row-name" dir="auto">
                      {r.name}
                    </span>
                    <span className="hp-muted">{r.missing.map((variable) => t(`hosted.msg.var.${variable}`)).join(' · ')}</span>
                  </span>
                  <span className="hp-msg-row-actions" role="group" aria-label={r.name}>
                    <button type="button" className="hp-chip" aria-pressed={!anyway} onClick={() => anyway && dispatch({ type: 'anyway', id: r.profileId })}>
                      {t('hosted.msg.check.leaveOut')}
                    </button>
                    <button type="button" className="hp-chip" aria-pressed={anyway} onClick={() => !anyway && dispatch({ type: 'anyway', id: r.profileId })}>
                      {t('hosted.msg.check.sendAnyway')}
                    </button>
                  </span>
                </li>
              );
            })}
          </ul>
        </section>
      )}
      {excluded.length > 0 && (
        <ul className="hp-msg-list" aria-label={t('hosted.msg.check.today')}>
          {excluded.map((r) => (
            <li key={r.profileId} className="hp-msg-row" data-testid="check-excluded-row">
              <span className="hp-msg-row-name" dir="auto">
                {r.name}
              </span>
              <span className="hp-muted">{t(r.excluded === 'CADENCE_DAY' ? 'hosted.msg.check.today' : 'hosted.msg.check.week')}</span>
            </li>
          ))}
        </ul>
      )}
      {data.cap.limit !== null && (
        <p className="hp-muted" data-testid="check-cap">
          {t('hosted.msg.check.capUse', { n: data.cap.after, cap: data.cap.limit })}
        </p>
      )}
      <p className="hp-muted" data-testid="check-channels">
        {t('hosted.msg.check.channels', channels)}
      </p>
    </div>
  );
}
