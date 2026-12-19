import type { MouseEventHandler } from 'react';
import { STORE_NAME, badgeSrc, type StoreId } from './storeBadgeSrc';
import './StoreBadge.css';

/**
 * MUT-2269: the official store badge, unmodified (`public/badges/`, Apple and Google guidelines: no recolour, no
 * crop), picked by the page's language: Arabic, Israel for Hebrew, US/UK for English. One component for the site's
 * app action and the home's store buttons. `alt` is the store's name.
 */
export function StoreBadge({ store, href, language, onClick }: { store: StoreId; href: string; language: string; onClick?: MouseEventHandler<HTMLAnchorElement> }) {
  return (
    <a className="site-badge-link" href={href} target="_blank" rel="noopener noreferrer" data-store={store} onClick={onClick}>
      <img className="site-badge" src={badgeSrc(store, language)} alt={STORE_NAME[store]} height={48} />
    </a>
  );
}
