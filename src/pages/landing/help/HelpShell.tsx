/* eslint-disable react-refresh/only-export-components */
import { Suspense, createContext, useContext, useEffect, type ReactNode } from 'react';
import { ErrorBoundary } from '../../../components/ui/ErrorBoundary';
import { BootSplash } from '../../../components/brand/BootSplash';
import { ThemeProvider } from '../../../lib/theme';
import type { HelpLanguage } from '../../../content/help/types.ts';
import { reportLandingCrash } from '../observability/landingErrorReporting';
import { directionOf } from '../seo/languages';
import { HELP_COPY, type HelpCopy } from './copy';

/**
 * MUT-692: a help page as `src/main.tsx` mounts it. The landing's `LanguageProvider` holds Arabic and English only
 * (the website's Hebrew lives under /he/help, MUT-682), so help takes its language from the URL alone and its words
 * from `copy.ts`: never stored, never switched in place (the switch is links). Theme, crash report and splash as
 * the landing's `LandingShell`.
 */

const HelpLanguageContext = createContext<HelpLanguage>('ar');

/** The site's language context for components that sit on a page outside the help shell (the home). */
export const HelpLanguageProvider = HelpLanguageContext.Provider;

export function useHelpLanguage(): HelpLanguage {
  return useContext(HelpLanguageContext);
}

export function useHelpCopy(): HelpCopy {
  return HELP_COPY[useHelpLanguage()];
}

/** `<html lang dir>` as the URL's language (the prerendered page already carries them; a client visit sets them). */
function DocumentLanguage({ language }: { language: HelpLanguage }) {
  useEffect(() => {
    document.documentElement.lang = language;
    document.documentElement.dir = directionOf(language);
  }, [language]);
  return null;
}

function HelpCrashScreen() {
  const copy = useHelpCopy();
  return (
    <div className="error-boundary-fallback landing-crash" role="alert">
      <div className="error-boundary-content">
        <h1>{copy.crashTitle}</h1>
        <div className="error-boundary-actions">
          <button type="button" onClick={() => window.location.reload()} className="btn btn-primary">
            {copy.crashReload}
          </button>
        </div>
      </div>
    </div>
  );
}

export function HelpShell({ language, children }: { language: HelpLanguage; children: ReactNode }) {
  return (
    <ThemeProvider>
      <HelpLanguageContext.Provider value={language}>
        <DocumentLanguage language={language} />
        <ErrorBoundary onError={(error, info) => reportLandingCrash(error, info.componentStack ?? undefined)} fallback={<HelpCrashScreen />}>
          <Suspense fallback={<BootSplash />}>{children}</Suspense>
        </ErrorBoundary>
      </HelpLanguageContext.Provider>
    </ThemeProvider>
  );
}
