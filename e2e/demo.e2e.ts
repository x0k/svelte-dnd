import { expect, test } from '@playwright/test';

test('dragging an item moves it to the other column', async ({ page }) => {
  await page.goto('/demos');
  // Bring the board into the viewport so bounding-box mouse
  // coordinates land on the items.
  await page.locator('.column').first().scrollIntoViewIfNeeded();

  const first = page.locator('.column').first();
  const second = page.locator('.column').nth(1);
  const item = first.locator('.item', { hasText: 'Alpha' });

  const itemBox = await item.boundingBox();
  const secondBox = await second.boundingBox();
  if (!itemBox || !secondBox) {
    throw new Error('missing bounding boxes');
  }
  const sourceTypography = await item.evaluate((el) => {
    const style = getComputedStyle(el);
    return {
      color: style.color,
      fontSize: style.fontSize,
      lineHeight: style.lineHeight,
    };
  });
  const sourceSize = await item.evaluate((el) => ({
    width: el.offsetWidth,
    height: el.offsetHeight,
  }));

  await page.mouse.move(
    itemBox.x + itemBox.width / 2,
    itemBox.y + itemBox.height / 2
  );
  await page.mouse.down();
  await page.mouse.move(
    secondBox.x + secondBox.width / 2,
    secondBox.y + secondBox.height - 30,
    {
      steps: 20,
    }
  );

  // The ghost lives under document.body rather than the docs prose wrapper,
  // so the demo's draggable elements own their typography explicitly.
  const ghost = page.locator('body > .item');
  await expect(ghost).toHaveCount(1);
  await ghost.evaluate((el) =>
    Promise.all(el.getAnimations().map((animation) => animation.finished))
  );
  const ghostState = await ghost.evaluate((el) => {
    const style = getComputedStyle(el);
    const origin = style.transformOrigin.split(' ').map(parseFloat);
    return {
      width: el.offsetWidth,
      height: el.offsetHeight,
      rotate: style.rotate,
      originX: origin[0],
      originY: origin[1],
    };
  });
  const ghostTypography = await ghost.evaluate((el) => {
    const style = getComputedStyle(el);
    return {
      color: style.color,
      fontSize: style.fontSize,
      lineHeight: style.lineHeight,
    };
  });
  expect(ghostTypography).toEqual(sourceTypography);
  expect(ghostState.width).toBe(sourceSize.width);
  expect(ghostState.height).toBe(sourceSize.height);
  expect(ghostState.rotate).toBe('4deg');
  expect(ghostState.originX).toBeCloseTo(itemBox.width / 2, 1);
  expect(ghostState.originY).toBeCloseTo(itemBox.height / 2, 1);

  await page.mouse.up();

  await expect(first).not.toContainText('Alpha');
  await expect(second).toContainText('Alpha');
});

test('dropping over the bottom half of an item places the dragged item after it', async ({
  page,
}) => {
  await page.goto('/demos');
  await page.locator('.column').first().scrollIntoViewIfNeeded();

  const columns = page.locator('.column');
  const first = columns.first();
  const second = columns.nth(1);
  const alpha = first.locator('.item', { hasText: 'Alpha' });
  const delta = second.locator('.item', { hasText: 'Delta' });

  const alphaBox = await alpha.boundingBox();
  const deltaBox = await delta.boundingBox();
  if (!alphaBox || !deltaBox) {
    throw new Error('missing bounding boxes');
  }

  await page.mouse.move(
    alphaBox.x + alphaBox.width / 2,
    alphaBox.y + alphaBox.height / 2
  );
  await page.mouse.down();
  // Bottom half of Delta (the first item in the second column): Alpha
  // must land precisely after Delta, not append at the end.
  await page.mouse.move(
    deltaBox.x + deltaBox.width / 2,
    deltaBox.y + deltaBox.height * 0.75,
    {
      steps: 20,
    }
  );

  // Live reorder: Alpha is already placed after Delta before release.
  const liveItems = second.locator('.item');
  await expect(liveItems.nth(0)).toHaveText('Delta');
  await expect(liveItems.nth(1)).toHaveText('Alpha');
  await expect(liveItems.nth(2)).toHaveText('Epsilon');

  await page.mouse.up();

  const secondItems = second.locator('.item');
  await expect(secondItems.nth(0)).toHaveText('Delta');
  await expect(secondItems.nth(1)).toHaveText('Alpha');
  await expect(secondItems.nth(2)).toHaveText('Epsilon');
  await expect(first.locator('.item')).toHaveCount(2);
});

