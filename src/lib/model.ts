import type {
  CollisionDetector,
  CollisionInput,
  Point,
  Rect,
  Shape,
} from './helpers/collision.ts';
import type { DragModifier } from './helpers/modifiers.ts';
import type {
  INTERNALS,
  OP_DND,
  OP_STATE,
  OWNER,
  PLATFORM,
  STATE,
} from './internals.ts';

export type {
  CollisionDetector,
  CollisionInput,
  Point,
  Rect,
  RectLike,
  Shape,
} from './helpers/collision.ts';
export type { DragModifier } from './helpers/modifiers.ts';

// ── Geometry ──

export interface PositionSnapshot {
  current: Point;
  initial: Point;
}

// ── Lifecycle ──

export type DragStatus = 'idle' | 'dragging';

export type StopReason = 'drop' | 'cancel';

export type Unsubscribe = () => void;

/**
 * Attachment callback shape accepted by `{@attach}`. Unlike Svelte's
 * `Attachment`, `El` is not constrained to `EventTarget`, so element
 * nodes of a custom renderer can be bound directly.
 */
export type EntityAttachment<El> = (element: El) => void | (() => void);

// ── Collision detection ──

/**
 * One scored droppable from `collisions()`. Ranking is by `priority`
 * (higher first), then `score` (lower first), then registration order —
 * the same order the default resolver picks its winner in.
 */
export interface Collision<Data, Plat extends AnyPlatform> {
  droppable: Droppable<Data, Data, Plat>;
  score: number;
  priority: number;
}

// ── Platform ──

/**
 * Measures an element's rect. This is the geometry port a platform
 * adapter implements; the DOM adapter is `rectOf` in the
 * `platforms/dom` subpath.
 */
export type RectOf<El> = (element: El) => Rect;

/**
 * Whether an element is currently attached to the tree the platform
 * measures in, such that `rectOf` on it is meaningful. Targeting
 * eligibility requires it: an element can outlive its attachment
 * (e.g. removed from the DOM without the attachment cleanup running),
 * and measuring it then yields invalid geometry (a disconnected DOM
 * element measures as a zero rect at the origin). This is required
 * platform knowledge — only the platform knows what "attached" means
 * in its tree — so every platform declares it; a platform with no
 * detached state returns `true` unconditionally (for it, having an
 * element *is* being attached). The DOM adapter is `isAttached`
 * (`Node.isConnected`) in the `platforms/dom` subpath.
 */
export type IsAttached<El> = (element: El) => boolean;

/**
 * Opaque native event forwarded from a sensor to `moveDrag`/`stopDrag`
 * and on to subscribers/hooks as `event`. For the DOM platform this is
 * the original `PointerEvent`/`KeyboardEvent`/`MouseEvent`; a custom
 * platform forwards whatever its native events are. Consumers that
 * know their platform can cast it back; the library itself never
 * inspects it.
 */
export type NativeEvent = unknown;

/**
 * Normalized pointer gesture handed to platform `onPointer*`
 * subscribers: the small portable subset sensors need (identity,
 * button, primary flag, viewport point, target element), plus the
 * opaque {@linkcode NativeEvent}. Deliberately not the platform's own
 * event type, so sensors can stay platform-independent.
 */
export interface PointerGesture<El> {
  pointerId: number;
  /** Mouse button that caused the gesture (`0` = primary). */
  button: number;
  isPrimary: boolean;
  /** Pointer position in viewport coordinates. */
  point: Point;
  /** Platform element the event targeted, if any. */
  target: El | null;
  preventDefault(): void;
  stopPropagation(): void;
  stopImmediatePropagation(): void;
  nativeEvent: NativeEvent;
}

/** Normalized key gesture handed to platform `onKey*` subscribers. */
export interface KeyGesture {
  key: string;
  shiftKey: boolean;
  repeat: boolean;
  preventDefault(): void;
  stopPropagation(): void;
  stopImmediatePropagation(): void;
  nativeEvent: NativeEvent;
}

/** Normalized activation gesture (`click`/`contextmenu` subscriptions). */
export interface ActivationGesture {
  preventDefault(): void;
  stopPropagation(): void;
  stopImmediatePropagation(): void;
  nativeEvent: NativeEvent;
}

/** Options for global (non-element) subscriptions. */
export interface ListenOptions {
  /** Listen in the capture phase instead of the bubble phase. */
  capture?: boolean;
}

/**
 * A polite live-region announcer (see `AnnouncerCapabilities`): the
 * platform owns the region element and its styling; the plugin owns
 * the messages and the lifecycle (`announce` lazily, `dispose` once).
 */
