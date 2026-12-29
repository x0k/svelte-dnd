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
import { isTargetInLists, itemDroppableId } from './ids.js';
import type { SortableKeyResolver, SortableListsMap } from './lists.js';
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
          // The dragged item's own droppable is not a reorder destination;
          // retaining it would turn an outside release into the preset's
          // targetless drop-out/removal fallback.
          if (target.id !== itemDroppableId(op.sourceId)) {
            retained.set(op, target);
          }
          return target;
        }
        const previous = retained.get(op);
        if (!previous) {
          return undefined;
        }
        if (
          !isRetained(
            dnd,
            op,
            previous,
            state.readLists(),
            state.keyOf,
            state.scope
          )
        ) {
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
  lists: SortableListsMap<unknown, string>,
  keyOf: SortableKeyResolver<unknown, string>,
  scope: string
): boolean {
  if (droppables(dnd).get(target.id) !== target) {
    return false;
  }
  const source = draggables(dnd).get(op.sourceId);
  if (!source || !accepts(target, source)) {
    return false;
  }
  // Unknown droppable ids cannot be tied to list state; keep retaining them.
  return isTargetInLists(target.id, lists, keyOf, scope) ?? true;
}
