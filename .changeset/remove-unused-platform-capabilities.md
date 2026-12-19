---
'@x0k/svelte-dnd': minor
---

**Breaking:** Removed unused platform capability APIs that no built-in plugin uses: `TouchActionCapabilities`, `TouchActionOf`, `SetTouchAction`, `touchActionOf`, `setTouchAction`, `TabIndexOf`, and `tabIndexOf`. `FocusCapabilities` now requires only `focusElement`; custom platforms no longer need `touchActionOf`/`setTouchAction` or `tabIndexOf`, and the DOM platform no longer exports those helpers. Extensions needing equivalent behavior can use the generic style and attribute capabilities.
