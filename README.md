# svelte-dragdealer

A small, headless drag-and-drop engine for Svelte 5. No classes, no public
state: every record is an opaque object whose internals live behind
private symbols, reachable only through free getter/action functions.

```sh
npm i svelte-dragdealer
```

## Mental model

- **Opaque records.** `Dnd`, `Draggable`, `Droppable` and `DragOperation`
  expose no public properties or methods (identity fields `id`, `pointerId`
  and `sourceId` aside). All state is stored under private symbols that are
  not re-exported from the entry point, so the only way in is the function
  API: `status(dnd)`, `isOver(droppable)`, `positionOf(op)`,
  `isDisabled(entity)`, `drag(entity)`, ... Advanced plugin authors can
  import the symbol keys deliberately from `svelte-dragdealer/internals`.
- **One payload type per context.** `createDnd<Data>()` — use a union or a
  base interface when different kinds of items travel through one context.
- **Free functions.** Behavior is tree-shakable: sensors, feedback and
  autoscroll are plugins; per-entity behavior is supplied as option hooks.
- **Multi-pointer core.** Every active drag is an operation keyed by
  `pointerId`; `operations(dnd)` exposes all of them, `operation(dnd)` is
  the common single-drag case. The bundled `pointerSensor` tracks only
  the primary pointer; concurrent operations are for custom or
  programmatic sensors (drive them with `moveDrag`/`stopDrag` by
  `pointerId`).

## Quick start

```svelte
<script lang="ts">
  import {
    createDnd,
    createDraggable,
    createDroppable,
    drag,
    drop,
    isDragged,
    isOver,
  } from 'svelte-dragdealer';
  import { ghost } from 'svelte-dragdealer/plugins/ghost';
  import { pointerSensor } from 'svelte-dragdealer/plugins/pointer-sensor';
  import { resolveTarget } from 'svelte-dragdealer/targeting';

  interface Item {
    id: string;
    label: string;
  }

  let portalEl: HTMLDivElement;

  const dnd = createDnd<Item>({
    resolveTarget,
    plugins: [pointerSensor(), ghost({ portalTo: () => portalEl })],
  });

  let items = $state<Item[]>([
    { id: '1', label: 'Foo' },
    { id: '2', label: 'Bar' },
  ]);

  function moveIntoZone(id: string) {
    // move item `id` into this container
  }

  const zone = createDroppable(dnd, {
    id: 'zone',
    onDrop({ draggable }) {
      moveIntoZone(draggable.id);
    },
  });
</script>

<div bind:this={portalEl}>
  <div class={['zone', isOver(zone) && 'over']} {@attach drop(zone)}>
    {#each items as item (item.id)}
      {const draggable = $derived(
        createDraggable(dnd, {
          id: item.id,
          data: () => item,
        })
      )}
      <div
        class={['item', isDragged(draggable) && 'dragged']}
        {@attach drag(draggable)}
      >
        {item.label}
      </div>
    {/each}
  </div>
</div>
```

Dispose a context with `dnd[Symbol.dispose]()` (or `using dnd = createDnd(...)`)
to cancel active drags and run plugin cleanups. Disposal is idempotent, and
creating/subscribing on a disposed context throws rather than half-working.

## API

### Context

| Function                                                                     | Description                                                                                    |
| ---------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------- |
| `createDnd(options)`                                                         | Creates a context. Options: `resolveTarget` (required), `plugins`, `modifiers`.                |
| `status(dnd)`                                                                | `'idle' \| 'dragging'` (reactive).                                                             |
| `operations(dnd)` / `operation(dnd)`                                         | All / first active `DragOperation`.                                                            |
| `draggables(dnd)` / `droppables(dnd)`                                        | Reactive registry views (`ReadonlyMap`).                                                       |
| `subscribe(dnd, type, handler)`                                              | Monitor: `beforeStart`, `start`, `move`, `over`, `beforeDrop`, `drop`, `cancel`, `finish`.     |
| `subscribeRegistry(dnd, listener)`                                           | Notified when entities attach/detach and when a draggable's handles change (what sensors use). |
| `startDrag(dnd, init)` / `moveDrag(...)` / `stopDrag(dnd, pointerId, opts?)` | Actions for sensors and programmatic drags.                                                    |
| `inspectDnd(dnd)`                                                            | Plain-data snapshot (status, operations, entity ids) for logging/tests.                        |
| `ownerOf(entity \| op)`                                                      | The owning `Dnd`.                                                                              |

