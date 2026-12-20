import {
  platformOf,
  type AnyPlatform,
  type Dnd,
  type KeyGesture,
  type PlatformCapabilities,
  type PlatformElement,
} from '../../core/index.ts';
import type { Identified } from '../../helpers/list.ts';
import type { KeyboardNavigation } from './keyboard-navigation.svelte.ts';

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
 * Per-installation hooks returned by `rovingFocus()`.
 * The sensor calls them only through the optional `roving` option, so
 * omitting it keeps roving tabindex code out of the bundle.
 */
export interface RovingFocusHooks<El> extends Disposable {
  /**
   * Track a bound draggable. Return `true` when it belongs to a roving
   * group and the strategy owns its tabindex; return `false` to let the
   * sensor raise/restore tabindex on its own.
   */
  bind(context: RovingFocusItemContext<El>): boolean;
  /** Stop tracking a binding and restore any tabindex it wrote. */
  unbind(context: RovingFocusItemContext<El>): void;
  /** Handle an idle arrow/Home/End key press. Return `true` when consumed. */
  onKeyDown(context: RovingFocusKeyDownContext<El>): boolean;
  /** Remember the active item of its group and refresh tab stops. */
  remember(context: RovingFocusRememberContext): void;
  /** Recompute tab stops, including after subscriber-driven list changes. */
  refresh(): void;
}

/**
 * Optional roving tabindex strategy created by `rovingFocus()`. The sensor
 * installs it once.
 */
export type RovingFocusStrategy = <Data, Plat extends AnyPlatform>(
  dnd: Dnd<Data, Plat & RovingFocusPlatform<PlatformElement<Plat>>>
) => RovingFocusHooks<PlatformElement<Plat>>;

interface InternalRovingEntry<El> {
  binding: symbol;
  navigation: KeyboardNavigation;
  draggable: Identified<string>;
  element: El;
  previousTabIndex: string | null;
  /** The exact value last written to `tabindex`, for safe restoration. */
  writtenTabIndex: string | undefined;
}

interface InternalRovingState<El> {
  entries: Map<string, InternalRovingEntry<El>>;
  active: WeakMap<KeyboardNavigation, Map<string, string>>;
  pendingRemember: Set<string> | undefined;
  disposed: boolean;
}

function rememberRovingItem<El>(
  state: InternalRovingState<El>,
  platform: RovingFocusPlatform<El>,
  id: string
): void {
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
  refreshRovingState(state, platform);
}

function refreshRovingState<El>(
  state: InternalRovingState<El>,
  platform: RovingFocusPlatform<El>
): void {
  const groups = new Map<
    KeyboardNavigation,
    Map<string, { ids: readonly string[]; entries: InternalRovingEntry<El>[] }>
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
    // Drop remembered groups the navigation no longer reports, so removed
    // lists do not accumulate stale keys for the lifetime of the sensor.
    for (const key of activeGroups.keys()) {
      if (!navigationGroups.has(key)) {
        activeGroups.delete(key);
      }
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
        if (platform.attributeOf(entry.element, 'tabindex') !== want) {
          platform.setAttribute(entry.element, 'tabindex', want);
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
 * navigation from a recipe such as `sortableKeyboard`; omitting it keeps roving tabindex
 * code out of the bundle.
 */
export function rovingFocus(): RovingFocusStrategy {
  return <Data, Plat extends AnyPlatform>(
    dnd: Dnd<Data, Plat & RovingFocusPlatform<PlatformElement<Plat>>>
  ): RovingFocusHooks<PlatformElement<Plat>> => {
    type El = PlatformElement<Plat>;
    const platform = $derived(platformOf(dnd));
    const state: InternalRovingState<El> = {
      entries: new Map(),
      active: new WeakMap(),
      pendingRemember: undefined,
      disposed: false,
    };

    function scheduleRefresh(): void {
      queueMicrotask(() => {
        if (!state.disposed) {
          refreshRovingState(state, platform);
        }
      });
    }

    return {
      bind(context): boolean {
        if (context.navigation.rovingGroup?.(context.draggable) === undefined) {
          return false;
        }
        const previousTabIndex = platform.attributeOf(
          context.element,
          'tabindex'
        );
        const entry: InternalRovingEntry<El> = {
          binding: context.binding,
          navigation: context.navigation,
          draggable: context.draggable,
          element: context.element,
          previousTabIndex,
          writtenTabIndex: undefined,
        };
        state.entries.set(context.draggable.id, entry);
        refreshRovingState(state, platform);
        return true;
      },
      unbind(context): void {
        const entry = state.entries.get(context.draggable.id);
        if (!entry || entry.binding !== context.binding) {
          return;
        }
        state.entries.delete(context.draggable.id);
        if (
          entry.writtenTabIndex !== undefined &&
          platform.attributeOf(entry.element, 'tabindex') ===
            entry.writtenTabIndex
        ) {
          if (entry.previousTabIndex !== null) {
            platform.setAttribute(
              entry.element,
              'tabindex',
              entry.previousTabIndex
            );
          } else {
            platform.removeAttribute(entry.element, 'tabindex');
          }
        }
        if (!state.disposed) {
          refreshRovingState(state, platform);
        }
      },
      onKeyDown(context): boolean {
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
            refreshRovingState(state, platform);
            platform.focusElement(nextEntry.element);
          }
        }
        return true;
      },
      remember(context): void {
        if (state.disposed) {
          return;
        }
        rememberRovingItem(state, platform, context.id);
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
              rememberRovingItem(state, platform, context.id);
            }
          });
        }
      },
      refresh(): void {
        if (state.disposed) {
          return;
        }
        refreshRovingState(state, platform);
        scheduleRefresh();
      },
      [Symbol.dispose](): void {
        state.disposed = true;
      },
    };
  };
}
