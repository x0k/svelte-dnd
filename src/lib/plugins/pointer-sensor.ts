import { moveDrag, operations, startDrag, stopDrag } from '../dnd.svelte.ts';
import { withDraggableBindings } from '../draggable-bindings.ts';
import { handlesOf, isDisabled } from '../entities.svelte.ts';
import type { DndPlugin, Draggable, Unsubscribe } from '../model.ts';

export interface PointerSensorOptions {
  /** Distance in px the pointer must travel before the drag activates. @default 4 */
  threshold?: number;
  /**
   * Minimum ms the pointer must be held down before activation. Activation
   * happens on a timer once the delay elapses (if the threshold was already
   * crossed), not only on the next move. @default 0
   */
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
  '[contenteditable]:not([contenteditable="false"])',
];

const INPUT_SELECTOR =
  'input,textarea,select,option,[contenteditable]:not([contenteditable="false"])';

/**
 * Pointer sensor: binds `pointerdown` on every registered draggable element
 * (and its handle, if any), applies an activation threshold/delay, tracks
 * pointer movement on `window` (coalesced to one move per animation frame),
 * and cancels on Escape/contextmenu. Handles, interactive-element ignoring,
 * multi-pointer drags and click suppression after a drag are included.
 */
export function pointerSensor(options: PointerSensorOptions = {}): DndPlugin {
  const thresholdSq = (options.threshold ?? 4) ** 2;
  const delay = options.delay ?? 0;
  const interactiveSelector = (options.interactive ?? DEFAULT_INTERACTIVE).join(
    ','
  );

  return (dnd): Unsubscribe => {
    const activePointers = new Map<string, number>();
    // Pointer ids with a pending/active gesture on *any* draggable: a
    // pointerdown that bubbles through nested draggables must start only
    // the innermost one (pragmatic-drag-and-drop nested draggables),
    // while distinct pointers may still drag concurrently.
    const activePointerIds = new Set<number>();
    const activeDrags = new Set<() => void>();
    let suppressClickHandler: ((event: Event) => void) | undefined;
    let suppressClickTimer: ReturnType<typeof setTimeout> | undefined;

    function clearSuppressedClick() {
      if (suppressClickHandler) {
        window.removeEventListener('click', suppressClickHandler, {
          capture: true,
        });
        suppressClickHandler = undefined;
      }
      if (suppressClickTimer !== undefined) {
        clearTimeout(suppressClickTimer);
        suppressClickTimer = undefined;
      }
    }

    function suppressClick() {
      if (suppressClickHandler) {
        return;
      }
      suppressClickHandler = (event) => {
        clearSuppressedClick();
        event.stopImmediatePropagation();
        event.preventDefault();
      };
      window.addEventListener('click', suppressClickHandler, {
        capture: true,
      });
      // Bound the suppression: a real click follows its pointerup within
      // a frame or so, so anything later is an unrelated click that must
      // not be eaten. Also cleared by the plugin cleanup below.
      suppressClickTimer = setTimeout(clearSuppressedClick, 1000);
    }

    function onPointerDown(
      draggable: Draggable<unknown>,
      el: HTMLElement,
      e: PointerEvent
    ) {
      if (e.button !== 0 || !e.isPrimary || isDisabled(draggable)) {
        return;
      }
      if (activePointers.has(draggable.id)) {
        return;
      }

      const target = e.target;
      if (target instanceof Element && target.closest(INPUT_SELECTOR)) {
        return;
      }
      const handles = handlesOf(draggable);
      if (handles.size > 0) {
        let inHandle = false;
        if (target instanceof Node) {
          for (const handleEl of handles) {
            if (handleEl.contains(target)) {
              inHandle = true;
              break;
            }
          }
        }
        if (!inHandle) {
          return;
        }
      } else if (
        interactiveSelector &&
        target instanceof Element &&
        target.closest(interactiveSelector)
      ) {
        return;
      }

      if (activePointerIds.has(e.pointerId)) {
        return;
      }
      activePointerIds.add(e.pointerId);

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
      let lastX = startX;
      let lastY = startY;
      let pendingMove: PointerEvent | null = null;
      let rafId = 0;
      let delayTimer: ReturnType<typeof setTimeout> | undefined;

      const controller = new AbortController();
      const cleanup = () => {
        activeDrags.delete(cleanup);
        pendingMove = null;
        if (rafId) {
          cancelAnimationFrame(rafId);
          rafId = 0;
        }
        if (delayTimer !== undefined) {
          clearTimeout(delayTimer);
          delayTimer = undefined;
        }
        controller.abort();
        try {
          el.releasePointerCapture(pointerId);
        } catch {
          // Pointer capture may already be released.
        }
        if (activePointers.get(draggable.id) === pointerId) {
          activePointers.delete(draggable.id);
        }
        activePointerIds.delete(pointerId);
      };
      activeDrags.add(cleanup);

      const activate = (x: number, y: number): boolean => {
        started = true;
        const rect = el.getBoundingClientRect();
        const op = startDrag(dnd, {
          pointerId,
          sourceId: draggable.id,
          point: { x, y },
          shape: {
            left: rect.left,
            top: rect.top,
            width: rect.width,
            height: rect.height,
          },
        });
        if (operations(dnd).get(pointerId) !== op) {
          // Vetoed by a `beforeStart` subscriber: the op was never
          // registered, so tear this gesture down instead of tracking a
          // phantom drag.
          started = false;
          cleanup();
          return false;
        }
        return true;
      };

      const handleMove = (moveEvent: PointerEvent) => {
        lastX = moveEvent.clientX;
        lastY = moveEvent.clientY;
        if (!started) {
          if (delay > 0 && performance.now() - downAt < delay) {
            return;
          }
          const dx = moveEvent.clientX - startX;
          const dy = moveEvent.clientY - startY;
          if (dx * dx + dy * dy < thresholdSq) {
            return;
          }
          if (!activate(moveEvent.clientX, moveEvent.clientY)) {
            return;
          }
        }
        moveDrag(
          dnd,
          pointerId,
          { x: moveEvent.clientX, y: moveEvent.clientY },
          moveEvent
        );
      };

      const flushPendingMove = () => {
        const pending = pendingMove;
        pendingMove = null;
        if (rafId) {
          cancelAnimationFrame(rafId);
          rafId = 0;
        }
        if (pending) {
          handleMove(pending);
        }
      };

      if (delay > 0) {
        delayTimer = setTimeout(() => {
          delayTimer = undefined;
          if (started) {
            return;
          }
          const dx = lastX - startX;
          const dy = lastY - startY;
          if (dx * dx + dy * dy < thresholdSq) {
            return;
          }
          if (!activate(lastX, lastY)) {
            return;
          }
          if (pendingMove) {
            flushPendingMove();
          } else {
            moveDrag(dnd, pointerId, { x: lastX, y: lastY });
          }
        }, delay);
      }

      const onFrame = () => {
        rafId = 0;
        const pending = pendingMove;
        pendingMove = null;
        if (pending) {
          handleMove(pending);
        }
      };

      const onMove = (e: PointerEvent) => {
        if (e.pointerId !== pointerId) {
          return;
        }
        pendingMove = e;
        if (!rafId) {
          rafId = requestAnimationFrame(onFrame);
        }
      };

      const finish = (canceled: boolean, event?: Event) => {
        // A move that arrived before pointerup still counts: flush it
        // (it may activate) before stopping, mirroring event order. On
        // cancel the frame-queued move is discarded instead (dnd-kit
        // sensor-lifecycle): a pointercancel abandons the gesture, and
        // an Escape/contextmenu keypress must not activate a drag the
        // user is trying to abort.
        if (!canceled) {
          flushPendingMove();
        }
        const wasStarted = started;
        cleanup();
        if (wasStarted) {
          stopDrag(dnd, pointerId, { canceled, event });
          // Only a completed pointerup drop is followed by a click;
          // cancels (Escape/contextmenu/pointercancel) produce none.
          if (!canceled) {
            suppressClick();
          }
        }
      };

      window.addEventListener('pointermove', onMove, {
        signal: controller.signal,
      });
      window.addEventListener(
        'pointerup',
        (e) => {
          if (e.pointerId === pointerId) {
            finish(false, e);
          }
        },
        { signal: controller.signal }
      );
      window.addEventListener(
        'pointercancel',
        (e) => {
          if (e.pointerId === pointerId) {
            finish(true, e);
          }
        },
        { signal: controller.signal }
      );
      window.addEventListener(
        'keydown',
        (e) => {
          if (e.key === 'Escape') {
            finish(true);
          }
        },
        { signal: controller.signal }
      );
      window.addEventListener(
        'contextmenu',
        (e) => {
          e.preventDefault();
          finish(true, e);
        },
        { signal: controller.signal }
      );
    }

    const offBindings = withDraggableBindings(dnd, (draggable, el) => {
      const gestureTargets = [el];
      for (const handleEl of handlesOf(draggable)) {
        if (handleEl !== el) {
          gestureTargets.push(handleEl);
        }
      }
      const previousTouchActions = gestureTargets.map(
        (target) => target.style.touchAction
      );
      for (const target of gestureTargets) {
        target.style.touchAction = 'none';
      }
      const listener = (e: PointerEvent) => onPointerDown(draggable, el, e);
      // Bind handles directly: they may live outside the draggable's
      // subtree (a handle inside it bubbles to `el` as well; the
      // `activePointers` guard in `onPointerDown` dedupes that path).
      for (const target of gestureTargets) {
        target.addEventListener('pointerdown', listener);
      }
      return () => {
        for (const target of gestureTargets) {
          target.removeEventListener('pointerdown', listener);
        }
        // Restore only the values we set; leave consumer changes made
        // while bound untouched.
        for (let i = 0; i < gestureTargets.length; i++) {
          const target = gestureTargets[i];
          if (target.style.touchAction === 'none') {
            target.style.touchAction = previousTouchActions[i] ?? '';
          }
        }
      };
    });

    return () => {
      offBindings();
      clearSuppressedClick();
      for (const cleanup of [...activeDrags]) {
        cleanup();
      }
      activeDrags.clear();
    };
  };
}
