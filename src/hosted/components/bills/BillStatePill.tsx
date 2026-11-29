import { useLayoutEffect, useRef, useState } from 'react';
import { Badge } from '../../../components/ui/Badge';
import type { Bill } from '../../api/client';
import { useBillBadge } from '../BillStatusBadge';

/**
 * The bill drawer's state pill (MUT-309, S3), which can turn to "Paid" in place (Claude Design motion note 2,
 * 2026-11-29). With `swap` (a payment was just recorded) and the bill read again as paid, the ground cross-fades to
 * mint, the old words slide 4 px up and out while "Paid" slides in from 4 px below, and the width springs between the
 * two, all on `--ease-spring` in 260 ms (`.hp-bill-pill` in hosted.css). Reduced motion fades the new pill in. The
 * leaving words are hidden from screen readers. Any other change just shows the new pill.
 */
export function BillStatePill({ bill, today, swap = false }: { bill: Pick<Bill, 'status' | 'dueDate' | 'paid' | 'outstanding'>; today: string; swap?: boolean }) {
  const badge = useBillBadge(bill, today, true)!;
  const [shownLabel, setShownLabel] = useState(badge.label);
  const [leaving, setLeaving] = useState<string | null>(null);
  if (badge.label !== shownLabel) {
    setShownLabel(badge.label);
    setLeaving(swap && badge.tone === 'paid' ? shownLabel : null);
  }

  const holder = useRef<HTMLSpanElement>(null);
  const lastWidth = useRef(0);
  useLayoutEffect(() => {
    const element = holder.current?.firstElementChild;
    if (!(element instanceof HTMLElement)) return;
    const from = lastWidth.current;
    const to = element.offsetWidth;
    lastWidth.current = to;
    if (!leaving || !from || from === to) return;
    // Width can't transition from auto: pin the old width, then let the transition carry it to the new one
    element.style.inlineSize = `${from}px`;
    void element.offsetWidth;
    element.style.inlineSize = `${to}px`;
    const release = () => {
      element.style.inlineSize = '';
    };
    element.addEventListener('transitionend', release, { once: true });
    const fallback = setTimeout(release, 400);
    return () => {
      clearTimeout(fallback);
      element.removeEventListener('transitionend', release);
    };
  }, [leaving, badge.label]);

  return (
    <span ref={holder} className="hp-bill-pill-holder">
      <Badge variant={badge.variant} size="sm" className={leaving ? 'hp-bill-pill hp-bill-pill--swap' : 'hp-bill-pill'} data-tone={badge.tone === 'open' ? undefined : badge.tone}>
        {leaving && (
          <span className="hp-bill-pill-out" aria-hidden="true" onAnimationEnd={() => setLeaving(null)}>
            {leaving}
          </span>
        )}
        <span className="hp-bill-pill-in">{badge.label}</span>
      </Badge>
    </span>
  );
}
