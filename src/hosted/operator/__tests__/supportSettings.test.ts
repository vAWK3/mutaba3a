import { describe, expect, it } from 'vitest';
import { clockToMinute, holidaysOf, minuteToClock } from '../supportSettings';

describe('desk settings conversions (MUT-1385)', () => {
  it('turns minutes after midnight into a 24-hour clock and back', () => {
    expect(minuteToClock(540)).toBe('09:00');
    expect(minuteToClock(1020)).toBe('17:00');
    expect(clockToMinute('16:30')).toBe(990);
    expect(clockToMinute('24:00')).toBe(1440);
  });

  it('refuses what is not a time of day', () => {
    expect(clockToMinute('')).toBeNull();
    expect(clockToMinute('9')).toBeNull();
    expect(clockToMinute('10:75')).toBeNull();
    expect(clockToMinute('25:00')).toBeNull();
  });

  it('reads holidays one per line or separated, sorted, each once, ignoring anything else', () => {
    expect(holidaysOf('2026-12-25\n2026-12-24, 2026-12-25 christmas')).toEqual(['2026-12-24', '2026-12-25']);
  });
});
