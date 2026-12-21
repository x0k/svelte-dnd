import {
  platformOf,
  refreshDrag,
  subscribe,
  type AnyPlatform,
  type Dnd,
  type NativeEvent,
  type PlatformCapabilities,
  type PlatformElement,
  type PointerId,
  type Unsubscribe,
} from '../core/index.ts';

/**
 * The platform operations drag-scroll retargeting requires: a global scroll
 * subscription and frame scheduling.
 */
export type DragScrollPlatform<Plat extends AnyPlatform> = Plat &
  Pick<
    PlatformCapabilities<PlatformElement<Plat>>,
    'onScroll' | 'requestFrame'
  >;

/** Generic drag-scroll plugin type (see `DndPlugin`). */
export type DragScrollPlugin = <Data, Plat extends AnyPlatform>(
  dnd: Dnd<Data, DragScrollPlatform<Plat>>
) => Unsubscribe;

/**
 * Drag scroll retargeting: while a drag is active, re-resolves targets when
 * the page or a container scrolls under the stationary pointer, coalesced to
 * one target pass per animation frame.
 *
 * Wheel forwarding over a covering dragged element is the separate
 * `dragScrollWheel` plugin.
 */
export function dragScroll(): DragScrollPlugin {
  return <Data, Plat extends AnyPlatform>(
    dnd: Dnd<Data, DragScrollPlatform<Plat>>
  ): Unsubscribe => {
    const platform = $derived(platformOf(dnd));
    const activePointers = new Set<PointerId>();
    let offScroll: Unsubscribe | undefined;
    let cancelFrame: Unsubscribe | undefined;
    let hasPendingScrollEvent = false;
    let pendingScrollEvent: NativeEvent;

    function stopListening() {
      offScroll?.();
      offScroll = undefined;
      cancelFrame?.();
      cancelFrame = undefined;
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
        if (cancelFrame) {
          return;
        }
        cancelFrame = platform.requestFrame(() => {
          cancelFrame = undefined;
          if (!hasPendingScrollEvent) {
            return;
          }
          hasPendingScrollEvent = false;
          const scrollEvent = pendingScrollEvent;
          pendingScrollEvent = undefined;
          for (const pointerId of [...activePointers]) {
            refreshDrag(dnd, pointerId, scrollEvent);
          }
        });
      });
    }

    function removeOperation(pointerId: PointerId) {
      activePointers.delete(pointerId);
      if (activePointers.size === 0) {
        stopListening();
      }
    }

    const offStart = subscribe(dnd, 'start', ({ op }) => {
      activePointers.add(op.pointerId);
      startListening();
    });
    const offFinish = subscribe(dnd, 'finish', ({ op }) => {
      removeOperation(op.pointerId);
    });

    return () => {
      offStart();
      offFinish();
      activePointers.clear();
      stopListening();
    };
  };
}
