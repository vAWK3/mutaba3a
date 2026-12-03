import { useLanguage } from '../../../../lib/i18n/core';
import type { DeskSearch } from '../../../data/filters';
import { TemplatesPanel } from './TemplatesPanel';

/**
 * MUT-982 (design A): the desk's second tab, Messages: Scheduled · Sent · Templates (`?view=messages&tab=`). Templates is
 * here; the other two arrive with MUT-983's send.
 */
export type MessagesTabKey = NonNullable<DeskSearch['tab']>;

export function MessagesTab({ tab, goTo }: { tab: MessagesTabKey; goTo: (next: DeskSearch, replace?: boolean) => void }) {
  const { t } = useLanguage();
  return (
    <div className="hp-msg" data-testid="messages-tab">
      <div className="hp-tabs hp-msg-subtabs" role="tablist" aria-label={t('hosted.msg.title')}>
        {(['templates'] as const).map((key) => (
          <button key={key} type="button" role="tab" className="hp-tab press" aria-selected={tab === key} onClick={() => goTo({ view: 'messages', tab: key })}>
            {t(`hosted.msg.tabs.${key}`)}
          </button>
        ))}
      </div>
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
