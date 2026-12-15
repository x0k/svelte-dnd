import { expect, test } from '@playwright/test';

test('documentation home renders the demos and their source code', async ({
  page,
}) => {
  await page.goto('/');

  await expect(
    page.getByRole('heading', { name: 'Documentation' })
  ).toBeVisible();
  // Demo source is collapsed by default; expand a card to reveal it.
  await page.getByRole('button', { name: 'Show code' }).first().click();
  await expect(page.locator('#demos')).toContainText('createSortableLists');
  await expect(
    page.getByRole('heading', { name: 'Two-column board' })
  ).toBeVisible();
});

test('docs navigation reaches the API reference and changelog pages', async ({
  page,
}) => {
  await page.goto('/');

  await page
    .locator('aside')
    .getByRole('link', { name: 'API reference' })
    .click();
  await expect(page).toHaveURL(/\/api$/);
  await expect(page).toHaveTitle(/API reference/);
  await expect(page.locator('section#api')).toContainText(
    'createDraggable(dnd, options)'
  );

  await page.locator('aside').getByRole('link', { name: 'Sortable' }).click();
  await expect(page).toHaveURL(/\/sortable$/);
  await expect(page.locator('main')).toContainText('createSortableList');

  await page.locator('aside').getByRole('link', { name: 'Changelog' }).click();
  await expect(page).toHaveURL(/\/changelog$/);
  await expect(page.locator('main')).toContainText('0.0.1');
  await expect(page.locator('main')).toContainText('Initial release');
});

test('dark theme toggle applies and persists the theme', async ({ page }) => {
  await page.addInitScript(() => {
    if (!localStorage.getItem('theme')) localStorage.setItem('theme', 'light');
  });
  await page.goto('/');

  const html = page.locator('html');
  await expect(html).not.toHaveClass(/dark/);

  await page.getByRole('button', { name: 'Toggle dark theme' }).click();
  await expect(html).toHaveClass(/dark/);

  await page.reload();
  await expect(html).toHaveClass(/dark/);
});