export interface Announcer {
  announce(message: string): void;
  dispose(): void;
}

/**
 * The element type a platform measures, derived from its `rectOf`
 * parameter. This is how `createDnd` infers `El` from the supplied
 * platform instead of requiring it as an explicit type argument: for
 * the DOM platform it is `HTMLElement`.
 */
export type PlatformElement<Plat> = Plat extends {
  rectOf: (element: infer El) => unknown;
}
  ? El
  : unknown;

/**
 * A default targeting strategy that works for any payload type: what
 * a platform carries as its `resolveTarget` capability (the generic
 * `resolveTarget` from `@x0k/svelte-dnd/targeting`, specialized to
 * the platform type), and what a `TargetResolver<Data, Plat>`
 * position accepts (payload and platform types are inferred from
 * the context). The element type is derived from the platform
 * (`PlatformElement<Plat>`), so it is not a separate parameter.
 */
export type GenericResolveTarget<Plat extends AnyPlatform> = <Data>(
  dnd: Dnd<Data, Plat>,
  op: DragOperation<Data, Plat>
) => Droppable<Data, Data, Plat> | undefined;

/**
 * The platform port a context depends on: how to measure elements in
 * the target environment. The engine itself is platform-free — pass a
 * platform adapter at `createDnd({ platform, … })`. There is no
 * built-in default: the DOM platform functions live in the
 * `platforms/dom` subpath (star-import as the whole platform
 * object, or cherry-pick per plugin requirements) and are opted
 * into explicitly.
 *
 * This is the minimal core port (measurement + default targeting).
 * Additional capabilities are exposed as small, cohesive capability
 * interfaces further below (`AttributeReadCapabilities`,
 * `GlobalPointerCapabilities`, `TreeMutationCapabilities`,
 * `ScrollCapabilities`, etc. — one common place for method keys so
 * adapters and plugins share names and signatures). Core does not
 * bundle them into plugin-shaped requirement interfaces: each plugin
 * composes the platform requirement it needs from those primitives
 * (e.g. autoscroll's `AutoscrollPlatform<Plat>` is
 * `Plat & ScrollCapabilities<PlatformElement<Plat>>`, pointer sensor
 * intersects the pointer capability groups it uses). The plugins array
 * forms the end platform type, which the user provides to `createDnd`.
 * Platform adapters (see `platforms/dom`) satisfy those requirements
 * structurally, without importing plugin types.
 */
/**
 * A platform for some (unspecified) element type. Used as the
 * constraint on `Plat` type parameters whose element type is derived
 * from the concrete platform (`PlatformElement<Plat>`) rather than
 * spelled out alongside it: `any` here means "some element type",
 * not unchecked access — concrete platforms are still checked
 * structurally, and capability requirements (`AutoscrollPlatform<Plat>`,
 * `LayoutPlatform<Plat>`, …) are intersections over the concrete
 * platform type, keeping the precise element relation.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any -- "some element type" placeholder, see above
export type AnyPlatform = Platform<any>;

export interface Platform<El> {
  rectOf: RectOf<El>;
  /** See {@linkcode IsAttached}. Required, like `rectOf`. */
  isAttached: IsAttached<El>;
  /**
   * The platform's targeting strategy (the generic `resolveTarget`
   * specialized to this platform type), used by `createDnd` as its resolver.
   * Measured with this platform's `rectOf`, so it always agrees with
   * `collisions()`/`accepts()`. To customize targeting, supply a
   * platform object whose `resolveTarget` wraps or replaces this;
   * to change the measurement itself, patch `rectOf` on the platform
   * object before passing it to `createDnd`.
   *
   * The `this` type keeps the concrete platform type (and therefore the
   * returned droppable's platform type) when the property is accessed
   * through a generic `Plat extends AnyPlatform`.
   */
  resolveTarget: GenericResolveTarget<this>;
}

// ── Platform capability groups ──
//
// Every non-core capability a plugin can require, as named function
// types (one per platform method key) bundled into grouped
// capability interfaces. Plugins import the groups they need and
// extend them (with `Platform`) into their platform subtype, so two
// plugins needing e.g. `rectOf` or `onKeyDown` always agree on the
// key name and signature, and the DOM adapter implements each key
// once.

export type LayoutRectOf<El> = (element: El) => Rect;
export type ElementFromPoint<El> = (point: Point) => El | null;
export type ScrollableAncestorsOf<El> = (element: El) => El[];
/**
 * Scrolls by `(dx, dy)` and returns whether the scroll position actually
 * changed. Returning `false` at a scroll limit lets autoscroll stop its
 * frame loop instead of retrying a no-op forever.
 */