test('dropping over the top half of an item reorders precisely within its column', async ({
  page,
}) => {
  await page.goto('/demos');
  // Bring the board into the viewport so bounding-box mouse
  // coordinates land on the items.
  await page.locator('.column').first().scrollIntoViewIfNeeded();

  const first = page.locator('.column').first();
  const alpha = first.locator('.item', { hasText: 'Alpha' });
  const gamma = first.locator('.item', { hasText: 'Gamma' });

  const alphaBox = await alpha.boundingBox();
  const gammaBox = await gamma.boundingBox();
  if (!alphaBox || !gammaBox) {
    throw new Error('missing bounding boxes');
  }

  await page.mouse.move(
    gammaBox.x + gammaBox.width / 2,
    gammaBox.y + gammaBox.height / 2
  );
  await page.mouse.down();
  // Top half of Alpha (first item in the same column): Gamma moves
  // precisely to the top of its own column.
  await page.mouse.move(
    alphaBox.x + alphaBox.width / 2,
    alphaBox.y + alphaBox.height * 0.25,
    {
      steps: 20,
    }
  );

  // Live reorder within the column: Gamma is already at the top.
  await expect(first.locator('.item').nth(0)).toHaveText('Gamma');

  await page.mouse.up();

  const firstItems = first.locator('.item');
  await expect(firstItems.nth(0)).toHaveText('Gamma');
  await expect(firstItems.nth(1)).toHaveText('Alpha');
  await expect(firstItems.nth(2)).toHaveText('Beta');
});

test('cancelling a live board reorder with Escape restores both columns', async ({
  page,
}) => {
  await page.goto('/demos');
  await page.locator('.column').first().scrollIntoViewIfNeeded();

  const columns = page.locator('.column');
  const first = columns.first();
  const second = columns.nth(1);
  const alpha = first.locator('.item', { hasText: 'Alpha' });
  const delta = second.locator('.item', { hasText: 'Delta' });

  const alphaBox = await alpha.boundingBox();
  const deltaBox = await delta.boundingBox();
  if (!alphaBox || !deltaBox) {
    throw new Error('missing bounding boxes');
  }

  await page.mouse.move(
    alphaBox.x + alphaBox.width / 2,
    alphaBox.y + alphaBox.height / 2
  );
  await page.mouse.down();
  await page.mouse.move(
    deltaBox.x + deltaBox.width / 2,
    deltaBox.y + deltaBox.height * 0.75,
    {
      steps: 20,
    }
  );

  // Live-reordered into the second column by now…
  await expect(second.locator('.item').nth(1)).toHaveText('Alpha');

  await page.keyboard.press('Escape');
  await page.mouse.up();

  // …and restored to the original columns on cancel.
  await expect(first.locator('.item').nth(0)).toHaveText('Alpha');
  await expect(second.locator('.item').nth(0)).toHaveText('Delta');
  await expect(second.locator('.item')).toHaveCount(2);
});

test('dragging out of the columns reverts the preview and cancels on release', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1100, height: 900 });
  await page.goto('/demos');
  await page.locator('.column').first().scrollIntoViewIfNeeded();

  const columns = page.locator('.column');
  const first = columns.first();
  const second = columns.nth(1);
  const alpha = first.locator('.item', { hasText: 'Alpha' });
  const delta = second.locator('.item', { hasText: 'Delta' });

  const alphaBox = await alpha.boundingBox();
  const deltaBox = await delta.boundingBox();
  const secondBox = await second.boundingBox();
  if (!alphaBox || !deltaBox || !secondBox) {
    throw new Error('missing bounding boxes');
  }

  await page.mouse.move(
    alphaBox.x + alphaBox.width / 2,
    alphaBox.y + alphaBox.height / 2
  );
  await page.mouse.down();
  // Live-place Alpha into the second column first…
  await page.mouse.move(
    deltaBox.x + deltaBox.width / 2,
    deltaBox.y + deltaBox.height * 0.75,
    {
      steps: 20,
    }
  );
  await expect(second.locator('.item').nth(1)).toHaveText('Alpha');

  // …then drag well out below the columns (still aligned with the
  // second column): no placement is previewed or highlighted there,
  // and releasing cancels back to the original columns.
  await page.mouse.move(
    secondBox.x + secondBox.width / 2,
    secondBox.y + secondBox.height + 200,
    {
      steps: 20,
    }
  );
  await expect(first.locator('.item').nth(0)).toHaveText('Alpha');
  await expect(first).not.toHaveClass(/border-neutral-800/);
  await expect(second).not.toHaveClass(/border-neutral-800/);

  await page.mouse.up();

  await expect(first.locator('.item')).toHaveCount(3);
  await expect(first.locator('.item').nth(0)).toHaveText('Alpha');
  await expect(second.locator('.item')).toHaveCount(2);
});

