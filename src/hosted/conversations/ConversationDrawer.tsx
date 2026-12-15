import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { OverflowIcon } from '../../components/icons/generated';
import { getLocale, useLanguage, useT } from '../../lib/i18n/core';
import { ApiError } from '../api/client';
import { Drawer } from '../components/Drawer';
import { QueryView } from '../components/QueryView';
import { useToast } from '../components/Toast';
import { RowButton, RowGroup, RowSwitch } from '../components/YouRows';
import { CLOCK_24H } from '../format/dates';
import { useClientBooks } from '../data/clientBooksQueries';
import { useMessageMutes, useSetMessageMute } from '../data/accountantMessageQueries';
import { ME_KEY } from '../session/me';
import { DESK_ZONE } from '../support/when';
import { ReplyComposer } from '../support/ReplyComposer';
import { CHECKING_POLL_MS, CHECKING_POLL_WINDOW_MS, hasChecking } from './conversationFiles';
import { conversationsApi, type Conversation, type ConversationMessage, type ThreadRef } from './conversationsApi';
import { MessageFile } from './ThreadFileView';
import { useAttachFlow, useSendErrorText } from './useAttachFlow';
import {
  CONVERSATIONS_KEY,
  CONVERSATION_POLL_MS,
  INBOX_KEY,
  accountantConversationKey,
  conversationKey,
  trackConversation,
  useBlockAccountant,
} from './useConversations';
import '../support/support.css';

/**
 * MUT-1712 (MUT-1427 S2, alternative A, ADR-508): one conversation between a client and their accountant, in the support
 * thread's drawer look: you at the reading start, the other side across, named; a new message rises in (no toast);
 * opening marks it seen once; while open it asks again on focus and every minute. The client reaches it by
 * `?thread=<id>`, the accountant by `?talk=<profileId>` (one conversation per client and accountant).
 *
 * Client: a ⋯ holds the mute switch (push and email; the thread stays) and Block (at once, undo in a toast); a blocked
 * conversation swaps the composer for a line and Unblock; an ended one is read-only with «انتهى الوصول».
 * Accountant: a blocked client swaps the composer for one chip; a broadcast message is labelled on this side only.
 * A write answers `deferredUntil` in quiet hours: the sender's own bubble carries one line until then.
 */
export type ConversationSource = { side: 'client'; id: string; place: 'list' | 'push' | 'email' | 'link' } | { side: 'accountant'; profileId: string; place: 'inbox' | 'client_books' | 'link' };

export interface ConversationDrawerProps {
  source: ConversationSource;
  onClose: () => void;
  onNotFound: (name: string | null) => void;
}

function useConversation(source: ConversationSource) {
  const [openedAt] = useState(() => Date.now());
  return useQuery<Conversation>({
    queryKey: source.side === 'client' ? conversationKey(source.id) : accountantConversationKey(source.profileId),
    retry: false,
    // While a file is being checked the open conversation asks again sooner, for a minute (MUT-1999); then the shipped minute.
    refetchInterval: (q) => (hasChecking(q.state.data?.messages ?? []) && Date.now() - openedAt < CHECKING_POLL_WINDOW_MS ? CHECKING_POLL_MS : CONVERSATION_POLL_MS),
    refetchOnWindowFocus: true,
    queryFn: async ({ signal }): Promise<Conversation> => {
      if (source.side === 'client') return conversationsApi.get(source.id, signal);
      try {
        return await conversationsApi.getAsAccountant(source.profileId, signal);
      } catch (error) {
        if (error instanceof ApiError && error.status === 404) return conversationsApi.open(source.profileId, crypto.randomUUID());
        throw error;
      }
    },
  });
}

