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
  'userSelectOf' | 'setUserSelect'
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
 * Optional `user-select` lock strategy created by `selectionLock()`. Omitting
 * `lockSelection` from `pointerSensor()` keeps user-select handling out of
 * the bundle and requires no `userSelectOf`/`setUserSelect` operations.
 */
export type SelectionLockStrategy = <Data, Plat extends AnyPlatform>(
  dnd: Dnd<Data, Plat & SelectionLockPlatform<PlatformElement<Plat>>>
) => SelectionLockHooks<PlatformElement<Plat>>;

/**
 * Selection lock strategy: sets `user-select: none` on the bound draggable
 * and its handles while bound, restoring on detach only values it set and
 * that are still unchanged.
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
        const previous = targets.map((target) => platform.userSelectOf(target));
        for (const target of targets) {
          platform.setUserSelect(target, 'none');
        }
        return () => {
          // Restore only the values we set; leave consumer changes made
          // while bound untouched.
          for (let i = 0; i < targets.length; i++) {
            const target = targets[i]!;
            if (platform.userSelectOf(target) === 'none') {
              platform.setUserSelect(target, previous[i] ?? '');
            }
          }
        };
      },
      [Symbol.dispose]() {},
    };
  };
}
