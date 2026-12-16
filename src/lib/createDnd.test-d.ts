import { expectTypeOf, test } from 'vitest';

import {
  createDnd,
  createDraggable,
  createDroppable,
  drag,
  drop,
  itemType,
  draggables,
  droppables,
  platformOf,
  subscribe,
  type Dnd,
  type DndPlugin,
  type Draggable,
  type DraggableOptions,
  type Droppable,
} from './index.ts';
import * as platform from './platforms/dom.ts';
import { autoscroll } from './plugins/autoscroll.ts';
import { ghost } from './plugins/ghost.ts';
import { keyboardSensor } from './plugins/keyboard-sensor.ts';
import { pointerSensor } from './plugins/pointer-sensor.ts';
import { createSortableList, createSortableLists } from './sortable.ts';

interface Item {
  id: string;
  v: number;
}

interface AItem {
  id: string;
  a: number;
}

interface BItem {
  id: string;
  b: string;
}

interface SubItem extends Item {
  sub: number;
}

test('createDnd type inference', () => {
  // No type arguments: `Plat`/`El` are inferred from the platform,
  // precisely, even with the generic autoscroll plugin.
  const inferred = createDnd({ platform, plugins: [autoscroll()] });
  expectTypeOf(inferred).toEqualTypeOf<Dnd<unknown, typeof platform>>();
  expectTypeOf(platformOf(inferred)).toEqualTypeOf<typeof platform>();

  const bare = createDnd({ platform });
  expectTypeOf(bare).toEqualTypeOf<Dnd<unknown, typeof platform>>();

  // Both type arguments spelled out: fully precise.
  const explicit = createDnd<Item, typeof platform>({
    platform,
    plugins: [pointerSensor(), keyboardSensor(), ghost(), autoscroll()],
  });
  expectTypeOf(explicit).toEqualTypeOf<Dnd<Item, typeof platform>>();

  // `Data` inferred from a typed plugin.
  const logger: DndPlugin<Item, typeof platform> = (dnd) =>
    subscribe(dnd, 'finish', ({ reason }) => console.log(reason));
  const fromPlugin = createDnd({ platform, plugins: [logger] });
  expectTypeOf(fromPlugin).toEqualTypeOf<Dnd<Item, typeof platform>>();

  // Custom targeting: override `resolveTarget` on the platform object.
  createDnd<Item, typeof platform>({
    platform: {
      ...platform,
      resolveTarget: (dnd, op) => platform.resolveTarget(dnd, op),
    },
    plugins: [pointerSensor()],
  });

  // Custom root lookup: must return the platform's element type.
  createDnd<Item, typeof platform>({
    platform: {
      ...platform,
      rootElement: () => platform.rootElement(),
    },
    plugins: [ghost()],
  });
  createDnd<Item, typeof platform>({
    platform: {
      ...platform,
      // @ts-expect-error rootElement cannot return null
      rootElement: () => null,
    },
    plugins: [ghost()],
  });

  // Pin `Data` via the `itemType` carrier prop: platform type still
  // inferred, no explicit type arguments.
  const pinned = createDnd({
    platform,
    itemType: itemType<Item>(),
    plugins: [pointerSensor(), autoscroll()],
  });
  expectTypeOf(pinned).toEqualTypeOf<Dnd<Item, typeof platform>>();

  // Entities need no type arguments written: the context supplies
  // `Data`/`Plat`, the draggable's `data` accessor supplies `Item`,
  // and the droppable's `accepts` predicate supplies `Accepted`
  // (the predicate is the carrier, like `itemType` for the context)
  // — and the results stay usable with `drag`/`drop`.
  const sampleItem: Item = { id: 'x', v: 1 };
  const sampleDraggable = createDraggable(pinned, {
    id: 'x',
    data: () => sampleItem,
    onBeforeDrop: ({ data }) => {
      expectTypeOf(data).toEqualTypeOf<Item>();
      data.v = 2;
    },
  });
  drag(sampleDraggable);
  const sampleDroppable = createDroppable(pinned, {
    id: 'y',
    accepts: (_d): _d is Draggable<SubItem, Item, typeof platform> => false,
    onDrop: ({ data }) => {
      expectTypeOf(data).toEqualTypeOf<SubItem>();
      data.sub = 2;
    },
  });
  drop(sampleDroppable);
  expectTypeOf<Draggable<SubItem, Item, typeof platform>>().toExtend<
    Draggable<Item, Item, typeof platform>
  >();
  expectTypeOf<Draggable<Item, Item, typeof platform>>().not.toExtend<
    Draggable<SubItem, Item, typeof platform>
  >();
  expectTypeOf<Droppable<SubItem, Item, typeof platform>>().toExtend<
    Droppable<Item, Item, typeof platform>
  >();
  expectTypeOf<Droppable<Item, Item, typeof platform>>().not.toExtend<
    Droppable<SubItem, Item, typeof platform>
  >();
  expectTypeOf(sampleDraggable[Symbol.dispose]).toEqualTypeOf<() => void>();
  expectTypeOf(sampleDroppable[Symbol.dispose]).toEqualTypeOf<() => void>();

  // Stored plugin instances: created away from the `plugins` array,
  // so no contextual inference reaches the factory call — the
  // generic plugin type instantiates at `createDnd` instead.
  const storedPointer = pointerSensor();
  const storedKeyboard = keyboardSensor();
  const storedGhost = ghost();
  const storedAutoscroll = autoscroll();
  const storedPlugins = createDnd({
    platform,
    itemType: itemType<Item>(),
    plugins: [storedPointer, storedKeyboard, storedGhost, storedAutoscroll],
  });
  expectTypeOf(storedPlugins).toEqualTypeOf<Dnd<Item, typeof platform>>();

  // Sortable likewise infers `Item` from the `items` accessor, and
  // the returned entities stay attachable.
  let inferredItems: Item[] = [];
  const inferredSortable = createSortableList(pinned, {
    items: () => inferredItems,
    onItemsChange: (next) => {
      inferredItems = next;
    },
  });
  drag(inferredSortable.item(sampleItem).draggable);
  drop(inferredSortable.item(sampleItem).droppable);

  // Cherry-picked platform: name it, pin `Data` via the carrier prop
  // so the context is properly typed for the sortable presets.
  const cherryPlatform = {
    rectOf: platform.rectOf,
    isAttached: platform.isAttached,
    resolveTarget: platform.resolveTarget,
    layoutRectOf: platform.layoutRect,
  };
  const cherryPicked = createDnd({
    platform: cherryPlatform,
    itemType: itemType<Item>(),
  });
  let cherryItems: Item[] = [];
  createSortableList(cherryPicked, {
    items: () => cherryItems,
    onItemsChange: (next) => {
      cherryItems = next;
    },
  });
  // Entities read from the properly-typed context are typed as such.
  expectTypeOf(droppables(cherryPicked).get('x')).toExtend<
    Droppable<Item, Item, typeof cherryPlatform> | undefined
  >();
  expectTypeOf(draggables(cherryPicked).get('x')).toExtend<
    Draggable<Item, Item, typeof cherryPlatform> | undefined
  >();

  // A platform missing a plugin's capability groups is rejected at
  // compile time (star-importing `platforms/dom` satisfies every group;
  // cherry-pickers must include the groups their plugins extend):
  const minimalPlatform = {
    rectOf: platform.rectOf,
    isAttached: platform.isAttached,
    resolveTarget: platform.resolveTarget,
  };
  // @ts-expect-error pointerSensor requires its pointer/key capability groups
  createDnd({ platform: minimalPlatform, plugins: [pointerSensor()] });
  // @ts-expect-error keyboardSensor requires its key/element/announcer capability groups
  createDnd({ platform: minimalPlatform, plugins: [keyboardSensor()] });
  // @ts-expect-error ghost requires its feedback/attribute capability groups
  createDnd({ platform: minimalPlatform, plugins: [ghost()] });
  // @ts-expect-error autoscroll requires ScrollCapabilities
  createDnd({ platform: minimalPlatform, plugins: [autoscroll()] });

  // Multi-list: the lists record shape is inferred from `lists()`, so
  // `onListsChange` needs no cast to assign back to typed state.
  let columns: Record<'first' | 'second', Item[]> = { first: [], second: [] };
  createSortableLists(cherryPicked, {
    lists: () => columns,
    onListsChange: (next) => {
      columns = next;
    },
  });

  // Heterogeneous lists: each list keeps its own item type in
  // `onListsChange` (no widening to the union of all item types).
  let hetero: { a: AItem[]; b: BItem[] } = { a: [], b: [] };
  const heteroDnd = createDnd({
    platform,
    itemType: itemType<AItem | BItem>(),
  });
  createSortableLists(heteroDnd, {
    lists: () => hetero,
    onListsChange: (next) => {
      hetero = next;
    },
  });
});

