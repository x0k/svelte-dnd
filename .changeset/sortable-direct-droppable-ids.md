---
'@x0k/svelte-dnd': minor
---

Use sortable item and list ids directly as their droppable ids instead of prefixing them with `sortable-item:` / `sortable-list:`. Keep item and list ids unique within a shared context; an item id and a list id must not collide.
