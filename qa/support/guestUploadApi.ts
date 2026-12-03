import type { Page, Route } from '@playwright/test';
import { MODE_KEY, PORTAL_LANGUAGE_KEY } from './portal';

/**
 * MUT-998 (epic MUT-989, ADR-396): an in-memory API for an employee's upload link: POST /v1/upload-links/check, uploads
 * and uploads/complete, the way MUT-993's routes answer (one 404 for a link that is unknown, expired or revoked), and
 * a stub storage host for the signed PUT. Nobody is signed in: everything else answers 401. Items are fixtures.
 */

export const TOKEN = 'u'.repeat(43);
export const STORAGE = 'https://files.qa.test';

export interface GuestItem {
  key: string;
  required: boolean;
  name: string;
  status: 'PENDING' | 'DONE';
}

export const GUEST_ITEMS: GuestItem[] = [
  { key: 'il.id_card', required: true, name: 'ID card with appendix', status: 'PENDING' },
  { key: 'il.form101', required: true, name: 'Form 101', status: 'PENDING' },
  { key: 'il.bank_letter', required: true, name: 'Bank account letter', status: 'DONE' },
  { key: 'il.pension_form', required: false, name: 'Pension fund joining form', status: 'PENDING' },
];

export interface Logged {
  method: string;
  path: string;
  body: Record<string, unknown> | null;
}

const json = (body: unknown, status = 200) => ({ status, contentType: 'application/json', body: JSON.stringify(body) });
const error = (status: number, code: string, details: unknown = null) => json({ error: { code, message: code, details, requestId: 'qa' } }, status);

export class GuestUploadApi {
  readonly log: Logged[] = [];
  readonly puts: string[] = [];
  items: GuestItem[];
  /** The link no longer works (expired, revoked or unknown): every route answers the one 404. */
  dead = false;

  constructor(options: { items?: GuestItem[]; dead?: boolean } = {}) {
    this.items = (options.items ?? GUEST_ITEMS).map((i) => ({ ...i }));
    this.dead = options.dead ?? false;
  }

  calls(path: string): Logged[] {
    return this.log.filter((call) => call.path === path);
  }

  async open(page: Page, path = `/u#${TOKEN}`, language: 'en' | 'ar' | 'he' = 'ar') {
    await page.context().route(`${STORAGE}/**`, (route) => {
      this.puts.push(route.request().url());
      return route.fulfill({ status: 200, headers: { 'Access-Control-Allow-Origin': '*' }, body: '' });
    });
    await page.route('**/v1/**', (route) => this.handle(route));
    await page.addInitScript(([key, value]) => localStorage.setItem(key, value), [PORTAL_LANGUAGE_KEY, language] as const);
    await page.addInitScript(([key, value]) => localStorage.getItem(key) === null && localStorage.setItem(key, value), [MODE_KEY, 'remote'] as const);
    await page.goto(path);
  }

  private async handle(route: Route) {
    const request = route.request();
    const path = new URL(request.url()).pathname;
    let body: Record<string, unknown> | null = null;
    try {
      body = request.postDataJSON() as Record<string, unknown> | null;
    } catch {
      body = null;
    }
    this.log.push({ method: request.method(), path, body });
    if (!path.startsWith('/v1/upload-links/')) return route.fulfill(error(401, 'UNAUTHENTICATED'));
    if (this.dead || body?.token !== TOKEN) return route.fulfill(error(404, 'LINK_NOT_USABLE'));
    if (path === '/v1/upload-links/check') {
      return route.fulfill(json({ firstName: 'Samer', locale: 'ar', items: this.items.map((i) => ({ key: i.key, group: 'START', required: i.required, names: { ar: i.name, en: i.name, he: i.name }, status: i.status })) }));
    }
    const item = this.items.find((i) => i.key === body?.itemKey);
    if (!item) return route.fulfill(error(404, 'LINK_NOT_USABLE'));
    if (path === '/v1/upload-links/uploads') {
      return route.fulfill(json({ fileId: `f0000000-0000-4000-8000-${String(this.log.length).padStart(12, '0')}`, upload: { url: `${STORAGE}/put/${item.key}`, method: 'PUT', headers: { 'Content-Type': String(body?.mimeType) }, expiresAt: new Date(Date.now() + 600_000).toISOString() } }, 201));
    }
    if (path === '/v1/upload-links/uploads/complete') {
      item.status = 'DONE';
      return route.fulfill(json({ key: item.key, status: 'DONE' }));
    }
    return route.fulfill(error(404, 'NOT_FOUND'));
  }
}
