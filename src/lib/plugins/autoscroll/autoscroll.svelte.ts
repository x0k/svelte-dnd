import {
  currentPointOf,
  operations,
  platformOf,
  refreshDrag,
  subscribe,
  type AnyPlatform,
  type Dnd,
  type DragOperation,
  type PlatformElement,
  type PointerId,
  type Unsubscribe,
} from '../../core/index.js';
import type { Point, Rect } from '../../helpers/collision.js';
import { createKeyboardStrategy } from './keyboard.js';
import { createPointerStrategy } from './pointer.js';
import type {
  AutoscrollPlatform,
  AutoscrollStrategy,
  ScrollDelta,
} from './types.js';

export type { AutoscrollPlatform } from './types.js';

/** Scroll speed profile in px/s for the distance from an edge. */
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
   * Optional scroll speed profile returning px/s for the measured distance
   * to an edge (negative past the edge): the pointer's for pointer drags,
   * the dragged element's bounds for keyboard drags. Defaults to the built-in
   * linear profile (max speed at the edge, tapering to 15% at the edge-zone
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

/** Generic autoscroll plugin type (see `DndPlugin`). */
export type AutoscrollPlugin = <Data, Plat extends AnyPlatform>(
  dnd: Dnd<Data, AutoscrollPlatform<Plat>>
) => Unsubscribe;

/**
 * Autoscroll: while dragging, scrolls edge-nearest scrollable ancestors of
 * the element under the pointer—or of the dragged source when the pointer
 * leaves every scrollable container—then refreshes active operations so
 * targets under the stationary pointer re-resolve. Pointer drags measure
 * distance from the pointer; keyboard drags measure from the dragged
 * element's current layout bounds (`layoutRectOf`) so its edges—not its
 * midpoint—enter the edge zone. Keyboard scrolling stops once the element
 * leaves the edge zone; if the element is outside its container (or the
 * viewport), it scrolls toward bringing the element back into view. If those
 * bounds span both edge zones, the pointer picks the direction so an oversized
 * element can still scroll both ways; if scrolling pushes an element too large
 * for the space between both edge zones toward the opposite edge, the loop
 * stops on that direction reversal instead of oscillating. Scroll speed
 * follows `speed` (px/s from the measured distance to an edge), defaulting to
 * a linear profile configured by `edgeZone` and `maxSpeed`. The frame loop
 * starts on near-edge moves and stops when nothing scrolls, so idle drags
 * cost nothing.
 */
export function autoscroll(options: AutoscrollOptions = {}): AutoscrollPlugin {
  return <Data, Plat extends AnyPlatform>(
    dnd: Dnd<Data, AutoscrollPlatform<Plat>>
  ): Unsubscribe => {
    type El = PlatformElement<Plat>;
    type Op = DragOperation<Data, AutoscrollPlatform<Plat>>;
    type Strategy = AutoscrollStrategy<Data, AutoscrollPlatform<Plat>>;
    const platform = $derived(platformOf(dnd));
    const pointerStrategy = createPointerStrategy<Data, Plat>(() => platform);
    const keyboardStrategy = createKeyboardStrategy<Data, Plat>(() => platform);
    const strategyOf = (op: Op): Strategy =>
      op.kind === 'keyboard' ? keyboardStrategy : pointerStrategy;
    let cancelFrame: Unsubscribe | undefined;
    let cancelMoveCheck: Unsubscribe | undefined;
    const pendingKeyboardIds = new Set<PointerId>();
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

    function isNearEdge(bounds: Rect, rect: Rect): boolean {
      return (
        bounds.left < rect.left + edgeZone ||
        bounds.top < rect.top + edgeZone ||
        bounds.right > rect.right - edgeZone ||
        bounds.bottom > rect.bottom - edgeZone
      );
    }

    function opNearEdge(op: Op): boolean {
      const strategy = strategyOf(op);
      const bounds = strategy.boundsOf(op);
      if (isNearEdge(bounds, platform.viewportRect())) {
        return true;
      }
      for (const node of strategy.ancestorsOf(op)) {
        if (isNearEdge(bounds, platform.rectOf(node))) {
          return true;
        }
      }
      return false;
    }

    // Sortable keyboard moves update reactive state before the consumer's
    // DOM commit lands. Re-check on the next frame, after layout catches up,
    // so a move that leaves the old DOM away from an edge still starts or
    // resumes scrolling toward the new position.
    function checkKeyboardMoveLater(pointerId: PointerId): void {
      pendingKeyboardIds.add(pointerId);
      if (cancelMoveCheck) {
        return;
      }
      cancelMoveCheck = platform.requestFrame(() => {
        cancelMoveCheck = undefined;
        const pending = new Set(pendingKeyboardIds);
        pendingKeyboardIds.clear();
        for (const op of operations(dnd).values()) {
          if (op.kind !== 'keyboard' || !pending.has(op.pointerId)) {
            continue;
          }
          // Reset again so a stale frame that ran before layout committed
          // cannot leave its direction locked in.
          keyboardStrategy.reset(op.pointerId);
          if (!running && opNearEdge(op)) {
            startLoop();
          }
        }
      });
    }

    const offMove = subscribe(dnd, 'move', ({ op }) => {
      // A user/keyboard move is an explicit new scroll direction.
      strategyOf(op).reset(op.pointerId);
      if (op.kind === 'keyboard') {
        checkKeyboardMoveLater(op.pointerId);
      }
      if (!running && opNearEdge(op)) {
        startLoop();
      }
    });

    function axisDelta(
      boundsStart: number,
      boundsEnd: number,
      containerStart: number,
      containerEnd: number,
      pointer: number,
      dt: number
    ): number {
      const nearStart = boundsStart < containerStart + edgeZone;
      const nearEnd = boundsEnd > containerEnd - edgeZone;
      if (!nearStart && !nearEnd) {
        return 0;
      }
      if (nearStart && nearEnd) {
        // An element spanning both edge zones has no intrinsic direction;
        // follow the pointer so it can still scroll either way.
        if (pointer < containerStart + edgeZone) {
          return -speed(pointer - containerStart) * dt;
        }
        if (pointer > containerEnd - edgeZone) {
          return speed(containerEnd - pointer) * dt;
        }
        return 0;
      }
      if (nearStart) {
        return -speed(boundsStart - containerStart) * dt;
      }
      return speed(containerEnd - boundsEnd) * dt;
    }

    /** Scroll delta for one container, or `undefined` when the bounds are not near an edge. */
    function scrollDelta(
      bounds: Rect,
      pointer: Point,
      container: Rect,
      dt: number
    ): ScrollDelta | undefined {
      const dx = axisDelta(
        bounds.left,
        bounds.right,
        container.left,
        container.right,
        pointer.x,
        dt
      );
      const dy = axisDelta(
        bounds.top,
        bounds.bottom,
        container.top,
        container.bottom,
        pointer.y,
        dt
      );
      return dx !== 0 || dy !== 0 ? { dx, dy } : undefined;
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
      const elapsed = now - lastTime;
      lastTime = now;
      if (!(elapsed > 0)) {
        // Browser frame timestamps can repeat or go backwards across
        // callbacks. Keep the loop alive and measure against the next frame
        // instead of treating a zero delta as an exhausted scroll edge.
        cancelFrame = platform.requestFrame(tick);
        return;
      }
      const dt = Math.min(elapsed / 1000, 0.05);

      let seen = false;
      let anyActive = false;
      const scrolledIds: PointerId[] = [];
      for (const op of operations(dnd).values()) {
        seen = true;
        const strategy = strategyOf(op);
        const pointer = currentPointOf(op);
        const bounds = strategy.boundsOf(op);
        let scrolled = false;
        let active = false;
        const scroll = (element: El, container: Rect): boolean => {
          const delta = scrollDelta(bounds, pointer, container, dt);
          if (!delta) {
            return false;
          }
          const outcome = strategy.scrollElement(element, delta, op.pointerId, {
            bounds,
            container,
            edgeZone,
          });
          scrolled ||= outcome === 'moved';
          active ||= outcome !== 'blocked';
          return true;
        };
        let nearScrollable = false;
        for (const node of strategy.ancestorsOf(op)) {
          if (scroll(node, platform.rectOf(node))) {
            nearScrollable = true;
          }
        }
        if (!nearScrollable) {
          const scrolling = platform.scrollingElement();
          if (scrolling) {
            scroll(scrolling, platform.viewportRect());
          }
        }
        if (scrolled) {
          scrolledIds.push(op.pointerId);
        }
        anyActive ||= active;
      }

      // Hooks may stop/replace operations: refresh after iterating, and
      // refreshDrag ignores operations that are gone.
      for (const pointerId of scrolledIds) {
        refreshDrag(dnd, pointerId);
      }

      if (!seen || !anyActive) {
        // No operation remains, or no pointer/element is in an edge zone
        // (or every scroller hit its limit); a later move restarts the loop.
        running = false;
        pointerStrategy.clear();
        keyboardStrategy.clear();
        return;
      }
      cancelFrame = platform.requestFrame(tick);
    }

    return () => {
      offMove();
      cancelMoveCheck?.();
      cancelMoveCheck = undefined;
      pendingKeyboardIds.clear();
      // Avoid touching browser globals during SSR disposal.
      if (running) {
        running = false;
        cancelFrame?.();
        cancelFrame = undefined;
        pointerStrategy.clear();
        keyboardStrategy.clear();
      }
    };
  };
}
