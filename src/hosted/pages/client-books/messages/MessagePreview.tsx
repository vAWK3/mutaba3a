import { useEffect, useState } from 'react';
import { useLanguage } from '../../../../lib/i18n/core';
import type { MessageBodies, MessageLocale } from '../../../api/client';
import { useMessagePreview } from '../../../data/accountantMessageQueries';

/** How long typing waits before the preview asks the server again. */
const DEBOUNCE_MS = 300;

/**
 * MUT-982: the message as the chosen client would read it, filled by the server (its `fill()` is the only one). A variable
 * it can't fill is named, struck through, and counted: «ينقصها ١». Nothing is asked until a client is chosen.
 */
export function MessagePreview({ profileId, locale, bodies }: { profileId: string | null; locale: MessageLocale; bodies: MessageBodies }) {
  const { t } = useLanguage();
  const text = bodies[locale] ?? '';
  const [settled, setSettled] = useState({ text, locale, profileId });
  useEffect(() => {
    const timer = setTimeout(() => setSettled({ text, locale, profileId }), DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [text, locale, profileId]);
  const request = settled.profileId && settled.text ? { profileId: settled.profileId, locale: settled.locale, bodies: { [settled.locale]: settled.text } } : null;
  const preview = useMessagePreview(request);
  if (!profileId) return <p className="hp-muted">{t('hosted.msg.ed.noClient')}</p>;
  return (
    <section className="hp-msg-preview" aria-label={t('hosted.msg.ed.preview')} aria-live="polite" data-testid="msg-preview">
      {preview.data ? (
        <>
          <p className="hp-msg-bubble" dir="auto">
            {preview.data.text}
          </p>
          {preview.data.missing.length > 0 && (
            <p className="hp-msg-missing" data-testid="msg-preview-missing">
              {preview.data.missing.map((variable) => (
                <s key={variable} className="hp-chip">
                  {t(`hosted.msg.var.${variable}`)}
                </s>
              ))}
              <span className="hp-muted"> {t('hosted.msg.ed.missing', { n: preview.data.missing.length })}</span>
            </p>
          )}
        </>
      ) : null}
    </section>
  );
}