test('board scrolls horizontally and columns scroll vertically', async ({
  page,
}) => {
  await page.goto('/demos');

  const board = page.locator('.board');
  const boardBox = await board.boundingBox();
  if (!boardBox) {
    throw new Error('missing board box');
  }
  expect(boardBox.height).toBe(360);
  await expect
    .poll(() => board.evaluate((el) => el.scrollWidth - el.clientWidth))
    .toBeGreaterThan(0);

  const column = page.locator('.column').nth(2);
  const columnList = column.locator('.column-list');
  const columnBox = await column.boundingBox();
  if (!columnBox) {
    throw new Error('missing column box');
  }
  expect(Math.round(columnBox.height)).toBeLessThanOrEqual(boardBox.height);
  await expect
    .poll(() => columnList.evaluate((el) => el.scrollHeight - el.clientHeight))
    .toBeGreaterThan(0);
  await expect
    .poll(() => columnList.evaluate((el) => getComputedStyle(el).overflowX))
    .toBe('hidden');
});

test('autoscrolling a card to the last column keeps its preview', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1100, height: 900 });
  await page.goto('/demos');

  const board = page.locator('.board');
  await board.scrollIntoViewIfNeeded();
  const boardBox = await board.boundingBox();
  if (!boardBox) {
    throw new Error('missing board box');
  }

  const first = page.locator('.column').first();
  const last = page.locator('.column').last();
  const alpha = first.locator('.item', { hasText: 'Alpha' });
  const omega = last.locator('.item', { hasText: 'Omega' });
  const alphaBox = await alpha.boundingBox();
  const omegaBox = await omega.boundingBox();
  if (!alphaBox || !omegaBox) {
    throw new Error('missing item boxes');
  }

  await page.evaluate(() => {
    const state = { returns: 0 };
    (window as Window & { __previewReturns?: typeof state }).__previewReturns =
      state;
    const boardEl = document.querySelector('.board')!;
    const check = () => {
      if (boardEl.scrollLeft > 100) {
        const dragged = [...boardEl.querySelectorAll('.item')].find(
          (el) => el.textContent === 'Alpha'
        );
        const title = dragged
          ?.closest('.column')
          ?.querySelector('.column-title')?.textContent;
        if (title === 'First') {
          state.returns++;
        }
      }
      requestAnimationFrame(check);
    };
    requestAnimationFrame(check);
  });

  await page.mouse.move(
    alphaBox.x + alphaBox.width / 2,
    alphaBox.y + alphaBox.height / 2
  );
  await page.mouse.down();
  // Scroll to the right edge while hovering the last card, so the preview
  // appends after it in each column it passes. The track has 16px horizontal
  // padding, so -36px keeps the pointer on the card within the 40px edge zone.
  await page.mouse.move(
    boardBox.x + boardBox.width - 36,
    omegaBox.y + omegaBox.height * 0.75,
    { steps: 10 }
  );

  await expect
    .poll(
      () =>
        board.evaluate(
          (el) => el.scrollLeft + el.clientWidth >= el.scrollWidth - 1
        ),
      { timeout: 12000 }
    )
    .toBe(true);
  await expect(last.locator('.item').last()).toHaveText('Alpha');
  expect(
    await page.evaluate(
      () =>
        (window as Window & { __previewReturns?: { returns: number } })
          .__previewReturns?.returns
    )
  ).toBe(0);

  await page.mouse.up();
  await expect(last.locator('.item').last()).toHaveText('Alpha');
  await expect(first.locator('.item')).toHaveCount(2);
});

