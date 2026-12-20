import {
  accepts,
  draggables,
  droppables,
  type AnyPlatform,
  type Dnd,
  type DragOperation,
  type Droppable,
  type TargetResolver,
} from '../core/index.ts';
import type { Identified } from '../helpers/list.ts';
import { ITEM_PREFIX, LIST_PREFIX, isPointerId, locateItem } from './ids.ts';
import type {
  SortableListsRecord,
  SortableMultiOptions,
  SortableSingleOptions,
} from './preset.svelte.ts';
import { recipeState, type SortableRecipeOptions } from './state.ts';

/** Sticky-target recipe created by `stickyTargets(options)`; wrap a resolver. */
export interface StickyRecipe {
  resolveTarget<Data, Plat extends AnyPlatform>(
    base: TargetResolver<Data, Plat>
  ): TargetResolver<Data, Plat>;
}

/**
 * Sticky target recipe: keeps the last real target when the pointer leaves
 * every target. Wrap `resolveTarget` and install the returned resolver as
 * the context option. Pass the same list options as the sortable preset so
 * removed items and lists invalidate retention.
 */
export function stickyTargets<Item extends Identified<string>>(
  options: SortableSingleOptions<Item>
): StickyRecipe;
export function stickyTargets<Lists extends SortableListsRecord>(
  options: SortableMultiOptions<Lists>
): StickyRecipe;
export function stickyTargets(options: SortableRecipeOptions): StickyRecipe {
  const state = recipeState(options);
  return {
    resolveTarget<Data, Plat extends AnyPlatform>(
      base: TargetResolver<Data, Plat>
    ): TargetResolver<Data, Plat> {
      const retained = new WeakMap<
        DragOperation<Data, Plat>,
        Droppable<Data, Data, Plat>
      >();
      return (dnd, op) => {
        if (!isPointerId(op.pointerId)) {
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
  lists: Record<string, readonly Identified<string>[]>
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
    return lists[target.id.slice(LIST_PREFIX.length)] !== undefined;
  }
  return true;
}