`beforeDrop.preventDefault()` downgrades a drop to a cancel;
`beforeStart.preventDefault()` vetoes a drag start entirely. Event payloads
carry the `DragOperation`; resolve entities with `sourceOf(op)` / `targetOf(op)`,
geometry with `positionOf(op)` (snapshot) / `currentPointOf(op)` (live,
zero-allocation, for hot paths) / `deltaOf(op)` / `shapeOf(op)` / `targetIdOf(op)`.
Refresh a stale activation shape mid-drag with `updateShape(op, shape)`.

### Entities

| Function                                                                             | Description                                                                                                                                                 |
| ------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `createDraggable(dnd, options)`                                                      | Options: `id`, `data?: () => Item \| undefined` (lazy), `disabled?: () => boolean`, hooks below.                                                            |
| `createDroppable(dnd, options)`                                                      | Options: `id`, `accepts?`, `detect?`, `priority?`, `disabled?: () => boolean`, hooks below.                                                                 |
| `drag(entity)` / `drop(entity)`                                                      | Attachments binding an element to the role.                                                                                                                 |
| `dragHandle(entity)`                                                                 | Attachment binding a handle element (apply to several; may live outside the draggable's subtree — sensors bind it directly and rebind when handles change). |
| `elementOf(entity)` / `handleOf(entity)` / `handlesOf(entity)` / `payloadOf(entity)` | Entity reads (`handleOf` = first handle; `data` and drop payloads are live `DeepReadonly<T>` views).                                                        |
| `isDragged(e)` / `isOver(e)`                                                         | Reactive predicates for templates.                                                                                                                          |
| `isDisabled(e)`                                                                      | Disabled state, read lazily from options.                                                                                                                   |
| `accepts(droppable, draggable)`                                                      | Would targeting consider this droppable for that draggable right now (connected, enabled, `accepts` predicate passes — eligibility only, not the hit test)? |

Hooks receive a single context object:
`onStart({ draggable, op })`, `onMove({ draggable, op, event })`,
`onBeforeDrop({ data, draggable, op })` for draggables, and
`onEnter`/`onLeave({ droppable, draggable, op })`,
`onMove({ droppable, draggable, op, event })`,
`onDrop({ data, droppable, draggable, op })` for droppables
(`draggable` is always the dragged source; `data` is `undefined` when the
source provides no payload).

**Hooks vs monitor.** Hooks are per-entity behavior: they fire only for
their entity, need no subscription management, and are where move semantics
live (`onBeforeDrop` unmounts, `onMove` resizes). The monitor (`subscribe`)
is for global observation across all operations — plugins, logging,
cleanup of transient resources on `finish` — and for the two global vetoes,
`beforeStart.preventDefault()` and `beforeDrop.preventDefault()`. Ordering
within a move: monitor `move` →
target `onLeave`/`onEnter`/`onMove` → source `onMove`. Within a stop:
target `onLeave` → (new target `onEnter`/`over`, if re-resolution at stop
lands somewhere the pointer never entered) → monitor `beforeDrop` →
source `onBeforeDrop` → monitor `drop` → target `onDrop` → monitor
`finish`. `finish` (and deregistration) are guaranteed even if a hook
throws — the error then propagates to the caller/sensor — and the
`finish` reason reflects the actual outcome: `'drop'` only once drop
delivery (`drop` monitor / target `onDrop`) has begun, `'cancel'` if a
hook throws before that. Inside `onEnter`/`over` the operation's target
is already the new droppable (`targetOf(op)` / `isOver(...)` agree);
inside `onLeave` it is still the droppable being left. Reentrant
`stopDrag`/`moveDrag` calls for an operation that is already stopping
are ignored.

Factories memoize by `id` per context (get-or-create): calling
`createDraggable` again for the same item (e.g.
`{const x = $derived(createDraggable(...))}` in an `{#each}`) returns the
stable instance and _replaces_ its stored options, so fresh hooks and
`data` closures from a re-render take effect immediately — no stale
first-call closures.

`disabled` is a lazy reader (`disabled: () => item.locked`), evaluated on
every check, symmetric with `data`. A bare boolean is deliberately not
accepted: it would freeze at creation time.

Entity identity caches live as long as the context — by design. Detaching
is temporary in remounts/FLIP animations (a replacement node often attaches
before the old cleanup runs), so evicting on detach would break identity
stability and resurrect a _new_ entity object for the same id on the next
render. Scope contexts per surface instead of keeping one forever-global
context over an unbounded id space.

### Collision detection

Per-droppable `detect` option; built-ins `rectContains` (default hit test,
first hit wins ties), `rectIntersection` (negative overlap area, for large
draggables) and `closestCenter` (nearest centre, never misses) — import them
from `svelte-dragdealer/collision`.
A detector returns a score (lower wins) or `null` (miss). Resolution ranks
by the droppable's `priority` option first (higher wins, default `0`) —
the nesting knob: give a container a higher priority than the items inside
it instead of encoding that in detector scores.

Geometry helpers on the same subpath: `layoutRect(el)` (the element's
layout box ignoring CSS transforms — use it instead of
`getBoundingClientRect` for hit tests/midpoints while FLIP animations are
in flight), `midpoint(rect)`, and `insertionIndex(point, rects, axis?)`
(first rect whose midpoint is past the point, for precise placement).

### Custom targeting

Targeting is a required `createDnd` option: the installed `resolveTarget`
fully owns it — returning `undefined` means "no target". The default
strategy (priority first, then detector score) lives at
`svelte-dragdealer/targeting`, next to `collisions(dnd, op)`, the full
ranked detector scores; pass `resolveTarget` from there for default
targeting (as in the quick start), or compose a custom resolver with it.
Keeping the default in its own entry point means custom-resolver
contexts never bundle its scoring code:

```ts
import { resolveTarget } from 'svelte-dragdealer/targeting';

const dnd = createDnd({
  resolveTarget: (dnd, op) => {
    const candidate = resolveTarget(dnd, op); // default strategy
    return isForbidden(candidate) ? undefined : candidate;
  },
});
```

### Plugins

A plugin is `(dnd) => Unsubscribe`, receiving only the public function API.
Plugin contract: a factory must not throw after acquiring resources unless
it cleans them up itself first, and the returned cleanup must be idempotent
and must not throw. Disposal first stops active operations (while the
context is still alive, so `finish` handlers can still subscribe or create
entities during teardown), then marks the context disposed and runs
cleanups in plugin order without isolating failures — a throwing hook or
cleanup propagates and later work may not run. Plugins own their errors.
Bundled plugins are published as subpath entry points
(`svelte-dragdealer/plugins/pointer-sensor`, `…/ghost`, `…/autoscroll`,
`…/keyboard-sensor`) and are deliberately not re-exported from the barrel.
Custom plugins that truly need the symbol keys can import them from
`svelte-dragdealer/internals` — day-to-day plugins should stay on the
public API above.

- `pointerSensor({ threshold = 4, delay = 0, interactive? })` — pointer
  events, activation threshold/delay (delay activates on a timer once
  crossed, without needing another move), drag handles (bound directly,
  inside or outside the draggable's subtree), interactive-element
  ignoring, Escape/contextmenu cancel, click suppression after a
  completed drop (bounded, and cleared when the plugin is disposed).
  Moves are coalesced to one collision pass per animation frame.
- **Modifiers** rewrite move points before collision (context-level via
  `createDnd({ resolveTarget, modifiers })`, then per-draggable via its `modifiers`
  option) — the operation-level transform pipeline monitor subscribers
  cannot provide from outside. Factories exported from
  `svelte-dragdealer/modifiers`: `restrictToAxis('x' | 'y')`,
  `snapToGrid(size)`.
- `keyboardSensor({ step = 24, announce = true })` — Space/Enter picks up,
  arrows move (Shift = ×4), Space/Enter drops, Escape cancels; polite
  live-region announcements. Built entirely on the public plugin API.
- `ghost({ portalTo?, class?, zIndex? })` — fixed-position clone following
  the pointer, preserving the grab offset.
- `autoscroll({ edgeZone = 40, maxSpeed = 600 })` — edge-zone scrolling of
  scrollable ancestors (falling back to the document) during drags.

**Sortable preset** (`svelte-dragdealer/plugins/sortable`, a factory rather
than a plugin): `createSortableList(dnd, { items, onItemsChange })` for a
single list or `createSortableLists(dnd, { lists, onListsChange })` for
several, with `axis`/`live` options.
`sortable.item(item)` returns the `{ draggable, droppable }` pair to attach
in your `{#each}`; in multi-list mode `sortable.list(listId)` returns the
container droppable for empty/overshoot areas. Placement is midpoint-precise
and live by default (set `live: false` for drop-only), measured from layout
boxes, and a cancel restores the order snapshot taken at drag start
(snapshots are per-pointer; cancelling one of several concurrent drags
restores the whole lists and can overwrite another drag's live
reorders — concurrent sortable drags are not supported). Dispose the
sortable (`sortable[Symbol.dispose]()`) before the context.
Underneath it use the immutable list utilities from
`svelte-dragdealer/list` directly when you roll your own:
`moveItem(items, id, beforeId?)`, `insertItem(items, item, beforeId?)`,
`removeItem(items, id)` — each returns a new array, or the original
reference when the move is a no-op.

## Component-style usage & monitors

The function API composes into components without any library-provided
components. A per-item component is the idiomatic shape (the component
instance _is_ the entity lifetime; re-renders replace its options):

```svelte
<!-- SortableRow.svelte -->
<script lang="ts">
  import { drag, drop, isDragged } from 'svelte-dragdealer';
  import type { SortableList } from 'svelte-dragdealer/plugins/sortable';

  interface Item {
    id: string;
    label: string;
    locked?: boolean;
  }

  let { sortable, item }: { sortable: SortableList<Item>; item: Item } =
    $props();
  const entities = $derived(sortable.item(item));
</script>

<div
  class={['row', isDragged(entities.draggable) && 'dragged']}
  {@attach drag(entities.draggable)}
  {@attach drop(entities.droppable)}
>
  {item.label}
</div>
```

Parents just render `<SortableRow sortable={sortable} {item} />` per item in
a keyed `{#each}` — no per-item factory calls in the parent template.
(The showcase's `WrapperDemo` does exactly this, plus a monitor.)

Monitors (`subscribe`) are plain subscriptions. Inline one as an attachment
(a one-off helper function buys nothing — extract one only when the same
monitor is attached in many places), or effect-scope it:

```svelte
<!-- Attachment form: subscribes on mount, unsubscribes on unmount -->
<div
  {@attach () =>
    subscribe(dnd, 'move', ({ op }) => {
      /* … */
    })}
>
```

```ts
// $effect form inside a component:
$effect(() => subscribe(dnd, 'finish', ({ reason }) => log(reason)));
```

## Consumer patterns

These mirror the two motivating consumers (a tiling UI and a form-schema
builder previously built on a class-based DnD core and on dnd-kit).

**Continuous drags without a drop** (split-pane resizers): create a
draggable with `onStart`/`onMove` hooks and no droppable involved; read
`deltaOf(op)` or `positionOf(op)` inside `onMove`. Use a separate context
without the `ghost` plugin so nothing is cloned.

**Move semantics** (tabs, tree nodes): the source unmount/removal happens
in the draggable's `onBeforeDrop` hook, which runs after `beforeDrop`
prevention and before the target's `onDrop`. Snapshot-dependent payloads
should be captured in `onStart` and returned from `data: () => snapshot`.

**Segmented drop targets** (edge-aware insertion): compute the segment in
the droppable's `onMove` from `positionOf(op).current` and `elementOf(target)`,
store it in your own `$state`, and branch on it in `onDrop`.

**Thin drop indicators**: many small droppables (2px bars between list
items) work with the default `rectContains` detector; the drop index is
decided by the consumer in `onDrop`.

**Type-filtered drops**: `createDroppable<Item, Accepted>(dnd, { accepts, onDrop })`
narrows the payload type by predicate; `accepts(droppable, draggable)`
exposes the full targeting-eligibility check (predicate, disabled
state, connection — not the hit test) for `isReady`-style UI (“would
this accept the current drag right now?”).

## Behavior notes

- Escape and contextmenu cancel **all** concurrent drags.
- The `move` monitor and move hooks carry a pointer `event` only for
  pointer-driven moves; keyboard/programmatic moves carry none (read
  `currentPointOf(op)`). `drop`/`cancel`/`finish` payloads carry the
  event that stopped the drag when the sensor supplied one
  (`StopOperationOptions.event`).
- Drops are delivered synchronously (`flushSync`); `data` is the live
  payload as a `DeepReadonly<T>` view (identity preserved, mutation
  prevented at compile time) — snapshot it yourself with `$state.snapshot`
  in a handler if you need a detached copy.
- Target `onMove` also fires on the entering move (after `onEnter`), so
  segment computations in `onMove` are never stale at drop time.
- Operations are keyed by `pointerId`; starting a drag for a pointer that
  already has one — or for a source already being dragged — cancels the
  previous operation (one active drag per pointer and per source).
- A disposed context rejects new work: `createDraggable`/`createDroppable`,
  `subscribe`, and `startDrag` throw, instead of leaving half-disposed
  zombie state behind.

## Development

```sh
nix develop   # Node, pnpm and version-matched Playwright browsers
pnpm install
pnpm check    # svelte-check
pnpm test:unit -- --run
pnpm test:e2e # browser drag tests against the showcase
pnpm build    # showcase + package build (svelte-package + publint)
pnpm dev      # showcase app
```
