// Targeting built on the context platform's `rectOf`. Pass `resolveTarget`
// as the explicit context option (`createDnd({ resolveTarget })`);
// `collisions()` exposes the full ranked list and both share
// `scoreDroppable()` so eligibility and detector scoring agree.

import type { CollisionInput } from '../helpers/collision.js';
import type { Dnd } from './dnd.js';
import {
  asDroppable,
  type Collision,
  type Draggable,
  type Droppable,
} from './entities.js';
import { asRuntime } from './model.js';
import { asOperation, type DragOperation } from './operations.svelte.js';
import type { AnyPlatform } from './platform.js';
import type { DndRuntime } from './runtime.js';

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
  op: DragOperation<Data, Plat>,
  input: CollisionInput,
  platform: Plat
): number | null {
  const current = asDroppable(state.currentDroppable(droppable));
  if (!state.isEligible(current, draggable)) {
    return null;
  }
  const element = state.droppableElements.get(current.id);
  if (element === undefined) {
    return null;
  }
  return current.detect({
    point: input.point,
    shape: input.shape,
    rect: platform.rectOf(element),
    droppable: current,
    draggable,
    op,
  });
}

/**
 * The default targeting strategy: the highest-priority eligible droppable
 * with the lowest detector score. Pass it as `createDnd({ resolveTarget })`,
 * or pass a different function to customize. Measurement uses the
 * context platform's `rectOf`; to target with different geometry, patch
 * `rectOf` on the platform or measure inside a droppable's `detect`.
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
  const input = asOperation(op).detectorInput;
  let best: Droppable<Data, Data, Plat> | undefined;
  let bestScore = Infinity;
  let bestPriority = -Infinity;
  for (const registered of state.droppables.values()) {
    const droppable = state.currentDroppable(registered);
    const priority = asDroppable(droppable).priority;
    // A lower-priority droppable can never beat the current best.
    if (priority < bestPriority) {
      continue;
    }
    const score = scoreDroppable(
      state,
      draggable,
      droppable,
      op,
      input,
      platform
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
  const state = asRuntime(dnd);
  const draggable = state.draggables.get(op.sourceId);
  const result: Collision<Data, Plat>[] = [];
  if (draggable) {
    const input = asOperation(op).detectorInput;
    const platform = state.platform;
    for (const registered of state.droppables.values()) {
      const droppable = state.currentDroppable(registered);
      const score = scoreDroppable(
        state,
        draggable,
        droppable,
        op,
        input,
        platform
      );
      if (score !== null) {
        result.push({
          droppable,
          score,
          priority: asDroppable(droppable).priority,
        });
      }
    }
  }
  result.sort((a, b) => b.priority - a.priority || a.score - b.score);
  return result;
}
