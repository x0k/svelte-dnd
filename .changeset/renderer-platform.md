---
'@x0k/svelte-dnd': minor
---

Add `@x0k/svelte-dnd/platforms/renderer`, a platform adapter for Svelte custom renderers. It derives tree, attribute, text-content, class/style and feedback capabilities from a renderer, takes target-specific capabilities as options, and requires a `pointerGestureOf` normalizer only when deriving `onPointerDown` from the renderer. Entity attachments now accept non-`EventTarget` renderer element nodes via the exported `EntityAttachment` type. Capability groups are broken into small core primitives, and plugins compose their own platform requirements from them.
