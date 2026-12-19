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
} from '../core/index.ts';
import type { Point } from '../helpers/collision.ts';
import type { Identified } from '../helpers/list.ts';

/** Platform operations available to click suppression hooks. */
export type ClickSuppressionPlatform = Pick<
  PlatformCapabilities<unknown>,
  'onClick'
>;

/**
 * Per-installation click suppression hooks returned by
 * `ClickSuppressionStrategy.create(scope)`.
 */
export interface ClickSuppressionHooks {
  /** Suppress the click following a completed drop. */
  suppress(platform: ClickSuppressionPlatform): void;
  /** Clear any pending suppression when a sensor installation is disposed. */
  [Symbol.dispose](): void;
}

/**
 * Optional click suppression strategy created by `clickSuppression()`.
 * The strategy owns the global `onClick` subscription and its timer; the
 * sensor calls `create(scope)` once per installation, `suppress(platform)`
 * after a completed drop, and disposes the hooks on teardown.
 */
export interface ClickSuppressionStrategy {
  create(scope: symbol): ClickSuppressionHooks;
}

/**
 * Click suppression strategy: after `suppress()`, swallow the next click in
 * the capture phase within a short bounded window (a pointerup
 * compatibility click can arrive in a later task). Omitting
 * `clickSuppression` from `pointerSensor()` keeps this code out of the
 * bundle.
 */
export function clickSuppression(): ClickSuppressionStrategy {
  // A pointerup compatibility click can arrive after a zero-delay timer, so
  // keep click suppression for a short bounded window.
  const CLICK_SUPPRESSION_MS = 100;
  return {
    create(): ClickSuppressionHooks {
      let off: Unsubscribe | undefined;
      const pending = new Set<ReturnType<typeof setTimeout>>();

      function removeTimer(timer: ReturnType<typeof setTimeout>) {
        if (!pending.delete(timer)) {
          return;
        }
        clearTimeout(timer);
        if (pending.size === 0) {
          off?.();
          off = undefined;
        }
      }

      function clear() {
        for (const timer of pending) {
          clearTimeout(timer);
        }
        pending.clear();
        off?.();
        off = undefined;
      }

      return {
        suppress(platform) {
          const timer = setTimeout(
            () => removeTimer(timer),
            CLICK_SUPPRESSION_MS
          );
          pending.add(timer);
          if (!off) {
            off = platform.onClick(
              (event) => {
                const next = pending.values().next().value;
                if (next === undefined) {
                  return;
                }
                removeTimer(next);
                event.stopImmediatePropagation();
                event.preventDefault();
              },
              { capture: true }
            );
          }
        },
        [Symbol.dispose]: clear,
      };
    },
  };
}

/** Options for `touchPointer()`. */
export interface TouchPointerOptions {
  /**
   * Minimum ms a touch pointer must be held down before activation. The
   * drag activates on a timer once it elapses even without crossing the
   * threshold; moving past the threshold before then cancels the pending
   * drag so the browser can scroll. Defaults to the sensor's `delay`.
   */
  delay?: number;
  /**
   * Suppress native touch scrolling with a non-passive `touchmove`
   * subscription once a touch drag is armed. @default true
   */
  suppressScroll?: boolean;
}

/** Platform operations available to a touch pointer strategy. */
export type TouchPointerPlatform<El> = Pick<
  PlatformCapabilities<El>,
  'capturePointer' | 'releasePointerCapture' | 'onTouchMove'
>;

/** Context passed when a touch gesture starts. */
export interface TouchPointerContext<El> {
  readonly pointerId: number;
  readonly element: El;
  /** The sensor's `delay`, used when `touchPointer` leaves `delay` unset. */
  readonly defaultDelay: number;
  readonly platform: TouchPointerPlatform<El>;
}

/** What the sensor should do with a move received before touch activation. */
export type TouchPointerMoveAction = 'continue' | 'ignore' | 'cancel';

