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
 * A polite live-region announcer: the platform owns the region element;
 * callers announce through it and dispose it with `Symbol.dispose`.
 */
export interface Announcer {
  announce(message: string): void;
  [Symbol.dispose](): void;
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

// ── Platform primitives ──
//
// Atomic platform operations and normalized event types. Plugins select the
// operations they require from `PlatformCapabilities`; core defines no
// plugin-specific requirement groups.

export type LayoutRectOf<El> = (element: El) => Rect;
export type ElementFromPoint<El> = (point: Point) => El | null;
export type ElementsFromPoint<El> = (point: Point) => El[];
export type ScrollableAncestorsOf<El> = (element: El) => El[];
/** Scrolls by `(dx, dy)`; returns whether the scroll position changed. */
export type ScrollBy<El> = (element: El, dx: number, dy: number) => boolean;
/** Current scroll offset of an element. */
export type ScrollOffsetOf<El> = (element: El) => Point;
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
export type FocusElement<El> = (element: El) => void;

export type CloneElement<El> = (element: El) => El;
export type DescendantsWithAttribute<El> = (element: El, name: string) => El[];
export type AddClasses<El> = (element: El, classes: readonly string[]) => void;
export type SetStyles<El> = (
  element: El,
  /** Inline declarations keyed by CSS property name (`'pointer-events'`, `'--accent'`). */
  styles: Readonly<Record<string, string>>
) => void;
export type CreateAnnouncer = () => Announcer;

export type AppendChild<El> = (parent: El, child: El) => void;
/** Returns the platform root element; throws if no root is available. */
export type RootElement<El> = () => El;
export type RemoveElement<El> = (element: El) => void;

/**
 * The canonical complete platform contract: every optional operation a
 * platform adapter can provide, with agreed names and signatures. Plugins
 * select only the keys they require with `Pick<PlatformCapabilities<El>, …>`,
 * so requirements stay local to each plugin while platform adapters implement
 * one shared vocabulary.
 */
export interface PlatformCapabilities<El> {
  layoutRectOf: LayoutRectOf<El>;
  elementFromPoint: ElementFromPoint<El>;
  elementsFromPoint: ElementsFromPoint<El>;
  scrollableAncestorsOf: ScrollableAncestorsOf<El>;
  scrollBy: ScrollBy<El>;
  scrollOffsetOf: ScrollOffsetOf<El>;
  viewportRect: ViewportRect;
  scrollingElement: ScrollingElement<El>;
  onPointerDown: OnPointerDown<El>;
  onPointerMove: OnPointerMove<El>;
  onPointerUp: OnPointerUp<El>;
  onPointerCancel: OnPointerCancel<El>;
  onContextMenu: OnContextMenu;
  onClick: OnClick;
  onScroll: OnScroll;
  onTouchMove: OnTouchMove;
  onWheel: OnWheel<El>;
  onKeyDown: OnKeyDown<El>;
  onKeyUp: OnKeyUp<El>;
  closest: Closest<El>;
  contains: Contains<El>;
  capturePointer: CapturePointer<El>;
  releasePointerCapture: ReleasePointerCapture<El>;
  userSelectOf: UserSelectOf<El>;
  setUserSelect: SetUserSelect<El>;
  attributeOf: AttributeOf<El>;
  setAttribute: SetAttribute<El>;
  removeAttribute: RemoveAttribute<El>;
  textContentOf: TextContentOf<El>;
  focusElement: FocusElement<El>;
  cloneElement: CloneElement<El>;
  descendantsWithAttribute: DescendantsWithAttribute<El>;
  addClasses: AddClasses<El>;
  setStyles: SetStyles<El>;
  appendChild: AppendChild<El>;
  rootElement: RootElement<El>;
  removeElement: RemoveElement<El>;
  createAnnouncer: CreateAnnouncer;
}
