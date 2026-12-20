import { PACKAGE_NAME } from '../constants.ts';
import {
  draggables,
  droppables,
  elementOf,
  platformOf,
  type AnyPlatform,
  type Dnd,
  type Unsubscribe,
} from '../core/index.ts';
import { midpoint, type Rect } from '../helpers/collision.ts';
import { removeItem, type Identified } from '../helpers/list.ts';
import type {
  KeyboardNavigation,
  KeyboardNavigationHandle,
  KeyboardNavigationOperation,
  KeyboardNavigationSource,
  KeyboardPosition,
} from '../plugins/keyboard-sensor/keyboard-navigation.svelte.ts';
import { locateItem, listDroppableId, SINGLE_LIST } from './ids.ts';
import type {
  LayoutPlatform,
  SortableListsRecord,
  SortableMultiOptions,
  SortableSingleOptions,
} from './preset.svelte.ts';
import { recipeState, type SortableRecipeState } from './state.ts';

export interface SortableKeyboardOptions {
  /** Scroll axis of the lists. @default 'y' */
  axis?: 'x' | 'y';
  /**
   * Disable keyboard pickup for selected lists. Receives the list id
   * (`''` in single-list mode); disabled lists can still receive drops.
   */
  disabled?: (listId: string) => boolean;
}

/** Generic sortable keyboard plugin type (see `DndPlugin`). */
export type SortableKeyboardPlugin = <Data, Plat extends AnyPlatform>(
  dnd: Dnd<Data, LayoutPlatform<Plat>>
) => Unsubscribe;

/**
 * Item-index keyboard navigation recipe created by
 * `sortableKeyboard(options)`. Install `plugin` in the context (before
 * `keyboardSensor()`) and pass `navigation` to the sensor.
 */
export interface SortableKeyboard {
  /** Plugin initializing the recipe for a context. */
  readonly plugin: SortableKeyboardPlugin;
  /** Navigation source for `keyboardSensor({ navigation })`. */
  readonly navigation: KeyboardNavigationSource;
}

type KeyboardRecipeOptions =
  | (SortableSingleOptions<Identified<string>> & SortableKeyboardOptions)
  | (SortableMultiOptions<SortableListsRecord> & SortableKeyboardOptions);

/**
 * Index-based keyboard navigation for sortable lists. Pass the same list
 * options as the sortable preset, install `keyboard.plugin` in the context
 * plugins before `keyboardSensor({ navigation: keyboard.navigation })`. Along-axis
 * arrows reorder within a list, cross-axis arrows move between lists, and
 * Home/End jump to the ends. Keyboard moves update lists immediately.
 */
export function sortableKeyboard<Item extends Identified<string>>(
  options: SortableSingleOptions<Item> & SortableKeyboardOptions
): SortableKeyboard;
export function sortableKeyboard<Lists extends SortableListsRecord>(
  options: SortableMultiOptions<Lists> & SortableKeyboardOptions
): SortableKeyboard;
export function sortableKeyboard(
  options: KeyboardRecipeOptions
): SortableKeyboard {
  const state = recipeState(options);
  const axis = $derived(options.axis ?? 'y');
  const isDisabledForList = (listId: string) =>
    options.disabled?.(listId) ?? false;
  let navigation: KeyboardNavigation | undefined;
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
    navigation = createNavigation(dnd, state, () => axis, isDisabledForList);
    return () => {
      installed = false;
      navigation = undefined;
    };
  };
  return {
    plugin,
    navigation: {
      navigationOf(draggable) {
        if (!navigation) {
          throw new Error(
            `${PACKAGE_NAME}: install the sortable keyboard recipe plugin before keyboardSensor()`
          );
        }
        return locateItem(draggable.id, state.readLists()) !== undefined
          ? navigation
          : undefined;
      },
    },
  };
}

