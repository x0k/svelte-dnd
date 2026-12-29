import { PACKAGE_NAME } from '../constants.js';
import {
  draggables,
  droppables,
  elementOf,
  platformOf,
  type AnyPlatform,
  type Dnd,
  type Unsubscribe,
} from '../core/index.js';
import { midpoint, type Rect } from '../helpers/collision.js';
import type {
  KeyboardNavigation,
  KeyboardNavigationHandle,
  KeyboardNavigationOperation,
  KeyboardNavigationSource,
  KeyboardPosition,
} from '../plugins/keyboard-sensor/keyboard-navigation.svelte.js';
import { locateItem, listDroppableId, SINGLE_LIST } from './ids.js';
import type { LayoutPlatform } from './preset.svelte.js';
import {
  sortableConfigState,
  type SortableConfig,
  type SortableConfigState,
  type SortablePosition,
  type SortableTarget,
} from './state.js';

/** Generic sortable keyboard plugin type (see `DndPlugin`). */
export type SortableKeyboardPlugin = <Data, Plat extends AnyPlatform>(
  dnd: Dnd<Data, LayoutPlatform<Plat>>
) => Unsubscribe;

/**
 * Item-index keyboard navigation recipe created by
 * `sortableKeyboard(config, ...configs)`. Install `plugin` in the context
 * (before `keyboardSensor()`) and pass `navigation` to the sensor. Pass
 * several configs when multiple sortables share one context.
 */
export interface SortableKeyboard {
  /** Plugin initializing the recipe for a context. */
  readonly plugin: SortableKeyboardPlugin;
  /** Navigation source for `keyboardSensor({ navigation })`. */
  readonly navigation: KeyboardNavigationSource;
}

interface KeyboardRecipe {
  readonly state: SortableConfigState;
  readonly axis: () => 'x' | 'y';
  readonly isDisabledForList: (listId: string) => boolean;
  navigation: KeyboardNavigation | undefined;
}

function createKeyboardRecipe(config: SortableConfig): KeyboardRecipe {
  const state = sortableConfigState(config);
  const axis = $derived(config.axis);
  const isDisabledForList = (listId: string) => state.isDisabledForList(listId);
  return {
    state,
    axis: () => axis,
    isDisabledForList,
    navigation: undefined,
  };
}

/**
 * Index-based keyboard navigation for sortable lists. Pass the same
 * `sortableConfig()` objects as the sortable presets, install
 * `keyboard.plugin` in the context plugins before
 * `keyboardSensor({ navigation: keyboard.navigation })`. Along-axis arrows
 * reorder within a list, cross-axis arrows move between lists, and
 * Home/End jump to the ends. Keyboard moves update lists immediately.
 * Several configs can share one recipe when their sortables share a
 * context; each draggable uses the first config whose lists contain it.
 */
export function sortableKeyboard(
  config: SortableConfig,
  ...configs: SortableConfig[]
): SortableKeyboard {
  const recipes = [config, ...configs].map(createKeyboardRecipe);
  let installed = false;
  const plugin: SortableKeyboardPlugin = <Data, Plat extends AnyPlatform>(
    dnd: Dnd<Data, LayoutPlatform<Plat>>
  ): Unsubscribe => {
    if (installed) {
      throw new Error(
        `${PACKAGE_NAME}: sortable keyboard recipe is already installed`
      );
    }
    installed = true;
    for (const recipe of recipes) {
      recipe.navigation = createNavigation(
        dnd,
        recipe.state,
        recipe.axis,
        recipe.isDisabledForList
      );
    }
    return () => {
      installed = false;
      for (const recipe of recipes) {
        recipe.navigation = undefined;
      }
    };
  };
  return {
    plugin,
    navigation: {
      navigationOf(draggable) {
        if (!installed) {
          throw new Error(
            `${PACKAGE_NAME}: install the sortable keyboard recipe plugin before keyboardSensor()`
          );
        }
        for (const recipe of recipes) {
          if (
            recipe.navigation &&
            locateItem(
              draggable.id,
              recipe.state.readLists(),
              recipe.state.keyOf
            ) !== undefined
          ) {
            return recipe.navigation;
          }
        }
        return undefined;
      },
    },
  };
}

