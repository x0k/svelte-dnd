---
'@x0k/svelte-dnd': patch
---

Keep keyboard sensor events owned by the innermost draggable when draggables are nested. Idle roving arrows and pickup presses now stop propagating after the focused draggable consumes them, so arrow keys inside a sortable item no longer move focus to its enclosing sortable column and a disabled item does not trigger an ancestor pickup.
