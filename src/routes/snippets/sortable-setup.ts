import { createSortableList } from '#lib/sortable.js';

const sortable = createSortableList(dnd, {
  items: () => items,
  onItemsChange: (next) => {
    items = next;
  },
});
