---
'@x0k/svelte-dnd': minor
---

Add `reason` to core `cancel` event payloads and export the `CancelReason` type (`'canceled' | 'prevented' | 'no-target' | 'no-source' | 'payload-error'`). Sortable recipes use it to distinguish an explicit keyboard cancel from releasing the trigger without a target.