test('dragging a column handle reorders columns', async ({ page }) => {
  await page.goto('/demos');
  await page.locator('.board').scrollIntoViewIfNeeded();

  const columns = page.locator('.column');
  const first = columns.first();
  const second = columns.nth(1);
  const titleBox = await first.locator('.column-title').boundingBox();
  const secondBox = await second.boundingBox();
  if (!titleBox || !secondBox) {
    throw new Error('missing column boxes');
  }

  // Dragging a column outside its handle must not start a column drag.
  await page.mouse.move(
    titleBox.x + titleBox.width / 2,
    titleBox.y + titleBox.height / 2
  );
  await page.mouse.down();
  await page.mouse.move(
    secondBox.x + secondBox.width * 0.75,
    titleBox.y + titleBox.height / 2,
    { steps: 20 }
  );
  await page.mouse.up();
  await expect(columns.nth(0).locator('.column-title')).toHaveText('First');
  await expect(columns.nth(1).locator('.column-title')).toHaveText('Second');

  const handleBox = await first.locator('.column-handle').boundingBox();
  if (!handleBox) {
    throw new Error('missing column handle box');
  }
  const sourceColumnTypography = await first.evaluate((el) => {
    const style = getComputedStyle(el);
    return {
      color: style.color,
      fontSize: style.fontSize,
      lineHeight: style.lineHeight,
    };
  });
  const pointerX = secondBox.x + secondBox.width * 0.75;
  const pointerY = handleBox.y + handleBox.height / 2;
  await page.mouse.move(
    handleBox.x + handleBox.width / 2,
    handleBox.y + handleBox.height / 2
  );
  await page.mouse.down();
  await page.mouse.move(pointerX, pointerY, { steps: 20 });

  // Non-live column reorder: the order does not change while dragging.
  // Instead an insertion indicator appears in the gap where the column
  // will land, without highlighting the target card.
  await expect(columns.nth(0).locator('.column-title')).toHaveText('First');
  await expect(columns.nth(1).locator('.column-title')).toHaveText('Second');
  await expect(columns.nth(0)).toHaveClass(/border-dashed/);
  await expect(columns.nth(0).locator('.column-list')).toHaveClass(
    /opacity-35/
  );
  await expect(columns.nth(1)).not.toHaveClass(/border-neutral-800/);
  const indicator = columns.nth(1).locator('.column-indicator');
  await expect(indicator).toHaveAttribute('data-side', 'after');
  const targetBox = await columns.nth(1).boundingBox();
  const nextBox = await columns.nth(2).boundingBox();
  const indicatorBox = await indicator.boundingBox();
  if (!targetBox || !nextBox || !indicatorBox) {
    throw new Error('missing indicator boxes');
  }
  expect(indicatorBox.x).toBeGreaterThan(targetBox.x + targetBox.width);
  expect(indicatorBox.x + indicatorBox.width).toBeLessThan(nextBox.x);
  const columnGhost = page.locator('body > .column');
  await expect(columnGhost).toContainText('Alpha');
  await columnGhost.evaluate((el) =>
    Promise.all(el.getAnimations().map((animation) => animation.finished))
  );
  const ghostColumnState = await columnGhost.evaluate((el) => {
    const style = getComputedStyle(el);
    const origin = style.transformOrigin.split(' ').map(parseFloat);
    return {
      color: style.color,
      fontSize: style.fontSize,
      lineHeight: style.lineHeight,
      rotate: style.rotate,
      originX: origin[0],
      originY: origin[1],
    };
  });
  // Pivot at the handle centre (1px border + 12px padding + 12px half
  // handle) so rotation does not shift the grabbed handle under the pointer.
  const handleCenterInColumn = {
    x: handleBox.x + handleBox.width / 2 - (secondBox.x - 232),
    y: handleBox.y + handleBox.height / 2 - secondBox.y,
  };
  expect(ghostColumnState).toEqual({
    ...sourceColumnTypography,
    rotate: '4deg',
    originX: handleCenterInColumn.x,
    originY: handleCenterInColumn.y,
  });
  await page.evaluate(
    () =>
      new Promise<void>((resolve) => {
        requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
      })
  );
  const ghostHandleBefore = await columnGhost
    .locator('.column-handle')
    .boundingBox();
  if (!ghostHandleBefore) {
    throw new Error('missing ghost handle box');
  }
  // Moving the pointer still translates the rotated ghost 1:1, so the
  // handle keeps the same offset relative to the pointer.
  await page.mouse.move(pointerX + 20, pointerY, { steps: 5 });
  await page.evaluate(
    () =>
      new Promise<void>((resolve) => {
        requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
      })
  );
  const ghostHandleAfter = await columnGhost
    .locator('.column-handle')
    .boundingBox();
  if (!ghostHandleAfter) {
    throw new Error('missing ghost handle box');
  }
  expect(ghostHandleAfter.x - ghostHandleBefore.x).toBeCloseTo(20, 1);
  expect(ghostHandleAfter.y - ghostHandleBefore.y).toBeCloseTo(0, 1);

  // Hovering the leading half of the next card targets the same gap, so
  // the indicator must stay centered at the exact same position.
  await page.mouse.move(
    nextBox.x + nextBox.width * 0.25,
    handleBox.y + handleBox.height / 2,
    { steps: 10 }
  );
  const nextIndicator = columns.nth(2).locator('.column-indicator');
  await expect(nextIndicator).toHaveAttribute('data-side', 'before');
  const nextIndicatorBox = await nextIndicator.boundingBox();
  if (!nextIndicatorBox) {
    throw new Error('missing next indicator box');
  }
  expect(nextIndicatorBox.x).toBeCloseTo(indicatorBox.x, 1);

  // Move back to the trailing half of the second card to drop there.
  await page.mouse.move(
    secondBox.x + secondBox.width * 0.75,
    handleBox.y + handleBox.height / 2,
    { steps: 10 }
  );
  await expect(columns.nth(1).locator('.column-indicator')).toHaveAttribute(
    'data-side',
    'after'
  );

  await page.mouse.up();
  await expect(page.locator('body > .column')).toHaveCount(0);
  await expect(page.locator('.column-indicator')).toHaveCount(0);
  await expect(columns.nth(0).locator('.column-title')).toHaveText('Second');
  await expect(columns.nth(1).locator('.column-title')).toHaveText('First');
  await expect(columns.nth(1)).not.toHaveClass(/border-neutral-800/);
  await expect(columns.nth(1)).not.toHaveClass(/border-dashed/);
  await expect(columns.nth(1).locator('.column-list')).not.toHaveClass(
    /opacity-35/
  );
});

