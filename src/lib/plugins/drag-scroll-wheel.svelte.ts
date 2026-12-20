import {
  elementOf,
  platformOf,
  sourceOf,
  subscribe,
  type AnyPlatform,
  type Dnd,
  type PlatformCapabilities,
  type PlatformElement,
  type PointerId,
  type Unsubscribe,
  type WheelGesture,
} from '../core/index.ts';

// Wheel events report line deltas in Firefox; convert to pixels.
const WHEEL_LINE_HEIGHT_PX = 16;

/**
 * The platform operations drag-scroll wheel forwarding requires: wheel
 * subscriptions, hit-testing, scrollable-ancestor lookup, scrolling,
 * scroll-offset reads, root-scroller lookup and containment.
 */
export type DragScrollWheelPlatform<Plat extends AnyPlatform> = Plat &
  Pick<
    PlatformCapabilities<PlatformElement<Plat>>,
    | 'onWheel'
    | 'elementsFromPoint'
    | 'scrollableAncestorsOf'
    | 'scrollBy'
    | 'scrollOffsetOf'
    | 'scrollingElement'
    | 'contains'
  >;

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
    const platform = $derived(platformOf(dnd));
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
      let remainingX = gesture.deltaX;
      let remainingY = gesture.deltaY;
      let consumed = false;
      // Scroll one axis and return the pixel distance actually consumed.
      const scrollAxis = (scroller: El, axis: 'x' | 'y', amount: number) => {
        if (amount === 0) {
          return 0;
        }
        const before = platform.scrollOffsetOf(scroller);
        const moved =
          axis === 'x'
            ? platform.scrollBy(scroller, amount, 0)
            : platform.scrollBy(scroller, 0, amount);
        if (!moved) {
          return 0;
        }
        const after = platform.scrollOffsetOf(scroller);
        const delta =
          (axis === 'x' ? after.x - before.x : after.y - before.y) *
          Math.sign(amount);
        // Treat an unchanged or reverse movement as no consumption; otherwise
        // consume no more than requested.
        return delta > 0
          ? Math.min(delta, Math.abs(amount)) * Math.sign(amount)
          : 0;
      };
      const consumeScroller = (scroller: El): boolean => {
        let scaleX = 1;
        let scaleY = 1;
        if (gesture.deltaMode === 1) {
          scaleX = scaleY = WHEEL_LINE_HEIGHT_PX;
        } else if (gesture.deltaMode === 2) {
          const rect = platform.rectOf(scroller);
          scaleX = rect.width;
          scaleY = rect.height;
        }
        // Scroll each axis independently so a container that can only move
        // vertically leaves the horizontal delta for an outer scroller.
        if (remainingX !== 0) {
          const dx = remainingX * scaleX;
          const moved = scrollAxis(scroller, 'x', dx);
          if (moved !== 0) {
            consumed = true;
            remainingX -= moved / scaleX;
            if (Math.abs(remainingX) < 1e-6) {
              remainingX = 0;
            }
          }
        }
        if (remainingY !== 0) {
          const dy = remainingY * scaleY;
          const moved = scrollAxis(scroller, 'y', dy);
          if (moved !== 0) {
            consumed = true;
            remainingY -= moved / scaleY;
            if (Math.abs(remainingY) < 1e-6) {
              remainingY = 0;
            }
          }
        }
        return remainingX === 0 && remainingY === 0;
      };
      const scrollers = platform.scrollableAncestorsOf(below);
      for (const scroller of scrollers) {
        if (consumeScroller(scroller)) {
          break;
        }
      }
      // If an inner container moved but could only take part of the delta,
      // forward what remains to the root scroller before preventDefault
      // suppresses the browser's own chaining.
      if (consumed && (remainingX !== 0 || remainingY !== 0)) {
        const rootScroller = platform.scrollingElement();
        if (rootScroller && !scrollers.includes(rootScroller)) {
          consumeScroller(rootScroller);
        }
      }
      if (consumed) {
        gesture.preventDefault();
        return;
      }
      // No container moved: let the browser handle the document.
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
