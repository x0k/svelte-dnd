// ── Geometry types ──
//
// These live in the leaf helper layer (not core `model.ts`) so helpers
// never depend on core; `model.ts` imports and re-exports them from here.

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
  rect: DOMRect
) => number | null;

/** Structural rect for geometry helpers; `DOMRect` satisfies it. */
export interface RectLike {
  readonly top: number;
  readonly left: number;
  readonly width: number;
  readonly height: number;
}

/**
 * Hit when the pointer is inside the rect. Score is always `0`, so with this
 * detector the first registered hit wins ties. This is the default.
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
 * Distance from the pointer to the rect centre. Never misses (`null` is
 * never returned), so the droppable whose centre is closest always wins,
 * however far away the pointer is. Opt in explicitly per droppable.
 */
export const closestCenter: CollisionDetector = ({ point }, rect) => {
  const dx = point.x - (rect.left + rect.width / 2);
  const dy = point.y - (rect.top + rect.height / 2);
  return Math.sqrt(dx * dx + dy * dy);
};

// ── Geometry helpers ──

/**
 * Viewport rect of an element's layout box, ignoring CSS transforms.
 * `getBoundingClientRect` includes in-flight FLIP/transition transforms:
 * mid-animation the visual rects overlap neighbours and leave phantom
 * gaps, so hit tests and midpoint checks against them resolve to the
 * wrong element (or none). The layout slot is what a pointer is
 * logically over — and what the final layout will be. (`offset*`
 * geometry is transform-free; the parent terms account for borders and
 * scroll of offset ancestors, the final term for window scroll.)
 */
export function layoutRect(el: HTMLElement): DOMRect {
  let top = 0;
  let left = 0;
  for (let node: HTMLElement | null = el; node;) {
    top += node.offsetTop;
    left += node.offsetLeft;
    const parent = node.offsetParent as HTMLElement | null;
    if (parent) {
      top += parent.clientTop - parent.scrollTop;
      left += parent.clientLeft - parent.scrollLeft;
    }
    node = parent;
  }
  const scroller = document.scrollingElement;
  return new DOMRect(
    left - (scroller?.scrollLeft ?? 0),
    top - (scroller?.scrollTop ?? 0),
    el.offsetWidth,
    el.offsetHeight
  );
}

/** Centre point of a rect. */
export function midpoint(rect: RectLike): Point {
  return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
}

/**
 * Insertion index for a pointer among layout-ordered rects along an
 * axis: the first rect whose midpoint is past the point, or
 * `rects.length` when the point is past every midpoint (append).
 * The workhorse behind midpoint-based sortable placement.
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
