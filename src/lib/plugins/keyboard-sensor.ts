import {
  draggables,
  droppables,
  elementOf,
  isDisabled,
  moveDrag,
  operations,
  platformOf,
  sourceOf,
  startDrag,
  stopDrag,
  subscribe,
  targetIdOf,
  targetOf,
  withDraggableBindings,
  type AnyPlatform,
  type CreateAnnouncer,
  type Dnd,
  type Draggable,
  type Droppable,
  type KeyGesture,
  type PlatformCapabilities,
  type PlatformElement,
  type PointerId,
  type StopReason,
  type Unsubscribe,
} from '../core/index.ts';
import type { Point } from '../helpers/collision.ts';
import type { Identified } from '../helpers/list.ts';

/**
 * Position of a dragged item inside a structured navigation target (e.g. a
 * sortable list). `position` is 1-based and `count` is the total number of
 * items in the destination after the move.
 */
export interface KeyboardPosition {
  position: number;
  count: number;
  /** Droppable id representing the destination list/zone, if any. */
  targetId?: string;
  /** Fallback label for the destination when no element label is found. */
  targetLabel?: string;
}

/** Operation view passed to a keyboard navigation adapter at pickup. */
export interface KeyboardNavigationOperation {
  readonly pointerId: PointerId;
  readonly sourceId: string;
  /** Initial pointer point: the center of the source element at pickup. */
  readonly point: Point;
  /** Move the operation's pointer to a new point. */
  moveTo(point: Point): void;
}

/** Handle for one active drag owned by a keyboard navigation adapter. */
export interface KeyboardNavigationHandle {
  /**
   * Handle a key press during an active drag. Return `true` when the key
   * was recognized and consumed (the sensor prevents default and stops
   * propagation). The sensor calls this for every non-Escape/drop key.
   */
  onKeyDown(gesture: KeyGesture<unknown>): boolean;
  /** Current position, for position-aware announcements. */
  describe?(): KeyboardPosition | undefined;
  /** Called once when the drag finishes. */
  onFinish?(reason: StopReason): void;
}

/**
 * Ordered siblings sharing a roving tabindex stop (e.g. one sortable list):
 * one item has `tabindex="0"`, the rest `-1`, reached with arrows/Home/End
 * while no drag is active.
 */
export interface KeyboardRovingGroup {
  /** Stable identity of the group within the navigation adapter (e.g. list id). */
  readonly key: string;
  /** Ordered draggable ids currently in the group. */
  readonly ids: readonly string[];
}

/**
 * Keyboard navigation adapter for draggables: resolves pickup eligibility,
 * optional roving tabindex groups, and handles movement keys during an active
 * drag (e.g. `pointerNavigation()` or `createSortableKeyboard()`).
 */
export interface KeyboardNavigation {
  /** Whether keyboard dragging is currently disabled for this draggable. */
  isDisabled?(draggable: Identified<string>): boolean;
  /** Roving tabindex group for the draggable, when supported. */
  rovingGroup?(draggable: Identified<string>): KeyboardRovingGroup | undefined;
  start(op: KeyboardNavigationOperation): KeyboardNavigationHandle | undefined;
}

/**
 * Resolves keyboard navigation for draggables (e.g. `pointerNavigation()`
 * for virtual-pointer movement, or a `createSortableKeyboard()` instance shared
 * with the sortable and the sensor from user space).
 */
export interface KeyboardNavigationSource {
  navigationOf(draggable: Identified<string>): KeyboardNavigation | undefined;
}

/** Platform operations available to a roving focus strategy. */
export type RovingFocusPlatform<El> = Pick<
  PlatformCapabilities<El>,
  'attributeOf' | 'setAttribute' | 'removeAttribute' | 'focusElement'
>;

/** A draggable bound to a sensor using a roving focus strategy. */
export interface RovingFocusItemContext<El> {
  /** Identity of this attachment, so a replaced binding cannot unbind its successor. */
  readonly binding: symbol;
  readonly navigation: KeyboardNavigation;
  readonly draggable: Identified<string>;
  readonly element: El;
  readonly platform: RovingFocusPlatform<El>;
}

/** Idle key press offered to a roving focus strategy. */
export interface RovingFocusKeyDownContext<
  El,
> extends RovingFocusItemContext<El> {
  readonly gesture: KeyGesture<El>;
}

/** An item whose group tab stop should be remembered. */
export interface RovingFocusRememberContext {
  readonly id: string;
}

/**
 * Per-installation hooks returned by `RovingFocusStrategy.create(scope)`.
 * The sensor calls them only through the optional `roving` option, so
 * omitting it keeps roving tabindex code out of the bundle.
 */
export interface RovingFocusHooks {
  /**
   * Track a bound draggable. Return `true` when it belongs to a roving
   * group and the strategy owns its tabindex; return `false` to let the
   * sensor raise/restore tabindex on its own.
   */
  bind<El>(context: RovingFocusItemContext<El>): boolean;
  /** Stop tracking a binding and restore any tabindex it wrote. */
  unbind<El>(context: RovingFocusItemContext<El>): void;
  /** Handle an idle arrow/Home/End key press. Return `true` when consumed. */
  onKeyDown<El>(context: RovingFocusKeyDownContext<El>): boolean;
  /** Remember the active item of its group and refresh tab stops. */
  remember(context: RovingFocusRememberContext): void;
  /** Recompute tab stops, including after subscriber-driven list changes. */
  refresh(): void;
  /** Cancel deferred refreshes when the sensor installation is disposed. */
  [Symbol.dispose](): void;
}

