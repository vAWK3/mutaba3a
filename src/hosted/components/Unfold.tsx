import type { ReactNode } from 'react';

/**
 * MUT-1578 (ux.md §14): a block that opens and closes in place, height and opacity together (about 200 ms, ease-out, no
 * overshoot), so it reverses from where it is when toggled again. Closed, it is inert and hidden from assistive
 * technology. Under reduced motion it only cross-fades (hosted.css).
 */
export function Unfold({ open, children, id }: { open: boolean; children: ReactNode; id?: string }) {
  return (
    <div className="hp-unfold" data-open={open} id={id} aria-hidden={!open || undefined} inert={!open || undefined}>
      <div className="hp-unfold-inner">{children}</div>
    </div>
  );
}
