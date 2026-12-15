// Private symbol keys. These are the *only* way state is reachable on the
// opaque records (`Dnd`, `Draggable`, `Droppable`, `DragOperation`): the
// symbols are deliberately not re-exported from the package entry point, so
// consumers can only go through the free getter/action functions.

/** `Dnd` -> its internal state (registries, operations, listeners, ...). */
export const INTERNALS = Symbol('svd.internals');

/** `Dnd` -> the platform port supplied at `createDnd` (injected config, not state). */
export const PLATFORM = Symbol('svd.platform');

/** Entity (`Draggable`/`Droppable`) -> the owning `Dnd` handle. */
export const OWNER = Symbol('svd.owner');

/** Entity -> its mutable reactive state (element, disabled, options). */
export const STATE = Symbol('svd.state');

/** `DragOperation` -> the drag-and-drop context it belongs to. */
export const OP_DND = Symbol('svd.op-dnd');

/** `DragOperation` -> its mutable reactive state (position, target, ...). */
export const OP_STATE = Symbol('svd.op-state');
