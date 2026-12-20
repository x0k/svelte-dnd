---
'@x0k/svelte-dnd': minor
---

`autoscroll()` now accepts an optional `speed` profile `(distanceToEdge: number) => number` returning scroll speed in px/s. `autoscrollSpeed({ edgeZone?, maxSpeed? })` is exported for the built-in linear profile (maximum speed at the edge, tapering to 15% of `maxSpeed` at the edge-zone boundary), which is the default when `speed` is omitted. `edgeZone` still controls the trigger zone, and `maxSpeed` is ignored when a custom `speed` profile is supplied.
