---
'@x0k/svelte-dnd': minor
---

Add `sortable.gap(listId, index)` for explicit insertion-gap droppables between items. Gaps emit normalized `{ listId, index }` targets without a hovered item, take priority over the list container inside their own bounds, and work with `isOver(gap)` for declarative insertion indicators. `swapBehavior()` ignores gap targets, while the list container still handles remaining empty space and edges by geometry.
