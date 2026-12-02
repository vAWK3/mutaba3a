import { describe, expect, it } from 'vitest';
import type { PartnerNamedClient } from '../../../api/client';
import { copyShortcut, isPartnerEmpty, monthYear, namedFor, qrFileName, showOthers } from '../partnerRules';

/** MUT-583: the Partner tab's pure rules: single-select chips (Signed up = All), the others footer, Levantine months. */
const row = (profileId: string, status: PartnerNamedClient['status'], everPaid: boolean): PartnerNamedClient => ({ profileId, name: profileId, status, everPaid, joinedAt: '2026-11-01T00:00:00.000Z' });
const NAMED = [row('pay', 'paying', true), row('trial', 'inTrial', false), row('new', 'signedUp', false), row('gone', 'stopped', true)];

describe('MUT-583 partnerRules', () => {
  it('each chip filters the named list; Signed up is everyone', () => {
    expect(namedFor(NAMED, 'signedUp').map((r) => r.profileId)).toEqual(['pay', 'trial', 'new', 'gone']);
    expect(namedFor(NAMED, 'inTrial').map((r) => r.profileId)).toEqual(['trial']);
    expect(namedFor(NAMED, 'payingNow').map((r) => r.profileId)).toEqual(['pay']);
    expect(namedFor(NAMED, 'everPaid').map((r) => r.profileId)).toEqual(['pay', 'gone']);
    expect(namedFor(NAMED, 'stopped').map((r) => r.profileId)).toEqual(['gone']);
  });

  it('"others" only under Signed up and only when there are some', () => {
    expect(showOthers('signedUp', 3)).toBe(true);
    expect(showOthers('signedUp', 0)).toBe(false);
    expect(showOthers('payingNow', 3)).toBe(false);
  });

  it('empty when nobody signed up', () => {
    expect(isPartnerEmpty({ signedUp: 0, inTrial: 0, payingNow: 0, everPaid: 0, stopped: 0 })).toBe(true);
    expect(isPartnerEmpty({ signedUp: 1, inTrial: 0, payingNow: 0, everPaid: 0, stopped: 0 })).toBe(false);
  });

  it('months: Levantine in Arabic, from a date or an instant, never shifted by a zone', () => {
    expect(monthYear('2026-12-02', 'ar')).toBe('كانون الأول 2026');
    expect(monthYear('2026-01-01T00:30:00.000Z', 'ar')).toBe('كانون الثاني 2026');
    expect(monthYear('2026-12-02', 'en')).toBe('December 2026');
    expect(monthYear('not a date', 'en')).toBe('');
  });

  it('the clipboard hint names Cmd on Apple machines, Ctrl elsewhere; the PNG is named by code only', () => {
    expect(copyShortcut('MacIntel')).toBe('Cmd');
    expect(copyShortcut('Win32')).toBe('Ctrl');
    expect(qrFileName('7K3QW9XH2M')).toBe('mtb3a-7K3QW9XH2M.png');
  });
});
