import type { Point, Rect } from '../helpers/collision.ts';
import type { Dnd, Unsubscribe } from './dnd.ts';
import type { Droppable } from './entities.ts';
import type { DragOperation } from './operations.svelte.ts';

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
 * `resolveTarget` from the core barrel (`@x0k/svelte-dnd`), specialized to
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