/**
 * Optional roving tabindex strategy created by `rovingFocus()`. The sensor
 * calls `create(scope)` once per installation with its unique identity.
 */
export interface RovingFocusStrategy {
  create(scope: symbol): RovingFocusHooks;
}

/** Which key(s) pick up and drop a keyboard drag. */
export type KeyboardTrigger = 'space' | 'enter' | 'space_or_enter';

export interface KeyboardPickUpContext {
  itemLabel: string;
  trigger: KeyboardTrigger;
}

export interface KeyboardOverTargetContext {
  itemLabel: string;
  targetLabel: string;
}

export interface KeyboardNoTargetContext {
  itemLabel: string;
}

export interface KeyboardMoveContext {
  itemLabel: string;
  /** 1-based position of the dragged item in its destination list. */
  position: number;
  /** Total items in the destination list after the move. */
  count: number;
  /** Destination list/zone label, when known. */
  listLabel?: string;
}

export interface KeyboardFinishContext {
  itemLabel: string;
  /** Label of the resolved target droppable, when there is one. */
  targetLabel?: string;
  /** 1-based position at drop (structured navigation only). */
  position?: number;
  /** Total destination items at drop (structured navigation only). */
  count?: number;
  /** Destination list/zone label, when known. */
  listLabel?: string;
}

export interface KeyboardDisabledContext {
  itemLabel: string;
}

/**
 * Per-installation keyboard announcement hooks: message generation and
 * speaking through a strategy-owned announcer. Omitting `announce` from
 * `keyboardSensor` keeps announcements and live-region code out of the bundle.
 */
export interface KeyboardAnnouncements {
  pickUp(context: KeyboardPickUpContext): string;
  overTarget(context: KeyboardOverTargetContext): string;
  noTarget(context: KeyboardNoTargetContext): string;
  movedToPosition(context: KeyboardMoveContext): string;
  dropped(context: KeyboardFinishContext): string;
  cancelled(context: KeyboardFinishContext): string;
  disabled(context: KeyboardDisabledContext): string;
  /** Speak an announcement through the strategy's own announcer. */
  announce(message: string): void;
  /** Release resources owned by the strategy (e.g. a live region). */
  [Symbol.dispose](): void;
}

/**
 * Announcement strategy passed as `keyboardSensor({ announce })`, e.g.
 * `keyboardAnnouncements({ createAnnouncer })`. The sensor calls `create()`
 * once per installation so each installation owns its announcer.
 */
export interface KeyboardAnnouncementStrategy {
  create(): KeyboardAnnouncements;
}

/** A translatable keyboard announcement: a static string or a formatter. */
export type KeyboardMessage<Context> = string | ((context: Context) => string);

export interface KeyboardMessages {
  pickUp: KeyboardMessage<KeyboardPickUpContext>;
  overTarget: KeyboardMessage<KeyboardOverTargetContext>;
  noTarget: KeyboardMessage<KeyboardNoTargetContext>;
  movedToPosition: KeyboardMessage<KeyboardMoveContext>;
  dropped: KeyboardMessage<KeyboardFinishContext>;
  cancelled: KeyboardMessage<KeyboardFinishContext>;
  disabled: KeyboardMessage<KeyboardDisabledContext>;
}

export interface KeyboardAnnouncementsOptions {
  /**
   * Creates the announcer that speaks messages (for example `createAnnouncer`
   * from `@x0k/svelte-dnd/platforms/dom`). The strategy owns and disposes it.
   */
  createAnnouncer: CreateAnnouncer;
  /** Override any announcement text or formatter. */
  messages?: Partial<KeyboardMessages>;
}

const DEFAULT_MESSAGES: KeyboardMessages = {
  pickUp: ({ itemLabel, trigger }) =>
    `Picked up ${itemLabel}. Use arrow keys to move, ${triggerPhrase(trigger)} to drop, Escape to cancel.`,
  overTarget: ({ targetLabel }) => `Over ${targetLabel}`,
  noTarget: 'No target',
  movedToPosition: ({ itemLabel, position, count, listLabel }) =>
    `Moved ${itemLabel} to position ${position} of ${count}${listLabel ? ` in ${listLabel}` : ''}`,
  dropped: ({ itemLabel, targetLabel, position, count, listLabel }) => {
    if (position !== undefined) {
      return `Dropped ${itemLabel} at position ${position} of ${count}${listLabel ? ` in ${listLabel}` : ''}`;
    }
    return targetLabel
      ? `Dropped ${itemLabel} on ${targetLabel}`
      : `Dropped ${itemLabel}`;
  },
  cancelled: ({ itemLabel, targetLabel }) =>
    targetLabel
      ? `Cancelled ${itemLabel} over ${targetLabel}`
      : `Cancelled ${itemLabel}`,
  disabled: ({ itemLabel }) => `${itemLabel} is disabled`,
};

function triggerPhrase(trigger: KeyboardTrigger): string {
  switch (trigger) {
    case 'space':
      return 'Space';
    case 'enter':
      return 'Enter';
    default:
      return 'Space or Enter';
  }
}

