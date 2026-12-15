import {
  currentPointOf,
  operations,
  platformOf,
  subscribe,
} from '../dnd.svelte.ts';
import type {
  AnyPlatform,
  Dnd,
  PlatformElement,
  Point,
  Rect,
  ScrollCapabilities,
  Unsubscribe,
} from '../model.ts';

export interface AutoscrollOptions {
  /** Distance in px from an edge where scrolling starts. @default 40 */
  edgeZone?: number;
  /** Maximum scroll speed in px/s. @default 600 */
  maxSpeed?: number;
}

/**
 * The platform capabilities autoscroll requires: the core `Platform`
 * plus the shared `ScrollCapabilities` group (defined once in
 * `model.ts` alongside the other capability groups), carried by its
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
    let lastTime = 0;
    let running = false;
    // Scrollable ancestors per operation, keyed by the top element under
    // the pointer: recomputing the chain every frame is the expensive
    // part, and while the pointer holds still at an edge the chain
    // doesn't change. Rects are still read fresh each frame; the chain
    // rebuilds when the element under the pointer changes.
    const ancestorCache = new Map<
      number,
      { top: El | null; scrollables: El[] }
    >();

    function scrollablesAbove(pointerId: number, top: El | null): El[] {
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
        lastTime = performance.now();
        raf = requestAnimationFrame(tick);
      }
    }

    // Start the loop only when a move lands in an edge zone (of a
    // scrollable ancestor chain, or of the viewport for the document
    // fallback). Once running, the loop is self-sustaining at a
    // stationary edge pointer and stops itself when nothing scrolls.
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

    function scrollElement(
      el: El,
      rect: Rect,
      dt: number,
      pointer: Point
    ): boolean {
      const delta = scrollDelta(
        rect.left,
        rect.top,
        rect.right,
        rect.bottom,
        dt,
        pointer
      );
      if (delta) {
        platform.scrollBy(el, delta.dx, delta.dy);
        return true;
      }
      return false;
    }

    function tick(now: number) {
      const dt = Math.min((now - lastTime) / 1000, 0.05);
      lastTime = now;

      let seen = false;
      let anyScrolled = false;
      for (const op of operations(dnd).values()) {
        seen = true;
        const pointer = currentPointOf(op);
        let scrolled = false;
        const top = platform.elementFromPoint(pointer);
        for (const node of scrollablesAbove(op.pointerId, top)) {
          scrolled =
            scrollElement(node, platform.rectOf(node), dt, pointer) || scrolled;
        }
        if (!scrolled) {
          const scrolling = platform.scrollingElement();
          if (scrolling) {
            scrolled =
              scrollElement(scrolling, platform.viewportRect(), dt, pointer) ||
              scrolled;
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
        // No pointer is in an edge zone anymore: stop the loop. The next
        // near-edge move restarts it via the `move` subscription above.
        running = false;
        return;
      }
      raf = requestAnimationFrame(tick);
    }

    return () => {
      offMove();
      offFinish();
      // `running` is false on the server (no drag ever starts there);
      // avoid touching browser-only globals during SSR disposal.
      if (running) {
        running = false;
        cancelAnimationFrame(raf);
      }
    };
  };
}
