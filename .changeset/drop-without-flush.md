---
'@x0k/svelte-dnd': minor
---

**Breaking:** drop delivery no longer calls Svelte's `flushSync` between source `onBeforeDrop` and target `onDrop`. Hooks still run synchronously in the same call stack and state mutations from `onBeforeDrop` remain visible to `onDrop`, but pending Svelte updates (such as source unmount or reflow) are now left to Svelte's normal batching unless the consumer opts in by calling `flushSync()` from `svelte`. Capture DOM-based drop geometry earlier in `onEnter`/`onMove` keyed by `op`, or flush explicitly in `onBeforeDrop`/`onDrop` if post-removal/reflowed layout is required.
