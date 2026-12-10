/* eslint-disable react-refresh/only-export-components */
import type { ReactNode, Ref } from 'react';
import { Link } from '@tanstack/react-router';
import { Badge, type BadgeVariant } from '../../../components/ui/Badge';
import { Button } from '../../../components/ui/Button';
import type { HelpFeature } from '../../../content/guides/features';
import { useT } from '../../../lib/i18n/core';
import { HelpButton } from '../../help/HelpButton';
import { useProfile } from '../../session/me';
import { destinationPath, type Destination } from '../../shell/destinations';

/** Status words and the "show more" footer shared by the list views. */

const ITEM_VARIANT: Record<string, BadgeVariant> = {
  OVERDUE: 'overdue',
  DUE: 'unpaid',
  OUTSTANDING: 'unpaid',
  PARTIALLY_PAID: 'warning',
  PAID: 'paid',
  PAID_IN_FULL: 'paid',
  SETTLED: 'paid',
  UP_TO_DATE: 'success',
  POSTED: 'neutral',
  REVERSED: 'neutral',
};

export type StatusFamily = 'item' | 'customer' | 'project' | 'payment';

export function StatusBadge({ family, status }: { family: StatusFamily; status: string }) {
  const t = useT();
  return (
    <Badge variant={ITEM_VARIANT[status] ?? 'neutral'} size="sm">
      {t(`hosted.status.${family}.${status}`)}
    </Badge>
  );
}

export function ShowMore({ hasMore, loading, onMore }: { hasMore: boolean; loading: boolean; onMore: () => void }) {
  const t = useT();
  if (!hasMore) return null;
  return (
    <div className="hp-more">
      <Button variant="secondary" size="sm" onClick={onMore} disabled={loading}>
        {t(loading ? 'hosted.states.loadingMore' : 'hosted.states.showMore')}
      </Button>
    </div>
  );
}

interface PageHeaderProps {
  title: string;
  children?: ReactNode;
  headingRef?: Ref<HTMLHeadingElement>;
  /** A page one level in links back to where it sits (MUT-424 E5: Receivables → Owed; a client → All clients). */
  back?: { to: string; label: string; search?: Record<string, unknown> };
  /** MUT-1243: this page's "?": Help for the feature, on the head's trailing edge. */
  help?: HelpFeature;
}

export function PageHeader({ title, children, headingRef, back, help }: PageHeaderProps) {
  return (
    <header className="hp-page-header">
      {back && (
        <Link to={back.to} {...(back.search ? { search: back.search } : {})} className="hp-back">
          {back.label}
        </Link>
      )}
      {/* A heading that takes focus (tabIndex -1) only when a caller needs somewhere to send it */}
      <h1 ref={headingRef} tabIndex={headingRef ? -1 : undefined}>
        {title}
      </h1>
      {children}
      {help && <HelpButton feature={help} place="page" />}
    </header>
  );
}

/** The back link of a page one level in (MUT-424 E5): its destination's word, to its destination's page. */
export function useBackTo(destination: Destination): { to: string; label: string } {
  const t = useT();
  const profile = useProfile();
  return { to: destinationPath(profile.id, destination), label: t(`hosted.destinations.${destination}`) };
}

export function NoMatch({ onClear }: { onClear: () => void }) {
  const t = useT();
  return (
    <div className="hp-empty">
      <p>{t('hosted.states.noMatch')}</p>
      <Button variant="secondary" size="sm" onClick={onClear}>
        {t('hosted.states.clearFilters')}
      </Button>
    </div>
  );
}

/** Later of two calendar dates; ISO `YYYY-MM-DD` strings order lexically. */
export function laterDay(a: string | null, b: string | null): string | null {
  if (!a) return b;
  if (!b) return a;
  return a > b ? a : b;
}
