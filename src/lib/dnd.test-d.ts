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
  refreshDrag,
  resolveTarget,
  subscribe,
  type Dnd,
  type DndPlugin,
  type Draggable,
  type DraggableOptions,
  type Droppable,
  type KeyGesture,
} from './core/index.ts';
import { layoutRectOf } from './platforms/dom-layout.ts';
import * as domPlatform from './platforms/dom.ts';
import {
  autoscroll,
  autoscrollSpeed,
  type AutoscrollSpeed,
} from './plugins/autoscroll.ts';
import { dragScrollWheel } from './plugins/drag-scroll-wheel.ts';
import { dragScroll } from './plugins/drag-scroll.ts';
import { dragState } from './plugins/drag-state.ts';
import {
  ghost,
  prepareGhostClone,
  type GhostClonePreparer,
  type GhostPluginOptions,
} from './plugins/ghost.ts';
import {
  interactiveElements,
  keyboardAnnouncements,
  keyboardSensor,
  pointerNavigation,
  rovingFocus,
  type InteractiveElementsStrategy,
  type KeyboardAnnouncementStrategy,
  type KeyboardNavigationSource,
  type KeyboardSensorOptions,
  type RovingFocusStrategy,
} from './plugins/keyboard-sensor.ts';
import {
  clickSuppression,
  interactiveElements as pointerInteractiveElements,
  pointerSensor,
  selectionLock,
  touchPointer,
  type InteractiveElementsStrategy as PointerInteractiveElementsStrategy,
  type PointerSensorOptions,
} from './plugins/pointer-sensor.ts';
import {
  createSortableList,
  createSortableLists,
  removeOnDropOut,
  createSortableKeyboard,
  stickyTargets,
} from './sortable.ts';

