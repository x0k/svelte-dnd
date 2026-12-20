import {
  accepts,
  collisions,
  draggables,
  droppables,
  elementOf,
  platformOf,
  positionOf,
  shapeOf,
  subscribe,
  targetIdOf,
  type AnyPlatform,
  type Dnd,
  type DragOperation,
  type TargetResolver,
  type Unsubscribe,
} from '../core/index.ts';
import type { Rect } from '../helpers/collision.ts';
import type { Identified } from '../helpers/list.ts';
import { removeItem } from '../helpers/list.ts';
import { isPointerId, itemDroppableId, listDroppableId } from './ids.ts';
import type {
  LayoutPlatform,
  SortableListsRecord,
  SortableMultiOptions,
  SortableSingleOptions,
} from './preset.svelte.ts';
import { recipeState, type SortableRecipeOptions } from './state.ts';

/** Generic drop-out recipe plugin type (see `DndPlugin`). */
export type DropOutPlugin = <Data, Plat extends AnyPlatform>(
  dnd: Dnd<Data, LayoutPlatform<Plat>>
) => Unsubscribe;

/** Drop-out recipe created by `removeOnDropOut(options)`. */
export interface DropOutRecipe {
  /**
   * Wrap a base target resolver so releasing outside every list targets the
   * source item's droppable when no real target is hit.
   */
  resolveTarget<Data, Plat extends AnyPlatform>(
    base: TargetResolver<Data, LayoutPlatform<Plat>>
  ): TargetResolver<Data, LayoutPlatform<Plat>>;
  /** Plugin that removes the source item on a drop-out release. */
  readonly plugin: DropOutPlugin;
}

type RecipeLists = ReturnType<typeof recipeState>;

/**
 * Drop-out recipe: removes the dragged item when a non-canceled pointer
 * release lands outside every list's measured bounds and no real target is
 * hit. Pass the same list options as the sortable preset, wrap the resolver,
 * and install `dropOut.plugin` in the context plugins.
 */
export function removeOnDropOut<Item extends Identified<string>>(
  options: SortableSingleOptions<Item>
): DropOutRecipe;
export function removeOnDropOut<Lists extends SortableListsRecord>(
  options: SortableMultiOptions<Lists>
): DropOutRecipe;
export function removeOnDropOut(options: SortableRecipeOptions): DropOutRecipe {
  const state = recipeState(options);

  function removeSource(sourceId: string): void {
    const lists = state.readLists();
    for (const listId in lists) {
      const items = lists[listId];
      if (!items) {
        continue;
      }
      const next = removeItem(items, sourceId);
      if (next === items) {
        continue;
      }
      state.writeLists({ ...lists, [listId]: next });
      return;
    }
  }

  function isDropOut<Data, Plat extends AnyPlatform>(
    dnd: Dnd<Data, LayoutPlatform<Plat>>,
    op: DragOperation<Data, LayoutPlatform<Plat>>
  ): boolean {
    return isPointerId(op.pointerId) && !isWithinListBounds(dnd, state, op);
  }

  return {
    resolveTarget<Data, Plat extends AnyPlatform>(
      base: TargetResolver<Data, LayoutPlatform<Plat>>
    ): TargetResolver<Data, LayoutPlatform<Plat>> {
      return (dnd, op) => {
        if (isDropOut(dnd, op) && collisions(dnd, op).length === 0) {
          const source = draggables(dnd).get(op.sourceId);
          const sourceDroppable = droppables(dnd).get(
            itemDroppableId(op.sourceId)
          );
          if (source && sourceDroppable && accepts(sourceDroppable, source)) {
            return sourceDroppable;
          }
          return undefined;
        }
        return base(dnd, op);
      };
    },
    plugin: <Data, Plat extends AnyPlatform>(
      dnd: Dnd<Data, LayoutPlatform<Plat>>
    ): Unsubscribe => {
      const offDrop = subscribe(dnd, 'drop', ({ op }) => {
        if (
          targetIdOf(op) === itemDroppableId(op.sourceId) &&
          isDropOut(dnd, op) &&
          collisions(dnd, op).length === 0
        ) {
          removeSource(op.sourceId);
        }
      });
      return offDrop;
    },
  };
}

function isWithinListBounds<Data, Plat extends AnyPlatform>(
  dnd: Dnd<Data, LayoutPlatform<Plat>>,
  state: RecipeLists,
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
  for (const listId in lists) {
    const items = lists[listId];
    if (!items) {
      continue;
    }
    const bounds = listBounds(dnd, platform, listId, items);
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
  listId: string,
  items: readonly Identified<string>[]
): Rect | undefined {
  const listDroppable = droppables(dnd).get(listDroppableId(listId));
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
  for (const item of items) {
    const draggable = draggables(dnd).get(item.id);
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
