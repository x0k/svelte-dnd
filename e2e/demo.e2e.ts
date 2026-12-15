import { expect, test } from '@playwright/test';

test('dragging an item moves it to the other column', async ({ page }) => {
  await page.goto('/');
  // The board sits below the documentation intro; bring it into the
  // viewport so bounding-box mouse coordinates land on the items.
  await page.locator('.column').first().scrollIntoViewIfNeeded();

  const first = page.locator('.column').first();
  const second = page.locator('.column').nth(1);
  const item = first.locator('.item', { hasText: 'Alpha' });

  const itemBox = await item.boundingBox();
  const secondBox = await second.boundingBox();
  if (!itemBox || !secondBox) {
    throw new Error('missing bounding boxes');
  }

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
  await page.mouse.up();

  await expect(first).not.toContainText('Alpha');
  await expect(second).toContainText('Alpha');
});

test('dropping over the bottom half of an item places the dragged item after it', async ({
  page,
}) => {
  await page.goto('/');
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
  await page.goto('/');
  // The board sits below the documentation intro; bring it into the
  // viewport so bounding-box mouse coordinates land on the items.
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
  await page.goto('/');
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
  await page.goto('/');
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

test('dragging the resizer updates the pane width', async ({ page }) => {
  await page.goto('/');

  await expect(page.getByText('320px').first()).toBeVisible();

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

  const width = page.locator('strong').first();
  await expect
    .poll(async () => Number.parseInt((await width.textContent()) ?? '', 10))
    .toBeGreaterThan(500);
});
