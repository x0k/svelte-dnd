import {
  draggables,
  moveDrag,
  startDrag,
  stopDrag,
  subscribe,
  subscribeRegistry,
} from '../dnd.svelte.ts';
import { element, isDisabled } from '../entities.svelte.ts';
import type { DndPlugin, Draggable, Unsubscribe } from '../model.ts';

export interface KeyboardSensorOptions {
  /** Pixels per arrow-press (×4 with Shift). @default 24 */
  step?: number;
  /** Announce pick-up/over/drop through a polite live region. @default true */
  announce?: boolean;
}

/** Synthetic pointer id for keyboard-driven operations (one at a time). */
const KEYBOARD_POINTER_ID = -1;

const ARROWS = ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'];

/**
 * Keyboard sensor: focus a draggable, press Space/Enter to pick it up,
 * move it with the arrow keys (±step, Shift = ×4), press Space/Enter to
 * drop and Escape to cancel. Screen-reader announcements are emitted
 * through a polite live region unless `announce: false`.
 *
 * Everything here goes through the public plugin API — this sensor is
 * exactly what an external plugin could (and now does) build.
 */
export function keyboardSensor(options: KeyboardSensorOptions = {}): DndPlugin {
  const step = options.step ?? 24;
  const announceEnabled = options.announce ?? true;

  return (dnd): Unsubscribe => {
    const bound = new Map<string, () => void>();
    const boundEls = new Map<string, HTMLElement>();
    let activeId: string | undefined;
    let activePoint = { x: 0, y: 0 };
    let liveRegion: HTMLElement | undefined;

    function announce(message: string) {
      if (!announceEnabled || typeof document === 'undefined') {
        return;
      }
      liveRegion ??= (() => {
        const region = document.createElement('div');
        region.setAttribute('aria-live', 'polite');
        region.setAttribute('aria-atomic', 'true');
        region.style.cssText =
          'position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0);white-space:nowrap;';
        document.body.append(region);
        return region;
      })();
      liveRegion.textContent = message;
    }

    const offStart = subscribe(dnd, 'start', ({ op }) => {
      if (op.pointerId === KEYBOARD_POINTER_ID) {
        announce(`Picked up ${op.sourceId}`);
      }
    });
    const offOver = subscribe(dnd, 'over', ({ op, targetId }) => {
      if (op.pointerId === KEYBOARD_POINTER_ID) {
        announce(targetId ? `Over ${targetId}` : 'No target');
      }
    });
    const offFinish = subscribe(dnd, 'finish', ({ op, reason }) => {
      if (op.pointerId !== KEYBOARD_POINTER_ID) {
        return;
      }
      if (activeId === op.sourceId) {
        activeId = undefined;
      }
      announce(reason === 'drop' ? 'Dropped' : 'Cancelled');
    });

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
      const previousTabIndex = el.tabIndex;
      if (previousTabIndex < 0) {
        el.tabIndex = 0;
      }

      const onKeyDown = (e: KeyboardEvent) => {
        const key = e.key;
        const isPickKey = key === ' ' || key === 'Enter';

        if (key === 'Escape') {
          if (activeId === draggable.id) {
            e.preventDefault();
            stopDrag(dnd, KEYBOARD_POINTER_ID, { canceled: true, event: e });
          }
          return;
        }

        if (activeId !== draggable.id) {
          if (
            !isPickKey ||
            e.repeat ||
            activeId !== undefined ||
            isDisabled(draggable)
          ) {
            return;
          }
          e.preventDefault();
          const rect = el.getBoundingClientRect();
          activePoint = {
            x: rect.left + rect.width / 2,
            y: rect.top + rect.height / 2,
          };
          activeId = draggable.id;
          startDrag(dnd, {
            pointerId: KEYBOARD_POINTER_ID,
            sourceId: draggable.id,
            point: activePoint,
            shape: {
              left: rect.left,
              top: rect.top,
              width: rect.width,
              height: rect.height,
            },
          });
          return;
        }

        if (ARROWS.includes(key)) {
          e.preventDefault();
          const delta = step * (e.shiftKey ? 4 : 1);
          if (key === 'ArrowLeft') activePoint.x -= delta;
          if (key === 'ArrowRight') activePoint.x += delta;
          if (key === 'ArrowUp') activePoint.y -= delta;
          if (key === 'ArrowDown') activePoint.y += delta;
          moveDrag(
            dnd,
            KEYBOARD_POINTER_ID,
            activePoint,
            new PointerEvent('pointermove', {
              clientX: activePoint.x,
              clientY: activePoint.y,
              bubbles: true,
              isPrimary: true,
              pointerId: KEYBOARD_POINTER_ID,
            })
          );
        } else if (isPickKey && !e.repeat) {
          e.preventDefault();
          stopDrag(dnd, KEYBOARD_POINTER_ID, { event: e });
        }
      };

      const onKeyUp = (e: KeyboardEvent) => {
        // Prevent Space/Enter activation of button-like elements.
        if (activeId === draggable.id && (e.key === ' ' || e.key === 'Enter')) {
          e.preventDefault();
        }
      };

      el.addEventListener('keydown', onKeyDown);
      el.addEventListener('keyup', onKeyUp);
      boundEls.set(draggable.id, el);
      bound.set(draggable.id, () => {
        el.removeEventListener('keydown', onKeyDown);
        el.removeEventListener('keyup', onKeyUp);
        el.tabIndex = previousTabIndex;
        if (activeId === draggable.id) {
          stopDrag(dnd, KEYBOARD_POINTER_ID, { canceled: true });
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
      offStart();
      offOver();
      offFinish();
      for (const cleanup of bound.values()) {
        cleanup();
      }
      bound.clear();
      boundEls.clear();
      liveRegion?.remove();
      liveRegion = undefined;
    };
  };
}