function createNavigation<Data, Plat extends AnyPlatform>(
  dnd: Dnd<Data, LayoutPlatform<Plat>>,
  state: SortableConfigState,
  readAxis: () => 'x' | 'y',
  isDisabledForList: (listId: string) => boolean
): KeyboardNavigation {
  const platform = $derived(platformOf(dnd));
  let nextDragToken = 0;
  let activeDragToken = 0;

  function listRect(listId: string): Rect | undefined {
    const droppable = droppables(dnd).get(listDroppableId(state.scope, listId));
    const el = droppable ? elementOf(droppable) : undefined;
    return el && platform.isAttached(el)
      ? platform.layoutRectOf(el)
      : undefined;
  }

  function draggedRect(itemId: string): Rect | undefined {
    const draggable = draggables(dnd).get(itemId);
    const el = draggable ? elementOf(draggable) : undefined;
    return el && platform.isAttached(el)
      ? platform.layoutRectOf(el)
      : undefined;
  }

  function hasListDroppable(listId: string): boolean {
    return droppables(dnd).has(listDroppableId(state.scope, listId));
  }

  function orderedListIds(): string[] {
    const ids = [...state.readLists().keys()];
    const currentAxis = readAxis();
    const measured: { id: string; index: number; position: number }[] = [];
    const unmeasured: string[] = [];
    for (let index = 0; index < ids.length; index++) {
      const listId = ids[index]!;
      const rect = listRect(listId);
      if (rect === undefined) {
        unmeasured.push(listId);
      } else {
        measured.push({
          id: listId,
          index,
          position: currentAxis === 'y' ? rect.left : rect.top,
        });
      }
    }
    measured.sort((a, b) => a.position - b.position || a.index - b.index);
    let write = 0;
    for (const entry of measured) {
      ids[write++] = entry.id;
    }
    for (const id of unmeasured) {
      ids[write++] = id;
    }
    return ids;
  }

  function syncKeyboardTarget(
    listId: string,
    draggedId: string,
    token: number,
    moveTo: (point: { x: number; y: number }) => void
  ): void {
    queueMicrotask(() => {
      if (activeDragToken !== token) {
        return;
      }
      const dragged = draggedRect(draggedId);
      const list = listRect(listId);
      const center = dragged ? midpoint(dragged) : undefined;
      const draggedInList =
        center !== undefined &&
        list !== undefined &&
        center.x >= list.left &&
        center.x <= list.right &&
        center.y >= list.top &&
        center.y <= list.bottom;
      const rect = draggedInList ? dragged : (list ?? dragged);
      if (rect) {
        moveTo(midpoint(rect));
      }
    });
  }

  interface KeyboardDrag {
    sourceId: string;
    dragId: PropertyKey;
    origin: SortablePosition<string>;
    token: number;
    moveTo: (point: { x: number; y: number }) => void;
  }

  function moveKeyboardItem(
    drag: KeyboardDrag,
    targetListId: string,
    targetIndex: number
  ): boolean {
    const lists = state.readLists();
    const located = locateItem(drag.sourceId, lists, state.keyOf);
    if (!located) {
      return false;
    }
    const { listId: sourceListId, item: draggedItem } = located;
    const targetItems = lists.get(targetListId);
    if (!targetItems) {
      return false;
    }
    const sameList = sourceListId === targetListId;
    const index = sameList
      ? Math.max(0, Math.min(targetIndex, targetItems.length - 1))
      : Math.max(0, Math.min(targetIndex, targetItems.length));
    if (sameList && index === located.index) {
      return false;
    }
    const itemIndex = Math.min(index, targetItems.length - 1);
    const targetItem = itemIndex >= 0 ? targetItems.at(itemIndex) : undefined;
    const targetKey =
      targetItem !== undefined
        ? state.keyOf(targetItem, itemIndex, targetListId)
        : undefined;
    const target: SortableTarget<unknown, string> = {
      listId: targetListId,
      index,
      // Cross-list moves clamp index to the list length; expose the item at
      // or before that slot (the last item when appending) so item-based
      // behaviors such as swap still have a destination item.
      ...(targetItem !== undefined ? { item: targetItem, key: targetKey } : {}),
    };
    state.emit({
      dragId: drag.dragId,
      phase: 'over',
      operation: 'keyboard',
      source: {
        kind: 'list',
        key: located.key,
        item: draggedItem,
        position: { listId: sourceListId, index: located.index },
        origin: { ...drag.origin },
      },
      target,
    });
    syncKeyboardTarget(targetListId, drag.sourceId, drag.token, drag.moveTo);
    return true;
  }

  const navigation: KeyboardNavigation = {
    driver: 'source',
    isDisabled(draggable) {
      const located = locateItem(draggable.id, state.readLists(), state.keyOf);
      return located ? isDisabledForList(located.listId) : true;
    },
    rovingGroup(draggable) {
      const lists = state.readLists();
      const located = locateItem(draggable.id, lists, state.keyOf);
      if (!located) {
        return undefined;
      }
      const items = lists.get(located.listId);
      if (!items) {
        return undefined;
      }
      const ids: string[] = [];
      for (let index = 0; index < items.length; index++) {
        const item = items.at(index);
        if (item !== undefined) {
          ids.push(state.keyOf(item, index, located.listId));
        }
      }
      return {
        key: located.listId,
        ids,
      };
    },
    start(
      op: KeyboardNavigationOperation
    ): KeyboardNavigationHandle | undefined {
      const lists = state.readLists();
      const initial = locateItem(op.sourceId, lists, state.keyOf);
      if (!initial) {
        return undefined;
      }
      const token = ++nextDragToken;
      activeDragToken = token;
      const drag: KeyboardDrag = {
        sourceId: op.sourceId,
        dragId: op.pointerId,
        origin: { listId: initial.listId, index: initial.index },
        token,
        moveTo: op.moveTo,
      };
      let finished = false;
      const finish = () => {
        if (finished) {
          return;
        }
        finished = true;
        if (activeDragToken === token) {
          activeDragToken = 0;
        }
      };
      const handle: KeyboardNavigationHandle = {
        onKeyDown(gesture) {
          const currentLists = state.readLists();
          const current = locateItem(op.sourceId, currentLists, state.keyOf);
          if (!current) {
            return false;
          }
          const items = currentLists.get(current.listId);
          if (!items) {
            return false;
          }
          const key = gesture.key;
          const currentAxis = readAxis();
          const withinPrev = currentAxis === 'y' ? 'ArrowUp' : 'ArrowLeft';
          const withinNext = currentAxis === 'y' ? 'ArrowDown' : 'ArrowRight';
          const crossPrev = currentAxis === 'y' ? 'ArrowLeft' : 'ArrowUp';
          const crossNext = currentAxis === 'y' ? 'ArrowRight' : 'ArrowDown';
          if (key === withinPrev) {
            moveKeyboardItem(drag, current.listId, current.index - 1);
            return true;
          }
          if (key === withinNext) {
            moveKeyboardItem(drag, current.listId, current.index + 1);
            return true;
          }
          if (key === 'Home') {
            moveKeyboardItem(drag, current.listId, 0);
            return true;
          }
          if (key === 'End') {
            moveKeyboardItem(drag, current.listId, items.length - 1);
            return true;
          }
          if (key === crossPrev || key === crossNext) {
            const listIds = orderedListIds();
            const targetListId =
              listIds[
                listIds.indexOf(current.listId) + (key === crossNext ? 1 : -1)
              ];
            if (targetListId !== undefined) {
              const targetItems = currentLists.get(targetListId);
              if (targetItems) {
                moveKeyboardItem(
                  drag,
                  targetListId,
                  Math.min(current.index, targetItems.length)
                );
              }
            }
            return true;
          }
          return false;
        },
        describe(): KeyboardPosition | undefined {
          const lists = state.readLists();
          const current = locateItem(op.sourceId, lists, state.keyOf);
          if (!current) {
            return undefined;
          }
          const items = lists.get(current.listId);
          if (!items) {
            return undefined;
          }
          const position: KeyboardPosition = {
            position: current.index + 1,
            count: items.length,
          };
          if (hasListDroppable(current.listId)) {
            position.targetId = listDroppableId(state.scope, current.listId);
          }
          if (current.listId !== SINGLE_LIST) {
            position.targetLabel = current.listId;
          }
          return position;
        },
        onFinish: finish,
      };
      return handle;
    },
  };
  return navigation;
}
