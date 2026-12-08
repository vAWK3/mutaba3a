import { describe, expect, it, vi } from 'vitest';
import { posthogReceiptAiEvents } from '../posthog-events.js';
import type { ReceiptAiReadEvent } from '../telemetry.js';

const KEY = 'phc_AbCdEfGhIjKlMnOpQrStUvWxYz0123456789';
const EVENT: ReceiptAiReadEvent = { outcome: 'done', reason: null, model: 'claude-haiku-5-5', filled_count: 2, recheck: null };

function sink(fetchImpl: typeof fetch) {
  return posthogReceiptAiEvents({ key: KEY, environment: 'production', fetchImpl, warn: () => undefined });
}

describe('posthogReceiptAiEvents (MUT-1018)', () => {
  it('posts receipt_ai_read to the EU capture endpoint with environment and no person', async () => {
    const fetchImpl = vi.fn(async () => new Response('{}', { status: 200 })) as unknown as typeof fetch;
    sink(fetchImpl).receiptAiRead(EVENT);
    await Promise.resolve();
    const [url, init] = (fetchImpl as unknown as ReturnType<typeof vi.fn>).mock.calls[0] as [string, RequestInit];
    expect(url).toBe('https://eu.i.posthog.com/capture/');
    const body = JSON.parse(String(init.body));
    expect(body.api_key).toBe(KEY);
    expect(body.event).toBe('receipt_ai_read');
    expect(body.properties).toMatchObject({ outcome: 'done', reason: null, model: 'claude-haiku-5-5', filled_count: 2, recheck: null, environment: 'production', $process_person_profile: false });
  });
  it('carries only the allowed properties, never extra receipt text', async () => {
    const fetchImpl = vi.fn(async () => new Response('{}')) as unknown as typeof fetch;
    sink(fetchImpl).receiptAiRead({ ...EVENT, vendor: 'Paz', text: 'שלום' } as ReceiptAiReadEvent);
    await Promise.resolve();
    const body = JSON.parse(String(((fetchImpl as unknown as ReturnType<typeof vi.fn>).mock.calls[0] as [string, RequestInit])[1].body));
    expect(Object.keys(body.properties).sort()).toEqual(['$process_person_profile', 'environment', 'filled_count', 'model', 'outcome', 'reason', 'recheck']);
    expect(JSON.stringify(body)).not.toContain('Paz');
  });
  it('a network failure or a bad status never throws', async () => {
    const warn = vi.fn();
    const failing = posthogReceiptAiEvents({ key: KEY, environment: 'production', fetchImpl: (async () => { throw new Error('down'); }) as unknown as typeof fetch, warn });
    expect(() => failing.receiptAiRead(EVENT)).not.toThrow();
    await new Promise((r) => setTimeout(r, 0));
    expect(warn).toHaveBeenCalled();
    const bad = posthogReceiptAiEvents({ key: KEY, environment: 'production', fetchImpl: (async () => new Response('', { status: 500 })) as unknown as typeof fetch, warn });
    expect(() => bad.receiptAiRead(EVENT)).not.toThrow();
  });
});
