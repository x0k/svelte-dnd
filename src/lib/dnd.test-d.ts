import type { Attachment } from 'svelte/attachments';
import { expectTypeOf, test } from 'vitest';

import {
  createDnd,
  createDraggable,
  createDroppable,
  drag,
  drop,
  isDragged,
  isOver,
  itemType,
  draggables,
  droppables,
  platformOf,
  refreshDrag,
  resolveTarget,
  startDrag,
  subscribe,
  type Dnd,
  type DndPlugin,
  type DragDriver,
  type DragKind,
  type DragMatchPredicate,
  type Draggable,
  type DraggableOptions,
  type Droppable,
  type KeyGesture,
  type TranslateElement,
  type GhostClonePreparer,
  type CreateAnnouncer,
  type EntityAttachment,
} from './core/index.js';
import { createAnnouncer } from './platforms/dom/announcer.js';
import * as dom from './platforms/dom/core.js';
import {
  createGhostClonePreparer,
  prepareGhostClone,
} from './platforms/dom/ghost.js';
import { layoutRectOf } from './platforms/dom/layout.js';
import {
  autoscroll,
  autoscrollSpeed,
  type AutoscrollSpeed,
} from './plugins/autoscroll/index.js';
import { dragScrollWheel } from './plugins/drag-scroll-wheel.svelte.js';
import { dragScroll } from './plugins/drag-scroll.svelte.js';
import { dragState } from './plugins/drag-state.svelte.js';
import { ghost } from './plugins/ghost.svelte.js';
import {
  keyboardAnnouncements,
  keyboardSensor,
  pointerNavigation,
  rovingFocus,
  type KeyboardAnnouncementStrategy,
  type KeyboardAnnouncements,
  type KeyboardNavigation,
  type KeyboardNavigationSource,
  type KeyboardSensorOptions,
  type RovingFocusHooks,
  type RovingFocusStrategy,
} from './plugins/keyboard-sensor/index.js';
import { layoutChange } from './plugins/layout-change.svelte.js';
import {
  clickSuppression,
  pointerSensor,
  selectionLock,
  touchPointer,
  type ClickSuppressionHooks,
  type PointerSensorOptions,
  type SelectionLockHooks,
  type TouchPointerHooks,
} from './plugins/pointer-sensor/index.js';
import {
  createSortableList,
  createSortableLists,
  asListsMap,
  moveBehavior,
  removeOnDropOut,
  sortableConfig,
  sortableKeyboard,
  stickyTargets,
  swapBehavior,
  type DropOutRecipe,
  type SortableBehavior,
  type SortableBehaviorContext,
  type SortableEdge,
  type SortableEvent,
  type SortableItems,
  type SortableKeyboard,
  type SortableListsMap,
  type SortableMove,
  type SortableMultiConfig,
  type SortablePosition,
  type SortableSingleConfig,
  type SortableSource,
  type SortableSwap,
  type SortableTarget,
  type StickyRecipe,
} from './sortable/index.js';

