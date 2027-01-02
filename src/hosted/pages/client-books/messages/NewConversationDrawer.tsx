import { useState } from 'react';
import { SearchInput } from '../../../../components/filters/SearchInput';
import { useLanguage } from '../../../../lib/i18n/core';
import type { ClientRowWithPlan } from '../../../api/client';
import { Drawer } from '../../../components/Drawer';
import { QueryView, Skeleton } from '../../../components/QueryView';
import { RowButton, RowGroup } from '../../../components/YouRows';
import { useConversationDrawers } from '../../../conversations/useConversationDrawers';
import { useClientBooks } from '../../../data/clientBooksQueries';
import { isEnded } from '../clientBooksRules';
import { buildDeskRows, matchDeskRow } from '../deskRules';
import { useShownName } from '../../../data/businessName';

/** MUT-2543: pick a client and their conversation opens, started if there is none. */
export function NewConversationDrawer({ onClose }: { onClose: () => void }) {
  const bizName = useShownName();
  const { t } = useLanguage();
  const books = useClientBooks();
  const { openTalk } = useConversationDrawers();
  const [query, setQuery] = useState('');
  const open = books.data?.items.filter((client) => !isEnded(client) && (client as ClientRowWithPlan).needsPlan !== true);
  const rows = open ? buildDeskRows(open, [], new Set()) : undefined;
  return (
    <Drawer title={t('hosted.conv.new')} onClose={onClose} closeLabel={t('common.close')}>
      <QueryView queries={[books]} data={rows} loading={<Skeleton rows={4} />} isEmpty={(all) => all.length === 0} empty={<p className="hp-muted">{t('hosted.desk.emptyTitle')}</p>}>
        {(all) => {
          const shown = all.filter((row) => matchDeskRow(row, query) !== null).sort((a, b) => bizName(a).localeCompare(bizName(b)));
          return (
            <>
              <SearchInput value={query} onChange={setQuery} placeholder={t('hosted.desk.searchClients')} inputProps={{ autoFocus: true, 'aria-label': t('hosted.desk.searchClients') }} />
              {shown.length === 0 ? (
                <p className="hp-muted" role="status">
                  {t('hosted.desk.noMatch')}
                </p>
              ) : (
                <RowGroup>
                  {shown.map((row) => (
                    <RowButton
                      key={row.key}
                      label={<bdi dir="auto">{bizName(row)}</bdi>}
                      sub={row.ownerName && row.ownerName !== row.name ? <bdi dir="auto">{row.ownerName}</bdi> : undefined}
                      onClick={() => {
                        onClose();
                        openTalk(row.key, 'inbox');
                      }}
                    />
                  ))}
                </RowGroup>
              )}
            </>
          );
        }}
      </QueryView>
    </Drawer>
  );
}