export type ScrollBy<El> = (element: El, dx: number, dy: number) => boolean;
export type ViewportRect = () => Rect;
export type ScrollingElement<El> = () => El | null;

export type OnPointerDown<El> = (
  element: El,
  handler: (gesture: PointerGesture<El>) => void
) => Unsubscribe;
export type OnPointerMove<El> = (
  handler: (gesture: PointerGesture<El>) => void
) => Unsubscribe;
export type OnPointerUp<El> = (
  handler: (gesture: PointerGesture<El>) => void
) => Unsubscribe;
export type OnPointerCancel<El> = (
  handler: (gesture: PointerGesture<El>) => void
) => Unsubscribe;
export type OnContextMenu = (
  handler: (gesture: ActivationGesture) => void
) => Unsubscribe;
export type OnClick = (
  handler: (gesture: ActivationGesture) => void,
  options?: ListenOptions
) => Unsubscribe;

/**
 * Key subscription, shared by the pointer sensor (global Escape
 * handling) and the keyboard sensor (element pickup + global capture
 * while a drag is active): subscribe on an element, or globally
 * (optionally in the capture phase).
 */
export interface OnKeyDown<El> {
  (element: El, handler: (gesture: KeyGesture) => void): Unsubscribe;
  (
    handler: (gesture: KeyGesture) => void,
    options?: ListenOptions
  ): Unsubscribe;
}

export interface OnKeyUp<El> {
  (element: El, handler: (gesture: KeyGesture) => void): Unsubscribe;
  (
    handler: (gesture: KeyGesture) => void,
    options?: ListenOptions
  ): Unsubscribe;
}

/** The nearest ancestor-or-self of `element` matching `selector`, or `null`. */
export type Closest<El> = (element: El, selector: string) => El | null;
export type Contains<El> = (ancestor: El, element: El) => boolean;
export type CapturePointer<El> = (element: El, pointerId: number) => void;
export type ReleasePointerCapture<El> = (
  element: El,
  pointerId: number
) => void;
export type TouchActionOf<El> = (element: El) => string;
export type SetTouchAction<El> = (element: El, value: string) => void;
export type UserSelectOf<El> = (element: El) => string;
export type SetUserSelect<El> = (element: El, value: string) => void;

export type AttributeOf<El> = (element: El, name: string) => string | null;
export type SetAttribute<El> = (
  element: El,
  name: string,
  value: string
) => void;
export type RemoveAttribute<El> = (element: El, name: string) => void;
export type TextContentOf<El> = (element: El) => string | null;
export type TabIndexOf<El> = (element: El) => number;
export type FocusElement<El> = (element: El) => void;

export type CloneElement<El> = (element: El) => El;
export type DescendantsWithAttribute<El> = (element: El, name: string) => El[];
export type AddClasses<El> = (element: El, classes: readonly string[]) => void;
export type SetStyles<El> = (
  element: El,
  /** Inline declarations keyed by CSS property name (`'pointer-events'`, `'--accent'`). */
  styles: Readonly<Record<string, string>>
) => void;
export type AppendChild<El> = (parent: El, child: El) => void;
/** Returns the platform root element; throws if no root is available. */
export type RootElement<El> = () => El;
export type RemoveElement<El> = (element: El) => void;

export type CreateAnnouncer = () => Announcer;

/** Transform-free layout measurement (sortable). */
export interface LayoutCapabilities<El> {
  layoutRectOf: LayoutRectOf<El>;
}

/** Scrolling primitives (autoscroll). */
export interface ScrollCapabilities<El> {
  /** The topmost element at a point, or `null`. */
  elementFromPoint: ElementFromPoint<El>;
  /** Scrollable ancestors of `element` (including itself), nearest first. */
  scrollableAncestorsOf: ScrollableAncestorsOf<El>;
  /** Scrolls the element by the given delta. */
  scrollBy: ScrollBy<El>;
  /** The viewport rect (the fallback scrolling bounds). */
  viewportRect: ViewportRect;
  /** The root scrolling element (the fallback scroller), or `null`. */
  scrollingElement: ScrollingElement<El>;
}

/** Element-level pointerdown subscription. */
export interface PointerDownCapabilities<El> {
  onPointerDown: OnPointerDown<El>;
}

/** Global pointer move/up/cancel subscriptions. */
export interface GlobalPointerCapabilities<El> {
  onPointerMove: OnPointerMove<El>;
  onPointerUp: OnPointerUp<El>;
  onPointerCancel: OnPointerCancel<El>;
}

