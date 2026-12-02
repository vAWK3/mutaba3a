import { Badge, type BadgeVariant } from '../../../components/ui/Badge';
import { useLanguage } from '../../../lib/i18n/core';
import type { Pill, PillKind } from './deskRules';

/**
 * MUT-762 (desk v2): the small pieces the desk's table and its phone list share, so the two layouts say the same words.
 */
const TONE: Record<PillKind, BadgeVariant> = { late: 'error', due: 'warning', waiting: 'neutral', sent: 'info', filed: 'success', none: 'neutral' };

/** The single most urgent word on a row ("Late 3d", "Due in 4d", "Waiting", "Sent all", "Filed"). */
export function DeskPill({ pill }: { pill: Pill }) {
  const { t } = useLanguage();
  if (pill.kind === 'none') return null;
  return (
    <Badge variant={TONE[pill.kind]} size="sm" className="hp-desk-pill">
      {t(`hosted.desk.pill.${pill.kind}`, { count: pill.days ?? 0 })}
    </Badge>
  );
}

/** A count in a number column: a dot for none, so only real numbers draw the eye. */
export function CountCell({ value }: { value: number | null | undefined }) {
  if (value == null) return <span className="hp-muted">—</span>;
  return value === 0 ? <span className="hp-desk-zero" aria-label="0">·</span> : <span className="hp-desk-count">{value}</span>;
}
