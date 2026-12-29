import {
  accepts,
  draggables,
  droppables,
  elementOf,
  platformOf,
  positionOf,
  shapeOf,
  type AnyPlatform,
  type Dnd,
  type DragOperation,
  type TargetResolver,
} from '../core/index.js';
import type { Rect } from '../helpers/collision.js';
import { itemDroppableId, listDroppableId } from './ids.js';
import type { SortableItems, SortableKeyResolver } from './lists.js';
import type { LayoutPlatform } from './preset.svelte.js';
import {
  sortableConfigState,
  type SortableConfig,
  type SortableConfigState,
} from './state.js';

/** Drop-out recipe created by `removeOnDropOut(config)`. */
export interface DropOutRecipe {
  /**
   * Wrap a base target resolver so releasing outside every list targets the
   * source item's droppable when no real target is hit. The sortable preset
   * reports that fallback as a targetless `drop`, which `moveBehavior()`
   * turns into a removal (`to` omitted).
   */
  resolveTarget<Data, Plat extends AnyPlatform>(
    base: TargetResolver<Data, LayoutPlatform<Plat>>
  ): TargetResolver<Data, LayoutPlatform<Plat>>;
}

/**
 * Drop-out recipe: targets the dragged item's own droppable when a
 * non-canceled pointer release lands outside every list's measured bounds
 * and no real target is hit. Pass the same `sortableConfig()` as the
 * sortable preset and wrap the resolver; no plugin is required.
 */
export function removeOnDropOut(config: SortableConfig): DropOutRecipe {
  const state = sortableConfigState(config);
  function isDropOut<Data, Plat extends AnyPlatform>(
    dnd: Dnd<Data, LayoutPlatform<Plat>>,
    op: DragOperation<Data, LayoutPlatform<Plat>>
  ): boolean {
    return op.kind === 'pointer' && !isWithinListBounds(dnd, state, op);
  }

  return {
    resolveTarget<Data, Plat extends AnyPlatform>(
      base: TargetResolver<Data, LayoutPlatform<Plat>>
    ): TargetResolver<Data, LayoutPlatform<Plat>> {
      return (dnd, op) => {
        const target = base(dnd, op);
        if (target || !isDropOut(dnd, op)) {
          return target;
        }
        const source = draggables(dnd).get(op.sourceId);
        const sourceDroppable = droppables(dnd).get(
          itemDroppableId(op.sourceId)
        );
        if (source && sourceDroppable && accepts(sourceDroppable, source)) {
          return sourceDroppable;
        }
        return undefined;
      };
    },
  };
}

function isWithinListBounds<Data, Plat extends AnyPlatform>(
  dnd: Dnd<Data, LayoutPlatform<Plat>>,
  state: SortableConfigState,
  op: DragOperation<Data, LayoutPlatform<Plat>>
): boolean {
  const platform = platformOf(dnd);
  const position = positionOf(op);
  const shape = shapeOf(op);
  const dx = position.current.x - position.initial.x;
  const dy = position.current.y - position.initial.y;
  const left = shape.left + dx;
  const right = left + shape.width;
  const top = shape.top + dy;
  const bottom = top + shape.height;
  const lists = state.readLists();
  for (const listId of lists.keys()) {
    const items = lists.get(listId);
    if (!items) {
      continue;
    }
    const bounds = listBounds(
      dnd,
      platform,
      state.scope,
      listId,
      items,
      state.keyOf
    );
    if (
      bounds &&
      left < bounds.right &&
      right > bounds.left &&
      top < bounds.bottom &&
      bottom > bounds.top
    ) {
      return true;
    }
  }
  return false;
}

function listBounds<Data, Plat extends AnyPlatform>(
  dnd: Dnd<Data, LayoutPlatform<Plat>>,
  platform: LayoutPlatform<Plat>,
  scope: string,
  listId: string,
  items: SortableItems<unknown>,
  keyOf: SortableKeyResolver<unknown, string>
): Rect | undefined {
  const listDroppable = droppables(dnd).get(listDroppableId(scope, listId));
  const listEl = listDroppable ? elementOf(listDroppable) : undefined;
  if (listEl && platform.isAttached(listEl)) {
    const rect = platform.layoutRectOf(listEl);
    if (rect.right > rect.left && rect.bottom > rect.top) {
      return rect;
    }
  }
  let left = Infinity;
  let top = Infinity;
  let right = -Infinity;
  let bottom = -Infinity;
  for (let index = 0; index < items.length; index++) {
    const item = items.at(index);
    if (item === undefined) {
      continue;
    }
    const draggable = draggables(dnd).get(keyOf(item, index, listId));
    const el = draggable ? elementOf(draggable) : undefined;
    if (!el || !platform.isAttached(el)) {
      continue;
    }
    const rect = platform.layoutRectOf(el);
    if (rect.right <= rect.left || rect.bottom <= rect.top) {
      continue;
    }
    left = Math.min(left, rect.left);
    top = Math.min(top, rect.top);
    right = Math.max(right, rect.right);
    bottom = Math.max(bottom, rect.bottom);
  }
  return left === Infinity
    ? undefined
    : {
        left,
        top,
        width: right - left,
        height: bottom - top,
        right,
        bottom,
      };
}
