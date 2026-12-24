import { createHmac } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { verifyMakhzanSignature } from '../signature.js';

const secret = 'not-a-real-webhook-secret-for-tests';
const now = new Date('2026-12-25T10:00:00Z');
const t = now.getTime() / 1000;
const body = '{"id":"1","type":"request.sent"}';
const v1 = (s = secret, at = t, b = body) => `v1=${createHmac('sha256', s).update(`${at}.${b}`).digest('hex')}`;
const check = (header: string | undefined, over: Partial<{ body: string; secret: string }> = {}) => verifyMakhzanSignature({ secret, body, now, header, ...over });

describe("Makhzan's webhook signature (MUT-2398)", () => {
  it('takes the right one, and either of two while the secret is being changed', () => {
    expect(check(`t=${t},${v1()}`)).toBe(true);
    expect(check(`t=${t},${v1('the-new-secret')},${v1()}`)).toBe(true);
    expect(check(`t=${t}, ${v1()}, ${v1('the-new-secret')}`)).toBe(true);
  });

  it('refuses another secret, a changed body or time, and a malformed header', () => {
    expect(check(`t=${t},${v1('another')}`)).toBe(false);
    expect(check(`t=${t},${v1()}`, { body: `${body} ` })).toBe(false);
    expect(check(`t=${t + 1},${v1()}`)).toBe(false);
    expect(check(`t=${t},${v1()}`, { secret: '' })).toBe(false);
    for (const bad of [undefined, '', v1(), `t=${t}`, `t=${t},v1=`, `t=${t},v1=zz`, `t=${t},${v1().slice(0, -2)}`, `t=${t},v0=${v1().slice(3)}`, `t=soon,${v1()}`, `t=${t},t=${t},${v1()}`, `t=${t},${'v1=aa,'.repeat(500)}${v1()}`]) expect(check(bad)).toBe(false);
  });

  it('refuses one more than five minutes old, or from the future', () => {
    const at = (seconds: number) => check(`t=${t + seconds},${v1(secret, t + seconds)}`);
    expect([at(-300), at(300)]).toEqual([true, true]);
    expect([at(-301), at(-360), at(301)]).toEqual([false, false, false]);
  });
});