/** Pre-activation pointer move offered to a touch strategy. */
export interface TouchPointerMoveContext {
  readonly point: Point;
  readonly startPoint: Point;
  /** Squared distance from the pointerdown point. */
  readonly distanceSq: number;
  /** Squared activation threshold. */
  readonly thresholdSq: number;
  /** Time elapsed since pointerdown in ms. */
  readonly elapsed: number;
}

/** Per-gesture touch controller returned by `TouchPointerStrategy.start()`. */
export interface TouchPointerHandle {
  /** Hold delay in ms before the gesture can activate. */
  readonly delay: number;
  /**
   * Whether the delay timer activates at the held point without crossing
   * the threshold (long press).
   */
  readonly activatesOnHold: boolean;
  /**
   * Called on pointer moves before activation. Return `'cancel'` to abandon
   * the gesture, `'ignore'` to consume the move without queuing it, or
   * `'continue'` to queue the move normally.
   */
  onMove(context: TouchPointerMoveContext): TouchPointerMoveAction;
  /**
   * Called when the drag activates (e.g. capture the pointer and arm
   * scrolling suppression).
   */
  onActivate(): void;
  /** Stop listening and release the gesture's resources. */
  [Symbol.dispose](): void;
}

/**
 * Optional touch pointer strategy created by `touchPointer()`. Without a
 * `touch` strategy, `pointerSensor()` ignores touch pointers and keeps
 * touch-specific activation, capture and `touchmove` code out of the bundle.
 */
export interface TouchPointerStrategy {
  start<El>(context: TouchPointerContext<El>): TouchPointerHandle;
}

/**
 * Touch pointer strategy: touch drags wait until activation before capturing
 * the pointer, activate on a hold timer without crossing the threshold,
 * abandon a delayed press when the finger moves to scroll, and optionally
 * prevent native touch scrolling with a non-passive `touchmove` subscription
 * once armed.
 */
export function touchPointer(
  options: TouchPointerOptions = {}
): TouchPointerStrategy {
  const delay = options.delay;
  const suppressScroll = options.suppressScroll ?? true;
  return {
    start<El>(context: TouchPointerContext<El>): TouchPointerHandle {
      const pointerDelay = delay ?? context.defaultDelay;
      const platform = context.platform;
      let armed = false;
      const offTouchMove = suppressScroll
        ? platform.onTouchMove((event) => {
            if (armed) {
              event.preventDefault();
            }
          })
        : undefined;
      return {
        delay: pointerDelay,
        activatesOnHold: true,
        onMove(move) {
          if (pointerDelay > 0 && move.elapsed < pointerDelay) {
            // Before a touch hold delay elapses, significant movement means
            // the user is scrolling: abandon the pending drag and leave the
            // gesture to the browser.
            return move.distanceSq >= move.thresholdSq ? 'cancel' : 'ignore';
          }
          if (move.distanceSq >= move.thresholdSq) {
            // Commit as soon as the threshold is crossed so touchmove can be
            // prevented on the same input dispatch instead of waiting a frame.
            armed = true;
          }
          return 'continue';
        },
        onActivate() {
          armed = true;
          platform.capturePointer(context.element, context.pointerId);
        },
        [Symbol.dispose]() {
          offTouchMove?.();
        },
      };
    },
  };
}

/** Platform operations available to `interactiveElements()`. */
export type InteractiveElementsPlatform<El> = Pick<
  PlatformCapabilities<El>,
  'closest' | 'contains'
>;

/** Context passed when an interactive elements strategy is created. */
export interface InteractiveElementsContext<El> {
  readonly platform: InteractiveElementsPlatform<El>;
}

/** Options for the pointer sensor's `interactiveElements()`. */
export interface PointerInteractiveElementsOptions {
  /**
   * Selectors marking additional interactive descendants. Form controls
   * and editable content are always included.
   * @default ['button', 'input', 'textarea', 'select', 'option', 'a[href]', 'label', '[contenteditable]:not([contenteditable="false"])']
   */
  selectors?: readonly string[];
}

/**
 * Optional interactive filtering strategy created by `interactiveElements()`.
 * The sensor calls `create({ platform })` once per installation so the
 * predicate can use the platform's selector and containment helpers without
 * the caller passing a platform object from user space.
 */
