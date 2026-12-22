---
'@x0k/svelte-dnd': minor
---

**Breaking:** move the core DOM platform adapter from `@x0k/svelte-dnd/platforms/dom` to `@x0k/svelte-dnd/platforms/dom/core`. Update imports such as `import * as platform from '@x0k/svelte-dnd/platforms/dom'` to `import * as platform from '@x0k/svelte-dnd/platforms/dom/core'`. The optional `platforms/dom/ghost`, `platforms/dom/layout`, and `platforms/dom/touch` subpaths are unchanged.
