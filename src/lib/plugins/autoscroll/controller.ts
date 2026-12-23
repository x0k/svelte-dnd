import {
  currentPointOf,
  deltaOf,
  elementOf,
  operations,
  positionOf,
  refreshDrag,
  shapeOf,
  sourceOf,
  subscribe,
  type Dnd,
  type DragOperation,
  type AnyPlatform,
  type PlatformElement,
  type PointerId,
  type Unsubscribe,
} from '../../core/index.js';
import type { Rect } from '../../helpers/collision.js';
import type { AutoscrollPlatform } from './autoscroll.svelte.js';
import {
  edgeScrollDelta,
  fitsBetweenEdgeZones,
  guardEdgeReversal,
  isNearEdge,
  type ScrollDelta,
  type ScrollDirection,
} from './edge.js';
import { FrameClock } from './frame.js';
import {
  combineScrollOutcomes,
  createScrollTracker,
  type ScrollOutcome,
  type ScrollTracker,
} from './scroll.js';
import { ScrollSession } from './session.js';

/** Measures the distance from an edge and returns scroll speed in px/s. */
export type AutoscrollSpeedProfile = (distanceToEdge: number) => number;

/**
 * Reads the plugin's live options/platform. Passed as getters so the
 * controller stays plain imperative state while Svelte options remain
 * reactive in the plugin wrapper.
 */
export interface AutoscrollControllerContext<Data, Plat extends AnyPlatform> {
  dnd: Dnd<Data, AutoscrollPlatform<Plat>>;
  platform: () => AutoscrollPlatform<Plat>;
  edgeZone: () => number;
  speed: () => AutoscrollSpeedProfile;
}

/**
 * Stateful autoscroll loop. Responsibilities are split into explicit pieces:
 * `edge.ts` plans a frame's delta from geometry, `ScrollSession` owns one
 * operation's direction history, `ScrollTracker` accumulates subpixel
 * scroll remainders, `FrameClock` guards frame timing, and this controller
 * wires those to operation events and the frame loop.
 */
