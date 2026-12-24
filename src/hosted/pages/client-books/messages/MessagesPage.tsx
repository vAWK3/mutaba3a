import { useState } from 'react';
import { useNavigate, useSearch } from '@tanstack/react-router';
import { Button } from '../../../../components/ui/Button';
import { useLanguage } from '../../../../lib/i18n/core';
import { useConversationsOn } from '../../../conversations/useConversations';
import type { DeskSearch } from '../../../data/filters';
import { PageHeader } from '../../views/shared';
import { usePortalNav } from '../../../session/features';
import { MessagesTab } from './MessagesTab';
import { NewConversationDrawer } from './NewConversationDrawer';
import { SendFlow } from './SendFlow';
import { SendDetail } from './SendLists';
import { TemplateEditor } from './TemplateEditor';

/**
 * MUT-1818 (MUT-1817 option B): the accountant desk's Messages as its own page, the pill's middle entry
 * (`/client-books?view=messages&tab=`): the title, Send a message, the subtabs with their counts, and the drawers they
 * open by URL key (the send flow, one send, a template). Conversations open in the shell's conversation drawer (`?talk=`).
 * Mounted by `ClientBooksPage` only while the Messages switch is on and the person is an accountant.
 */
export function MessagesPage() {
  const { t } = useLanguage();
  const search = useSearch({ strict: false }) as DeskSearch;
  const navigate = useNavigate();
  const conversationsOn = useConversationsOn();
  const goTo = (next: DeskSearch, replace = false) => void navigate({ to: '/client-books', search: next, replace, resetScroll: next.tab !== search.tab });
  const tab = search.tab === 'conversations' && !conversationsOn ? 'templates' : (search.tab ?? 'templates');
  // MUT-2543: a conversation starts here too, not only from a client's drawer
  const nav = usePortalNav();
  const [picking, setPicking] = useState(false);
  return (
    <div className="hp-desk">
      <PageHeader help="client-books" title={t('hosted.msg.title')}>
        {nav && tab === 'conversations' && (
          <Button type="button" variant="secondary" onClick={() => setPicking(true)} data-testid="new-conversation-button">
            {t('hosted.conv.new')}
          </Button>
        )}
        <Button type="button" onClick={() => goTo({ view: 'messages', tab: search.tab ?? 'sent', send: true })} data-testid="send-message-button">
          {t('hosted.msg.send.cta')}
        </Button>
      </PageHeader>
      <MessagesTab tab={tab} goTo={goTo} conversations={conversationsOn} />
      {picking && <NewConversationDrawer onClose={() => setPicking(false)} />}
      {search.send && (
        <SendFlow
          tpl={search.tpl}
          onClose={() => goTo({ view: 'messages', tab: search.tab ?? 'sent' }, true)}
          onSent={(scheduled) => goTo({ view: 'messages', tab: scheduled ? 'scheduled' : 'sent' }, true)}
        />
      )}
      {search.msg && <SendDetail key={search.msg} id={search.msg} onClose={() => goTo({ view: 'messages', tab: 'sent' }, true)} />}
      {search.template && (
        <TemplateEditor
          key={search.template}
          id={search.template}
          onClose={() => goTo({ view: 'messages', tab: search.tab ?? 'templates' }, true)}
          onSaved={(saved) => goTo({ view: 'messages', tab: 'templates', template: saved }, true)}
        />
      )}
    </div>
  );
}
