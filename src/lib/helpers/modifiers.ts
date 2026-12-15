import type { Point } from './collision.ts';

/**
 * Rewrites a move point before it is stored and collision-tested.
 * Modifiers run in order: context-level (`createDnd({ resolveTarget, modifiers })`) first,
 * then the source draggable's own. `initial` is the activation point.
 */
export type DragModifier = (point: Point, initial: Point) => Point;

/**
 * Locks movement to one axis through the activation point. Pass via
 * `createDnd({ resolveTarget, modifiers: [restrictToAxis('x')] })` for a whole context,
 * or per draggable via its `modifiers` option.
 */
export function restrictToAxis(axis: 'x' | 'y'): DragModifier {
  return axis === 'x'
    ? (point, initial) => ({ x: point.x, y: initial.y })
    : (point, initial) => ({ x: initial.x, y: point.y });
}

/** Snaps move points to a grid of `size` px. */
export function snapToGrid(size: number): DragModifier {
  return (point) => ({
    x: Math.round(point.x / size) * size,
    y: Math.round(point.y / size) * size,
  });
}
