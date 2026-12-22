import { untrack } from 'svelte';
import { SvelteMap, SvelteSet } from 'svelte/reactivity';

import { PACKAGE_NAME } from '../constants.js';
import type { Dnd, Unsubscribe } from './dnd.js';
import {
  asDraggable,
  type Draggable,
  type EntityAttachment,
} from './entities.js';
import type { AnyPlatform, PlatformElement } from './platform.js';
import { asRuntime } from './runtime.js';

/**
 * Per-context handle attachments. They are optional sensor metadata, not
 * part of entity or operation state, so they live in their own store
 * instance owned by the context rather than in a module-level registry.
 */
export class HandleStore<Data, Plat extends AnyPlatform> {
  private readonly handles = new SvelteMap<
    string,
    SvelteSet<PlatformElement<Plat>>
  >();
  private readonly owners = new Map<PlatformElement<Plat>, string>();
  private readonly listeners = new Set<
    (entity: Draggable<Data, Data, Plat>) => void
  >();

  add(id: string, node: PlatformElement<Plat>): void {
    if (this.owners.has(node)) {
      throw new Error(
        `${PACKAGE_NAME}: element already has a handle attachment`
      );
    }
    this.owners.set(node, id);
    let handles = this.handles.get(id);
    if (!handles) {
      handles = new SvelteSet();
      this.handles.set(id, handles);
    }
    handles.add(node);
  }

  remove(id: string, node: PlatformElement<Plat>): boolean {
    if (this.owners.get(node) !== id) {
      return false;
    }
    this.owners.delete(node);
    const handles = this.handles.get(id);
    if (!handles) {
      return false;
    }
    handles.delete(node);
    if (handles.size === 0) {
      this.handles.delete(id);
    }
    return true;
  }

  get(id: string): ReadonlySet<PlatformElement<Plat>> | undefined {
    return this.handles.get(id);
  }

  subscribe(
    listener: (entity: Draggable<Data, Data, Plat>) => void
  ): Unsubscribe {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  notify(entity: Draggable<Data, Data, Plat>): void {
    for (const listener of [...this.listeners]) {
      listener(entity);
    }
  }

  clear(): void {
    this.handles.clear();
    this.owners.clear();
    this.listeners.clear();
  }
}

/**
 * Binds a handle element (apply to several elements for several handles).
 * A node allows one handle attachment. While any handle is present,
 * `pointerSensor` only starts drags from pointerdowns inside one. Handles
 * may live inside or outside the draggable's subtree; attaching/detaching
 * notifies sensors so they can rebind. Handle state is keyed by draggable id
 * and survives descriptor replacement.
 */
export function dragHandle<Item extends Data, Data, Plat extends AnyPlatform>(
  draggable: Draggable<Item, Data, Plat>
): EntityAttachment<PlatformElement<Plat>> {
  return (node) => {
    const runtime = asDraggable(draggable).owner;
    const currentEntity = () =>
      runtime.draggables.get(draggable.id) ?? draggable;
    untrack(() => {
      runtime.assertAlive('attach a handle');
      runtime.handles.add(draggable.id, node);
      runtime.handles.notify(currentEntity());
    });
    return () => {
      // Context disposal clears all runtime state; late attachment cleanup
      // is a no-op and must not notify after teardown.
      if (runtime.disposed) {
        return;
      }
      untrack(() => {
        if (runtime.handles.remove(draggable.id, node)) {
          runtime.handles.notify(currentEntity());
        }
      });
    };
  };
}

/** All handle elements bound to a draggable (empty when it has none). */
export function handlesOf<Item, Data, Plat extends AnyPlatform>(
  draggable: Draggable<Item, Data, Plat>
): ReadonlySet<PlatformElement<Plat>> {
  return (
    asDraggable(draggable).owner.handles.get(draggable.id) ?? new Set<never>()
  );
}

/** First bound handle element, if any (see `handlesOf` for all handles). */
export function handleOf<Item, Data, Plat extends AnyPlatform>(
  draggable: Draggable<Item, Data, Plat>
): PlatformElement<Plat> | undefined {
  return handlesOf(draggable).values().next().value;
}

/** Internal: subscribes to handle-set changes for a context. */
export function subscribeHandles<Data, Plat extends AnyPlatform>(
  dnd: Dnd<Data, Plat>,
  listener: (entity: Draggable<Data, Data, Plat>) => void
): Unsubscribe {
  asRuntime(dnd).assertAlive('subscribe to handle changes');
  return asRuntime(dnd).handles.subscribe(listener);
}
