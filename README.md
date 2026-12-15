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
  API: `status(dnd)`, `isOver(droppable)`, `position(op)`,
  `isDisabled(entity)`, `drag(entity)`, ... Advanced plugin authors can
  import the symbol keys deliberately from `svelte-dragdealer/internals`.
- **One payload type per context.** `createDnd<Data>()` — use a union or a
  base interface when different kinds of items travel through one context.
- **Free functions.** Behavior is tree-shakable: sensors, feedback and
  autoscroll are plugins; per-entity behavior is supplied as option hooks.
- **Multi-pointer ready.** Every active drag is an operation keyed by
  `pointerId`; `operations(dnd)` exposes all of them, `operation(dnd)` is
  the common single-drag case.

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

  interface Item {
    id: string;
    label: string;
  }

  let portalEl: HTMLDivElement;

  const dnd = createDnd<Item>({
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
    onDrop(_data, draggable) {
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
to cancel active drags and run plugin cleanups. Disposal is idempotent.

## API

### Context

| Function                                                                     | Description                                                                                |
| ---------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------ |
| `createDnd(options?)`                                                        | Creates a context. Options: `plugins`, `resolveTarget`, `modifiers`.                       |
| `status(dnd)`                                                                | `'idle' \| 'dragging'` (reactive).                                                         |
| `operations(dnd)` / `operation(dnd)`                                         | All / first active `DragOperation`.                                                        |
| `draggables(dnd)` / `droppables(dnd)`                                        | Reactive registry views (`ReadonlyMap`).                                                   |
| `subscribe(dnd, type, handler)`                                              | Monitor: `beforeStart`, `start`, `move`, `over`, `beforeDrop`, `drop`, `cancel`, `finish`. |
| `subscribeRegistry(dnd, listener)`                                           | Notified when entities attach/detach (what sensors use).                                   |
| `startDrag(dnd, init)` / `moveDrag(...)` / `stopDrag(dnd, pointerId, opts?)` | Actions for sensors and programmatic drags.                                                |
| `resolveTarget(dnd, op)`                                                     | Default targeting strategy; compose with it in custom resolvers.                           |
| `collisions(dnd, op)`                                                        | Full ranked detector scores (best first), not just the winner.                             |
| `owner(entity \| op)`                                                        | The owning `Dnd`.                                                                          |

`beforeDrop.preventDefault()` downgrades a drop to a cancel;
`beforeStart.preventDefault()` vetoes a drag start entirely. Event payloads
carry the `DragOperation`; resolve entities with `source(op)` / `target(op)`,
geometry with `position(op)` (snapshot) / `currentPoint(op)` (live,
zero-allocation, for hot paths) / `delta(op)` / `shape(op)` / `targetId(op)`.

### Entities

| Function                                              | Description                                                                       |
| ----------------------------------------------------- | --------------------------------------------------------------------------------- |
| `createDraggable(dnd, options)`                       | Options: `id`, `data?: () => Item \| undefined` (lazy), `disabled?`, hooks below. |
| `createDroppable(dnd, options)`                       | Options: `id`, `accepts?`, `detect?`, `disabled?`, hooks below.                   |
| `drag(entity)` / `drop(entity)`                       | Attachments binding an element to the role.                                       |
| `dragHandle(entity)`                                  | Attachment restricting activation to a handle element.                            |
| `element(entity)` / `handle(entity)` / `data(entity)` | Entity reads (`data` and drop payloads are live `DeepReadonly<T>` views).         |
| `isDragged(e)` / `isOver(e)`                          | Reactive predicates for templates.                                                |
| `isDisabled(e)`                                       | Disabled state, read lazily from options.                                         |
| `accepts(droppable, draggable)`                       | Would this droppable accept that draggable right now?                             |

Draggable hooks: `onStart(draggable, op)`, `onMove(draggable, op, event?)`,
`onBeforeDrop(data, draggable, op)`.
Droppable hooks: `onEnter` / `onMove` / `onLeave` `(draggable, op)`,
`onDrop(data, draggable, op)`.

**Hooks vs monitor.** Hooks are per-entity behavior: they fire only for
their entity, need no subscription management, and are where move semantics
live (`onBeforeDrop` unmounts, `onMove` resizes). The monitor (`subscribe`)
is for global observation across all operations — plugins, logging,
cleanup of transient resources on `finish` — and for the two global vetoes,
`beforeStart.preventDefault()` and `beforeDrop.preventDefault()`. Ordering
within a move: monitor `move` →
target `onLeave`/`onEnter`/`onMove` → source `onMove`. Within a stop:
target `onLeave` → monitor `beforeDrop` → source `onBeforeDrop` → monitor
`drop` → target `onDrop` → monitor `finish`.

Factories memoize by `id` per context (get-or-create): calling
`createDraggable` again for the same item (e.g.
`{const x = $derived(createDraggable(...))}` in an `{#each}`) returns the
stable instance — the first call's options win, so mutations to that
options object (e.g. `disabled`) are preserved across re-renders.

Options objects are kept by reference and read lazily, so getters on your
options stay live — including `disabled`: define a getter on your options
object for reactive control (`get disabled() { return ancestorIsDragged; }`),
or mutate the field on your retained options object.

### Collision detection

Per-droppable `detect` option; built-ins `rectContains` (default hit test,
first hit wins ties), `rectIntersection` (negative overlap area, for large
draggables) and `closestCenter` (nearest centre, never misses) — import them
from `svelte-dragdealer/lib/collision`.
A detector returns a score (lower wins) or `null` (miss).

Geometry helpers on the same subpath: `layoutRect(el)` (the element's
layout box ignoring CSS transforms — use it instead of
`getBoundingClientRect` for hit tests/midpoints while FLIP animations are
in flight), `midpoint(rect)`, and `insertionIndex(point, rects, axis?)`
(first rect whose midpoint is past the point, for precise placement).

### Custom targeting

An installed `resolveTarget` fully owns targeting — returning `undefined`
means "no target":

```ts
const dnd = createDnd({
  resolveTarget: (dnd, op) => {
    const candidate = resolveTarget(dnd, op); // built-in strategy
    return isForbidden(candidate) ? undefined : candidate;
  },
});
```

### Plugins

A plugin is `(dnd) => Unsubscribe`, receiving only the public function API.
Bundled plugins are published as subpath entry points
(`svelte-dragdealer/plugins/pointer-sensor`, `…/ghost`, `…/autoscroll`,
`…/keyboard-sensor`) and are deliberately not re-exported from the barrel.
Custom plugins that truly need the symbol keys can import them from
`svelte-dragdealer/internals` — day-to-day plugins should stay on the
public API above.

- `pointerSensor({ threshold = 4, delay = 0, interactive? })` — pointer
  events, activation threshold/delay, drag handles, interactive-element
  ignoring, Escape/contextmenu cancel, click suppression after a drag.
- **Modifiers** rewrite move points before collision (context-level via
  `createDnd({ modifiers })`, then per-draggable via its `modifiers`
  option) — the operation-level transform pipeline monitor subscribers
  cannot provide from outside. Factories exported from
  `svelte-dragdealer/lib/modifiers`: `restrictToAxis('x' | 'y')`,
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
(per-pointer snapshots, so concurrent drags don't clobber each other).
Underneath it use the immutable list utilities from
`svelte-dragdealer/lib/list` directly when you roll your own:
`moveItem(items, id, beforeId?)`, `insertItem(items, item, beforeId?)`,
`removeItem(items, id)` — each returns a new array, or the original
reference when the move is a no-op.

## Consumer patterns

These mirror the two motivating consumers (a tiling UI and a form-schema
builder previously built on a class-based DnD core and on dnd-kit).

**Continuous drags without a drop** (split-pane resizers): create a
draggable with `onStart`/`onMove` hooks and no droppable involved; read
`delta(op)` or `position(op)` inside `onMove`. Use a separate context
without the `ghost` plugin so nothing is cloned.

**Move semantics** (tabs, tree nodes): the source unmount/removal happens
in the draggable's `onBeforeDrop` hook, which runs after `beforeDrop`
prevention and before the target's `onDrop`. Snapshot-dependent payloads
should be captured in `onStart` and returned from `data: () => snapshot`.

**Segmented drop targets** (edge-aware insertion): compute the segment in
the droppable's `onMove` from `position(op).current` and `element(target)`,
store it in your own `$state`, and branch on it in `onDrop`.

**Thin drop indicators**: many small droppables (2px bars between list
items) work with the default `rectContains` detector; the drop index is
decided by the consumer in `onDrop`.

**Type-filtered drops**: `createDroppable<Item, Accepted>(dnd, { accepts, onDrop })`
narrows the payload type by predicate; `accepts(droppable, draggable)`
exposes the same check for `isReady`-style UI (“would this accept the
current drag?”).

## Behavior notes

- Escape and contextmenu cancel **all** concurrent drags.
- Drops are delivered synchronously (`flushSync`); `data` is the live
  payload as a `DeepReadonly<T>` view (identity preserved, mutation
  prevented at compile time) — snapshot it yourself with `$state.snapshot`
  in a handler if you need a detached copy.
- Target `onMove` also fires on the entering move (after `onEnter`), so
  segment computations in `onMove` are never stale at drop time.
- Operations are keyed by `pointerId`; starting a drag for a pointer that
  already has one cancels the previous operation.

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
