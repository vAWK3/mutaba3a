import { describe, expect, it } from 'vitest';
import { createEmailCodeClient, EmailCodeUnavailable } from '../email-code-client.js';

const fake = (status: number, body: unknown) => {
  const calls: Array<{ url: string; headers: Record<string, string>; body: unknown }> = [];
  const fetch = (async (url: URL, init: RequestInit) => {
    calls.push({ url: url.toString(), headers: init.headers as Record<string, string>, body: JSON.parse(String(init.body)) });
    return new Response(JSON.stringify(body), { status });
  }) as unknown as typeof globalThis.fetch;
  return { calls, client: createEmailCodeClient({ baseUrl: 'https://code.example', app: 'mtb3a', secret: 's', fetch }) };
};

describe('email-code client', () => {
  it('sends with the service key and answers when it expires', async () => {
    const f = fake(201, { expiresAt: '2026-12-20T10:10:00.000Z', resendAfterSeconds: 60 });
    expect(await f.client.send('uid', 'a@x.ps', 'ar')).toEqual({ sent: true, expiresAt: '2026-12-20T10:10:00.000Z', resendAfterSeconds: 60 });
    expect(f.calls[0]).toMatchObject({ url: 'https://code.example/v1/codes', headers: { 'x-service-key': 'mtb3a.s' }, body: { uid: 'uid', email: 'a@x.ps', locale: 'ar' } });
  });
  it('maps the cooldown and the hourly limit', async () => {
    expect(await fake(429, { error: { code: 'COOLDOWN', retryAfterSeconds: 40 } }).client.send('u', 'a@x.ps', 'en')).toEqual({ sent: false, reason: 'COOLDOWN', retryAfterSeconds: 40 });
    expect(await fake(429, { error: { code: 'RATE_LIMITED', retryAfterSeconds: 900 } }).client.send('u', 'a@x.ps', 'en')).toMatchObject({ reason: 'RATE_LIMITED' });
  });
  it('throws when the service is down', async () => {
    await expect(fake(502, {}).client.send('u', 'a@x.ps', 'en')).rejects.toBeInstanceOf(EmailCodeUnavailable);
    await expect(fake(500, {}).client.verify('u', '123456')).rejects.toBeInstanceOf(EmailCodeUnavailable);
  });
  it('0.13.0: a mail cap is a limit, not a cooldown; a foreign or unreachable address is said, not "try again"', async () => {
    expect(await fake(429, { error: { code: 'MAIL_CAP', retryAfterSeconds: 3600 } }).client.send('u', 'a@x.ps', 'en')).toEqual({ sent: false, reason: 'RATE_LIMITED', retryAfterSeconds: 3600 });
    expect(await fake(403, { error: { code: 'EMAIL_NOT_OWNED' } }).client.send('u', 'a@x.ps', 'en')).toEqual({ sent: false, reason: 'EMAIL_NOT_OWNED' });
    expect(await fake(409, { error: { code: 'ADDRESS_UNREACHABLE' } }).client.send('u', 'a@x.ps', 'en')).toEqual({ sent: false, reason: 'ADDRESS_UNREACHABLE' });
    expect(await fake(429, { error: { code: 'RATE_LIMITED', retryAfterSeconds: 30 } }).client.verify('u', '123456')).toEqual({ result: 'RATE_LIMITED', retryAfterSeconds: 30 });
  });
  it('a network failure is the service being down (503), never an unhandled error', async () => {
    const client = createEmailCodeClient({ baseUrl: 'https://code.example', app: 'mtb3a', secret: 's', fetch: (async () => { throw new TypeError('fetch failed'); }) as unknown as typeof globalThis.fetch });
    await expect(client.send('u', 'a@x.ps', 'en')).rejects.toBeInstanceOf(EmailCodeUnavailable);
  });
  it('maps every verdict', async () => {
    expect(await fake(200, { ok: true }).client.verify('u', '123456')).toEqual({ result: 'OK' });
    expect(await fake(400, { error: { code: 'CODE_WRONG', attemptsLeft: 3 } }).client.verify('u', '1')).toEqual({ result: 'WRONG', attemptsLeft: 3 });
    expect(await fake(400, { error: { code: 'CODE_NOT_FOUND' } }).client.verify('u', '1')).toEqual({ result: 'NONE' });
    expect(await fake(410, {}).client.verify('u', '1')).toEqual({ result: 'EXPIRED' });
    expect(await fake(423, {}).client.verify('u', '1')).toEqual({ result: 'LOCKED' });
  });
});
