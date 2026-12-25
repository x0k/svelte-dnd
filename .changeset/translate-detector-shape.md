---
'@x0k/svelte-dnd': patch
---

Translate the dragged shape passed to collision detectors by the operation's pointer delta so custom detectors and built-in `rectIntersection` see the live shape instead of the stale activation rect. `shapeOf(op)` continues to return the activation rect, and modifiers/plugins keep using activation geometry plus `deltaOf(op)` as before.
