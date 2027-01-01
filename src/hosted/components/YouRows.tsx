import type { ReactNode } from 'react';
import { Link } from '@tanstack/react-router';
import { useT } from '../../lib/i18n/core';

/**
 * The You page's rows (MUT-425): full-width, at least 44px, one group per box (wireframe round 4, variation 3).
 * Plain buttons, links and switches, not menu items: the page is a page, so the keyboard is the browser's own.
 */

function RowText({ label, sub }: { label: ReactNode; sub?: ReactNode }) {
  return (
    <span className="hp-you-row-text">
      <span className="hp-you-row-label">{label}</span>
      {sub && <small>{sub}</small>}
    </span>
  );
}

export function RowGroup({ label, children }: { label?: string; children: ReactNode }) {
  return (
    <section className="hp-you-group" aria-label={label}>
      {label && <h2 className="hp-you-group-label">{label}</h2>}
      <div className="hp-you-box">{children}</div>
    </section>
  );
}

interface RowButtonProps {
  label: ReactNode;
  sub?: ReactNode;
  lead?: ReactNode;
  tail?: ReactNode;
  onClick: () => void;
  disabled?: boolean;
  /** Focusable but inert, so it can still say why (New profile at the cap). */
  inert?: boolean;
  current?: boolean;
  tone?: 'danger' | 'action';
  /** MUT-1389: a profile row in the chip's sheet, which the arrow keys walk. */
  profileRow?: boolean;
  /** MUT-1384: a row's own state class (an unread question is bold). */
  className?: string;
}

export function RowButton({ label, sub, lead, tail, onClick, disabled, inert, current, tone, profileRow, className }: RowButtonProps) {
  return (
    <button
      type="button"
      className={`hp-you-row press${tone ? ` hp-you-row--${tone}` : ''}${className ? ` ${className}` : ''}`}
      aria-current={current || undefined}
      aria-disabled={inert || undefined}
      data-profile-row={profileRow || undefined}
      disabled={disabled}
      onClick={() => {
        if (!inert) onClick();
      }}
    >
      {lead}
      <RowText label={label} sub={sub} />
      {tail}
    </button>
  );
}

/** A link out (Terms, Malafat, the stores): always a new tab, and says so to a screen reader. */
export function RowLink({ label, sub, href, lead }: { label: ReactNode; sub?: ReactNode; href: string; lead?: ReactNode }) {
  const t = useT();
  return (
    <a className="hp-you-row press" href={href} target="_blank" rel="noopener noreferrer">
      {lead}
      <RowText label={label} sub={sub} />
      <span className="sr-only">{t('common.opensInNewTab')}</span>
      <span className="hp-you-row-tail" aria-hidden="true">
        ↗
      </span>
    </a>
  );
}

/**
 * A switch row. MUT-462 (15A): `sub` is the one-line description under the label; `busy` keeps the row in place while a
 * change saves (aria-busy, no second tap); `inert` shows it as unavailable, with `sub` saying why.
 */
export function RowSwitch({ label, sub, lead, on, onToggle, busy, inert }: { label: string; sub?: ReactNode; lead?: ReactNode; on: boolean; onToggle: () => void; busy?: boolean; inert?: boolean }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      aria-busy={busy || undefined}
      aria-disabled={busy || inert || undefined}
      className="hp-you-row press"
      onClick={() => {
        if (!busy && !inert) onToggle();
      }}
    >
      {lead}
      <RowText label={label} sub={sub} />
      <span className="hp-you-switch" aria-hidden="true" />
    </button>
  );
}

/**
 * A link to another portal page (MUT-424's one-level-in rows): a real link, so it deep-links and Back works. The ›
 * is bidi-mirrored by the browser in Arabic, so it needs no CSS flip (that would point it backwards).
 * MUT-527: `search` deep-links into the page (`{ passkeys: true }` opens You › Account › Passkeys).
 */
export function RowNavLink({ label, sub, to, search, lead, current, dot }: { label: ReactNode; sub?: ReactNode; to: string; search?: Record<string, unknown>; lead?: ReactNode; current?: boolean; dot?: { phase: string; label: string } }) {
  return (
    <Link className="hp-you-row press" to={to} {...(search ? { search } : {})} aria-current={current ? 'page' : undefined}>
      {lead}
      <RowText label={label} sub={sub} />
      {dot && <span className={`hp-section-tab-dot hp-dot-${dot.phase}`} role="img" aria-label={dot.label} />}
      <span className="hp-you-row-tail" aria-hidden="true">
        ›
      </span>
    </Link>
  );
}

/** A fact with at most one action beside it: the row itself does nothing (MUT-1784). */
export function RowFact({ label, sub, lead, action }: { label: ReactNode; sub?: ReactNode; lead?: ReactNode; action?: ReactNode }) {
  return (
    <div className="hp-you-row hp-you-row--static">
      {lead}
      <RowText label={label} sub={sub} />
      {action}
    </div>
  );
}

/** A row that names something not yet actionable (an app with no store listing yet). */
export function RowNote({ label, lead }: { label: ReactNode; lead?: ReactNode }) {
  return (
    <p className="hp-you-row hp-you-row--note">
      {lead}
      <RowText label={label} />
    </p>
  );
}
