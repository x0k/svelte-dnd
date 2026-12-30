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
  /** Current pointer position. */
  point: Point;
  /** Dragged shape translated to its current position. */
  shape: Shape;
}

export interface CollisionDetectorContext extends CollisionInput {
  readonly rect: Rect;
}

/** Returns a score (lower is better) or `null` when there is no hit. */
export type CollisionDetector = (
  context: CollisionDetectorContext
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
 * Small or regular targets where the pointer position should decide. This is
 * the default detector.
 * @score `0` when the pointer is inside the rect, otherwise `null`.
 */
export const rectContains: CollisionDetector = ({ point, rect }) => {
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
 * Large draggables where a pointer-only test feels too jumpy.
 * @score Negative overlap area between the dragged shape and the rect, or
 * `null` without overlap.
 */
export const rectIntersection: CollisionDetector = ({ shape, rect }) => {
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
 * Thin or real-element targets, such as drop indicators or gaps, where the
 * pointer can sit just outside while the dragged shape still overlaps them.
 * Pointer hits always beat shape-only hits.
 * @score Negative for pointer hits (closer to the centre first), otherwise
 * overlap ratio weighted by centre proximity (non-negative), or `null` when
 * neither hits.
 */
export const pointerOrIntersection: CollisionDetector = ({
  point,
  shape,
  rect,
}) => {
  const distance = Math.hypot(
    point.x - (rect.left + rect.width / 2),
    point.y - (rect.top + rect.height / 2)
  );
  if (
    point.x >= rect.left &&
    point.x <= rect.right &&
    point.y >= rect.top &&
    point.y <= rect.bottom
  ) {
    return -1 / (distance + 1);
  }
  const width =
    Math.min(shape.left + shape.width, rect.right) -
    Math.max(shape.left, rect.left);
  const height =
    Math.min(shape.top + shape.height, rect.bottom) -
    Math.max(shape.top, rect.top);
  if (width <= 0 || height <= 0) {
    return null;
  }
  const intersection = width * height;
  const union =
    shape.width * shape.height + rect.width * rect.height - intersection;
  return 1 - intersection / union / Math.max(1, distance);
};

/**
 * Targets that should always be reachable, such as a limited set of zones.
 * @score Distance from the pointer to the rect centre; never `null`.
 */
export const closestCenter: CollisionDetector = ({ point, rect }) => {
  const dx = point.x - (rect.left + rect.width / 2);
  const dy = point.y - (rect.top + rect.height / 2);
  return Math.sqrt(dx * dx + dy * dy);
};

// ── Geometry helpers ──
//
// Platform-abstract helpers over rect-like values (DOM layout measurement
// lives in `platforms/dom/layout`).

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
