// MUT-1073: the inbound mail Worker, dependency-free: `node --test server/infrastructure/frontdoor/worker/inbound-mail.test.mjs`.
// The expected signature is computed here with node:crypto, the way the API (server/src/email/inbound/envelope.ts) does,
// so a drift between the Worker's signed string and the API's fails this test.
import assert from 'node:assert/strict';
import { createHash, createHmac } from 'node:crypto';
import { describe, it } from 'node:test';
import { acceptsRecipient, handleEmail, HEADERS, MAX_BYTES, NO_SUCH_ADDRESS, signedHeaders } from './inbound-mail.js';

const SECRET = 'inbound-hmac-secret-for-worker-tests';
const NOW = 1_764_633_600_000;

function message(over = {}) {
  const rejected = [];
  return {
    from: 'alice@gmail.com',
    to: 'receipts@mtb3a.cloud',
    rawSize: 1234,
    raw: 'raw-stream',
    headers: new Headers({ 'message-id': '<m1@mail.gmail.com>' }),
    setReject: (reason) => rejected.push(reason),
    rejected,
    ...over,
  };
}

function apiSignature(env) {
  return createHmac('sha256', SECRET).update([env.ts, env.from, env.to, env.size, env.messageIdHash].join('\n')).digest('base64url');
}

describe('signedHeaders', () => {
  it('signs exactly what the API checks', async () => {
    const h = await signedHeaders(message(), SECRET, NOW);
    const env = { ts: String(NOW), from: 'alice@gmail.com', to: 'receipts@mtb3a.cloud', size: '1234', messageIdHash: createHash('sha256').update('<m1@mail.gmail.com>').digest('hex') };
    assert.equal(h[HEADERS.messageIdHash], env.messageIdHash);
    assert.equal(h[HEADERS.signature], apiSignature(env));
    assert.equal(h[HEADERS.from], 'alice@gmail.com');
    assert.equal(h['content-type'], 'message/rfc822');
  });

  it('carries Gmail\'s +caf_ envelope as it came (the forwarder identity lives there)', async () => {
    const h = await signedHeaders(message({ from: 'alice+caf_=receipts=mtb3a.cloud@gmail.com' }), SECRET, NOW);
    assert.equal(h[HEADERS.from], 'alice+caf_=receipts=mtb3a.cloud@gmail.com');
  });

  it('hashes an empty Message-ID when there is none', async () => {
    const h = await signedHeaders(message({ headers: new Headers() }), SECRET, NOW);
    assert.equal(h[HEADERS.messageIdHash], createHash('sha256').update('').digest('hex'));
  });
});

describe('handleEmail', () => {
  const env = { API_URL: 'https://api.example.test/', INBOUND_HMAC_SECRET: SECRET };

  it('posts the raw stream to /v1/email/inbound and accepts on 2xx', async () => {
    const calls = [];
    const fetchImpl = async (url, init) => {
      calls.push({ url, init });
      return new Response('{"accepted":true}', { status: 202 });
    };
    assert.equal(await handleEmail(message(), env, fetchImpl, NOW), 'accepted');
    assert.equal(calls[0].url, 'https://api.example.test/v1/email/inbound');
    assert.equal(calls[0].init.method, 'POST');
    assert.equal(calls[0].init.body, 'raw-stream');
  });

  it('refuses over 25 MiB at SMTP and never calls the API', async () => {
    const m = message({ rawSize: MAX_BYTES + 1 });
    let called = false;
    assert.equal(await handleEmail(m, env, async () => ((called = true), new Response(null, { status: 202 })), NOW), 'rejected');
    assert.equal(called, false);
    assert.deepEqual(m.rejected, ['552 5.3.4 Message too big']);
  });

  it('drops on 4xx (no bounce to a forged sender) and throws on 5xx (the sender retries)', async () => {
    assert.equal(await handleEmail(message(), env, async () => new Response(null, { status: 401 }), NOW), 'dropped');
    await assert.rejects(handleEmail(message(), env, async () => new Response(null, { status: 503 }), NOW), /api 503/);
  });

  it('MUT-1242: the support desk\'s addresses are sent on: support@ and reply+<32 hex>@', () => {
    assert.equal(acceptsRecipient('support@mtb3a.cloud'), true);
    assert.equal(acceptsRecipient('Reply+0123456789abcdef0123456789abcdef@mtb3a.cloud'), true);
    for (const to of ['reply+0123456789abcdef@mtb3a.cloud', 'reply+0123456789abcdef0123456789abcdeg@mtb3a.cloud', 'reply@mtb3a.cloud', 'support@mtb3a.com', 'support2@mtb3a.cloud']) assert.equal(acceptsRecipient(to), false, to);
  });

  it('MUT-1297: sends on only receipts@ and copies addresses; anything else is refused at SMTP without calling the API', async () => {
    assert.equal(acceptsRecipient('receipts@mtb3a.cloud'), true);
    assert.equal(acceptsRecipient('Inv-7k2m9q4xwd3p@MTB3A.cloud'), true);
    for (const to of ['nobody@mtb3a.cloud', 'inv-7k2m9q4xwd3@mtb3a.cloud', 'inv-7k2m9q4xwd3o@mtb3a.cloud', 'inv-7k2m9q4xwd3p@mtb3a.com', 'receipts@mtb3a.cloud.evil', '']) {
      const m = message({ to });
      let called = false;
      assert.equal(await handleEmail(m, env, async () => ((called = true), new Response(null, { status: 202 })), NOW), 'rejected', to);
      assert.equal(called, false, to);
      assert.deepEqual(m.rejected, [NO_SUCH_ADDRESS], to);
    }
    const copy = message({ to: 'inv-7k2m9q4xwd3p@mtb3a.cloud' });
    assert.equal(await handleEmail(copy, env, async () => new Response(null, { status: 202 }), NOW), 'accepted');
  });

  it('MUT-1297: the API\'s 410 (a copies address that takes no mail) is refused at SMTP', async () => {
    const m = message({ to: 'inv-7k2m9q4xwd3p@mtb3a.cloud' });
    assert.equal(await handleEmail(m, env, async () => new Response(null, { status: 410 }), NOW), 'rejected');
    assert.deepEqual(m.rejected, [NO_SUCH_ADDRESS]);
  });

  it('throws when it is not configured (a temporary failure, never a silent drop)', async () => {
    await assert.rejects(handleEmail(message(), {}, async () => new Response(null, { status: 202 }), NOW), /not configured/);
  });
});