type ContextOf<Key extends keyof KeyboardMessages> =
  KeyboardMessages[Key] extends KeyboardMessage<infer Context>
    ? Context
    : never;

function renderMessage<Key extends keyof KeyboardMessages>(
  messages: KeyboardMessages,
  key: Key,
  context: ContextOf<Key>
): string {
  const message = messages[key] as KeyboardMessage<ContextOf<Key>>;
  return typeof message === 'string' ? message : message(context);
}

/**
 * Creates the built-in English keyboard announcement strategy with
 * translatable messages and a strategy-owned announcer created through
 * `createAnnouncer`. Pass it to `keyboardSensor({ announce })`.
 */
export function keyboardAnnouncements(
  options: KeyboardAnnouncementsOptions
): KeyboardAnnouncementStrategy {
  const messages: KeyboardMessages = {
    ...DEFAULT_MESSAGES,
    ...options.messages,
  };
  return {
    create() {
      const announcer = options.createAnnouncer();
      return {
        pickUp: (context) => renderMessage(messages, 'pickUp', context),
        overTarget: (context) => renderMessage(messages, 'overTarget', context),
        noTarget: (context) => renderMessage(messages, 'noTarget', context),
        movedToPosition: (context) =>
          renderMessage(messages, 'movedToPosition', context),
        dropped: (context) => renderMessage(messages, 'dropped', context),
        cancelled: (context) => renderMessage(messages, 'cancelled', context),
        disabled: (context) => renderMessage(messages, 'disabled', context),
        announce(message) {
          announcer.announce(message);
        },
        [Symbol.dispose]() {
          announcer[Symbol.dispose]();
        },
      };
    },
  };
}

export interface PointerNavigationOptions {
  /** Pixels per arrow press (×4 with Shift). @default 24 */
  step?: number;
}

/** Platform operations available to `interactiveElements()`. */
export type InteractiveElementsPlatform<El> = Pick<
  PlatformCapabilities<El>,
  'closest' | 'contains'
>;

/** Context passed when an interactive elements strategy is created. */
export interface InteractiveElementsContext<El> {
  readonly platform: InteractiveElementsPlatform<El>;
}

/** Options for `interactiveElements()`. */
export interface InteractiveElementsOptions {
  /**
   * Selectors marking nested interactive elements.
   * @default ['button', 'input', 'textarea', 'select', 'option', 'a[href]', 'label', '[contenteditable]:not([contenteditable="false"])']
   */
  selectors?: readonly string[];
}

/**
 * Optional interactive filtering strategy created by `interactiveElements()`.
 * The sensor calls `create({ platform })` once per installation so the
 * predicate can use the platform's selector and containment helpers without
 * the caller passing a platform object from user space.
 */
export interface InteractiveElementsStrategy {
  create<El>(
    context: InteractiveElementsContext<El>
  ): (target: El, el: El) => boolean;
}

/**
 * Builds an `isInteractive` strategy from the sensor's `closest`/`contains`
 * operations (`create({ platform })`). Usually omitted
 * selectors cover buttons, inputs, links, labels and editable regions;
 * pass `selectors: []` to disable filtering.
 */
export function interactiveElements(
  options: InteractiveElementsOptions = {}
): InteractiveElementsStrategy {
  const selector = (
    options.selectors ?? [
      'button',
      'input',
      'textarea',
      'select',
      'option',
      'a[href]',
      'label',
      '[contenteditable]:not([contenteditable="false"])',
    ]
  ).join(',');
  return {
    create<El>({ platform }: InteractiveElementsContext<El>) {
      if (!selector) {
        return () => false;
      }
      const closest = platform.closest;
      const contains = platform.contains;
      return (target: El, el: El) => {
        const match = closest(target, selector);
        if (match === null || match === el) {
          return false;
        }
        // Only descendants belong to a nested control: a draggable that is
        // itself interactive (or nested inside one) still handles its keys.
        return contains(el, match);
      };
    },
  };
}

export interface KeyboardSensorOptions {
  /**
   * Navigation source shared from user space: `pointerNavigation()` for
   * virtual-pointer movement, or a `createSortableKeyboard()` instance also passed
   * as the sortable's `keyboard` option.
   */
  navigation: KeyboardNavigationSource;
  /**
   * Optional roving tabindex strategy such as `rovingFocus()`; omit for
   * none (structured navigation groups are then not exposed as tab stops).
   */
  roving?: RovingFocusStrategy;
  /**
   * Announcement strategy (e.g. `keyboardAnnouncements({ createAnnouncer })`);
   * omit for none.
   */
  announce?: KeyboardAnnouncementStrategy;
  /**
   * Key(s) that pick up and drop a keyboard drag. @default 'space_or_enter'
   */
  trigger?: KeyboardTrigger;
  /**
   * Strategy (e.g. `interactiveElements()`) for interactive descendants
   * whose key presses must stay theirs (consulted at pickup and roving focus
   * navigation). Omit for no filtering.
   */
  isInteractive?: InteractiveElementsStrategy;
}

function isTriggerKey(key: string, trigger: KeyboardTrigger): boolean {
  if (key === ' ') {
    return trigger !== 'enter';
  }
  if (key === 'Enter') {
    return trigger !== 'space';
  }
  return false;
}