test('canvas demo draws the ghost while dragging outside the columns', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1100, height: 900 });
  await page.goto('/demos');
  const canvas = page.locator('canvas').first();
  await canvas.scrollIntoViewIfNeeded();
  const box = await canvas.boundingBox();
  if (!box) {
    throw new Error('missing canvas box');
  }

  const padding = 16;
  const gap = 16;
  const columnWidth = (box.width - padding * 2 - gap) / 2;
  const cardWidth = columnWidth - 28;
  const cardHeight = 46;
  const firstCard = {
    x: box.x + padding + 14 + cardWidth / 2,
    y: box.y + padding + 14 + 22 + 10 + cardHeight / 2,
  };
  // Below the columns: no drop target or live preview can paint here, so
  // only the fixed ghost can fill the cleared canvas.
  const target = { x: box.x + box.width / 2, y: box.y + box.height - 8 };
  const pixelAt = (point: { x: number; y: number }) =>
    canvas.evaluate((element, current) => {
      const canvasElement = element as HTMLCanvasElement;
      const rect = canvasElement.getBoundingClientRect();
      const scale = canvasElement.width / canvasElement.clientWidth;
      const context = canvasElement.getContext('2d');
      if (!context) {
        throw new Error('missing canvas context');
      }
      return [
        ...context.getImageData(
          Math.round((current.x - rect.left) * scale),
          Math.round((current.y - rect.top) * scale),
          1,
          1
        ).data,
      ];
    }, point);

  expect((await pixelAt(target))[3]).toBe(0);

  await page.mouse.move(firstCard.x, firstCard.y);
  await page.mouse.down();
  await page.mouse.move(target.x, target.y, { steps: 20 });
  await expect
    .poll(async () => (await pixelAt(target))[3], {
      message: 'ghost should paint at the pointer',
    })
    .toBe(255);

  const ghostPixel = await pixelAt(target);
  expect(ghostPixel[3]).toBe(255);
  expect(ghostPixel[0]).toBeGreaterThan(240);
  expect(ghostPixel[1]).toBeGreaterThan(240);
  expect(ghostPixel[2]).toBeGreaterThan(240);

  await page.mouse.up();
});

