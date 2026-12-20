---
'@x0k/svelte-dnd': patch
---

Make disposal cleanup-safe. Disposal now still marks the context disposed and clears registrations if stopping a drag or a plugin cleanup throws. Event dispatch remains fail-fast.
