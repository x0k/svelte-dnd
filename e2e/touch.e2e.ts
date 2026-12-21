import { expect, test, type CDPSession, type Page } from '@playwright/test';

// Touch drags need a touch-enabled context; CDP synthesizes the raw
// TouchEvents the platform normalizes.
test.use({
  viewport: { width: 480, height: 900 },
  hasTouch: true,
  isMobile: true,
});

interface TouchPoint {
  x: number;
  y: number;
}

async function touchStart(
  client: CDPSession,
  point: TouchPoint
): Promise<void> {
  await client.send('Input.dispatchTouchEvent', {
    type: 'touchStart',
    touchPoints: [{ ...point, id: 1 }],
  });
}

async function touchMove(
  client: CDPSession,
  from: TouchPoint,
  to: TouchPoint,
  steps: number
): Promise<void> {
  for (let step = 1; step <= steps; step++) {
    const x = from.x + ((to.x - from.x) * step) / steps;
    const y = from.y + ((to.y - from.y) * step) / steps;
    await client.send('Input.dispatchTouchEvent', {
      type: 'touchMove',
      touchPoints: [{ x, y, id: 1 }],
    });
  }
}

async function touchEnd(client: CDPSession): Promise<void> {
  await client.send('Input.dispatchTouchEvent', {
    type: 'touchEnd',
    touchPoints: [],
  });
}

async function centerOf(
  page: Page,
  locator: ReturnType<Page['locator']>
): Promise<TouchPoint> {
  const box = await locator.boundingBox();
  if (!box) {
    throw new Error('missing bounding box');
  }
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
}

test('touch dragging live-moves an item across columns and drops it', async ({
  page,
}) => {
  await page.goto('/demos');
  await page.locator('.column').first().scrollIntoViewIfNeeded();

  const columns = page.locator('.column');
  const first = columns.first();
  const second = columns.nth(1);
  const alpha = first.locator('.item', { hasText: 'Alpha' });
  const delta = second.locator('.item', { hasText: 'Delta' });

  const start = await centerOf(page, alpha);
  const deltaBox = await delta.boundingBox();
  if (!deltaBox) {
    throw new Error('missing Delta box');
  }
  // Bottom half of Delta: Alpha belongs after it.
  const target = {
    x: deltaBox.x + deltaBox.width / 2,
    y: deltaBox.y + deltaBox.height * 0.75,
  };

  const client = await page.context().newCDPSession(page);
  await touchStart(client, start);
  // Cross the activation threshold, then move across columns. The live
  // reorder destroys the source node, which must not end the gesture.
  await touchMove(client, start, target, 20);

  // Still dragging: Alpha is already in the second column and the
  // original element is gone, yet the gesture is alive.
  await expect(second).toContainText('Alpha');
  await expect(first).not.toContainText('Alpha');
  await expect(second.locator('.item', { hasText: 'Alpha' })).toHaveClass(
    /opacity-35/
  );

  await touchEnd(client);

  const secondItems = second.locator('.item');
  await expect(secondItems.nth(0)).toHaveText('Delta');
  await expect(secondItems.nth(1)).toHaveText('Alpha');
  await expect(secondItems.nth(2)).toHaveText('Epsilon');
  await expect(first.locator('.item')).toHaveCount(2);
  await expect(second.locator('.item', { hasText: 'Alpha' })).not.toHaveClass(
    /opacity-35/
  );
});

test('touch dragging across scrolled columns keeps the page scroll position', async ({
  page,
}) => {
  await page.goto('/demos');
  await page.evaluate(() => window.scrollTo(0, 354));
  await expect
    .poll(() => page.evaluate(() => Math.round(window.scrollY)))
    .toBe(354);

  const board = page.locator('.board');
  await board.evaluate((el) => {
    el.scrollLeft = 524;
  });
  const columns = page.locator('.column');
  const third = columns.nth(2);
  const fourth = columns.nth(3);
  await fourth.locator('.column-list').evaluate((el) => {
    el.scrollTop = 120;
  });

  const pi = fourth.locator('.item', { hasText: 'Pi' });
  const start = await centerOf(page, pi);
  const boardBox = await board.boundingBox();
  if (!boardBox) {
    throw new Error('missing board box');
  }
  const target = { x: boardBox.x + 60, y: start.y };
  const client = await page.context().newCDPSession(page);
  await touchStart(client, start);
  await touchMove(client, start, target, 25);

  // Live reorder into the third column must not let the FLIP animation
  // scroll the page (which previously moved the board away from the
  // pointer and reverted the placement).
  await expect(third.locator('.item', { hasText: 'Pi' })).toBeVisible();
  await expect(fourth.locator('.item', { hasText: 'Pi' })).toHaveCount(0);
  await expect
    .poll(() => page.evaluate(() => Math.round(window.scrollY)))
    .toBe(354);

  await touchEnd(client);

  await expect(third.locator('.item', { hasText: 'Pi' })).toBeVisible();
  await expect(fourth.locator('.item', { hasText: 'Pi' })).toHaveCount(0);
  await expect
    .poll(() => page.evaluate(() => Math.round(window.scrollY)))
    .toBe(354);
});
