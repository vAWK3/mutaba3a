import { beforeEach, describe, expect, it } from 'vitest';
import { canWriteClient, clientBookOrder, forgetClientBookOrder, nextToConfirm, readClientBookOrder, rememberClientBookOrder, stepOf, travelSide, writerOf } from '../clientBookWriteRules';

/** MUT-1728 (ADR-512 d5): the pure rules of working in a client's book. */

describe('canWriteClient', () => {
  it('is true only when the server says canWrite (absent = the flag is off = read-only as before)', () => {
    expect(canWriteClient({ canWrite: true })).toBe(true);
    expect(canWriteClient({ canWrite: false })).toBe(false);
    expect(canWriteClient({})).toBe(false);
    expect(canWriteClient(null)).toBe(false);
  });
});

describe('stepOf (the ‹ › arrows)', () => {
  const order = ['a', 'b', 'c'];
  it('names the previous and next client and the position', () => {
    expect(stepOf(order, 'b')).toEqual({ index: 1, count: 3, previous: 'a', next: 'c' });
  });
  it('stops at the ends, never wraps', () => {
    expect(stepOf(order, 'a')).toEqual({ index: 0, count: 3, previous: null, next: 'b' });
    expect(stepOf(order, 'c')).toEqual({ index: 2, count: 3, previous: 'b', next: null });
  });
  it('has no step for a client outside the list or a single client', () => {
    expect(stepOf(order, 'z')).toBeNull();
    expect(stepOf(['a'], 'a')).toBeNull();
    expect(stepOf([], 'a')).toBeNull();
  });
});

describe('the desk order the book steps through', () => {
  beforeEach(() => sessionStorage.clear());
  it('keeps the order the desk showed, and reads it back', () => {
    rememberClientBookOrder(['x', 'y']);
    expect(readClientBookOrder()).toEqual(['x', 'y']);
    expect(clientBookOrder.current()).toEqual(['x', 'y']);
  });
  it('is each person’s own, and sign-out drops it', () => {
    rememberClientBookOrder(['x', 'y'], 'one');
    expect(readClientBookOrder('two')).toEqual([]);
    expect(readClientBookOrder('one')).toEqual(['x', 'y']);
    forgetClientBookOrder();
    expect(readClientBookOrder('one')).toEqual([]);
  });
  it('is empty when the desk never showed (a deep link)', () => {
    expect(readClientBookOrder()).toEqual([]);
  });
});

describe('nextToConfirm (who follows a confirmed client)', () => {
  const states = { a: 'CLIENT_DONE', b: 'OPEN', c: 'CLIENT_DONE', d: 'CONFIRMED', e: 'MORE_NEEDED' } as const;
  const next = (order: string[], from: string) => nextToConfirm(order, from, (id) => states[id as keyof typeof states]);
  it('is the next ready one down the list, then from the top', () => {
    expect(next(['a', 'b', 'c', 'd'], 'a')).toBe('c');
    expect(next(['a', 'b', 'c', 'd'], 'c')).toBe('a');
    expect(next(['a', 'b', 'c', 'd'], 'b')).toBe('c');
  });
  it('is nobody once no one else is ready, or the list holds no one else', () => {
    expect(next(['a', 'b', 'd'], 'a')).toBeNull();
    expect(next(['b', 'd'], 'd')).toBeNull();
    expect(next([], 'a')).toBeNull();
  });
  it('goes on through those not in yet, never one already asked', () => {
    expect(next(['e', 'd', 'b'], 'e')).toBe('b');
    expect(next(['b', 'd', 'e'], 'b')).toBeNull();
  });
});

describe('travelSide (D2: the side of the screen the pressed arrow sits on)', () => {
  it('reading LTR: previous is on the left (-1), next on the right (+1)', () => {
    expect(travelSide('previous', 'ltr')).toBe(-1);
    expect(travelSide('next', 'ltr')).toBe(1);
  });
  it('reading RTL: next is on the left (-1), previous on the right (+1)', () => {
    expect(travelSide('next', 'rtl')).toBe(-1);
    expect(travelSide('previous', 'rtl')).toBe(1);
  });
});

describe('writerOf (Added by / Edited by)', () => {
  const office = { kind: 'office' as const, name: 'Haddad & Khoury' };
  it('is null for a row the person made themselves', () => {
    expect(writerOf({ createdBy: undefined, createdByUserId: 'me' }, 'me')).toBeNull();
  });
  it('is Added by when the office made the row (its person is not the owner)', () => {
    expect(writerOf({ createdBy: office, createdByUserId: 'staff' }, 'me')).toEqual({ kind: 'added', office: 'Haddad & Khoury' });
  });
  it('is Edited by when the owner made it and the office amended it', () => {
    expect(writerOf({ createdBy: office, createdByUserId: 'me' }, 'me')).toEqual({ kind: 'edited', office: 'Haddad & Khoury' });
  });
  it('keeps a nameless office as Added by with no name', () => {
    expect(writerOf({ createdBy: { kind: 'office', name: null }, createdByUserId: null }, 'me')).toEqual({ kind: 'added', office: null });
  });
});
