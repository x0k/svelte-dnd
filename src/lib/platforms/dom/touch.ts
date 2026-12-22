// Touch-normalized DOM pointer input.
//
//   import * as platform from '@x0k/svelte-dnd/platforms/dom/core';
//   import { createTouchInput } from '@x0k/svelte-dnd/platforms/dom/touch';
//
//   createDnd({
//     platform: { ...platform, ...createTouchInput() },
//     resolveTarget,
//     plugins: [/* … */],
//   });
//
// Native touch pointer events end when their `pointerdown` target leaves
// the document: the browser drops implicit pointer capture and fires
// `pointercancel`. Keyed list rendering does exactly that during a live
// reorder — the dragged item moves to another container and the source
// node is destroyed — so a touch drag would abort mid-gesture. Touch
// Events keep targeting the original node even after it is detached, so
// this module tracks touches through `touchstart`/`touchmove` and
// synthesizes the `PointerGesture` stream the sensors already consume.
// Mouse and pen stay on native pointer events.
//
// Every `createTouchInput()` call owns its gesture state; instances share
// nothing.

import {
  type ActivationGesture,
  type CapturePointer,
  type OnPointerCancel,
  type OnPointerDown,
  type OnPointerMove,
  type OnPointerUp,
  type OnTouchMove,
  type PlatformCapabilities,
  type PointerGesture,
  type ReleasePointerCapture,
  type Unsubscribe,
} from '../../core/index.js';

/**
 * Synthetic touch pointer ids start well above the small integers browsers
 * assign to native mouse/pen pointers, so capture and release can tell
 * them apart without extra state.
 */
const SYNTHETIC_POINTER_ID_BASE = 1_000_000_000;

type PointerHandler = (gesture: PointerGesture<Element>) => void;
type TouchMoveHandler = (gesture: ActivationGesture) => void;

/** Pointer input operations provided by {@linkcode createTouchInput}. */
export type TouchInput = Pick<
  PlatformCapabilities<Element>,
  | 'onPointerDown'
  | 'onPointerMove'
  | 'onPointerUp'
  | 'onPointerCancel'
  | 'onTouchMove'
  | 'capturePointer'
  | 'releasePointerCapture'
>;

interface TouchRecord {
  identifier: number;
  pointerId: number;
  isPrimary: boolean;
  target: EventTarget;
  binding: TouchBinding;
}

interface TouchBinding {
  target: EventTarget;
  touches: Set<TouchRecord>;
  onMove: EventListener;
  onEnd: EventListener;
  onCancel: EventListener;
}

function elementTargetOf(target: EventTarget | null): Element | null {
  let node = target instanceof Node ? target : null;
  while (node && !(node instanceof Element)) {
    node = node.parentNode;
  }
  return node;
}

function touchEventOf(event: Event): TouchEvent | null {
  return typeof TouchEvent !== 'undefined' && event instanceof TouchEvent
    ? event
    : null;
}

function activationOf(event: Event): ActivationGesture {
  return {
    preventDefault: () => event.preventDefault(),
    stopPropagation: () => event.stopPropagation(),
    stopImmediatePropagation: () => event.stopImmediatePropagation(),
    nativeEvent: event,
  };
}

function pointerOf(event: PointerEvent): PointerGesture<Element> {
  return {
    ...activationOf(event),
    pointerId: event.pointerId,
    button: event.button,
    isPrimary: event.isPrimary,
    pointerType: event.pointerType,
    point: { x: event.clientX, y: event.clientY },
    target: elementTargetOf(event.target),
    nativeEvent: event,
  };
}

function touchPointerOf(
  event: TouchEvent,
  touch: Touch,
  record: TouchRecord,
  button: number
): PointerGesture<Element> {
  return {
    ...activationOf(event),
    pointerId: record.pointerId,
    button,
    isPrimary: record.isPrimary,
    pointerType: 'touch',
    point: { x: touch.clientX, y: touch.clientY },
    target: elementTargetOf(record.target),
    nativeEvent: event,
  };
}