/** Global activation subscriptions (pointer sensor). */
export interface ActivationCapabilities {
  onContextMenu: OnContextMenu;
  onClick: OnClick;
}

/** Selector matching used by pointer targeting. */
export interface SelectorCapabilities<El> {
  closest: Closest<El>;
}

/** Tree containment check. */
export interface ContainmentCapabilities<El> {
  contains: Contains<El>;
}

/** Pointer capture primitives. */
export interface PointerCaptureCapabilities<El> {
  capturePointer: CapturePointer<El>;
  releasePointerCapture: ReleasePointerCapture<El>;
}

/** Touch-action style accessors. */
export interface TouchActionCapabilities<El> {
  touchActionOf: TouchActionOf<El>;
  setTouchAction: SetTouchAction<El>;
}

/** User-select style accessors. */
export interface UserSelectCapabilities<El> {
  userSelectOf: UserSelectOf<El>;
  setUserSelect: SetUserSelect<El>;
}

/** Key-down subscriptions on an element or globally. */
export interface KeyDownCapabilities<El> {
  onKeyDown: OnKeyDown<El>;
}

/** Key-up subscriptions on an element or globally. */
export interface KeyUpCapabilities<El> {
  onKeyUp: OnKeyUp<El>;
}

/** Attribute read primitive. */
export interface AttributeReadCapabilities<El> {
  attributeOf: AttributeOf<El>;
}

/** Attribute write primitives. */
export interface AttributeWriteCapabilities<El> {
  setAttribute: SetAttribute<El>;
  removeAttribute: RemoveAttribute<El>;
}

/** Text content read. */
export interface TextContentCapabilities<El> {
  textContentOf: TextContentOf<El>;
}

/** Keyboard focus and tabindex state. */
export interface FocusCapabilities<El> {
  tabIndexOf: TabIndexOf<El>;
  focusElement: FocusElement<El>;
}

/** Cloning an element subtree. */
export interface CloneCapabilities<El> {
  cloneElement: CloneElement<El>;
}

/** Platform root element lookup. */
export interface RootElementCapabilities<El> {
  /** The platform root element. Throws when no root is available. */
  rootElement: RootElement<El>;
}

/** Descendant traversal by attribute. */
export interface AttributeTraversalCapabilities<El> {
  /** Descendants of `element` carrying attribute `name` (excluding itself). */
  descendantsWithAttribute: DescendantsWithAttribute<El>;
}

/** Class mutation helpers. */
export interface ClassCapabilities<El> {
  addClasses: AddClasses<El>;
}

/** Inline style mutation helpers. */
export interface StyleCapabilities<El> {
  setStyles: SetStyles<El>;
}

/** Tree insertion and removal. */
export interface TreeMutationCapabilities<El> {
  appendChild: AppendChild<El>;
  removeElement: RemoveElement<El>;
}

/** Screen-reader announcements through a polite live region. */
export interface AnnouncerCapabilities {
  createAnnouncer: CreateAnnouncer;
}

// ── Entities ──

/** Context handed to draggable hooks. */
export interface DraggableHookContext<Item, Data, Plat extends AnyPlatform> {
  draggable: Draggable<Item, Data, Plat>;
  op: DragOperation<Data, Plat>;
}

/** `DraggableHookContext` plus the native pointer event that caused the move, if any. */
export interface DraggableMoveContext<
  Item,
  Data,
  Plat extends AnyPlatform,
> extends DraggableHookContext<Item, Data, Plat> {
  event?: NativeEvent;
}

/**
 * Drop-time context. `data` is the live value returned by the source's
 * `data()` provider (passed by reference, not cloned); it includes
 * `undefined` only when the item type itself does.
 */
export interface DraggableBeforeDropContext<
  Item,
  Data,
  Plat extends AnyPlatform,
> extends DraggableHookContext<Item, Data, Plat> {
  data: Item;
}

/** Context handed to droppable hooks (`draggable` is the dragged source). */
export interface DroppableHookContext<Item, Data, Plat extends AnyPlatform> {
  droppable: Droppable<Item, Data, Plat>;
  draggable: Draggable<Item, Data, Plat>;
  op: DragOperation<Data, Plat>;
}

/** `DroppableHookContext` plus the native pointer event that caused the move, if any. */
export interface DroppableMoveContext<
  Item,
  Data,
  Plat extends AnyPlatform,
> extends DroppableHookContext<Item, Data, Plat> {
  event?: NativeEvent;
}

/**
 * Drop-time droppable context; `data` is the live value from the accepted
 * source (passed by reference, not cloned). It includes `undefined` only
 * when `Accepted` itself does.
 */
