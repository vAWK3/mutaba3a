import { useEffect, useId, useRef } from 'react';
import { Button } from '../../components/ui/Button';
import { useT } from '../../lib/i18n/core';
import { Scene, type SceneName } from '../components/Scene';
import type { ConsentEntry } from './catalog';

/**
 * MUT-1115 (epic MUT-1110, ADR-386): the portal's consent engine, in the drawer form Basel picked (wireframe B). One
 * component draws any catalog entry: the picture, the title, a ✓ list and a ✗ list (3 to 4 items of up to 4 words, the
 * copy-rule exception: lists only), and two buttons of the same weight (B2). Non-modal and with no scrim, so the page
 * behind stays usable; nothing closes it but an answer (Esc does nothing). Focus moves to the title when it opens;
 * Tab then reaches Share and Don't share and can leave to the page (a labelled complementary region, no trap).
 * It never decides when to show: the caller does (`useUsageAsk`, `useReceiptAiAgreement`).
 *
 * MUT-1253: an entry with plain `points` (an agreement, not a data ask) shows them as a plain list under the title,
 * with no ✓/✕; the two lists and the picture show only when the entry has them. `over` lifts it above an open drawer
 * (an agreement asked from inside one).
 */
const ART: Record<string, SceneName> = { consent_usage: 'consent-usage-portal-drawer' };
const MOTIF: Record<string, SceneName> = { consent_never: 'consent-never-52' };

export function ConsentAsk({ entry, onAnswer, over = false, busy = false }: { entry: ConsentEntry; onAnswer: (accepted: boolean) => void; over?: boolean; busy?: boolean }) {
  const t = useT();
  const titleId = useId();
  const titleRef = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    titleRef.current?.focus({ preventScroll: true });
  }, []);
  const text = (id: string) => t(`hosted.consentAsk.${id}`);
  const art = entry.illustration ? ART[entry.illustration] : undefined;
  const motif = entry.motif ? MOTIF[entry.motif] : undefined;
  const { taken, notTaken, points } = entry.strings;
  return (
    <aside className={over ? 'hp-consent hp-consent-over' : 'hp-consent'} aria-labelledby={titleId} data-consent={entry.id}>
      <div className="hp-consent-body">
        {art && <Scene name={art} className="hp-consent-art" />}
        <h2 id={titleId} ref={titleRef} tabIndex={-1} className="hp-consent-title">
          {text(entry.strings.title)}
        </h2>
        {points && (
          <ul className="hp-consent-list hp-consent-points">
            {points.map((id) => (
              <li key={id}>{text(id)}</li>
            ))}
          </ul>
        )}
        {taken && notTaken && (
          <>
            <ul className="hp-consent-list hp-consent-taken" aria-label={t('hosted.consentAsk.included')}>
              {taken.map((id) => (
                <li key={id}>
                  <span aria-hidden="true" className="hp-consent-mark">
                    ✓
                  </span>
                  {text(id)}
                </li>
              ))}
            </ul>
            <div className="hp-consent-never">
              {motif && <Scene name={motif} className="hp-consent-motif" />}
              <ul className="hp-consent-list" aria-label={t('hosted.consentAsk.neverIncluded')}>
                {notTaken.map((id) => (
                  <li key={id}>
                    <span aria-hidden="true" className="hp-consent-mark">
                      ✕
                    </span>
                    {text(id)}
                  </li>
                ))}
              </ul>
            </div>
          </>
        )}
      </div>
      <div className="hp-consent-actions">
        <Button type="button" variant="secondary" disabled={busy} onClick={() => onAnswer(true)}>
          {text(entry.strings.accept)}
        </Button>
        <Button type="button" variant="secondary" disabled={busy} onClick={() => onAnswer(false)}>
          {text(entry.strings.decline)}
        </Button>
      </div>
    </aside>
  );
}
