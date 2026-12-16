// The default targeting strategy, published as its own subpath entry
// point (`@x0k/svelte-dnd/targeting`) so contexts with a custom
// resolver never bundle it. `resolveTarget` measures over the context
// platform's `rectOf` (see `Platform` in the core types), so it always
// measures exactly like `collisions()`, `accepts()`, and the plugins;
// the DOM adapter exports it specialized to
// `GenericResolveTarget<Platform<HTMLElement>>` (`@x0k/svelte-dnd/platforms/dom`).
// `collisions()` exposes the full ranked scoring for inspection and
// custom strategies.

import { rectContains } from './helpers/collision.ts';
import { INTERNALS, OP_STATE, OWNER, PLATFORM, STATE } from './internals.ts';
import type {
  AnyPlatform,
  Collision,
  CollisionInput,
  Dnd,
  Draggable,
  DragOperation,
  Droppable,
  PlatformElement,
  RectOf,
} from './model.ts';

export type { GenericResolveTarget } from './model.ts';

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
  const element = droppable[OWNER][INTERNALS].droppableElements.get(
    droppable.id
  );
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
 * The default targeting strategy: among registered, non-disabled
 * droppables that accept the source, picks by priority first (higher
 * wins — the nesting knob), then by detector score (lower wins).
 * Put it on the platform object passed to `createDnd` (as its
 * `resolveTarget` capability — a platform adapter specializes it to
 * its element type, e.g. `GenericResolveTarget<Platform<HTMLElement>>` in
 * `platforms/dom`), or compose with it in a custom resolver.
 *
 * Measurement always comes from the context's own platform
 * (`dnd[PLATFORM].rectOf` — the same source `collisions()` and
 * `accepts()` use, so all three always agree). To target against a
 * different measurement consistently, patch it on the platform
 * object before passing it to `createDnd` (e.g.
 * `{ ...platform, rectOf: layoutRectOf }`); to diverge for one
 * droppable only, measure inside its `detect` instead (as the
 * sortable preset does with `layoutRectOf`).
 */
export function resolveTarget<Data, Plat extends AnyPlatform>(
  dnd: Dnd<Data, Plat>,
  op: DragOperation<Data, Plat>
): Droppable<Data, Data, Plat> | undefined {
  const platform = dnd[PLATFORM];
  const state = dnd[INTERNALS];
  const draggable = state.draggables.get(op.sourceId);
  if (!draggable) {
    return undefined;
  }
  const input = op[OP_STATE].detectorInput;
  // Measure through the platform object (method call, so
  // method-style platforms keep their `this`).
  const measure: RectOf<PlatformElement<Plat>> = (element) =>
    platform.rectOf(element);
  let best: Droppable<Data, Data, Plat> | undefined;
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
 * Every droppable the default detector pipeline scores for this
 * operation (measured with the context platform's `rectOf`), ranked
 * by priority (higher first), then score (lower first), ties in
 * registration order. Uses detector scoring regardless of the
 * platform's configured `resolveTarget`; `targetOf(op)` remains the
 * resolver's actual pick.
 */
export function collisions<Data, Plat extends AnyPlatform>(
  dnd: Dnd<Data, Plat>,
  op: DragOperation<Data, Plat>
): Collision<Data, Plat>[] {
  const state = dnd[INTERNALS];
  const draggable = state.draggables.get(op.sourceId);
  const result: Collision<Data, Plat>[] = [];
  if (draggable) {
    const input = op[OP_STATE].detectorInput;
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