export interface DroppableDropContext<
  Item,
  Accepted,
  Data,
  Plat extends AnyPlatform,
> {
  data: Accepted;
  droppable: Droppable<Item, Data, Plat>;
  draggable: Draggable<Accepted, Data, Plat>;
  op: DragOperation<Data, Plat>;
}

/**
 * The `data` option shape for a draggable: required when `Item` cannot
 * be `undefined`, optional when it can.
 */
export type DraggableDataOption<Item> = undefined extends Item
  ? {
      /**
       * Lazy payload provider, read at drop time and passed by reference to
       * drop hooks and the `drop` monitor event. Optional for drag-only
       * sources whose `Item` includes `undefined`; drop hooks then receive
       * `undefined`.
       */
      data?: () => Item;
    }
  : {
      /**
       * Lazy payload provider, read at drop time and passed by reference to
       * drop hooks and the `drop` monitor event.
       */
      data: () => Item;
    };

/**
 * Options for a draggable. `data` is required when `Item` cannot be
 * `undefined`, and optional when it can; drop hooks receive
 * `undefined` for payloads that allow it.
 */
export type DraggableOptions<Item, Data, Plat extends AnyPlatform> = {
  /** Stable identity within the context (registry/operations key on it). */
  id: string;
  /**
   * Disabled state as a lazy reader, evaluated on every check (symmetric
   * with `data`): `disabled: () => item.locked` stays live without
   * recreating the entity. A bare boolean is deliberately not accepted —
   * it would silently freeze at creation time.
   */
  disabled?: () => boolean;
  /** Per-draggable modifiers, applied after context-level ones. */
  modifiers?: DragModifier[];
  /** Called after the operation starts. Snapshot state here if needed. */
  onStart?(ctx: DraggableHookContext<Item, Data, Plat>): void;
  /** Called on every move of this drag, after target hooks. */
  onMove?(ctx: DraggableMoveContext<Item, Data, Plat>): void;
  /**
   * Called on a successful drop, after `beforeDrop` prevention has passed
   * and before the target's `onDrop` runs — e.g. to unmount the source
   * node from its old parent. `ctx.data` is the live value returned by the
   * source's `data()` provider.
   *
   * Pending Svelte updates produced here (such as removing the source from
   * its parent) are not flushed before the target's `onDrop` runs: state
   * mutations are visible to `onDrop`, but the DOM is not updated until
   * Svelte's normal flush. Call `flushSync()` from `svelte` yourself if
   * `onDrop` needs post-removal/reflowed DOM geometry, or capture geometry
   * earlier (`onEnter`/`onMove`, keyed by `op`).
   */
  onBeforeDrop?(ctx: DraggableBeforeDropContext<Item, Data, Plat>): void;
} & DraggableDataOption<Item>;

/**
 * `Item` is the payload this droppable works with; `Accepted` narrows it
 * via `accepts` for `onDrop`.
 */
export interface DropHooks<
  Item,
  Accepted extends Item,
  Data,
  Plat extends AnyPlatform,
> {
  onEnter?(ctx: DroppableHookContext<Item, Data, Plat>): void;
  onMove?(ctx: DroppableMoveContext<Item, Data, Plat>): void;
  onLeave?(ctx: DroppableHookContext<Item, Data, Plat>): void;
  /**
   * Called when the drag is dropped on this target. Runs after the source's
   * `onBeforeDrop` (so state mutations from it are visible), but the library
   * does not flush pending Svelte updates first, so the DOM may still show
   * the pre-mutation layout here. If drop geometry is computed from DOM
   * rects, capture it earlier (for example in `onEnter`/`onMove`, keyed by
   * `op`) instead of remeasuring in `onDrop`, or call `flushSync()` from
   * `svelte` yourself before measuring (it flushes all pending updates).
   */
  onDrop?(ctx: DroppableDropContext<Item, Accepted, Data, Plat>): void;
}

export interface DroppableOptions<
  Item,
  Accepted extends Item,
  Data,
  Plat extends AnyPlatform,
> extends DropHooks<Item, Accepted, Data, Plat> {
  /** Stable identity within the context (registry/operations key on it). */
  id: string;
  accepts?(
    draggable: Draggable<Item, Data, Plat>
  ): draggable is Draggable<Accepted, Data, Plat>;
  /** Defaults to `rectContains`. A `null` score is a miss. */
  detect?: CollisionDetector;
  /**
   * Resolution priority (default `0`): higher wins before scores are
   * compared. This is the nesting knob — give a container droppable a
   * higher priority than the items inside it so it deterministically
   * wins wherever both hit, instead of encoding that in detector scores.
   */
  priority?: number;
  /** Disabled state: see `DraggableOptions.disabled`. */
  disabled?: () => boolean;
}