export interface InteractiveElementsStrategy {
  create<El>(
    context: InteractiveElementsContext<El>
  ): (target: El, el: El) => boolean;
}

/**
 * Builds a pointer sensor `isInteractive` strategy from the sensor's
 * `closest`/`contains` operations (`create({ platform })`). The
 * predicate receives the pointer target and the interactive boundary: the
 * matched handle when the draggable has handles, otherwise the draggable
 * element. Form controls and editable content are always blocked inside the
 * boundary; `selectors: []` disables the additional default controls.
 */
export function interactiveElements(
  options: PointerInteractiveElementsOptions = {}
): InteractiveElementsStrategy {
  const inputSelector =
    'input,textarea,select,option,[contenteditable]:not([contenteditable="false"])';
  const interactiveSelector = (
    options.selectors ?? [
      'button',
      'input',
      'textarea',
      'select',
      'option',
      'a[href]',
      'label',
      '[contenteditable]:not([contenteditable="false"])',
    ]
  ).join(',');
  const selector = interactiveSelector
    ? `${inputSelector},${interactiveSelector}`
    : inputSelector;
  return {
    create<El>({ platform }: InteractiveElementsContext<El>) {
      const closest = platform.closest;
      const contains = platform.contains;
      return (target: El, el: El): boolean => {
        const match = closest(target, selector);
        if (match === null || match === el) {
          return false;
        }
        return contains(el, match);
      };
    },
  };
}

/** Platform operations available to a selection lock strategy. */
export type SelectionLockPlatform<El> = Pick<
  PlatformCapabilities<El>,
  'userSelectOf' | 'setUserSelect'
>;

/** Context passed to a selection lock strategy. */
export interface SelectionLockContext<El> {
  readonly draggable: Identified<string>;
  readonly element: El;
  readonly handles: readonly El[];
  readonly platform: SelectionLockPlatform<El>;
}

/**
 * Optional `user-select` lock strategy created by `selectionLock()`. The
 * strategy owns `userSelectOf`/`setUserSelect`; the returned cleanup is
 * called when the binding is torn down.
 */
export interface SelectionLockStrategy {
  /** Lock selection on the draggable and its handles; return cleanup. */
  lock<El>(context: SelectionLockContext<El>): Unsubscribe;
}

/**
 * Selection lock strategy: sets `user-select: none` on the bound draggable
 * and its handles while bound, restoring on detach only values it set and
 * that are still unchanged. Omitting `lockSelection` from `pointerSensor()`
 * keeps user-select handling out of the bundle and requires no
 * `userSelectOf`/`setUserSelect` platform operations.
 */
export function selectionLock(): SelectionLockStrategy {
  return {
    lock<El>(context: SelectionLockContext<El>): Unsubscribe {
      const { element, handles, platform } = context;
      const targets: El[] = [element];
      for (const handle of handles) {
        if (handle !== element) {
          targets.push(handle);
        }
      }
      const previous = targets.map((target) => platform.userSelectOf(target));
      for (const target of targets) {
        platform.setUserSelect(target, 'none');
      }
      return () => {
        // Restore only the values we set; leave consumer changes made while
        // bound untouched.
        for (let i = 0; i < targets.length; i++) {
          const target = targets[i];
          if (platform.userSelectOf(target) === 'none') {
            platform.setUserSelect(target, previous[i] ?? '');
          }
        }
      };
    },
  };
}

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
  /**
   * Optional click suppression strategy (e.g. `clickSuppression()`); omit
   * for none.
   */
  clickSuppression?: ClickSuppressionStrategy;
  /**
   * Optional touch pointer strategy (e.g. `touchPointer()`); omit to ignore
   * touch pointers and keep touch code out of the bundle.
   */
  touch?: TouchPointerStrategy;
  /**
   * Optional user-select lock strategy (e.g. `selectionLock()`); omit for
   * none.
   */
  lockSelection?: SelectionLockStrategy;
  /**
   * Strategy (e.g. `interactiveElements()`) for interactive elements that
   * should not start a drag. The predicate receives the pointer target and
   * the interactive boundary (the matched handle when handles exist,
   * otherwise the draggable element). Omit for no filtering.
   */
  isInteractive?: InteractiveElementsStrategy;
}

