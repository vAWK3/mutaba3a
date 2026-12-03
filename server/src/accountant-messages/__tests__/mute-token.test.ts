import { describe, expect, it } from 'vitest';
import { muteLinks, muteToken, verifyMuteToken } from '../mute-token.js';

const PEPPER = 'session-pepper-with-at-least-32-chars!!';
const A = '11111111-1111-4111-8111-111111111111';
const B = '22222222-2222-4222-8222-222222222222';
const C = '33333333-3333-4333-8333-333333333333';

describe('the mute token (one person, one accountant)', () => {
  it('names exactly the pair it was made for', () => {
    expect(verifyMuteToken(PEPPER, muteToken(PEPPER, A, B))).toEqual({ userId: A, accountantUserId: B });
  });
  it('refuses another pair, another pepper, a tampered or a malformed token', () => {
    const token = muteToken(PEPPER, A, B);
    const [, sig] = token.split('.');
    const swapped = `${Buffer.from(`${A}:${C}`).toString('base64url')}.${sig}`;
    expect(verifyMuteToken(PEPPER, swapped)).toBeNull();
    expect(verifyMuteToken(`${PEPPER}x`, token)).toBeNull();
    expect(verifyMuteToken(PEPPER, `${token}x`)).toBeNull();
    expect(verifyMuteToken(PEPPER, 'nope')).toBeNull();
    expect(verifyMuteToken(PEPPER, `${Buffer.from(`${A}:${B}:${C}`).toString('base64url')}.${sig}`)).toBeNull();
  });
  it('puts the page token in the fragment and the one-click URL in List-Unsubscribe', () => {
    const { offLink, headers } = muteLinks('https://app.example.test/', PEPPER, A, B);
    expect(offLink).toBe(`https://app.example.test/mail-off?mail=accountant-messages#${muteToken(PEPPER, A, B)}`);
    expect(headers['List-Unsubscribe']).toBe(`<https://app.example.test/v1/mail-preferences/accountant-messages/unsubscribe?token=${muteToken(PEPPER, A, B)}>`);
    expect(headers['List-Unsubscribe-Post']).toBe('List-Unsubscribe=One-Click');
  });
});
