---
'@x0k/svelte-dnd': minor
---

Add `own(dnd, value)` for registering a disposable during Svelte component, snippet, or block initialization. It returns the value and disposes it when that scope or the context is destroyed, whichever happens first; calling it outside Svelte initialization throws. On context disposal, owned values are disposed before active drags are canceled, newest first. Scope-aware disposal relies on `$effect.pre` as a temporary workaround, not a recommended long-term pattern, until Svelte links `using` declarations to component lifecycles (https://github.com/sveltejs/svelte/pull/16192).

**Breaking:** replace sortable `onItemsChange` / `onListsChange` callbacks with the operation-based `onMove` callback. `onMove` receives `{ item, from, to }` for each reorder (with `to` omitted when a recipe removes the item), so models can apply their own remove/insert operations instead of replacing whole lists.

Multi-list `lists()` now requires a minimal map-like source (`get()` and `keys()`) such as `Map`/`ReadonlyMap`; use `asListsMap()` to adapt record-shaped state (including typed interfaces without a string index signature). The map key type is inferred as the list id type and flows into move positions, `disabled()`, and `sortable.list()`.

**Breaking (types):** `SortableListsRecord` was removed, and `SortableKeyboardOptions`, `SortableConfigOptions`, `SortableMultiConfig`, and `SortableLists` now require a list id type parameter (for example `SortableMultiConfig<'left' | 'right'>`).
