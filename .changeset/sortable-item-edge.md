---
'@x0k/svelte-dnd': minor
---

Add `sortable.edge(item)` returning the reactive hover edge (`'before' | 'after' | undefined`) of an item while a pointer drag targets it. It mirrors the preset's already-computed item edge, updates when the pointer crosses the item's midpoint, and clears when the pointer leaves, drops, or the drag cancels, so templates can render inline insertion indicators at the hovered item without re-measuring geometry or mirroring raw events into local state.