/**
 * Internal entity state. A descriptor is a pure options holder created by
 * a factory; active attachment state (element, handles) lives on the
 * context and is keyed by id.
 */
export interface StoredDraggableOptions<Data, Plat extends AnyPlatform> {
  id: string;
  disabled?: () => boolean;
  modifiers?: DragModifier[];
  onStart?(ctx: DraggableHookContext<Data, Data, Plat>): void;
  onMove?(ctx: DraggableMoveContext<Data, Data, Plat>): void;
  onBeforeDrop?(ctx: DraggableBeforeDropContext<Data, Data, Plat>): void;
  data?: () => Data;
}

export interface DraggableEntityState<Item, Data, Plat extends AnyPlatform> {
  readonly kind: 'draggable';
  options: StoredDraggableOptions<Data, Plat>;
  /** Typed lazy payload reader (covariant in `Item`); `payloadOf` reads this. */
  readonly data: (() => Item) | undefined;
}

export interface DroppableEntityState<Data, Plat extends AnyPlatform> {
  readonly kind: 'droppable';
  /**
   * Stored with the context payload type: the droppable's narrower `Item`
   * and `Accepted` exist only in the factory's option types (driving
   * callback inference); at runtime targeting narrows before drop delivery.
   */
  options: DroppableOptions<Data, Data, Data, Plat>;
}

/**
 * A draggable entity. `Item` is its payload type; `Data` is the owning
 * context's payload type. They are usually the same — `Item` differs only
 * when a draggable carries a narrower subtype than the context union.
 * `Plat` is the owning context's platform type.
 *
 * Entities are pure descriptors: registration happens only when the
 * `drag` attachment binds an element (which also replaces any previously
 * registered descriptor with the same id). There is no entity disposal —
 * detaching the attachment unregisters it, and the descriptor itself
 * holds no context lifecycle state.
 */
declare const DRAGGABLE_ITEM: unique symbol;

export interface Draggable<Item, Data, Plat extends AnyPlatform> {
  /** Type-only covariance carrier for the draggable's payload type. */
  readonly [DRAGGABLE_ITEM]?: Item;
  readonly id: string;
  readonly [OWNER]: Dnd<Data, Plat>;
  readonly [STATE]: DraggableEntityState<Item, Data, Plat>;
}

/**
 * A droppable entity. `Item` is the payload type it works with (usually
 * the context's `Data` — see `Draggable`).
 *
 * Entities are pure descriptors: registration happens only when the
 * `drop` attachment binds an element (which also replaces any previously
 * registered descriptor with the same id). There is no entity disposal —
 * detaching the attachment unregisters it.
 */
declare const DROPPABLE_ITEM: unique symbol;

export interface Droppable<Item, Data, Plat extends AnyPlatform> {
  /** Type-only covariance carrier for the droppable's item type. */
  readonly [DROPPABLE_ITEM]?: Item;
  readonly id: string;
  readonly [OWNER]: Dnd<Data, Plat>;
  readonly [STATE]: DroppableEntityState<Data, Plat>;
}

/** A draggable or droppable entity sharing the same payload and platform types. */
export type Entity<Item, Data, Plat extends AnyPlatform> =
  | Draggable<Item, Data, Plat>
  | Droppable<Item, Data, Plat>;

// ── Drag operation ──

/**
 * Internal operation state, reached through getter functions. `current` is
 * a live point mutated in place on every move; `positionOf()`/`deltaOf()`
 * hand out copies.
 */
export interface OperationState {
  targetId: string | undefined;
  /** Reentrancy guard: true while `stopDrag` owns this operation. */
  stopping: boolean;
  current: { x: number; y: number };
  initial: { x: number; y: number };
  shape: Shape;
  /** Reusable detector input; `point`/`shape` are the live objects above. */
  detectorInput: CollisionInput;
}

/**
 * Identity key for an active drag operation. Pointer sensors key operations
 * by the platform pointer id (a number); keyboard or programmatic sensors
 * can use any collision-free value (for example a symbol) instead of
 * reserving a sentinel number.
 */
export type PointerId = number | string | symbol;

export interface DragOperation<Data, Plat extends AnyPlatform> {
  readonly pointerId: PointerId;
  readonly sourceId: string;
  readonly [OP_DND]: Dnd<Data, Plat>;
  readonly [OP_STATE]: OperationState;
}

// ── Registry ──

