import {
  platformOf,
  type AnyPlatform,
  type Dnd,
  type PlatformCapabilities,
  type PlatformElement,
  type Unsubscribe,
} from '../../core/index.ts';
import type { Identified } from '../../helpers/list.ts';

/** Platform operations available to selection locking. */
export type SelectionLockPlatform<El> = Pick<
  PlatformCapabilities<El>,
  'lockSelection'
>;

/** Per-binding context passed to a selection lock strategy. */
export interface SelectionLockBinding<El> {
  readonly draggable: Identified<string>;
  readonly element: El;
  readonly handles: readonly El[];
}

/** Installation-scoped selection lock hooks returned by `selectionLock()`. */
export interface SelectionLockHooks<El> extends Disposable {
  /** Lock selection on the draggable and its handles; return cleanup. */
  lock(binding: SelectionLockBinding<El>): Unsubscribe;
}

/**
 * Optional selection lock strategy created by `selectionLock()`. Omitting
 * `lockSelection` from `pointerSensor()` keeps selection locking out of the
 * bundle and requires no `lockSelection` platform operation.
 */
export type SelectionLockStrategy = <Data, Plat extends AnyPlatform>(
  dnd: Dnd<Data, Plat & SelectionLockPlatform<PlatformElement<Plat>>>
) => SelectionLockHooks<PlatformElement<Plat>>;

/**
 * Selection lock strategy: asks the platform to lock selection on the bound
 * draggable and its handles while bound, releasing the locks on detach. The
 * DOM adapter sets `user-select: none` and restores the previous inline value
 * only when it is still unchanged.
 */
export function selectionLock(): SelectionLockStrategy {
  return (dnd) => {
    const platform = $derived(platformOf(dnd));
    return {
      lock(binding) {
        const { element, handles } = binding;
        const targets = [element];
        for (const handle of handles) {
          if (handle !== element) {
            targets.push(handle);
          }
        }
        const unlocks = targets.map((target) => platform.lockSelection(target));
        return () => {
          for (const unlock of unlocks) {
            unlock();
          }
        };
      },
      [Symbol.dispose]() {},
    };
  };
}
