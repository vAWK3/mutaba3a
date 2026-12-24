import { readFileSync } from 'node:fs';
import type { BrowserContext } from '@playwright/test';

/**
 * MUT-2548: a sign-out leaves the portal for the website. Every portal spec's browser gets a stand-in page at the
 * website's address, so no QA run ever opens the live one and a spec can check where the sign-out led.
 */

// Read, not imported: Playwright's loader refuses a JSON import (config/hosts.ts has one), and one refused file stops every portal spec.
export const LANDING_ORIGIN = `https://${JSON.parse(readFileSync(new URL('../../config/hosts.json', import.meta.url), 'utf8')).production.domain}`;

/** The website's home per language, where a sign-out ends (src/hosted/session/landingUrl.ts). */
export const LANDING_HOME = { ar: `${LANDING_ORIGIN}/`, en: `${LANDING_ORIGIN}/en/`, he: `${LANDING_ORIGIN}/he/` } as const;

export async function answerLanding(context: BrowserContext): Promise<void> {
  await context.route(`${LANDING_ORIGIN}/**`, (route) => route.fulfill({ status: 200, contentType: 'text/html', body: '<!doctype html><title>MTB3A website</title><h1>The website</h1>' }));
}
