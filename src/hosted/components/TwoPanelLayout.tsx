import type { ReactNode } from 'react';
import { LanguageControl, Wordmark } from './Brand';
import { Scene, type SceneName } from './Scene';

/**
 * MUT-562 (layout B): the public pages a stranger opens (a share link, an accountant invite). A lavender context panel
 * says what this is; the action panel holds the one thing to do. Side by side on a desktop, stacked on a phone
 * (context first). No shell: nobody need be signed in.
 * The context panel opens on the `shared-books` scene (MUT-558, MUT-561's renderer).
 */
/** `scene`: the context panel's art (MUT-1099: `owner-invite` on the co-owner invitation); `shared-books` by default. */
export function TwoPanelLayout({ context, children, wide = false, scene = 'shared-books' }: { context: ReactNode; children: ReactNode; wide?: boolean; scene?: SceneName }) {
  return (
    <div className={`hp-two-panel${wide ? ' hp-two-panel-wide' : ''}`}>
      <header className="hp-two-panel-top">
        <Wordmark markSize={32} />
        <LanguageControl source="first_run" />
      </header>
      <div className="hp-two-panel-body">
        <aside className="hp-two-panel-context">
          <Scene name={scene} size={120} className="hp-two-panel-scene" />
          {context}
        </aside>
        <main className="hp-two-panel-action">{children}</main>
      </div>
    </div>
  );
}
