import { describe, expect, it } from 'vitest';

import type { Point, RectLike } from './collision.js';
import { restrictToAxis, restrictToBounds, snapToGrid } from './modifiers.js';

const shape = { left: 0, top: 0, width: 10, height: 10 };

/** `snapToGrid` ignores the activation point; pass dummy args. */
const snapAt =
  (size: number) =>
  (point: Point): Point =>
    snapToGrid(size)(point, { x: 0, y: 0 }, shape);

// Ported from dnd-kit’s modifier suites (restrict-to-axis variants and
// snapping), which exercise the y-lock that the axis-detector tests in
// dnd.svelte.test.ts only cover for x.
describe('modifiers', () => {
  it('restrictToAxis("y") locks x to the activation point', () => {
    const restrict = restrictToAxis('y');
    expect(restrict({ x: 500, y: 42 }, { x: 10, y: 10 }, shape)).toEqual({
      x: 10,
      y: 42,
    });
    expect(restrict({ x: 10, y: 10 }, { x: 10, y: 10 }, shape)).toEqual({
      x: 10,
      y: 10,
    });
  });

  it('restrictToAxis("x") locks y to the activation point', () => {
    const restrict = restrictToAxis('x');
    expect(restrict({ x: 42, y: 500 }, { x: 10, y: 10 }, shape)).toEqual({
      x: 42,
      y: 10,
    });
  });

  it('restrictToAxis does not mutate its input point', () => {
    const point = { x: 500, y: 42 };
    const result = restrictToAxis('y')(point, { x: 10, y: 10 }, shape);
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

describe('restrictToBounds', () => {
  const dragged = { left: 100, top: 100, width: 50, height: 50 };
  const bounds = { left: 0, top: 0, width: 300, height: 300 };

  it('keeps the dragged shape gap/2 inside the bounds on both axes', () => {
    const restrict = restrictToBounds(() => bounds, 10);
    const initial = { x: 120, y: 120 };
    expect(restrict({ x: 150, y: 150 }, initial, dragged)).toEqual({
      x: 150,
      y: 150,
    });
    // Shape left: 100 + delta >= 0 + 5, so delta >= -95 (point x = 25).
    expect(restrict({ x: -100, y: -100 }, initial, dragged)).toEqual({
      x: 25,
      y: 25,
    });
    // Shape right: 150 + delta <= 300 - 5, so delta <= 145 (point x = 265).
    expect(restrict({ x: 500, y: 500 }, initial, dragged)).toEqual({
      x: 265,
      y: 265,
    });
  });

  it('clamps each axis independently and defaults gap to zero', () => {
    const restrict = restrictToBounds(() => bounds, 10);
    expect(restrict({ x: -100, y: 150 }, { x: 120, y: 120 }, dragged)).toEqual({
      x: 25,
      y: 150,
    });
    const noGap = restrictToBounds(() => bounds);
    expect(noGap({ x: -100, y: 500 }, { x: 120, y: 120 }, dragged)).toEqual({
      x: 20,
      y: 270,
    });
  });

  it('resolves getter bounds per call and skips clamping when undefined', () => {
    let current: typeof bounds | undefined = bounds;
    const restrict = restrictToBounds(() => current);
    expect(restrict({ x: -100, y: -100 }, { x: 120, y: 120 }, dragged)).toEqual(
      { x: 20, y: 20 }
    );
    current = { left: 50, top: 50, width: 200, height: 200 };
    expect(restrict({ x: -100, y: -100 }, { x: 120, y: 120 }, dragged)).toEqual(
      { x: 70, y: 70 }
    );
    current = undefined;
    const point = { x: -100, y: -100 };
    expect(restrict(point, { x: 120, y: 120 }, dragged)).toBe(point);
  });

  it('does not mutate the point or shape', () => {
    const point = { x: -100, y: 500 };
    const originalShape = { ...dragged };
    restrictToBounds(() => bounds, 10)(point, { x: 120, y: 120 }, dragged);
    expect(point).toEqual({ x: -100, y: 500 });
    expect(dragged).toEqual(originalShape);
  });

  it('validates gap and bounds in development', () => {
    expect(() => restrictToBounds(() => bounds, -1)).toThrow(/gap/);
    expect(() => restrictToBounds(() => bounds, Number.NaN)).toThrow(/gap/);
    expect(() => restrictToBounds(bounds as unknown as () => RectLike)).toThrow(
      /bounds/
    );
    expect(() => restrictToBounds(null as unknown as () => RectLike)).toThrow(
      /bounds/
    );
  });
});
