import type { Point, Rect } from '../helpers/collision.ts';
import type { Dnd, Unsubscribe } from './dnd.ts';
import type { Droppable } from './entities.ts';
import type { DragOperation } from './operations.svelte.ts';

// ── Platform ──

/** Measures an element's rect (DOM adapter: `rectOf` in `platforms/dom`). */
export type RectOf<El> = (element: El) => Rect;

/**
 * Whether an element is attached to the tree the platform measures in, so
 * `rectOf` on it is meaningful. Targeting eligibility requires it: a
 * detached element (e.g. a disconnected DOM node) measures as a zero rect.
 * Platforms with no detached state return `true` unconditionally.
 */
export type IsAttached<El> = (element: El) => boolean;

/**
 * Opaque native event forwarded from a sensor through `moveDrag`/`stopDrag`
 * to subscribers/hooks as `event`. The DOM platform forwards the original
 * `PointerEvent`/`KeyboardEvent`/`MouseEvent`; the library never inspects it.
 */
export type NativeEvent = unknown;

/**
 * Normalized pointer gesture handed to platform `onPointer*` subscribers:
 * the portable subset sensors need plus the opaque {@linkcode NativeEvent}.
 */
export interface PointerGesture<El> {
  pointerId: number;
  /** Mouse button that caused the gesture (`0` = primary). */
  button: number;
  isPrimary: boolean;
  /** Pointer type reported by the platform (`'mouse'`, `'touch'`, `'pen'`, …). */
  pointerType: string;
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
export interface KeyGesture<El> {
  key: string;
  shiftKey: boolean;
  repeat: boolean;
  /** Platform element the event targeted, if any. */
  target: El | null;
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

/** Normalized wheel gesture handed to platform `onWheel` subscribers. */
export interface WheelGesture<El> {
  /** Pointer position in viewport coordinates. */
  point: Point;
  deltaX: number;
  deltaY: number;
  /** Wheel delta unit: `0` pixels, `1` lines, `2` pages. */
  deltaMode: number;
  /** Whether the Ctrl key was held (pinch zoom); leave those to the browser. */
  ctrlKey: boolean;
  /** Platform element the event targeted, if any. */
  target: El | null;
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
 * platform owns the region element; callers announce and dispose it.
 */
export interface Announcer {
  announce(message: string): void;
  dispose(): void;
}

/**
 * The element type a platform measures, derived from `rectOf`'s parameter
 * (so `El` never needs to be passed explicitly; `HTMLElement` for DOM).
 */
export type PlatformElement<Plat> = Plat extends {
  rectOf: (element: infer El) => unknown;
}
  ? El
  : unknown;

/**
 * A generic targeting strategy: `resolveTarget` from the core barrel,
 * specialized to a platform type (with payload and platform types inferred
 * at use). The element type comes from `PlatformElement<Plat>`.
 */
export type GenericResolveTarget<Plat extends AnyPlatform> = <Data>(
  dnd: Dnd<Data, Plat>,
  op: DragOperation<Data, Plat>
) => Droppable<Data, Data, Plat> | undefined;

/**
 * A platform for some unspecified element type. Used as the constraint on
 * `Plat` parameters where the element type is derived from the concrete
 * platform (`PlatformElement<Plat>`) rather than spelled out; concrete
 * platforms are still checked structurally.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any -- "some element type" placeholder, see above
export type AnyPlatform = Platform<any>;

export interface Platform<El> {
  rectOf: RectOf<El>;
  /** See {@linkcode IsAttached}. Required, like `rectOf`. */
  isAttached: IsAttached<El>;
  /**
   * The platform's targeting strategy (generic `resolveTarget` specialized
   * to this platform type), measured with this platform's `rectOf` so it
   * agrees with `collisions()`/`accepts()`. Wrap or replace it to customize
   * targeting. The `this` type preserves the concrete platform type through
   * a generic `Plat extends AnyPlatform`.
   */
  resolveTarget: GenericResolveTarget<this>;
}

// ── Platform capability groups ──
//
// Non-core capabilities as named function types grouped into interfaces.
// Plugins extend the groups they need (with `Platform`) into their
// platform subtype, so shared keys always agree in name and signature.

export type LayoutRectOf<El> = (element: El) => Rect;
export type ElementFromPoint<El> = (point: Point) => El | null;
export type ElementsFromPoint<El> = (point: Point) => El[];
export type ScrollableAncestorsOf<El> = (element: El) => El[];
/** Scrolls by `(dx, dy)`; returns whether the scroll position changed. */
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
/** Global capture-phase scroll subscription. */
export type OnScroll = (
  handler: (gesture: ActivationGesture) => void
) => Unsubscribe;
/** Global non-passive touchmove subscription (cancelable). */
export type OnTouchMove = (
  handler: (gesture: ActivationGesture) => void
) => Unsubscribe;
/** Global non-passive wheel subscription. */
export type OnWheel<El> = (
  handler: (gesture: WheelGesture<El>) => void
) => Unsubscribe;

type KeyGestureHandler<El> = (gesture: KeyGesture<El>) => void;

/** Options for key subscriptions: bind to an element, or omit for `window`. */
export interface KeySubscriptionOptions<El> extends ListenOptions {
  element?: El;
}

/**
 * Key subscription: pass `element` to bind on an element, or omit it for
 * a global (`window`) subscription.
 */
export type OnKeyDown<El> = (
  handler: KeyGestureHandler<El>,
  options?: KeySubscriptionOptions<El>
) => Unsubscribe;
export type OnKeyUp<El> = (
  handler: KeyGestureHandler<El>,
  options?: KeySubscriptionOptions<El>
) => Unsubscribe;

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

/** Global context-menu subscription (pointer sensor cancellation). */
export interface ContextMenuCapabilities {
  onContextMenu: OnContextMenu;
}

/** Global click subscription (pointer sensor click suppression). */
export interface ClickCapabilities {
  onClick: OnClick;
}

/** Global scroll subscription (drag-scroll retargeting). */
export interface ScrollEventCapabilities {
  onScroll: OnScroll;
}

/** Global non-passive touchmove subscription (touch pointer strategy). */
export interface TouchMoveCapabilities {
  onTouchMove: OnTouchMove;
}

/** Global wheel subscription (drag-scroll wheel forwarding). */
export interface WheelEventCapabilities<El> {
  onWheel: OnWheel<El>;
}

/** Wheel hit-testing and scrolling primitives (drag-scroll wheel forwarding). */
export interface WheelScrollCapabilities<El> {
  elementsFromPoint: ElementsFromPoint<El>;
  scrollableAncestorsOf: ScrollableAncestorsOf<El>;
  scrollBy: ScrollBy<El>;
}

/** Selector matching helper for interactive-filtering predicates. */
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

/** User-select style accessors (selection lock strategy). */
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