function isMissingPointerError(error: unknown): boolean {
  return (
    typeof DOMException !== 'undefined' &&
    error instanceof DOMException &&
    (error.name === 'NotFoundError' || error.name === 'InvalidStateError')
  );
}

/**
 * Builds the pointer input operations of the DOM platform with touch
 * gestures tracked through Touch Events. Spread the result over
 * `@x0k/svelte-dnd/platforms/dom/core`; sensors and presets stay unchanged.
 */
export function createTouchInput(): TouchInput {
  const touches = new Map<number, TouchRecord>();
  const bindings = new Map<EventTarget, TouchBinding>();
  const moveHandlers = new Set<PointerHandler>();
  const upHandlers = new Set<PointerHandler>();
  const cancelHandlers = new Set<PointerHandler>();
  const touchMoveHandlers = new Set<TouchMoveHandler>();
  // Without Touch Events there is no lower-level stream to normalize
  // through; keep native touch pointers instead of dropping them.
  const hasTouchEvents = typeof TouchEvent !== 'undefined';
  let nextPointerId = SYNTHETIC_POINTER_ID_BASE;
  let primaryIdentifier: number | undefined;

  const isSynthetic = (pointerId: number) =>
    pointerId >= SYNTHETIC_POINTER_ID_BASE;

  /** Whether a native pointer event belongs to the normalized touch path. */
  const isNormalizedTouch = (event: PointerEvent) =>
    hasTouchEvents && event.pointerType === 'touch';

  function releaseBinding(binding: TouchBinding): void {
    bindings.delete(binding.target);
    binding.target.removeEventListener('touchmove', binding.onMove);
    binding.target.removeEventListener('touchend', binding.onEnd);
    binding.target.removeEventListener('touchcancel', binding.onCancel);
  }

  function bindingOf(target: EventTarget): TouchBinding {
    const existing = bindings.get(target);
    if (existing) {
      return existing;
    }
    const binding: TouchBinding = {
      target,
      touches: new Set(),
      onMove: (event) => {
        const touchEvent = touchEventOf(event);
        if (touchEvent) {
          dispatchMove(binding, touchEvent);
        }
      },
      onEnd: (event) => {
        const touchEvent = touchEventOf(event);
        if (touchEvent) {
          dispatchEnd(binding, touchEvent, false);
        }
      },
      onCancel: (event) => {
        const touchEvent = touchEventOf(event);
        if (touchEvent) {
          dispatchEnd(binding, touchEvent, true);
        }
      },
    };
    // Touch Events keep being dispatched to the node where the touch
    // started even after it is detached, so the listeners live on that
    // node rather than on `window`. `touchmove` is non-passive so an armed
    // touch strategy can suppress scrolling on the same dispatch.
    target.addEventListener('touchmove', binding.onMove, {
      passive: false,
    });
    target.addEventListener('touchend', binding.onEnd);
    target.addEventListener('touchcancel', binding.onCancel);
    bindings.set(target, binding);
    return binding;
  }

  function registerTouch(touch: Touch, fallback: Element): TouchRecord {
    const existing = touches.get(touch.identifier);
    if (existing) {
      return existing;
    }
    const target =
      touch.target instanceof EventTarget ? touch.target : fallback;
    const record: TouchRecord = {
      identifier: touch.identifier,
      pointerId: nextPointerId++,
      isPrimary: primaryIdentifier === undefined,
      target,
      binding: bindingOf(target),
    };
    if (record.isPrimary) {
      primaryIdentifier = touch.identifier;
    }
    record.binding.touches.add(record);
    touches.set(touch.identifier, record);
    return record;
  }

  function dispatchMove(binding: TouchBinding, event: TouchEvent): void {
    let tracked = false;
    for (const touch of event.changedTouches) {
      const record = touches.get(touch.identifier);
      if (!record || record.binding !== binding) {
        continue;
      }
      tracked = true;
      const gesture = touchPointerOf(event, touch, record, -1);
      // Snapshot: a move handler may unsubscribe while being dispatched.
      for (const handler of [...moveHandlers]) {
        handler(gesture);
      }
    }
    if (!tracked) {
      return;
    }
    // Pointer moves run first so a touch strategy can arm scroll
    // suppression before this touchmove's default action is evaluated.
    const gesture = activationOf(event);
    for (const handler of [...touchMoveHandlers]) {
      handler(gesture);
    }
  }

  function dispatchEnd(
    binding: TouchBinding,
    event: TouchEvent,
    canceled: boolean
  ): void {
    const handlers = canceled ? cancelHandlers : upHandlers;
    for (const touch of event.changedTouches) {
      const record = touches.get(touch.identifier);
      if (!record || record.binding !== binding) {
        continue;
      }
      touches.delete(touch.identifier);
      if (primaryIdentifier === touch.identifier) {
        primaryIdentifier = undefined;
      }
      binding.touches.delete(record);
      const gesture = touchPointerOf(event, touch, record, 0);
      for (const handler of [...handlers]) {
        handler(gesture);
      }
    }
    if (binding.touches.size === 0) {
      releaseBinding(binding);
    }
  }

  function subscribe(
    type: 'pointermove' | 'pointerup' | 'pointercancel',
    handlers: Set<PointerHandler>,
    handler: PointerHandler
  ): Unsubscribe {
    const listener = (event: PointerEvent) => {
      if (!isNormalizedTouch(event)) {
        handler(pointerOf(event));
      }
    };
    window.addEventListener(type, listener);
    handlers.add(handler);
    return () => {
      window.removeEventListener(type, listener);
      handlers.delete(handler);
    };
  }

  const onPointerDown: OnPointerDown<Element> = (element, handler) => {
    const onNativePointerDown: EventListener = (event) => {
      const pointerEvent = event as PointerEvent;
      if (!isNormalizedTouch(pointerEvent)) {
        handler(pointerOf(pointerEvent));
      }
    };
    const onTouchStart: EventListener = (event) => {
      const touchEvent = touchEventOf(event);
      if (!touchEvent) {
        return;
      }
      for (const touch of touchEvent.changedTouches) {
        const record = registerTouch(touch, element);
        handler(touchPointerOf(touchEvent, touch, record, 0));
      }
    };
    element.addEventListener('pointerdown', onNativePointerDown);
    element.addEventListener('touchstart', onTouchStart);
    return () => {
      element.removeEventListener('pointerdown', onNativePointerDown);
      element.removeEventListener('touchstart', onTouchStart);
    };
  };

  const onPointerMove: OnPointerMove<Element> = (handler) =>
    subscribe('pointermove', moveHandlers, handler);

  const onPointerUp: OnPointerUp<Element> = (handler) =>
    subscribe('pointerup', upHandlers, handler);

  const onPointerCancel: OnPointerCancel<Element> = (handler) =>
    subscribe('pointercancel', cancelHandlers, handler);

  const onTouchMove: OnTouchMove = (handler) => {
    touchMoveHandlers.add(handler);
    return () => {
      touchMoveHandlers.delete(handler);
    };
  };

  const capturePointer: CapturePointer<Element> = (element, pointerId) => {
    if (isSynthetic(pointerId)) {
      return;
    }
    try {
      element.setPointerCapture(pointerId);
    } catch (error) {
      if (!isMissingPointerError(error)) {
        throw error;
      }
    }
  };

  const releasePointerCapture: ReleasePointerCapture<Element> = (
    element,
    pointerId
  ) => {
    if (isSynthetic(pointerId) || !element.hasPointerCapture(pointerId)) {
      return;
    }
    try {
      element.releasePointerCapture(pointerId);
    } catch (error) {
      if (!isMissingPointerError(error)) {
        throw error;
      }
    }
  };

  return {
    onPointerDown,
    onPointerMove,
    onPointerUp,
    onPointerCancel,
    onTouchMove,
    capturePointer,
    releasePointerCapture,
  };
}
