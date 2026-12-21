import { describe, expect, it } from 'vitest';

import type { PointerGesture } from '../core/index.ts';
import { createTouchInput } from './dom-touch.ts';

function makeTouch(
  target: EventTarget,
  identifier: number,
  clientX: number,
  clientY: number
): Touch {
  return new Touch({ identifier, target, clientX, clientY });
}

function fireTouch(
  target: EventTarget,
  type: 'touchstart' | 'touchmove' | 'touchend' | 'touchcancel',
  touches: Touch[],
  changedTouches: Touch[]
): TouchEvent {
  const event = new TouchEvent(type, {
    bubbles: true,
    cancelable: true,
    touches,
    targetTouches: touches,
    changedTouches,
  });
  target.dispatchEvent(event);
  return event;
}

describe('createTouchInput', () => {
  it('keeps a touch drag alive when its target is detached', () => {
    const input = createTouchInput();
    const list = document.createElement('div');
    const item = document.createElement('span');
    list.append(item);
    document.body.append(list);

    const gestures: PointerGesture<HTMLElement>[] = [];
    const offs = [
      input.onPointerDown(list, (gesture) => gestures.push(gesture)),
      input.onPointerMove((gesture) => gestures.push(gesture)),
      input.onPointerUp((gesture) => gestures.push(gesture)),
    ];
    try {
      const start = makeTouch(item, 11, 10, 10);
      fireTouch(item, 'touchstart', [start], [start]);

      // A keyed reorder destroys the source node mid-gesture.
      item.remove();

      const move = makeTouch(item, 11, 40, 60);
      fireTouch(item, 'touchmove', [move], [move]);
      fireTouch(item, 'touchend', [], [move]);

      expect(gestures.map((gesture) => gesture.pointerType)).toEqual([
        'touch',
        'touch',
        'touch',
      ]);
      expect(gestures[1]?.point).toEqual({ x: 40, y: 60 });
      expect(gestures[1]?.pointerId).toBe(gestures[0]?.pointerId);
      expect(gestures[0]?.isPrimary).toBe(true);
      expect(gestures[1]?.button).toBe(-1);
      expect(gestures[2]?.button).toBe(0);
    } finally {
      for (const off of offs) {
        off();
      }
      list.remove();
    }
  });

  it('dispatches pointer moves before touchmove subscribers', () => {
    const input = createTouchInput();
    const item = document.createElement('div');
    document.body.append(item);

    const order: string[] = [];
    const offs = [
      input.onPointerDown(item, () => {}),
      input.onPointerMove(() => order.push('pointermove')),
      input.onTouchMove((gesture) => {
        order.push('touchmove');
        gesture.preventDefault();
      }),
    ];
    try {
      const start = makeTouch(item, 3, 1, 1);
      fireTouch(item, 'touchstart', [start], [start]);
      const move = makeTouch(item, 3, 20, 20);
      const event = fireTouch(item, 'touchmove', [move], [move]);

      // Ordering matters: the pointer move arms scroll suppression, then
      // the touchmove subscriber prevents this dispatch's default action.
      expect(order).toEqual(['pointermove', 'touchmove']);
      expect(event.defaultPrevented).toBe(true);
    } finally {
      for (const off of offs) {
        off();
      }
      item.remove();
    }
  });

  it('leaves mouse and pen on native pointer events', () => {
    const input = createTouchInput();
    const item = document.createElement('div');
    document.body.append(item);

    const seen: PointerGesture<HTMLElement>[] = [];
    const offs = [
      input.onPointerDown(item, (gesture) => seen.push(gesture)),
      input.onPointerMove((gesture) => seen.push(gesture)),
    ];
    try {
      item.dispatchEvent(
        new PointerEvent('pointerdown', {
          bubbles: true,
          pointerType: 'mouse',
          pointerId: 1,
          button: 0,
          isPrimary: true,
          clientX: 5,
          clientY: 6,
        })
      );
      // Native touch pointers are replaced by the synthetic stream, so
      // they must not start a second gesture.
      item.dispatchEvent(
        new PointerEvent('pointerdown', {
          bubbles: true,
          pointerType: 'touch',
          pointerId: 2,
          button: 0,
          isPrimary: true,
          clientX: 7,
          clientY: 8,
        })
      );
      window.dispatchEvent(
        new PointerEvent('pointermove', {
          bubbles: true,
          pointerType: 'mouse',
          pointerId: 1,
          clientX: 9,
          clientY: 10,
        })
      );
      window.dispatchEvent(
        new PointerEvent('pointermove', {
          bubbles: true,
          pointerType: 'touch',
          pointerId: 2,
          clientX: 11,
          clientY: 12,
        })
      );

      expect(
        seen.map((gesture) => [gesture.pointerType, gesture.point.x])
      ).toEqual([
        ['mouse', 5],
        ['mouse', 9],
      ]);
    } finally {
      for (const off of offs) {
        off();
      }
      item.remove();
    }
  });

  it('does not capture pointers for synthetic touch gestures', () => {
    const input = createTouchInput();
    const item = document.createElement('div');
    document.body.append(item);

    let pointerId = 0;
    const off = input.onPointerDown(item, (gesture) => {
      pointerId = gesture.pointerId;
    });
    try {
      const touch = makeTouch(item, 5, 1, 1);
      fireTouch(item, 'touchstart', [touch], [touch]);

      expect(pointerId).not.toBe(0);
      expect(() => input.capturePointer(item, pointerId)).not.toThrow();
      expect(item.hasPointerCapture(pointerId)).toBe(false);
      expect(() => input.releasePointerCapture(item, pointerId)).not.toThrow();
    } finally {
      off();
      item.remove();
    }
  });
});
