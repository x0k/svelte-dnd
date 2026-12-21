import {
  currentPointOf,
  operations,
  platformOf,
  refreshDrag,
  subscribe,
  type AnyPlatform,
  type Dnd,
  type PlatformCapabilities,
  type PlatformElement,
  type PointerId,
  type Unsubscribe,
} from '../core/index.ts';
import type { Point, Rect } from '../helpers/collision.ts';

/** Scroll speed profile in px/s for the pointer's distance from an edge. */
export type AutoscrollSpeed = (distanceToEdge: number) => number;

/** Options for the built-in `autoscrollSpeed()` profile. */
export interface AutoscrollSpeedOptions {
  /** Distance in px from an edge where scrolling starts. @default 40 */
  edgeZone?: number;
  /** Maximum scroll speed in px/s at the edge. @default 600 */
  maxSpeed?: number;
}

export interface AutoscrollOptions extends AutoscrollSpeedOptions {
  /**
   * Optional scroll speed profile returning px/s for the pointer's distance
   * to an edge (negative past the edge). Defaults to the built-in linear
   * profile (max speed at the edge, tapering to 15% at the edge-zone
   * boundary). `maxSpeed` is ignored when `speed` is set.
   */
  speed?: AutoscrollSpeed;
}

const DEFAULT_EDGE_ZONE = 40;
const DEFAULT_MAX_SPEED = 600;
const MIN_EDGE_FACTOR = 0.15;

function linearSpeed(
  distanceToEdge: number,
  edgeZone: number,
  maxSpeed: number
): number {
  return (
    Math.max(MIN_EDGE_FACTOR, 1 - Math.max(0, distanceToEdge) / edgeZone) *
    maxSpeed
  );
}

/**
 * Creates the built-in linear autoscroll speed profile: maximum speed at
 * the edge, tapering to 15% of `maxSpeed` at the edge-zone boundary.
 */
export function autoscrollSpeed({
  edgeZone = DEFAULT_EDGE_ZONE,
  maxSpeed = DEFAULT_MAX_SPEED,
}: AutoscrollSpeedOptions = {}): AutoscrollSpeed {
  return (distanceToEdge) => linearSpeed(distanceToEdge, edgeZone, maxSpeed);
}

/**
 * The platform operations autoscroll requires: hit-testing, finding
 * scrollable ancestors, scrolling, viewport bounds, root-scroller lookup and
 * frame scheduling.
 */
export type AutoscrollPlatform<Plat extends AnyPlatform> = Plat &
  Pick<
    PlatformCapabilities<PlatformElement<Plat>>,
    | 'elementFromPoint'
    | 'scrollableAncestorsOf'
    | 'scrollBy'
    | 'viewportRect'
    | 'scrollingElement'
    | 'requestFrame'
  >;

/** Generic autoscroll plugin type (see `DndPlugin`). */
export type AutoscrollPlugin = <Data, Plat extends AnyPlatform>(
  dnd: Dnd<Data, AutoscrollPlatform<Plat>>
) => Unsubscribe;

/**
 * Autoscroll: while dragging, scrolls edge-nearest scrollable ancestors of
 * the element under the pointer (falling back to the scrolling element),
 * then refreshes active operations so targets under the stationary pointer
 * re-resolve. Scroll speed follows `speed` (px/s from the pointer's distance
 * to an edge), defaulting to a linear profile configured by `edgeZone` and
 * `maxSpeed`. The frame loop starts on near-edge moves and stops when
 * nothing scrolls, so idle drags cost nothing.
 */