export function ConversationDrawer({ source, onClose, onNotFound }: ConversationDrawerProps) {
  const t = useT();
  const queryClient = useQueryClient();
  const query = useConversation(source);
  const books = useClientBooks();
  const profileName = source.side === 'accountant' ? books.data?.items.find((item) => item.profileId === source.profileId)?.name ?? null : null;
  const missing = query.error instanceof ApiError && query.error.status === 404;
  const conversation = query.data;
  const title = source.side === 'client' ? (conversation?.accountantName ?? t('hosted.msg.client.title')) : (profileName ?? t('hosted.msg.tabs.conversations'));

  useEffect(() => {
    if (missing) onNotFound(profileName);
  }, [missing, onNotFound, profileName]);

  const opened = useRef(false);
  useEffect(() => {
    if (!conversation || opened.current) return;
    opened.current = true;
    trackConversation('accountant_thread_opened', { side: source.side, place: source.place });
  }, [conversation, source]);

  // Seen once per opening, when the conversation first shows; the dot and the bold row clear with it.
  const seen = useRef(false);
  useEffect(() => {
    if (!conversation || seen.current) return;
    seen.current = true;
    const mark = source.side === 'client' ? conversationsApi.seen(conversation.id) : conversationsApi.seenAsAccountant(source.profileId, conversation.id);
    void mark.then(() => Promise.all([queryClient.invalidateQueries({ queryKey: ME_KEY }), queryClient.invalidateQueries({ queryKey: CONVERSATIONS_KEY }), queryClient.invalidateQueries({ queryKey: INBOX_KEY })])).catch(() => undefined);
  }, [conversation, source, queryClient]);

  const key = source.side === 'client' ? conversationKey(source.id) : accountantConversationKey(source.profileId);
  const thread: ThreadRef | null = !conversation ? null : source.side === 'client' ? { side: 'client', threadId: conversation.id } : { side: 'accountant', profileId: source.profileId, threadId: conversation.id };
  const [blockedNow, setBlockedNow] = useState(false);
  const describe = useSendErrorText({ conversationKey: key, onBlocked: () => setBlockedNow(true) });
  const canWrite = !!conversation && composerOpen(source, conversation, blockedNow);
  const attach = useAttachFlow({
    thread,
    conversationKey: key,
    describe,
    canWrite,
    onSent: (messageId, deferredUntil) => {
      if (deferredUntil) quietByMessage.set(messageId, deferredUntil);
    },
  });

  if (missing) return null;
  return (
    <Drawer title={title} onClose={onClose} closeLabel={t('common.close')} footer={conversation && (attach.footer ?? <Footer source={source} conversation={conversation} blockedNow={blockedNow} describe={describe} attach={attach.attach} notice={attach.notice} />)}>
      <QueryView queries={[query]} data={conversation}>
        {(loaded) => (
          <>
            <div hidden={attach.step !== 'none'}>
              <Body conversation={loaded} side={source.side} thread={thread} />
            </div>
            {attach.body}
          </>
        )}
      </QueryView>
    </Drawer>
  );
}

/** Quiet-hours waits of this opening: message id → when push and email go. Shared with the composer through context-free state in the footer. */
const quietByMessage = new Map<string, string>();

function clockOf(iso: string, language: Parameters<typeof getLocale>[0]): string {
  return new Intl.DateTimeFormat(getLocale(language), { hour: '2-digit', minute: '2-digit', timeZone: DESK_ZONE, ...CLOCK_24H }).format(new Date(iso));
}

function Body({ conversation, side, thread }: { conversation: Conversation; side: 'client' | 'accountant'; thread: ThreadRef | null }) {
  const t = useT();
  const [first] = useState(() => new Set(conversation.messages.map((message) => message.id)));
  return (
    <div className="hp-support-thread" data-testid="conversation-thread">
      {side === 'client' && <ClientControls conversation={conversation} />}
      {conversation.state === 'ended' && <p className="hp-support-system" data-testid="conversation-ended">{t('hosted.conv.ended')}</p>}
      {conversation.messages.length === 0 && side === 'client' && <p className="hp-support-system">{t('hosted.msg.client.empty')}</p>}
      {conversation.messages.map((message) => (
        <Bubble key={message.id} message={message} fresh={!first.has(message.id)} thread={thread} />
      ))}
    </div>
  );
}

function Bubble({ message, fresh, thread }: { message: ConversationMessage; fresh: boolean; thread: ThreadRef | null }) {
  const t = useT();
  const { language } = useLanguage();
  const quiet = quietByMessage.get(message.id);
  const [now] = useState(() => Date.now());
  const waiting = message.mine && quiet && new Date(quiet).getTime() > now;
  const classes = ['hp-support-bubble', message.mine ? 'hp-support-bubble--you' : 'hp-support-bubble--team', fresh ? 'hp-support-bubble--new' : null].filter(Boolean).join(' ');
  return (
    <>
      <div className={classes} data-testid="conversation-bubble">
        <span className={message.mine ? 'hp-support-bubble-by sr-only' : 'hp-support-bubble-by'}>{message.mine ? t('hosted.support.thread.you') : (message.authorName ?? t('hosted.msg.client.title'))}</span>
        {message.body !== '' && <span dir="auto">{message.body}</span>}
        {message.file && thread && <MessageFile thread={thread} file={message.file} />}
        {message.broadcast && <span className="hp-support-bubble-by" data-testid="conversation-broadcast">{t('hosted.conv.broadcast')}</span>}
      </div>
      {waiting && quiet && (
        <p className="hp-support-replyby" data-testid="conversation-quiet">
          {t('hosted.conv.quiet', { time: clockOf(quiet, language) })}
        </p>
      )}
    </>
  );
}

