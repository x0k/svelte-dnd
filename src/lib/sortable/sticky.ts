import {
  accepts,
  draggables,
  droppables,
  type AnyPlatform,
  type Dnd,
  type DragOperation,
  type Droppable,
  type TargetResolver,
} from '../core/index.js';
import type { Identified } from '../helpers/list.js';
import { ITEM_PREFIX, LIST_PREFIX, locateItem } from './ids.js';
import type { SortableListsMap } from './lists.js';
import { sortableConfigState, type SortableConfig } from './state.js';

/** Sticky-target recipe created by `stickyTargets(config)`; wrap a resolver. */
export interface StickyRecipe {
  resolveTarget<Data, Plat extends AnyPlatform>(
    base: TargetResolver<Data, Plat>
  ): TargetResolver<Data, Plat>;
}

/**
 * Sticky target recipe: keeps the last real target when the pointer leaves
 * every target. Wrap `resolveTarget` and install the returned resolver as
 * the context option. Pass the same `sortableConfig()` as the sortable
 * preset so removed items and lists invalidate retention.
 */
export function stickyTargets(config: SortableConfig): StickyRecipe {
  const state = sortableConfigState(config);
  return {
    resolveTarget<Data, Plat extends AnyPlatform>(
      base: TargetResolver<Data, Plat>
    ): TargetResolver<Data, Plat> {
      const retained = new WeakMap<
        DragOperation<Data, Plat>,
        Droppable<Data, Data, Plat>
      >();
      return (dnd, op) => {
        if (op.kind !== 'pointer') {
          return base(dnd, op);
        }
        const target = base(dnd, op);
        if (target) {
          retained.set(op, target);
          return target;
        }
        const previous = retained.get(op);
        if (!previous) {
          return undefined;
        }
        if (!isRetained(dnd, op, previous, state.readLists())) {
          retained.delete(op);
          return undefined;
        }
        return previous;
      };
    },
  };
}

function isRetained<Data, Plat extends AnyPlatform>(
  dnd: Dnd<Data, Plat>,
  op: DragOperation<Data, Plat>,
  target: Droppable<Data, Data, Plat>,
  lists: SortableListsMap<Identified<string>, string>
): boolean {
  if (droppables(dnd).get(target.id) !== target) {
    return false;
  }
  const source = draggables(dnd).get(op.sourceId);
  if (!source || !accepts(target, source)) {
    return false;
  }
  if (target.id.startsWith(ITEM_PREFIX)) {
    return locateItem(target.id.slice(ITEM_PREFIX.length), lists) !== undefined;
  }
  if (target.id.startsWith(LIST_PREFIX)) {
    return lists.get(target.id.slice(LIST_PREFIX.length)) !== undefined;
  }
  return true;
}