const platform = {
  ...dom,
  layoutRectOf,
  prepareGhostClone: prepareGhostClone,
  createAnnouncer,
};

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
  const inferred = createDnd({
    resolveTarget,
    platform,
    plugins: [autoscroll()],
  });
  expectTypeOf(inferred).toExtend<Dnd<unknown, typeof platform>>();
  expectTypeOf(platformOf(inferred)).toEqualTypeOf<typeof platform>();

  const bare = createDnd({ resolveTarget, plugins: [], platform });
  expectTypeOf(bare).toExtend<Dnd<unknown, typeof platform>>();
  const bareNoPlugins = createDnd({ resolveTarget, platform });
  expectTypeOf(bareNoPlugins).toExtend<Dnd<unknown, typeof platform>>();
  // @ts-expect-error resolveTarget is required
  createDnd({ platform, plugins: [] });

  // Payload pinned via the carrier prop, platform inferred.
  const explicit = createDnd({
    resolveTarget,
    itemType: itemType<Item>(),
    platform,
    plugins: [
      pointerSensor(),
      keyboardSensor({ navigation: pointerNavigation() }),
      ghost(),
      autoscroll(),
    ],
  });
  expectTypeOf(explicit).toExtend<Dnd<Item, typeof platform>>();

  // `Data` inferred from a typed plugin.
  const logger: DndPlugin<Item, typeof platform> = (dnd) =>
    subscribe(dnd, 'finish', ({ reason }) => console.log(reason));
  const fromPlugin = createDnd({ resolveTarget, platform, plugins: [logger] });
  expectTypeOf(fromPlugin).toExtend<Dnd<Item, typeof platform>>();

  // Custom targeting: `resolveTarget` is a context option.
  createDnd({
    itemType: itemType<Item>(),
    platform,
    resolveTarget: (dnd, op) => resolveTarget(dnd, op),
    plugins: [pointerSensor()],
  });

  // Custom root lookup: must return the platform's element type.
  createDnd({
    resolveTarget,
    itemType: itemType<Item>(),
    platform: {
      ...platform,
      rootElement: () => platform.rootElement(),
    },
    plugins: [ghost()],
  });
  createDnd({
    resolveTarget,
    itemType: itemType<Item>(),
    platform: {
      ...platform,
      rootElement: () => null,
    },
    // @ts-expect-error ghost requires rootElement to return the platform element
    plugins: [ghost()],
  });

  // Pin `Data` via the `itemType` carrier prop: platform type still
  // inferred, no explicit type arguments.
  const pinned = createDnd({
    resolveTarget,
    platform,
    itemType: itemType<Item>(),
    plugins: [pointerSensor(), autoscroll()],
  });
  expectTypeOf(pinned).toExtend<Dnd<Item, typeof platform>>();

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

  // Stored plugin instances: created away from the `plugins` array,
  // so no contextual inference reaches the factory call — the
  // generic plugin type instantiates at `createDnd` instead.
  // (No plugin tuple is recorded on the context.)
  const storedPointer = pointerSensor();
  const storedDragScroll = dragScroll();
  const storedDragScrollWheel = dragScrollWheel();
  const storedKeyboard = keyboardSensor({ navigation: pointerNavigation() });
  const storedGhost = ghost();
  const storedAutoscroll = autoscroll();
  const storedPlugins = createDnd({
    resolveTarget,
    platform,
    itemType: itemType<Item>(),
    plugins: [
      storedPointer,
      storedDragScroll,
      storedDragScrollWheel,
      storedKeyboard,
      storedGhost,
      storedAutoscroll,
    ],
  });
  expectTypeOf(storedPlugins).toExtend<Dnd<Item, typeof platform>>();

  // Pointer sensor strategies are typed, tree-shakeable factories and
  // unknown options are rejected at the type level.
  pointerSensor({
    threshold: 4,
    delay: 0,
    clickSuppression: clickSuppression(),
    touch: touchPointer({ delay: 10, suppressScroll: false }),
    lockSelection: selectionLock(),
  });
  expectTypeOf(
    clickSuppression()(storedPlugins)
  ).toEqualTypeOf<ClickSuppressionHooks>();
  expectTypeOf(touchPointer()(storedPlugins)).toEqualTypeOf<
    TouchPointerHooks<Element>
  >();
  expectTypeOf(selectionLock()(storedPlugins)).toEqualTypeOf<
    SelectionLockHooks<Element>
  >();
  expectTypeOf(rovingFocus()(storedPlugins)).toEqualTypeOf<
    RovingFocusHooks<Element>
  >();
  expectTypeOf(
    keyboardAnnouncements({
      createAnnouncer: platform.createAnnouncer,
    })(storedPlugins)
  ).toEqualTypeOf<KeyboardAnnouncements>();
  // @ts-expect-error touchDelay moved to touchPointer({ delay })
  pointerSensor({ touchDelay: 10 });
  // @ts-expect-error interactive was replaced by isInteractive
  pointerSensor({ interactive: [] });
  // @ts-expect-error touch must be a touch strategy
  pointerSensor({ touch: true });
  // @ts-expect-error clickSuppression must be a strategy
  pointerSensor({ clickSuppression: true });
  // @ts-expect-error lockSelection must be a strategy
  pointerSensor({ lockSelection: true });
  pointerSensor({
    // @ts-expect-error interactive filtering belongs to the platform
    isInteractive: (target: HTMLElement, el: HTMLElement) => target !== el,
  });

  // Navigation declares whether it moves the operation point or the source
  // element explicitly.
  expectTypeOf<KeyboardNavigation['driver']>().toEqualTypeOf<DragDriver>();
  expectTypeOf(pointerNavigation().navigationOf({ id: 'item' })).toEqualTypeOf<
    KeyboardNavigation | undefined
  >();
  keyboardSensor({
    navigation: {
      navigationOf: () => ({
        driver: 'point',
        start: () => undefined,
      }),
    },
  });
  keyboardSensor({
    navigation: {
      navigationOf: () => ({
        // @ts-expect-error navigation driver must be point or source
        driver: 'dom',
        start: () => undefined,
      }),
    },
  });
  // Keyboard sensor options and message formatter contexts are typed.
  // Navigation is required; pointerNavigation configures virtual-pointer
  // arrow movement.
  const pointer = pointerNavigation({ step: 12 });
  expectTypeOf(pointer).toEqualTypeOf<KeyboardNavigationSource>();
  keyboardSensor({
    navigation: pointer,
    trigger: 'space',
    announce: keyboardAnnouncements({
      createAnnouncer: platform.createAnnouncer,
      messages: {
        pickUp: ({ itemLabel, trigger }) => {
          expectTypeOf(itemLabel).toEqualTypeOf<string>();
          expectTypeOf(trigger).toEqualTypeOf<
            'space' | 'enter' | 'space_or_enter'
          >();
          return itemLabel;
        },
        movedToPosition: ({ position, count, listLabel }) => {
          expectTypeOf(position).toEqualTypeOf<number>();
          expectTypeOf(count).toEqualTypeOf<number>();
          expectTypeOf(listLabel).toEqualTypeOf<string | undefined>();
          return `${position}/${count}`;
        },
        dropped: 'done',
      },
    }),
  });
  keyboardSensor({
    navigation: pointer,
    roving: rovingFocus(),
  });
  expectTypeOf(rovingFocus()).toEqualTypeOf<RovingFocusStrategy>();
  expectTypeOf(
    keyboardAnnouncements({ createAnnouncer: platform.createAnnouncer })
  ).toEqualTypeOf<KeyboardAnnouncementStrategy>();
  // @ts-expect-error createAnnouncer is required by keyboardAnnouncements
  keyboardAnnouncements({ messages: { dropped: 'done' } });
  // @ts-expect-error unknown keyboard trigger
  keyboardSensor({ navigation: pointer, trigger: 'tab' });
  // @ts-expect-error announce must be an announcement strategy, not a boolean
  keyboardSensor({ navigation: pointer, announce: false });
  // @ts-expect-error navigation is required
  keyboardSensor({});
  // @ts-expect-error step belongs to pointerNavigation(), not keyboardSensor
  keyboardSensor({ navigation: pointer, step: 12 });
  // @ts-expect-error interactive was replaced by the platform capability
  keyboardSensor({ navigation: pointer, interactive: [] });
  keyboardSensor({
    navigation: pointer,
    // @ts-expect-error interactive filtering belongs to the platform
    isInteractive: (target: HTMLElement, el: HTMLElement) => target !== el,
  });
  expectTypeOf<
    KeyGesture<HTMLElement>['target']
  >().toEqualTypeOf<HTMLElement | null>();

  // Sortable presets and recipes share one config created by
  // `sortableConfig()`, so list state and options such as `axis` have a
  // single source of truth. Install `keyboard.plugin` before
  // `keyboardSensor({ navigation: keyboard.navigation })`.
  const inferredItems: Item[] = [];
  const keyboardListConfig = sortableConfig({
    items: () => inferredItems,
    onEvent: moveBehavior({
      onMove: (move) => {
        expectTypeOf(move).toEqualTypeOf<SortableMove<Item, ''>>();
        expectTypeOf(move.item).toEqualTypeOf<Item>();
        expectTypeOf(move.from).toEqualTypeOf<
          SortablePosition<''> | undefined
        >();
        expectTypeOf(move.to).toEqualTypeOf<SortablePosition<''> | undefined>();
      },
    }),
    axis: 'y',
    disabled: (listId) => {
      expectTypeOf(listId).toEqualTypeOf<''>();
      return listId === '';
    },
  });
  expectTypeOf(keyboardListConfig).toEqualTypeOf<
    SortableSingleConfig<Item, unknown>
  >();
  // Raw behaviors receive the typed event lifecycle and can be composed
  // with recipes or used directly.
  const rawBehavior: SortableBehavior<Item, ''> = (event, context) => {
    expectTypeOf(event).toEqualTypeOf<SortableEvent<Item, ''>>();
    expectTypeOf(context).toEqualTypeOf<SortableBehaviorContext<Item, ''>>();
    expectTypeOf(event.source).toEqualTypeOf<SortableSource<Item, ''>>();
    expectTypeOf(event.target).toEqualTypeOf<
      SortableTarget<Item, ''> | undefined
    >();
    if (event.source.kind === 'list') {
      expectTypeOf(event.source.item).toEqualTypeOf<Item>();
      expectTypeOf(event.source.position).toEqualTypeOf<SortablePosition<''>>();
      expectTypeOf(event.source.origin).toEqualTypeOf<SortablePosition<''>>();
    } else {
      expectTypeOf(event.source.item).toEqualTypeOf<Item>();
    }
    if (event.target) {
      expectTypeOf(event.target.listId).toEqualTypeOf<''>();
      expectTypeOf(event.target.index).toEqualTypeOf<number>();
      expectTypeOf(event.target.item).toEqualTypeOf<Item | undefined>();
      expectTypeOf(event.target.edge).toEqualTypeOf<SortableEdge | undefined>();
    }
  };
  sortableConfig({
    items: () => inferredItems,
    onEvent: rawBehavior,
  });
  sortableConfig({
    items: () => inferredItems,
    onEvent(event, context) {
      expectTypeOf(event).toEqualTypeOf<SortableEvent<Item, ''>>();
      expectTypeOf(context.readLists()).toEqualTypeOf<
        SortableListsMap<Item, ''>
      >();
    },
  });
  sortableConfig({
    items: () => inferredItems,
    onEvent: swapBehavior({
      onSwap(swap) {
        expectTypeOf(swap).toEqualTypeOf<SortableSwap<Item, ''>>();
        expectTypeOf(swap.item).toEqualTypeOf<Item>();
        expectTypeOf(swap.from).toEqualTypeOf<SortablePosition<''>>();
        expectTypeOf(swap.target).toEqualTypeOf<Item>();
        expectTypeOf(swap.to).toEqualTypeOf<SortablePosition<''>>();
      },
    }),
  });
  // @ts-expect-error configs must be created by sortableConfig()
  const manualConfig: SortableSingleConfig<Item> = {
    kind: 'single',
    axis: 'y',
  };
  void manualConfig;
  const keyboardStrategy = sortableKeyboard(keyboardListConfig);
  expectTypeOf(keyboardStrategy).toEqualTypeOf<SortableKeyboard>();
  // One keyboard recipe can serve several sortable configs sharing a context.
  expectTypeOf(
    sortableKeyboard(keyboardListConfig, keyboardListConfig)
  ).toEqualTypeOf<SortableKeyboard>();
  // `accepts` filters sources by live payload and accepts type guards.
  const filteredConfig = sortableConfig({
    items: () => inferredItems,
    onEvent: moveBehavior({ onMove: () => {} }),
    accepts: (value): value is Item => typeof value === 'object',
  });
  sortableConfig({
    items: () => inferredItems,
    onEvent: moveBehavior({ onMove: () => {} }),
    accepts: () => true,
  });
  void filteredConfig;
  // @ts-expect-error a sortable config is required
  sortableKeyboard();
  sortableConfig({
    items: () => inferredItems,
    onEvent: moveBehavior({ onMove: () => {} }),
    // @ts-expect-error disabled must be a predicate, not a boolean
    disabled: true,
  });
  sortableKeyboard({
    // @ts-expect-error raw list options are not a sortable config
    items: () => inferredItems,
    onEvent: moveBehavior({ onMove: () => {} }),
  });

  // Sortable likewise infers `Item` from the `items` accessor, and
  // the returned entities stay attachable.
  const keyboardDnd = createDnd({
    resolveTarget,
    platform,
    itemType: itemType<Item>(),
    plugins: [
      keyboardStrategy.plugin,
      keyboardSensor({ navigation: keyboardStrategy.navigation }),
    ],
  });
  const inferredSortable = createSortableList(keyboardDnd, keyboardListConfig);
  createSortableList(keyboardDnd, {
    ...keyboardListConfig,
    // @ts-expect-error keyboard is installed as a plugin, not a preset option
    keyboard: keyboardStrategy,
  });

  const sticky = stickyTargets(keyboardListConfig);
  const dropOut = removeOnDropOut(keyboardListConfig);
  expectTypeOf(sticky).toEqualTypeOf<StickyRecipe>();
  expectTypeOf(dropOut).toEqualTypeOf<DropOutRecipe>();
  createDnd({
    resolveTarget: sticky.resolveTarget(dropOut.resolveTarget(resolveTarget)),
    platform,
    itemType: itemType<Item>(),
    plugins: [],
  });
  createSortableList(pinned, keyboardListConfig);

  // Sortable items must be assignable to the context payload type, so a
  // config with id-only items cannot be attached to a `Dnd<Tile>`.
  interface Tile {
    id: string;
    type: 'tile';
    children: Tile[];
  }
  const tileDnd = createDnd({
    resolveTarget,
    platform,
    itemType: itemType<Tile>(),
    plugins: [],
  });
  const idOnlyConfig = sortableConfig({
    items: () => [{ id: 'tab' }],
  });
  // @ts-expect-error sortable items must be assignable to the context data
  createSortableList(tileDnd, idOnlyConfig);
  const idOnlyListsConfig = sortableConfig({
    lists: () => asListsMap({ left: [{ id: 'tab' }] }),
  });
  // @ts-expect-error multi-list sortable items must match the context data
  createSortableLists(tileDnd, idOnlyListsConfig);

  // `accepts` receives the context payload type when annotated, and the
  // config can only be attached to contexts whose payloads it can inspect.
  interface StabsTile extends Tile {
    tabs: string[];
  }
  const stabsItems: StabsTile[] = [];
  const stabsAcceptConfig = sortableConfig({
    items: () => stabsItems,
    accepts: (data: Tile): data is StabsTile => 'tabs' in data,
  });
  expectTypeOf(stabsAcceptConfig).toEqualTypeOf<
    SortableSingleConfig<StabsTile, Tile>
  >();
  const stabsSortable = createSortableList(tileDnd, stabsAcceptConfig);
  stabsSortable.item({ id: 'tab', type: 'tile', children: [], tabs: [] });
  const stabsListsConfig = sortableConfig({
    lists: () => asListsMap({ left: stabsItems }),
    accepts: (data: Tile): data is StabsTile => 'tabs' in data,
  });
  createSortableLists(tileDnd, stabsListsConfig);
  const stabsOnlyConfig = sortableConfig({
    items: () => stabsItems,
    accepts: (data: StabsTile): data is StabsTile => 'tabs' in data,
  });
  // @ts-expect-error accepts must handle every payload in the context
  createSortableList(tileDnd, stabsOnlyConfig);
  const stabsOnlyListsConfig = sortableConfig({
    lists: () => asListsMap({ left: stabsItems }),
    accepts: (data: StabsTile): data is StabsTile => 'tabs' in data,
  });
  // @ts-expect-error multi-list accepts must handle every context payload
  createSortableLists(tileDnd, stabsOnlyListsConfig);
  createSortableList(keyboardDnd, filteredConfig);

  // A sortable can narrow a shared context union to its own item type.
  const sharedDnd = createDnd({
    resolveTarget,
    platform,
    itemType: itemType<Item | SubItem>(),
    plugins: [],
  });
  const subItems: SubItem[] = [];
  const subSortable = createSortableList(
    sharedDnd,
    sortableConfig({ items: () => subItems })
  );
  subSortable.item({ id: 'sub', v: 1, sub: 2 });
  // @ts-expect-error items must satisfy the configured subtype
  subSortable.item(sampleItem);

  const keyboardLists: Record<'left' | 'right', Item[]> = {
    left: [],
    right: [],
  };
  const multiListConfig = sortableConfig({
    lists: () => asListsMap(keyboardLists),
    onEvent: moveBehavior({
      onMove: (move) => {
        expectTypeOf(move).toEqualTypeOf<
          SortableMove<Item, 'left' | 'right'>
        >();
        expectTypeOf(move.from?.listId).toEqualTypeOf<
          'left' | 'right' | undefined
        >();
      },
    }),
    disabled: (listId) => {
      expectTypeOf(listId).toEqualTypeOf<'left' | 'right'>();
      return listId === 'right';
    },
  });
  sortableConfig({
    // @ts-expect-error records must be adapted explicitly with asListsMap
    lists: () => keyboardLists,
    onEvent: moveBehavior({ onMove: () => {} }),
  });
  expectTypeOf(multiListConfig).toEqualTypeOf<
    SortableMultiConfig<Item, 'left' | 'right', unknown>
  >();
  sortableConfig({
    lists: () => asListsMap(keyboardLists),
    onEvent(event, context) {
      expectTypeOf(event).toEqualTypeOf<
        SortableEvent<Item, 'left' | 'right'>
      >();
      expectTypeOf(context.readLists()).toEqualTypeOf<
        SortableListsMap<Item, 'left' | 'right'>
      >();
      if (event.source.kind === 'list') {
        expectTypeOf(event.source.position).toEqualTypeOf<
          SortablePosition<'left' | 'right'>
        >();
      }
      if (event.target) {
        expectTypeOf(event.target.listId).toEqualTypeOf<'left' | 'right'>();
        expectTypeOf(event.target.index).toEqualTypeOf<number>();
        expectTypeOf(event.target.item).toEqualTypeOf<Item | undefined>();
        expectTypeOf(event.target.edge).toEqualTypeOf<
          SortableEdge | undefined
        >();
      }
    },
  });
  sortableConfig({
    lists: () => asListsMap(keyboardLists),
    onEvent: swapBehavior({
      onSwap(swap) {
        expectTypeOf(swap).toEqualTypeOf<
          SortableSwap<Item, 'left' | 'right'>
        >();
      },
    }),
  });
  sortableKeyboard(multiListConfig);
  stickyTargets(multiListConfig);
  removeOnDropOut(multiListConfig);
  const multiSortable = createSortableLists(pinned, multiListConfig);
  multiSortable.list('left');
  // @ts-expect-error list id must be one of the configured map keys
  multiSortable.list('missing');
  multiSortable.gap('left', 0);
  // @ts-expect-error gap list id must be one of the configured map keys
  multiSortable.gap('missing', 0);
  // @ts-expect-error gap index must be a number
  multiSortable.gap('left', '0');
  inferredSortable.gap('', 0);
  // @ts-expect-error single-list gap uses the '' list id
  inferredSortable.gap('left', 0);
  // @ts-expect-error single-list config cannot configure a multi-list preset
  createSortableLists(pinned, keyboardListConfig);
  // @ts-expect-error multi-list config cannot configure a single-list preset
  createSortableList(pinned, multiListConfig);

  drag(inferredSortable.item(sampleItem).draggable);
  drop(inferredSortable.item(sampleItem).droppable);

  // Cherry-picked platform: name it, pin `Data` via the carrier prop
  // so the context is properly typed for the sortable presets.
  const cherryPlatform = {
    rectOf: platform.rectOf,
    isAttached: platform.isAttached,
    layoutRectOf,
  };
  const cherryPicked = createDnd({
    resolveTarget,
    plugins: [],
    platform: cherryPlatform,
    itemType: itemType<Item>(),
  });
  const cherryItems: Item[] = [];
  createSortableList(
    cherryPicked,
    sortableConfig({
      items: () => cherryItems,
      onEvent: moveBehavior({
        onMove: (move) => {
          expectTypeOf(move.item).toEqualTypeOf<Item>();
        },
      }),
    })
  );
  // Entities read from the properly-typed context are typed as such.
  expectTypeOf(droppables(cherryPicked).get('x')).toExtend<
    Droppable<Item, Item, typeof cherryPlatform> | undefined
  >();
  expectTypeOf(draggables(cherryPicked).get('x')).toExtend<
    Draggable<Item, Item, typeof cherryPlatform> | undefined
  >();

  // A platform missing a plugin's capability groups is rejected at
  // compile time (the composed `platforms/dom/core` + `layoutRectOf` satisfies every group;
  // cherry-pickers must include the groups their plugins extend):
  const minimalPlatform = {
    rectOf: platform.rectOf,
    isAttached: platform.isAttached,
  };
  createDnd({
    resolveTarget,
    platform: minimalPlatform,
    // @ts-expect-error pointerSensor requires its pointer/key capability groups
    plugins: [pointerSensor()],
  });
  createDnd({
    resolveTarget,
    platform: minimalPlatform,
    // @ts-expect-error keyboardSensor requires key/attribute/focus capabilities
    plugins: [keyboardSensor({ navigation: pointerNavigation() })],
  });

  // The keyboard sensor needs key subscriptions, focus, the platform's
  // interactive filtering and tab/focus-order operations; text content and
  // labels are required for announcements.
  const keyboardPlatform = {
    rectOf: platform.rectOf,
    isAttached: platform.isAttached,
    onKeyDown: platform.onKeyDown,
    onKeyUp: platform.onKeyUp,
    focusElement: platform.focusElement,
    isInteractive: platform.isInteractive,
    tabIndexOf: platform.tabIndexOf,
    setTabIndex: platform.setTabIndex,
    scheduleTimeout: platform.scheduleTimeout,
  };
  createDnd({
    resolveTarget,
    platform: keyboardPlatform,
    plugins: [
      keyboardSensor({
        navigation: pointerNavigation(),
        roving: rovingFocus(),
      }),
    ],
  });
  createDnd({
    resolveTarget,
    platform: keyboardPlatform,
    plugins: [
      // @ts-expect-error announcing needs textContentOf and labelOf
      keyboardSensor({
        navigation: pointerNavigation(),
        announce: keyboardAnnouncements({
          createAnnouncer: platform.createAnnouncer,
        }),
      }),
    ],
  });
  createDnd({
    resolveTarget,
    platform: {
      ...keyboardPlatform,
      textContentOf: platform.textContentOf,
    },
    plugins: [
      // @ts-expect-error announcing also needs labelOf
      keyboardSensor({
        navigation: pointerNavigation(),
        announce: keyboardAnnouncements({
          createAnnouncer: platform.createAnnouncer,
        }),
      }),
    ],
  });
  createDnd({
    resolveTarget,
    platform: {
      ...keyboardPlatform,
      textContentOf: platform.textContentOf,
      labelOf: platform.labelOf,
    },
    plugins: [
      keyboardSensor({
        navigation: pointerNavigation(),
        announce: keyboardAnnouncements({
          createAnnouncer: platform.createAnnouncer,
        }),
      }),
    ],
  });
  // Ghost base capabilities are clone, preparation, root, translation and
  // tree mutation.
  const ghostPlatform = {
    rectOf: platform.rectOf,
    isAttached: platform.isAttached,
    cloneElement: platform.cloneElement,
    prepareGhostClone: platform.prepareGhostClone,
    rootElement: platform.rootElement,
    translateElement: platform.translateElement,
    appendChild: platform.appendChild,
    removeElement: platform.removeElement,
  };
  expectTypeOf(platform.translateElement).toEqualTypeOf<
    TranslateElement<Element>
  >();
  expectTypeOf(platform.prepareGhostClone).toEqualTypeOf<
    GhostClonePreparer<Element>
  >();
  expectTypeOf(prepareGhostClone).toEqualTypeOf<GhostClonePreparer<Element>>();
  expectTypeOf(createAnnouncer).toEqualTypeOf<CreateAnnouncer>();
  expectTypeOf(
    createGhostClonePreparer({ classes: ['ghost'], zIndex: 10 })
  ).toEqualTypeOf<GhostClonePreparer<Element>>();
  expectTypeOf(drag(sampleDraggable)).toEqualTypeOf<
    EntityAttachment<Element>
  >();
  expectTypeOf(drag(sampleDraggable)).toExtend<Attachment<SVGSVGElement>>();
  expectTypeOf(drag(sampleDraggable)).toExtend<Attachment<HTMLElement>>();
  expectTypeOf(drop(sampleDroppable)).toExtend<Attachment<SVGCircleElement>>();
  drag(sampleDraggable)(null as unknown as SVGSVGElement);
  drop(sampleDroppable)(null as unknown as SVGCircleElement);
  layoutRectOf(null as unknown as SVGSVGElement);
  prepareGhostClone(null as unknown as SVGSVGElement, {
    left: 0,
    top: 0,
    width: 1,
    height: 1,
  });
  createDnd({ resolveTarget, platform: ghostPlatform, plugins: [ghost()] });
  createDnd({
    resolveTarget,
    platform: {
      ...ghostPlatform,
      translateElement: undefined,
    },
    // @ts-expect-error ghost requires translateElement
    plugins: [ghost()],
  });
  createDnd({
    resolveTarget,
    platform: {
      ...ghostPlatform,
      prepareGhostClone: undefined,
    },
    // @ts-expect-error ghost requires prepareGhostClone
    plugins: [ghost()],
  });
  createDnd({
    resolveTarget,
    platform: {
      ...ghostPlatform,
      prepareGhostClone: createGhostClonePreparer({ classes: ['ghost'] }),
    },
    plugins: [ghost()],
  });
  const customPrepareClone: GhostClonePreparer<Element> = (_clone, shape) => ({
    left: shape.left,
    top: shape.top,
    width: shape.width,
    height: shape.height,
    right: shape.left + shape.width,
    bottom: shape.top + shape.height,
  });
  createDnd({
    resolveTarget,
    platform: {
      ...ghostPlatform,
      prepareGhostClone: customPrepareClone,
    },
    plugins: [ghost()],
  });
  // @ts-expect-error prepareGhostClone must return the clone origin
  const invalidPrepareClone: GhostClonePreparer<Element> = () => {};
  void invalidPrepareClone;
  // @ts-expect-error unknown ghost option
  ghost({ prepareGhostClone: prepareGhostClone });
  ghost({
    shouldGhost: (op) => {
      expectTypeOf(op.driver).toEqualTypeOf<DragDriver>();
      return op.kind !== 'keyboard';
    },
  });
  // @ts-expect-error shouldGhost must return boolean
  ghost({ shouldGhost: () => 'yes' });
  // Drag-state plugin requires attribute read/write capabilities and
  // accepts custom attribute and value names.
  createDnd({
    resolveTarget,
    platform,
    itemType: itemType<Item>(),
    plugins: [dragState({ sourceAttribute: 'data-custom-drag' })],
  });
  createDnd({
    resolveTarget,
    platform: minimalPlatform,
    // @ts-expect-error dragState requires attribute read/write capabilities
    plugins: [dragState()],
  });
  createDnd({
    resolveTarget,
    platform: minimalPlatform,
    // @ts-expect-error autoscroll requires scroll operations
    plugins: [autoscroll()],
  });
  // Autoscroll requires transform-free layout bounds alongside its scroll
  // and hit-test operations.
  const autoscrollWithoutLayout = {
    rectOf: platform.rectOf,
    isAttached: platform.isAttached,
    elementFromPoint: platform.elementFromPoint,
    scrollableAncestorsOf: platform.scrollableAncestorsOf,
    scrollBy: platform.scrollBy,
    viewportRect: platform.viewportRect,
    scrollingElement: platform.scrollingElement,
    requestFrame: platform.requestFrame,
  };
  createDnd({
    resolveTarget,
    platform: autoscrollWithoutLayout,
    // @ts-expect-error autoscroll requires layoutRectOf
    plugins: [autoscroll()],
  });
  expectTypeOf(autoscrollSpeed()).toEqualTypeOf<AutoscrollSpeed>();
  expectTypeOf(
    autoscrollSpeed({ edgeZone: 100, maxSpeed: 800 })
  ).toEqualTypeOf<AutoscrollSpeed>();
  createDnd({
    resolveTarget,
    platform,
    plugins: [
      autoscroll({
        edgeZone: 30,
        maxSpeed: 800,
        speed: autoscrollSpeed({ edgeZone: 30, maxSpeed: 800 }),
      }),
    ],
  });
  autoscroll({
    speed: (distanceToEdge) => {
      expectTypeOf(distanceToEdge).toEqualTypeOf<number>();
      return distanceToEdge * 10;
    },
  });
  // @ts-expect-error speed must be a profile function
  autoscroll({ speed: 100 });

  // pointerSensor requires pointer/context-menu/key subscriptions,
  // containment, interactive filtering, capture and frame/timer scheduling;
  // click suppression, touch and selection lock capabilities are
  // conditional on their strategies.
  const pointerPlatform = {
    rectOf: platform.rectOf,
    isAttached: platform.isAttached,
    onPointerDown: platform.onPointerDown,
    onPointerMove: platform.onPointerMove,
    onPointerUp: platform.onPointerUp,
    onPointerCancel: platform.onPointerCancel,
    onContextMenu: platform.onContextMenu,
    contains: platform.contains,
    isInteractive: platform.isInteractive,
    capturePointer: platform.capturePointer,
    releasePointerCapture: platform.releasePointerCapture,
    onKeyDown: platform.onKeyDown,
    requestFrame: platform.requestFrame,
    now: platform.now,
    scheduleTimeout: platform.scheduleTimeout,
  };
  createDnd({
    resolveTarget,
    platform: pointerPlatform,
    plugins: [pointerSensor()],
  });
  createDnd({
    resolveTarget,
    platform: pointerPlatform,
    // @ts-expect-error clickSuppression requires onClick
    plugins: [pointerSensor({ clickSuppression: clickSuppression() })],
  });
  createDnd({
    resolveTarget,
    platform: { ...pointerPlatform, onClick: platform.onClick },
    plugins: [pointerSensor({ clickSuppression: clickSuppression() })],
  });
  createDnd({
    resolveTarget,
    platform: pointerPlatform,
    // @ts-expect-error touch requires onTouchMove
    plugins: [pointerSensor({ touch: touchPointer() })],
  });
  createDnd({
    resolveTarget,
    platform: { ...pointerPlatform, onTouchMove: platform.onTouchMove },
    plugins: [pointerSensor({ touch: touchPointer() })],
  });
  createDnd({
    resolveTarget,
    platform: pointerPlatform,
    // @ts-expect-error lockSelection requires lockSelection capability
    plugins: [pointerSensor({ lockSelection: selectionLock() })],
  });
  createDnd({
    resolveTarget,
    platform: {
      ...pointerPlatform,
      lockSelection: platform.lockSelection,
    },
    plugins: [pointerSensor({ lockSelection: selectionLock() })],
  });
  createDnd({
    resolveTarget,
    platform: { ...pointerPlatform, requestFrame: undefined },
    // @ts-expect-error pointerSensor requires requestFrame
    plugins: [pointerSensor()],
  });
  createDnd({
    resolveTarget,
    platform: { ...pointerPlatform, scheduleTimeout: undefined },
    // @ts-expect-error pointerSensor requires scheduleTimeout
    plugins: [pointerSensor()],
  });
  createDnd({
    resolveTarget,
    platform: { ...pointerPlatform, contains: undefined },
    // @ts-expect-error handles still require contains
    plugins: [pointerSensor()],
  });

  // A typed options variable still requires the capabilities its optional
  // strategies may use instead of falling back to the no-strategy platform.
  const typedKeyboardOptions: KeyboardSensorOptions = {
    navigation: pointer,
    announce: keyboardAnnouncements({
      createAnnouncer: platform.createAnnouncer,
    }),
  };
  createDnd({
    resolveTarget,
    platform: keyboardPlatform,
    // @ts-expect-error typed announce requires textContentOf and labelOf
    plugins: [keyboardSensor(typedKeyboardOptions)],
  });
  createDnd({
    resolveTarget,
    platform,
    plugins: [keyboardSensor(typedKeyboardOptions)],
  });

  const typedPointerOptions: PointerSensorOptions = {
    clickSuppression: clickSuppression(),
  };
  createDnd({
    resolveTarget,
    platform: pointerPlatform,
    // @ts-expect-error typed clickSuppression requires onClick
    plugins: [pointerSensor(typedPointerOptions)],
  });
  createDnd({
    resolveTarget,
    platform,
    plugins: [pointerSensor(typedPointerOptions)],
  });

  const ghostBasePlatform = {
    rectOf: platform.rectOf,
    isAttached: platform.isAttached,
    cloneElement: platform.cloneElement,
    prepareGhostClone: platform.prepareGhostClone,
    rootElement: platform.rootElement,
    translateElement: platform.translateElement,
    appendChild: platform.appendChild,
    removeElement: platform.removeElement,
  };
  createDnd({ resolveTarget, platform: ghostBasePlatform, plugins: [ghost()] });
  createDnd({
    resolveTarget,
    platform,
    plugins: [ghost()],
  });

  // scroll/wheel groups belong to the separate drag-scroll plugins.
  const platformWithoutScrollWheel = {
    ...platform,
    onScroll: undefined,
    onWheel: undefined,
    elementsFromPoint: undefined,
    scrollableAncestorsOf: undefined,
    scrollBy: undefined,
  };
  createDnd({
    resolveTarget,
    platform: platformWithoutScrollWheel,
    plugins: [pointerSensor()],
  });
  const platformWithoutScroll = { ...platform, onScroll: undefined };
  // The wheel plugin does not need the scroll subscription.
  createDnd({
    resolveTarget,
    platform: platformWithoutScroll,
    plugins: [dragScrollWheel()],
  });
  createDnd({
    resolveTarget,
    platform: platformWithoutScroll,
    // @ts-expect-error dragScroll requires onScroll
    plugins: [dragScroll()],
  });
  createDnd({
    resolveTarget,
    platform,
    plugins: [layoutChange()],
  });
  createDnd({
    resolveTarget,
    platform: { ...platform, onLayoutChange: undefined },
    // @ts-expect-error layoutChange requires onLayoutChange
    plugins: [layoutChange()],
  });
  const platformWithoutWheel = { ...platform, onWheel: undefined };
  createDnd({
    resolveTarget,
    platform: platformWithoutWheel,
    // @ts-expect-error dragScrollWheel requires onWheel
    plugins: [dragScrollWheel()],
  });
  const platformWithoutWheelScroll = {
    ...platform,
    elementsFromPoint: undefined,
  };
  createDnd({
    resolveTarget,
    platform: platformWithoutWheelScroll,
    // @ts-expect-error dragScrollWheel requires element/scroll operations
    plugins: [dragScrollWheel()],
  });
  const platformWithoutScrollOffset = {
    ...platform,
    scrollOffsetOf: undefined,
  };
  createDnd({
    resolveTarget,
    platform: platformWithoutScrollOffset,
    // @ts-expect-error dragScrollWheel requires scrollOffsetOf
    plugins: [dragScrollWheel()],
  });
  const platformWithoutScrollingElement = {
    ...platform,
    scrollingElement: undefined,
  };
  createDnd({
    resolveTarget,
    platform: platformWithoutScrollingElement,
    // @ts-expect-error dragScrollWheel requires scrollingElement
    plugins: [dragScrollWheel()],
  });
  createDnd({
    resolveTarget,
    platform: platformWithoutWheelScroll,
    // Scroll retargeting does not need wheel capabilities.
    plugins: [dragScroll()],
  });

  // refreshDrag re-resolves targets without moving or re-running modifiers.
  const programmatic = createDnd({
    resolveTarget,
    plugins: [],
    platform,
    itemType: itemType<Item>(),
  });
  refreshDrag(programmatic, 1);
  refreshDrag(programmatic, 'pointer', new Event('scroll'));

  // Multi-list: the moved item and list id types are inferred from `lists()`,
  // and `onMove` receives typed positions.
  const columns: Record<'first' | 'second', Item[]> = { first: [], second: [] };
  createSortableLists(
    cherryPicked,
    sortableConfig({
      lists: () => asListsMap(columns),
      onEvent: moveBehavior({
        onMove: (move) => {
          expectTypeOf(move.item).toEqualTypeOf<Item>();
          expectTypeOf(move.from).toEqualTypeOf<
            SortablePosition<'first' | 'second'> | undefined
          >();
          expectTypeOf(move.to).toEqualTypeOf<
            SortablePosition<'first' | 'second'> | undefined
          >();
          expectTypeOf(move.from?.listId).toEqualTypeOf<
            'first' | 'second' | undefined
          >();
        },
      }),
    })
  );

  // Heterogeneous lists: the moved item is the union of all list item types.
  const hetero: { a: AItem[]; b: BItem[] } = { a: [], b: [] };
  const heteroDnd = createDnd({
    resolveTarget,
    plugins: [],
    platform,
    itemType: itemType<AItem | BItem>(),
  });
  createSortableLists(
    heteroDnd,
    sortableConfig({
      lists: () => asListsMap(hetero),
      onEvent: moveBehavior({
        onMove: (move) => {
          expectTypeOf(move.item).toEqualTypeOf<AItem | BItem>();
          expectTypeOf(move.from?.listId).toEqualTypeOf<
            'a' | 'b' | undefined
          >();
        },
      }),
    })
  );

  // Map-like list sources: a `Map`/`ReadonlyMap` or custom map subset with
  // `get` and `keys` satisfies the minimal map interface and carries its
  // key type into move positions.
  const stringMap = new Map<string, Item[]>([
    ['first', []],
    ['second', []],
  ]);
  createSortableLists(
    cherryPicked,
    sortableConfig({
      lists: () => stringMap,
      onEvent: moveBehavior({
        onMove: (move) => {
          expectTypeOf(move.item).toEqualTypeOf<Item>();
          expectTypeOf(move.from?.listId).toEqualTypeOf<string | undefined>();
        },
      }),
    })
  );

  const mapColumns = new Map<'first' | 'second', Item[]>();
  createSortableLists(
    cherryPicked,
    sortableConfig({
      lists: () => mapColumns,
      onEvent: moveBehavior({
        onMove: (move) => {
          expectTypeOf(move.item).toEqualTypeOf<Item>();
          expectTypeOf(move.from?.listId).toEqualTypeOf<
            'first' | 'second' | undefined
          >();
        },
      }),
    })
  );

  const readonlyMap: ReadonlyMap<'first' | 'second', readonly Item[]> =
    new Map();
  createSortableLists(
    cherryPicked,
    sortableConfig({
      lists: () => readonlyMap,
      onEvent: moveBehavior({
        onMove: (move) => {
          expectTypeOf(move.item).toEqualTypeOf<Item>();
          expectTypeOf(move.from?.listId).toEqualTypeOf<
            'first' | 'second' | undefined
          >();
        },
      }),
    })
  );

  // Custom list collections only need `length` and `at(index)`.
  const listLike: SortableItems<Item> = {
    length: inferredItems.length,
    at: (index) => inferredItems.at(index),
  };
  const listLikeConfig = sortableConfig({
    items: () => listLike,
    onEvent: moveBehavior({
      onMove: (move) => {
        expectTypeOf(move).toEqualTypeOf<SortableMove<Item, ''>>();
      },
    }),
  });
  expectTypeOf(listLikeConfig).toEqualTypeOf<
    SortableSingleConfig<Item, unknown>
  >();
  const listLikeColumns: {
    left: SortableItems<AItem>;
    right: SortableItems<BItem>;
  } = {
    left: { length: 0, at: () => undefined },
    right: { length: 0, at: () => undefined },
  };
  expectTypeOf(asListsMap(listLikeColumns)).toEqualTypeOf<
    SortableListsMap<AItem | BItem, 'left' | 'right'>
  >();
  const listLikeMap = new Map<'first' | 'second', SortableItems<Item>>();
  createSortableLists(
    cherryPicked,
    sortableConfig({
      lists: () => listLikeMap,
      onEvent: moveBehavior({
        onMove: (move) => {
          expectTypeOf(move.item).toEqualTypeOf<Item>();
          expectTypeOf(move.from?.listId).toEqualTypeOf<
            'first' | 'second' | undefined
          >();
        },
      }),
    })
  );

  // Item collections only need length/at; non-id configs require a key
  // resolver and id-bearing items reject one. itemAt()/edgeAt() expose the
  // position-based API.
  const textItems: SortableItems<string> = {
    length: 0,
    at: () => undefined,
  };
  // @ts-expect-error non-id single-list items require a key resolver
  sortableConfig({ items: () => ['a', 'b'] });
  // @ts-expect-error items with string ids must use item.id, not a key resolver
  sortableConfig({ items: () => inferredItems, key: (item) => item.id });
  // @ts-expect-error non-id list maps require a key resolver
  sortableConfig({
    lists: () => asListsMap({ left: [] as string[], right: [] as string[] }),
  });
  // @ts-expect-error keyed map values still need a key resolver for non-id items
  sortableConfig({
    lists: () => new Map<string, string[]>(),
    onEvent: moveBehavior({ onMove: () => {} }),
  });
  const keyedTextConfig = sortableConfig({
    items: () => textItems,
    key: (item, index, listId) => {
      expectTypeOf(item).toEqualTypeOf<string>();
      expectTypeOf(index).toEqualTypeOf<number>();
      expectTypeOf(listId).toEqualTypeOf<''>();
      return `k${index}`;
    },
    onEvent: moveBehavior({
      onMove: (move) => {
        expectTypeOf(move).toEqualTypeOf<SortableMove<string, ''>>();
      },
    }),
  });
  expectTypeOf(keyedTextConfig).toEqualTypeOf<
    SortableSingleConfig<string, unknown>
  >();
  const textDnd = createDnd({
    resolveTarget,
    plugins: [],
    platform,
    itemType: itemType<string>(),
  });
  const keyedTextSortable = createSortableList(textDnd, keyedTextConfig);
  keyedTextSortable.itemAt('', 0);
  keyedTextSortable.itemAt('', 0, { disabled: () => true });
  keyedTextSortable.edgeAt('', 0);
  // @ts-expect-error item() requires an item with a string id
  keyedTextSortable.item('a');
  // @ts-expect-error single-list itemAt also requires a list id
  keyedTextSortable.itemAt(0);
  // @ts-expect-error single-list edgeAt also requires a list id
  keyedTextSortable.edgeAt(0);

  const keyedTextColumns = {
    left: textItems,
    right: textItems,
  };
  const keyedColumnsConfig = sortableConfig({
    lists: () => asListsMap(keyedTextColumns),
    key: (item, index, listId) => {
      expectTypeOf(item).toEqualTypeOf<string>();
      expectTypeOf(index).toEqualTypeOf<number>();
      expectTypeOf(listId).toEqualTypeOf<'left' | 'right'>();
      return `${listId}:${index}`;
    },
    onEvent: moveBehavior({
      onMove: (move) => {
        expectTypeOf(move).toEqualTypeOf<
          SortableMove<string, 'left' | 'right'>
        >();
      },
    }),
  });
  expectTypeOf(keyedColumnsConfig).toEqualTypeOf<
    SortableMultiConfig<string, 'left' | 'right', unknown>
  >();
  const keyedColumnsSortable = createSortableLists(textDnd, keyedColumnsConfig);
  keyedColumnsSortable.itemAt('left', 0);
  keyedColumnsSortable.itemAt('right', 0, { locked: () => false });
  keyedColumnsSortable.edgeAt('left', 0);
  // @ts-expect-error multi-list itemAt requires a list id
  keyedColumnsSortable.itemAt(0);
  // @ts-expect-error list id must be one of the configured keys
  keyedColumnsSortable.itemAt('missing', 0);
  // @ts-expect-error multi-list edgeAt requires a list id
  keyedColumnsSortable.edgeAt(0);

  const mapLike: SortableListsMap<Item, 'first' | 'second'> = {
    get: (listId) => (listId === 'first' ? listLike : undefined),
    keys: () => ['first', 'second'],
  };
  createSortableLists(
    cherryPicked,
    sortableConfig({
      lists: () => mapLike,
      onEvent: moveBehavior({
        onMove: (move) => {
          expectTypeOf(move.item).toEqualTypeOf<Item>();
          expectTypeOf(move.from?.listId).toEqualTypeOf<
            'first' | 'second' | undefined
          >();
        },
      }),
    })
  );

  // `asListsMap` adapts record-shaped state, including typed interfaces
  // that do not have a string index signature.
  interface InterfaceColumns {
    left: Item[];
    right: Item[];
  }
  const interfaceColumns: InterfaceColumns = { left: [], right: [] };
  const adapted = asListsMap(interfaceColumns);
  expectTypeOf(adapted).toEqualTypeOf<
    SortableListsMap<Item, 'left' | 'right'>
  >();
  createSortableLists(
    cherryPicked,
    sortableConfig({
      lists: () => adapted,
      onEvent: moveBehavior({
        onMove: (move) => {
          expectTypeOf(move.item).toEqualTypeOf<Item>();
          expectTypeOf(move.from?.listId).toEqualTypeOf<
            'left' | 'right' | undefined
          >();
        },
      }),
    })
  );
});

