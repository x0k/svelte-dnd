import type { Point, Rect, Shape } from '../helpers/collision.js';

/** Unsubscribe callback returned by event subscriptions and cleanups. */
export type Unsubscribe = () => void;

// ── Platform ──

/** Measures an element's rect (DOM adapter: `rectOf` in `platforms/dom/core`). */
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
 * (so `El` never needs to be passed explicitly).
 */
export type PlatformElement<Plat> = Plat extends {
  rectOf: (element: infer El) => unknown;
}
  ? El
  : unknown;

/**
 * A platform for some unspecified element type. Used as the constraint on
 * `Plat` parameters where the element type is derived from the concrete
 * platform (`PlatformElement<Plat>`) rather than spelled out; concrete
 * platforms are still checked structurally.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any -- "some element type" placeholder, see above
export type AnyPlatform = Platform<any>;

/**
 * The core platform port: what core itself calls. Targeting is a context
 * option (`createDnd({ resolveTarget })`), not a platform member. Optional
 * operations (subscriptions, geometry helpers, attributes, …) are declared
 * in `PlatformCapabilities` and required by plugins individually.
 */
export interface Platform<El> {
  /** Measure an element for collision detection, activation shapes, and plugin geometry. */
  rectOf: RectOf<El>;
  /** Say whether the element is still in the measured tree. Detached elements are not eligible targets. For environments without detached state, return `true`. */
  isAttached: IsAttached<El>;
}

// ── Platform primitives ──
//
// Atomic platform operations and normalized event types. Plugins select the
// operations they require from `PlatformCapabilities`, the shared vocabulary
// of optional operations; core runtime never calls these.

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

/** Resize or tree-mutation notification from a layout observer. */
export interface LayoutChangeGesture {
  kind: 'resize' | 'mutation';
  /** Underlying notification (e.g. a resize entry, record list, or event). */
  nativeEvent: NativeEvent;
}

/** Global layout-change subscription (resize or tree mutation). */
export type OnLayoutChange = (
  handler: (gesture: LayoutChangeGesture) => void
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

export type Contains<El> = (ancestor: El, element: El) => boolean;
/**
 * Whether `target` is inside an interactive descendant of `boundary`.
 * The boundary itself is never reported as nested.
 */
export type IsInteractive<El> = (target: El, boundary: El) => boolean;
export type CapturePointer<El> = (element: El, pointerId: number) => void;
export type ReleasePointerCapture<El> = (
  element: El,
  pointerId: number
) => void;
/**
 * Locks text/element selection on `element`; returns a function that
 * releases the lock. Platforms restore whatever selection state they changed,
 * leaving consumer changes made while locked untouched.
 */
export type LockSelection<El> = (element: El) => Unsubscribe;

export type AttributeOf<El> = (element: El, name: string) => string | null;
export type SetAttribute<El> = (
  element: El,
  name: string,
  value: string
) => void;
export type RemoveAttribute<El> = (element: El, name: string) => void;
export type TextContentOf<El> = (element: El) => string | null;
export type FocusElement<El> = (element: El) => void;
/**
 * Explicit accessibility label of an element (the DOM adapter reads
 * `aria-label`), or `null` when none is set.
 */
export type LabelOf<El> = (element: El) => string | null;
/**
 * Current tab/focus order of an element as an integer, or `null` when not
 * explicitly set or invalid (the DOM adapter parses `tabindex`).
 */
export type TabIndexOf<El> = (element: El) => number | null;
/** Sets the tab/focus order; `null` removes it (the DOM adapter writes `tabindex`). */
export type SetTabIndex<El> = (element: El, value: number | null) => void;

/** Schedules a callback for the next animation frame; returns a cancel function. */
export type RequestFrame = (callback: (time: number) => void) => Unsubscribe;
/** Monotonic clock in milliseconds. */
export type Now = () => number;
/** Schedules a callback after `delay` ms; returns a cancel function. */
export type ScheduleTimeout = (
  callback: () => void,
  delay: number
) => Unsubscribe;

/**
 * Clone preparation capability: configures a clone after it is appended to
 * the platform root and returns its initial origin for pointer translations.
 * Platform-specific helpers implement this contract, so the ghost plugin
 * stays independent of host APIs.
 */
export type GhostClonePreparer<El> = (clone: El, shape: Shape) => Rect;

export type CloneElement<El> = (element: El) => El;
/**
 * Moves an element visually from its measured layout position by `(x, y)`
 * pixels without changing its layout box or size. The DOM adapter uses the
 * CSS `translate` property so consumer transforms such as `rotate` compose
 * around `transform-origin` without rotating the translation; custom
 * platforms can update their own layout offset.
 */
export type TranslateElement<El> = (element: El, x: number, y: number) => void;
/**
 * Creates a polite live-region announcer. The DOM implementation lives in
 * `@x0k/svelte-dnd/platforms/dom/announcer`; custom platforms can supply their
 * own for `keyboardAnnouncements()`.
 */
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
  onLayoutChange: OnLayoutChange;
  onTouchMove: OnTouchMove;
  onWheel: OnWheel<El>;
  onKeyDown: OnKeyDown<El>;
  onKeyUp: OnKeyUp<El>;
  contains: Contains<El>;
  isInteractive: IsInteractive<El>;
  capturePointer: CapturePointer<El>;
  releasePointerCapture: ReleasePointerCapture<El>;
  lockSelection: LockSelection<El>;
  attributeOf: AttributeOf<El>;
  setAttribute: SetAttribute<El>;
  removeAttribute: RemoveAttribute<El>;
  textContentOf: TextContentOf<El>;
  focusElement: FocusElement<El>;
  labelOf: LabelOf<El>;
  tabIndexOf: TabIndexOf<El>;
  setTabIndex: SetTabIndex<El>;
  requestFrame: RequestFrame;
  now: Now;
  scheduleTimeout: ScheduleTimeout;
  cloneElement: CloneElement<El>;
  prepareGhostClone: GhostClonePreparer<El>;
  translateElement: TranslateElement<El>;
  appendChild: AppendChild<El>;
  rootElement: RootElement<El>;
  removeElement: RemoveElement<El>;
  createAnnouncer: CreateAnnouncer;
}
