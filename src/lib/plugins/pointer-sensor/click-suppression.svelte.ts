import {
  platformOf,
  type AnyPlatform,
  type Dnd,
  type PlatformCapabilities,
  type PlatformElement,
  type Unsubscribe,
} from '../../core/index.ts';

/** Platform operations available to click suppression hooks. */
export type ClickSuppressionPlatform<El> = Pick<
  PlatformCapabilities<El>,
  'onClick'
>;

/** Installation-scoped hooks returned by `clickSuppression()`. */
export interface ClickSuppressionHooks extends Disposable {
  /** Swallow the next click following a completed drop. */
  suppress(): void;
}

/**
 * Optional click suppression strategy created by `clickSuppression()`.
 * Omit `clickSuppression` from `pointerSensor()` to keep the global click
 * subscription and its timers out of the bundle.
 */
export type ClickSuppressionStrategy = <Data, Plat extends AnyPlatform>(
  dnd: Dnd<Data, Plat & ClickSuppressionPlatform<PlatformElement<Plat>>>
) => ClickSuppressionHooks;

/**
 * Click suppression: after `suppress()`, swallow the next click in the
 * capture phase within a short bounded window (a pointerup compatibility
 * click can arrive in a later task).
 */
export function clickSuppression(): ClickSuppressionStrategy {
  // A pointerup compatibility click can arrive after a zero-delay timer, so
  // keep suppression bounded to a short window.
  const CLICK_SUPPRESSION_MS = 100;
  return (dnd) => {
    const platform = $derived(platformOf(dnd));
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

    return {
      suppress() {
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
      [Symbol.dispose]() {
        for (const timer of pending) {
          clearTimeout(timer);
        }
        pending.clear();
        off?.();
        off = undefined;
      },
    };
  };
}
