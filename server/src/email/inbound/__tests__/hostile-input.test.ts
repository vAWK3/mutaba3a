import { describe, expect, it } from 'vitest';
import { enclosedMessages, htmlToText, leafParts, MAX_HEADER_BYTES, MAX_HEADER_FIELDS, MAX_MIME_DEPTH, MAX_MIME_PARTS, parseMime, splitMessage } from '../mime.js';

/**
 * MUT-1139 (htmlToText was quadratic: 280 KB took 8.7 s) and MUT-1140 (header caps, a fuzz of the hand-written MIME
 * reader). Any verified sender's forward reaches both, so every input here is hostile and every bound is generous
 * (a linear pass over a few MB takes well under a second; the old code needs minutes).
 */

const timed = <T>(fn: () => T): { out: T; ms: number } => {
  const t = performance.now();
  const out = fn();
  return { out, ms: performance.now() - t };
};

describe('MUT-1139 htmlToText: same output, linear time', () => {
  it('keeps its output on ordinary mail', () => {
    const html = '<html><head><title>x</title><style>p{}</style></head><body><p>Total&nbsp;&lt;5&gt; &amp; &quot;q&quot; &#39;s&#39; &#65;</p><div>a<br/>b<br>c</div><script>1<2</script>  \n\n\n\n<li>one   \n<h2>two</h2></body></html>';
    expect(htmlToText(html)).toBe('Total <5> & "q" \'s\' A\na\nb\nc\n\none\ntwo');
  });

  it('treats an unclosed script, a bare "<" and "<>" as the old code did', () => {
    expect(htmlToText('a <script>b')).toBe('a b');
    expect(htmlToText('1 < 2 and 3 > 2')).toBe('1  2');
    expect(htmlToText('x <> y')).toBe('x <> y');
    expect(htmlToText('<header>H</header>')).toBe('H');
    expect(htmlToText('&#99999999999; &#128512;')).toBe('&#99999999999; \u{1F600}');
  });

  const hostile: Array<[string, string]> = [
    ['unclosed <script> repeated', '<script '.repeat(300_000)],
    ['unclosed <style> and <head>', '<style><head>'.repeat(200_000)],
    ['"<" with no ">"', '<a '.repeat(500_000)],
    ['"<" runs closed once at the end', '<'.repeat(1_000_000) + '>'],
    ['blanks before a newline', ' '.repeat(2_000_000) + 'x\n' + '\t'.repeat(1_000_000) + '\n'],
    ['newlines', '\n'.repeat(3_000_000)],
    ['entities', '&#99999999999;&amp;&lt;'.repeat(150_000)],
    ['many tiny tags', '<b>'.repeat(800_000)],
  ];
  for (const [name, html] of hostile) {
    it(`${name} (${(html.length / 1e6).toFixed(1)} MB) stays under a second`, () => {
      const { ms } = timed(() => htmlToText(html));
      expect(ms).toBeLessThan(1000);
    });
  }
});

describe('MUT-1140 header caps', () => {
  const hdr = (n: number) => Array.from({ length: n }, (_, i) => `X-${i}: v\r\n`).join('');

  it('reads a block at the field cap and refuses one field over, returning no headers at all', () => {
    expect(splitMessage(`${hdr(MAX_HEADER_FIELDS)}\r\nbody`).headers).toHaveLength(MAX_HEADER_FIELDS);
    const over = splitMessage(`${hdr(MAX_HEADER_FIELDS + 1)}\r\nbody`);
    expect(over).toMatchObject({ headers: [], body: '', refused: 'HEADERS_TOO_MANY' });
  });

  it('refuses a block over the byte cap, folded lines included, and one with no blank line at all', () => {
    const fold = `Subject: a\r\n${' b\r\n'.repeat(MAX_HEADER_BYTES / 4 + 1)}\r\nbody`;
    expect(splitMessage(fold).refused).toBe('HEADERS_TOO_LARGE');
    expect(splitMessage(`X: ${'a'.repeat(MAX_HEADER_BYTES + 10)}`).refused).toBe('HEADERS_TOO_LARGE');
    expect(splitMessage('Subject: ok\r\n\r\nbody').refused).toBeUndefined();
  });

  it('folded continuation lines count as one field', () => {
    expect(splitMessage(`Received: a\r\n${' b\r\n'.repeat(5_000)}\r\nbody`).headers).toHaveLength(1);
  });
});