test('drag kind type inference', () => {
  const dnd = createDnd({ resolveTarget, platform, plugins: [] });
  const op = startDrag(dnd, {
    pointerId: 'custom-pointer',
    kind: 'pointer',
    driver: 'point',
    sourceId: 'src',
    point: { x: 0, y: 0 },
    shape: { left: 0, top: 0, width: 10, height: 10 },
  });
  expectTypeOf(op.kind).toEqualTypeOf<DragKind>();
  expectTypeOf(op.driver).toEqualTypeOf<DragDriver>();
  const draggable = createDraggable(dnd, {
    id: 'typed-src',
    data: () => ({ value: 1 }),
  });
  const droppable = createDroppable(dnd, { id: 'typed-dst' });
  expectTypeOf(isDragged(draggable)).toEqualTypeOf<boolean>();
  expectTypeOf(isOver(droppable)).toEqualTypeOf<boolean>();
  const pointPreview: DragMatchPredicate = (op) => {
    expectTypeOf(op.kind).toEqualTypeOf<DragKind>();
    expectTypeOf(op.driver).toEqualTypeOf<DragDriver>();
    return op.driver === 'point';
  };
  expectTypeOf(isDragged(draggable, pointPreview)).toEqualTypeOf<boolean>();
  expectTypeOf(isOver(droppable, pointPreview)).toEqualTypeOf<boolean>();
  expectTypeOf(
    isDragged(draggable, (op) => {
      expectTypeOf(op.kind).toEqualTypeOf<DragKind>();
      expectTypeOf(op.driver).toEqualTypeOf<DragDriver>();
      return op.kind === 'pointer' && op.driver === 'point';
    })
  ).toEqualTypeOf<boolean>();
  // @ts-expect-error matcher must be a predicate
  isDragged(draggable, 'point');
  // @ts-expect-error matcher must be a predicate
  isOver(droppable, 'source');
  // @ts-expect-error predicate must return boolean
  isDragged(draggable, (op) => op.kind);
  startDrag(dnd, {
    pointerId: 'custom-pointer',
    kind: 'keyboard',
    driver: 'point',
    sourceId: 'src',
    point: { x: 0, y: 0 },
    shape: { left: 0, top: 0, width: 10, height: 10 },
  });
  startDrag(dnd, {
    pointerId: 1,
    kind: 'pointer',
    // @ts-expect-error driver must be point or source
    driver: 'dom',
    sourceId: 'src',
    point: { x: 0, y: 0 },
    shape: { left: 0, top: 0, width: 10, height: 10 },
  });
  // @ts-expect-error kind is required
  startDrag(dnd, {
    pointerId: 1,
    driver: 'point',
    sourceId: 'src',
    point: { x: 0, y: 0 },
    shape: { left: 0, top: 0, width: 10, height: 10 },
  });
  startDrag(dnd, {
    pointerId: 1,
    // @ts-expect-error kind must be pointer, keyboard, or programmatic
    kind: 'mouse',
    driver: 'point',
    sourceId: 'src',
    point: { x: 0, y: 0 },
    shape: { left: 0, top: 0, width: 10, height: 10 },
  });
});

test('drop data typing follows payload optionality', () => {
  const dnd = createDnd({
    resolveTarget,
    plugins: [],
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
    resolveTarget,
    plugins: [],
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
