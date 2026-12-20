import {
  handlesOf,
  isDisabled,
  moveDrag,
  operations,
  platformOf,
  startDrag,
  stopDrag,
  withDraggableBindings,
  type AnyPlatform,
  type Dnd,
  type Draggable,
  type NativeEvent,
  type PlatformCapabilities,
  type PlatformElement,
  type PointerGesture,
  type Unsubscribe,
} from '../../core/index.ts';
import type { ClickSuppressionStrategy } from './click-suppression.svelte.ts';
import type { SelectionLockStrategy } from './selection-lock.svelte.ts';
import type { TouchPointerStrategy } from './touch-pointer.svelte.ts';

export interface PointerSensorOptions {
  /** Distance in px the pointer must travel before the drag activates. @default 4 */
  threshold?: number;
  /**
   * Minimum ms any pointer must be held down before activation. Activation
   * happens on a timer once the delay elapses (if the threshold was already
   * crossed), not only on the next move. For touch pointers, `touchPointer({ delay })`
   * overrides this. @default 0
   */
  delay?: number;
  /** Optional click suppression strategy (e.g. `clickSuppression()`). */
  clickSuppression?: ClickSuppressionStrategy;
  /**
   * Optional touch pointer strategy (e.g. `touchPointer()`); omit to ignore
   * touch pointers and keep touch code out of the bundle.
   */
  touch?: TouchPointerStrategy;
  /** Optional user-select lock strategy (e.g. `selectionLock()`). */
  lockSelection?: SelectionLockStrategy;
}

/**
 * The platform operations the pointer sensor requires: pointer, key and
 * context-menu subscriptions, handle containment, interactive filtering
 * and pointer capture. `onClick`, `onTouchMove` and
 * `userSelectOf`/`setUserSelect` are required only when the corresponding
 * strategy is passed; scroll retargeting and wheel forwarding are separate
 * plugins.
 */
export type PointerSensorPlatform<
  Plat extends AnyPlatform,
  O extends PointerSensorOptions,
> = Plat &
  Pick<
    PlatformCapabilities<PlatformElement<Plat>>,
    | 'onPointerDown'
    | 'onPointerMove'
    | 'onPointerUp'
    | 'onPointerCancel'
    | 'onContextMenu'
    | 'contains'
    | 'isInteractive'
    | 'capturePointer'
    | 'releasePointerCapture'
    | 'onKeyDown'
    | ('clickSuppression' extends keyof O ? 'onClick' : never)
    | ('touch' extends keyof O ? 'onTouchMove' : never)
    | ('lockSelection' extends keyof O
        ? 'userSelectOf' | 'setUserSelect'
        : never)
  >;

/** Generic pointer sensor plugin type (see `DndPlugin`). */
export type PointerSensorPlugin<
  O extends PointerSensorOptions = Record<never, never>,
> = <Data, Plat extends AnyPlatform>(
  dnd: Dnd<Data, PointerSensorPlatform<Plat, O>>
) => Unsubscribe;

/**
 * Pointer sensor: binds `pointerdown` on draggables and their handles,
 * applies an activation threshold/delay, coalesces global pointer moves to
 * one per animation frame, and cancels on Escape/contextmenu. Supports
 * handles and multi-pointer drags. Optional behavior is supplied as strategy
 * parameters and tree-shaken when omitted: `touch` (`touchPointer()`) for
 * touch pointers, `clickSuppression` (`clickSuppression()`) for swallowing
 * the click after a completed drop, and `lockSelection` (`selectionLock()`)
 * for `user-select: none` while bound. Nested interactive controls are
 * detected through the platform's `isInteractive` capability. Scalar
 * options are normalized with `$derived`; touch strategy options are applied
 * when each gesture starts.
 */
