/**
 * PostHog Cloud EU, project "Mutaba3a" (ADR-090). Fixed rather than
 * configurable: the portal's and the website's Content-Security-Policy name this host, and the
 * data must stay in the EU. Its own module so the build config (no DOM) can read it.
 */
export const POSTHOG_HOST = 'https://eu.i.posthog.com';
