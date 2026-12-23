---
'@x0k/svelte-dnd': minor
---

**Breaking:** replace sortable `onMove` config callbacks with raw `onEvent(event, context)` behaviors. `sortableConfig()` no longer accepts `live`; pass `live: false` to `moveBehavior()` when pointer previews should wait until drop.

- Sortable presets now emit raw `SortableEvent` values (`start`, `over`, `drop`, `cancel`) with a normalized `target: { listId, index, item?, edge? }`, where `index` is already the post-removal insertion index, `item` is present only for item hits, and `edge` (`'before' | 'after'`) is present for pointer item hits. The old target union types and `kind` discriminants were removed.
- Add `moveBehavior({ onMove, live? })` and `swapBehavior({ onSwap })` recipes over raw events. `swapBehavior()` swaps once when a pointer drops on an item and swaps immediately on keyboard steps. Keyboard events emit the same normalized targets.
- `removeOnDropOut()` now returns only `{ resolveTarget }`; the `DropOutPlugin`, `dropOut.plugin`, and `writeMove` compatibility surface were removed. Drop-out fallback is reported as a targetless raw `drop`, which `moveBehavior()` turns into a removal.
- **Breaking (types):** the `SortableList` interface now takes `ListId` and the context payload `Data`: `SortableList<Item, ListId, Data, Plat>` (for example `SortableList<Item, '', Item, Plat>` in single-list mode). `SortableLists<Item, ListId, Data, Plat>` follows the same shape.
- Sortable configs now preserve their item type: `SortableSingleConfig<Item>` and `SortableMultiConfig<Item, ListId>`. `createSortableList()` and `createSortableLists()` reject configs whose items are not assignable to the context payload type, so e.g. a config returning only `{ id }` cannot be attached to a `Dnd<Tile>`.