describe('MUT-1140 the MIME reader on hostile mail', () => {
  const part = (ct: string, body: string) => `Content-Type: ${ct}\r\n\r\n${body}`;

  function nest(levels: number): string {
    let inner = part('text/plain', 'deep');
    for (let i = levels; i >= 1; i--) inner = part(`multipart/mixed; boundary="b${i}"`, `--b${i}\r\n${inner}\r\n--b${i}--`);
    return inner;
  }

  const walk = (raw: string) => {
    const msg = splitMessage(raw);
    const root = parseMime(msg);
    return { msg, root, leaves: leafParts(root), enclosed: enclosedMessages(root) };
  };
  const count = (p: { children: unknown[] }): number => 1 + (p.children as Array<{ children: unknown[] }>).reduce((a, c) => a + count(c), 0);

  it('deep nesting stops at the depth bound without throwing', () => {
    const { root } = walk(nest(5_000));
    const depth = (p: { children: Array<{ children: unknown[] }> }): number => 1 + Math.max(0, ...p.children.map((c) => depth(c as never)));
    expect(depth(root)).toBeLessThanOrEqual(MAX_MIME_DEPTH + 2);
  });

  it('a missing closing boundary still yields the parts read so far', () => {
    const { root } = walk(`Content-Type: multipart/mixed; boundary="x"\r\n\r\n--x\r\n${part('text/plain', 'one')}\r\n--x\r\n${part('text/plain', 'two')}`);
    expect(root.children).toHaveLength(2);
  });

  it('thousands of parts stop at the part bound', () => {
    const chunk = `--x\r\n${part('text/plain', 'p')}\r\n`;
    const { root } = walk(`Content-Type: multipart/mixed; boundary="x"\r\n\r\n${chunk.repeat(50_000)}--x--`);
    expect(count(root)).toBeLessThanOrEqual(MAX_MIME_PARTS + 1);
  });

  it('bare LFs and bare CRs read like CRLF', () => {
    const { msg, root } = walk('Subject: hi\nContent-Type: multipart/mixed; boundary="x"\n\n--x\nContent-Type: text/plain\n\nlf\n--x--\n');
    expect(msg.headers.map((h) => h.key)).toEqual(['subject', 'content-type']);
    expect(root.children[0]!.rawBody).toBe('lf');
    expect(() => walk('Subject: a\rb\r\rbody\r')).not.toThrow();
  });

  it('a forward-as-attachment chain stops at the depth bound', () => {
    let m = 'Subject: s\r\nContent-Type: text/plain\r\n\r\nend';
    for (let i = 0; i < 2_000; i++) m = `Subject: s\r\nContent-Type: message/rfc822\r\n\r\n${m}`;
    expect(() => walk(m)).not.toThrow();
  });

  it('a random fuzz of mail-shaped bytes never throws and stays inside the bounds and a time limit', () => {
    let seed = 0x1139;
    const rnd = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 2 ** 32);
    const atoms = ['\r\n', '\n', '\r', ' ', '\t', ':', ';', '=', '"', '--x', '--x--', '--', 'Content-Type: multipart/mixed; boundary="x"', 'Content-Type: message/rfc822', 'Content-Type: text/html', 'Content-Transfer-Encoding: base64', 'Content-Transfer-Encoding: quoted-printable', 'Subject: =?utf-8?B?', '?=', '=?', 'a', 'Z9+/=', '<b>', '<script>', 'é', '\u0000'];
    const t = performance.now();
    for (let round = 0; round < 400; round++) {
      let raw = '';
      const n = 20 + Math.floor(rnd() * 400);
      for (let i = 0; i < n; i++) raw += atoms[Math.floor(rnd() * atoms.length)]!;
      const { root, msg } = walk(raw);
      expect(msg.headers.length).toBeLessThanOrEqual(MAX_HEADER_FIELDS);
      expect(count(root)).toBeLessThanOrEqual(MAX_MIME_PARTS + 2);
    }
    expect(performance.now() - t).toBeLessThan(5000);
  });

  it('one multi-megabyte hostile message parses in bounded time', () => {
    const raw = `Content-Type: multipart/mixed; boundary="x"\r\n\r\n` + `--x\r\n\r\n`.repeat(200_000) + '\n'.repeat(2_000_000) + 'Z'.repeat(2_000_000);
    expect(timed(() => walk(raw)).ms).toBeLessThan(3000);
  });
});