/**
 * Registry changes. Only one node is expected to be live per entity id.
 * Binding a descriptor for an existing id on another node replaces the
 * previous registration and emits `added: true` for the new entity
 * without an `added: false` for the replaced one; track entries by id,
 * not entity identity.
 */
export type RegistryEvent<Data, Plat extends AnyPlatform> =
  | { type: 'draggable'; entity: Draggable<Data, Data, Plat>; added: boolean }
  | { type: 'droppable'; entity: Droppable<Data, Data, Plat>; added: boolean }
  /** A draggable's handle set changed (a `dragHandle` attached/detached). */
  | { type: 'handles'; entity: Draggable<Data, Data, Plat> };

export type RegistryListener<Data, Plat extends AnyPlatform> = (
  event: RegistryEvent<Data, Plat>
) => void;

// ── Actions ──

export interface StartOperationInit {
  pointerId: PointerId;
  sourceId: string;
  point: Point;
  shape: Shape;
}

export interface StopOperationOptions {
  canceled?: boolean;
  /**
   * The native event that caused the stop (e.g. `pointerup`, Escape), forwarded
   * to `drop`/`cancel`/`finish` monitor payloads when present.
   */
  event?: NativeEvent;
}

export interface TargetResolver<Data, Plat extends AnyPlatform> {
  (
    dnd: Dnd<Data, Plat>,
    op: DragOperation<Data, Plat>
  ): Droppable<Data, Data, Plat> | undefined;
}

// ── Events ──

export interface DndEventMap<Data, Plat extends AnyPlatform> {
  beforeStart: { op: DragOperation<Data, Plat>; preventDefault(): void };
  start: { op: DragOperation<Data, Plat> };
  move: { op: DragOperation<Data, Plat>; event?: NativeEvent };
  over: { op: DragOperation<Data, Plat>; targetId: string | undefined };
  beforeDrop: { op: DragOperation<Data, Plat>; preventDefault(): void };
  drop: {
    op: DragOperation<Data, Plat>;
    data: Data;
    event?: NativeEvent;
  };
  cancel: { op: DragOperation<Data, Plat>; event?: NativeEvent };
  finish: {
    op: DragOperation<Data, Plat>;
    reason: StopReason;
    event?: NativeEvent;
  };
}

export type DndEventType = keyof DndEventMap<unknown, AnyPlatform>;

export type DndEvent<Data, Plat extends AnyPlatform> = {
  [K in keyof DndEventMap<Data, Plat>]: { type: K } & DndEventMap<
    Data,
    Plat
  >[K];
}[DndEventType];

export type DndEventHandler<
  K extends DndEventType,
  Data,
  Plat extends AnyPlatform,
> = (event: { type: K } & DndEventMap<Data, Plat>[K]) => void;

// ── Plugins ──

/**
 * A plugin: called once by `createDnd`, returns its cleanup.
 *
 * Contract: the factory must not throw after acquiring resources unless it
 * cleans them up itself first (setup failure is fatal — earlier plugins are
 * not rolled back), and the returned cleanup must be idempotent and must
 * not throw. Disposal first stops active operations (while the context is
 * still alive, so `finish` handlers can use it during teardown), then marks
 * the context disposed and runs cleanups in plugin order without isolating
 * failures: a throwing hook or cleanup propagates out of `Symbol.dispose`
 * and remaining stop/cleanup work may not run. Plugins own their errors.
 *
 * The same applies to every callback the library invokes synchronously —
 * `subscribe` handlers and entity hooks (`onStart`, `onMove`, `onEnter`,
 * `onDrop`, …) must not throw. The library never catches consumer errors:
 * a throw propagates to the caller of `startDrag`/`moveDrag`/`stopDrag`
 * (for `startDrag`, the operation is already registered at that point, so
 * recover with `stopDrag` or disposal). Error handling for consumer code
 * is the consumer's contract, not embedded compensation in the library.
 */
/**
 * A plugin. `Plat` is the platform capability this plugin requires —
 * plugins carry their platform dependencies in their type, so the
 * plugins array collectively forms the end platform type the user
 * provides to `createDnd` (e.g. autoscroll requires an
 * `AutoscrollPlatform<Plat>`). The element type needs no separate
 * parameter: it is derived from the platform
 * (`PlatformElement<Plat>`).
 *
 * A plugin factory may instead return a *generic* plugin —
 * `<Data, Plat extends AnyPlatform>(dnd: Dnd<Data, Req<Plat>>) =>
 * Unsubscribe`, where `Req<Plat>` is the factory's platform
 * requirement for a platform of type `Plat` (the built-in
 * sensors/autoscroll/ghost do; see e.g. `PointerSensorPlugin`). A
 * generic plugin instantiates at the `createDnd` plugins position,
 * so the instance can be created and stored before any context (or
 * platform) exists, instead of the factory needing the context's
 * types up front.
 */
