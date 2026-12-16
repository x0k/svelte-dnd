---
'@x0k/svelte-dnd': minor
---

Add deterministic symbol-only disposal to entities via `draggable[Symbol.dispose]()` / `droppable[Symbol.dispose]()` (also usable with `using`): clears bound element/handles/options, unregisters the entity, evicts it from the context id cache so the same id can be created fresh, and cancels active operations using that entity as a source or current target. Context disposal now also disposes cached entities. Entity disposal does not isolate hook errors: a throw propagates and skips cancellation of remaining matching operations, while the entity is still cleared and unregistered. Entity reads (`elementOf`, `handlesOf`, `payloadOf`, `isDragged`, `isOver`, `accepts`, `isDisabled`) reflect disposal, and attachments reject disposed entities.

Document that during a drop, source `onBeforeDrop` runs before `flushSync` flushes pending Svelte updates and then target `onDrop` runs — so `onDrop` observes post-removal/reflowed DOM geometry; capture DOM-based drop geometry earlier (`onEnter`/`onMove`, keyed by `op`) instead of remeasuring in `onDrop`.
