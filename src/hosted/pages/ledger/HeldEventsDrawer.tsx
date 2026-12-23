import { formatDay } from '../../../lib/dates';
import { useLanguage } from '../../../lib/i18n/core';
import { Drawer } from '../../components/Drawer';
import { QueryView, Skeleton } from '../../components/QueryView';
import { useHeldEvents, useLedgerAccounts, useLedgerMappings } from '../../data/ledgerQueries';
import { AccountPicker } from './AccountPicker';
import { useLedger } from './ledgerContext';
import { usePartnerWords } from './partnerWords';
import { useSaveMapping } from './useSaveMapping';

/** What the connected apps sent that waits for an account: name each part's account once, and everything waiting on it posts. */
export function HeldEventsDrawer({ onClose }: { onClose: () => void }) {
  const { t, language } = useLanguage();
  const { door, writes } = useLedger();
  const held = useHeldEvents(door);
  const accounts = useLedgerAccounts(door);
  const mappings = useLedgerMappings(door);
  const words = usePartnerWords();
  const { save, busy } = useSaveMapping();
  return (
    <Drawer title={t('hosted.ledgerBooks.heldTitle')} size="document" onClose={onClose} closeLabel={t('common.close')}>
      <QueryView
        queries={[held, accounts, mappings]}
        data={held.data && accounts.data && mappings.data ? { events: held.data.items, chart: accounts.data.items, saved: mappings.data.items } : undefined}
        loading={<Skeleton rows={4} />}
        isEmpty={(d) => d.events.length === 0}
        empty={<p className="hp-muted">{t('hosted.ledgerBooks.heldNone')}</p>}
      >
        {({ events, chart, saved }) => (
          <>
            {writes && (
              <section className="hp-gl-maps" aria-label={t('hosted.ledgerBooks.postsTo')}>
                <h3>{t('hosted.ledgerBooks.postsTo')}</h3>
                {[...new Set(events.flatMap((e) => e.roles))].sort().map((key) => (
                  <div key={key} className="hp-gl-map" data-testid={`held-${key}`}>
                    <span>
                      <bdi dir="auto">{words.role(key)}</bdi>
                    </span>
                    <AccountPicker accounts={chart} value={null} disabled={busy} ariaLabel={`${t('hosted.ledgerBooks.postsTo')}: ${words.role(key)}`} onPick={(id) => save('PARTNER_EVENT', key, id, saved.find((m) => m.kind === 'PARTNER_EVENT' && m.key === key), false)} />
                  </div>
                ))}
              </section>
            )}
            <ul className="hp-gl-held-list">
              {events.map((e) => (
                <li key={e.id}>
                  <bdi>{formatDay(e.occurredOn, language)}</bdi> · {words.app(e.provider)} · {words.event(e.type)} {e.reference.label && <bdi dir="auto">{e.reference.label}</bdi>}
                </li>
              ))}
            </ul>
          </>
        )}
      </QueryView>
    </Drawer>
  );
}
