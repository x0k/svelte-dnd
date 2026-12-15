import { createDraggable } from '#lib/index.js';

const draggable = createDraggable(dnd, {
  id: item.id,
  data: () => item,
  disabled: () => item.locked,
});
