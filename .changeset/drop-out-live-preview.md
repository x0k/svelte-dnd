---
'@x0k/svelte-dnd': patch
---

With `removeOnDropOut`, a live sortable preview now reverts to the dragged item's origin while the pointer is over the drop-out fallback outside every list, instead of keeping the last in-list preview until drop.
