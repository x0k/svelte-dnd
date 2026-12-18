import {
  handlesOf,
  isDisabled,
  moveDrag,
  operations,
  platformOf,
  startDrag,
  stopDrag,
  withDraggableBindings,
  type ActivationCapabilities,
  type AnyPlatform,
  type ContainmentCapabilities,
  type Dnd,
  type Draggable,
  type GlobalPointerCapabilities,
  type KeyDownCapabilities,
  type NativeEvent,
  type PlatformElement,
  type PointerCaptureCapabilities,
  type PointerDownCapabilities,
  type PointerGesture,
  type SelectorCapabilities,
  type TouchMoveCapabilities,
  type Unsubscribe,
  type UserSelectCapabilities,
} from '../core/index.ts';

export interface PointerSensorOptions {
  /** Distance in px the pointer must travel before the drag activates. @default 4 */
  threshold?: number;
  /**
   * Minimum ms any pointer must be held down before activation. Activation
   * happens on a timer once the delay elapses (if the threshold was already
   * crossed), not only on the next move. For touch pointers `touchDelay`
   * overrides this. @default 0
   */
  delay?: number;
  /**
   * Minimum ms a touch pointer must be held down before activation. The drag
   * activates on a timer once it elapses; moving past `threshold` before then
   * cancels the pending drag so the browser can scroll. Defaults to `delay`.
   */
  touchDelay?: number;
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

// A pointerup compatibility click can arrive after a zero-delay timer, so
// keep click suppression for a short bounded window.
const CLICK_SUPPRESSION_MS = 100;

/**
 * The platform capabilities the pointer sensor requires: pointer, key,
 * activation and touch subscriptions, selector/containment matching,
 * pointer capture and `user-select`. Scroll retargeting and wheel forwarding
 * are in `dragScroll` and `dragScrollWheel`.
 */
export type PointerSensorPlatform<Plat extends AnyPlatform> = Plat &
  PointerDownCapabilities<PlatformElement<Plat>> &
  GlobalPointerCapabilities<PlatformElement<Plat>> &
  ActivationCapabilities &
  SelectorCapabilities<PlatformElement<Plat>> &
  ContainmentCapabilities<PlatformElement<Plat>> &
  PointerCaptureCapabilities<PlatformElement<Plat>> &
  UserSelectCapabilities<PlatformElement<Plat>> &
  KeyDownCapabilities<PlatformElement<Plat>> &
  TouchMoveCapabilities;

/** Generic pointer sensor plugin type (see `DndPlugin`). */
export type PointerSensorPlugin = <Data, Plat extends AnyPlatform>(
  dnd: Dnd<Data, PointerSensorPlatform<Plat>>
) => Unsubscribe;

/**
 * Pointer sensor: binds `pointerdown` on draggables and their handles,
 * applies an activation threshold/delay, coalesces global pointer moves to
 * one per animation frame, and cancels on Escape/contextmenu. Touch drags
 * suppress native scrolling once activated; before that, movement cancels
 * a pending long-press so the browser can scroll. Supports handles,
 * interactive-element ignoring, multi-pointer drags and click suppression.
 */
export function pointerSensor(
  options: PointerSensorOptions = {}
): PointerSensorPlugin {
  const thresholdSq = (options.threshold ?? 4) ** 2;
  const delay = options.delay ?? 0;
  const touchDelayOption = options.touchDelay;
  const interactiveSelector = (options.interactive ?? DEFAULT_INTERACTIVE).join(
    ','
  );

  return <Data, Plat extends AnyPlatform>(
    dnd: Dnd<Data, PointerSensorPlatform<Plat>>
  ): Unsubscribe => {
    type El = PlatformElement<Plat>;
    const platform = platformOf(dnd);
    const activePointers = new Map<string, number>();
    // Pointer ids with a pending/active gesture on any draggable: a
    // pointerdown bubbling through nested draggables starts only the
    // innermost one, while distinct pointers may drag concurrently.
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

      const isTouch = e.pointerType === 'touch';
      const pointerDelay = isTouch ? (touchDelayOption ?? delay) : delay;
      // Mouse/pen drags capture immediately; touch capture waits until
      // activation so pending scroll gestures are left untouched by default.
      if (!isTouch) {
        platform.capturePointer(el, e.pointerId);
      }

      activePointers.set(draggable.id, e.pointerId);

      const pointerId = e.pointerId;
      const startX = e.point.x;
      const startY = e.point.y;
      const downAt = performance.now();
      let started = false;
      let preventTouchScroll = false;
      let lastX = startX;
      let lastY = startY;
      let pendingMove: PointerGesture<El> | null = null;
      let rafId = 0;
      let delayTimer: ReturnType<typeof setTimeout> | undefined;
      const offs: Unsubscribe[] = [];
      let cleanedUp = false;

      const cleanup = () => {
        if (cleanedUp) {
          return;
        }
        cleanedUp = true;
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
        if (isTouch) {
          preventTouchScroll = true;
          platform.capturePointer(el, pointerId);
        }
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
          // Vetoed by `beforeStart`: tear the gesture down instead of
          // tracking a phantom drag.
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
          if (pointerDelay > 0 && performance.now() - downAt < pointerDelay) {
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

      if (pointerDelay > 0) {
        delayTimer = setTimeout(() => {
          delayTimer = undefined;
          if (started || cleanedUp) {
            return;
          }
          if (isTouch) {
            // Long press: activate at the held point even without movement.
            if (!activate(lastX, lastY)) {
              return;
            }
            moveDrag(dnd, pointerId, { x: lastX, y: lastY });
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
        }, pointerDelay);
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
        if (isTouch && !started && pointerDelay > 0) {
          // Before a touch hold delay elapses, significant movement means
          // the user is scrolling: abandon the pending drag and leave the
          // gesture to the browser.
          lastX = e.point.x;
          lastY = e.point.y;
          const dx = lastX - startX;
          const dy = lastY - startY;
          if (dx * dx + dy * dy >= thresholdSq) {
            cleanup();
          }
          return;
        }
        if (!started && isTouch) {
          // Commit as soon as the threshold is crossed so touchmove can be
          // prevented on the same input dispatch instead of waiting a frame.
          const dx = e.point.x - startX;
          const dy = e.point.y - startY;
          if (dx * dx + dy * dy >= thresholdSq) {
            preventTouchScroll = true;
          }
        }
        pendingMove = e;
        if (!rafId) {
          rafId = requestAnimationFrame(onFrame);
        }
      };

      const finish = (canceled: boolean, event?: NativeEvent) => {
        // Flush a queued move before pointerup (it may activate); on cancel
        // discard it so abandoning a gesture cannot activate a drag.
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
      if (isTouch) {
        // Non-passive touchmove stops native scroll once armed (touch-action
        // changes after pointerdown are too late); before arming we never
        // preventDefault, so swipes scroll normally.
        offs.push(
          platform.onTouchMove((event) => {
            if (preventTouchScroll) {
              event.preventDefault();
            }
          })
        );
      }
    }

    const offBindings = withDraggableBindings(dnd, (draggable, el) => {
      const gestureTargets: El[] = [el];
      for (const handleEl of handlesOf(draggable)) {
        if (handleEl !== el) {
          gestureTargets.push(handleEl);
        }
      }
      const previousUserSelects = gestureTargets.map((target) =>
        platform.userSelectOf(target)
      );
      for (const target of gestureTargets) {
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
