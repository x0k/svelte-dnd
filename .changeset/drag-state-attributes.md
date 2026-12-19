---
'@x0k/svelte-dnd': minor
---

Add the opt-in `dragState` plugin (`@x0k/svelte-dnd/plugins/drag-state`) for CSS-friendly drag attributes. It writes configurable `data-drag-state` values (`dragging`, `dropping`, `canceling`) on the active source and `data-drop-state="over"` on the resolved target, restores prior attribute values on finish or disposal while preserving consumer changes made while active, and reference-counts shared elements across concurrent drags. The plugin composes attribute read/write platform capabilities in its platform type.
