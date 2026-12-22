import {
  platformOf,
  type AnyPlatform,
  type Dnd,
  type PlatformCapabilities,
  type PlatformElement,
} from '../../core/index.js';
import type { Point } from '../../helpers/collision.js';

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
  'capturePointer' | 'onTouchMove'
>;

/** Context passed when a touch gesture starts. */
export interface TouchPointerStartContext<El> {
  readonly pointerId: number;
  readonly element: El;
  /** The sensor's `delay`, used when `touchPointer` leaves `delay` unset. */
  readonly defaultDelay: number;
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

/** Per-gesture touch controller returned by `TouchPointerHooks.start()`. */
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
  /** Called when the drag activates (capture the pointer, arm suppression). */
  onActivate(): void;
  /** Stop listening and release the gesture's resources. */
  [Symbol.dispose](): void;
}

/** Installation-scoped touch hooks returned by `touchPointer()`. */
export interface TouchPointerHooks<El> extends Disposable {
  start(context: TouchPointerStartContext<El>): TouchPointerHandle;
}

/**
 * Optional touch pointer strategy created by `touchPointer()`. Without a
 * `touch` strategy, `pointerSensor()` ignores touch pointers and keeps
 * touch-specific activation, capture and `touchmove` code out of the bundle.
 */
export type TouchPointerStrategy = <Data, Plat extends AnyPlatform>(
  dnd: Dnd<Data, Plat & TouchPointerPlatform<PlatformElement<Plat>>>
) => TouchPointerHooks<PlatformElement<Plat>>;

/**
 * Touch pointer strategy: touch drags wait until activation before capturing
 * the pointer, activate on a hold timer without crossing the threshold,
 * abandon a delayed press when the finger moves to scroll, and optionally
 * prevent native touch scrolling with a non-passive `touchmove` subscription
 * once armed. Options are normalized with `$derived` and applied when each
 * gesture starts.
 */
export function touchPointer(
  options: TouchPointerOptions = {}
): TouchPointerStrategy {
  return (dnd) => {
    const platform = $derived(platformOf(dnd));
    const configuredDelay = $derived(options.delay);
    const suppressScroll = $derived(options.suppressScroll ?? true);
    const active = new Set<TouchPointerHandle>();

    return {
      start(gesture) {
        const delay = configuredDelay ?? gesture.defaultDelay;
        const element = gesture.element;
        const pointerId = gesture.pointerId;
        let armed = false;
        const offTouchMove = suppressScroll
          ? platform.onTouchMove((event) => {
              if (armed) {
                event.preventDefault();
              }
            })
          : undefined;
        let disposed = false;
        const handle: TouchPointerHandle = {
          delay,
          activatesOnHold: true,
          onMove(move) {
            if (delay > 0 && move.elapsed < delay) {
              // Before a touch hold delay elapses, significant movement
              // means the user is scrolling: abandon the pending drag and
              // leave the gesture to the browser.
              return move.distanceSq >= move.thresholdSq ? 'cancel' : 'ignore';
            }
            if (move.distanceSq >= move.thresholdSq) {
              // Commit as soon as the threshold is crossed so touchmove can
              // be prevented on the same input dispatch instead of waiting
              // a frame.
              armed = true;
            }
            return 'continue';
          },
          onActivate() {
            armed = true;
            platform.capturePointer(element, pointerId);
          },
          [Symbol.dispose]() {
            if (disposed) {
              return;
            }
            disposed = true;
            active.delete(handle);
            offTouchMove?.();
          },
        };
        active.add(handle);
        return handle;
      },
      [Symbol.dispose]() {
        for (const handle of [...active]) {
          handle[Symbol.dispose]();
        }
      },
    };
  };
}
