import {
  currentPointOf,
  deltaOf,
  elementOf,
  shapeOf,
  sourceOf,
  type AnyPlatform,
  type DragOperation,
  type PlatformElement,
  type PointerId,
} from '../../core/index.js';
import type { Rect } from '../../helpers/collision.js';
import { combineScrollOutcomes, createScrollTracker } from './scroll.js';
import type {
  AutoscrollPlatform,
  AutoscrollStrategy,
  ScrollDelta,
  ScrollEdgeContext,
  ScrollOutcome,
} from './types.js';

type Directions = { dx: number; dy: number };

function reverses(fits: boolean, previous: number, amount: number): boolean {
  return (
    !fits && amount !== 0 && previous !== 0 && Math.sign(amount) !== previous
  );
}

/**
 * Keyboard strategy: uses the dragged source's layout bounds
 * (`layoutRectOf`) and scrollable ancestors, falling back to hit-testing
 * when those are absent. Direction is tracked per container and axis so an
 * element too large for both edge zones stops on reversal instead of
 * oscillating, while normal elements can scroll back into view.
 */
export function createKeyboardStrategy<Data, Plat extends AnyPlatform>(
  platform: () => AutoscrollPlatform<Plat>
): AutoscrollStrategy<Data, Plat> {
  type El = PlatformElement<Plat>;
  type Op = DragOperation<Data, AutoscrollPlatform<Plat>>;

  // Last applied scroll direction per drag, container and axis.
  const lastDirections = new Map<PointerId, Map<El, Directions>>();
  const scrollTracker = createScrollTracker<El>(() => platform().scrollBy);

  function directionsOf(pointerId: PointerId, el: El): Directions {
    let byContainer = lastDirections.get(pointerId);
    if (!byContainer) {
      byContainer = new Map();
      lastDirections.set(pointerId, byContainer);
    }
    let direction = byContainer.get(el);
    if (!direction) {
      direction = { dx: 0, dy: 0 };
      byContainer.set(el, direction);
    }
    return direction;
  }

  return {
    boundsOf(op: Op): Rect {
      const p = platform();
      const source = sourceOf(op);
      const sourceEl = source && elementOf(source);
      if (sourceEl && p.isAttached(sourceEl)) {
        return p.layoutRectOf(sourceEl);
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
    },
    ancestorsOf(op: Op): El[] {
      const p = platform();
      const source = sourceOf(op);
      const sourceEl = source && elementOf(source);
      if (sourceEl) {
        const sourceAncestors = p.scrollableAncestorsOf(sourceEl);
        if (sourceAncestors.length > 0) {
          return sourceAncestors;
        }
      }
      const top = p.elementFromPoint(currentPointOf(op));
      return top ? p.scrollableAncestorsOf(top) : [];
    },
    scrollElement(
      element: El,
      delta: ScrollDelta,
      pointerId: PointerId,
      { bounds, container, edgeZone }: ScrollEdgeContext
    ): ScrollOutcome {
      const directions = directionsOf(pointerId, element);
      // Clamped layout bounds can under-report a source while it enters the
      // viewport, so compare its visible size with the space between zones.
      const fitsX = bounds.width <= container.width - edgeZone * 2;
      const fitsY = bounds.height <= container.height - edgeZone * 2;
      let { dx, dy } = delta;
      if (reverses(fitsX, directions.dx, dx)) {
        dx = 0;
        scrollTracker.resetAxis(pointerId, element, 'x');
      }
      if (reverses(fitsY, directions.dy, dy)) {
        dy = 0;
        scrollTracker.resetAxis(pointerId, element, 'y');
      }
      // Scroll axes separately so a container that cannot move on one axis
      // does not record a direction for that axis.
      let xOutcome: ScrollOutcome = 'blocked';
      let yOutcome: ScrollOutcome = 'blocked';
      if (dx !== 0) {
        xOutcome = scrollTracker.scrollAxis(pointerId, element, 'x', dx);
        if (xOutcome === 'moved') {
          directions.dx = Math.sign(dx);
        }
      }
      if (dy !== 0) {
        yOutcome = scrollTracker.scrollAxis(pointerId, element, 'y', dy);
        if (yOutcome === 'moved') {
          directions.dy = Math.sign(dy);
        }
      }
      return combineScrollOutcomes(xOutcome, yOutcome);
    },
    reset(pointerId) {
      lastDirections.delete(pointerId);
      scrollTracker.reset(pointerId);
    },
    clear() {
      lastDirections.clear();
      scrollTracker.clear();
    },
  };
}
