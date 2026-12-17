import { untrack } from 'svelte';

import type { DragModifier } from '../helpers/modifiers.ts';
import type { Dnd } from './dnd.ts';
import type { Draggable, Droppable } from './entities.ts';
import { STATE } from './internals.ts';
import type { StopOperationOptions } from './operations.svelte.ts';
import type { AnyPlatform, PlatformElement } from './platform.ts';

/** Shared immutable default when no modifiers are given. */
export const EMPTY_MODIFIERS: readonly DragModifier[] = [];

/** Shared cancel options for stop loops (`stopDrag` only reads `opts`, never mutates it). */
export const CANCELED_STOP: StopOperationOptions = { canceled: true };

export function internals<Data, Plat extends AnyPlatform>(
  dnd: Dnd<Data, Plat>
) {
  return dnd[STATE];
}

/** Internal: registers an attached draggable and notifies registry subscribers. */
export function registerDraggable<Data, Plat extends AnyPlatform>(
  dnd: Dnd<Data, Plat>,
  entity: Draggable<Data, Data, Plat>,
  element: PlatformElement<Plat>
): void {
  untrack(() => {
    internals(dnd).addDraggable(entity, element);
  });
}

/** Internal: unregisters an attached draggable when its attachment is still current. */
export function unregisterDraggable<Data, Plat extends AnyPlatform>(
  dnd: Dnd<Data, Plat>,
  entity: Draggable<Data, Data, Plat>,
  element: PlatformElement<Plat>
): void {
  untrack(() => {
    internals(dnd).removeDraggable(entity, element);
  });
}

/** Internal: registers an attached droppable and notifies registry subscribers. */
export function registerDroppable<Data, Plat extends AnyPlatform>(
  dnd: Dnd<Data, Plat>,
  entity: Droppable<Data, Data, Plat>,
  element: PlatformElement<Plat>
): void {
  untrack(() => {
    internals(dnd).addDroppable(entity, element);
  });
}

/** Internal: unregisters an attached droppable when its attachment is still current. */
export function unregisterDroppable<Data, Plat extends AnyPlatform>(
  dnd: Dnd<Data, Plat>,
  entity: Droppable<Data, Data, Plat>,
  element: PlatformElement<Plat>
): void {
  untrack(() => {
    internals(dnd).removeDroppable(entity, element);
  });
}

/** Internal: registers an attached drag handle. */
export function registerHandle<Data, Plat extends AnyPlatform>(
  dnd: Dnd<Data, Plat>,
  id: string,
  element: PlatformElement<Plat>
): void {
  untrack(() => {
    internals(dnd).addHandle(id, element);
  });
}

/** Internal: unregisters an attached drag handle; returns whether it was attached. */
export function unregisterHandle<Data, Plat extends AnyPlatform>(
  dnd: Dnd<Data, Plat>,
  id: string,
  element: PlatformElement<Plat>
): boolean {
  return untrack(() => internals(dnd).removeHandle(id, element));
}

/** Internal: notifies registry listeners that a draggable's handles changed. */
export function notifyHandlesChanged<Data, Plat extends AnyPlatform>(
  dnd: Dnd<Data, Plat>,
  draggable: Draggable<Data, Data, Plat>
): void {
  untrack(() => {
    const state = internals(dnd);
    state.notifyHandlesChanged(state.draggables.get(draggable.id) ?? draggable);
  });
}
