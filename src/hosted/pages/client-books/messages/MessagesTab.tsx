import { useLanguage } from '../../../../lib/i18n/core';
import type { DeskSearch } from '../../../data/filters';
import { ScheduledList, SentList } from './SendLists';
import { TemplatesPanel } from './TemplatesPanel';

/**
 * MUT-982/983 (design A): the desk's second tab, Messages: Scheduled · Sent · Templates (`?view=messages&tab=`).
 */
export type MessagesTabKey = NonNullable<DeskSearch['tab']>;
const TABS = ['scheduled', 'sent', 'templates'] as const;

export function MessagesTab({ tab, goTo }: { tab: MessagesTabKey; goTo: (next: DeskSearch, replace?: boolean) => void }) {
  const { t } = useLanguage();
  return (
    <div className="hp-msg" data-testid="messages-tab">
      <div className="hp-tabs hp-msg-subtabs" role="tablist" aria-label={t('hosted.msg.title')}>
        {TABS.map((key) => (
          <button key={key} type="button" role="tab" className="hp-tab press" aria-selected={tab === key} onClick={() => goTo({ view: 'messages', tab: key })} data-testid={`msg-tab-${key}`}>
            {t(`hosted.msg.tabs.${key}`)}
          </button>
        ))}
      </div>
      {tab === 'scheduled' && <ScheduledList />}
      {tab === 'sent' && <SentList onOpen={(id) => goTo({ view: 'messages', tab: 'sent', msg: id })} />}
      {tab === 'templates' && (
        <TemplatesPanel
          onEdit={(id) => goTo({ view: 'messages', tab: 'templates', template: id })}
          onNew={() => goTo({ view: 'messages', tab: 'templates', template: 'new' })}
          onUse={(ref) => goTo({ view: 'messages', tab: 'templates', send: true, tpl: ref })}
        />
      )}
    </div>
  );
}
