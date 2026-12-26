import { useNavigate } from '@tanstack/react-router';
import { clearOverlay, type ProfileDrawerSearch } from '../data/filters';
import type { ConversationSource } from './ConversationDrawer';

type Raw = Record<string, unknown>;

/**
 * MUT-1712: the conversation drawers by their URL keys, like `useSupportDrawers` (each its own history entry, so Back
 * closes the drawer and the page is as it was). `thread` is the client's conversation by id, `talk` the accountant's
 * conversation with one client, `talks` the client's list on one profile. The place the person came from rides along in
 * the history state only for the opened event (`place`); the URL stays plain.
 */
export function useConversationDrawers() {
  const navigate = useNavigate();
  const go = (next: ProfileDrawerSearch, replace: boolean, drop: readonly string[] = []) =>
    void navigate({
      to: '.',
      search: (prev: Raw) => {
        const rest = { ...clearOverlay(prev) } as Raw;
        for (const key of drop) delete rest[key];
        return { ...rest, ...next };
      },
      replace,
      // The page under the drawer stays where it was
      resetScroll: false,
    } as never);
  return {
    openThread: (id: string, place: ConversationPlace = 'list') => {
      lastPlace.set(id, place);
      go({ thread: id }, false);
    },
    openList: (profileId: string) => go({ talks: profileId }, false),
    /** The accountant's conversation; from a client's drawer it replaces that drawer. */
    openTalk: (profileId: string, place: 'inbox' | 'client_books' = 'inbox') => {
      lastPlace.set(profileId, place);
      go({ talk: profileId }, false, place === 'client_books' ? ['client'] : []);
    },
    /** MUT-1564: a question about a record, by its thread: it goes on to the record (inquiries/InquiryDrawer). */
    openInquiry: (profileId: string, threadId: string, side: 'client' | 'accountant') => void navigate({ to: side === 'client' ? `/p/${profileId}` : `/client-books/${profileId}`, search: { inquiry: threadId } } as never),
    close: () => go({}, true),
  };
}

export type ConversationPlace = 'list' | 'push' | 'email' | 'link' | 'inbox' | 'client_books' | 'topbar';
const lastPlace = new Map<string, ConversationPlace>();
/** MUT-1818: a conversation opened from inside the portal (a row, a client's drawer) set its place; one that arrived on an address did not. */
export const openedInPortal = (key: string): boolean => lastPlace.has(key);
/** Where this conversation was opened from (default `link`: it came from an address, a push or an email). */
export function placeOf(key: string): ConversationPlace {
  return lastPlace.get(key) ?? 'link';
}

export type { ConversationSource };
