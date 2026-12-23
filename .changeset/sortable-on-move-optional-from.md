---
'@x0k/svelte-dnd': minor
---

Make `SortableMove.from` optional so sortable `onMove` can report insertions from outside the configured lists. Dropping a foreign payload onto a sortable item or list now calls `onMove` with `{ item, to }` and no `from`; guard `from` before removing an item from a source list.
