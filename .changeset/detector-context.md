---
'@x0k/svelte-dnd': minor
---

Change `detect` callbacks to receive one options object: `{ point, shape, rect, droppable, draggable, op }`. Custom detectors can now score or reject targets using the target rect and drag context.

**Breaking:** detectors previously received `(input, rect)`. Update them to accept `({ point, shape, rect, droppable, draggable, op })`. The built-in `rectContains`, `rectIntersection`, and `closestCenter` detectors now take the same single object.
