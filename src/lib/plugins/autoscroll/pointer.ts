import {
  currentPointOf,
  elementOf,
  sourceOf,
  type AnyPlatform,
  type DragOperation,
  type PlatformElement,
} from '../../core/index.js';
import type { Rect } from '../../helpers/collision.js';
import { combineScrollOutcomes, createScrollTracker } from './scroll.js';
import type { AutoscrollPlatform, AutoscrollStrategy } from './types.js';

/**
 * Pointer-drag autoscroll strategy: measures from the pointer, follows the
 * element under it, and falls back to the dragged source's scrollable
 * ancestors when the pointer leaves every scrollable container. It keeps
 * scrolling while the pointer stays in an edge zone even if the source is
 * outside the container.
 */
export function createPointerStrategy<Data, Plat extends AnyPlatform>(
  platform: () => AutoscrollPlatform<Plat>
): AutoscrollStrategy<Data, Plat> {
  type El = PlatformElement<Plat>;
  const scrollTracker = createScrollTracker<El>(() => platform().scrollBy);
  return {
    boundsOf(op: DragOperation<Data, AutoscrollPlatform<Plat>>): Rect {
      const { x, y } = currentPointOf(op);
      return { left: x, top: y, right: x, bottom: y, width: 0, height: 0 };
    },
    ancestorsOf(op: DragOperation<Data, AutoscrollPlatform<Plat>>): El[] {
      const p = platform();
      const top = p.elementFromPoint(currentPointOf(op));
      const underPointer = top ? p.scrollableAncestorsOf(top) : [];
      if (underPointer.length > 0) {
        return underPointer;
      }
      const source = sourceOf(op);
      const sourceEl = source && elementOf(source);
      return sourceEl ? p.scrollableAncestorsOf(sourceEl) : [];
    },
    scrollElement(element, delta, pointerId) {
      return combineScrollOutcomes(
        delta.dx === 0
          ? 'blocked'
          : scrollTracker.scrollAxis(pointerId, element, 'x', delta.dx),
        delta.dy === 0
          ? 'blocked'
          : scrollTracker.scrollAxis(pointerId, element, 'y', delta.dy)
      );
    },
    reset() {
      // Pointer drags do not track a reversal direction.
    },
    clear() {
      scrollTracker.clear();
    },
  };
}
