import { createDraggable, createDroppable, payloadOf } from '#lib/index.js';

const draggable = createDraggable(dnd, {
  id: item.id,
  data: () => item,
  disabled: () => item.locked,
  onMove({ op }) {
    highlight(op);
  },
});

const droppable = createDroppable(dnd, {
  id: 'zone',
  accepts: (draggable) => payloadOf(draggable)?.kind === 'card',
  onDrop({ data }) {
    addToZone(data.id);
  },
});