test('swapping the last columns at the right edge keeps the board scroll', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1100, height: 900 });
  await page.goto('/demos');

  const board = page.locator('.board');
  await board.scrollIntoViewIfNeeded();
  await board.evaluate((el) => {
    el.scrollLeft = el.scrollWidth;
  });
  const scrollBefore = await board.evaluate((el) => el.scrollLeft);
  expect(scrollBefore).toBeGreaterThan(0);

  const columns = page.locator('.column');
  const last = columns.nth(5);
  const secondToLast = columns.nth(4);
  const handleBox = await last.locator('.column-handle').boundingBox();
  const prevBox = await secondToLast.boundingBox();
  if (!handleBox || !prevBox) {
    throw new Error('missing column boxes');
  }

  await page.mouse.move(
    handleBox.x + handleBox.width / 2,
    handleBox.y + handleBox.height / 2
  );
  await page.mouse.down();
  await page.mouse.move(
    prevBox.x + prevBox.width * 0.25,
    handleBox.y + handleBox.height / 2,
    { steps: 20 }
  );

  await expect(columns.nth(4).locator('.column-title')).toHaveText('Fifth');
  await expect(columns.nth(5).locator('.column-title')).toHaveText('Sixth');
  // The insertion indicator sits in the gap before the target column while
  // the dragged source stays in place, dims its contents and the target
  // card is not highlighted.
  await expect(columns.nth(5)).toHaveClass(/border-dashed/);
  await expect(columns.nth(5).locator('.column-list')).toHaveClass(
    /opacity-35/
  );
  await expect(columns.nth(4)).not.toHaveClass(/border-neutral-800/);
  const indicator = columns.nth(4).locator('.column-indicator');
  await expect(indicator).toHaveAttribute('data-side', 'before');
  const previousBox = await columns.nth(3).boundingBox();
  const targetBox = await columns.nth(4).boundingBox();
  const indicatorBox = await indicator.boundingBox();
  if (!previousBox || !targetBox || !indicatorBox) {
    throw new Error('missing indicator boxes');
  }
  expect(indicatorBox.x).toBeGreaterThan(previousBox.x + previousBox.width);
  expect(indicatorBox.x + indicatorBox.width).toBeLessThan(targetBox.x);
  // Let layout and scroll events settle before checking the position.
  await page.evaluate(
    () =>
      new Promise<void>((resolve) => {
        requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
      })
  );
  expect(await board.evaluate((el) => el.scrollLeft)).toBe(scrollBefore);

  await page.mouse.up();
  await expect(page.locator('.column-indicator')).toHaveCount(0);
  await expect(columns.nth(4).locator('.column-title')).toHaveText('Sixth');
  await expect(columns.nth(5).locator('.column-title')).toHaveText('Fifth');
  await expect(columns.nth(4)).not.toHaveClass(/border-neutral-800/);
  await expect(columns.nth(4)).not.toHaveClass(/border-dashed/);
  await expect(columns.nth(4).locator('.column-list')).not.toHaveClass(
    /opacity-35/
  );
  expect(await board.evaluate((el) => el.scrollLeft)).toBe(scrollBefore);
});

test('dragging the resizer updates the pane width', async ({ page }) => {
  await page.goto('/demos');

  const pane = page.locator('.pane-left');
  await expect
    .poll(async () => Math.round((await pane.boundingBox())?.width ?? 0))
    .toBe(320);

  const resizer = page.locator('.resizer');
  await resizer.scrollIntoViewIfNeeded();
  const box = await resizer.boundingBox();
  if (!box) {
    throw new Error('missing resizer box');
  }

  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  // Delta is measured from the activation point (past the 4px threshold),
  // so assert a substantial increase rather than an exact value.
  await page.mouse.move(box.x + box.width / 2 + 300, box.y + box.height / 2, {
    steps: 15,
  });
  await page.mouse.up();

  await expect
    .poll(async () => Math.round((await pane.boundingBox())?.width ?? 0))
    .toBeGreaterThan(500);
});
