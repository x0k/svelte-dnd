import {
  currentPointOf,
  operations,
  platformOf,
  subscribe,
  type AnyPlatform,
  type Dnd,
  type PlatformElement,
  type PointerId,
  type ScrollCapabilities,
  type Unsubscribe,
} from '../core/index.ts';
import type { Point, Rect } from '../helpers/collision.ts';

export interface AutoscrollOptions {
  /** Distance in px from an edge where scrolling starts. @default 40 */
  edgeZone?: number;
  /** Maximum scroll speed in px/s. @default 600 */
  maxSpeed?: number;
}

/**
 * The platform capabilities autoscroll requires: the core `Platform`
 * plus the shared `ScrollCapabilities` group (defined once in
 * `core/platform.ts` alongside the other capability groups), carried by its
 * plugin type (`AutoscrollPlugin` below): the plugins array forms
 * the end platform type the user provides to `createDnd`, and this
 * plugin reads its capabilities from there via `platformOf`.
 * Platform adapters satisfy this structurally (the DOM platform
 * functions in `platforms/dom` provide them).
 */
export type AutoscrollPlatform<Plat extends AnyPlatform> = Plat &
  ScrollCapabilities<PlatformElement<Plat>>;

/**
 * The autoscroll plugin type: generic over the context's payload
 * and platform, constrained to platforms satisfying
 * `AutoscrollPlatform`. A generic plugin instantiates at the
 * `createDnd` plugins position (`DndPlugin<Data, Plat>`), so an
 * instance can be created and stored before any context exists:
 * `const scroll = autoscroll()` usable with any suitable platform.
 */
export type AutoscrollPlugin = <Data, Plat extends AnyPlatform>(
  dnd: Dnd<Data, AutoscrollPlatform<Plat>>
) => Unsubscribe;

/**
 * Autoscroll: while dragging, scrolls every scrollable ancestor of
 * the element under the pointer when it is near an edge. Falls back
 * to the platform's scrolling element when no ancestor is scrollable.
 * The frame loop only runs while the pointer is in an edge zone —
 * move events start it, and it stops scheduling itself once nothing
 * scrolls — so idle drags away from edges cost nothing per frame.
 *
 * The plugin type carries its platform requirement: the context
 * platform must also provide the scroll capabilities for its own
 * element type (the DOM platform functions satisfy it — star-import
 * `platforms/dom`, or cherry-pick).
 */
export function autoscroll(options: AutoscrollOptions = {}): AutoscrollPlugin {
  const edgeZone = options.edgeZone ?? 40;
  const maxSpeed = options.maxSpeed ?? 600;

  return <Data, Plat extends AnyPlatform>(
    dnd: Dnd<Data, AutoscrollPlatform<Plat>>
  ): Unsubscribe => {
    type El = PlatformElement<Plat>;
    const platform = platformOf(dnd);
    let raf = 0;
    let lastTime: number | null = null;
    let running = false;
    // Scrollable ancestors per operation, keyed by the top element under
    // the pointer: recomputing the chain every frame is the expensive
    // part, and while the pointer holds still at an edge the chain
    // doesn't change for the next frame. Rects are still read fresh each
    // frame; moves, start and finish invalidate the cache.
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

    function startLoop(): void {
      if (!running) {
        running = true;
        lastTime = null;
        raf = requestAnimationFrame(tick);
      }
    }

    // Start the loop only when a move lands in an edge zone (of a
    // scrollable ancestor chain, or of the viewport for the document
    // fallback). Once running, the loop is self-sustaining at a
    // stationary edge pointer and stops itself when nothing scrolls.
    const offStart = subscribe(dnd, 'start', ({ op }) => {
      ancestorCache.delete(op.pointerId);
    });

    const offMove = subscribe(dnd, 'move', ({ op }) => {
      // The ancestor chain can change even when the element under the
      // pointer stays the same (classes/styles/layout), so rebuild it on
      // every move rather than trusting the cached `top` identity.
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

    function edgeFactor(distanceToEdge: number): number {
      return Math.max(0.15, 1 - Math.max(0, distanceToEdge) / edgeZone);
    }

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
        dy = -edgeFactor(pointer.y - top) * maxSpeed * dt;
      } else if (pointer.y > bottom - edgeZone) {
        dy = edgeFactor(bottom - pointer.y) * maxSpeed * dt;
      }

      if (pointer.x < left + edgeZone) {
        dx = -edgeFactor(pointer.x - left) * maxSpeed * dt;
      } else if (pointer.x > right - edgeZone) {
        dx = edgeFactor(right - pointer.x) * maxSpeed * dt;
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
        }
      }

      if (!seen) {
        running = false;
        ancestorCache.clear();
        return;
      }
      if (!anyScrolled) {
        // No pointer is in an edge zone anymore (or every edge scroller
        // is already at its scroll limit): stop the loop. The next
        // near-edge move restarts it via the `move` subscription above.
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
      // `running` is false on the server (no drag ever starts there);
      // avoid touching browser-only globals during SSR disposal.
      if (running) {
        running = false;
        cancelAnimationFrame(raf);
      }
    };
  };
}