export function pointerSensor(): PointerSensorPlugin<Record<never, never>>;
export function pointerSensor<const O extends PointerSensorOptions>(
  options: O &
    PointerSensorOptions &
    Record<Exclude<keyof O, keyof PointerSensorOptions>, never>
): PointerSensorPlugin<O>;
export function pointerSensor(
  options: PointerSensorOptions = {}
): PointerSensorPlugin<PointerSensorOptions> {
  return <Data, Plat extends AnyPlatform>(
    dnd: Dnd<Data, PointerSensorPlatform<Plat, PointerSensorOptions>>
  ): Unsubscribe => {
    type El = PlatformElement<Plat>;
    const platform = $derived(
      platformOf(dnd) as unknown as PointerSensorPlatform<
        Plat,
        PointerSensorOptions
      >
    );

    // Installation-scoped strategies have their state on the returned hooks.
    const clickSuppressor = options.clickSuppression?.(dnd);
    const touch = options.touch?.(dnd);
    const lockSelection = options.lockSelection?.(dnd);
    const delay = $derived(options.delay ?? 0);
    const thresholdSq = $derived((options.threshold ?? 4) ** 2);

    const activePointers = new Map<string, number>();
    // Pointer ids with a pending/active gesture on any draggable: a
    // pointerdown bubbling through nested draggables starts only the
    // innermost one, while distinct pointers may drag concurrently.
    const activePointerIds = new Set<number>();
    const activeDrags = new Set<() => void>();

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

      const isTouch = e.pointerType === 'touch';
      if (isTouch && !touch) {
        return;
      }
      const gestureDelay = delay;
      const gestureThresholdSq = thresholdSq;

      const target = e.target;
      const handles = handlesOf(draggable);
      let boundary: El;
      if (handles.size > 0) {
        let handleEl: El | undefined;
        if (target) {
          for (const candidate of handles) {
            if (platform.contains(candidate, target)) {
              handleEl = candidate;
              break;
            }
          }
        }
        if (!handleEl) {
          return;
        }
        boundary = handleEl;
      } else {
        boundary = el;
      }
      if (target && platform.isInteractive(target, boundary)) {
        return;
      }

      if (activePointerIds.has(e.pointerId)) {
        return;
      }
      activePointerIds.add(e.pointerId);

      const pointerId = e.pointerId;
      const touchHandle = isTouch
        ? touch!.start({
            pointerId,
            element: el,
            defaultDelay: gestureDelay,
          })
        : undefined;
      const pointerDelay = touchHandle ? touchHandle.delay : gestureDelay;
      // Mouse/pen drags capture immediately; touch capture waits until
      // activation so pending scroll gestures are left untouched by default.
      if (!touchHandle) {
        platform.capturePointer(el, pointerId);
      }

      activePointers.set(draggable.id, pointerId);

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
        touchHandle?.[Symbol.dispose]();
        platform.releasePointerCapture(el, pointerId);
        if (activePointers.get(draggable.id) === pointerId) {
          activePointers.delete(draggable.id);
        }
        activePointerIds.delete(pointerId);
      };
      activeDrags.add(cleanup);

      const activate = (x: number, y: number): boolean => {
        started = true;
        touchHandle?.onActivate();
        const rect = platform.rectOf(el);
        const op = startDrag(dnd, {
          pointerId,
          kind: 'pointer',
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
          if (dx * dx + dy * dy < gestureThresholdSq) {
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
          if (touchHandle?.activatesOnHold) {
            // Long press: activate at the held point even without movement.
            if (!activate(lastX, lastY)) {
              return;
            }
            moveDrag(dnd, pointerId, { x: lastX, y: lastY });
            return;
          }
          const dx = lastX - startX;
          const dy = lastY - startY;
          if (dx * dx + dy * dy < gestureThresholdSq) {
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
        if (!started && touchHandle) {
          lastX = e.point.x;
          lastY = e.point.y;
          const dx = lastX - startX;
          const dy = lastY - startY;
          const action = touchHandle.onMove({
            point: e.point,
            startPoint: { x: startX, y: startY },
            distanceSq: dx * dx + dy * dy,
            thresholdSq: gestureThresholdSq,
            elapsed: performance.now() - downAt,
          });
          if (action === 'cancel') {
            cleanup();
            return;
          }
          if (action === 'ignore') {
            return;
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
            clickSuppressor?.suppress();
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
      const handles = [...handlesOf(draggable)];
      const gestureTargets: El[] = [el];
      for (const handleEl of handles) {
        if (handleEl !== el) {
          gestureTargets.push(handleEl);
        }
      }
      const unlockSelection = lockSelection?.lock({
        draggable,
        element: el,
        handles,
      });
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
        unlockSelection?.();
      };
    });

    return () => {
      offBindings();
      for (const cleanup of [...activeDrags]) {
        cleanup();
      }
      activeDrags.clear();
      clickSuppressor?.[Symbol.dispose]();
      touch?.[Symbol.dispose]();
      lockSelection?.[Symbol.dispose]();
    };
  };
}
