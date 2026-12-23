import { useEffect, useState, type ReactNode } from 'react';
import type { Currency, HostedProfile } from '../../api/client';
import { trackChaseCardOpened } from '../../analytics/collectionsAnalytics';
import { useCustomerCollections } from '../../data/collectionQueries';
import { canChase } from '../../data/collectionRules';
import { useWritableFor } from '../../session/me';
import { ChaseCard, type ChasePane } from './ChaseCard';
import { ChaseDrawer } from './ChaseDrawer';

/**
 * MUT-2324: the customer page's collection area: one chase card per currency. With nothing overdue and nothing running it shows
 * `fallback` (the reminders history). A button on a card opens the chase drawer straight on its pane.
 */
export function CustomerCollectionsSection({ profile, customerId, customerName, fallback }: { profile: HostedProfile; customerId: string; customerName: string; fallback: ReactNode }) {
  const writable = useWritableFor(profile);
  const query = useCustomerCollections(profile.id, customerId);
  const [opened, setOpened] = useState<{ currency: Currency; pane: ChasePane } | null>(null);
  const entries = query.data?.currencies ?? [];
  const shown = entries.length > 0;
  useEffect(() => {
    if (shown) trackChaseCardOpened('customer_page');
  }, [shown]);

  if (!query.data) return null;
  if (!shown) return <>{fallback}</>;
  return (
    <>
      {entries.map((entry) => (
        <section key={entry.currency} className="hp-section" aria-label={entry.currency}>
          <ChaseCard
            profile={profile}
            customerId={customerId}
            customerName={customerName}
            data={query.data}
            entry={entry}
            chase={canChase(profile, writable)}
            writable={writable}
            onPane={(pane) => setOpened({ currency: entry.currency, pane })}
          />
        </section>
      ))}
      {opened && <ChaseDrawer profile={profile} customerId={customerId} currency={opened.currency} pane={opened.pane} place="customer_page" onClose={() => setOpened(null)} />}
    </>
  );
}
