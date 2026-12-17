---
'@x0k/svelte-dnd': patch
---

Fix `effect_update_depth_exceeded` loops when state-mutating actions run inside tracking contexts (including `drag`, `drop`, and `dragHandle` attachments mounting): registry mutations, handle changes, drag lifecycle actions, `updateShape`, and disposal now run untracked, so reactive reads and writes inside them no longer subscribe the calling effect to the state they mutate. Also type `Platform.resolveTarget` with a polymorphic `this` so its result preserves the context's concrete platform type.
