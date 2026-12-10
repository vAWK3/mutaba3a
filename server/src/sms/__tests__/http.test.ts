import { describe, expect, it } from 'vitest';
import { SmsSendError } from '../ports.js';
import { HttpSmsTransport } from '../transports/http.js';

const sms = { to: '+972501234567', text: 'hello', senderId: 'MTB3A' };
const transport = (answers: Array<Response | Error>, calls: Array<RequestInit> = []) =>
  new HttpSmsTransport({
    url: 'https://sms.example.test/send',
    apiKey: 'secret-key-1234',
    sleep: async () => undefined,
    fetch: (async (_url: string, init: RequestInit) => {
      calls.push(init);
      const next = answers.shift()!;
      if (next instanceof Error) throw next;
      return next;
    }) as unknown as typeof fetch,
  });

describe('HttpSmsTransport (MUT-1436)', () => {
  it('posts the text with the bearer key and returns the provider id', async () => {
    const calls: RequestInit[] = [];
    const out = await transport([new Response(JSON.stringify({ id: 'abc' }), { status: 200 })], calls).send(sms);
    expect(out).toEqual({ providerId: 'abc' });
    expect((calls[0]!.headers as Record<string, string>).authorization).toBe('Bearer secret-key-1234');
    expect(JSON.parse(calls[0]!.body as string)).toEqual({ to: '+972501234567', text: 'hello', sender: 'MTB3A' });
  });

  it('retries a 5xx or a network failure up to three attempts, then gives up as retryable', async () => {
    const ok = await transport([new Response('', { status: 503 }), new Error('reset'), new Response(JSON.stringify({ id: 7 }), { status: 200 })]).send(sms);
    expect(ok.providerId).toBe('7');
    const err = await transport([new Response('', { status: 500 }), new Response('', { status: 502 }), new Response('', { status: 503 })]).send(sms).catch((e) => e);
    expect(err).toBeInstanceOf(SmsSendError);
    expect(err.retryable).toBe(true);
  });

  it('does not retry a 4xx', async () => {
    const answers = [new Response('', { status: 400 }), new Response(JSON.stringify({ id: 'x' }), { status: 200 })];
    const err = await transport(answers).send(sms).catch((e) => e);
    expect(err.retryable).toBe(false);
    expect(answers).toHaveLength(1);
  });
});