/**
 * The platform operations the keyboard sensor requires: key subscriptions,
 * attribute access and focus. `textContentOf` is required only when an
 * `announce` strategy is passed; `closest` and `contains` are required only
 * when an `isInteractive` strategy is passed. The announcer belongs to the
 * announcement strategy.
 */
export type KeyboardSensorPlatform<
  Plat extends AnyPlatform,
  O extends KeyboardSensorOptions,
> = Plat &
  Pick<
    PlatformCapabilities<PlatformElement<Plat>>,
    | 'onKeyDown'
    | 'onKeyUp'
    | 'attributeOf'
    | 'setAttribute'
    | 'removeAttribute'
    | 'focusElement'
    | ('announce' extends keyof O ? 'textContentOf' : never)
    | ('isInteractive' extends keyof O ? 'closest' | 'contains' : never)
  >;

/** Internal view of the operations present at runtime (strategy-gated ones are only accessed through the passed strategy). */
type KeyboardSensorRuntimePlatform<Plat extends AnyPlatform> = Plat &
  Pick<
    PlatformCapabilities<PlatformElement<Plat>>,
    | 'onKeyDown'
    | 'onKeyUp'
    | 'attributeOf'
    | 'setAttribute'
    | 'removeAttribute'
    | 'focusElement'
    | 'textContentOf'
    | 'closest'
    | 'contains'
  >;

/** Generic keyboard sensor plugin type (see `DndPlugin`). */
export type KeyboardSensorPlugin<O extends KeyboardSensorOptions> = <
  Data,
  Plat extends AnyPlatform,
>(
  dnd: Dnd<Data, KeyboardSensorPlatform<Plat, O>>
) => Unsubscribe;

const ARROWS = ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'];

/**
 * Virtual-pointer keyboard navigation: arrow keys move the drag point by
 * `step` pixels (×4 with Shift). Pass it to `keyboardSensor({ navigation })`
 * for plain draggables; omit it to keep virtual-pointer movement out of the
 * bundle.
 */
export function pointerNavigation(
  options: PointerNavigationOptions = {}
): KeyboardNavigationSource {
  const step = options.step ?? 24;
  const navigation: KeyboardNavigation = {
    start(op) {
      const point = { x: op.point.x, y: op.point.y };
      return {
        onKeyDown(gesture) {
          if (!ARROWS.includes(gesture.key)) {
            return false;
          }
          const delta = step * (gesture.shiftKey ? 4 : 1);
          if (gesture.key === 'ArrowLeft') point.x -= delta;
          else if (gesture.key === 'ArrowRight') point.x += delta;
          else if (gesture.key === 'ArrowUp') point.y -= delta;
          else point.y += delta;
          op.moveTo(point);
          return true;
        },
      };
    },
  };
  return {
    navigationOf: () => navigation,
  };
}

interface InternalRovingEntry {
  binding: symbol;
  navigation: KeyboardNavigation;
  draggable: Identified<string>;
  element: unknown;
  platform: RovingFocusPlatform<unknown>;
  previousTabIndex: string | null;
  hadTabIndex: boolean;
  /** The exact value last written to `tabindex`, for safe restoration. */
  writtenTabIndex: string | undefined;
}

interface InternalRovingState {
  entries: Map<string, InternalRovingEntry>;
  active: WeakMap<KeyboardNavigation, Map<string, string>>;
  pendingRemember: Set<string> | undefined;
  disposed: boolean;
}

function rememberRovingItem(state: InternalRovingState, id: string): void {
  const entry = state.entries.get(id);
  if (!entry) {
    return;
  }
  const group = entry.navigation.rovingGroup?.(entry.draggable);
  if (!group) {
    return;
  }
  let navigationGroups = state.active.get(entry.navigation);
  if (!navigationGroups) {
    navigationGroups = new Map();
    state.active.set(entry.navigation, navigationGroups);
  }
  navigationGroups.set(group.key, id);
  refreshRovingState(state);
}

function refreshRovingState(state: InternalRovingState): void {
  const groups = new Map<
    KeyboardNavigation,
    Map<string, { ids: readonly string[]; entries: InternalRovingEntry[] }>
  >();
  for (const entry of state.entries.values()) {
    const group = entry.navigation.rovingGroup?.(entry.draggable);
    if (!group) {
      continue;
    }
    let navigationGroups = groups.get(entry.navigation);
    if (!navigationGroups) {
      navigationGroups = new Map();
      groups.set(entry.navigation, navigationGroups);
    }
    let bucket = navigationGroups.get(group.key);
    if (!bucket) {
      bucket = { ids: group.ids, entries: [] };
      navigationGroups.set(group.key, bucket);
    } else {
      bucket.ids = group.ids;
    }
    bucket.entries.push(entry);
  }
  for (const [navigation, navigationGroups] of groups) {
    let activeGroups = state.active.get(navigation);
    if (!activeGroups) {
      activeGroups = new Map();
      state.active.set(navigation, activeGroups);
    }
    for (const [key, bucket] of navigationGroups) {
      const boundIds = new Set(
        bucket.entries.map((entry) => entry.draggable.id)
      );
      let active = activeGroups.get(key);
      if (active === undefined || !bucket.ids.includes(active)) {
        active =
          bucket.ids.find((id) => boundIds.has(id)) ??
          bucket.entries[0]?.draggable.id;
        if (active !== undefined) {
          activeGroups.set(key, active);
        }
      }
      // Keep a temporarily unbound active id remembered (it regains the
      // tab stop when rebound), but let another bound item hold the stop
      // meanwhile so the group stays tab-reachable.
      const tabStop =
        active !== undefined && boundIds.has(active)
          ? active
          : (bucket.ids.find((id) => boundIds.has(id)) ??
            bucket.entries[0]?.draggable.id);
      for (const entry of bucket.entries) {
        const want = entry.draggable.id === tabStop ? '0' : '-1';
        if (entry.platform.attributeOf(entry.element, 'tabindex') !== want) {
          entry.platform.setAttribute(entry.element, 'tabindex', want);
          entry.writtenTabIndex = want;
        }
      }
    }
  }
}

