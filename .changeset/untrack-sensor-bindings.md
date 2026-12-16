---
'@x0k/svelte-dnd': patch
---

Fix `effect_update_depth_exceeded` loops when `drag`/`dragHandle` attachments mount: sensor binding reads (`elementOf`/`handlesOf`) are now untracked, so registry notifications fired from attachment effects no longer subscribe those effects to the state the attachments write.
