import type { Point, Rect } from '../../helpers/collision.js';

/** One frame's scroll delta in px. */
export interface ScrollDelta {
  dx: number;
  dy: number;
}

/** Signed client direction for each axis. */
export interface ScrollDirection {
  dx: number;
  dy: number;
}

/** One axis of a container's edge-zone geometry. */
export interface EdgeAxis {
  boundsStart: number;
  boundsEnd: number;
  containerStart: number;
  containerEnd: number;
  pointer: number;
  /** Direction of the last source move, used when bounds span both zones. */
  preferredDirection: number;
}

export interface EdgeScrollContext {
  bounds: Rect;
  point: Point;
  container: Rect;
  /** Last explicit source move direction (source-moving drags only). */
  direction?: ScrollDirection;
  edgeZone: number;
  /** Scroll speed in px/s for a measured distance to the edge. */
  speed: (distanceToEdge: number) => number;
  dt: number;
}

/** Whether a bounding box touches either edge zone of a container. */
export function isNearEdge(
  bounds: Rect,
  container: Rect,
  edgeZone: number
): boolean {
  return (
    bounds.left < container.left + edgeZone ||
    bounds.top < container.top + edgeZone ||
    bounds.right > container.right - edgeZone ||
    bounds.bottom > container.bottom - edgeZone
  );
}

/** Whether bounds fit between both edge zones on each axis. */
export function fitsBetweenEdgeZones(
  bounds: Rect,
  container: Rect,
  edgeZone: number
): { x: boolean; y: boolean } {
  return {
    x: bounds.width <= container.width - edgeZone * 2,
    y: bounds.height <= container.height - edgeZone * 2,
  };
}

function axisDelta(
  axis: EdgeAxis,
  context: Omit<
    EdgeScrollContext,
    'bounds' | 'point' | 'container' | 'direction'
  >
): number {
  const {
    boundsStart,
    boundsEnd,
    containerStart,
    containerEnd,
    pointer,
    preferredDirection,
  } = axis;
  const { edgeZone, speed, dt } = context;
  const nearStart = boundsStart < containerStart + edgeZone;
  const nearEnd = boundsEnd > containerEnd - edgeZone;
  if (!nearStart && !nearEnd) {
    return 0;
  }
  if (nearStart && nearEnd) {
    // Bounds spanning both zones have no intrinsic direction: follow the
    // pointer when it is in a zone, otherwise the last source move direction.
    if (pointer < containerStart + edgeZone) {
      return -speed(pointer - containerStart) * dt;
    }
    if (pointer > containerEnd - edgeZone) {
      return speed(containerEnd - pointer) * dt;
    }
    if (preferredDirection < 0) {
      return -speed(boundsStart - containerStart) * dt;
    }
    if (preferredDirection > 0) {
      return speed(containerEnd - boundsEnd) * dt;
    }
    return 0;
  }
  if (nearStart) {
    return -speed(boundsStart - containerStart) * dt;
  }
  return speed(containerEnd - boundsEnd) * dt;
}

/**
 * Plans one frame's scroll delta for a container, or `undefined` when the
 * bounds are outside both edge zones or have no direction. Pure: callers
 * apply the delta and handle scroll limits/reversal.
 */
export function edgeScrollDelta({
  bounds,
  point,
  container,
  direction,
  edgeZone,
  speed,
  dt,
}: EdgeScrollContext): ScrollDelta | undefined {
  const options = { edgeZone, speed, dt };
  const dx = axisDelta(
    {
      boundsStart: bounds.left,
      boundsEnd: bounds.right,
      containerStart: container.left,
      containerEnd: container.right,
      pointer: point.x,
      preferredDirection: direction?.dx ?? 0,
    },
    options
  );
  const dy = axisDelta(
    {
      boundsStart: bounds.top,
      boundsEnd: bounds.bottom,
      containerStart: container.top,
      containerEnd: container.bottom,
      pointer: point.y,
      preferredDirection: direction?.dy ?? 0,
    },
    options
  );
  return dx !== 0 || dy !== 0 ? { dx, dy } : undefined;
}

function reversesAxis(
  fits: boolean,
  previous: number,
  amount: number
): boolean {
  return (
    !fits && amount !== 0 && previous !== 0 && Math.sign(amount) !== previous
  );
}

/**
 * Drops scroll axes that would reverse an element too large to fit between
 * both edge zones, preventing oscillation. Returned flags tell the caller
 * which axes need their fractional remainder reset.
 */
export function guardEdgeReversal(
  delta: ScrollDelta,
  fits: { x: boolean; y: boolean },
  previous: ScrollDirection
): { delta: ScrollDelta; reversedX: boolean; reversedY: boolean } {
  const reversedX = reversesAxis(fits.x, previous.dx, delta.dx);
  const reversedY = reversesAxis(fits.y, previous.dy, delta.dy);
  return {
    delta: {
      dx: reversedX ? 0 : delta.dx,
      dy: reversedY ? 0 : delta.dy,
    },
    reversedX,
    reversedY,
  };
}