const ROVING_KEYS = [
  'ArrowDown',
  'ArrowRight',
  'ArrowUp',
  'ArrowLeft',
  'Home',
  'End',
];

/**
 * Roving tabindex strategy: each navigation-provided group gets one
 * `tabindex="0"` (the remembered active item, else the first bound item)
 * and the rest `-1`; idle arrows/Home/End move focus between items in the
 * group. Pass it to `keyboardSensor({ roving })` alongside structured
 * navigation such as `createSortableKeyboard()`; omitting it keeps roving tabindex
 * code out of the bundle.
 */
export function rovingFocus(): RovingFocusStrategy {
  function scheduleRefresh(state: InternalRovingState): void {
    queueMicrotask(() => {
      if (!state.disposed) {
        refreshRovingState(state);
      }
    });
  }

  return {
    create(): RovingFocusHooks {
      const state: InternalRovingState = {
        entries: new Map(),
        active: new WeakMap(),
        pendingRemember: undefined,
        disposed: false,
      };

      return {
        bind<El>(context: RovingFocusItemContext<El>): boolean {
          if (
            context.navigation.rovingGroup?.(context.draggable) === undefined
          ) {
            return false;
          }
          const platform =
            context.platform as unknown as RovingFocusPlatform<unknown>;
          const element = context.element as unknown;
          const previousTabIndex = platform.attributeOf(element, 'tabindex');
          const entry: InternalRovingEntry = {
            binding: context.binding,
            navigation: context.navigation,
            draggable: context.draggable,
            element,
            platform,
            previousTabIndex,
            hadTabIndex: previousTabIndex !== null,
            writtenTabIndex: undefined,
          };
          state.entries.set(context.draggable.id, entry);
          refreshRovingState(state);
          return true;
        },
        unbind<El>(context: RovingFocusItemContext<El>): void {
          const entry = state.entries.get(context.draggable.id);
          if (!entry || entry.binding !== context.binding) {
            return;
          }
          state.entries.delete(context.draggable.id);
          if (
            entry.writtenTabIndex !== undefined &&
            entry.platform.attributeOf(entry.element, 'tabindex') ===
              entry.writtenTabIndex
          ) {
            if (entry.hadTabIndex) {
              entry.platform.setAttribute(
                entry.element,
                'tabindex',
                entry.previousTabIndex as string
              );
            } else {
              entry.platform.removeAttribute(entry.element, 'tabindex');
            }
          }
          if (!state.disposed) {
            refreshRovingState(state);
          }
        },
        onKeyDown<El>(context: RovingFocusKeyDownContext<El>): boolean {
          if (state.disposed) {
            return false;
          }
          const entry = state.entries.get(context.draggable.id);
          if (!entry || entry.binding !== context.binding) {
            return false;
          }
          const group = entry.navigation.rovingGroup?.(entry.draggable);
          if (!group || !ROVING_KEYS.includes(context.gesture.key)) {
            return false;
          }
          const key = context.gesture.key;
          context.gesture.preventDefault();
          const index = group.ids.indexOf(entry.draggable.id);
          let nextId: string | undefined;
          if (key === 'ArrowDown' || key === 'ArrowRight') {
            nextId = group.ids[Math.min(index + 1, group.ids.length - 1)];
          } else if (key === 'ArrowUp' || key === 'ArrowLeft') {
            nextId = group.ids[Math.max(index - 1, 0)];
          } else if (key === 'Home') {
            nextId = group.ids[0];
          } else {
            nextId = group.ids[group.ids.length - 1];
          }
          if (nextId !== undefined) {
            const nextEntry = state.entries.get(nextId);
            if (nextEntry && nextEntry.navigation === entry.navigation) {
              let activeGroups = state.active.get(entry.navigation);
              if (!activeGroups) {
                activeGroups = new Map();
                state.active.set(entry.navigation, activeGroups);
              }
              activeGroups.set(group.key, nextEntry.draggable.id);
              refreshRovingState(state);
              nextEntry.platform.focusElement(nextEntry.element);
            }
          }
          return true;
        },
        remember(context: RovingFocusRememberContext): void {
          if (state.disposed) {
            return;
          }
          rememberRovingItem(state, context.id);
          // Other finish handlers (e.g. sortable's cancel restore) can move the
          // item to its original group after this callback runs; remember it
          // again once they have settled.
          let pending = state.pendingRemember;
          if (!pending) {
            pending = new Set();
            state.pendingRemember = pending;
          }
          if (!pending.has(context.id)) {
            pending.add(context.id);
            queueMicrotask(() => {
              pending.delete(context.id);
              if (!state.disposed) {
                rememberRovingItem(state, context.id);
              }
            });
          }
        },
        refresh(): void {
          if (state.disposed) {
            return;
          }
          refreshRovingState(state);
          scheduleRefresh(state);
        },
        [Symbol.dispose](): void {
          state.disposed = true;
        },
      };
    },
  };
}

