import {
  moveDrag,
  operations,
  platformOf,
  startDrag,
  stopDrag,
} from '../dnd.svelte.ts';
import { withDraggableBindings } from '../draggable-bindings.ts';
import { handlesOf, isDisabled } from '../entities.svelte.ts';
import type {
  ActivationCapabilities,
  AnyPlatform,
  ContainmentCapabilities,
  Dnd,
  Draggable,
  GlobalPointerCapabilities,
  KeyDownCapabilities,
  NativeEvent,
  PlatformElement,
  PointerCaptureCapabilities,
  PointerDownCapabilities,
  PointerGesture,
  SelectorCapabilities,
  TouchActionCapabilities,
  Unsubscribe,
  UserSelectCapabilities,
} from '../model.ts';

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

// A pointerup-generated compatibility click can be dispatched after a
// zero-delay timer has already run, so keep suppression in place for a
// short bounded window rather than expiring on the next task.
const CLICK_SUPPRESSION_MS = 100;

/**
 * The platform capabilities the pointer sensor requires: the core
 * `Platform` plus the pointer/key capability groups it uses — subscribing
 * to pointer/key/click/contextmenu gestures, selector matching (`closest`/
 * `contains`), pointer capture, `touch-action` and `user-select`. The
 * plugin composes this requirement itself from the primitive groups in
 * `model.ts`, so the sensor is platform-independent given an adapter (the
 * DOM adapter in `platforms/dom` provides them). Carried by the plugin
 * type (`PointerSensorPlugin` below).
 */
export type PointerSensorPlatform<Plat extends AnyPlatform> = Plat &
  PointerDownCapabilities<PlatformElement<Plat>> &
  GlobalPointerCapabilities<PlatformElement<Plat>> &
  ActivationCapabilities &
  SelectorCapabilities<PlatformElement<Plat>> &
  ContainmentCapabilities<PlatformElement<Plat>> &
  PointerCaptureCapabilities<PlatformElement<Plat>> &
  TouchActionCapabilities<PlatformElement<Plat>> &
  UserSelectCapabilities<PlatformElement<Plat>> &
  KeyDownCapabilities<PlatformElement<Plat>>;

/**
 * The pointer sensor plugin type: generic over the context's payload
 * and platform, constrained to platforms satisfying
 * `PointerSensorPlatform`. A generic plugin instantiates at the
 * `createDnd` plugins position (`DndPlugin<Data, Plat>`), so an
 * instance can be created and stored before any context exists:
 * `const sensor = pointerSensor()` usable with any suitable platform.
 */
export type PointerSensorPlugin = <Data, Plat extends AnyPlatform>(
  dnd: Dnd<Data, PointerSensorPlatform<Plat>>
) => Unsubscribe;

/**
 * Pointer sensor: binds `pointerdown` on every registered draggable element
 * (and its handle, if any), applies an activation threshold/delay, tracks
 * pointer movement globally (coalesced to one move per animation frame),
 * and cancels on Escape/contextmenu. Handles, interactive-element ignoring,
 * multi-pointer drags and click suppression after a drag are included.
 */
