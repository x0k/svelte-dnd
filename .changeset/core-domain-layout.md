---
'@x0k/svelte-dnd': patch
---

Restructure the core implementation into flattened domain modules under `core/`. The default targeting strategy (`resolveTarget`, `collisions`) is now exported from the root entry point, and helper subpaths are consolidated under `@x0k/svelte-dnd/lib/*` (`collision`, `list`, `modifiers`).
