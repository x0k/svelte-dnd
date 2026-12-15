import {
  draggables,
  moveDrag,
  operations,
  sourceOf,
  startDrag,
  stopDrag,
  subscribe,
  targetOf,
} from '../dnd.svelte.ts';
import { withDraggableBindings } from '../draggable-bindings.ts';
import { elementOf, isDisabled } from '../entities.svelte.ts';
import type { DndPlugin, Draggable, Droppable, Unsubscribe } from '../model.ts';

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
 * While a drag is active, keys are captured at the window (capture phase),
 * so arrows/Escape/drop keep working even if focus moves off the element
 * mid-drag; on finish, focus returns to the dragged element. Announcements
 * use the target's `aria-label`/text content when available.
 *
 * Everything here goes through the public plugin API — this sensor is
 * exactly what an external plugin could (and now does) build. All of this
 * lives in the opt-in plugin subpath: importing it is the only way the
 * keyboard/a11y code enters a bundle.
 */
export function keyboardSensor(options: KeyboardSensorOptions = {}): DndPlugin {
  const step = options.step ?? 24;
  const announceEnabled = options.announce ?? true;

  return (dnd): Unsubscribe => {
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

    function labelOf(
      id: string,
      entity: Draggable<unknown> | Droppable<unknown> | undefined
    ): string {
      const el = entity ? elementOf(entity) : undefined;
      const label =
        el?.getAttribute('aria-label')?.trim() ||
        el?.textContent?.trim().slice(0, 60);
      return label || id;
    }

    const offStart = subscribe(dnd, 'start', ({ op }) => {
      if (op.pointerId === KEYBOARD_POINTER_ID) {
        announce(`Picked up ${labelOf(op.sourceId, sourceOf(op))}`);
      }
    });
    const offOver = subscribe(dnd, 'over', ({ op, targetId }) => {
      if (op.pointerId === KEYBOARD_POINTER_ID) {
        announce(
          targetId ? `Over ${labelOf(targetId, targetOf(op))}` : 'No target'
        );
      }
    });
    const offFinish = subscribe(dnd, 'finish', ({ op, reason }) => {
      if (op.pointerId !== KEYBOARD_POINTER_ID) {
        return;
      }
      const wasActive = activeId === op.sourceId;
      if (wasActive) {
        activeId = undefined;
      }
      removeActiveListeners();
      announce(reason === 'drop' ? 'Dropped' : 'Cancelled');
      // Return focus to the dragged element (it may have been lost to a
      // live reorder/unmount during the drag).
      if (wasActive) {
        const el = elementOf(draggables(dnd).get(op.sourceId));
        if (el?.isConnected) {
          el.focus({ preventScroll: true });
        }
      }
    });

    // While a drag is active, keys are owned by the drag (capture phase at
    // the window) instead of whichever element happens to hold focus.
    function onActiveKeyDown(e: KeyboardEvent) {
      if (activeId === undefined) {
        return;
      }
      const key = e.key;
      const isPickKey = key === ' ' || key === 'Enter';

      if (key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        stopDrag(dnd, KEYBOARD_POINTER_ID, { canceled: true, event: e });
        return;
      }
      if (ARROWS.includes(key)) {
        e.preventDefault();
        e.stopPropagation();
        const delta = step * (e.shiftKey ? 4 : 1);
        if (key === 'ArrowLeft') activePoint.x -= delta;
        if (key === 'ArrowRight') activePoint.x += delta;
        if (key === 'ArrowUp') activePoint.y -= delta;
        if (key === 'ArrowDown') activePoint.y += delta;
        moveDrag(dnd, KEYBOARD_POINTER_ID, activePoint);
      } else if (isPickKey && !e.repeat) {
        e.preventDefault();
        e.stopPropagation();
        stopDrag(dnd, KEYBOARD_POINTER_ID, { event: e });
      }
    }

    function onActiveKeyUp(e: KeyboardEvent) {
      // Prevent Space/Enter activation of button-like elements mid-drag.
      if (activeId !== undefined && (e.key === ' ' || e.key === 'Enter')) {
        e.preventDefault();
      }
    }

    function removeActiveListeners() {
      if (typeof window === 'undefined') {
        return;
      }
      window.removeEventListener('keydown', onActiveKeyDown, {
        capture: true,
      });
      window.removeEventListener('keyup', onActiveKeyUp, { capture: true });
    }

    const offBindings = withDraggableBindings(dnd, (draggable, el) => {
      // Remember the exact attribute so cleanup can restore it precisely
      // (removing it entirely when it was absent, not leaving "-1").
      const hadTabIndex = el.hasAttribute('tabindex');
      const previousTabIndex = hadTabIndex ? el.getAttribute('tabindex') : null;
      const raisedTabIndex = !hadTabIndex || Number(previousTabIndex) < 0;
      if (raisedTabIndex) {
        el.tabIndex = 0;
      }

      // Pickup only: once a drag is active anywhere, the window capture
      // listener above owns all keys until `finish`.
      const onKeyDown = (e: KeyboardEvent) => {
        const isPickKey = e.key === ' ' || e.key === 'Enter';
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
        const op = startDrag(dnd, {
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
        if (operations(dnd).get(KEYBOARD_POINTER_ID) !== op) {
          // Vetoed by `beforeStart`: no operation, no active state.
          activeId = undefined;
          return;
        }
        window.addEventListener('keydown', onActiveKeyDown, {
          capture: true,
        });
        window.addEventListener('keyup', onActiveKeyUp, { capture: true });
      };

      el.addEventListener('keydown', onKeyDown);
      return () => {
        el.removeEventListener('keydown', onKeyDown);
        if (raisedTabIndex && el.tabIndex === 0) {
          if (hadTabIndex) {
            el.setAttribute('tabindex', previousTabIndex as string);
          } else {
            el.removeAttribute('tabindex');
          }
        }
        if (activeId === draggable.id) {
          stopDrag(dnd, KEYBOARD_POINTER_ID, { canceled: true });
        }
      };
    });

    return () => {
      offStart();
      offOver();
      offFinish();
      removeActiveListeners();
      offBindings();
      if (liveRegion) {
        liveRegion.remove();
        liveRegion = undefined;
      }
    };
  };
}
