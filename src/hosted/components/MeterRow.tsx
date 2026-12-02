import { useEffect, useState, type ReactNode } from 'react';
import { useT } from '../../lib/i18n/core';

/**
 * MUT-754 (wireframe mut-733 "meters", variant A): the one usage row Billing shows on every plan (Starter, Solo,
 * Business, Firm, Pilot): a name, "41 of 50" and a thin bar. It holds no rule: the caller decides the tone ('butter'
 * from the plan's own start), the status ("Limit reached", "No limit until …") and what sits under the row (an
 * Upgrade link, Starter's "N left"). The number always carries the meaning; colour only repeats it.
 *
 * Motion (`docs/design/motion/2026-11-27/usage-meter`): the fill grows from inline-start on first paint (600 ms,
 * spring), a later change moves it the same way, and the butter tone follows 250 ms after the fill starts (350 ms).
 * Reduced motion shows the final pose (hosted.css).
 */
export interface MeterRowProps {
  testId: string;
  name: string;
  used: number;
  cap: number;
  tone?: 'plain' | 'butter';
  /** The server's level (`ok`, `near`, `nudge`, `at_cap`) where the plan has one; styling hooks only. */
  level?: string;
  /** The gift's lifted cap (MUT-733): the row says so instead of "Limit reached". */
  grace?: boolean;
  status?: ReactNode;
  /** Under the row: the Upgrade link, the "N left" line. */
  children?: ReactNode;
}

export function MeterRow({ testId, name, used, cap, tone = 'plain', level, grace, status, children }: MeterRowProps) {
  const t = useT();
  const fill = useGrowOnFirstPaint(cap > 0 ? Math.min(100, Math.round((used / cap) * 100)) : 0);
  const count = t('hosted.billing.usage.ofCap', { used: String(used), cap: String(cap) });
  return (
    <div className="hp-meter-row" data-level={level} data-tone={tone === 'butter' ? 'butter' : undefined} data-grace={grace ? true : undefined} data-testid={testId}>
      <span className="hp-meter-name">{name}</span>
      {status && <span className="hp-meter-status">{status}</span>}
      <span className="hp-meter-count">
        <bdi>{count}</bdi>
      </span>
      <div className="hp-meter-bar" role="progressbar" aria-label={`${name}, ${count}`} aria-valuemin={0} aria-valuemax={cap} aria-valuenow={Math.min(used, cap)}>
        <span style={{ inlineSize: `${fill}%` }} />
      </div>
      {children}
    </div>
  );
}

/** The fill starts at 0 and moves to its value on the next frame, so the first paint grows (the spec's first step). */
function useGrowOnFirstPaint(percent: number): number {
  const [painted, setPainted] = useState(false);
  useEffect(() => {
    const frame = requestAnimationFrame(() => setPainted(true));
    return () => cancelAnimationFrame(frame);
  }, []);
  return painted ? percent : 0;
}