/**
 * The platform operations the pointer sensor requires: pointer, key and
 * context-menu subscriptions, handle containment and pointer capture.
 * `onClick`, `onTouchMove`, `userSelectOf`/`setUserSelect` and
 * `closest`/`contains` (for interactive filtering) are required only when
 * the corresponding strategy is passed; scroll retargeting and wheel
 * forwarding are separate plugins.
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
    | 'capturePointer'
    | 'releasePointerCapture'
    | 'onKeyDown'
    | ('clickSuppression' extends keyof O ? 'onClick' : never)
    | ('touch' extends keyof O ? 'onTouchMove' : never)
    | ('lockSelection' extends keyof O
        ? 'userSelectOf' | 'setUserSelect'
        : never)
    | ('isInteractive' extends keyof O ? 'closest' | 'contains' : never)
  >;

/** Internal view of the operations present at runtime (strategy-gated ones are only accessed through the passed strategy). */
type PointerSensorRuntimePlatform<Plat extends AnyPlatform> = Plat &
  Pick<
    PlatformCapabilities<PlatformElement<Plat>>,
    | 'onPointerDown'
    | 'onPointerMove'
    | 'onPointerUp'
    | 'onPointerCancel'
    | 'onContextMenu'
    | 'onClick'
    | 'contains'
    | 'capturePointer'
    | 'releasePointerCapture'
    | 'onKeyDown'
    | 'onTouchMove'
    | 'userSelectOf'
    | 'setUserSelect'
    | 'closest'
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
 * the click after a completed drop, `lockSelection` (`selectionLock()`) for
 * `user-select: none` while bound, and `isInteractive`
 * (`interactiveElements()`) to ignore nested controls.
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
  const thresholdSq = (options?.threshold ?? 4) ** 2;
  const delay = options?.delay ?? 0;
  const clickSuppressionStrategy = options?.clickSuppression;
  const touch = options?.touch;
  const lockSelection = options?.lockSelection;
  const interactive = options?.isInteractive;

  return <Data, Plat extends AnyPlatform>(
    dnd: Dnd<Data, PointerSensorPlatform<Plat, PointerSensorOptions>>
  ): Unsubscribe => {
    type El = PlatformElement<Plat>;
    const platform = platformOf(
      dnd
    ) as unknown as PointerSensorRuntimePlatform<Plat>;
    const isInteractive = interactive?.create({ platform }) as
      | ((target: unknown, el: unknown) => boolean)
      | undefined;
    // Collision-free identity for this sensor installation so one strategy
    // instance can be shared across contexts.
    const scope = Symbol('pointer-sensor');
    const clickSuppressor = clickSuppressionStrategy?.create(scope);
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

      const target = e.target;
      const handles = handlesOf(draggable);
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
        if (isInteractive && target && isInteractive(target, handleEl)) {
          return;
        }
      } else if (target && isInteractive && isInteractive(target, el)) {
        return;
      }

      if (activePointerIds.has(e.pointerId)) {
        return;
      }
      activePointerIds.add(e.pointerId);

      const pointerId = e.pointerId;
      const touchHandle =
        isTouch && touch
          ? touch.start({
              pointerId,
              element: el,
              defaultDelay: delay,
              platform,
            })
          : undefined;
      const pointerDelay = touchHandle ? touchHandle.delay : delay;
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
        if (!started && touchHandle) {
          lastX = e.point.x;
          lastY = e.point.y;
          const dx = lastX - startX;
          const dy = lastY - startY;
          const action = touchHandle.onMove({
            point: e.point,
            startPoint: { x: startX, y: startY },
            distanceSq: dx * dx + dy * dy,
            thresholdSq,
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
            clickSuppressor?.suppress(platform);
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
        platform,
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
      clickSuppressor?.[Symbol.dispose]();
      for (const cleanup of [...activeDrags]) {
        cleanup();
      }
      activeDrags.clear();
    };
  };
}
