import { untrack } from 'svelte';

import { draggables, subscribe, type Dnd } from './dnd.js';
import { elementOf, type Draggable } from './entities.js';
import { subscribeHandles } from './handles.js';
import type { AnyPlatform, PlatformElement, Unsubscribe } from './platform.js';

/**
 * Shared per-draggable binding lifecycle for sensors. Binds every registered
 * draggable, follows registry and handle changes, rebinds replacement nodes,
 * and cleans up on disposal. `bindOne` runs per element and may return a
 * cleanup.
 */
export function withDraggableBindings<Data, Plat extends AnyPlatform>(
  dnd: Dnd<Data, Plat>,
  bindOne: (
    draggable: Draggable<Data, Data, Plat>,
    element: PlatformElement<Plat>
  ) => (() => void) | void
): Unsubscribe {
  // Binding bookkeeping, never read reactively.
  const cleanups = new Map<string, () => void>();
  const boundEls = new Map<string, PlatformElement<Plat>>();
  const boundEntities = new Map<string, Draggable<Data, Data, Plat>>();

  function unbind(id: string): void {
    // Untracked: cleanups may read reactive state and must not subscribe
    // the effect that triggered the unbind.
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

  function bind(draggable: Draggable<Data, Data, Plat>): void {
    // Registry notifications fire inside attachment effects. Reading reactive
    // state in `bindOne` untracked avoids subscribing effects to state they
    // write (effect_update_depth_exceeded).
    untrack(() => {
      const el = elementOf(draggable);
      if (!el) {
        return;
      }
      if (cleanups.has(draggable.id)) {
        // Keep the binding only when element and descriptor are unchanged;
        // a replacement descriptor needs fresh listener closures.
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

  const offHandles = subscribeHandles(dnd, (entity) => {
    // The entity's handle set changed: rebind so per-element listeners
    // and styles follow the current handles. No-ops when unbound.
    unbind(entity.id);
    bind(entity);
  });
  const offDraggable = subscribe(dnd, 'draggable', (event) => {
    if (event.added) {
      bind(event.entity);
    } else {
      unbind(event.entity.id);
    }
  });

  return () => {
    offHandles();
    offDraggable();
    for (const id of [...cleanups.keys()]) {
      unbind(id);
    }
  };
}
