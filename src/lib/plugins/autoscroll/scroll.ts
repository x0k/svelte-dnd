import type { PlatformCapabilities, PointerId } from '../../core/index.js';

/** Result of applying one frame's scroll delta to a container. */
export type ScrollOutcome = 'moved' | 'pending' | 'blocked';

interface Remainder {
  dx: number;
  dy: number;
}

/** Combines per-axis scroll outcomes, preferring progress over blocking. */
export function combineScrollOutcomes(
  x: ScrollOutcome,
  y: ScrollOutcome
): ScrollOutcome {
  if (x === 'moved' || y === 'moved') {
    return 'moved';
  }
  if (x === 'pending' || y === 'pending') {
    return 'pending';
  }
  return 'blocked';
}

/**
 * Applies fractional scroll deltas across frames. Browsers round scroll
 * offsets to whole pixels, so a subpixel request can leave the container
 * unchanged; retaining the remainder keeps that frame from looking like a
 * scroll limit. A refused request of at least a pixel is genuinely blocked,
 * so the loop can stop and its remainder is discarded.
 */
export interface ScrollTracker<El> {
  scrollAxis(
    pointerId: PointerId,
    element: El,
    axis: 'x' | 'y',
    amount: number
  ): ScrollOutcome;
  resetAxis(pointerId: PointerId, element: El, axis: 'x' | 'y'): void;
  reset(pointerId: PointerId): void;
  clear(): void;
}

export function createScrollTracker<El>(
  scrollBy: () => PlatformCapabilities<El>['scrollBy']
): ScrollTracker<El> {
  const byPointer = new Map<PointerId, Map<El, Remainder>>();

  function remainderOf(pointerId: PointerId, element: El): Remainder {
    let byElement = byPointer.get(pointerId);
    if (!byElement) {
      byElement = new Map();
      byPointer.set(pointerId, byElement);
    }
    let remainder = byElement.get(element);
    if (!remainder) {
      remainder = { dx: 0, dy: 0 };
      byElement.set(element, remainder);
    }
    return remainder;
  }

  return {
    scrollAxis(pointerId, element, axis, amount) {
      if (amount === 0) {
        return 'blocked';
      }
      const remainder = remainderOf(pointerId, element);
      const value = axis === 'x' ? 'dx' : 'dy';
      const current = remainder[value];
      if (current !== 0 && Math.sign(current) !== Math.sign(amount)) {
        remainder[value] = 0;
      }
      remainder[value] += amount;
      const next = remainder[value];
      const moved =
        axis === 'x'
          ? scrollBy()(element, next, 0)
          : scrollBy()(element, 0, next);
      if (moved) {
        remainder[value] = 0;
        return 'moved';
      }
      if (Math.abs(next) >= 1) {
        remainder[value] = 0;
        return 'blocked';
      }
      return 'pending';
    },
    resetAxis(pointerId, element, axis) {
      const remainder = byPointer.get(pointerId)?.get(element);
      if (remainder) {
        remainder[axis === 'x' ? 'dx' : 'dy'] = 0;
      }
    },
    reset(pointerId) {
      byPointer.delete(pointerId);
    },
    clear() {
      byPointer.clear();
    },
  };
}
