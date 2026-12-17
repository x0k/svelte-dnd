// The default targeting strategy, exported from the core barrel
// (`@x0k/svelte-dnd`). Both `resolveTarget` and `collisions()` measure over
// the context platform's `rectOf`, so they agree with `accepts()` and the
// plugins; the DOM adapter exports `resolveTarget` specialized to
// `Platform<HTMLElement>`.

import { rectContains, type CollisionInput } from '../helpers/collision.ts';
import type { Dnd } from './dnd.ts';
import type { Collision, Draggable, Droppable } from './entities.ts';
import { OWNER, PLATFORM, STATE } from './internals.ts';
import type { DragOperation } from './operations.svelte.ts';
import type { AnyPlatform, PlatformElement, RectOf } from './platform.ts';

/**
 * Eligibility + detector score for one droppable (`null` = ineligible
 * or miss). The input's `point`/`shape` are the operation's live
 * objects. `measure` is the platform's `rectOf`.
 */
function scoreDroppable<Data, Plat extends AnyPlatform>(
  draggable: Draggable<Data, Data, Plat>,
  droppable: Droppable<Data, Data, Plat>,
  input: CollisionInput,
  platform: Plat,
  measure: RectOf<PlatformElement<Plat>>
): number | null {
  const entityState = droppable[STATE];
  const element = droppable[OWNER][STATE].droppableElements.get(droppable.id);
  if (
    element === undefined ||
    entityState.options.disabled?.() ||
    !platform.isAttached(element)
  ) {
    return null;
  }
  if (!(entityState.options.accepts?.(draggable) ?? true)) {
    return null;
  }
  const rect = measure(element);
  return (entityState.options.detect ?? rectContains)(input, rect);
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
  const platform = dnd[PLATFORM];
  const state = dnd[STATE];
  const draggable = state.draggables.get(op.sourceId);
  if (!draggable) {
    return undefined;
  }
  const input = op[STATE].detectorInput;
  // Measure through the platform object (method call, so
  // method-style platforms keep their `this`).
  const measure: RectOf<PlatformElement<Plat>> = (element) =>
    platform.rectOf(element);
  let best: Droppable<Data, Data, Plat> | undefined;
  let bestScore = Infinity;
  let bestPriority = -Infinity;
  for (const droppable of state.droppables.values()) {
    const priority = droppable[STATE].options.priority ?? 0;
    // Lower priority than the current best can never win: skip it.
    if (priority < bestPriority) {
      continue;
    }
    const score = scoreDroppable(
      draggable,
      droppable,
      input,
      platform,
      measure
    );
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
  const state = dnd[STATE];
  const draggable = state.draggables.get(op.sourceId);
  const result: Collision<Data, Plat>[] = [];
  if (draggable) {
    const input = op[STATE].detectorInput;
    const platform = dnd[PLATFORM];
    const measure: RectOf<PlatformElement<Plat>> = (element) =>
      platform.rectOf(element);
    for (const droppable of state.droppables.values()) {
      const score = scoreDroppable(
        draggable,
        droppable,
        input,
        platform,
        measure
      );
      if (score !== null) {
        result.push({
          droppable,
          score,
          priority: droppable[STATE].options.priority ?? 0,
        });
      }
    }
  }
  result.sort((a, b) => b.priority - a.priority || a.score - b.score);
  return result;
}
