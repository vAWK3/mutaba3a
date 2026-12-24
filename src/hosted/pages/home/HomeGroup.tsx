import { useId, type ReactNode } from 'react';
import { Link } from '@tanstack/react-router';
import { useWaitingDoor, type LinkTarget } from '../waiting/useWaitingDoor';

/**
 * One group of the Waiting lane (MUT-657): its own landmark named by its heading, the count (a number to the eye, a
 * sentence to a screen reader) and See all. The caller hides it at 0.
 *
 * MUT-2135: `headingLevel` (2 by default, 3 where the group sits inside a box that has its own h2) and `bare` (no border
 * of its own, for a group drawn inside a shared box). `seeAll.search` carries a link's query, `onSeeAll` its tap.
 */
export function HomeGroup({
  title,
  count,
  countLabel,
  seeAll,
  headingLevel = 2,
  bare = false,
  children,
}: {
  title: string;
  count: number | string;
  countLabel: string;
  seeAll: { to: string; label: string; name: string; search?: LinkTarget['search']; onClick?: () => void };
  headingLevel?: 2 | 3;
  bare?: boolean;
  children: ReactNode;
}) {
  const id = useId();
  const all = useWaitingDoor()(seeAll);
  const Heading = headingLevel === 3 ? 'h3' : 'h2';
  return (
    <section className="hp-home-group" data-bare={bare ? 'true' : undefined} aria-labelledby={id}>
      <div className="hp-home-group-head">
        <Heading id={id}>{title}</Heading>
        <span className="hp-home-count" aria-hidden="true">
          {count}
        </span>
        <span className="sr-only">{countLabel}</span>
        <Link to={all.to} {...(all.search ? { search: all.search } : {})} className="hp-home-see-all" aria-label={seeAll.name} {...(seeAll.onClick ? { onClick: seeAll.onClick } : {})}>
          {seeAll.label}
        </Link>
      </div>
      {children}
    </section>
  );
}
