---
'@x0k/svelte-dnd': minor
---

Allow `isDragged()` and `isOver()` to take an optional `DragMatchPredicate` over the active operation's public fields (`pointerId`, `kind`, `driver`, `sourceId`). Components can distinguish point-driven previews, source-moving drags, or custom operation logic without scanning `operations()`, and predicates can be shared across entities and components.