function ClientControls({ conversation }: { conversation: Conversation }) {
  const t = useT();
  const toast = useToast();
  const [open, setOpen] = useState(false);
  const mutes = useMessageMutes();
  const setMute = useSetMessageMute();
  const block = useBlockAccountant();
  const accountantUserId = conversation.accountantUserId;
  if (!accountantUserId || conversation.state === 'ended') return null;
  const item = mutes.data?.items.find((entry) => entry.accountantUserId === accountantUserId);
  const pending = setMute.isPending && setMute.variables?.accountantUserId === accountantUserId;
  const muted = pending ? setMute.variables.muted : (item?.muted ?? false);
  const name = conversation.accountantName ?? '';
  const doBlock = (blocked: boolean) => block.mutate({ accountantUserId, blocked });
  return (
    <div className="hp-conv-controls">
      <button type="button" className="hp-conv-more press" aria-label={t('hosted.msg.client.more')} aria-expanded={open} onClick={() => setOpen((value) => !value)} data-testid="conversation-more">
        <OverflowIcon size={20} />
      </button>
      {open && (
        <RowGroup>
          {item && <RowSwitch label={t('hosted.msg.client.mute')} on={!muted} busy={pending} onToggle={() => setMute.mutate({ accountantUserId, muted: !muted })} />}
          {!conversation.youBlocked && (
            <RowButton
              tone="danger"
              label={t('hosted.conv.block')}
              onClick={() => {
                setOpen(false);
                doBlock(true);
                toast(t('hosted.conv.blockedToast', { name }), { tone: 'info', motion: 'undo', action: { label: t('hosted.conv.undo'), onAction: () => doBlock(false) } });
              }}
            />
          )}
        </RowGroup>
      )}
    </div>
  );
}

/** Whether the composer shows at all: not for an ended conversation, a blocked one or a client the accountant does not reach. */
function composerOpen(source: ConversationSource, conversation: Conversation, blockedNow: boolean): boolean {
  if (source.side === 'client') return conversation.state !== 'ended' && !(conversation.youBlocked && conversation.accountantUserId);
  return !(conversation.blocked || blockedNow);
}

function Footer({ source, conversation, blockedNow, describe, attach, notice }: { source: ConversationSource; conversation: Conversation; blockedNow: boolean; describe: (error: unknown) => string | null; attach: ReactNode; notice: string | null }) {
  const t = useT();
  const queryClient = useQueryClient();
  const block = useBlockAccountant();
  const key = source.side === 'client' ? conversationKey(source.id) : accountantConversationKey(source.profileId);

  if (source.side === 'client') {
    if (conversation.state === 'ended') return null;
    if (conversation.youBlocked && conversation.accountantUserId) {
      const accountantUserId = conversation.accountantUserId;
      return (
        <div className="hp-support-composer" data-testid="conversation-blocked">
          <p className="hp-support-replyby">{t('hosted.conv.blockedFooter', { name: conversation.accountantName ?? '' })}</p>
          <div className="drawer-footer-right">
            <button type="button" className="btn btn-secondary btn-md" onClick={() => block.mutate({ accountantUserId, blocked: false })}>
              {t('hosted.conv.unblock')}
            </button>
          </div>
        </div>
      );
    }
  } else if (conversation.blocked || blockedNow) {
    return (
      <p className="hp-support-replyby" data-testid="conversation-not-reaching">
        {t('hosted.conv.notReaching')}
      </p>
    );
  }

  return (
    <ReplyComposer
      label={t('hosted.support.thread.reply')}
      placeholder={t('hosted.conv.write')}
      attach={attach}
      notice={notice ? <p className="hp-banner hp-banner-error" role="alert" data-testid="attach-notice">{notice}</p> : null}
      send={async (body, idempotencyKey) => {
        const answer = source.side === 'client' ? await conversationsApi.write(source.id, body, idempotencyKey) : await conversationsApi.writeAsAccountant(source.profileId, conversation.id, body, idempotencyKey);
        trackConversation('accountant_thread_message_sent', { side: source.side, deferred: answer.deferredUntil !== null, has_file: false });
        if (answer.deferredUntil) quietByMessage.set(answer.message.id, answer.deferredUntil);
        queryClient.setQueryData<Conversation>(key, (old) => (old ? { ...old, messages: [...old.messages, answer.message], lastMessageAt: answer.message.createdAt } : old));
        void queryClient.invalidateQueries({ queryKey: CONVERSATIONS_KEY });
        void queryClient.invalidateQueries({ queryKey: INBOX_KEY });
      }}
      describe={describe}
    />
  );
}
