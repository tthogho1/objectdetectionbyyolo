import { describe, expect, it } from 'vitest';
import { formatClock, pad } from '../../src/lib/time';

// Specification: docs/tests/unit/fileName.md (UT-FNM-022 / 023 cover time.ts)
describe('pad', () => {
  it.each<[number, number | undefined, string]>([
    [0, undefined, '00'],
    [5, undefined, '05'],
    [12, undefined, '12'],
    [123, undefined, '123'],
    [6, 3, '006'],
    [0, 3, '000'],
    [999, 3, '999'],
    [5, 1, '5'],
  ])('UT-FNM-022 zero padding pad(%d, %s) -> %s', (n, len, expected) => {
    expect(len === undefined ? pad(n) : pad(n, len)).toBe(expected);
  });
});

describe('formatClock', () => {
  it.each<[number, number, number, string]>([
    [3, 4, 5, '03:04:05'],
    [0, 0, 0, '00:00:00'],
    [23, 59, 59, '23:59:59'],
    [15, 30, 12, '15:30:12'],
  ])('UT-FNM-023 HH:mm:ss (%d,%d,%d)', (h, m, s, expected) => {
    const base = new Date(2026, 11, 4, h, m, s, 0).getTime();
    expect(formatClock(base)).toBe(expected);
    // Milliseconds do not affect the display
    expect(formatClock(base + 999)).toBe(expected);
  });
});
