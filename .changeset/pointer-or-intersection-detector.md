---
'@x0k/svelte-dnd': minor
---

Add the `pointerOrIntersection` collision detector to `@x0k/svelte-dnd/lib/collision`. Pointer hits take precedence (closest centre first), with dragged-shape overlap as a fallback for thin or real-element drop indicators and gaps that the pointer can miss while the dragged shape still covers them.
