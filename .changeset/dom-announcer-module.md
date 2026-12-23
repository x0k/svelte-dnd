---
'@x0k/svelte-dnd': minor
---

**Breaking:** move the DOM `createAnnouncer` implementation from `@x0k/svelte-dnd/platforms/dom/core` to `@x0k/svelte-dnd/platforms/dom/announcer` so the core DOM adapter stays focused on core platform primitives and apps opt into the keyboard announcement live-region helper explicitly. Pass it to `keyboardAnnouncements({ createAnnouncer })`.
