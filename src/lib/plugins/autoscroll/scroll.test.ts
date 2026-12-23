import { describe, expect, it } from 'vitest';

import { createScrollTracker } from './scroll.js';

describe('autoscroll scroll tracker', () => {
  it('retains fractional deltas until the browser can apply them', () => {
    const element = { left: 10, top: 20 };
    const tracker = createScrollTracker<typeof element>(() => (el, dx, dy) => {
      const left = el.left;
      const top = el.top;
      el.left = Math.round(left + dx);
      el.top = Math.round(top + dy);
      return el.left !== left || el.top !== top;
    });

    expect(tracker.scrollAxis(1, element, 'x', 0.2)).toBe('pending');
    expect(element.left).toBe(10);
    expect(tracker.scrollAxis(1, element, 'x', 0.2)).toBe('pending');
    expect(element.left).toBe(10);
    expect(tracker.scrollAxis(1, element, 'x', 0.2)).toBe('moved');
    expect(element.left).toBe(11);

    expect(tracker.scrollAxis(1, element, 'y', 0.2)).toBe('pending');
    expect(element.top).toBe(20);
  });

  it('reports blocked once a pixel of scroll demand is refused', () => {
    const tracker = createScrollTracker<object>(() => () => false);
    const element = {};

    expect(tracker.scrollAxis(1, element, 'x', 0.4)).toBe('pending');
    expect(tracker.scrollAxis(1, element, 'x', 0.4)).toBe('pending');
    expect(tracker.scrollAxis(1, element, 'x', 0.4)).toBe('blocked');
    // A blocked request discards its accumulated remainder.
    expect(tracker.scrollAxis(1, element, 'x', 0.4)).toBe('pending');
  });

  it('discards fractional progress on direction reversal and resets', () => {
    const calls: number[] = [];
    const tracker = createScrollTracker<object>(() => (_element, dx) => {
      calls.push(dx);
      return false;
    });
    const element = {};

    expect(tracker.scrollAxis(1, element, 'x', 0.4)).toBe('pending');
    expect(tracker.scrollAxis(1, element, 'x', -0.2)).toBe('pending');
    expect(calls).toEqual([0.4, -0.2]);

    tracker.scrollAxis(1, element, 'x', 0.4);
    tracker.resetAxis(1, element, 'x');
    tracker.scrollAxis(1, element, 'x', 0.2);
    expect(calls.at(-1)).toBe(0.2);

    tracker.scrollAxis(1, element, 'x', 0.4);
    tracker.reset(1);
    tracker.scrollAxis(1, element, 'x', 0.3);
    expect(calls.at(-1)).toBe(0.3);

    tracker.scrollAxis(1, element, 'x', 0.4);
    tracker.clear();
    tracker.scrollAxis(1, element, 'x', 0.1);
    expect(calls.at(-1)).toBe(0.1);
  });
});
