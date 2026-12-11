import { useNavigate } from '@tanstack/react-router';
import { omitShellOverlay, type ProfileDrawerSearch } from '../data/filters';
import type { HelpFeature } from '../../content/guides/features';
import type { SupportCategory, SupportDoor } from './categories';

/**
 * MUT-1384 (alternative 2): Ask and the thread open over whatever page the person is on, by URL key, each its own
 * history entry, so Back closes the drawer (or returns to the guide it came from) and the page is as it was. Its own
 * hook, apart from the shell's drawer controller, so the error banners can open Ask without importing the shell.
 */

type Raw = Record<string, unknown>;

export interface AskOptions {
  door: SupportDoor;
  guideId?: string;
  errorRequestId?: string;
  category?: SupportCategory;
  /** MUT-1243: the page or drawer whose Help it was opened from (door `page`). */
  feature?: HelpFeature;
  /** MUT-1657: the question starts with this subject written (Owners' invites-off line). */
  subject?: 'owners';
}

export function useSupportDrawers() {
  const navigate = useNavigate();
  const go = (next: ProfileDrawerSearch, replace: boolean) =>
    void navigate({ to: '.', search: (prev: Raw) => ({ ...omitShellOverlay(prev), ...next }), replace } as never);
  return {
    openAsk: ({ door, guideId, errorRequestId, category, feature, subject }: AskOptions, replace = false) =>
      go({ ask: door, ...(subject ? { askSubject: subject } : {}), ...(feature ? { askFeature: feature } : {}), ...(guideId ? { askGuide: guideId } : {}), ...(errorRequestId ? { askError: errorRequestId } : {}), ...(category ? { askCategory: category } : {}) }, replace),
    openThread: (id: string) => go({ thread: id }, false),
    close: () => go({}, true),
  };
}