export type DndPlugin<Data, Plat extends AnyPlatform> = (
  dnd: Dnd<Data, Plat>
) => Unsubscribe;

// ── Context ──

/**
 * Internal context state, reached through getter/action functions only.
 * Maps are typed read-only from the outside (the runtime `SvelteMap`s are
 * mutated only by this package), while mutations go through methods.
 */
export interface DndInternals<Data, Plat extends AnyPlatform> {
  readonly draggables: ReadonlyMap<string, Draggable<Data, Data, Plat>>;
  readonly droppables: ReadonlyMap<string, Droppable<Data, Data, Plat>>;
  /** Currently attached element per registered draggable id. */
  readonly draggableElements: ReadonlyMap<string, PlatformElement<Plat>>;
  /** Currently attached element per registered droppable id. */
  readonly droppableElements: ReadonlyMap<string, PlatformElement<Plat>>;
  /** Attached handle elements per draggable id (shared across replacements). */
  readonly draggableHandles: ReadonlyMap<
    string,
    ReadonlySet<PlatformElement<Plat>>
  >;
  readonly operations: ReadonlyMap<PointerId, DragOperation<Data, Plat>>;
  /**
   * Per-source active-operation counts backing `isDragged` (keyed reads,
   * so templates subscribe to one key, not the whole operations map).
   */
  readonly draggedCounts: ReadonlyMap<string, number>;
  /** Per-droppable targeting counts backing `isOver` (refcounted: several
   * operations may target the same droppable). */
  readonly targetCounts: ReadonlyMap<string, number>;
  readonly cleanups: Unsubscribe[];
  readonly modifiers: readonly DragModifier[];
  disposed: boolean;
  addDraggable(
    entity: Draggable<Data, Data, Plat>,
    element: PlatformElement<Plat>
  ): void;
  removeDraggable(
    entity: Draggable<Data, Data, Plat>,
    element: PlatformElement<Plat>
  ): void;
  addDroppable(
    entity: Droppable<Data, Data, Plat>,
    element: PlatformElement<Plat>
  ): void;
  removeDroppable(
    entity: Droppable<Data, Data, Plat>,
    element: PlatformElement<Plat>
  ): void;
  addHandle(id: string, element: PlatformElement<Plat>): void;
  /** Removes one handle attachment; returns whether it was still attached. */
  removeHandle(id: string, element: PlatformElement<Plat>): boolean;
  /** Notifies registry listeners that a draggable's handles changed. */
  notifyHandlesChanged(entity: Draggable<Data, Data, Plat>): void;
  subscribeRegistry(listener: RegistryListener<Data, Plat>): Unsubscribe;
  /** Registers a started operation under its pointer id. */
  addOperation(op: DragOperation<Data, Plat>): void;
  /** Removes `pointerId` from the operations map only while it still maps to `op`. */
  removeOperation(pointerId: PointerId, op: DragOperation<Data, Plat>): void;
  /** Adjusts the active-source count backing `isDragged`. */
  adjustDraggedCount(id: string, delta: number): void;
  /** Adjusts the active-target count backing `isOver`. */
  adjustTargetCount(id: string, delta: number): void;
  /** Whether any handler is registered for `type`. */
  has(type: DndEventType): boolean;
  emit<K extends DndEventType>(
    event: { type: K } & DndEventMap<Data, Plat>[K]
  ): void;
  on<K extends DndEventType>(
    type: K,
    handler: DndEventHandler<K, Data, Plat>
  ): Unsubscribe;
  resolveTargetOption(
    dnd: Dnd<Data, Plat>,
    op: DragOperation<Data, Plat>
  ): Droppable<Data, Data, Plat> | undefined;
}

export interface Dnd<Data, Plat extends AnyPlatform> {
  /** The platform supplied at `createDnd` (injected config, not state). */
  readonly [PLATFORM]: Plat;
  readonly [INTERNALS]: DndInternals<Data, Plat>;
  [Symbol.dispose]: () => void;
}

/** Plain-data snapshot of a context, for logging/tests (`inspectDnd`). */
export interface DndSnapshot {
  disposed: boolean;
  status: DragStatus;
  operations: {
    pointerId: PointerId;
    sourceId: string;
    targetId: string | undefined;
    current: Point;
    initial: Point;
  }[];
  draggables: string[];
  droppables: string[];
}
