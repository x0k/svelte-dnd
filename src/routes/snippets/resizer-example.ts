import { createDraggable, deltaOf } from '#lib/index.js';

let startWidth = 0;

const resizer = createDraggable(dnd, {
  id: 'resizer',
  onStart() {
    startWidth = paneWidth;
  },
  onMove({ op }) {
    paneWidth = clamp(startWidth + deltaOf(op).x);
  },
});
