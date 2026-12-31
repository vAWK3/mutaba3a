/**
 * release-qa Playwright support — scaffolded by `release-qa init`; owned by this project.
 *
 * Every spec imports `test` / `expect` from here instead of '@playwright/test':
 *   - `persona` option  → reuse the storageState saved by the app's auth.setup.ts
 *   - `step(title, fn)` → a test.step that also shows `title` as an on-screen caption,
 *                          so the recorded video explains itself; the report seeks to it
 *   - clicks are drawn as a red ripple in the video
 *   - tag each test with its feature id:  test('…', { tag: '@web.matters.create' }, …)
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { test as base, expect, type BrowserContext, type Page } from '@playwright/test';
import { interceptPosthog, type AnalyticsSpy } from './posthog';
import { interceptSentry, type CrashReportSpy } from './sentry';
import { answerLanding } from './landing';
import { releaseSwitches } from './releaseSwitches';
import { answerSignupDoor, type SignupDoor } from './signupDoor';
import { answerPartnerTermsStatus, type PartnerTermsStatusStub } from './partnerTermsStatus';
import { CURRENT_PARTNER_TERMS } from '../../server/src/partners/terms';

export interface Persona {
  email: string;
  password?: string;
  [key: string]: unknown;
}
/** One form-factor target (QA-STANDARD.md rule 3): its Playwright `use` and the flows it proves. */
export interface Target {
  name: string;
  use: { viewport: { width: number; height: number }; deviceScaleFactor: number; isMobile: boolean; hasTouch: boolean };
  /** Feature ids this target must prove in this run; null when only listing tests. */
  features: string[] | null;
}
interface AppContext {
  baseURL: string;
  personas: Record<string, Persona>;
  targets?: Target[];
  permissions?: string[];
  geolocation?: { latitude: number; longitude: number } | null;
}
interface QaContext {
  apps: Record<string, AppContext>;
  warmup: boolean;
  slowMo: number;
  artifactsDir: string;
  stateDir: string;
  /** When set, every test sends a distinct client address in this header (see qa.config.mjs). */
  clientIpHeader?: string | null;
}

async function loadContext(): Promise<QaContext> {
  if (process.env.QA_CONTEXT) return JSON.parse(process.env.QA_CONTEXT) as QaContext;
  // Running Playwright directly (IDE, `npx playwright test`): fall back to qa.config.mjs.
  // Playwright loads this file as ESM ("type": "module"), so no require/__dirname here.
  const qaDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
  const cfg = (await import('../qa.config.mjs')).default;
  const apps: Record<string, AppContext> = {};
  for (const [key, app] of Object.entries<any>(cfg.apps)) {
    apps[key] = { baseURL: app.attachURL ?? app.baseURL, personas: app.personas ?? {} };
  }
  return {
    apps,
    warmup: false,
    slowMo: 0,
    artifactsDir: path.join(qaDir, '.state', 'direct'),
    stateDir: path.join(qaDir, '.state'),
    clientIpHeader: cfg.playwright?.clientIpHeader ?? null,
  };
}

const ctx = await loadContext();

export const qa = {
  ...ctx,
  app(key: string): AppContext {
    const a = ctx.apps[key];
    if (!a) throw new Error(`release-qa: unknown app "${key}" (known: ${Object.keys(ctx.apps).join(', ')})`);
    return a;
  },
  baseURL(key: string): string {
    return qa.app(key).baseURL;
  },
  /** The app's form-factor targets ([] until qa.config.mjs declares formFactors). */
  targets(key: string): Target[] {
    return qa.app(key).targets ?? [];
  },
  /** Browser permissions granted up front (rule 1: no prompt unless a test is about it). */
  permissions(key: string): string[] {
    return qa.app(key).permissions ?? ['geolocation', 'notifications', 'camera', 'microphone', 'clipboard-read', 'clipboard-write'];
  },
  persona(app: string, name: string): Persona {
    const p = qa.app(app).personas[name];
    if (!p) throw new Error(`release-qa: app "${app}" has no persona "${name}" in qa.config.mjs`);
    return p;
  },
};

