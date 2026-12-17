---
'@x0k/svelte-dnd': minor
---

Address audit findings across core, platform, plugins, and docs.

- `PointerId` now supports `number | string | symbol`, and operation maps/APIs/plugins accept any of them; DOM pointer gestures still use numeric pointer ids. Keyboard sensor operations use a per-installation symbol id.
- DOM `setStyles` keys are CSS property names (kebab-case/custom properties) rather than camelCase, and `!important` declarations are supported via `element.style.setProperty(property, value, priority)`. Renderer platforms no longer derive `setStyles` from sandboxed attributes; hosts must supply `setStyles` as a platform capability. Updated the canvas renderer demo and API docs.
- `Platform.scrollBy` now returns a boolean indicating whether scrolling occurred. Autoscroll uses this to stop at scroll limits, invalidates ancestor caches on moves/start/finish, establishes frame timing from the first animation frame, and keeps a self-sustaining loop at a stationary edge pointer.
- Pointer capture errors are narrowed to `NotFoundError` and `InvalidStateError` (others rethrow) in both the DOM and canvas adapters; pointerdown no longer unconditionally calls `preventDefault`, and click suppression after a completed drop uses a short bounded window so delayed pointerup-generated clicks are suppressed while later clicks pass. `elementFromPoint` returns a safe element without unsafe casts.
- Pointer sensor suppresses text selection via `user-select` alongside `touch-action` on bound draggables and handles (restoring only values it changed), with a new `UserSelectCapabilities` platform capability group exported for renderer platforms.
- DOM `layoutRectOf` uses the transform-free offset-parent chain, translating positioned bodies from their own rect and dropping bespoke root/body containing-block logic. The `layoutRect` alias was removed; use `layoutRectOf`.
- Keyboard sensor announcements now include pickup instructions, the current target label, drop/cancel results, and disabled-state attempts; duplicated announcements are suppressed except that every repeated disabled pickup attempt re-announces its disabled message. Docs updated accordingly.
- Sortable cancel now restores only the canceled drag's item to its original list/index, preserving concurrent drags. Core dispatch, entity state, and option typing no longer rely on unsafe casts; `stopDrag` reads the live payload from entity data and reports a cancel before surfacing a throwing payload provider.
- Docs search hardens Pagefind loading/validation, resolves URLs from the configured base path, clears query/results on Escape, and adds an e2e test. Docs index removes non-null assertions and derives its site origin from `package.json`; Shiki `?shiki` imports are query-aware and watched; external source links use safe `rel` attributes.
