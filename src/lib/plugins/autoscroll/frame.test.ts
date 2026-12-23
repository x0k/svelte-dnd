import { describe, expect, it } from 'vitest';

import { FrameClock } from './frame.js';

describe('FrameClock', () => {
  it('skips repeated and backwards timestamps without rewinding', () => {
    const clock = new FrameClock();

    expect(clock.delta(100)).toBeUndefined();
    expect(clock.delta(100)).toBeUndefined();
    expect(clock.delta(90)).toBeUndefined();
    // Still measured from the last accepted timestamp (100), not from 90.
    expect(clock.delta(106)).toBeCloseTo(0.006);
    expect(clock.delta(116)).toBeCloseTo(0.01);
    // Long gaps are clamped.
    expect(clock.delta(1000)).toBe(0.05);
  });
});
