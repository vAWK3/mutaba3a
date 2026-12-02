import { helpCatalog, type HelpCatalog } from './catalog.ts';
import type { HelpReview } from './types.ts';
import reviews from './reviews.json';

export type { HelpCatalog, HelpTopic } from './catalog.ts';
export type { HelpBlock, HelpCluster, HelpHowTo, HelpLanguage, HelpPage, HelpPageType, HelpQuestion, HelpSource, HelpText } from './types.ts';

/**
 * MUT-692: the help centre as the website shows it. Every `pages/*.json` is bundled into the help chunk (an eager glob,
 * so the help pages need no request of their own) and passed through the same `helpCatalog` the Vite config and the
 * prerender use; drafts only in the QA build. Imported by the lazy help pages only, never by `main.tsx`.
 */
const files = import.meta.glob('./pages/*.json', { eager: true, import: 'default' });

/** MUT-678: the guides, eagerly, for the website's how-to pages. The portal's own glob over the same folder stays lazy. */
const guideFiles = import.meta.glob('../guides/*.json', { eager: true, import: 'default' });

/** MUT-1096: read by its static name; an env access by computed key makes Vite inline every VITE_* variable. */
export const HELP: HelpCatalog = helpCatalog({
  files: Object.entries(files).map(([path, json]) => ({ name: path.slice(path.lastIndexOf('/') + 1), json })),
  guides: Object.entries(guideFiles).map(([path, json]) => ({ name: path.slice(path.lastIndexOf('/') + 1), json })),
  reviews: reviews as HelpReview[],
  includeDrafts: import.meta.env.VITE_HELP_DRAFTS === '1',
});
