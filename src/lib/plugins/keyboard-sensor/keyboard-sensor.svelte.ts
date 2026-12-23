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
  type Dnd,
  type Draggable,
  type Droppable,
  type KeyGesture,
  type PlatformCapabilities,
  type PlatformElement,
  type Unsubscribe,
} from '../../core/index.js';
import type {
  KeyboardAnnouncementStrategy,
  KeyboardFinishContext,
  KeyboardMoveContext,
  KeyboardTrigger,
} from './keyboard-announcements.svelte.js';
import type {
  KeyboardNavigation,
  KeyboardNavigationHandle,
  KeyboardNavigationSource,
  KeyboardPosition,
} from './keyboard-navigation.svelte.js';
import type {
  RovingFocusItemContext,
  RovingFocusStrategy,
} from './roving-focus.svelte.js';

export interface KeyboardSensorOptions {
  /**
   * Navigation source shared from user space: `pointerNavigation()` for
   * virtual-pointer movement, or a `sortableKeyboard` recipe also
   * installed through its `plugin`.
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
 * focusability and focus, interactive filtering and timeout scheduling.
 * `textContentOf` and `labelOf` are required only when an `announce` strategy
 * is passed. The announcer belongs to the announcement strategy.
 */
export type KeyboardSensorPlatform<
  Plat extends AnyPlatform,
  O extends KeyboardSensorOptions,
> = Plat &
  Pick<
    PlatformCapabilities<PlatformElement<Plat>>,
    | 'onKeyDown'
    | 'onKeyUp'
    | 'focusElement'
    | 'isInteractive'
    | 'tabIndexOf'
    | 'setTabIndex'
    | 'scheduleTimeout'
    | ('announce' extends keyof O ? 'textContentOf' | 'labelOf' : never)
  >;

/** Generic keyboard sensor plugin type (see `DndPlugin`). */
export type KeyboardSensorPlugin<O extends KeyboardSensorOptions> = <
  Data,
  Plat extends AnyPlatform,
>(
  dnd: Dnd<Data, KeyboardSensorPlatform<Plat, O>>
) => Unsubscribe;

/**
 * Keyboard sensor: press the trigger key (Space/Enter by default) on a
 * focused draggable to pick it up, move with arrow keys, press the trigger
 * to drop and Escape to cancel. Movement and position announcements are
 * delegated to the required `navigation` adapter: `pointerNavigation()`
 * moves a virtual pointer (±step, Shift = ×4), while `sortableKeyboard`
 * is a recipe that reorders by item index. Optional `roving` (`rovingFocus()`) supplies
 * roving tabindex groups; optional `announce` (e.g.
 * `keyboardAnnouncements({ createAnnouncer })`) speaks announcements through
 * the strategy-owned announcer. Nested controls keep their own keys through
 * the platform's `isInteractive` capability.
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
): KeyboardSensorPlugin<O>;
export function keyboardSensor(
  options: KeyboardSensorOptions
): KeyboardSensorPlugin<KeyboardSensorOptions> {
  return <Data, Plat extends AnyPlatform>(
    dnd: Dnd<Data, KeyboardSensorPlatform<Plat, KeyboardSensorOptions>>
  ): Unsubscribe => {
    const platform = $derived(platformOf(dnd));
    const navigation = options.navigation;
    const announcements = options.announce?.(dnd);
    // Collision-free identity for this sensor installation: never collides
    // with numeric pointer ids or another keyboard sensor/context.
    const pointerId = Symbol('keyboard-sensor');
    const roving = options.roving?.(dnd);
    const trigger = $derived(options.trigger ?? 'space_or_enter');
    let activeId: string | undefined;
    let activeHandle: KeyboardNavigationHandle | undefined;
    let activeOffs: Unsubscribe[] = [];
    let lastAnnouncement: string | undefined;
    let disposing = false;
    let focusRestoreId: string | undefined;
    let cancelFocusRestore: Unsubscribe | undefined;

    function focusSourceById(id: string): void {
      const source = draggables(dnd).get(id);
      const el = source && elementOf(source);
      if (el && platform.isAttached(el)) {
        platform.focusElement(el);
      }
    }

    function clearFocusRestore(): void {
      focusRestoreId = undefined;
      cancelFocusRestore?.();
      cancelFocusRestore = undefined;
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
      cancelFocusRestore = platform.scheduleTimeout(() => {
        cancelFocusRestore = undefined;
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
        ? platform.labelOf(el)?.trim() ||
          platform.textContentOf(el)?.trim().slice(0, 60)
        : undefined;
      return label || undefined;
    }

    function positionListLabel(pos: KeyboardPosition): string | undefined {
      if (pos.targetId !== undefined) {
        const target = droppables(dnd).get(pos.targetId);
        const el = target ? elementOf(target) : undefined;
        // A list container's text content is its items' text, not a list
        // label, so only its explicit platform label is used here.
        const label = el ? platform.labelOf(el)?.trim() : undefined;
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
      if (targetId !== undefined) {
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
        const targetLabel =
          targetId !== undefined ? labelOf(targetId, targetOf(op)) : undefined;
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
          if (activeId !== undefined) {
            // Live reorders move the focused DOM node, which can blur it;
            // refocus after the consumer's DOM updates have settled.
            scheduleFocusRestore(activeId);
          }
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
      return navigation.navigationOf(draggable);
    }

    function isInteractiveDescendant(
      target: PlatformElement<Plat>,
      el: PlatformElement<Plat>
    ): boolean {
      return platform.isInteractive(target, el);
    }

    const offBindings = withDraggableBindings(dnd, (draggable, el) => {
      const navigation = findNavigation(draggable);
      // Remember the previous value so cleanup restores it precisely.
      const previousTabIndex = platform.tabIndexOf(el);
      const binding = Symbol('binding');
      let rovingItem: RovingFocusItemContext<PlatformElement<Plat>> | undefined;
      let rovingManaged = false;
      if (roving && navigation) {
        rovingItem = {
          binding,
          navigation,
          draggable,
          element: el,
        };
        rovingManaged = roving.bind(rovingItem);
      }
      let writtenTabIndex: number | undefined;
      if (!rovingManaged) {
        const raisedTabIndex =
          previousTabIndex === null || previousTabIndex < 0;
        if (raisedTabIndex) {
          platform.setTabIndex(el, 0);
          writtenTabIndex = 0;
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
            if (
              roving.onKeyDown({
                ...rovingItem,
                navigation: currentNavigation,
                gesture: e,
              })
            ) {
              // Nested draggables share ancestor keyboard listeners; the
              // innermost draggable that consumed the key owns it.
              e.stopPropagation();
            }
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
        // Keep the trigger press owned by the focused draggable so an
        // enclosing draggable does not pick itself up instead.
        e.preventDefault();
        e.stopPropagation();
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
          kind: 'keyboard',
          sourceId: draggable.id,
          point,
          shape: {
            left: rect.left,
            top: rect.top,
            width: rect.width,
            height: rect.height,
          },
          driver: currentNavigation.driver,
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
          platform.tabIndexOf(el) === writtenTabIndex
        ) {
          platform.setTabIndex(el, previousTabIndex);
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
