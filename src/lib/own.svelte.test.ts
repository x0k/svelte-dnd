import { tick } from 'svelte';
import { describe, expect, it, vi } from 'vitest';
import { render } from 'vitest-browser-svelte';

import {
  createDnd,
  createDraggable,
  drag,
  itemType,
  own,
  resolveTarget,
  startDrag,
  subscribe,
} from './core/index.js';
import OwnInitProbe from './fixtures/OwnInitProbe.svelte';
import OwnSnippetProbe from './fixtures/OwnSnippetProbe.svelte';
import * as platform from './platforms/dom/core.js';

interface Item {
  value: number;
}

function resource(order: string[], name: string): Disposable {
  return {
    [Symbol.dispose]() {
      order.push(name);
    },
  };
}

describe('own', () => {
  it('should throw when called outside Svelte initialization', () => {
    const dnd = createDnd({
      resolveTarget,
      itemType: itemType<Item>(),
      platform,
      plugins: [],
    });

    expect(() => own(dnd, resource([], 'value'))).toThrow(/effect_orphan/);
    dnd[Symbol.dispose]();
  });

  it('should return the value and dispose owned values newest first', async () => {
    const order: string[] = [];
    let dispose!: () => void;
    const first = resource(order, 'first');
    const second = resource(order, 'second');

    const result = await render(OwnInitProbe, {
      setup(dnd) {
        expect(own(dnd, first)).toBe(first);
        own(dnd, second);
        dispose = () => dnd[Symbol.dispose]();
      },
    });

    dispose();
    expect(order).toEqual(['second', 'first']);

    dispose();
    expect(order).toEqual(['second', 'first']);

    await result.unmount();
  });

  it('should dispose owned values before canceling drags and plugin cleanups', async () => {
    const order: string[] = [];
    const sourceEl = document.createElement('div');
    document.body.append(sourceEl);
    let dispose!: () => void;

    const result = await render(OwnInitProbe, {
      plugins: [() => () => order.push('plugin')],
      setup(dnd) {
        own(dnd, resource(order, 'own:a'));
        own(dnd, resource(order, 'own:b'));
        subscribe(dnd, 'finish', ({ reason }) =>
          order.push(`finish:${reason}`)
        );
        drag(createDraggable(dnd, { id: 'src', data: () => 'payload' }))(
          sourceEl
        );
        startDrag(dnd, {
          pointerId: 1,
          kind: 'pointer',
          driver: 'point',
          sourceId: 'src',
          point: { x: 0, y: 0 },
          shape: { left: 0, top: 0, width: 10, height: 10 },
        });
        dispose = () => dnd[Symbol.dispose]();
      },
    });

    dispose();
    expect(order).toEqual(['own:b', 'own:a', 'finish:cancel', 'plugin']);
    sourceEl.remove();
    await result.unmount();
  });

  it('should dispose values owned inside a snippet when the snippet is destroyed', async () => {
    const onDispose = vi.fn();
    const { getByRole, getByTestId } = await render(OwnSnippetProbe, {
      onDispose,
    });

    await expect.element(getByTestId('bar')).toHaveTextContent('owned');
    await tick();
    expect(onDispose).not.toHaveBeenCalled();

    await getByRole('button', { name: 'Toggle' }).click();
    await expect.element(getByTestId('bar')).not.toBeInTheDocument();
    expect(onDispose).toHaveBeenCalledTimes(1);

    await getByRole('button', { name: 'Dispose' }).click();
    expect(onDispose).toHaveBeenCalledTimes(1);
  });

  it('should dispose values owned inside a snippet when the context is disposed first', async () => {
    const onDispose = vi.fn();
    const { getByRole, getByTestId } = await render(OwnSnippetProbe, {
      onDispose,
    });

    await expect.element(getByTestId('bar')).toHaveTextContent('owned');

    await getByRole('button', { name: 'Dispose' }).click();
    expect(onDispose).toHaveBeenCalledTimes(1);

    await getByRole('button', { name: 'Toggle' }).click();
    await expect.element(getByTestId('bar')).not.toBeInTheDocument();
    expect(onDispose).toHaveBeenCalledTimes(1);
  });
});
