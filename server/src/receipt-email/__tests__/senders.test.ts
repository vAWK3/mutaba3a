import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { displaySenderEmail, isOwnAddress, RECEIPTS_ADDRESS, reconcileOf, senderEmailKey, senderVerifyUrl, senderViewOf, verifiable } from '../senders.js';

/** The mail-sending domain (<mailSubdomain>.<apex>), read from config/hosts.json so no test spells a host (MUT-326). */
const hosts = JSON.parse(readFileSync(new URL('../../../../config/hosts.json', import.meta.url), 'utf8'));
const MAIL_DOMAIN = `${hosts.production.mailSubdomain}.${hosts.production.domain}`;

/** MUT-1072: the sender rules, pure (spike-1068.md §4.1 and §9 for the key). */
describe('MUT-1072 senderEmailKey', () => {
  it('lower-cases and trims every address', () => {
    expect(senderEmailKey('  Rana@Studio.PS ')).toBe('rana@studio.ps');
  });

  it('Gmail: drops dots and a +tag, and reads googlemail.com as gmail.com', () => {
    expect(senderEmailKey('A.l.i.c.e+receipts@Gmail.com')).toBe('alice@gmail.com');
    expect(senderEmailKey('alice@googlemail.com')).toBe('alice@gmail.com');
    expect(senderEmailKey('a.lice@gmail.com')).toBe(senderEmailKey('alice+x@googlemail.com'));
  });

  it('other providers keep dots and +tags (not known to be one mailbox)', () => {
    expect(senderEmailKey('a.lice+x@outlook.com')).toBe('a.lice+x@outlook.com');
    expect(senderEmailKey('a.lice@studio.ps')).not.toBe(senderEmailKey('alice@studio.ps'));
  });

  it('the display form keeps what was typed, tidied', () => {
    expect(displaySenderEmail(' A.Lice@Gmail.com ')).toBe('a.lice@gmail.com');
  });
});

describe('MUT-1072 isOwnAddress', () => {
  it('refuses the receipts address and anything on our domain', () => {
    expect(isOwnAddress(RECEIPTS_ADDRESS)).toBe(true);
    expect(isOwnAddress('receipts@mtb3a.com')).toBe(true);
    expect(isOwnAddress(`x@${MAIL_DOMAIN}`)).toBe(true);
    expect(isOwnAddress('x@notmtb3a.com')).toBe(false);
  });

  it('MUT-1257: the apex stays ours though the address is on another domain (apex mail is Microsoft 365)', () => {
    expect(isOwnAddress('info@mtb3a.com')).toBe(true);
    expect(isOwnAddress(`x@${MAIL_DOMAIN}`)).toBe(true);
    expect(isOwnAddress('x@mtb3a.com.evil.example')).toBe(false);
  });

  it('MUT-1257 (amended): the receipts domain mtb3a.cloud and its subdomains are ours too, nothing that only ends alike', () => {
    expect(isOwnAddress('receipts@mtb3a.cloud')).toBe(true);
    expect(isOwnAddress('other@mtb3a.cloud')).toBe(true);
    expect(isOwnAddress('x@sub.mtb3a.cloud')).toBe(true);
    expect(isOwnAddress('x@notmtb3a.cloud')).toBe(false);
    expect(isOwnAddress('x@mtb3a.cloud.evil.example')).toBe(false);
  });
});

describe('MUT-1257 RECEIPTS_ADDRESS', () => {
  it('is receipts@mtb3a.cloud: Cloudflare Email Routing runs on that domain, apart from the Microsoft 365 apex', () => {
    expect(RECEIPTS_ADDRESS).toBe('receipts@mtb3a.cloud');
  });
});

describe('MUT-1072 senderViewOf and verifiable', () => {
  const at = new Date('2026-12-03T10:00:00Z');
  const later = new Date(at.getTime() + 1000);
  const earlier = new Date(at.getTime() - 1000);

  it('pending until the link expires, then expired; verified and paused as stored', () => {
    expect(senderViewOf({ status: 'PENDING', tokenExpiresAt: later }, at)).toBe('pending');
    expect(senderViewOf({ status: 'PENDING', tokenExpiresAt: earlier }, at)).toBe('expired');
    expect(senderViewOf({ status: 'PENDING', tokenExpiresAt: at }, at)).toBe('expired');
    expect(senderViewOf({ status: 'VERIFIED', tokenExpiresAt: null }, at)).toBe('verified');
    expect(senderViewOf({ status: 'DISABLED', tokenExpiresAt: null }, at)).toBe('paused');
  });

  it('only a PENDING sender with a live link verifies', () => {
    expect(verifiable({ status: 'PENDING', tokenExpiresAt: later }, at)).toBe(true);
    expect(verifiable({ status: 'PENDING', tokenExpiresAt: earlier }, at)).toBe(false);
    expect(verifiable({ status: 'VERIFIED', tokenExpiresAt: later }, at)).toBe(false);
  });
});

describe('MUT-1072 senderVerifyUrl', () => {
  it('puts the token in the fragment, never the path or query', () => {
    expect(senderVerifyUrl('https://app.example.test/', 'tok')).toBe('https://app.example.test/verify-sender#t=tok');
  });
});

describe('MUT-1072 reconcileOf', () => {
  const verified = { status: 'VERIFIED' as const, disabledReason: null, verifiedAt: new Date() };

  it('keeps a live sender while its owner can write, or holds an accountant grant', () => {
    expect(reconcileOf(verified, 'write')).toEqual({ kind: 'keep' });
    expect(reconcileOf(verified, 'accountant')).toEqual({ kind: 'keep' });
  });

  it('pauses it when access is lost or becomes read-only', () => {
    expect(reconcileOf(verified, 'none')).toEqual({ kind: 'pause', reason: 'NO_ACCESS' });
    expect(reconcileOf(verified, 'read_only')).toEqual({ kind: 'pause', reason: 'READ_ONLY' });
    expect(reconcileOf({ ...verified, status: 'PENDING', verifiedAt: null }, 'none')).toEqual({ kind: 'pause', reason: 'NO_ACCESS' });
  });

  it('restores a paused sender that had been verified, once access is back; never a never-verified one', () => {
    const paused = { status: 'DISABLED' as const, disabledReason: 'NO_ACCESS' as const, verifiedAt: new Date() };
    expect(reconcileOf(paused, 'write')).toEqual({ kind: 'restore' });
    expect(reconcileOf(paused, 'none')).toEqual({ kind: 'keep' });
    expect(reconcileOf({ ...paused, verifiedAt: null }, 'write')).toEqual({ kind: 'keep' });
  });
});
