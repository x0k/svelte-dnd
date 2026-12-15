// Immutable list-move utilities for sortable consumers. All functions
// return a new array, or the original array reference when the move is
// a no-op — which makes snapshot/restore on cancel trivial (keep the
// old reference; immutable moves never mutate it).
//
// Ids here are any `PropertyKey` — these are pure array operations that
// only compare with `===`. (Entity/operation ids in the core stay
// `string`: they are stringified in places like announcements and
// generated droppable ids, where symbols would throw and number/string
// coercion would collide.)

type Identified = { readonly id: PropertyKey };

function indexOfId<Item extends Identified>(
  items: readonly Item[],
  id: PropertyKey
): number {
  for (let i = 0; i < items.length; i++) {
    if (items[i].id === id) {
      return i;
    }
  }
  return -1;
}

/** Whether `items[index]` already sits immediately before `beforeId`
 * (or last, when appending with `beforeId` undefined). */
function alreadyPlaced<Item extends Identified>(
  items: readonly Item[],
  index: number,
  beforeId: PropertyKey | undefined
): boolean {
  // Moving an item relative to itself is a no-op (pragmatic-drag-and-drop
  // reorder semantics): without this check the item would be removed and
  // then appended, since its id is no longer found in the copy.
  if (beforeId !== undefined && items[index]?.id === beforeId) {
    return true;
  }
  return beforeId !== undefined
    ? items[index + 1]?.id === beforeId
    : index === items.length - 1;
}

/**
 * Inserts `item` into an already-copied array immediately before
 * `beforeId` (appended when `beforeId` is undefined or not found in the
 * copy). Mutates and returns the copy.
 */
function insertIntoCopy<Item extends Identified>(
  rest: Item[],
  item: Item,
  beforeId: PropertyKey | undefined
): Item[] {
  const targetIndex = beforeId !== undefined ? indexOfId(rest, beforeId) : -1;
  if (targetIndex === -1) {
    rest.push(item);
  } else {
    rest.splice(targetIndex, 0, item);
  }
  return rest;
}

/**
 * Returns `items` without the entry with `id` (same reference when absent).
 */
export function removeItem<Item extends Identified>(
  items: readonly Item[],
  id: PropertyKey
): Item[] {
  const index = indexOfId(items, id);
  if (index === -1) {
    return items as Item[];
  }
  const rest = [...items];
  rest.splice(index, 1);
  return rest;
}

/**
 * Returns a new array with `item` inserted before `beforeId` (appended
 * when `beforeId` is undefined or not found). If an entry with the same
 * id is already present, it is moved instead — an insert where the item
 * already sits returns the original array reference.
 */
export function insertItem<Item extends Identified>(
  items: readonly Item[],
  item: Item,
  beforeId?: PropertyKey
): Item[] {
  const existing = indexOfId(items, item.id);
  if (existing === -1) {
    return insertIntoCopy([...items], item, beforeId);
  }
  if (alreadyPlaced(items, existing, beforeId)) {
    return items as Item[];
  }
  const rest = [...items];
  rest.splice(existing, 1);
  return insertIntoCopy(rest, item, beforeId);
}

/**
 * Returns a new array with the entry `id` moved to immediately before
 * `beforeId` (to the end when `beforeId` is undefined). Returns the
 * original array reference when the entry is missing or already there.
 */
export function moveItem<Item extends Identified>(
  items: readonly Item[],
  id: PropertyKey,
  beforeId?: PropertyKey
): Item[] {
  const from = indexOfId(items, id);
  if (from === -1) {
    return items as Item[];
  }
  const item = items[from];
  if (!item || alreadyPlaced(items, from, beforeId)) {
    return items as Item[];
  }
  const rest = [...items];
  rest.splice(from, 1);
  return insertIntoCopy(rest, item, beforeId);
}
