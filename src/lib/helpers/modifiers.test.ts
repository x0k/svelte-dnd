import { describe, expect, it } from 'vitest';

import { restrictToAxis, snapToGrid } from './modifiers.ts';
import type { Point } from './collision.ts';

/** `snapToGrid` ignores the activation point; pass a dummy second arg. */
const snapAt =
  (size: number) =>
  (point: Point): Point =>
    snapToGrid(size)(point, { x: 0, y: 0 });

// Ported from dnd-kit’s modifier suites (restrict-to-axis variants and
// snapping), which exercise the y-lock that the axis-detector tests in
// dnd.svelte.test.ts only cover for x.
describe('modifiers', () => {
  it('restrictToAxis("y") locks x to the activation point', () => {
    const restrict = restrictToAxis('y');
    expect(restrict({ x: 500, y: 42 }, { x: 10, y: 10 })).toEqual({
      x: 10,
      y: 42,
    });
    expect(restrict({ x: 10, y: 10 }, { x: 10, y: 10 })).toEqual({
      x: 10,
      y: 10,
    });
  });

  it('restrictToAxis("x") locks y to the activation point', () => {
    const restrict = restrictToAxis('x');
    expect(restrict({ x: 42, y: 500 }, { x: 10, y: 10 })).toEqual({
      x: 42,
      y: 10,
    });
  });

  it('restrictToAxis does not mutate its input point', () => {
    const point = { x: 500, y: 42 };
    const result = restrictToAxis('y')(point, { x: 10, y: 10 });
    expect(point).toEqual({ x: 500, y: 42 });
    expect(result).not.toBe(point);
  });

  it('snapToGrid rounds to the nearest grid point', () => {
    const snap = snapAt(10);
    expect(snap({ x: 24, y: 26 })).toEqual({ x: 20, y: 30 });
    expect(snap({ x: 20, y: 30 })).toEqual({ x: 20, y: 30 });
    // Halves round up (Math.round semantics).
    expect(snap({ x: 25, y: 35 })).toEqual({ x: 30, y: 40 });
    expect(snapAt(1)({ x: 7, y: 9 })).toEqual({ x: 7, y: 9 });
  });

  it('snapToGrid snaps negative coordinates to the grid', () => {
    const snap = snapAt(10);
    expect(snap({ x: -24, y: -26 })).toEqual({ x: -20, y: -30 });
    // Math.round(-2.5) is -2 (rounds toward +Infinity), so -25 snaps to -20.
    expect(snap({ x: -25, y: -25 })).toEqual({ x: -20, y: -20 });
  });
});
