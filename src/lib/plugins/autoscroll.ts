import { DEV } from 'esm-env';

import { PACKAGE_NAME } from '../constants.ts';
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

/** Scroll speed profile in px/s for the pointer's distance in px from an edge. */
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
   * boundary); pass `autoscrollSpeed({ edgeZone, maxSpeed })` to configure
   * that profile explicitly. `edgeZone` sets the trigger zone, and
   * `maxSpeed` is ignored when `speed` is set.
   */
  speed?: AutoscrollSpeed;
}

const DEFAULT_EDGE_ZONE = 40;
const DEFAULT_MAX_SPEED = 600;
const MIN_EDGE_FACTOR = 0.15;

function assertEdgeZone(edgeZone: number): void {
  if (!Number.isFinite(edgeZone) || edgeZone <= 0) {
    throw new Error(
      `${PACKAGE_NAME}: autoscroll edgeZone must be a positive finite number`
    );
  }
}

/**
 * Creates the built-in linear autoscroll speed profile: maximum speed at
 * the edge, tapering to 15% of `maxSpeed` at the edge-zone boundary.
 */
export function autoscrollSpeed(
  options: AutoscrollSpeedOptions = {}
): AutoscrollSpeed {
  const edgeZone = options.edgeZone ?? DEFAULT_EDGE_ZONE;
  if (DEV) {
    assertEdgeZone(edgeZone);
  }
  const maxSpeed = options.maxSpeed ?? DEFAULT_MAX_SPEED;
  return (distanceToEdge) =>
    Math.max(MIN_EDGE_FACTOR, 1 - Math.max(0, distanceToEdge) / edgeZone) *
    maxSpeed;
}

/**
 * The platform operations autoscroll requires: hit-testing, finding
 * scrollable ancestors, scrolling, viewport bounds and root-scroller lookup.
 */
export type AutoscrollPlatform<Plat extends AnyPlatform> = Plat &
  Pick<
    PlatformCapabilities<PlatformElement<Plat>>,
    | 'elementFromPoint'
    | 'scrollableAncestorsOf'
    | 'scrollBy'
    | 'viewportRect'
    | 'scrollingElement'
  >;

/** Generic autoscroll plugin type (see `DndPlugin`). */
export type AutoscrollPlugin = <Data, Plat extends AnyPlatform>(
  dnd: Dnd<Data, AutoscrollPlatform<Plat>>
) => Unsubscribe;

/**
 * Autoscroll: while dragging, scrolls edge-nearest scrollable ancestors of
 * the element under the pointer (falling back to the scrolling element),
 * then refreshes active operations so targets under the stationary pointer
 * re-resolve. Scroll speed follows the optional `speed` profile (px/s from
 * the pointer's distance to an edge), defaulting to
 * `autoscrollSpeed({ edgeZone, maxSpeed })`. The frame loop starts on
 * near-edge moves and stops when nothing scrolls, so idle drags cost nothing.
 */
export function autoscroll({
  edgeZone = DEFAULT_EDGE_ZONE,
  maxSpeed = DEFAULT_MAX_SPEED,
  speed = autoscrollSpeed({ edgeZone, maxSpeed }),
}: AutoscrollOptions = {}): AutoscrollPlugin {
  if (DEV) {
    assertEdgeZone(edgeZone);
  }
  return <Data, Plat extends AnyPlatform>(
    dnd: Dnd<Data, AutoscrollPlatform<Plat>>
  ): Unsubscribe => {
    type El = PlatformElement<Plat>;
    const platform = platformOf(dnd);
    let raf = 0;
    let lastTime: number | null = null;
    let running = false;
    // Scrollable ancestors per operation, reused across frames while the
    // top element is unchanged; rects are read fresh each frame.
    const ancestorCache = new Map<
      PointerId,
      { top: El | null; scrollables: El[] }
    >();

    function scrollablesAbove(pointerId: PointerId, top: El | null): El[] {
      const cached = ancestorCache.get(pointerId);
      if (cached && cached.top === top) {
        return cached.scrollables;
      }
      const scrollables = top ? platform.scrollableAncestorsOf(top) : [];
      ancestorCache.set(pointerId, { top, scrollables });
      return scrollables;
    }

    // Start the loop only when a move lands in an edge zone; it then
    // sustains itself at a stationary edge pointer and stops when nothing
    // scrolls.
    function startLoop(): void {
      if (!running) {
        running = true;
        lastTime = null;
        raf = requestAnimationFrame(tick);
      }
    }

    const offStart = subscribe(dnd, 'start', ({ op }) => {
      ancestorCache.delete(op.pointerId);
    });

    const offMove = subscribe(dnd, 'move', ({ op }) => {
      // Ancestors can change even when the top element is unchanged, so
      // invalidate on every move.
      ancestorCache.delete(op.pointerId);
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
        for (const node of scrollablesAbove(op.pointerId, top)) {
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

    const offFinish = subscribe(dnd, 'finish', ({ op }) => {
      ancestorCache.delete(op.pointerId);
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
      if (lastTime === null) {
        // rAF timestamps can predate the `performance.now()` at which the
        // loop started; establish the clock on the first frame instead of
        // deriving a negative/zero dt that looks like a scroll limit.
        lastTime = now;
        raf = requestAnimationFrame(tick);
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
        for (const node of scrollablesAbove(op.pointerId, top)) {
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
        ancestorCache.clear();
        return;
      }
      if (!anyScrolled) {
        // No pointer is in an edge zone (or every scroller hit its limit);
        // a later near-edge move restarts the loop.
        running = false;
        return;
      }
      raf = requestAnimationFrame(tick);
    }

    return () => {
      offStart();
      offMove();
      offFinish();
      ancestorCache.clear();
      // Avoid touching browser globals during SSR disposal.
      if (running) {
        running = false;
        cancelAnimationFrame(raf);
      }
    };
  };
}
