import { beforeEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_IDENTITY_PAGE_ORIGIN, handOffIdToken, goToIdentityPage, identityPageOrigin, identityPageUrl, identityReturnOf, maskEmail, newState, passkeyOffer } from '../identityPage';

const STATE = 'a'.repeat(32);
const seed = (extra: object = {}) => sessionStorage.setItem('mtb3a.identity.pending', JSON.stringify({ state: STATE, at: Date.now(), ...extra }));

beforeEach(() => {
  sessionStorage.clear();
  localStorage.clear();
  vi.unstubAllGlobals();
});

describe('the page address', () => {
  it('defaults to id.brmajiyat.com and takes a build value without a trailing slash', () => {
    expect(identityPageOrigin()).toBe(DEFAULT_IDENTITY_PAGE_ORIGIN);
    vi.stubGlobal('__IDENTITY_PAGE_ORIGIN__', 'https://id.example.test/');
    expect(identityPageOrigin()).toBe('https://id.example.test');
  });

  it('carries the app, the return address, the state, the mode and the language', () => {
    const url = new URL(identityPageUrl({ mode: 'signin', locale: 'ar', state: STATE, portalOrigin: 'https://portal.example.test' }));
    expect(url.origin).toBe(DEFAULT_IDENTITY_PAGE_ORIGIN);
    expect(Object.fromEntries(url.searchParams)).toEqual({ app: 'mtb3a', return: 'https://portal.example.test/identity/return', state: STATE, mode: 'signin', locale: 'ar' });
  });

  it('asks for the passkey ceremony in manage mode', () => {
    const url = new URL(identityPageUrl({ mode: 'manage', locale: 'en', state: STATE, add: 'passkey', portalOrigin: 'https://portal.example.test' }));
    expect(url.searchParams.get('add')).toBe('passkey');
  });

  it('keeps the state and the path the person was headed to before leaving', () => {
    const assign = vi.fn();
    vi.stubGlobal('location', { ...window.location, assign, origin: 'https://portal.example.test' });
    goToIdentityPage({ mode: 'signin', locale: 'he', next: '/p/1/owed' });
    const pending = JSON.parse(sessionStorage.getItem('mtb3a.identity.pending')!);
    expect(pending.next).toBe('/p/1/owed');
    expect(assign.mock.calls[0]![0]).toContain(`state=${pending.state}`);
  });

  it('makes a long random state each time', () => {
    expect(newState()).toMatch(/^[0-9a-f]{32}$/);
    expect(newState()).not.toBe(newState());
  });
});

describe('the return', () => {
  it('gives the token when the state matches, and forgets the state', () => {
    seed({ next: '/p/1' });
    expect(identityReturnOf(`#idToken=tok.en.value&state=${STATE}`)).toEqual({ kind: 'token', idToken: 'tok.en.value', next: '/p/1' });
    expect(sessionStorage.getItem('mtb3a.identity.pending')).toBeNull();
    expect(identityReturnOf(`#idToken=tok.en.value&state=${STATE}`)).toEqual({ kind: 'error', error: 'state_invalid' });
  });

  it.each([
    ['a different state', `#idToken=t&state=${'b'.repeat(32)}`],
    ['no state', '#idToken=t'],
    ['a short state', '#idToken=t&state=abc'],
    ['an empty fragment', ''],
  ])('refuses %s and never hands the token on', (_n, hash) => {
    seed();
    expect(identityReturnOf(hash)).toEqual({ kind: 'error', error: 'state_invalid' });
  });

  it('refuses when nothing was asked for', () => {
    expect(identityReturnOf(`#idToken=t&state=${STATE}`)).toEqual({ kind: 'error', error: 'state_invalid' });
  });

  it('refuses an answer older than half an hour', () => {
    seed();
    expect(identityReturnOf(`#idToken=t&state=${STATE}`, Date.now() + 31 * 60_000)).toEqual({ kind: 'error', error: 'state_invalid' });
  });

  it('reads cancelled, failed and the passkey being added', () => {
    seed();
    expect(identityReturnOf(`#error=cancelled&state=${STATE}`)).toEqual({ kind: 'error', error: 'cancelled' });
    seed();
    expect(identityReturnOf(`#error=whatever&state=${STATE}`)).toEqual({ kind: 'error', error: 'failed' });
    seed();
    expect(identityReturnOf(`#done=passkey&state=${STATE}`)).toEqual({ kind: 'done', what: 'passkey' });
  });

  it('MUT-1784: back from the account page the person returns to where they were, and no token is used', () => {
    const next = '/p/b1/settings';
    seed({ manage: true, next });
    expect(identityReturnOf(`#error=cancelled&state=${STATE}`)).toEqual({ kind: 'managed', next });
    seed({ manage: true, next });
    expect(identityReturnOf(`#idToken=someone-else&state=${STATE}`)).toEqual({ kind: 'managed', next });
    seed({ manage: true, next, at: 0 });
    expect(identityReturnOf(`#error=cancelled&state=${STATE}`)).toEqual({ kind: 'managed', next });
    seed({ manage: true, next });
    expect(identityReturnOf(`#done=passkey&state=${STATE}`)).toEqual({ kind: 'done', what: 'passkey', next });
  });
});

describe('maskEmail', () => {
  it('keeps the first letter and the domain', () => {
    expect(maskEmail('amal@studio.ps')).toBe('a•••@studio.ps');
    expect(maskEmail('nope')).toBe('nope');
  });
});

describe('the passkey offer (ADR-720 d4)', () => {
  it('is due once, then twice more, 30 days apart, and never after taking it', () => {
    const day = 24 * 3_600_000;
    const t0 = Date.UTC(2026, 11, 20);
    expect(passkeyOffer.due(t0)).toBe(true);
    passkeyOffer.shown(t0);
    expect(passkeyOffer.due(t0 + 29 * day)).toBe(false);
    expect(passkeyOffer.due(t0 + 30 * day)).toBe(true);
    passkeyOffer.shown(t0 + 30 * day);
    expect(passkeyOffer.due(t0 + 60 * day)).toBe(true);
    passkeyOffer.shown(t0 + 60 * day);
    expect(passkeyOffer.due(t0 + 400 * day)).toBe(false);
  });
  it('stops once a passkey was added', () => {
    passkeyOffer.done();
    expect(passkeyOffer.due(Date.now() + 365 * 24 * 3_600_000)).toBe(false);
  });
});

describe('handOffIdToken (BAR-58)', () => {
  it('makes a state the return reads back, so an in-place token takes the page-return road', () => {
    sessionStorage.clear();
    const fragment = handOffIdToken('in.place.token', '/p/1/owed');
    expect(identityReturnOf(`#${fragment}`)).toEqual({ kind: 'token', idToken: 'in.place.token', next: '/p/1/owed' });
  });
  it('answers once', () => {
    sessionStorage.clear();
    const fragment = handOffIdToken('t');
    identityReturnOf(`#${fragment}`);
    expect(identityReturnOf(`#${fragment}`)).toEqual({ kind: 'error', error: 'state_invalid' });
  });
});
