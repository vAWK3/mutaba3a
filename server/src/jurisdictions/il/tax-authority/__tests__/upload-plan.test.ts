import { describe, expect, it } from 'vitest';
import { chunkBytesFor, chunkPlan, maxBytesOf } from '../upload-plan.js';

/** MUT-1321: the Tax Authority's chunk table (guide §3.2) and the size range header. Sizes are MiB, the table's byte counts say so. */
const MiB = 1024 * 1024;
const GiB = 1024 * MiB;

describe('chunkBytesFor', () => {
  it('sends a file up to 32 MiB in one request', () => {
    expect(chunkBytesFor(1)).toBeNull();
    expect(chunkBytesFor(32 * MiB)).toBeNull();
  });
  it('uses 32 MiB chunks above 32 MiB and up to 250 MiB', () => {
    expect(chunkBytesFor(32 * MiB + 1)).toBe(33_554_432);
    expect(chunkBytesFor(250 * MiB)).toBe(33_554_432);
  });
  it('uses 64 MiB chunks above 250 MiB and up to 1 GiB', () => {
    expect(chunkBytesFor(250 * MiB + 1)).toBe(67_108_864);
    expect(chunkBytesFor(GiB)).toBe(67_108_864);
  });
  it('uses 128 MiB chunks above 1 GiB', () => {
    expect(chunkBytesFor(GiB + 1)).toBe(134_217_728);
  });
});

describe('chunkPlan', () => {
  it('is one chunk for a small file and for exactly 32 MiB', () => {
    expect(chunkPlan(1)).toEqual([{ start: 0, end: 0 }]);
    expect(chunkPlan(32 * MiB)).toEqual([{ start: 0, end: 32 * MiB - 1 }]);
  });
  it('splits 32 MiB + 1 into a full chunk and one byte', () => {
    expect(chunkPlan(32 * MiB + 1)).toEqual([{ start: 0, end: 33_554_431 }, { start: 33_554_432, end: 33_554_432 }]);
  });
  it('counts the chunks at each boundary', () => {
    expect(chunkPlan(250 * MiB)).toHaveLength(8);
    expect(chunkPlan(250 * MiB + 1)).toHaveLength(4);
    expect(chunkPlan(GiB)).toHaveLength(16);
    expect(chunkPlan(GiB + 1)).toHaveLength(9);
  });
  it('covers the file exactly, in order, with no gap or overlap', () => {
    for (const size of [1, 7, 32 * MiB - 1, 32 * MiB + 1, 100 * MiB + 3, 250 * MiB + 1, GiB + 5]) {
      const plan = chunkPlan(size);
      expect(plan[0]!.start).toBe(0);
      expect(plan[plan.length - 1]!.end).toBe(size - 1);
      plan.slice(1).forEach((chunk, i) => expect(chunk.start).toBe(plan[i]!.end + 1));
    }
  });
  it('refuses an empty or negative size', () => {
    expect(() => chunkPlan(0)).toThrow(RangeError);
    expect(() => chunkPlan(-5)).toThrow(RangeError);
    expect(() => chunkPlan(1.5)).toThrow(RangeError);
  });
});

describe('maxBytesOf', () => {
  it('reads the upper bound of x-goog-content-length-range', () => {
    expect(maxBytesOf({ 'x-goog-content-length-range': '0,1048576' })).toBe(1_048_576);
  });
  it('is null when the header is missing or not a range', () => {
    expect(maxBytesOf({})).toBeNull();
    expect(maxBytesOf({ 'x-goog-content-length-range': 'lots' })).toBeNull();
    expect(maxBytesOf({ 'x-goog-content-length-range': '0,-4' })).toBeNull();
  });
});
