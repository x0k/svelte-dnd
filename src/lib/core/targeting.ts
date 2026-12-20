// The default targeting strategy, exported from the core barrel
// (`@x0k/svelte-dnd`). Both `resolveTarget` and `collisions()` measure over
// the context platform's `rectOf`, so they agree with `accepts()` and the
// plugins; the DOM adapter exports `resolveTarget` specialized to
// `Platform<HTMLElement>`.

import { rectContains, type CollisionInput } from '../helpers/collision.ts';
import type { Dnd } from './dnd.ts';
import type { Collision, Draggable, Droppable } from './entities.ts';
import { asDroppable, asOperation, asRuntime } from './internals.ts';
import type { DragOperation } from './operations.svelte.ts';
import type { AnyPlatform } from './platform.ts';
import type { DndRuntime } from './runtime.ts';

/**
 * Eligibility + detector score for one droppable (`null` = ineligible
 * or miss). The input's `point`/`shape` are the operation's live
 * objects. Eligibility is delegated to the entity store so `accepts()`
 * and targeting always agree.
 */
function scoreDroppable<Data, Plat extends AnyPlatform>(
  state: DndRuntime<Data, Plat>,
  draggable: Draggable<Data, Data, Plat>,
  droppable: Droppable<Data, Data, Plat>,
  input: CollisionInput,
  platform: Plat
): number | null {
  const current = state.currentDroppable(droppable);
  if (!state.isEligible(current, draggable)) {
    return null;
  }
  const element = state.droppableElements.get(current.id);
  if (element === undefined) {
    return null;
  }
  const rect = platform.rectOf(element);
  return (asDroppable(current).state.options.detect ?? rectContains)(
    input,
    rect
  );
}

/**
 * The default targeting strategy: among eligible droppables, picks by
 * priority first (higher wins), then detector score (lower wins). Put it
 * on the platform object passed to `createDnd`, or compose with it in a
 * custom resolver. Measurement uses the context platform's `rectOf`; to
 * target with different geometry, patch `rectOf` on the platform or
 * measure inside a droppable's `detect`.
 */
export function resolveTarget<Data, Plat extends AnyPlatform>(
  dnd: Dnd<Data, Plat>,
  op: DragOperation<Data, Plat>
): Droppable<Data, Data, Plat> | undefined {
  const state = asRuntime(dnd);
  const platform = state.platform;
  const draggable = state.draggables.get(op.sourceId);
  if (!draggable) {
    return undefined;
  }
  const input = asOperation(op).state.detectorInput;
  let best: Droppable<Data, Data, Plat> | undefined;
  let bestScore = Infinity;
  let bestPriority = -Infinity;
  for (const registered of state.droppables.values()) {
    const droppable = state.currentDroppable(registered);
    const priority = asDroppable(droppable).state.options.priority ?? 0;
    // Lower priority than the current best can never win: skip it.
    if (priority < bestPriority) {
      continue;
    }
    const score = scoreDroppable(state, draggable, droppable, input, platform);
    if (score === null) {
      continue;
    }
    if (priority > bestPriority || score < bestScore) {
      best = droppable;
      bestScore = score;
      bestPriority = priority;
    }
  }
  return best;
}

/**
 * Every eligible droppable scored by the default detector pipeline, ranked
 * by priority (higher first), then score (lower first), ties in
 * registration order. Independent of any custom `resolveTarget`.
 */
export function collisions<Data, Plat extends AnyPlatform>(
  dnd: Dnd<Data, Plat>,
  op: DragOperation<Data, Plat>
): Collision<Data, Plat>[] {
  const state = asRuntime(dnd);
  const draggable = state.draggables.get(op.sourceId);
  const result: Collision<Data, Plat>[] = [];
  if (draggable) {
    const input = asOperation(op).state.detectorInput;
    const platform = state.platform;
    for (const registered of state.droppables.values()) {
      const droppable = state.currentDroppable(registered);
      const score = scoreDroppable(
        state,
        draggable,
        droppable,
        input,
        platform
      );
      if (score !== null) {
        result.push({
          droppable,
          score,
          priority: asDroppable(droppable).state.options.priority ?? 0,
        });
      }
    }
  }
  result.sort((a, b) => b.priority - a.priority || a.score - b.score);
  return result;
}
