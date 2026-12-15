import { tick } from 'svelte';
import { render } from 'vitest-browser-svelte';
import { describe, expect, it } from 'vitest';

import { createDnd, createDroppable, drop, elementOf } from './index.ts';
import * as platform from './platforms/dom.ts';

import ReactiveProbe from '../test-fixtures/ReactiveProbe.svelte';

function fire(
  el: EventTarget,
  type: string,
  x: number,
  y: number,
  pointerId = 1
) {
  el.dispatchEvent(
    new PointerEvent(type, {
      bubbles: true,
      clientX: x,
      clientY: y,
      pointerId,
      isPrimary: true,
    })
  );
}

describe('template reactivity', () => {
  it('should update isDragged/isOver bindings during a drag', async () => {
    const { getByTestId } = render(ReactiveProbe);
    const item = getByTestId('item');
    const zone = getByTestId('zone');

    await expect.element(item).toHaveAttribute('data-dragged', 'false');
    await expect.element(zone).toHaveAttribute('data-over', 'false');

    fire(item.element(), 'pointerdown', 10, 10);
    fire(window, 'pointermove', 60, 60);

    await expect.element(item).toHaveAttribute('data-dragged', 'true');

    fire(window, 'pointermove', 250, 250);
    await expect.element(zone).toHaveAttribute('data-over', 'true');

    fire(window, 'pointermove', 20, 20);
    await expect.element(zone).toHaveAttribute('data-over', 'false');

    fire(window, 'pointerup', 20, 20);
    await expect.element(item).toHaveAttribute('data-dragged', 'false');
  });

  it('should track element attachment reactively', async () => {
    const dnd = createDnd({
      platform,
    });
    const droppable = createDroppable(dnd, { id: 'z' });
    const el = document.createElement('div');
    const seen: (HTMLElement | undefined)[] = [];

    const stop = $effect.root(() => {
      $effect(() => {
        seen.push(elementOf(droppable));
      });
    });

    const detach = drop(droppable)(el) as () => void;
    await tick();
    expect(seen).toEqual([el]);

    detach();
    await tick();
    expect(seen).toEqual([el, undefined]);

    stop();
  });
});