const platform = { ...domPlatform, layoutRectOf };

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
  const storedPreparedGhost = ghost({
    prepareClone: prepareGhostClone(),
  });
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
      storedPreparedGhost,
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
    isInteractive: pointerInteractiveElements(),
  });
  expectTypeOf(
    pointerInteractiveElements()
  ).toEqualTypeOf<PointerInteractiveElementsStrategy>();
  expectTypeOf(pointerInteractiveElements().create({ platform })).toEqualTypeOf<
    (target: HTMLElement, el: HTMLElement) => boolean
  >();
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
    // @ts-expect-error isInteractive must be an InteractiveElementsStrategy
    isInteractive: (target: HTMLElement, el: HTMLElement) => target !== el,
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
    isInteractive: interactiveElements(),
  });
  expectTypeOf(
    interactiveElements()
  ).toEqualTypeOf<InteractiveElementsStrategy>();
  expectTypeOf(interactiveElements().create({ platform })).toEqualTypeOf<
    (target: HTMLElement, el: HTMLElement) => boolean
  >();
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
  // @ts-expect-error selectors moved to interactiveElements()
  keyboardSensor({ navigation: pointer, interactive: [] });
  keyboardSensor({
    navigation: pointer,
    // @ts-expect-error isInteractive must be an InteractiveElementsStrategy
    isInteractive: (target: HTMLElement, el: HTMLElement) => target !== el,
  });
  expectTypeOf<
    KeyGesture<HTMLElement>['target']
  >().toEqualTypeOf<HTMLElement | null>();

  // Sortable keyboard navigation is an opt-in strategy instance shared
  // from user space between `keyboardSensor({ navigation })` and the
  // sortable's `keyboard` option. Options disable pickup per list.
  const keyboardStrategy = createSortableKeyboard({
    disabled: (listId) => {
      expectTypeOf(listId).toEqualTypeOf<string>();
      return listId === 'archive';
    },
  });
  // @ts-expect-error disabled must be a predicate, not a boolean
  createSortableKeyboard({ disabled: true });

  // Sortable likewise infers `Item` from the `items` accessor, and
  // the returned entities stay attachable. The `keyboard` strategy is
  // accepted regardless of the context's installed plugins; it is only
  // acted on when `keyboardSensor({ navigation })` is installed.
  let inferredItems: Item[] = [];
  const keyboardDnd = createDnd({
    resolveTarget,
    platform,
    itemType: itemType<Item>(),
    plugins: [keyboardSensor({ navigation: keyboardStrategy })],
  });
  const inferredSortable = createSortableList(keyboardDnd, {
    items: () => inferredItems,
    onItemsChange: (next) => {
      inferredItems = next;
    },
    keyboard: keyboardStrategy,
  });
  createSortableList(keyboardDnd, {
    items: () => inferredItems,
    onItemsChange: (next) => {
      inferredItems = next;
    },
    keyboard: createSortableKeyboard(),
  });
  createSortableList(keyboardDnd, {
    items: () => inferredItems,
    onItemsChange: (next) => {
      inferredItems = next;
    },
    // @ts-expect-error keyboard must be a keyboard strategy instance
    keyboard: false,
  });
  createSortableList(pinned, {
    items: () => inferredItems,
    onItemsChange: (next) => {
      inferredItems = next;
    },
    keyboard: keyboardStrategy,
    sticky: stickyTargets(),
    dropOut: removeOnDropOut(),
  });
  createSortableLists(pinned, {
    lists: () => ({ items: inferredItems }),
    onListsChange: (next) => {
      inferredItems = next.items;
    },
    keyboard: keyboardStrategy,
  });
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

  // The keyboard sensor needs only key subscriptions, attribute access and
  // focus; text content is required for announcements, and selector and
  // containment capabilities are required only when an isInteractive
  // strategy is passed.
  const keyboardPlatform = {
    rectOf: platform.rectOf,
    isAttached: platform.isAttached,
    onKeyDown: platform.onKeyDown,
    onKeyUp: platform.onKeyUp,
    attributeOf: platform.attributeOf,
    setAttribute: platform.setAttribute,
    removeAttribute: platform.removeAttribute,
    focusElement: platform.focusElement,
  };
  createDnd({
    resolveTarget,
    platform: keyboardPlatform,
    plugins: [keyboardSensor({ navigation: pointerNavigation() })],
  });
  createDnd({
    resolveTarget,
    platform: keyboardPlatform,
    plugins: [
      // @ts-expect-error interactiveElements requires closest and contains
      keyboardSensor({
        navigation: pointerNavigation(),
        roving: rovingFocus(),
        isInteractive: interactiveElements(),
      }),
    ],
  });
  createDnd({
    resolveTarget,
    platform: {
      ...keyboardPlatform,
      closest: platform.closest,
      contains: platform.contains,
    },
    plugins: [
      keyboardSensor({
        navigation: pointerNavigation(),
        roving: rovingFocus(),
        isInteractive: interactiveElements(),
      }),
    ],
  });
  createDnd({
    resolveTarget,
    platform: keyboardPlatform,
    plugins: [
      // @ts-expect-error announcing needs textContentOf for labels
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
      keyboardSensor({
        navigation: pointerNavigation(),
        announce: keyboardAnnouncements({
          createAnnouncer: platform.createAnnouncer,
        }),
      }),
    ],
  });
  // Ghost base capabilities are clone, root, style, tree mutation and scroll
  // tracking; prepareClone additionally requires attribute traversal/write
  // and class.
  const ghostPlatform = {
    rectOf: platform.rectOf,
    isAttached: platform.isAttached,
    cloneElement: platform.cloneElement,
    rootElement: platform.rootElement,
    setStyles: platform.setStyles,
    appendChild: platform.appendChild,
    removeElement: platform.removeElement,
    onScroll: platform.onScroll,
  };
  expectTypeOf(prepareGhostClone()).toEqualTypeOf<GhostClonePreparer>();
  expectTypeOf(
    prepareGhostClone({ class: ['ghost'], zIndex: 10 })
  ).toEqualTypeOf<GhostClonePreparer>();
  createDnd({ resolveTarget, platform: ghostPlatform, plugins: [ghost()] });
  createDnd({
    resolveTarget,
    platform: { ...ghostPlatform, onScroll: undefined },
    // @ts-expect-error ghost requires onScroll
    plugins: [ghost()],
  });
  createDnd({
    resolveTarget,
    platform: ghostPlatform,
    // @ts-expect-error prepareGhostClone requires attribute/class capabilities
    plugins: [ghost({ prepareClone: prepareGhostClone() })],
  });
  createDnd({
    resolveTarget,
    platform: {
      ...ghostPlatform,
      descendantsWithAttribute: platform.descendantsWithAttribute,
      setAttribute: platform.setAttribute,
      removeAttribute: platform.removeAttribute,
      addClasses: platform.addClasses,
    },
    plugins: [ghost({ prepareClone: prepareGhostClone({ class: ['ghost'] }) })],
  });
  ghost({
    prepareClone: (clone, { platform: clonePlatform, shape }) => {
      clonePlatform.setStyles(clone, { height: `${shape.height}px` });
      return clonePlatform.rectOf(clone);
    },
  });
  // @ts-expect-error prepareClone must return the clone origin
  ghost({ prepareClone: () => {} });
  // @ts-expect-error class moved to prepareGhostClone({ class })
  ghost({ class: ['ghost'] });
  // @ts-expect-error zIndex moved to prepareGhostClone({ zIndex })
  ghost({ zIndex: 10 });
  // @ts-expect-error prepareClone must be a strategy function
  ghost({ prepareClone: true });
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

  // pointerSensor requires only pointer/context-menu/key subscriptions,
  // containment and capture; click suppression, touch, selection lock and
  // selector-based interactive filtering capabilities are conditional on
  // their strategies.
  const pointerPlatform = {
    rectOf: platform.rectOf,
    isAttached: platform.isAttached,
    onPointerDown: platform.onPointerDown,
    onPointerMove: platform.onPointerMove,
    onPointerUp: platform.onPointerUp,
    onPointerCancel: platform.onPointerCancel,
    onContextMenu: platform.onContextMenu,
    contains: platform.contains,
    capturePointer: platform.capturePointer,
    releasePointerCapture: platform.releasePointerCapture,
    onKeyDown: platform.onKeyDown,
  };
  createDnd({
    resolveTarget,
    platform: pointerPlatform,
    plugins: [pointerSensor()],
  });
  createDnd({
    resolveTarget,
    platform: pointerPlatform,
    // @ts-expect-error interactiveElements requires closest
    plugins: [pointerSensor({ isInteractive: pointerInteractiveElements() })],
  });
  createDnd({
    resolveTarget,
    platform: { ...pointerPlatform, closest: platform.closest },
    plugins: [pointerSensor({ isInteractive: pointerInteractiveElements() })],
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
    // @ts-expect-error lockSelection requires userSelectOf/setUserSelect
    plugins: [pointerSensor({ lockSelection: selectionLock() })],
  });
  createDnd({
    resolveTarget,
    platform: {
      ...pointerPlatform,
      userSelectOf: platform.userSelectOf,
      setUserSelect: platform.setUserSelect,
    },
    plugins: [pointerSensor({ lockSelection: selectionLock() })],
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
    // @ts-expect-error typed announce requires textContentOf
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
    rootElement: platform.rootElement,
    setStyles: platform.setStyles,
    appendChild: platform.appendChild,
    removeElement: platform.removeElement,
    onScroll: platform.onScroll,
  };
  createDnd({ resolveTarget, platform: ghostBasePlatform, plugins: [ghost()] });
  const typedGhostOptions: GhostPluginOptions = {
    prepareClone: prepareGhostClone(),
  };
  createDnd({
    resolveTarget,
    platform: ghostBasePlatform,
    // @ts-expect-error typed prepareClone requires clone attribute/class capabilities
    plugins: [ghost(typedGhostOptions)],
  });
  createDnd({
    resolveTarget,
    platform,
    plugins: [ghost(typedGhostOptions)],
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
    resolveTarget,
    plugins: [],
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
