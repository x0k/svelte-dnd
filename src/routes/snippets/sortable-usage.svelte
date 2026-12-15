{#each items as item (item.id)}
  {@const entities = sortable.item(item)}
  <div
    class:dragged={isDragged(entities.draggable)}
    {@attach drag(entities.draggable)}
    {@attach drop(entities.droppable)}
  >
    {item.label}
  </div>
{/each}
