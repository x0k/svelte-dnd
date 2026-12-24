---
'@x0k/svelte-dnd': minor
---

Type sortable `accepts` predicates with the DnD context payload. `sortableConfig()` is now generic over the payload type (defaulting to `unknown`) and infers it from an annotated `accepts` callback, while `createSortableList()` and `createSortableLists()` reject configs whose predicate cannot handle the context's payload type.
