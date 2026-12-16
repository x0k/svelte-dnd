---
'@x0k/svelte-dnd': minor
---

Tighten drop payload typing and move ghost portal selection into the platform boundary.

- `DraggableOptions.data` is now required whenever the item type cannot be `undefined`, and optional when it can. `createDraggable` also constrains `Item` to the context's `Data` so omitted `data` cannot silently infer an unrelated payload type.
- `DraggableBeforeDropContext.data`, `DroppableDropContext.data`, and the `drop` monitor event are typed as the payload itself (`Item`, `Accepted`, `Data`) instead of `DeepReadonly<T> | undefined`. They are the live value returned by `data()`, passed by reference without cloning or freezing; when the payload type includes `undefined`, `data` includes `undefined`. Removed the now-unused `DeepReadonly` export.
- `ghost` no longer accepts `portalTo` (or a portal type parameter). Clones are appended to the platform's `rootElement()` capability (`document.body` in the DOM platform); override `rootElement` on the platform object to select a custom portal. `RootElement<El>` is now `() => El` instead of `() => El | null`: platforms must return a root element or throw when called outside a valid root lifecycle. This keeps `ghost` platform-generic without casting an unrelated portal element.
- Removed implicit generic defaults (`= unknown`, `= AnyPlatform`, `= Item`, `= Record<string, ...>`) from the public API, including `Dnd`, `Draggable`, `Droppable`, `DragOperation`, `DndPlugin`, `Collision`, `DndEvent`, `CreateDndOptions`, options/hook contexts, `SortableList`, `SortableLists`, `SortableMultiOptions`, `GhostPluginOptions`, `ghost`, and the entity/accessor helper functions. Type parameters are inferred at call sites; explicit type arguments now require every parameter instead of silently falling back to `unknown` or an `any`-element platform.
- Entity read helpers (`elementOf`, `isDisabled`, `handlesOf`, `handleOf`, `payloadOf`) now require an entity instead of accepting `undefined` and returning a fallback value. Guard lookups such as `sourceOf(op)` or `draggables(dnd).get(id)` at the call site.
