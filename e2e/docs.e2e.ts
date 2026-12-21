import { expect, test } from '@playwright/test';

test('home renders the README and demos live on their own page', async ({
  page,
}) => {
  await page.goto('/');

  // The home page is the README (single source).
  await expect(
    page.getByRole('heading', { name: '@x0k/svelte-dnd' })
  ).toBeVisible();

  await page
    .locator('aside')
    .getByRole('link', { name: 'Core concepts' })
    .click();
  await expect(page).toHaveURL(/\/concepts$/);
  await expect(
    page.getByRole('heading', { name: 'Core concepts' })
  ).toBeVisible();

  await page.locator('aside').getByRole('link', { name: 'Demos' }).click();
  await expect(page).toHaveURL(/\/demos$/);
  await expect(page.getByRole('heading', { name: 'Demos' })).toBeVisible();
  // Demo source is collapsed by default; expand a card to reveal it.
  await page.getByRole('button', { name: 'Show code' }).first().click();
  await expect(page.locator('main')).toContainText('createSortableLists');
  await expect(page.getByText('Multi-column board')).toBeVisible();
});

test('search box finds a section and navigates to it', async ({ page }) => {
  await page.goto('/');

  await page.getByLabel('Search documentation').fill('isAttached');
  const result = page.getByRole('option').first();
  await expect(result).toBeVisible();
  await expect(result).toContainText('Platform');
  await result.click();
  await expect(page).toHaveURL(/\/platform#core-port$/);
});

test('search box clears on Escape and closes its results', async ({ page }) => {
  await page.goto('/');

  const input = page.getByLabel('Search documentation');
  await input.fill('isAttached');
  await expect(page.getByRole('listbox')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(input).toHaveValue('');
  await expect(input).not.toBeFocused();
  await expect(page.getByRole('listbox')).toHaveCount(0);
});

test('llms.txt feeds list every docs page', async ({ page }) => {
  const llms = await (await page.request.get('/llms.txt')).text();
  expect(llms).toContain('# @x0k/svelte-dnd');
  expect(llms).toContain('](https://x0k.github.io/svelte-dnd/platform)');
  expect(llms).toContain('](https://x0k.github.io/svelte-dnd/api)');

  const full = await (await page.request.get('/llms-full.txt')).text();
  expect(full).toContain('## Core port');
  expect(full).toContain('isAttached');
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
  await expect(page.locator('main')).toContainText(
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
