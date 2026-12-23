import type { PointerId } from '../core/index.js';
import type { Identified } from '../helpers/list.js';
import { locatePair } from './ids.js';
import type {
  SortableBehavior,
  SortableBehaviorContext,
  SortableEvent,
  SortableMove,
  SortablePosition,
  SortableSwap,
} from './state.js';

export interface MoveBehaviorOptions<
  Item extends Identified<string>,
  ListId extends string,
> {
  /** Apply pointer previews on `over` events (default) or only on drop. */
  live?: boolean;
  /**
   * Called with each individual move: every live preview, keyboard step,
   * drop, drop-out removal, and cancel restore. `from` is omitted for
   * foreign payload insertions and `to` is omitted for removals.
   */
  onMove: (move: SortableMove<Item, ListId>) => void;
}

function samePosition(
  a: SortablePosition<string>,
  b: SortablePosition<string>
): boolean {
  return a.listId === b.listId && a.index === b.index;
}

function moveTo<Item, ListId extends string>(
  item: Item,
  from?: SortablePosition<ListId>,
  to?: SortablePosition<ListId>
): SortableMove<Item, ListId> {
  const move: SortableMove<Item, ListId> = { item };
  if (from) {
    move.from = { ...from };
  }
  if (to) {
    move.to = { ...to };
  }
  return move;
}

function moveFromEvent<Item extends Identified<string>, ListId extends string>(
  event: SortableEvent<Item, ListId>,
  live: boolean
): SortableMove<Item, ListId> | undefined {
  const { phase, operation, source, target } = event;
  if (phase === 'start') {
    return undefined;
  }
  if (phase === 'cancel') {
    if (
      source.kind !== 'list' ||
      samePosition(source.position, source.origin)
    ) {
      return undefined;
    }
    return moveTo(source.item, source.position, source.origin);
  }
  if (operation === 'keyboard') {
    // Keyboard keys already applied each step; drop just commits.
    if (phase !== 'over') {
      return undefined;
    }
  } else if (phase === 'over' && (!live || source.kind === 'foreign')) {
    return undefined;
  }
  if (!target) {
    if (phase === 'drop') {
      if (operation === 'keyboard' || source.kind === 'foreign') {
        return undefined;
      }
      return moveTo(source.item, source.position);
    }
    // Pointer preview left every target: restore the original slot.
    if (
      source.kind !== 'list' ||
      samePosition(source.position, source.origin)
    ) {
      return undefined;
    }
    return moveTo(source.item, source.position, source.origin);
  }
  const from = source.kind === 'list' ? source.position : undefined;
  if (
    target.item?.id === source.item.id ||
    (from && from.listId === target.listId && from.index === target.index)
  ) {
    return undefined;
  }
  return moveTo(source.item, from, {
    listId: target.listId,
    index: target.index,
  });
}

/**
 * Built-in move recipe: translates raw events into sequential remove/insert
 * operations with one item at a time. Live preview, keyboard steps, foreign
 * drops, drop-out removals, and cancel/drop-out restores are handled.
 */
export function moveBehavior<
  Item extends Identified<string>,
  ListId extends string,
>(options: MoveBehaviorOptions<Item, ListId>): SortableBehavior<Item, ListId> {
  return (event) => {
    const move = moveFromEvent(event, options.live ?? true);
    if (move) {
      options.onMove(move);
    }
  };
}

export interface SwapBehaviorOptions<
  Item extends Identified<string>,
  ListId extends string,
> {
  /**
   * Called for a pointer drop swap or each immediate keyboard step.
   * Canceling a keyboard drag replays earlier steps in reverse through this
   * callback so the original arrangement is restored.
   */
  onSwap: (swap: SortableSwap<Item, ListId>) => void;
}

interface KeyboardSwapDrag {
  sourceId: string;
  history: string[];
}

function emitSwap<Item extends Identified<string>, ListId extends string>(
  options: SwapBehaviorOptions<Item, ListId>,
  context: SortableBehaviorContext<Item, ListId>,
  sourceId: string,
  targetId: string
): boolean {
  const [from, to] = locatePair(sourceId, targetId, context.readLists());
  if (!from || !to || (from.listId === to.listId && from.index === to.index)) {
    return false;
  }
  options.onSwap({
    item: from.item,
    from: { listId: from.listId as ListId, index: from.index },
    target: to.item,
    to: { listId: to.listId as ListId, index: to.index },
  });
  return true;
}

function reverseSwaps<Item extends Identified<string>, ListId extends string>(
  drag: KeyboardSwapDrag,
  options: SwapBehaviorOptions<Item, ListId>,
  context: SortableBehaviorContext<Item, ListId>
): void {
  for (let i = drag.history.length - 1; i >= 0; i--) {
    emitSwap(options, context, drag.sourceId, drag.history[i]!);
  }
  drag.history.length = 0;
}

/**
 * Built-in swap recipe: swaps the dragged item with the hovered item once on
 * pointer drop. Keyboard steps swap immediately; canceling a keyboard drag
 * restores through reverse swaps.
 */
export function swapBehavior<
  Item extends Identified<string>,
  ListId extends string,
>(options: SwapBehaviorOptions<Item, ListId>): SortableBehavior<Item, ListId> {
  const keyboardDrags = new WeakMap<
    SortableBehaviorContext<Item, ListId>,
    Map<PointerId, KeyboardSwapDrag>
  >();
  function dragsOf(
    context: SortableBehaviorContext<Item, ListId>
  ): Map<PointerId, KeyboardSwapDrag> {
    let drags = keyboardDrags.get(context);
    if (!drags) {
      drags = new Map();
      keyboardDrags.set(context, drags);
    }
    return drags;
  }
  return (event, context) => {
    if (event.operation !== 'keyboard') {
      if (
        event.phase === 'drop' &&
        event.source.kind === 'list' &&
        event.target?.item &&
        event.target.item.id !== event.source.item.id
      ) {
        emitSwap(options, context, event.source.item.id, event.target.item.id);
      }
      return;
    }
    const drags = dragsOf(context);
    if (event.phase === 'drop') {
      drags.delete(event.dragId);
      return;
    }
    if (event.phase === 'cancel') {
      const drag = drags.get(event.dragId);
      if (drag) {
        reverseSwaps(drag, options, context);
        drags.delete(event.dragId);
      }
      return;
    }
    if (
      event.phase !== 'over' ||
      event.source.kind !== 'list' ||
      !event.target?.item ||
      event.target.item.id === event.source.item.id
    ) {
      return;
    }
    const sourceId = event.source.item.id;
    const targetId = event.target.item.id;
    if (emitSwap(options, context, sourceId, targetId)) {
      let drag = drags.get(event.dragId);
      if (!drag) {
        drag = { sourceId, history: [] };
        drags.set(event.dragId, drag);
      }
      drag.history.push(targetId);
    }
  };
}
