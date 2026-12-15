// The default targeting strategy, published as its own subpath entry
// point (`svelte-dragdealer/targeting`) so contexts with a custom
// resolver never bundle it. Pass `resolveTarget` to
// `createDnd({ resolveTarget })`, or compose with it in a custom
// resolver. `collisions()` exposes the full ranked scoring for
// inspection and custom strategies.

import { rectContains } from './helpers/collision.ts';
import { INTERNALS, OP_STATE, STATE } from './internals.ts';
import type {
  Collision,
  CollisionInput,
  Dnd,
  Draggable,
  DragOperation,
  Droppable,
} from './model.ts';

/**
 * Eligibility + detector score for one droppable (`null` = ineligible or
 * miss). The input's `point`/`shape` are the operation's live objects.
 */
function scoreDroppable<Data>(
  draggable: Draggable<Data, Data>,
  droppable: Droppable<Data, Data>,
  input: CollisionInput
): number | null {
  const entityState = droppable[STATE];
  if (entityState.options.disabled?.() || !entityState.element?.isConnected) {
    return null;
  }
  if (!(entityState.options.accepts?.(draggable) ?? true)) {
    return null;
  }
  const rect = entityState.element.getBoundingClientRect();
  return (entityState.options.detect ?? rectContains)(input, rect);
}

/**
 * Default targeting strategy: among registered, non-disabled droppables that
 * accept the source, picks by priority first (higher wins — the nesting
 * knob), then by detector score (lower wins). Pass it as the `resolveTarget`
 * option of `createDnd`, or compose with it in a custom resolver.
 */
export function resolveTarget<Data>(
  dnd: Dnd<Data>,
  op: DragOperation<Data>
): Droppable<Data, Data> | undefined {
  const state = dnd[INTERNALS];
  const draggable = state.draggables.get(op.sourceId);
  if (!draggable) {
    return undefined;
  }
  const input = op[OP_STATE].detectorInput;
  let best: Droppable<Data, Data> | undefined;
  let bestScore = Infinity;
  let bestPriority = -Infinity;
  for (const droppable of state.droppables.values()) {
    const priority = droppable[STATE].options.priority ?? 0;
    // Prune: a strictly lower priority than the current best can never
    // win, whatever its score — skip eligibility, measurement and
    // detection for it entirely.
    if (priority < bestPriority) {
      continue;
    }
    const score = scoreDroppable(draggable, droppable, input);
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
 * Every droppable the default detector pipeline scores for this operation,
 * ranked by priority (higher first), then score (lower first), ties in
 * registration order. Uses detector scoring regardless of any custom
 * `resolveTarget`; `targetOf(op)` remains the resolver's actual pick.
 */
export function collisions<Data>(
  dnd: Dnd<Data>,
  op: DragOperation<Data>
): Collision<Data>[] {
  const state = dnd[INTERNALS];
  const draggable = state.draggables.get(op.sourceId);
  const result: Collision<Data>[] = [];
  if (draggable) {
    const input = op[OP_STATE].detectorInput;
    for (const droppable of state.droppables.values()) {
      const score = scoreDroppable(draggable, droppable, input);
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
