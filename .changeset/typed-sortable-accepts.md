---
'@x0k/svelte-dnd': minor
---

Type sortable `accepts` predicates with the DnD context payload. `sortableConfig()` is now generic over the payload type and infers it from an annotated `accepts` callback, while `createSortableList()` and `createSortableLists()` reject configs whose predicate cannot handle the context's payload type.

**Breaking (types):** config and options types now carry the payload type without an implicit default: `SortableCommonOptions<Data>`, `SortableConfigOptions<ListId, Data>`, `SortableConfigBase<Item, Data>`, `SortableSingleConfig<Item, Data>`, and `SortableMultiConfig<Item, ListId, Data>`. Pass `unknown` where a config does not inspect payloads, or let `sortableConfig()` infer it from `accepts`.
