import type { ReactNode } from 'react';
import { LanguageControl, Wordmark } from '../../components/Brand';

/**
 * The frame every signed-out page shares (sign-in, /setup, /signup, /recover, the under-review screen): the language
 * switch, the wordmark, one card. MUT-368 extracted it from the sign-in and setup pages, which each drew it.
 */
export function AuthLayout({ children }: { children: ReactNode }) {
  return (
    <div className="hp-signin">
      <header className="hp-signin-top">
        <LanguageControl source="first_run" />
      </header>
      <main className="hp-signin-body">
        <Wordmark />
        {children}
      </main>
    </div>
  );
}
