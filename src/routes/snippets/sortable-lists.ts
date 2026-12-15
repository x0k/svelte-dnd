const sortable = createSortableLists(dnd, {
  lists: () => columns,
  onListsChange: (next) => {
    columns = next;
  },
});

// Container droppable for a list's empty area and overshoot past its ends:
const listDroppable = sortable.list('backlog');
