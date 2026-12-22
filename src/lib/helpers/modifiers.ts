import { DEV } from 'esm-env';

import type { Point, RectLike, Shape } from './collision.js';

/**
 * Rewrites a move point before it is stored and collision-tested.
 * Modifiers run in order: context-level (`createDnd({ platform, modifiers })`) first,
 * then the source draggable's own. `initial` is the activation point and
 * `shape` is the dragged shape's activation rect (updated by `updateShape`).
 */
export type DragModifier = (
  point: Point,
  initial: Point,
  shape: Readonly<Shape>
) => Point;

/**
 * Locks movement to one axis through the activation point. Pass via
 * `createDnd({ platform, modifiers: [restrictToAxis('x')] })` for a whole context,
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

/**
 * Keeps the dragged shape inside `bounds` while following the pointer: the
 * shape's edges stop `gap / 2` inside the bounds (matching the spacing
 * between items), and the pointer keeps its activation offset within the
 * shape. Both axes are clamped. `bounds` is read on every move so it can
 * follow scrolling/resizing; return `undefined` to leave the point
 * unchanged.
 */
export function restrictToBounds(
  bounds: () => RectLike | undefined,
  gap = 0
): DragModifier {
  if (DEV) {
    if (typeof gap !== 'number' || !Number.isFinite(gap) || gap < 0) {
      throw new Error(
        '@x0k/svelte-dnd: restrictToBounds gap must be a non-negative finite number'
      );
    }
    if (typeof bounds !== 'function') {
      throw new Error(
        '@x0k/svelte-dnd: restrictToBounds bounds must be a function returning a rect or undefined'
      );
    }
  }
  return (point, initial, shape) => {
    const rect = bounds();
    if (!rect) {
      return point;
    }
    const halfGap = gap / 2;
    const minX = rect.left + halfGap - shape.left;
    const maxX = rect.left + rect.width - halfGap - (shape.left + shape.width);
    const minY = rect.top + halfGap - shape.top;
    const maxY = rect.top + rect.height - halfGap - (shape.top + shape.height);
    const dx = point.x - initial.x;
    const dy = point.y - initial.y;
    const clampedX = dx < minX ? minX : dx > maxX ? maxX : dx;
    const clampedY = dy < minY ? minY : dy > maxY ? maxY : dy;
    return { x: initial.x + clampedX, y: initial.y + clampedY };
  };
}
