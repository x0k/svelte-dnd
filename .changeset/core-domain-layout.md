---
'@x0k/svelte-dnd': minor
---

**Breaking:** Restructure the core implementation into flattened domain modules under `core/`. The `ownerOf` accessor, the `handles` event, and the `@x0k/svelte-dnd/internals` subpath are removed; `handlesOf` and `handleOf` remain. The default targeting strategy (`resolveTarget`, `collisions`) is now exported from the root entry point, and helper subpaths are consolidated under `@x0k/svelte-dnd/lib/*` (`collision`, `list`, `modifiers`). `@x0k/svelte-dnd/sortable` now exports the preset and opt-in recipes (`stickyTargets`, `removeOnDropOut`, `sortableKeyboard`) instead of the monolithic strategy API.
