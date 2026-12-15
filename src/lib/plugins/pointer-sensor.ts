import {
  draggables,
  moveDrag,
  startDrag,
  stopDrag,
  subscribeRegistry,
} from '../dnd.svelte.ts';
import { element, handle, isDisabled } from '../entities.svelte.ts';
import type { DndPlugin, Draggable, Unsubscribe } from '../model.ts';

export interface PointerSensorOptions {
  /** Distance in px the pointer must travel before the drag activates. @default 4 */
  threshold?: number;
  /** Minimum ms the pointer must be held down before activation. @default 0 */
  delay?: number;
  /**
   * Selectors matching interactive elements that should not start a drag
   * (only consulted when the draggable has no handle).
   */
  interactive?: string[];
}

const DEFAULT_INTERACTIVE = [
  'button',
  'input',
  'textarea',
  'select',
  'option',
  'a[href]',
  'label',
  '[contenteditable]',
];

const INPUT_SELECTORS = [
  'input',
  'textarea',
  'select',
  'option',
  '[contenteditable]',
];

/**
 * Pointer sensor: binds `pointerdown` on every registered draggable element
 * (and its handle, if any), applies an activation threshold, tracks pointer
 * movement on `window`, and cancels on Escape/contextmenu. Handles,
 * interactive-element ignoring, multi-pointer drags and click suppression
 * after a drag are included.
 */
export function pointerSensor(options: PointerSensorOptions = {}): DndPlugin {
  const thresholdSq = (options.threshold ?? 4) ** 2;
  const delay = options.delay ?? 0;
  const interactive = options.interactive ?? DEFAULT_INTERACTIVE;

  return (dnd): Unsubscribe => {
    const bound = new Map<string, () => void>();
    const boundEls = new Map<string, HTMLElement>();
    const activePointers = new Map<string, number>();
    const activeDrags = new Set<() => void>();
    let clickSuppressionPending = false;

    function suppressClick() {
      if (clickSuppressionPending) {
        return;
      }
      clickSuppressionPending = true;
      window.addEventListener(
        'click',
        (e) => {
          clickSuppressionPending = false;
          e.stopImmediatePropagation();
          e.preventDefault();
        },
        { once: true, capture: true }
      );
    }

    function onPointerDown(draggable: Draggable<unknown>, e: PointerEvent) {
      if (e.button !== 0 || !e.isPrimary || isDisabled(draggable)) {
        return;
      }

      const el = element(draggable);
      if (!el) {
        return;
      }
      if (activePointers.has(draggable.id)) {
        return;
      }

      const target = e.target;
      if (
        target instanceof Element &&
        INPUT_SELECTORS.some((selector) => target.closest(selector))
      ) {
        return;
      }
      const handleEl = handle(draggable);
      if (handleEl) {
        if (!(target instanceof Node && handleEl.contains(target))) {
          return;
        }
      } else if (
        target instanceof Element &&
        interactive.some((selector) => target.closest(selector))
      ) {
        return;
      }

      e.preventDefault();

      try {
        el.setPointerCapture(e.pointerId);
      } catch {
        // Synthetic events in tests may reference unknown pointers.
      }

      activePointers.set(draggable.id, e.pointerId);

      const pointerId = e.pointerId;
      const startX = e.clientX;
      const startY = e.clientY;
      const downAt = performance.now();
      let started = false;

      const controller = new AbortController();
      const cleanup = () => {
        activeDrags.delete(cleanup);
        controller.abort();
        try {
          el.releasePointerCapture(pointerId);
        } catch {
          // Pointer capture may already be released.
        }
        if (activePointers.get(draggable.id) === pointerId) {
          activePointers.delete(draggable.id);
        }
      };
      activeDrags.add(cleanup);

      const activate = (e: PointerEvent) => {
        started = true;
        const rect = el.getBoundingClientRect();
        startDrag(dnd, {
          pointerId,
          sourceId: draggable.id,
          point: { x: e.clientX, y: e.clientY },
          shape: {
            left: rect.left,
            top: rect.top,
            width: rect.width,
            height: rect.height,
          },
        });
      };

      const onMove = (e: PointerEvent) => {
        if (e.pointerId !== pointerId) {
          return;
        }
        if (!started) {
          if (delay > 0 && performance.now() - downAt < delay) {
            return;
          }
          const dx = e.clientX - startX;
          const dy = e.clientY - startY;
          if (dx * dx + dy * dy < thresholdSq) {
            return;
          }
          activate(e);
        }
        moveDrag(dnd, pointerId, { x: e.clientX, y: e.clientY }, e);
      };

      const finish = (canceled: boolean, event?: Event) => {
        cleanup();
        if (started) {
          stopDrag(dnd, pointerId, { canceled, event });
          suppressClick();
        }
      };

      const onUp = (e: PointerEvent) => {
        if (e.pointerId === pointerId) {
          finish(false, e);
        }
      };

      const onCancel = (e: PointerEvent) => {
        if (e.pointerId === pointerId) {
          finish(true, e);
        }
      };

      const onKeyDown = (e: KeyboardEvent) => {
        if (e.key === 'Escape') {
          finish(true);
        }
      };

      const onContextMenu = (e: MouseEvent) => {
        e.preventDefault();
        finish(true, e);
      };

      window.addEventListener('pointermove', onMove, {
        signal: controller.signal,
      });
      window.addEventListener('pointerup', onUp, {
        signal: controller.signal,
      });
      window.addEventListener('pointercancel', onCancel, {
        signal: controller.signal,
      });
      window.addEventListener('keydown', onKeyDown, {
        signal: controller.signal,
      });
      window.addEventListener('contextmenu', onContextMenu, {
        signal: controller.signal,
      });
    }

    function bind(draggable: Draggable<unknown>) {
      const el = element(draggable);
      if (!el) {
        return;
      }
      if (bound.has(draggable.id)) {
        // Already bound: keep it only if still bound to the current
        // element (a replacement node may have attached).
        if (boundEls.get(draggable.id) === el) {
          return;
        }
        unbind(draggable.id);
      }
      const gestureTarget = handle(draggable) ?? el;
      const previousTouchAction = gestureTarget.style.touchAction;
      gestureTarget.style.touchAction = 'none';
      if (gestureTarget !== el) {
        el.style.touchAction = 'none';
      }
      const listener = (e: PointerEvent) => onPointerDown(draggable, e);
      el.addEventListener('pointerdown', listener);
      boundEls.set(draggable.id, el);
      bound.set(draggable.id, () => {
        el.removeEventListener('pointerdown', listener);
        gestureTarget.style.touchAction = previousTouchAction;
        if (gestureTarget !== el) {
          el.style.touchAction = '';
        }
      });
    }

    function unbind(id: string) {
      const cleanup = bound.get(id);
      if (!cleanup) {
        return;
      }
      bound.delete(id);
      boundEls.delete(id);
      cleanup();
    }

    for (const draggable of draggables(dnd).values()) {
      bind(draggable);
    }

    const unsubscribeRegistry = subscribeRegistry(dnd, (event) => {
      if (event.type !== 'draggable') {
        return;
      }
      if (event.added) {
        bind(event.entity);
      } else {
        unbind(event.entity.id);
      }
    });

    return () => {
      unsubscribeRegistry();
      for (const cleanup of activeDrags) {
        cleanup();
      }
      activeDrags.clear();
      for (const cleanup of bound.values()) {
        cleanup();
      }
      bound.clear();
      boundEls.clear();
    };
  };
}