/**
 * The app a Playwright project belongs to: `web-setup` and the form-factor projects `web@desktop`,
 * `web@tablet-landscape` (QA-STANDARD.md rule 3) all share the app's one signed-in state.
 */
export function appOfProject(name: string): string {
  return name.replace(/-setup$/, '').replace(/@.*$/, '');
}

/** Where an app's auth.setup.ts saves, and specs load, a persona's signed-in session. */
export function authFile(app: string, persona: string): string {
  const dir = path.join(ctx.stateDir, 'auth');
  fs.mkdirSync(dir, { recursive: true });
  return path.join(dir, `${app}-${persona}.json`);
}

function sessionFile(app: string, persona: string): string {
  return authFile(app, persona).replace(/\.json$/, '.session.json');
}

/**
 * Save everything a signed-in browser holds: cookies + localStorage + IndexedDB (Playwright's
 * storageState) and sessionStorage, which storageState leaves out. Apps keep per-tab state there
 * (an "unlocked this session" flag, a wizard step) that a fresh test would otherwise lose.
 * Call it at the end of each persona's sign-in in <app>/auth.setup.ts.
 */
export async function saveSignedInState(page: Page, app: string, persona: string): Promise<void> {
  await page.context().storageState({ path: authFile(app, persona), indexedDB: true });
  const entries = await page.evaluate(() => Object.fromEntries(Object.entries(sessionStorage)));
  fs.writeFileSync(sessionFile(app, persona), JSON.stringify({ origin: new URL(page.url()).origin, entries }));
}

async function restoreSessionStorage(context: BrowserContext, app: string, persona: string) {
  const file = sessionFile(app, persona);
  if (!fs.existsSync(file)) return;
  const saved = JSON.parse(fs.readFileSync(file, 'utf8')) as { origin: string; entries: Record<string, string> };
  await context.addInitScript((s: { origin: string; entries: Record<string, string> }) => {
    if (location.origin !== s.origin) return;
    for (const [k, v] of Object.entries(s.entries)) {
      if (sessionStorage.getItem(k) === null) sessionStorage.setItem(k, v);
    }
  }, saved);
}

/** A short unique suffix so data created by one run never collides with another. */
export function uniq(prefix: string): string {
  return `${prefix} ${Date.now().toString(36).slice(-5)}${Math.random().toString(36).slice(2, 4)}`;
}

const OVERLAY = `(() => {
  if (window.__qaOverlay) return;
  window.__qaOverlay = true;
  const KEY = '__qa_caption';
  const ensure = () => {
    if (!document.body) return null;
    let el = document.getElementById('__qa_caption');
    if (!el) {
      el = document.createElement('div');
      el.id = '__qa_caption';
      el.setAttribute('aria-hidden', 'true');
      el.style.cssText = 'position:fixed;left:50%;bottom:16px;transform:translateX(-50%);z-index:2147483647;max-width:84vw;padding:7px 16px;border-radius:999px;background:rgba(17,17,16,.84);color:#fff;font:600 14px/1.35 -apple-system,BlinkMacSystemFont,system-ui,sans-serif;pointer-events:none;box-shadow:0 2px 12px rgba(0,0,0,.28);direction:ltr;unicode-bidi:isolate;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;transition:opacity .2s';
      document.body.appendChild(el);
    }
    return el;
  };
  window.__qaCaption = (text) => {
    try { sessionStorage.setItem(KEY, text || ''); } catch (e) {}
    const el = ensure();
    if (el) { el.textContent = text || ''; el.style.opacity = text ? '1' : '0'; }
  };
  const restore = () => { let t = ''; try { t = sessionStorage.getItem(KEY) || ''; } catch (e) {} if (t) window.__qaCaption(t); };
  document.addEventListener('DOMContentLoaded', restore);
  window.addEventListener('load', () => { restore(); setTimeout(restore, 800); });
  document.addEventListener('pointerdown', (e) => {
    const d = document.createElement('div');
    d.style.cssText = 'position:fixed;z-index:2147483647;pointer-events:none;width:30px;height:30px;border-radius:50%;border:3px solid #ff3b30;background:rgba(255,59,48,.22);transform:translate(-50%,-50%) scale(.6);transition:transform .5s ease-out,opacity .5s ease-out;left:' + e.clientX + 'px;top:' + e.clientY + 'px';
    document.documentElement.appendChild(d);
    requestAnimationFrame(() => { d.style.transform = 'translate(-50%,-50%) scale(1.7)'; d.style.opacity = '0'; });
    setTimeout(() => d.remove(), 650);
  }, true);
})();`;

