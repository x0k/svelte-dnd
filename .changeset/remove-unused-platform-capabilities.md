---
'@x0k/svelte-dnd': minor
---

**Breaking:** Removed unused platform APIs that no built-in plugin uses: `TouchActionCapabilities`, `TouchActionOf`, `SetTouchAction`, `touchActionOf`, `setTouchAction`, `TabIndexOf`, and `tabIndexOf`. Platform operations are now declared once in `PlatformCapabilities<El>` and plugins select the operations they require with `Pick`; the old per-feature `*Capabilities` interfaces are removed. Custom platforms no longer need `touchActionOf`/`setTouchAction` or `tabIndexOf`, and the DOM platform no longer exports those helpers. Extensions needing equivalent behavior can use the generic style and attribute operations.
