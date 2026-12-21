---
'@x0k/svelte-dnd': minor
---

Add `accepts` to `sortableConfig()` and let `sortableKeyboard()` take several configs, so multiple sortable setups (for example sortable cards inside sortable columns) can share one context without targeting each other or writing a custom target resolver. `prepareGhostClone()` now disables CSS transitions on clones so they follow the pointer immediately. Live sortable previews now stay in place when scrolling or layout changes briefly move a stationary pointer into a gap between lists, instead of snapping back to the origin before another target is hit.
