import {
  draggables,
  moveDrag,
  operations,
  platformOf,
  sourceOf,
  startDrag,
  stopDrag,
  subscribe,
  targetIdOf,
  targetOf,
} from '../dnd.svelte.ts';
import { withDraggableBindings } from '../draggable-bindings.ts';
import { elementOf, isDisabled } from '../entities.svelte.ts';
import type {
  Announcer,
  AnnouncerCapabilities,
  AnyPlatform,
  AttributeReadCapabilities,
  AttributeWriteCapabilities,
  Dnd,
  Draggable,
  Droppable,
  FocusCapabilities,
  KeyDownCapabilities,
  KeyGesture,
  KeyUpCapabilities,
  PlatformElement,
  TextContentCapabilities,
  Unsubscribe,
} from '../model.ts';

export interface KeyboardSensorOptions {
  /** Pixels per arrow-press (×4 with Shift). @default 24 */
  step?: number;
  /** Announce pickup instructions, target changes, drop/cancel results and disabled attempts through a polite live region. @default true */
  announce?: boolean;
}

/**
 * The platform capabilities the keyboard sensor requires: the core
 * `Platform` plus the capability groups it uses — key subscriptions,
 * attributes/text/tabindex, focus and the live-region announcer. The
 * plugin composes this requirement itself from the primitive groups in
 * `model.ts`, so the sensor is platform-independent given an adapter
 * (the DOM adapter in `platforms/dom` provides them). Carried by the
 * plugin type (`KeyboardSensorPlugin` below).
 */
export type KeyboardSensorPlatform<Plat extends AnyPlatform> = Plat &
  KeyDownCapabilities<PlatformElement<Plat>> &
  KeyUpCapabilities<PlatformElement<Plat>> &
  AttributeReadCapabilities<PlatformElement<Plat>> &
  AttributeWriteCapabilities<PlatformElement<Plat>> &
  TextContentCapabilities<PlatformElement<Plat>> &
  FocusCapabilities<PlatformElement<Plat>> &
  AnnouncerCapabilities;

/**
 * The keyboard sensor plugin type: generic over the context's payload
 * and platform, constrained to platforms satisfying
 * `KeyboardSensorPlatform`. A generic plugin instantiates at the
 * `createDnd` plugins position (`DndPlugin<Data, Plat>`), so an
 * instance can be created and stored before any context exists:
 * `const sensor = keyboardSensor()` usable with any suitable platform
 * (and shareable across contexts).
 */
export type KeyboardSensorPlugin = <Data, Plat extends AnyPlatform>(
  dnd: Dnd<Data, KeyboardSensorPlatform<Plat>>
) => Unsubscribe;

const ARROWS = ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'];

/**
 * Keyboard sensor: focus a draggable, press Space/Enter to pick it up,
 * move it with the arrow keys (±step, Shift = ×4), press Space/Enter to
 * drop and Escape to cancel. Screen-reader announcements are emitted
 * through a polite live region unless `announce: false`.
 *
 * While a drag is active, keys are captured globally (capture phase),
 * so arrows/Escape/drop keep working even if focus moves off the element
 * mid-drag; on finish, focus returns to the dragged element. Announcements
 * use the target's `aria-label`/text content when available (falling back
 * to the id), and include pickup instructions, target changes, and the
 * source/target of the drop or cancel.
 *
 * Everything here goes through the public plugin API — this sensor is
 * exactly what an external plugin could (and now does) build. All of this
 * lives in the opt-in plugin subpath: importing it is the only way the
 * keyboard/a11y code enters a bundle.
 */