async function setCaption(page: Page, text: string) {
  await page.evaluate((t) => (window as unknown as { __qaCaption?: (s: string) => void }).__qaCaption?.(t), text).catch(() => {});
}

export type Step = <T>(title: string, body: () => Promise<T>) => Promise<T>;

/** A private-range address unique to one test attempt, so IP-keyed rate limits see separate clients. */
function clientIpFor(testId: string, retry: number): string {
  let h = 2166136261;
  for (const ch of `${testId}:${retry}:${Date.now()}`) h = Math.imul(h ^ ch.charCodeAt(0), 16777619) >>> 0;
  return `10.${(h >>> 16) & 255}.${(h >>> 8) & 255}.${(h & 253) + 1}`;
}

/** The stubbed portal's flows run with the features production will have after the release (releaseSwitches.ts). */
const RELEASE_SWITCHES = releaseSwitches();

/** Runs in the page: adds the features to every answered `GET` and `PATCH /v1/me`. */
function turnOnSwitches(switches: string[]) {
  // Not in child frames: Sentry takes an untouched fetch from a hidden iframe, and a patched one there sends nothing
  if (window.top !== window) return;
  const send = window.fetch.bind(window);
  window.fetch = async (input, init) => {
    const response = await send(input, init);
    const url = new URL(input instanceof Request ? input.url : String(input), location.href);
    if (url.pathname !== '/v1/me' || !response.ok) return response;
    const body = await response.clone().json().catch(() => null);
    if (!Array.isArray(body?.user?.features)) return response;
    body.user.features = [...new Set([...body.user.features, ...switches])];
    return new Response(JSON.stringify(body), { status: response.status, headers: response.headers });
  };
}