export function createAutoscrollController<Data, Plat extends AnyPlatform>({
  dnd,
  platform: readPlatform,
  edgeZone: readEdgeZone,
  speed: readSpeed,
}: AutoscrollControllerContext<Data, Plat>): Unsubscribe {
  type El = PlatformElement<Plat>;
  type Op = DragOperation<Data, AutoscrollPlatform<Plat>>;

  // Per-operation direction/move state, keyed by operation identity so a
  // reused pointer id starts clean.
  const sessions = new Map<Op, ScrollSession<El>>();
  const scrollTracker: ScrollTracker<El> = createScrollTracker<El>(
    () => readPlatform().scrollBy
  );
  const clock = new FrameClock();
  let cancelFrame: Unsubscribe | undefined;
  let running = false;

  function sessionOf(op: Op): ScrollSession<El> {
    let session = sessions.get(op);
    if (!session) {
      session = new ScrollSession(positionOf(op).initial);
      sessions.set(op, session);
    }
    return session;
  }

  /**
   * Whether the operation point or the real source element's current layout
   * bounds are measured. Source bounds use the element's transform-free
   * `layoutRectOf`, ignoring in-flight FLIP/transition transforms, and fall
   * back to the operation shape + delta when the source is detached.
   */
  function boundsOf(op: Op): Rect {
    const platform = readPlatform();
    if (op.driver === 'source') {
      const source = sourceOf(op);
      const sourceEl = source && elementOf(source);
      if (sourceEl && platform.isAttached(sourceEl)) {
        return platform.layoutRectOf(sourceEl);
      }
      const shape = shapeOf(op);
      const delta = deltaOf(op);
      const left = shape.left + delta.x;
      const top = shape.top + delta.y;
      return {
        left,
        top,
        right: left + shape.width,
        bottom: top + shape.height,
        width: shape.width,
        height: shape.height,
      };
    }
    const { x, y } = currentPointOf(op);
    return { left: x, top: y, right: x, bottom: y, width: 0, height: 0 };
  }

  /**
   * Scrollable ancestors of the element that represents the drag: the source
   * element for source-moving drags, or the element under the operation
   * point for point-moving drags. Falls back to the other when the primary
   * has no scrollable ancestors (e.g. the point leaves every scroller or the
   * source is detached).
   */
  function scrollablesOf(op: Op): El[] {
    const platform = readPlatform();
    const source = sourceOf(op);
    const sourceEl = source && elementOf(source);
    if (op.driver === 'source' && sourceEl) {
      const sourceAncestors = platform.scrollableAncestorsOf(sourceEl);
      if (sourceAncestors.length > 0) {
        return sourceAncestors;
      }
    }
    const top = platform.elementFromPoint(currentPointOf(op));
    const underPoint = top ? platform.scrollableAncestorsOf(top) : [];
    if (op.driver === 'source' || underPoint.length > 0) {
      return underPoint;
    }
    return sourceEl ? platform.scrollableAncestorsOf(sourceEl) : [];
  }

  function isOperationNearEdge(op: Op): boolean {
    const platform = readPlatform();
    const bounds = boundsOf(op);
    const edgeZone = readEdgeZone();
    if (isNearEdge(bounds, platform.viewportRect(), edgeZone)) {
      return true;
    }
    for (const node of scrollablesOf(op)) {
      if (isNearEdge(bounds, platform.rectOf(node), edgeZone)) {
        return true;
      }
    }
    return false;
  }

  function resetDirections(op: Op): void {
    sessions.get(op)?.resetDirections();
    scrollTracker.reset(op.pointerId);
  }

  function ensureLoop(): void {
    if (running) {
      return;
    }
    running = true;
    clock.reset();
    cancelFrame = readPlatform().requestFrame(tick);
  }

  function stopLoop(): void {
    running = false;
    clock.reset();
    for (const session of sessions.values()) {
      session.resetDirections();
    }
    scrollTracker.clear();
  }

  function applyScroll(
    op: Op,
    element: El,
    delta: ScrollDelta,
    bounds: Rect,
    container: Rect
  ): ScrollOutcome {
    if (op.driver !== 'source') {
      return combineScrollOutcomes(
        delta.dx === 0
          ? 'blocked'
          : scrollTracker.scrollAxis(op.pointerId, element, 'x', delta.dx),
        delta.dy === 0
          ? 'blocked'
          : scrollTracker.scrollAxis(op.pointerId, element, 'y', delta.dy)
      );
    }
    const session = sessionOf(op);
    const previous = session.directionOf(element);
    // Compare the source's visible size with the space between both edge
    // zones so visible bounds are handled consistently.
    const fits = fitsBetweenEdgeZones(bounds, container, readEdgeZone());
    const guarded = guardEdgeReversal(delta, fits, previous);
    if (guarded.reversedX) {
      scrollTracker.resetAxis(op.pointerId, element, 'x');
    }
    if (guarded.reversedY) {
      scrollTracker.resetAxis(op.pointerId, element, 'y');
    }
    // Scroll axes separately so a container that cannot move on one axis
    // does not record a direction for that axis.
    let xOutcome: ScrollOutcome = 'blocked';
    let yOutcome: ScrollOutcome = 'blocked';
    const { dx, dy } = guarded.delta;
    if (dx !== 0) {
      xOutcome = scrollTracker.scrollAxis(op.pointerId, element, 'x', dx);
      if (xOutcome === 'moved') {
        session.recordDirection(element, 'x', dx);
      }
    }
    if (dy !== 0) {
      yOutcome = scrollTracker.scrollAxis(op.pointerId, element, 'y', dy);
      if (yOutcome === 'moved') {
        session.recordDirection(element, 'y', dy);
      }
    }
    return combineScrollOutcomes(xOutcome, yOutcome);
  }

  function tick(now: number): void {
    cancelFrame = undefined;
    const dt = clock.delta(now);
    if (dt === undefined) {
      cancelFrame = readPlatform().requestFrame(tick);
      return;
    }

    const platform = readPlatform();
    const edgeZone = readEdgeZone();
    const speed = readSpeed();
    let seen = false;
    let anyActive = false;
    const scrolledIds: PointerId[] = [];

    for (const op of operations(dnd).values()) {
      seen = true;
      const point = currentPointOf(op);
      const bounds = boundsOf(op);
      const direction: ScrollDirection | undefined =
        op.driver === 'source' ? sessionOf(op).lastMove() : undefined;
      let scrolled = false;
      let active = false;
      const scroll = (element: El, container: Rect): boolean => {
        const delta = edgeScrollDelta({
          bounds,
          point,
          container,
          direction,
          edgeZone,
          speed,
          dt,
        });
        if (!delta) {
          return false;
        }
        const outcome = applyScroll(op, element, delta, bounds, container);
        scrolled ||= outcome === 'moved';
        active ||= outcome !== 'blocked';
        return true;
      };
      let nearScrollable = false;
      for (const node of scrollablesOf(op)) {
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
      // No operation remains, or no point/element is in an edge zone
      // (or every scroller hit its limit); a later move restarts the loop.
      stopLoop();
      return;
    }
    cancelFrame = platform.requestFrame(tick);
  }

  const offMove = subscribe(dnd, 'move', ({ op }) => {
    // A user/keyboard move is an explicit new scroll direction.
    if (op.driver === 'source') {
      const session = sessionOf(op);
      resetDirections(op);
      session.recordMove(currentPointOf(op));
    }
    // Source-moving moves update reactive state before the consumer's DOM
    // commit lands: start the loop and let its first scheduled frame measure
    // the committed layout instead of gating on the stale one. Point-moving
    // moves are already current, so only start when they are near an edge.
    if (!running && (op.driver === 'source' || isOperationNearEdge(op))) {
      ensureLoop();
    }
  });

  const offFinish = subscribe(dnd, 'finish', ({ op }) => {
    sessions.delete(op);
    scrollTracker.reset(op.pointerId);
  });

  return () => {
    offMove();
    offFinish();
    if (running) {
      running = false;
      cancelFrame?.();
      cancelFrame = undefined;
    }
    clock.reset();
    sessions.clear();
    scrollTracker.clear();
  };
}
