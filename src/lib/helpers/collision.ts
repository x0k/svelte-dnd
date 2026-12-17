// ── Geometry types ──
//
// Leaf-layer types so helpers never depend on core.

export interface Point {
  readonly x: number;
  readonly y: number;
}

export type Shape = {
  left: number;
  top: number;
  width: number;
  height: number;
};

export interface CollisionInput {
  point: Point;
  shape: Shape;
}

/** Returns a score (lower is better) or `null` when there is no hit. */
export type CollisionDetector = (
  input: CollisionInput,
  rect: Rect
) => number | null;

/** Structural rect for geometry helpers; `DOMRect` satisfies it. */
export interface RectLike {
  readonly top: number;
  readonly left: number;
  readonly width: number;
  readonly height: number;
}

/**
 * A rect with resolved edges. `DOMRect` satisfies it; non-DOM adapters may
 * return plain objects.
 */
export interface Rect extends RectLike {
  readonly right: number;
  readonly bottom: number;
}

/**
 * Hit when the pointer is inside the rect with score `0` (ties go to
 * registration order). This is the default detector.
 */
export const rectContains: CollisionDetector = ({ point }, rect) => {
  if (
    point.x >= rect.left &&
    point.x <= rect.right &&
    point.y >= rect.top &&
    point.y <= rect.bottom
  ) {
    return 0;
  }
  return null;
};

/**
 * Negative overlap area between the dragged shape and the rect (more
 * overlap = lower score = wins); `null` when they don't intersect. Use for
 * large draggables where a pointer-point test is too twitchy.
 */
export const rectIntersection: CollisionDetector = ({ shape }, rect) => {
  const width =
    Math.min(shape.left + shape.width, rect.right) -
    Math.max(shape.left, rect.left);
  const height =
    Math.min(shape.top + shape.height, rect.bottom) -
    Math.max(shape.top, rect.top);
  if (width <= 0 || height <= 0) {
    return null;
  }
  return -(width * height);
};

/**
 * Distance from the pointer to the rect centre. Never misses; opt in
 * explicitly per droppable.
 */
export const closestCenter: CollisionDetector = ({ point }, rect) => {
  const dx = point.x - (rect.left + rect.width / 2);
  const dy = point.y - (rect.top + rect.height / 2);
  return Math.sqrt(dx * dx + dy * dy);
};

// ── Geometry helpers ──
//
// Platform-abstract helpers over rect-like values (DOM layout measurement
// lives in `platforms/dom`).

/** Centre point of a rect. */
export function midpoint(rect: RectLike): Point {
  return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
}

/**
 * Insertion index among layout-ordered rects along an axis: the first rect
 * whose midpoint is past the point, or `rects.length` to append.
 */
export function insertionIndex(
  point: Point,
  rects: readonly RectLike[],
  axis: 'x' | 'y' = 'y'
): number {
  for (let i = 0; i < rects.length; i++) {
    const rect = rects[i];
    if (!rect) {
      continue;
    }
    const centre =
      axis === 'y' ? rect.top + rect.height / 2 : rect.left + rect.width / 2;
    if ((axis === 'y' ? point.y : point.x) < centre) {
      return i;
    }
  }
  return rects.length;
}
