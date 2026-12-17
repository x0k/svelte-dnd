---
'@x0k/svelte-dnd': minor
---

Address audit findings across core, platform, plugins, and docs.

- `PointerId` now supports `number | string | symbol`, and operation maps/APIs/plugins accept any of them; DOM pointer gestures still use numeric pointer ids. Keyboard sensor operations use a per-installation symbol id.
- DOM `setStyles` keys are CSS property names (kebab-case/custom properties) rather than camelCase, and `!important` declarations are supported via `element.style.setProperty(property, value, priority)`. Renderer platforms no longer derive `setStyles` from sandboxed attributes; hosts must supply `setStyles` as a platform capability. Updated the canvas renderer demo and API docs.
- `Platform.scrollBy` now returns a boolean indicating whether scrolling occurred. Autoscroll uses this to stop at scroll limits, invalidates ancestor caches on moves/start/finish, establishes frame timing from the first animation frame, and keeps a self-sustaining loop at a stationary edge pointer.
- Pointer capture errors are narrowed to `NotFoundError` and `InvalidStateError` (others rethrow), pointerdown no longer unconditionally calls `preventDefault`, and pointerup-generated clicks are suppressed through the next task. `elementFromPoint` returns a safe element without unsafe casts.
- Keyboard sensor announcements now include pickup instructions, the current target label, drop/cancel results, and disabled-state attempts, with duplicated announcements suppressed; docs updated accordingly.
- Sortable cancel now restores only the canceled drag's item to its original list/index, preserving concurrent drags. Core dispatch, entity state, and option typing no longer rely on unsafe casts; `stopDrag` reads the live payload from entity data.
- Docs search hardens Pagefind loading/validation, resolves URLs from the configured base path, clears query/results on Escape, and adds an e2e test. Docs index removes non-null assertions and derives its site origin from `package.json`; Shiki `?shiki` imports are query-aware and watched; external source links use safe `rel` attributes.
