---
'@x0k/svelte-dnd': minor
---

Add `@x0k/svelte-dnd/platforms/dom/touch`, an opt-in pointer input module that normalizes touch gestures through Touch Events. Browsers cancel native touch pointer events when the `pointerdown` target is removed from the document, which happens during live cross-list sortable moves: the dragged item moves to another container and its source node is destroyed. `createTouchInput()` keeps the gesture alive so touch drags keep the same live placement UX as mouse and pen. Compose it over the DOM platform with `{ ...platform, ...createTouchInput() }`. Mouse and pen stay on native pointer events, each call owns its gesture state, and the module is not included in the bundle unless imported.
