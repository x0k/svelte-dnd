// Symbol keys published through the `@x0k/svelte-dnd/internals` subpath for
// advanced plugins. They are the *only* way state is reachable on opaque
// records (`Dnd`, `Draggable`, `Droppable`, `DragOperation`); the symbols are
// deliberately not re-exported from the package entry point, so most
// consumers use the free getter/action functions instead.

/** `Dnd` -> the platform port supplied at `createDnd` (injected config, not state). */
export const PLATFORM = Symbol('svd.platform');

/** Entity or `DragOperation` -> the owning `Dnd` handle. */
export const OWNER = Symbol('svd.owner');

/**
 * `Dnd` -> its internal state (registries, operations, listeners, ...);
 * entity or `DragOperation` -> its mutable reactive state.
 */
export const STATE = Symbol('svd.state');
