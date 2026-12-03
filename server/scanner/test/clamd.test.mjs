import assert from 'node:assert/strict';
import net from 'node:net';
import { test } from 'node:test';
import { ClamdError, frames, instream, parseReply } from '../src/clamd.mjs';

const EICAR = 'X5O!P%@AP[4\\PZX54(P^)7CC)7}$EICAR-STANDARD-ANTIVIRUS-TEST-FILE!$H+H*';

test('INSTREAM framing: command, length-prefixed chunks, zero terminator', () => {
  const out = Buffer.concat([...frames([Buffer.from('abc'), Buffer.from('de')])]);
  assert.equal(out.subarray(0, 10).toString(), 'zINSTREAM\0');
  assert.equal(out.readUInt32BE(10), 3);
  assert.equal(out.subarray(14, 17).toString(), 'abc');
  assert.equal(out.readUInt32BE(17), 2);
  assert.equal(out.subarray(21, 23).toString(), 'de');
  assert.equal(out.readUInt32BE(23), 0);
});

test('replies: OK is clean, FOUND is infected, everything else is an error', () => {
  assert.deepEqual(parseReply('stream: OK\0'), { verdict: 'CLEAN', signatures: [] });
  assert.deepEqual(parseReply('stream: Eicar-Test-Signature FOUND\0'), { verdict: 'INFECTED', signatures: ['Eicar-Test-Signature'] });
  assert.throws(() => parseReply('INSTREAM size limit exceeded. ERROR\0'), ClamdError);
  assert.throws(() => parseReply(''), ClamdError);
  assert.throws(() => parseReply('stream: something odd\0'), ClamdError);
});

/** A fake clamd: reads the INSTREAM frames, answers FOUND when the bytes carry EICAR. */
function fakeClamd(answer) {
  const server = net.createServer((socket) => {
    const parts = [];
    socket.on('data', (d) => {
      parts.push(d);
      const all = Buffer.concat(parts);
      if (all.length >= 14 && all.subarray(all.length - 4).equals(Buffer.alloc(4))) {
        const body = all.subarray(10).toString('latin1');
        socket.end(answer(body));
      }
    });
  });
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve({ server, port: server.address().port })));
}

test('instream sends the bytes and returns the verdict', async () => {
  const { server, port } = await fakeClamd((body) => (body.includes(EICAR) ? 'stream: Eicar-Test-Signature FOUND\0' : 'stream: OK\0'));
  try {
    assert.equal((await instream([Buffer.from('hello')], { port })).verdict, 'CLEAN');
    assert.equal((await instream([Buffer.from(EICAR)], { port })).verdict, 'INFECTED');
  } finally {
    server.close();
  }
});

test('a clamd that is down is an error, not a verdict', async () => {
  await assert.rejects(() => instream([Buffer.from('x')], { port: 1 }), ClamdError);
});

test('a limit-exceeded reply is an error', async () => {
  const { server, port } = await fakeClamd(() => 'INSTREAM size limit exceeded. ERROR\0');
  try {
    await assert.rejects(() => instream([Buffer.from('x')], { port }), ClamdError);
  } finally {
    server.close();
  }
});
