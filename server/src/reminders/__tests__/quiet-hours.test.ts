import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { localClock } from '../local-time.js';
import { isQuietHours } from '../quiet-hours.js';

/** MUT-601: one quiet-hours rule, tested here and on the phone (MUT-606) against the same vectors. */
const here = dirname(fileURLToPath(import.meta.url));
const file = JSON.parse(readFileSync(resolve(here, '../../../../docs/reminders/quiet-hours-vectors.json'), 'utf8')) as {
  vectors: Array<{ timezone: string; instant: string; local: string; quiet: boolean }>;
};

describe('quiet hours: 21:00 to 08:30 local (shared vectors)', () => {
  it.each(file.vectors.map((v) => [`${v.timezone} ${v.instant}`, v] as const))('%s', (_, v) => {
    const at = new Date(v.instant);
    const clock = localClock(v.timezone, at);
    const hh = String(Math.floor(clock.minutes / 60)).padStart(2, '0');
    const mm = String(clock.minutes % 60).padStart(2, '0');
    expect(`${clock.date}T${hh}:${mm}`).toBe(v.local.slice(0, 16));
    expect(isQuietHours(v.timezone, at)).toBe(v.quiet);
  });
});
