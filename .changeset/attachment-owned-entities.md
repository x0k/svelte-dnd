---
'@x0k/svelte-dnd': minor
---

Make entity lifecycle attachment-owned.

- `createDraggable` / `createDroppable` now return pure descriptors with no per-context id cache, and entities no longer implement `Symbol.dispose`; calling `create*` no longer registers or replaces options by itself.
- Registration is owned by the `drag` / `drop` attachment binding. Each node can carry at most one live attachment of each kind (`drag`, `drop`, `dragHandle`; drag and drop may coexist), and attaching a second one to the same node now throws. Detaching unregisters the entity and frees the node.
- Binding a descriptor for an existing id on another node replaces the current registration and its options, and the old node's cleanup does not unregister it. `dragHandle` attachment state is keyed by draggable id, so handles survive descriptor replacement.
- Active operations resolve source/target by id on each move/stop, so detaching and rebinding a descriptor updates options mid-drag without cancellation. Entity accessors resolve the currently registered entity by id when present (falling back to the descriptor) so stale references observe current state.
- `sortable.item()` / `sortable.list()` may now return fresh descriptors on each call; identity is by id rather than object identity.