export const test = base.extend<{ persona: string | null; releaseSwitches: boolean; step: Step; analytics: AnalyticsSpy; crashReports: CrashReportSpy; signupDoor: SignupDoor | null; partnerTermsStatus: PartnerTermsStatusStub | null; landing: void; paymentsSetting: void }>({
  // ADR-811: a live API's payments switch, read before each flow, so a server started or restarted with the other
  // QA_PAYMENTS_OPEN fails the flow instead of recording the other product. Closed by default; portal-live always runs open.
  paymentsSetting: [
    async ({}, use, testInfo) => { // eslint-disable-line no-empty-pattern -- Playwright reads fixtures from this pattern
      const app = /specs[\\/](portal-selfservice|portal-live)[\\/]/.exec(testInfo.file)?.[1];
      if (app) {
        const { plans } = (await (await fetch(`${qa.app(app).baseURL}/v1/plans`)).json()) as { plans: Array<{ plan: string; onSale: boolean }> };
        const want = app === 'portal-live' || process.env.QA_PAYMENTS_OPEN === 'true';
        expect(plans.some((p) => p.plan !== 'starter' && p.onSale), `${app}: the server's payments are open`).toBe(want);
      }
      await use();
    },
    { auto: true },
  ],
  persona: [null, { option: true }],

  // false: the flow runs what a switch turned off still serves, with only the features its stub names
  releaseSwitches: [true, { option: true }],

  // Every spec: PostHog is answered locally, so no QA run ever sends to it (ADR-090, MUT-154)
  analytics: [
    async ({ context }, use) => {
      await use(await interceptPosthog(context));
    },
    { auto: true },
  ],

  // Every spec: Sentry is answered locally, so no QA run ever sends a crash report (MUT-149)
  crashReports: [
    async ({ context }, use) => {
      await use(await interceptSentry(context));
    },
    { auto: true },
  ],

  // Web app specs: the landing's signup door (MUT-369) is answered locally, closed unless a spec opens it, so no QA
  // run asks production's API. Other apps talk to their own server and are left alone.
  signupDoor: [
    async ({ context }, use, testInfo) => {
      if (appOfProject(testInfo.project.name) !== 'web') return use(null);
      await use(await answerSignupDoor(context, qa.baseURL('web')));
    },
    { auto: true },
  ],

  // MUT-1065: /partner-terms' status (GET /v1/partner-terms) is answered locally too, DRAFT unless a spec says FINAL.
  partnerTermsStatus: [
    async ({ context }, use, testInfo) => {
      if (appOfProject(testInfo.project.name) !== 'web') return use(null);
      await use(await answerPartnerTermsStatus(context, qa.baseURL('web'), CURRENT_PARTNER_TERMS.version));
    },
    { auto: true },
  ],

  // Portal specs: the website a sign-out goes to is a stand-in page, so no QA run opens the live one (MUT-2548).
  landing: [
    async ({ context }, use, testInfo) => {
      if (appOfProject(testInfo.project.name).startsWith('portal')) await answerLanding(context);
      await use();
    },
    { auto: true },
  ],

  storageState: async ({ persona, storageState }, use, testInfo) => {
    const app = appOfProject(testInfo.project.name);
    await use(persona ? authFile(app, persona) : storageState);
  },

  extraHTTPHeaders: async ({ extraHTTPHeaders }, use, testInfo) => {
    if (!ctx.clientIpHeader) return use(extraHTTPHeaders);
    await use({ ...extraHTTPHeaders, [ctx.clientIpHeader]: clientIpFor(testInfo.testId, testInfo.retry) });
  },

  context: async ({ context, persona, releaseSwitches: switched }, use, testInfo) => {
    await context.addInitScript(OVERLAY);
    if (switched && RELEASE_SWITCHES.length && appOfProject(testInfo.project.name) === 'portal') await context.addInitScript(turnOnSwitches, RELEASE_SWITCHES);
    if (persona) await restoreSessionStorage(context, appOfProject(testInfo.project.name), persona);
    await use(context);
  },

  page: async ({ page }, use, testInfo) => {
    // QA_PAGE_ERRORS=1: print what the page threw, for finding why a flow met "This page stopped working".
    if (process.env.QA_PAGE_ERRORS) {
      page.on('pageerror', (error) => console.log(`[page error] ${testInfo.title}: ${error.stack ?? error.message}`));
      page.on('console', (message) => message.type() === 'error' && console.log(`[page console] ${testInfo.title}: ${message.text().slice(0, 1200)}`));
    }
    testInfo.annotations.push({ type: 'qa-video-start', description: String(Date.now()) });
    let current = '';
    page.on('load', () => {
      if (current) void setCaption(page, current);
    });
    (page as unknown as { __qaSetCurrent: (t: string) => void }).__qaSetCurrent = (t) => {
      current = t;
    };
    // MUT-628: the portal's save confirmation holds a new expense or income for 6 s. Specs that are about something else
    // just Confirm it the moment it blocks them; the save-moment and save-feedback specs drive it themselves.
    if (!testInfo.tags.some((tag) => /^@portal\.\w+\.save-(moment|feedback)/.test(tag))) {
      await page.addLocatorHandler(page.getByTestId('save-moment-confirm'), (confirm) => confirm.click());
    }
    // MUT-1419: a new expense opens on the ways to log (Type it, Scan, Send by email). Specs that are about the form just
    // choose Type it the moment it blocks them; only the ways spec (@portal.expenses.empty-ways) drives the step itself.
    if (!testInfo.tags.some((tag) => /^@portal\.\w+\.empty-ways/.test(tag))) {
      await page.addLocatorHandler(page.getByRole('dialog').getByTestId('way-type'), (type) => type.click());
    }
    await use(page);
  },

  step: async ({ page }, use) => {
    await use((title, body) =>
      base.step(title, async () => {
        (page as unknown as { __qaSetCurrent: (t: string) => void }).__qaSetCurrent(title);
        await setCaption(page, title);
        return body();
      }),
    );
  },
});

export { expect };