export function keyboardSensor(
  options: KeyboardSensorOptions = {}
): KeyboardSensorPlugin {
  const step = options.step ?? 24;
  const announceEnabled = options.announce ?? true;

  return <Data, Plat extends AnyPlatform>(
    dnd: Dnd<Data, KeyboardSensorPlatform<Plat>>
  ): Unsubscribe => {
    const platform = platformOf(dnd);
    // Collision-free operation key for this sensor installation: never
    // collides with numeric pointer ids or another keyboard sensor/context.
    const pointerId = Symbol('keyboard-sensor');
    let activeId: string | undefined;
    let activePoint = { x: 0, y: 0 };
    let announcer: Announcer | undefined;
    let activeOffs: Unsubscribe[] = [];
    let lastAnnouncement: string | undefined;

    function announce(message: string) {
      // Avoid re-announcing an unchanged live-region text (screen readers
      // ignore same-text updates, and repeated over events can be noisy).
      if (!announceEnabled || message === lastAnnouncement) {
        return;
      }
      lastAnnouncement = message;
      announcer ??= platform.createAnnouncer();
      announcer.announce(message);
    }

    function labelOf(
      id: string,
      entity:
        | Draggable<unknown, Data, Plat>
        | Droppable<unknown, Data, Plat>
        | undefined
    ): string {
      const el = entity ? elementOf(entity) : undefined;
      const label = el
        ? platform.attributeOf(el, 'aria-label')?.trim() ||
          platform.textContentOf(el)?.trim().slice(0, 60)
        : undefined;
      return label || id;
    }

    const offStart = subscribe(dnd, 'start', ({ op }) => {
      if (op.pointerId !== pointerId) {
        return;
      }
      // A new drag always speaks its pickup message even if it matches a
      // previous drag's last text.
      lastAnnouncement = undefined;
      announce(
        `Picked up ${labelOf(op.sourceId, sourceOf(op))}. Use arrow keys to move, Space or Enter to drop, Escape to cancel.`
      );
    });
    const offOver = subscribe(dnd, 'over', ({ op, targetId }) => {
      if (op.pointerId === pointerId) {
        announce(
          targetId ? `Over ${labelOf(targetId, targetOf(op))}` : 'No target'
        );
      }
    });
    const offFinish = subscribe(dnd, 'finish', ({ op, reason }) => {
      if (op.pointerId !== pointerId) {
        return;
      }
      const wasActive = activeId === op.sourceId;
      if (wasActive) {
        activeId = undefined;
      }
      removeActiveListeners();
      const sourceLabel = labelOf(op.sourceId, sourceOf(op));
      const targetId = targetIdOf(op);
      const targetLabel = targetId
        ? labelOf(targetId, targetOf(op))
        : undefined;
      if (reason === 'drop') {
        announce(
          targetLabel
            ? `Dropped ${sourceLabel} on ${targetLabel}`
            : `Dropped ${sourceLabel}`
        );
      } else {
        announce(
          targetLabel
            ? `Cancelled ${sourceLabel} over ${targetLabel}`
            : `Cancelled ${sourceLabel}`
        );
      }
      // Return focus to the dragged element (it may have been lost to a
      // live reorder/unmount during the drag).
      if (wasActive) {
        const source = draggables(dnd).get(op.sourceId);
        const el = source && elementOf(source);
        if (el && platform.isAttached(el)) {
          platform.focusElement(el);
        }
      }
    });

    // While a drag is active, keys are owned by the drag (capture phase,
    // globally) instead of whichever element happens to hold focus.
    function onActiveKeyDown(e: KeyGesture) {
      if (activeId === undefined) {
        return;
      }
      const key = e.key;
      const isPickKey = key === ' ' || key === 'Enter';

      if (key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        stopDrag(dnd, pointerId, {
          canceled: true,
          event: e.nativeEvent,
        });
        return;
      }
      if (ARROWS.includes(key)) {
        e.preventDefault();
        e.stopPropagation();
        const delta = step * (e.shiftKey ? 4 : 1);
        if (key === 'ArrowLeft') activePoint.x -= delta;
        if (key === 'ArrowRight') activePoint.x += delta;
        if (key === 'ArrowUp') activePoint.y -= delta;
        if (key === 'ArrowDown') activePoint.y += delta;
        moveDrag(dnd, pointerId, activePoint);
      } else if (isPickKey && !e.repeat) {
        e.preventDefault();
        e.stopPropagation();
        stopDrag(dnd, pointerId, { event: e.nativeEvent });
      }
    }

    function onActiveKeyUp(e: KeyGesture) {
      // Prevent Space/Enter activation of button-like elements mid-drag.
      if (activeId !== undefined && (e.key === ' ' || e.key === 'Enter')) {
        e.preventDefault();
      }
    }

    function removeActiveListeners() {
      for (const off of activeOffs.splice(0)) {
        off();
      }
    }

    const offBindings = withDraggableBindings(dnd, (draggable, el) => {
      // Remember the exact attribute so cleanup can restore it precisely
      // (removing it entirely when it was absent, not leaving "-1").
      const previousTabIndex = platform.attributeOf(el, 'tabindex');
      const hadTabIndex = previousTabIndex !== null;
      const raisedTabIndex = !hadTabIndex || Number(previousTabIndex) < 0;
      if (raisedTabIndex) {
        platform.setAttribute(el, 'tabindex', '0');
      }

      // Pickup only: once a drag is active anywhere, the global capture
      // listeners above own all keys until `finish`.
      const onKeyDown = (e: KeyGesture) => {
        const isPickKey = e.key === ' ' || e.key === 'Enter';
        if (!isPickKey || e.repeat || activeId !== undefined) {
          return;
        }
        if (isDisabled(draggable)) {
          // Every disabled pickup attempt is feedback for a new key press,
          // so it speaks even when the text matches the previous attempt.
          lastAnnouncement = undefined;
          announce(`${labelOf(draggable.id, draggable)} is disabled`);
          return;
        }
        e.preventDefault();
        const rect = platform.rectOf(el);
        activePoint = {
          x: rect.left + rect.width / 2,
          y: rect.top + rect.height / 2,
        };
        activeId = draggable.id;
        const op = startDrag(dnd, {
          pointerId,
          sourceId: draggable.id,
          point: activePoint,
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
        activeOffs = [
          platform.onKeyDown(onActiveKeyDown, { capture: true }),
          platform.onKeyUp(onActiveKeyUp, { capture: true }),
        ];
      };

      const offKeyDown = platform.onKeyDown(el, onKeyDown);
      return () => {
        offKeyDown();
        if (raisedTabIndex && platform.tabIndexOf(el) === 0) {
          if (hadTabIndex) {
            platform.setAttribute(el, 'tabindex', previousTabIndex as string);
          } else {
            platform.removeAttribute(el, 'tabindex');
          }
        }
      };
    });

    return () => {
      offStart();
      offOver();
      offFinish();
      removeActiveListeners();
      offBindings();
      announcer?.dispose();
      announcer = undefined;
      lastAnnouncement = undefined;
    };
  };
}
