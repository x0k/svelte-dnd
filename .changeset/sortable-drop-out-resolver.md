---
'@x0k/svelte-dnd': patch
---

`removeOnDropOut` now checks the wrapped resolver result instead of the default collision pipeline, so a custom base resolver's target is no longer preempted by the drop-out fallback.
