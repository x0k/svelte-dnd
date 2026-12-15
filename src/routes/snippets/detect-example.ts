const droppable = createDroppable(dnd, {
  id: 'large-target',
  detect: rectIntersection, // negative overlap area; lower wins
  priority: 1, // container beats the items inside it
});
