import type { Dnd } from './dnd.js';
import { asRuntime } from './model.js';
import type { AnyPlatform } from './platform.js';

/**
 * Registers a disposable on the context and returns it unchanged.
 *
 * Call during Svelte component, snippet, or block initialization. The value is
 * disposed when that scope is destroyed or when the context is disposed,
 * whichever happens first. On context disposal, owned values are disposed
 * before active drags are canceled, newest registration first.
 *
 * Calling outside Svelte initialization throws.
 *
 * Scope-aware disposal uses a temporary `$effect.pre` workaround until Svelte
 * ties `using` declarations to component lifecycles
 * ([sveltejs/svelte#16192](https://github.com/sveltejs/svelte/pull/16192)).
 */
export function own<Data, Plat extends AnyPlatform, V extends Disposable>(
  dnd: Dnd<Data, Plat>,
  value: V
): V {
  const dispose = () => value[Symbol.dispose]();
  const remove = asRuntime(dnd).addOwnedCleanup(dispose);

  $effect.pre(() => () => {
    if (remove()) {
      dispose();
    }
  });

  return value;
}