/**
 * Keyboard sensor: press the trigger key (Space/Enter by default) on a
 * focused draggable to pick it up, move with arrow keys, press the trigger
 * to drop and Escape to cancel. Movement and position announcements are
 * delegated to the required `navigation` adapter: `pointerNavigation()`
 * moves a virtual pointer (±step, Shift = ×4), while `createSortableKeyboard()`
 * reorders by item index. Optional `roving` (`rovingFocus()`) supplies
 * roving tabindex groups; optional `announce` (e.g.
 * `keyboardAnnouncements({ createAnnouncer })`) speaks announcements through
 * the strategy-owned announcer; `isInteractive` (e.g.
 * `interactiveElements()`) keeps nested controls' keys theirs.
 *
 * During a drag, keys are captured globally so navigation/drop keep working
 * if focus moves; finish restores focus to the dragged element. The plugin
 * lives in an opt-in subpath, so keyboard code is tree-shaken unless
 * imported.
 */
export function keyboardSensor<const O extends KeyboardSensorOptions>(
  options: O &
    KeyboardSensorOptions &
    Record<Exclude<keyof O, keyof KeyboardSensorOptions>, never>
): KeyboardSensorPlugin<O> {
  const navigationSource = options.navigation;
  const rovingStrategy = options.roving;
  const announcementStrategy = options.announce;
  const trigger = options.trigger ?? 'space_or_enter';
  const interactive = options.isInteractive;

  return <Data, Plat extends AnyPlatform>(
    dnd: Dnd<Data, KeyboardSensorPlatform<Plat, O>>
  ): Unsubscribe => {
    const announcements = announcementStrategy?.create();
    const platform = platformOf(
      dnd
    ) as unknown as KeyboardSensorRuntimePlatform<Plat>;
    const isInteractive = interactive?.create({ platform });
    // Collision-free identity for this sensor installation: never collides
    // with numeric pointer ids or another keyboard sensor/context.
    const pointerId = Symbol('keyboard-sensor');
    const roving = rovingStrategy?.create(pointerId);
    let activeId: string | undefined;
    let activeHandle: KeyboardNavigationHandle | undefined;
    let activeOffs: Unsubscribe[] = [];
    let lastAnnouncement: string | undefined;
    let disposing = false;
    let focusRestoreId: string | undefined;
    let focusRestoreTimer: ReturnType<typeof setTimeout> | undefined;

    function focusSourceById(id: string): void {
      const source = draggables(dnd).get(id);
      const el = source && elementOf(source);
      if (el && platform.isAttached(el)) {
        platform.focusElement(el);
      }
    }

    function clearFocusRestore(): void {
      focusRestoreId = undefined;
      if (focusRestoreTimer !== undefined) {
        clearTimeout(focusRestoreTimer);
        focusRestoreTimer = undefined;
      }
    }

    function scheduleFocusRestore(id: string): void {
      if (disposing) {
        return;
      }
      clearFocusRestore();
      focusRestoreId = id;
      // Focus immediately when the source is still mounted, then verify
      // once after pending consumer DOM updates have flushed (a remount
      // during cancel may replace the focused element).
      focusSourceById(id);
      focusRestoreTimer = setTimeout(() => {
        focusRestoreTimer = undefined;
        if (disposing || focusRestoreId !== id) {
          return;
        }
        focusSourceById(id);
        focusRestoreId = undefined;
      }, 0);
    }

    function announce(message: string) {
      // Avoid re-announcing an unchanged live-region text (screen readers
      // ignore same-text updates, and repeated over events can be noisy).
      if (!announcements || message === lastAnnouncement) {
        return;
      }
      lastAnnouncement = message;
      announcements.announce(message);
    }

    function labelOf(
      id: string,
      entity:
        | Draggable<unknown, Data, Plat>
        | Droppable<unknown, Data, Plat>
        | undefined
    ): string {
      return elementLabelOf(id, entity) ?? id;
    }

    function elementLabelOf(
      id: string,
      entity:
        | Draggable<unknown, Data, Plat>
        | Droppable<unknown, Data, Plat>
        | undefined
    ): string | undefined {
      const el = entity ? elementOf(entity) : undefined;
      const label = el
        ? platform.attributeOf(el, 'aria-label')?.trim() ||
          platform.textContentOf(el)?.trim().slice(0, 60)
        : undefined;
      return label || undefined;
    }

    function positionListLabel(pos: KeyboardPosition): string | undefined {
      if (pos.targetId !== undefined) {
        const target = droppables(dnd).get(pos.targetId);
        const el = target ? elementOf(target) : undefined;
        // A list container's text content is its items' text, not a list
        // label, so only its explicit aria-label is used here.
        const label = el
          ? platform.attributeOf(el, 'aria-label')?.trim()
          : undefined;
        if (label) {
          return label;
        }
      }
      return pos.targetLabel;
    }

    function announcePosition(pos?: KeyboardPosition): void {
      if (!announcements || activeId === undefined) {
        return;
      }
      const current = pos ?? activeHandle?.describe?.();
      if (!current) {
        return;
      }
      const source = draggables(dnd).get(activeId);
      const context: KeyboardMoveContext = {
        itemLabel: labelOf(activeId, source),
        position: current.position,
        count: current.count,
      };
      const listLabel = positionListLabel(current);
      if (listLabel !== undefined) {
        context.listLabel = listLabel;
      }
      announce(announcements.movedToPosition(context));
    }

    function samePosition(
      a: KeyboardPosition | undefined,
      b: KeyboardPosition | undefined
    ): boolean {
      if (!a || !b) {
        return a === b;
      }
      return (
        a.position === b.position &&
        a.count === b.count &&
        a.targetId === b.targetId &&
        a.targetLabel === b.targetLabel
      );
    }

    function focusActiveSource(): void {
      if (activeId === undefined) {
        return;
      }
      const source = draggables(dnd).get(activeId);
      const el = source && elementOf(source);
      if (el && platform.isAttached(el)) {
        platform.focusElement(el);
      }
    }

    const offStart = subscribe(dnd, 'start', ({ op }) => {
      if (op.pointerId !== pointerId || !announcements) {
        return;
      }
      // A new drag speaks its pickup message even if it matches the last text.
      lastAnnouncement = undefined;
      announce(
        announcements.pickUp({
          itemLabel: labelOf(op.sourceId, sourceOf(op)),
          trigger,
        })
      );
    });
    const offOver = subscribe(dnd, 'over', ({ op, targetId }) => {
      if (op.pointerId !== pointerId || !announcements) {
        return;
      }
      if (activeHandle) {
        const pos = activeHandle.describe?.();
        if (pos) {
          announcePosition(pos);
          return;
        }
      }
      const itemLabel = labelOf(op.sourceId, sourceOf(op));
      if (targetId) {
        announce(
          announcements.overTarget({
            itemLabel,
            targetLabel: labelOf(targetId, targetOf(op)),
          })
        );
      } else {
        announce(announcements.noTarget({ itemLabel }));
      }
    });
    const offFinish = subscribe(dnd, 'finish', ({ op, reason }) => {
      // Other subscribers (e.g. sortable's cancel restore) may change list
      // membership after this handler runs; refresh now and after they settle.
      if (!disposing) {
        roving?.refresh();
      }
      if (op.pointerId !== pointerId) {
        return;
      }
      const wasActive = activeId === op.sourceId;
      const handle = activeHandle;
      const pos = announcements ? handle?.describe?.() : undefined;
      activeHandle = undefined;
      if (wasActive) {
        activeId = undefined;
      }
      removeActiveListeners();
      if (announcements) {
        const sourceLabel = labelOf(op.sourceId, sourceOf(op));
        const targetId = targetIdOf(op);
        const targetLabel = targetId
          ? labelOf(targetId, targetOf(op))
          : undefined;
        const context: KeyboardFinishContext = { itemLabel: sourceLabel };
        if (handle && pos) {
          if (reason === 'drop') {
            context.position = pos.position;
            context.count = pos.count;
          }
          const listLabel = positionListLabel(pos);
          if (listLabel !== undefined) {
            context.listLabel = listLabel;
            if (reason === 'cancel') {
              context.targetLabel = listLabel;
            }
          }
        } else if (targetLabel !== undefined) {
          context.targetLabel = targetLabel;
        }
        if (reason === 'drop') {
          announce(announcements.dropped(context));
        } else {
          announce(announcements.cancelled(context));
        }
      }
      handle?.onFinish?.(reason);
      // Restore focus to the dragged element (it may have been lost to a
      // live reorder/unmount during the drag). Retry after the consumer's
      // DOM updates have settled and a remounted source element is bound.
      if (wasActive) {
        roving?.remember({ id: op.sourceId });
        scheduleFocusRestore(op.sourceId);
      }
    });

    // While a drag is active, keys are owned by the drag (capture phase,
    // globally) instead of whichever element happens to hold focus.
    function onActiveKeyDown(e: KeyGesture<PlatformElement<Plat>>) {
      if (activeId === undefined) {
        return;
      }
      const key = e.key;

      if (key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        stopDrag(dnd, pointerId, {
          canceled: true,
          event: e.nativeEvent,
        });
        return;
      }
      if (isTriggerKey(key, trigger)) {
        // Keep preventing default for repeats too, so holding a trigger key
        // cannot scroll or activate the focused control mid-drag; only the
        // initial press releases the drag.
        e.preventDefault();
        e.stopPropagation();
        if (!e.repeat) {
          stopDrag(dnd, pointerId, { event: e.nativeEvent });
        }
        return;
      }
      if (activeHandle) {
        const before = announcements ? activeHandle.describe?.() : undefined;
        if (activeHandle.onKeyDown(e)) {
          e.preventDefault();
          e.stopPropagation();
          if (activeId !== undefined) {
            roving?.remember({ id: activeId });
          }
          if (announcements) {
            const after = activeHandle.describe?.();
            if (!samePosition(before, after)) {
              announcePosition(after);
            }
          }
          focusActiveSource();
        }
      }
    }

    function onActiveKeyUp(e: KeyGesture<PlatformElement<Plat>>) {
      // Prevent Space/Enter activation of button-like elements mid-drag.
      if (activeId !== undefined && isTriggerKey(e.key, trigger)) {
        e.preventDefault();
      }
    }

    function removeActiveListeners() {
      for (const off of activeOffs.splice(0)) {
        off();
      }
    }

    function findNavigation(
      draggable: Draggable<unknown, Data, Plat>
    ): KeyboardNavigation | undefined {
      return navigationSource.navigationOf(draggable);
    }

    function isInteractiveDescendant(
      target: PlatformElement<Plat>,
      el: PlatformElement<Plat>
    ): boolean {
      return isInteractive ? isInteractive(target, el) : false;
    }

    const offBindings = withDraggableBindings(dnd, (draggable, el) => {
      const navigation = findNavigation(draggable);
      // Remember the exact attribute so cleanup restores it precisely.
      const previousTabIndex = platform.attributeOf(el, 'tabindex');
      const hadTabIndex = previousTabIndex !== null;
      const binding = Symbol('binding');
      let rovingItem: RovingFocusItemContext<PlatformElement<Plat>> | undefined;
      let rovingManaged = false;
      if (roving && navigation) {
        rovingItem = {
          binding,
          navigation,
          draggable,
          element: el,
          platform,
        };
        rovingManaged = roving.bind(rovingItem);
      }
      let writtenTabIndex: string | undefined;
      if (!rovingManaged) {
        const raisedTabIndex = !hadTabIndex || Number(previousTabIndex) < 0;
        if (raisedTabIndex) {
          platform.setAttribute(el, 'tabindex', '0');
          writtenTabIndex = '0';
        }
      }

      const onKeyDown = (e: KeyGesture<PlatformElement<Plat>>) => {
        // Key presses inside interactive descendants stay theirs, for both
        // roving focus and pickup.
        const target = e.target;
        if (target && isInteractiveDescendant(target, el)) {
          return;
        }
        if (!isTriggerKey(e.key, trigger)) {
          if (activeId !== undefined) {
            return;
          }
          const currentNavigation = navigation ?? findNavigation(draggable);
          if (roving && rovingItem && currentNavigation) {
            roving.onKeyDown({
              ...rovingItem,
              navigation: currentNavigation,
              gesture: e,
            });
          }
          return;
        }
        // Pickup only: an active drag's global capture listeners own keys.
        if (e.repeat || activeId !== undefined) {
          return;
        }
        const currentNavigation = navigation ?? findNavigation(draggable);
        if (!currentNavigation) {
          return;
        }
        if (
          isDisabled(draggable) ||
          currentNavigation.isDisabled?.(draggable)
        ) {
          if (announcements) {
            // Every disabled pickup attempt speaks, even with unchanged text.
            lastAnnouncement = undefined;
            announce(
              announcements.disabled({
                itemLabel: labelOf(draggable.id, draggable),
              })
            );
          }
          return;
        }
        e.preventDefault();
        const rect = platform.rectOf(el);
        const point = {
          x: rect.left + rect.width / 2,
          y: rect.top + rect.height / 2,
        };
        activeId = draggable.id;
        activeHandle = undefined;
        clearFocusRestore();
        roving?.remember({ id: draggable.id });
        const op = startDrag(dnd, {
          pointerId,
          sourceId: draggable.id,
          point,
          shape: {
            left: rect.left,
            top: rect.top,
            width: rect.width,
            height: rect.height,
          },
        });
        if (operations(dnd).get(pointerId) !== op) {
          // Vetoed by `beforeStart`: no operation, no active state.
          activeId = undefined;
          return;
        }
        // Keep DOM focus on the dragged item; capture listeners drive the
        // drag even if focus is lost.
        platform.focusElement(el);
        activeHandle = currentNavigation.start({
          pointerId,
          sourceId: draggable.id,
          point: { x: point.x, y: point.y },
          moveTo: (next) => moveDrag(dnd, pointerId, next),
        });
        activeOffs = [
          platform.onKeyDown(onActiveKeyDown, { capture: true }),
          platform.onKeyUp(onActiveKeyUp, { capture: true }),
        ];
      };

      const offKeyDown = platform.onKeyDown(onKeyDown, { element: el });
      // A live reorder can remount the dragged source mid-drag (or while
      // focus is being restored): focus the freshly bound element.
      if (focusRestoreId === draggable.id) {
        platform.focusElement(el);
        clearFocusRestore();
      } else if (activeId === draggable.id) {
        platform.focusElement(el);
      }
      return () => {
        offKeyDown();
        if (rovingManaged && roving && rovingItem) {
          roving.unbind(rovingItem);
        } else if (
          writtenTabIndex !== undefined &&
          platform.attributeOf(el, 'tabindex') === writtenTabIndex
        ) {
          if (hadTabIndex) {
            platform.setAttribute(el, 'tabindex', previousTabIndex);
          } else {
            platform.removeAttribute(el, 'tabindex');
          }
        }
      };
    });

    return () => {
      disposing = true;
      clearFocusRestore();
      offStart();
      offOver();
      offFinish();
      activeHandle?.onFinish?.('cancel');
      activeHandle = undefined;
      activeId = undefined;
      removeActiveListeners();
      // Stop deferred roving work before unbinding restores tabindex.
      roving?.[Symbol.dispose]();
      offBindings();
      announcements?.[Symbol.dispose]();
      lastAnnouncement = undefined;
    };
  };
}