test('drop data typing follows payload optionality', () => {
  const dnd = createDnd({
    platform,
    itemType: itemType<Item>(),
  });

  // A concrete payload requires a data provider, including through
  // ordinary inference (omitted data falls back to the context's item type).
  // @ts-expect-error data is required when Item excludes undefined
  const missingData: DraggableOptions<Item, Item, typeof platform> = {
    id: 'missing',
  };
  void missingData;
  // @ts-expect-error data is required by the context's concrete item type
  createDraggable(dnd, { id: 'missing' });

  // ...and drop hooks receive non-optional data.
  createDraggable(dnd, {
    id: 'required',
    data: () => ({ id: 'x', v: 1 }),
    onBeforeDrop: ({ data }) => {
      expectTypeOf(data).toEqualTypeOf<Item>();
      expectTypeOf(data.id).toEqualTypeOf<string>();
    },
  });
  createDroppable(dnd, {
    id: 'target',
    onDrop: ({ data }) => {
      expectTypeOf(data).toEqualTypeOf<Item>();
      expectTypeOf(data.v).toEqualTypeOf<number>();
    },
  });
  subscribe(dnd, 'drop', ({ data }) => {
    expectTypeOf(data).toEqualTypeOf<Item>();
  });

  // When the payload type includes undefined, the provider is optional
  // and hook data includes undefined.
  const optionalData: DraggableOptions<
    Item | undefined,
    Item | undefined,
    typeof platform
  > = { id: 'optional' };
  void optionalData;
  const optionalDnd = createDnd({
    platform,
    itemType: itemType<Item | undefined>(),
  });
  createDraggable(optionalDnd, {
    id: 'optional',
    onBeforeDrop: ({ data }) => {
      expectTypeOf(data).toEqualTypeOf<Item | undefined>();
    },
  });
  createDroppable(optionalDnd, {
    id: 'optional-target',
    onDrop: ({ data }) => {
      expectTypeOf(data).toEqualTypeOf<Item | undefined>();
    },
  });
});
