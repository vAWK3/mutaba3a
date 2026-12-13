import { MissingIcon, MissingRtlIcon } from '../../components/icons/generated';
import { useDirection } from '../../lib/i18n/core';

/**
 * MUT-1853 (epic MUT-1401; Claude Design, `missing` and `missing-rtl`, 2026-12-13): the mark for tax details still owed
 * before a business profile can issue. The card's rows lead the other way in Arabic, so Arabic gets its own drawing
 * (nothing is mirrored with CSS). Decoration unless `label` is given.
 */
export function MissingMark({ size = 16, label }: { size?: number; label?: string }) {
  const Icon = useDirection() === 'rtl' ? MissingRtlIcon : MissingIcon;
  return (
    <span className="hp-missing-mark" {...(label ? { role: 'img', 'aria-label': label, title: label } : { 'aria-hidden': true })} data-testid="missing-mark">
      <Icon size={size} />
    </span>
  );
}
