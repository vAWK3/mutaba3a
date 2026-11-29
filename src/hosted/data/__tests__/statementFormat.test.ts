import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { initialStatementFormat, readStatementFormat, rememberStatementFormat, statementFormatKey } from '../statementFormat';

/**
 * MUT-665 (Basel, 2026-11-29): the Statement drawer opens on the format last used for that profile, in this browser,
 * per person (the FirmOnBanner precedent). A remembered format the viewer can't use, a value it doesn't know, or a
 * storage that throws falls back to the role's default.
 */

const KEY = statementFormatKey('user-1', 'profile-1');

beforeEach(() => localStorage.clear());
afterEach(() => vi.restoreAllMocks());

describe('statementFormatKey', () => {
  it('is per person and profile', () => {
    expect(KEY).toBe('mutaba3a-statement-format:user-1:profile-1');
    expect(statementFormatKey('user-1', 'profile-2')).not.toBe(KEY);
    expect(statementFormatKey('user-2', 'profile-1')).not.toBe(KEY);
  });
});

describe('remember and read', () => {
  it('round-trips each format', () => {
    for (const format of ['CLIENT', 'ACCOUNTANT', 'CSV'] as const) {
      rememberStatementFormat(KEY, format);
      expect(readStatementFormat(KEY)).toBe(format);
    }
  });

  it('reads nothing when nothing was kept, or a value it does not know', () => {
    expect(readStatementFormat(KEY)).toBeNull();
    localStorage.setItem(KEY, 'LANDSCAPE');
    expect(readStatementFormat(KEY)).toBeNull();
  });

  it('a storage that throws reads nothing and never throws on write', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('blocked');
    });
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('blocked');
    });
    expect(readStatementFormat(KEY)).toBeNull();
    expect(() => rememberStatementFormat(KEY, 'CSV')).not.toThrow();
  });
});

describe('initialStatementFormat', () => {
  it('signed out, only the spreadsheet, whatever was kept', () => {
    expect(initialStatementFormat({ signedOut: true, owner: true, remembered: 'CLIENT' })).toBe('CSV');
    expect(initialStatementFormat({ signedOut: true, owner: false, remembered: null })).toBe('CSV');
  });

  it('nothing kept: the owner starts on For the client, anyone else on For the accountant', () => {
    expect(initialStatementFormat({ signedOut: false, owner: true, remembered: null })).toBe('CLIENT');
    expect(initialStatementFormat({ signedOut: false, owner: false, remembered: null })).toBe('ACCOUNTANT');
  });

  it('signed in, the kept format wins for every role that has it', () => {
    expect(initialStatementFormat({ signedOut: false, owner: true, remembered: 'ACCOUNTANT' })).toBe('ACCOUNTANT');
    expect(initialStatementFormat({ signedOut: false, owner: true, remembered: 'CSV' })).toBe('CSV');
    expect(initialStatementFormat({ signedOut: false, owner: false, remembered: 'CLIENT' })).toBe('CLIENT');
    expect(initialStatementFormat({ signedOut: false, owner: false, remembered: 'CSV' })).toBe('CSV');
  });

  it('a kept format outside the formats offered falls back to the default', () => {
    expect(initialStatementFormat({ signedOut: false, owner: false, remembered: 'CLIENT', offered: ['ACCOUNTANT', 'CSV'] })).toBe('ACCOUNTANT');
  });
});
