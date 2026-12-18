import {
  elementOf,
  platformOf,
  sourceOf,
  subscribe,
  type AnyPlatform,
  type ContainmentCapabilities,
  type Dnd,
  type PlatformElement,
  type PointerId,
  type Unsubscribe,
  type WheelEventCapabilities,
  type WheelGesture,
  type WheelScrollCapabilities,
} from '../core/index.ts';

// Wheel events report line deltas in Firefox; convert to pixels.
const WHEEL_LINE_HEIGHT_PX = 16;

/**
 * The platform capabilities drag-scroll wheel forwarding requires: wheel
 * subscriptions, wheel hit-testing/scrolling and containment.
 */
export type DragScrollWheelPlatform<Plat extends AnyPlatform> = Plat &
  WheelEventCapabilities<PlatformElement<Plat>> &
  WheelScrollCapabilities<PlatformElement<Plat>> &
  ContainmentCapabilities<PlatformElement<Plat>>;

/** Generic drag-scroll wheel plugin type (see `DndPlugin`). */
export type DragScrollWheelPlugin = <Data, Plat extends AnyPlatform>(
  dnd: Dnd<Data, DragScrollWheelPlatform<Plat>>
) => Unsubscribe;

/**
 * Drag scroll wheel forwarding: while a drag is active, forwards wheel deltas
 * over a covering dragged element to the scrollable container below. Pinch
 * zoom and unrelated wheel events are left to the browser.
 *
 * Scroll-event retargeting is the separate `dragScroll` plugin.
 */
export function dragScrollWheel(): DragScrollWheelPlugin {
  return <Data, Plat extends AnyPlatform>(
    dnd: Dnd<Data, DragScrollWheelPlatform<Plat>>
  ): Unsubscribe => {
    type El = PlatformElement<Plat>;
    const platform = platformOf(dnd);
    const activeSources = new Map<PointerId, El | undefined>();
    let offWheel: Unsubscribe | undefined;

    function stopListening() {
      offWheel?.();
      offWheel = undefined;
    }

    function startListening() {
      if (offWheel) {
        return;
      }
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