export function autoscroll(options: AutoscrollOptions = {}): AutoscrollPlugin {
  return <Data, Plat extends AnyPlatform>(
    dnd: Dnd<Data, AutoscrollPlatform<Plat>>
  ): Unsubscribe => {
    type El = PlatformElement<Plat>;
    const platform = $derived(platformOf(dnd));
    let cancelFrame: Unsubscribe | undefined;
    let lastTime: number | null = null;
    let running = false;

    const edgeZone = $derived(options.edgeZone ?? DEFAULT_EDGE_ZONE);
    const speed = $derived(options.speed ?? autoscrollSpeed(options));

    // Start the loop only when a move lands in an edge zone; it then
    // sustains itself at a stationary edge pointer and stops when nothing
    // scrolls.
    function startLoop(): void {
      if (!running) {
        running = true;
        lastTime = null;
        cancelFrame = platform.requestFrame(tick);
      }
    }

    const offMove = subscribe(dnd, 'move', ({ op }) => {
      if (running) {
        return;
      }
      const pointer = currentPointOf(op);
      const viewport = platform.viewportRect();
      let nearEdge =
        pointer.x < viewport.left + edgeZone ||
        pointer.y < viewport.top + edgeZone ||
        pointer.x > viewport.right - edgeZone ||
        pointer.y > viewport.bottom - edgeZone;
      if (!nearEdge) {
        const top = platform.elementFromPoint(pointer);
        const scrollables = top ? platform.scrollableAncestorsOf(top) : [];
        for (const node of scrollables) {
          const rect = platform.rectOf(node);
          if (
            pointer.x < rect.left + edgeZone ||
            pointer.x > rect.right - edgeZone ||
            pointer.y < rect.top + edgeZone ||
            pointer.y > rect.bottom - edgeZone
          ) {
            nearEdge = true;
            break;
          }
        }
      }
      if (nearEdge) {
        startLoop();
      }
    });

    /** Scroll delta for one container, or `undefined` when the pointer is not near an edge. */
    function scrollDelta(
      left: number,
      top: number,
      right: number,
      bottom: number,
      dt: number,
      pointer: Point
    ): { dx: number; dy: number } | undefined {
      let dx = 0;
      let dy = 0;

      if (pointer.y < top + edgeZone) {
        dy = -speed(pointer.y - top) * dt;
      } else if (pointer.y > bottom - edgeZone) {
        dy = speed(bottom - pointer.y) * dt;
      }

      if (pointer.x < left + edgeZone) {
        dx = -speed(pointer.x - left) * dt;
      } else if (pointer.x > right - edgeZone) {
        dx = speed(right - pointer.x) * dt;
      }

      return dx !== 0 || dy !== 0 ? { dx, dy } : undefined;
    }

    /**
     * Scrolls one container when the pointer is near one of its edges.
     * `undefined` means the pointer is not in an edge zone, `false` means
     * a scroll was attempted but the container could not move (at a
     * scroll limit), and `true` means it moved.
     */
    function scrollElement(
      el: El,
      rect: Rect,
      dt: number,
      pointer: Point
    ): boolean | undefined {
      const delta = scrollDelta(
        rect.left,
        rect.top,
        rect.right,
        rect.bottom,
        dt,
        pointer
      );
      if (!delta) {
        return undefined;
      }
      return platform.scrollBy(el, delta.dx, delta.dy);
    }

    function tick(now: number) {
      cancelFrame = undefined;
      if (lastTime === null) {
        // Frame timestamps can predate the clock at which the loop started;
        // establish the clock on the first frame instead of deriving a
        // negative/zero dt that looks like a scroll limit.
        lastTime = now;
        cancelFrame = platform.requestFrame(tick);
        return;
      }
      const dt = Math.max(0, Math.min((now - lastTime) / 1000, 0.05));
      lastTime = now;

      let seen = false;
      let anyScrolled = false;
      const scrolledIds: PointerId[] = [];
      for (const op of operations(dnd).values()) {
        seen = true;
        const pointer = currentPointOf(op);
        let scrolled = false;
        let nearScrollable = false;
        const top = platform.elementFromPoint(pointer);
        const scrollables = top ? platform.scrollableAncestorsOf(top) : [];
        for (const node of scrollables) {
          const result = scrollElement(
            node,
            platform.rectOf(node),
            dt,
            pointer
          );
          if (result !== undefined) {
            nearScrollable = true;
            if (result) {
              scrolled = true;
            }
          }
        }
        if (!nearScrollable) {
          const scrolling = platform.scrollingElement();
          if (scrolling) {
            scrolled =
              scrollElement(scrolling, platform.viewportRect(), dt, pointer) ===
              true;
          }
        }
        if (scrolled) {
          anyScrolled = true;
          scrolledIds.push(op.pointerId);
        }
      }

      // Hooks may stop/replace operations: refresh after iterating, and
      // refreshDrag ignores operations that are gone.
      for (const pointerId of scrolledIds) {
        refreshDrag(dnd, pointerId);
      }

      if (!seen) {
        running = false;
        return;
      }
      if (!anyScrolled) {
        // No pointer is in an edge zone (or every scroller hit its limit);
        // a later near-edge move restarts the loop.
        running = false;
        return;
      }
      cancelFrame = platform.requestFrame(tick);
    }

    return () => {
      offMove();
      // Avoid touching browser globals during SSR disposal.
      if (running) {
        running = false;
        cancelFrame?.();
        cancelFrame = undefined;
      }
    };
  };
}
