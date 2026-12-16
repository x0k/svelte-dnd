import { untrack } from 'svelte';

import { draggables, subscribeRegistry } from './dnd.svelte.ts';
import { elementOf } from './entities.svelte.ts';
import type {
  AnyPlatform,
  Dnd,
  Draggable,
  PlatformElement,
  Unsubscribe,
} from './model.ts';

/**
 * Shared per-draggable binding lifecycle for sensors: binds every currently
 * registered draggable, follows registry add/remove, rebinds when a
 * replacement node attaches or the entity's handles change, and cleans
 * everything up on disposal.
 * `bindOne` runs per element and may return a per-element cleanup.
 *
 * Internal helper (not re-exported from the barrel): it exists so sensor
 * plugins don't each re-implement bind/unbind bookkeeping.
 */
export function withDraggableBindings<Data, Plat extends AnyPlatform>(
  dnd: Dnd<Data, Plat>,
  bindOne: (
    draggable: Draggable<unknown, Data, Plat>,
    element: PlatformElement<Plat>
  ) => (() => void) | void
): Unsubscribe {
  const cleanups = new Map<string, () => void>();
  const boundEls = new Map<string, PlatformElement<Plat>>();
  const boundEntities = new Map<string, Draggable<unknown, Data, Plat>>();

  function unbind(id: string): void {
    // Untracked: cleanups may read entity state (element/handles) and must
    // not subscribe whatever reactive context triggered the unbind (e.g. an
    // attachment effect) to that state.
    untrack(() => {
      const cleanup = cleanups.get(id);
      if (!cleanup) {
        return;
      }
      cleanups.delete(id);
      boundEls.delete(id);
      boundEntities.delete(id);
      cleanup();
    });
  }

  function bind(draggable: Draggable<unknown, Data, Plat>): void {
    // Untracked: registry notifications fire synchronously from the
    // `drag`/`dragHandle` attachments (i.e. inside their effects), so
    // reading `elementOf`/`handlesOf` (via `bindOne`) here would subscribe
    // those effects to the very state the attachments write — an
    // effect_update_depth_exceeded loop.
    untrack(() => {
      const el = elementOf(draggable);
      if (!el) {
        return;
      }
      if (cleanups.has(draggable.id)) {
        // Already bound: keep it only if both the current element and the
        // current entity descriptor are unchanged. Reattaching a replacement
        // descriptor on the same node still needs to refresh the listener
        // closures that captured the old descriptor/options.
        if (
          boundEls.get(draggable.id) === el &&
          boundEntities.get(draggable.id) === draggable
        ) {
          return;
        }
        unbind(draggable.id);
      }
      const cleanup = bindOne(draggable, el);
      boundEls.set(draggable.id, el);
      boundEntities.set(draggable.id, draggable);
      cleanups.set(draggable.id, cleanup ?? (() => {}));
    });
  }

  for (const draggable of draggables(dnd).values()) {
    bind(draggable);
  }

  const unsubscribeRegistry = subscribeRegistry(dnd, (event) => {
    if (event.type === 'handles') {
      // The entity's handle set changed: rebind so per-element listeners
      // and styles follow the current handles. No-ops when unbound.
      unbind(event.entity.id);
      bind(event.entity);
      return;
    }
    if (event.type !== 'draggable') {
      return;
    }
    if (event.added) {
      bind(event.entity);
    } else {
      unbind(event.entity.id);
    }
  });

  return () => {
    unsubscribeRegistry();
    for (const id of [...cleanups.keys()]) {
      unbind(id);
    }
  };
}
