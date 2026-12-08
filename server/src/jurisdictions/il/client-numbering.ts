import type { NumberingRanges } from '../../client-records/numbering.js';

/**
 * MUT-1407: the numbering an Israeli accountant starts with (the meeting of 2026-12-07; Basel, 2026-12-08: editable by
 * each accountant at profile setup and later): companies 1xx, licensed dealers 2xx, exempt dealers 3xx, partnerships 4xx,
 * nonprofits 5xx, other 6xx; 7xx and above stay free.
 */
export const IL_CLIENT_NUMBERING_DEFAULTS: NumberingRanges = {
  COMPANY: { start: 100, end: 199 },
  LICENSED: { start: 200, end: 299 },
  EXEMPT: { start: 300, end: 399 },
  PARTNERSHIP: { start: 400, end: 499 },
  NONPROFIT: { start: 500, end: 599 },
  OTHER: { start: 600, end: 699 },
};