function createNavigation<Data, Plat extends AnyPlatform>(
  dnd: Dnd<Data, LayoutPlatform<Plat>>,
  state: SortableRecipeState,
  readAxis: () => 'x' | 'y',
  isDisabledForList: (listId: string) => boolean
): KeyboardNavigation {
  const platform = $derived(platformOf(dnd));
  let nextDragToken = 0;
  let activeDragToken = 0;

  function listRect(listId: string): Rect | undefined {
    const droppable = droppables(dnd).get(listDroppableId(listId));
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
    return droppables(dnd).has(listDroppableId(listId));
  }

  function orderedListIds(): string[] {
    const ids = Object.keys(state.readLists());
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

  function moveKeyboardItem(
    draggedId: string,
    targetListId: string,
    targetIndex: number,
    token: number,
    moveTo: (point: { x: number; y: number }) => void
  ): boolean {
    const lists = state.readLists();
    const located = locateItem(draggedId, lists);
    if (!located) {
      return false;
    }
    const { listId: sourceListId, item: draggedItem } = located;
    const targetItems = lists[targetListId];
    const sourceItems = lists[sourceListId];
    if (!targetItems || !sourceItems) {
      return false;
    }
    if (sourceListId === targetListId) {
      const index = Math.max(
        0,
        Math.min(targetIndex, Math.max(0, targetItems.length - 1))
      );
      if (index === located.index) {
        return false;
      }
      const remaining = removeItem(sourceItems, draggedId);
      state.writeLists({
        ...lists,
        [targetListId]: insertAt(remaining, draggedItem, index),
      });
    } else {
      const index = Math.max(0, Math.min(targetIndex, targetItems.length));
      state.writeLists({
        ...lists,
        [sourceListId]: removeItem(sourceItems, draggedId),
        [targetListId]: insertAt(targetItems, draggedItem, index),
      });
    }
    syncKeyboardTarget(targetListId, draggedId, token, moveTo);
    return true;
  }

  const navigation: KeyboardNavigation = {
    isDisabled(draggable) {
      const located = locateItem(draggable.id, state.readLists());
      return located ? isDisabledForList(located.listId) : true;
    },
    rovingGroup(draggable) {
      const lists = state.readLists();
      const located = locateItem(draggable.id, lists);
      if (!located) {
        return undefined;
      }
      const items = lists[located.listId];
      if (!items) {
        return undefined;
      }
      return {
        key: located.listId,
        ids: items.map((item) => item.id),
      };
    },
    start(
      op: KeyboardNavigationOperation
    ): KeyboardNavigationHandle | undefined {
      const lists = state.readLists();
      if (!locateItem(op.sourceId, lists)) {
        return undefined;
      }
      const token = ++nextDragToken;
      activeDragToken = token;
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
          const current = locateItem(op.sourceId, currentLists);
          if (!current) {
            return false;
          }
          const items = currentLists[current.listId];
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
            moveKeyboardItem(
              op.sourceId,
              current.listId,
              current.index - 1,
              token,
              op.moveTo
            );
            return true;
          }
          if (key === withinNext) {
            moveKeyboardItem(
              op.sourceId,
              current.listId,
              current.index + 1,
              token,
              op.moveTo
            );
            return true;
          }
          if (key === 'Home') {
            moveKeyboardItem(op.sourceId, current.listId, 0, token, op.moveTo);
            return true;
          }
          if (key === 'End') {
            moveKeyboardItem(
              op.sourceId,
              current.listId,
              items.length - 1,
              token,
              op.moveTo
            );
            return true;
          }
          if (key === crossPrev || key === crossNext) {
            const listIds = orderedListIds();
            const targetListId =
              listIds[
                listIds.indexOf(current.listId) + (key === crossNext ? 1 : -1)
              ];
            if (targetListId !== undefined) {
              const targetItems = currentLists[targetListId];
              if (targetItems) {
                moveKeyboardItem(
                  op.sourceId,
                  targetListId,
                  Math.min(current.index, targetItems.length),
                  token,
                  op.moveTo
                );
              }
            }
            return true;
          }
          return false;
        },
        describe(): KeyboardPosition | undefined {
          const current = locateItem(op.sourceId, state.readLists());
          if (!current) {
            return undefined;
          }
          const items = state.readLists()[current.listId];
          if (!items) {
            return undefined;
          }
          const position: KeyboardPosition = {
            position: current.index + 1,
            count: items.length,
          };
          if (hasListDroppable(current.listId)) {
            position.targetId = listDroppableId(current.listId);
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

function insertAt<T>(items: readonly T[], item: T, index: number): T[] {
  const next = [...items];
  next.splice(Math.max(0, Math.min(index, next.length)), 0, item);
  return next;
}
