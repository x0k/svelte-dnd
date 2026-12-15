import { createDnd, createDraggable } from '#lib/index.js';
import { restrictToAxis, snapToGrid } from '#lib/modifiers.js';

// Context-level: applies to every drag in this context.
const dnd = createDnd<Item>({
  resolveTarget,
  modifiers: [snapToGrid(16)],
});

// Per-draggable: applied after the context-level modifiers.
const resizer = createDraggable(dnd, {
  id: 'resizer',
  modifiers: [restrictToAxis('x')],
});
