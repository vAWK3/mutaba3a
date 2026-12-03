import net from 'node:net';

/**
 * MUT-56 (D10): talks to clamd over its INSTREAM protocol. Anything other than a clean "OK" or a "FOUND" is an error, never
 * clean: a limit exceeded (AlertExceedsMax), an encrypted archive (AlertEncrypted) and a clamd that is down all fail closed.
 */
export class ClamdError extends Error {
  constructor(message) {
    super(message);
    this.name = 'ClamdError';
  }
}

/** `stream: OK`, `stream: Eicar-Test-Signature FOUND`, `INSTREAM size limit exceeded. ERROR`, ... → { verdict, signatures } or throws. */
export function parseReply(reply) {
  const text = reply.replace(/\0/g, '').trim();
  if (/ERROR$/.test(text)) throw new ClamdError(`clamd error: ${text.slice(0, 200)}`);
  if (/^stream: OK$/.test(text)) return { verdict: 'CLEAN', signatures: [] };
  const found = /^stream: (.+) FOUND$/.exec(text);
  if (found) return { verdict: 'INFECTED', signatures: [found[1]] };
  // "Heuristics.Limits.Exceeded FOUND" with AlertExceedsMax is a FOUND too: such a file is blocked, never served.
  throw new ClamdError(`clamd answered something unexpected: ${text.slice(0, 200)}`);
}

/** Frames bytes for INSTREAM: `zINSTREAM\0`, then <4-byte big-endian length><chunk> for each chunk, then a zero length. */
export function* frames(chunks) {
  yield Buffer.from('zINSTREAM\0');
  for (const chunk of chunks) {
    const buf = Buffer.from(chunk);
    if (buf.length === 0) continue;
    const length = Buffer.alloc(4);
    length.writeUInt32BE(buf.length);
    yield length;
    yield buf;
  }
  yield Buffer.alloc(4);
}

/** Streams an async iterable of byte chunks to clamd and answers its verdict. */
export async function instream(chunks, { host = '127.0.0.1', port = 3310, timeoutMs = 110_000 } = {}) {
  const socket = net.connect({ host, port });
  socket.setTimeout(timeoutMs);
  const reply = new Promise((resolve, reject) => {
    const parts = [];
    socket.on('data', (d) => parts.push(d));
    socket.on('end', () => resolve(Buffer.concat(parts).toString('utf8')));
    socket.on('close', () => resolve(Buffer.concat(parts).toString('utf8')));
    socket.on('timeout', () => reject(new ClamdError('clamd timed out')));
    socket.on('error', (err) => reject(new ClamdError(`clamd unreachable: ${err.code ?? err.message}`)));
  });
  reply.catch(() => undefined);
  try {
    await new Promise((resolve, reject) => socket.once('connect', resolve).once('error', (err) => reject(new ClamdError(`clamd unreachable: ${err.code ?? err.message}`))));
    const write = (buf) => (socket.write(buf) ? Promise.resolve() : new Promise((r) => socket.once('drain', r)));
    await write(Buffer.from('zINSTREAM\0'));
    for await (const chunk of chunks) {
      const buf = Buffer.from(chunk);
      if (buf.length === 0) continue;
      const length = Buffer.alloc(4);
      length.writeUInt32BE(buf.length);
      await write(length);
      await write(buf);
    }
    await write(Buffer.alloc(4));
    return parseReply(await reply);
  } finally {
    socket.destroy();
  }
}

/** clamd's PING → PONG: whether the engine is up and its signatures are loaded. */
export async function ping({ host = '127.0.0.1', port = 3310, timeoutMs = 3_000 } = {}) {
  return new Promise((resolve) => {
    const socket = net.connect({ host, port });
    socket.setTimeout(timeoutMs);
    let data = '';
    socket.on('connect', () => socket.write('zPING\0'));
    socket.on('data', (d) => (data += d.toString('utf8')));
    socket.on('close', () => resolve(data.replace(/\0/g, '').trim() === 'PONG'));
    socket.on('timeout', () => socket.destroy());
    socket.on('error', () => resolve(false));
  });
}
