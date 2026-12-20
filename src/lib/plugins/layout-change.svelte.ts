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
 * The platform operation layout-change tracking requires: a subscription
 * for resize and DOM-mutation notifications.
 */
export type LayoutChangePlatform<Plat extends AnyPlatform> = Plat &
  Pick<PlatformCapabilities<PlatformElement<Plat>>, 'onLayoutChange'>;

/** Generic layout-change plugin type (see `DndPlugin`). */
export type LayoutChangePlugin = <Data, Plat extends AnyPlatform>(
  dnd: Dnd<Data, LayoutChangePlatform<Plat>>
) => Unsubscribe;

/**
 * Layout-change retargeting: while a drag is active, re-resolves targets
 * when resize or DOM mutations may change layout under the stationary
 * pointer, coalesced to one target pass per animation frame.
 */
export function layoutChange(): LayoutChangePlugin {
  return <Data, Plat extends AnyPlatform>(
    dnd: Dnd<Data, LayoutChangePlatform<Plat>>
  ): Unsubscribe => {
    const platform = $derived(platformOf(dnd));
    const activePointers = new Set<PointerId>();
    let offLayout: Unsubscribe | undefined;
    let rafId = 0;
    let hasPending = false;
    let pendingEvent: NativeEvent;

    function stopListening() {
      offLayout?.();
      offLayout = undefined;
      if (rafId) {
        cancelAnimationFrame(rafId);
        rafId = 0;
      }
      hasPending = false;
      pendingEvent = undefined;
    }

    function startListening() {
      if (offLayout) {
        return;
      }
      offLayout = platform.onLayoutChange((gesture) => {
        pendingEvent = gesture.nativeEvent;
        hasPending = true;
        if (rafId) {
          return;
        }
        rafId = requestAnimationFrame(() => {
          rafId = 0;
          if (!hasPending) {
            return;
          }
          hasPending = false;
          const event = pendingEvent;
          pendingEvent = undefined;
          for (const pointerId of [...activePointers]) {
            refreshDrag(dnd, pointerId, event);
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
