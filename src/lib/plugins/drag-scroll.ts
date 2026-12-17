import {
  elementOf,
  platformOf,
  refreshDrag,
  sourceOf,
  subscribe,
  type AnyPlatform,
  type ContainmentCapabilities,
  type Dnd,
  type NativeEvent,
  type PlatformElement,
  type PointerId,
  type ScrollEventCapabilities,
  type Unsubscribe,
  type WheelEventCapabilities,
  type WheelGesture,
  type WheelScrollCapabilities,
} from '../core/index.ts';

// Wheel events report line deltas in Firefox; convert to pixels.
const WHEEL_LINE_HEIGHT_PX = 16;

/**
 * The platform capabilities drag scroll requires: scroll/wheel
 * subscriptions, wheel hit-testing/scrolling and containment.
 */
export type DragScrollPlatform<Plat extends AnyPlatform> = Plat &
  ScrollEventCapabilities &
  WheelEventCapabilities<PlatformElement<Plat>> &
  WheelScrollCapabilities<PlatformElement<Plat>> &
  ContainmentCapabilities<PlatformElement<Plat>>;

/** Generic drag-scroll plugin type (see `DndPlugin`). */
export type DragScrollPlugin = <Data, Plat extends AnyPlatform>(
  dnd: Dnd<Data, DragScrollPlatform<Plat>>
) => Unsubscribe;

/**
 * Drag scroll: while a drag is active, re-resolves targets when the page or
 * a container scrolls under the stationary pointer (coalesced per frame),
 * and forwards wheel deltas over a covering dragged element to the
 * scrollable container below. Pinch zoom and unrelated wheel events are
 * left to the browser.
 */
export function dragScroll(): DragScrollPlugin {
  return <Data, Plat extends AnyPlatform>(
    dnd: Dnd<Data, DragScrollPlatform<Plat>>
  ): Unsubscribe => {
    type El = PlatformElement<Plat>;
    const platform = platformOf(dnd);
    const activeSources = new Map<PointerId, El | undefined>();
    let offScroll: Unsubscribe | undefined;
    let offWheel: Unsubscribe | undefined;
    let scrollRafId = 0;
    let hasPendingScrollEvent = false;
    let pendingScrollEvent: NativeEvent;

    function stopListening() {
      offScroll?.();
      offScroll = undefined;
      offWheel?.();
      offWheel = undefined;
      if (scrollRafId) {
        cancelAnimationFrame(scrollRafId);
        scrollRafId = 0;
      }
      hasPendingScrollEvent = false;
      pendingScrollEvent = undefined;
    }

    function startListening() {
      if (offScroll) {
        return;
      }
      offScroll = platform.onScroll((event) => {
        pendingScrollEvent = event.nativeEvent;
        hasPendingScrollEvent = true;
        if (scrollRafId) {
          return;
        }
        scrollRafId = requestAnimationFrame(() => {
          scrollRafId = 0;
          if (!hasPendingScrollEvent) {
            return;
          }
          hasPendingScrollEvent = false;
          const scrollEvent = pendingScrollEvent;
          pendingScrollEvent = undefined;
          for (const pointerId of [...activeSources.keys()]) {
            refreshDrag(dnd, pointerId, scrollEvent);
          }
        });
      });
      offWheel = platform.onWheel(handleWheel);
    }

    function isInsideActiveSource(candidate: El): boolean {
      for (const sourceEl of activeSources.values()) {
        if (sourceEl !== undefined && platform.contains(sourceEl, candidate)) {
          return true;
        }
      }
      return false;
    }

    function handleWheel(gesture: WheelGesture<El>) {
      // Pinch zoom arrives as ctrlKey wheel events; leave those to the browser.
      if (gesture.ctrlKey) {
        return;
      }
      if (gesture.deltaX === 0 && gesture.deltaY === 0) {
        return;
      }
      if (!gesture.target || !isInsideActiveSource(gesture.target)) {
        return;
      }
      // The dragged element covers the pointer, so find the topmost content
      // below it and scroll the nearest container that can move this way.
      let below: El | undefined;
      for (const candidate of platform.elementsFromPoint(gesture.point)) {
        if (!isInsideActiveSource(candidate)) {
          below = candidate;
          break;
        }
      }
      if (!below) {
        return;
      }
      for (const scroller of platform.scrollableAncestorsOf(below)) {
        let dx = gesture.deltaX;
        let dy = gesture.deltaY;
        if (gesture.deltaMode === 1) {
          dx *= WHEEL_LINE_HEIGHT_PX;
          dy *= WHEEL_LINE_HEIGHT_PX;
        } else if (gesture.deltaMode === 2) {
          const rect = platform.rectOf(scroller);
          dx = Math.sign(dx) * rect.width;
          dy = Math.sign(dy) * rect.height;
        }
        if (dx === 0 && dy === 0) {
          continue;
        }
        if (platform.scrollBy(scroller, dx, dy)) {
          gesture.preventDefault();
          return;
        }
      }
      // No inner container moved: let the browser handle the document.
    }

    function removeOperation(pointerId: PointerId) {
      activeSources.delete(pointerId);
      if (activeSources.size === 0) {
        stopListening();
      }
    }

    const offStart = subscribe(dnd, 'start', ({ op }) => {
      const source = sourceOf(op);
      activeSources.set(op.pointerId, source && elementOf(source));
      startListening();
    });
    const offFinish = subscribe(dnd, 'finish', ({ op }) => {
      removeOperation(op.pointerId);
    });

    return () => {
      offStart();
      offFinish();
      activeSources.clear();
      stopListening();
    };
  };
}
