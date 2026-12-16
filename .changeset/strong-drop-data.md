---
'@x0k/svelte-dnd': minor
---

Make drop hook payloads non-optional when a draggable provides `data` for a concrete item type.

- `DraggableOptions.data` is now required whenever the item type cannot be `undefined`, and optional when it can. `createDraggable` also constrains `Item` to the context's `Data` so omitted `data` cannot silently infer an unrelated payload type.
- `DraggableBeforeDropContext.data`, `DroppableDropContext.data`, and the `drop` monitor event are typed as the payload itself (`Item`, `Accepted`, `Data`) instead of `DeepReadonly<T> | undefined`. They are the live value returned by `data()`, passed by reference without cloning or freezing; when the payload type includes `undefined`, `data` includes `undefined`. Removed the now-unused `DeepReadonly` export.
- Removed implicit generic defaults (`= unknown`, `= AnyPlatform`, `= Item`, `= Record<string, ...>`) from the public API, including `Dnd`, `Draggable`, `Droppable`, `DragOperation`, `DndPlugin`, `Collision`, `DndEvent`, `CreateDndOptions`, options/hook contexts, `SortableList`, `SortableLists`, `SortableMultiOptions`, `GhostPluginOptions`, `ghost`, and the entity/accessor helper functions. Type parameters are inferred at call sites; explicit type arguments now require every parameter instead of silently falling back to `unknown` or an `any`-element platform.
