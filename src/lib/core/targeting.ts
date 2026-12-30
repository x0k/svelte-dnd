// Targeting built on the platform's `rectOf`. Pass `resolveTarget` as a
// context option (`createDnd({ resolveTarget })`). `collisions()` exposes the
// full ranked list; both share `scoreDroppable()` so eligibility and scoring
// agree.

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
 * Detector score for one droppable (`null` when ineligible or missed).
 * `input.point` and `input.shape` describe the live drag geometry.
 * Eligibility comes from the entity store so `accepts()` and targeting agree.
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
 * Default targeting strategy: the highest-priority eligible droppable with
 * the lowest detector score. Pass it as `createDnd({ resolveTarget })`, or a
 * custom function to replace it. It measures with the platform's `rectOf`; to
 * use different geometry, patch `rectOf` or measure inside a droppable's
 * `detect`.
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
 * Every eligible droppable scored by the default detectors, ranked by
 * priority (higher first), then score (lower first), with ties in registration
 * order. Unaffected by any custom `resolveTarget`.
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