export function pointerSensor(
  options: PointerSensorOptions = {}
): PointerSensorPlugin {
  const thresholdSq = (options.threshold ?? 4) ** 2;
  const delay = options.delay ?? 0;
  const interactiveSelector = (options.interactive ?? DEFAULT_INTERACTIVE).join(
    ','
  );

  return <Data, Plat extends AnyPlatform>(
    dnd: Dnd<Data, PointerSensorPlatform<Plat>>
  ): Unsubscribe => {
    type El = PlatformElement<Plat>;
    const platform = platformOf(dnd);
    const activePointers = new Map<string, number>();
    // Pointer ids with a pending/active gesture on *any* draggable: a
    // pointerdown that bubbles through nested draggables must start only
    // the innermost one (pragmatic-drag-and-drop nested draggables),
    // while distinct pointers may still drag concurrently.
    const activePointerIds = new Set<number>();
    const activeDrags = new Set<() => void>();
    let suppressClickOff: Unsubscribe | undefined;
    let suppressClickTimer: ReturnType<typeof setTimeout> | undefined;

    function clearSuppressedClick() {
      suppressClickOff?.();
      suppressClickOff = undefined;
      if (suppressClickTimer !== undefined) {
        clearTimeout(suppressClickTimer);
        suppressClickTimer = undefined;
      }
    }

    function suppressClick() {
      if (suppressClickOff) {
        return;
      }
      suppressClickOff = platform.onClick(
        (event) => {
          clearSuppressedClick();
          event.stopImmediatePropagation();
          event.preventDefault();
        },
        { capture: true }
      );
      // The click generated by a pointerup may be dispatched in a later
      // task than a zero-delay timer, so keep the one-shot suppression
      // bounded by a short window instead: the generated click is caught,
      // while a later unrelated click passes. Also cleared by the plugin
      // cleanup below.
      suppressClickTimer = setTimeout(
        clearSuppressedClick,
        CLICK_SUPPRESSION_MS
      );
    }

    function onPointerDown(
      draggable: Draggable<unknown, Data, Plat>,
      el: El,
      e: PointerGesture<El>
    ) {
      if (e.button !== 0 || !e.isPrimary || isDisabled(draggable)) {
        return;
      }
      if (activePointers.has(draggable.id)) {
        return;
      }

      const target = e.target;
      if (target && platform.closest(target, INPUT_SELECTOR)) {
        return;
      }
      const handles = handlesOf(draggable);
      if (handles.size > 0) {
        let inHandle = false;
        if (target) {
          for (const handleEl of handles) {
            if (platform.contains(handleEl, target)) {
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
        target &&
        platform.closest(target, interactiveSelector)
      ) {
        return;
      }

      if (activePointerIds.has(e.pointerId)) {
        return;
      }
      activePointerIds.add(e.pointerId);

      platform.capturePointer(el, e.pointerId);

      activePointers.set(draggable.id, e.pointerId);

      const pointerId = e.pointerId;
      const startX = e.point.x;
      const startY = e.point.y;
      const downAt = performance.now();
      let started = false;
      let lastX = startX;
      let lastY = startY;
      let pendingMove: PointerGesture<El> | null = null;
      let rafId = 0;
      let delayTimer: ReturnType<typeof setTimeout> | undefined;
      const offs: Unsubscribe[] = [];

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
        for (const off of offs.splice(0)) {
          off();
        }
        platform.releasePointerCapture(el, pointerId);
        if (activePointers.get(draggable.id) === pointerId) {
          activePointers.delete(draggable.id);
        }
        activePointerIds.delete(pointerId);
      };
      activeDrags.add(cleanup);

      const activate = (x: number, y: number): boolean => {
        started = true;
        const rect = platform.rectOf(el);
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

      const handleMove = (moveEvent: PointerGesture<El>) => {
        lastX = moveEvent.point.x;
        lastY = moveEvent.point.y;
        if (!started) {
          if (delay > 0 && performance.now() - downAt < delay) {
            return;
          }
          const dx = moveEvent.point.x - startX;
          const dy = moveEvent.point.y - startY;
          if (dx * dx + dy * dy < thresholdSq) {
            return;
          }
          if (!activate(moveEvent.point.x, moveEvent.point.y)) {
            return;
          }
        }
        moveDrag(dnd, pointerId, moveEvent.point, moveEvent.nativeEvent);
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

      const onMove = (e: PointerGesture<El>) => {
        if (e.pointerId !== pointerId) {
          return;
        }
        pendingMove = e;
        if (!rafId) {
          rafId = requestAnimationFrame(onFrame);
        }
      };

      const finish = (canceled: boolean, event?: NativeEvent) => {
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

      offs.push(platform.onPointerMove(onMove));
      offs.push(
        platform.onPointerUp((e) => {
          if (e.pointerId === pointerId) {
            finish(false, e.nativeEvent);
          }
        })
      );
      offs.push(
        platform.onPointerCancel((e) => {
          if (e.pointerId === pointerId) {
            finish(true, e.nativeEvent);
          }
        })
      );
      offs.push(
        platform.onKeyDown((e) => {
          if (e.key === 'Escape') {
            finish(true);
          }
        })
      );
      offs.push(
        platform.onContextMenu((e) => {
          e.preventDefault();
          finish(true, e.nativeEvent);
        })
      );
    }

    const offBindings = withDraggableBindings(dnd, (draggable, el) => {
      const gestureTargets: El[] = [el];
      for (const handleEl of handlesOf(draggable)) {
        if (handleEl !== el) {
          gestureTargets.push(handleEl);
        }
      }
      const previousTouchActions = gestureTargets.map((target) =>
        platform.touchActionOf(target)
      );
      const previousUserSelects = gestureTargets.map((target) =>
        platform.userSelectOf(target)
      );
      for (const target of gestureTargets) {
        platform.setTouchAction(target, 'none');
        platform.setUserSelect(target, 'none');
      }
      const listener = (e: PointerGesture<El>) =>
        onPointerDown(draggable, el, e);
      // Bind handles directly: they may live outside the draggable's
      // subtree (a handle inside it bubbles to `el` as well; the
      // `activePointers` guard in `onPointerDown` dedupes that path).
      const offs = gestureTargets.map((target) =>
        platform.onPointerDown(target, listener)
      );
      return () => {
        for (const off of offs) {
          off();
        }
        // Restore only the values we set; leave consumer changes made
        // while bound untouched.
        for (let i = 0; i < gestureTargets.length; i++) {
          const target = gestureTargets[i];
          if (platform.touchActionOf(target) === 'none') {
            platform.setTouchAction(target, previousTouchActions[i] ?? '');
          }
          if (platform.userSelectOf(target) === 'none') {
            platform.setUserSelect(target, previousUserSelects[i] ?? '');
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
