import { tick } from 'svelte';
import { describe, expect, it } from 'vitest';
import { render } from 'vitest-browser-svelte';

import {
  createDnd,
  createDraggable,
  createDroppable,
  drag,
  drop,
  elementOf,
  moveDrag,
  platformOf,
  resolveTarget,
  startDrag,
  status,
  stopDrag,
  updateShape,
} from './core/index.js';
import HandleProbe from './fixtures/HandleProbe.svelte';
import ReactiveProbe from './fixtures/ReactiveProbe.svelte';
import * as platform from './platforms/dom/core.js';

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
    const { getByTestId } = await render(ReactiveProbe);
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

  it('should mount dragHandle attachments without effect loops', async () => {
    const { getByTestId } = await render(HandleProbe);
    const item = getByTestId('item');
    const handle = getByTestId('handle');

    await expect.element(item).toHaveAttribute('data-dragged', 'false');

    fire(handle.element(), 'pointerdown', 10, 10);
    fire(window, 'pointermove', 20, 20);
    await expect.element(item).toHaveAttribute('data-dragged', 'true');

    fire(window, 'pointerup', 20, 20);
    await expect.element(item).toHaveAttribute('data-dragged', 'false');
  });

  it('should track element attachment reactively', async () => {
    const dnd = createDnd({
      resolveTarget,
      plugins: [],
      platform,
    });
    const droppable = createDroppable(dnd, { id: 'z' });
    const el = document.createElement('div');
    const seen: (Element | undefined)[] = [];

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

  it('should track context option getters reactively', async () => {
    const first = platform;
    const second = { ...platform };
    let current = $state.raw<typeof platform>(first);
    const dnd = createDnd({
      resolveTarget,
      plugins: [],
      get platform() {
        return current;
      },
    });
    const seen: (typeof platform)[] = [];
    const stop = $effect.root(() => {
      $effect(() => {
        seen.push(platformOf(dnd));
      });
    });

    await tick();
    expect(seen).toEqual([first]);
    current = second;
    await tick();
    expect(seen).toEqual([first, second]);

    stop();
    dnd[Symbol.dispose]();
  });

  it('should keep drag actions callable from tracking contexts', async () => {
    const dnd = createDnd({ resolveTarget, plugins: [], platform });
    const draggable = createDraggable(dnd, {
      id: 'src',
      data: () => 'payload',
    });
    const el = document.createElement('div');
    const detach = drag(draggable)(el) as () => void;

    let runs = 0;
    const stop = $effect.root(() => {
      $effect(() => {
        runs++;
        const op = startDrag(dnd, {
          pointerId: 1,
          kind: 'pointer',
          driver: 'point',
          sourceId: 'src',
          point: { x: 10, y: 10 },
          shape: { left: 0, top: 0, width: 50, height: 50 },
        });
        moveDrag(dnd, 1, { x: 20, y: 20 });
        updateShape(op, { left: 1, top: 1, width: 60, height: 60 });
        stopDrag(dnd, 1, { canceled: true });
      });
    });

    await tick();
    expect(runs).toBe(1);
    expect(status(dnd)).toBe('idle');

    stop();
    detach();
    dnd[Symbol.dispose]();
  });
});
