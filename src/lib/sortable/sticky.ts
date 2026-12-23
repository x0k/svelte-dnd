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
import { locateItem } from './ids.js';
import type { SortableListsMap } from './lists.js';
import { sortableConfigState, type SortableConfig } from './state.js';

/** Sticky-target recipe created by `stickyTargets(config)`; wrap a resolver. */
export interface StickyRecipe {
  resolveTarget<Data, Plat extends AnyPlatform>(
    base: TargetResolver<Data, Plat>
  ): TargetResolver<Data, Plat>;
}

interface RetainedTarget<Data, Plat extends AnyPlatform> {
  target: Droppable<Data, Data, Plat>;
  sortable: boolean;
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
        RetainedTarget<Data, Plat>
      >();
      return (dnd, op) => {
        if (op.kind !== 'pointer') {
          return base(dnd, op);
        }
        const target = base(dnd, op);
        if (target) {
          retained.set(op, {
            target,
            sortable: isSortableId(target.id, state.readLists()),
          });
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
        return previous.target;
      };
    },
  };
}

function isSortableId(
  id: string,
  lists: SortableListsMap<Identified<string>, string>
): boolean {
  return lists.get(id) !== undefined || locateItem(id, lists) !== undefined;
}

function isRetained<Data, Plat extends AnyPlatform>(
  dnd: Dnd<Data, Plat>,
  op: DragOperation<Data, Plat>,
  retained: RetainedTarget<Data, Plat>,
  lists: SortableListsMap<Identified<string>, string>
): boolean {
  const { target, sortable } = retained;
  if (droppables(dnd).get(target.id) !== target) {
    return false;
  }
  const source = draggables(dnd).get(op.sourceId);
  if (!source || !accepts(target, source)) {
    return false;
  }
  if (sortable && !isSortableId(target.id, lists)) {
    return false;
  }
  return true;
}
